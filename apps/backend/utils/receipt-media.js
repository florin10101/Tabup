const { ACCEPTED_FILE_TYPES, buildReceiptExtractionPrompt } = require('./receipt-schema');

function normalizeMediaType(contentType) {
  return String(contentType || '').toLowerCase().split(';')[0].trim();
}

function isPdfBuffer(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length >= 4 && buffer.subarray(0, 4).toString('latin1') === '%PDF';
}

function isPdfMedia({ mediaType, filename, buffer } = {}) {
  const type = normalizeMediaType(mediaType);
  if (type === 'application/pdf' || type === 'application/x-pdf') return true;
  if (/\.pdf$/i.test(String(filename || ''))) return true;
  return isPdfBuffer(buffer);
}

function resolveReceiptMediaType({ contentType, filename, buffer } = {}) {
  let type = normalizeMediaType(contentType);
  if (type === 'image/jpg') type = 'image/jpeg';
  if (isPdfMedia({ mediaType: type, filename, buffer })) {
    return 'application/pdf';
  }
  if (ACCEPTED_FILE_TYPES.includes(type)) return type;
  if (type.startsWith('image/')) return type;
  return null;
}

function isAllowedReceiptFileType(contentType, filename, buffer) {
  const resolved = resolveReceiptMediaType({ contentType, filename, buffer });
  if (resolved) {
    return ACCEPTED_FILE_TYPES.includes(resolved) || resolved.startsWith('image/');
  }
  const f = String(filename || '').toLowerCase();
  return /\.(jpe?g|png|gif|webp|heic|pdf)$/i.test(f);
}

function buildReceiptAiContent({ prompt, base64Content, mediaType, filename, fileBuffer } = {}) {
  const messageContent = [{ type: 'text', text: prompt || buildReceiptExtractionPrompt() }];
  const buffer = fileBuffer || (base64Content ? Buffer.from(base64Content, 'base64') : null);

  if (isPdfMedia({ mediaType, filename, buffer })) {
    messageContent.push({
      type: 'file',
      data: base64Content,
      mediaType: 'application/pdf',
      filename: filename && /\.pdf$/i.test(filename) ? String(filename).split(/[/\\]/).pop() : 'receipt.pdf',
    });
  } else {
    messageContent.push({
      type: 'image',
      image: buffer,
      mediaType: normalizeMediaType(mediaType) || 'image/jpeg',
    });
  }

  return messageContent;
}

function shouldUseMockReceipts() {
  return !process.env.OPENAI_API_KEY && process.env.NODE_ENV !== 'production';
}

module.exports = {
  normalizeMediaType,
  isPdfBuffer,
  isPdfMedia,
  resolveReceiptMediaType,
  isAllowedReceiptFileType,
  buildReceiptAiContent,
  shouldUseMockReceipts,
};
