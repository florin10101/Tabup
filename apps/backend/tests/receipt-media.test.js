const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeMediaType,
  isPdfMedia,
  resolveReceiptMediaType,
  isAllowedReceiptFileType,
  buildReceiptAiContent,
} = require('../utils/receipt-media');

test('Twilio JPEG aliases resolve to image/jpeg', () => {
  assert.equal(resolveReceiptMediaType({ contentType: 'image/jpg' }), 'image/jpeg');
});

test('email PDFs with generic MIME types resolve to application/pdf', () => {
  assert.equal(
    resolveReceiptMediaType({ contentType: 'application/octet-stream', filename: 'uber-receipt.pdf' }),
    'application/pdf'
  );
  assert.equal(
    resolveReceiptMediaType({ contentType: 'application/x-pdf', filename: 'scan.bin' }),
    'application/pdf'
  );
  assert.equal(
    resolveReceiptMediaType({
      contentType: 'application/octet-stream',
      filename: 'scan.bin',
      buffer: Buffer.from('%PDF-1.4 fake'),
    }),
    'application/pdf'
  );
});

test('isAllowedReceiptFileType accepts PDFs even before bytes are downloaded', () => {
  assert.equal(isAllowedReceiptFileType('application/octet-stream', 'receipt.pdf'), true);
  assert.equal(isAllowedReceiptFileType('application/pdf; name="x.pdf"', 'x.pdf'), true);
  assert.equal(isAllowedReceiptFileType('text/plain', 'notes.txt'), false);
});

test('AI content uses mediaType file parts for PDFs, not mimeType image parts', () => {
  const pdfContent = buildReceiptAiContent({
    prompt: 'extract',
    base64Content: Buffer.from('%PDF-1.4').toString('base64'),
    mediaType: 'application/octet-stream',
    filename: 'receipt.pdf',
  });
  const imageContent = buildReceiptAiContent({
    prompt: 'extract',
    base64Content: Buffer.from([0xff, 0xd8, 0xff]).toString('base64'),
    mediaType: 'image/jpeg',
  });

  assert.equal(pdfContent[1].type, 'file');
  assert.equal(pdfContent[1].mediaType, 'application/pdf');
  assert.equal(pdfContent[1].mimeType, undefined);
  assert.equal(imageContent[1].type, 'image');
  assert.equal(imageContent[1].mediaType, 'image/jpeg');
  assert.equal(isPdfMedia({ mediaType: 'application/pdf' }), true);
});
