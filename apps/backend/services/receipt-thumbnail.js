/**
 * Small JPEG previews written next to the original receipt file.
 * The browser loads thumbnail_url from an <img> with no Authorization header.
 * Originals stay private. Missing previews keep using /api/receipts/file.
 */

const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { saveFile, isFirebaseStorageConfigured } = require('../utils/storage');

const PREVIEW_MAX_WIDTH = 480;
const PREVIEW_MAX_HEIGHT = 800;
const JPEG_QUALITY = 72;

let pdfjsPromise = null;

function isPdf(mediaType, filename) {
  const type = String(mediaType || '').toLowerCase();
  const name = String(filename || '').toLowerCase();
  return type === 'application/pdf' || type === 'application/x-pdf' || name.endsWith('.pdf');
}

function canPreviewPath(filename) {
  const name = String(filename || '');
  if (!name) return true;
  return !name.startsWith('manual/') && !name.startsWith('mileage/') && !name.startsWith('sms/');
}

function thumbnailPathname(userId, receiptId) {
  return `receipts/${userId}/thumbnails/${receiptId}.jpg`;
}

function firebaseDownloadUrl(bucketName, pathname, token) {
  return `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(pathname)}?alt=media&token=${token}`;
}

function localThumbnailFileUrl(pathname) {
  return `/api/receipts/file?pathname=${encodeURIComponent(pathname)}`;
}

function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist/legacy/build/pdf.mjs').then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(
        require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs'),
      ).href;
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

async function jpegFromImage(buffer) {
  const sharp = require('sharp');
  return sharp(buffer, { failOn: 'none', animated: false, limitInputPixels: 40_000_000 })
    .rotate()
    .resize(PREVIEW_MAX_WIDTH, PREVIEW_MAX_HEIGHT, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: JPEG_QUALITY })
    .toBuffer();
}

async function jpegFromPdf(buffer) {
  const pdfjs = await loadPdfjs();
  const { createCanvas } = require('@napi-rs/canvas');
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    disableWorkerRendering: true,
    useSystemFonts: true,
    isEvalSupported: false,
  }).promise;

  try {
    const page = await doc.getPage(1);
    try {
      const base = page.getViewport({ scale: 1 });
      const width = base.width || PREVIEW_MAX_WIDTH;
      const height = base.height || PREVIEW_MAX_HEIGHT;
      const scale = Math.min(PREVIEW_MAX_WIDTH / width, PREVIEW_MAX_HEIGHT / height);
      const viewport = page.getViewport({ scale: Math.max(scale, 0.1) });
      const canvas = createCanvas(
        Math.max(1, Math.ceil(viewport.width)),
        Math.max(1, Math.ceil(viewport.height)),
      );
      const context = canvas.getContext('2d');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, viewport }).promise;
      return canvas.toBuffer('image/jpeg', JPEG_QUALITY);
    } finally {
      if (typeof page.cleanup === 'function') await page.cleanup();
    }
  } finally {
    if (typeof doc.cleanup === 'function') await doc.cleanup();
  }
}

/**
 * @returns {Promise<Buffer|null>}
 */
async function renderPreviewJpeg(buffer, mediaType, filename) {
  if (!buffer || !buffer.length) return null;
  if (!canPreviewPath(filename)) return null;
  try {
    const jpeg = isPdf(mediaType, filename)
      ? await jpegFromPdf(buffer)
      : await jpegFromImage(buffer);
    if (!jpeg || !jpeg.length) return null;
    return jpeg;
  } catch (err) {
    console.warn('[receipt-thumbnail] preview render failed:', err.message);
    return null;
  }
}

async function saveThumbnail(pathname, jpeg) {
  if (isFirebaseStorageConfigured()) {
    const { storage } = require('../config/firebase');
    const bucket = storage.bucket();
    if (!bucket || !bucket.name) {
      throw new Error('Firebase Storage bucket is not available');
    }
    const token = crypto.randomUUID();
    await bucket.file(pathname).save(jpeg, {
      metadata: {
        contentType: 'image/jpeg',
        cacheControl: 'public, max-age=31536000',
        metadata: { firebaseStorageDownloadTokens: token },
      },
      resumable: false,
    });
    return firebaseDownloadUrl(bucket.name, pathname, token);
  }

  await saveFile(pathname, jpeg, 'image/jpeg');
  return localThumbnailFileUrl(pathname);
}

/**
 * Writes a preview and returns the receipt fields to store.
 * Returns null when no preview could be made; callers keep the file-route fallback.
 */
async function createReceiptThumbnail({ userId, receiptId, buffer, mediaType, filename }) {
  if (!userId || !receiptId) return null;
  const jpeg = await renderPreviewJpeg(buffer, mediaType, filename);
  if (!jpeg) return null;
  const pathname = thumbnailPathname(userId, receiptId);
  const thumbnail_url = await saveThumbnail(pathname, jpeg);
  return { thumbnail_pathname: pathname, thumbnail_url };
}

module.exports = {
  PREVIEW_MAX_WIDTH,
  PREVIEW_MAX_HEIGHT,
  canPreviewPath,
  thumbnailPathname,
  firebaseDownloadUrl,
  localThumbnailFileUrl,
  renderPreviewJpeg,
  createReceiptThumbnail,
};
