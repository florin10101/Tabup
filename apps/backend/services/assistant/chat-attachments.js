/**
 * Upload chat photo/PDF attachments to storage for this turn so write tools
 * can reference them by index (Firestore port of v0 chat-attachments).
 */

const crypto = require('crypto');
const { ACCEPTED_FILE_TYPES } = require('../../utils/receipt-schema');
const { saveFile } = require('../../utils/storage');

const MAX_FILE_SIZE_BYTES = Number(process.env.MAX_RECEIPT_FILE_BYTES || 10 * 1024 * 1024);

function decodeDataUrl(url) {
  const match = /^data:([^;]+);base64,(.+)$/.exec(String(url || ''));
  if (!match) return null;
  return { mimeType: match[1], buffer: Buffer.from(match[2], 'base64') };
}

/**
 * @param {string} userId
 * @param {Array<{ mediaType?: string, filename?: string, url: string }>} fileParts
 * @returns {Promise<Array<{ index: number, pathname: string, mediaType: string, filename: string, hash: string, base64: string }>>}
 */
async function uploadChatAttachments(userId, fileParts) {
  const uploaded = [];
  if (!Array.isArray(fileParts) || fileParts.length === 0) return uploaded;

  for (let index = 0; index < fileParts.length; index++) {
    const part = fileParts[index];
    const decoded = decodeDataUrl(part?.url);
    if (!decoded) continue;

    const mediaType = part.mediaType || decoded.mimeType;
    if (!ACCEPTED_FILE_TYPES.includes(mediaType)) {
      console.warn('[assistant/attachments] skipping unsupported type', mediaType);
      continue;
    }
    if (decoded.buffer.byteLength > MAX_FILE_SIZE_BYTES) {
      console.warn('[assistant/attachments] skipping oversized file', decoded.buffer.byteLength);
      continue;
    }

    const hash = crypto.createHash('sha256').update(decoded.buffer).digest('hex');
    const filename = part.filename || `attachment-${index}`;
    const pathname = `receipts/${userId}/${Date.now()}-${filename}`;

    try {
      await saveFile(pathname, decoded.buffer, mediaType);
      uploaded.push({
        index,
        pathname,
        mediaType,
        filename,
        hash,
        base64: decoded.buffer.toString('base64'),
      });
    } catch (error) {
      console.error('[assistant/attachments] upload failed:', error.message);
    }
  }

  return uploaded;
}

module.exports = {
  uploadChatAttachments,
  decodeDataUrl,
  MAX_FILE_SIZE_BYTES,
};
