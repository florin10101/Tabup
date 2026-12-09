const fs = require('fs');
const path = require('path');

const UPLOADS_DIR = path.join(__dirname, '../uploads');

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function isFirebaseStorageConfigured() {
  return Boolean(process.env.STORAGE_BUCKET?.trim());
}

/** Local disk is only allowed when the bucket env var is unset, and only outside production. */
function allowLocalDiskFallback() {
  return process.env.NODE_ENV !== 'production';
}

function toBuffer(bufferOrBase64) {
  if (Buffer.isBuffer(bufferOrBase64)) {
    return bufferOrBase64;
  }
  if (typeof bufferOrBase64 === 'string') {
    const base64Data = bufferOrBase64.replace(/^data:image\/\w+;base64,/, '');
    return Buffer.from(base64Data, 'base64');
  }
  return null;
}

function saveLocalFile(pathname, buf) {
  const fullPath = path.join(UPLOADS_DIR, pathname);
  ensureDir(path.dirname(fullPath));
  fs.writeFileSync(fullPath, buf);
}

async function saveToFirebase(pathname, buf, contentType) {
  const { storage } = require('../config/firebase');
  const bucket = storage.bucket();

  if (!bucket || !bucket.name) {
    throw new Error('Firebase Storage bucket is not available');
  }

  const file = bucket.file(pathname);
  await file.save(buf, {
    metadata: { contentType: contentType || 'image/jpeg' },
    resumable: false,
  });
}

/**
 * Prefer Firebase Storage. If FIREBASE_STORAGE_BUCKET is unset, fall back to local
 * disk only in non-production (local development). Otherwise throw.
 */
async function saveFile(pathname, bufferOrBase64, contentType) {
  const buf = toBuffer(bufferOrBase64);
  if (!buf) {
    throw new Error('No file data provided');
  }

  if (isFirebaseStorageConfigured()) {
    try {
      await saveToFirebase(pathname, buf, contentType);
      return { storage: 'firebase', pathname };
    } catch (err) {
      console.error('[storage] Firebase Storage upload failed:', err.message);
      throw new Error(`Failed to upload to Firebase Storage: ${err.message}`);
    }
  }

  if (allowLocalDiskFallback()) {
    console.warn(
      '[storage] FIREBASE_STORAGE_BUCKET is not set - saving to local disk (development only)'
    );
    try {
      saveLocalFile(pathname, buf);
      return { storage: 'local', pathname };
    } catch (err) {
      console.error('[storage] Local disk save failed:', err.message);
      throw new Error(`Failed to save file locally: ${err.message}`);
    }
  }

  throw new Error(
    'Firebase Storage is not configured. Set FIREBASE_STORAGE_BUCKET.'
  );
}

/**
 * Get absolute path of a locally stored file (dev fallback only).
 */
function getFilePath(pathname) {
  if (!pathname) return null;
  const safePath = path.normalize(pathname).replace(/^(\.\.[\/\\])+/, '');
  const fullPath = path.join(UPLOADS_DIR, safePath);
  if (fs.existsSync(fullPath)) {
    return fullPath;
  }
  return null;
}

/**
 * Delete every object under a storage prefix (e.g. receipts/{userId}/).
 * Best-effort: logs errors but does not throw.
 */
async function deletePrefix(prefix) {
  const normalized = String(prefix || '').replace(/^\/+/, '').replace(/\/?$/, '/');
  if (!normalized || normalized === '/') return { deleted: 0 };

  let deleted = 0;

  if (isFirebaseStorageConfigured()) {
    try {
      const { storage } = require('../config/firebase');
      const bucket = storage.bucket();
      const [files] = await bucket.getFiles({ prefix: normalized });
      await Promise.all(
        files.map(async (file) => {
          try {
            await file.delete({ ignoreNotFound: true });
            deleted += 1;
          } catch (err) {
            console.error('[storage] Failed to delete', file.name, err.message);
          }
        }),
      );
    } catch (err) {
      console.error('[storage] deletePrefix Firebase failed:', err.message);
    }
  }

  if (allowLocalDiskFallback()) {
    const fullDir = path.join(UPLOADS_DIR, normalized);
    if (fs.existsSync(fullDir)) {
      try {
        fs.rmSync(fullDir, { recursive: true, force: true });
      } catch (err) {
        console.error('[storage] deletePrefix local failed:', err.message);
      }
    }
  }

  return { deleted };
}

module.exports = {
  UPLOADS_DIR,
  saveFile,
  getFilePath,
  deletePrefix,
  isFirebaseStorageConfigured,
  allowLocalDiskFallback,
};
