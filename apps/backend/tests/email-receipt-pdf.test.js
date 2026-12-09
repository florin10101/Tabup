const test = require('node:test');
const assert = require('node:assert/strict');
const { PDFDocument } = require('pdf-lib');
const { createEmailReceiptPdf, toPdfText } = require('../utils/email-receipt-pdf');

test('generates a readable multi-page email receipt PDF', async () => {
  const buffer = await createEmailReceiptPdf({
    sender: 'customer@example.com',
    recipient: 'receipts@tabup.example',
    subject: 'Weekly groceries',
    receivedAt: '2026-09-14T08:30:00.000Z',
    body: Array.from({ length: 120 }, (_, index) => `Message line ${index + 1}: bought groceries from Keells.`).join('\n'),
    vendorName: 'Keells',
    totalAmount: 4250,
    currency: 'LKR',
    receiptDate: '2026-09-14',
    lineItems: [{ name: 'Rice', quantity: 1, quantityUnit: 'kg', total: 650 }],
  });

  assert.equal(buffer.subarray(0, 4).toString(), '%PDF');
  const document = await PDFDocument.load(buffer);
  assert.ok(document.getPageCount() > 1);
});

test('normalizes unsupported punctuation for standard PDF fonts', () => {
  assert.equal(toPdfText('Tab Up “email” - done…'), 'Tab Up "email" - done...');
});
