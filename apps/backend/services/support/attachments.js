/**
 * Support ticket screenshot storage helpers (Firebase Storage / local disk).
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { saveFile, getFilePath, isFirebaseStorageConfigured, UPLOADS_DIR } = require('../../utils/storage');
const { ACCEPTED_ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES } = require('./schema');

function attachmentPrefix(userId) {
  return `support/${userId}/`;
}

function ownsAttachment(userId, pathname) {
  return (
    typeof pathname === 'string' &&
    pathname.startsWith(attachmentPrefix(userId)) &&
    !pathname.includes('..')
  );
}

function sniffImageType(bytes) {
  const startsWith = (signature, offset = 0) =>
    signature.every((byte, i) => bytes[offset + i] === byte);
  if (startsWith([0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith([0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return null;
}

function safeFilename(name) {
  const cleaned = String(name || '')
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return (cleaned || 'screenshot').slice(-80);
}

async function readAttachment(pathname) {
  try {
    if (isFirebaseStorageConfigured()) {
      const { storage } = require('../../config/firebase');
      const bucket = storage.bucket();
      const [buf] = await bucket.file(pathname).download();
      return buf;
    }
    const fullPath = getFilePath(pathname);
    if (!fullPath) return null;
    return fs.readFileSync(fullPath);
  } catch (error) {
    console.log('[support] failed to read attachment:', error.message);
    return null;
  }
}

async function deleteAttachments(userId, pathnames) {
  const owned = (pathnames || []).filter((pathname) => ownsAttachment(userId, pathname));
  if (owned.length === 0) return;

  for (const pathname of owned) {
    try {
      if (isFirebaseStorageConfigured()) {
        const { storage } = require('../../config/firebase');
        await storage.bucket().file(pathname).delete({ ignoreNotFound: true });
      } else {
        const fullPath = getFilePath(pathname);
        if (fullPath && fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
      }
    } catch (error) {
      console.log('[support] failed to delete attachment:', pathname, error.message);
    }
  }
}

/**
 * Best-effort count of uploads under the user's support prefix in the last hour.
 * Local-disk fallback scans the directory mtimes.
 */
async function countRecentUploads(userId) {
  const prefix = attachmentPrefix(userId);
  const hourAgo = Date.now() - 60 * 60 * 1000;
  let count = 0;

  if (isFirebaseStorageConfigured()) {
    try {
      const { storage } = require('../../config/firebase');
      const [files] = await storage.bucket().getFiles({ prefix });
      for (const file of files) {
        const updated = file.metadata?.updated || file.metadata?.timeCreated;
        if (updated && new Date(updated).getTime() > hourAgo) count += 1;
      }
      return count;
    } catch (error) {
      console.log('[support] attachment rate check failed:', error.message);
      return 0;
    }
  }

  const dir = path.join(UPLOADS_DIR, prefix);
  if (!fs.existsSync(dir)) return 0;
  for (const name of fs.readdirSync(dir)) {
    try {
      const stat = fs.statSync(path.join(dir, name));
      if (stat.mtimeMs > hourAgo) count += 1;
    } catch {
      /* ignore */
    }
  }
  return count;
}

async function storeUploadedFile(userId, buffer, originalName) {
  const contentType = sniffImageType(buffer);
  if (!contentType) {
    const err = new Error('Only PNG, JPEG, WebP, or GIF images can be attached.');
    err.status = 415;
    throw err;
  }
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_ATTACHMENT_BYTES) {
    const err = new Error('Screenshots must be under 5 MB.');
    err.status = 413;
    throw err;
  }

  const filename = safeFilename(originalName);
  const pathname = `${attachmentPrefix(userId)}${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${filename}`;
  await saveFile(pathname, buffer, contentType);
  return {
    pathname,
    filename,
    contentType,
    size: buffer.byteLength,
  };
}

/**
 * Store images from chat attachments as ticket screenshots.
 * @param {string} userId
 * @param {Array<{ filename: string, base64: string }>} images
 */
async function storeChatImages(userId, images) {
  const stored = [];
  const skipped = [];

  for (const image of images || []) {
    const buffer = Buffer.from(image.base64, 'base64');
    const contentType = sniffImageType(buffer);
    if (!contentType) {
      skipped.push(`${image.filename} isn't a PNG, JPEG, WebP, or GIF image`);
      continue;
    }
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_ATTACHMENT_BYTES) {
      skipped.push(`${image.filename} is over the 5 MB limit`);
      continue;
    }

    try {
      const attachment = await storeUploadedFile(userId, buffer, image.filename);
      stored.push(attachment);
    } catch (error) {
      console.log('[support] chat image upload failed:', error.message);
      skipped.push(`${image.filename} couldn't be uploaded`);
    }
  }

  return { stored, skipped };
}

module.exports = {
  attachmentPrefix,
  ownsAttachment,
  sniffImageType,
  safeFilename,
  readAttachment,
  deleteAttachments,
  countRecentUploads,
  storeUploadedFile,
  storeChatImages,
  ACCEPTED_ATTACHMENT_TYPES,
};
