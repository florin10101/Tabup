/**
 * Write thumbnail_url for receipts that already have an image or PDF.
 * Downloads the stored file, saves a JPEG preview, and updates only the
 * thumbnail fields. Does not parse or reprocess the receipt.
 *
 * Usage (from apps/backend):
 *   node scripts/backfill-thumbnails.js --dry-run
 *   node scripts/backfill-thumbnails.js
 *   node scripts/backfill-thumbnails.js --limit 20
 */

require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const { db, storage } = require('../config/firebase');
const { getFilePath, isFirebaseStorageConfigured } = require('../utils/storage');
const { canPreviewPath, createReceiptThumbnail } = require('../services/receipt-thumbnail');

// REST avoids the local gRPC client, which cannot verify the certificate
// chain on this workstation. Must be set before the first query.
db.settings({ preferRest: true });

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  if (index === -1) return null;
  return process.argv[index + 1] || null;
}

async function loadReceiptBuffer(pathname) {
  if (isFirebaseStorageConfigured()) {
    const bucket = storage.bucket();
    const [buf] = await bucket.file(pathname).download();
    return buf;
  }
  const localPath = getFilePath(pathname);
  if (!localPath) throw new Error('file not found on disk');
  return require('fs').readFileSync(localPath);
}

function needsThumbnail(data) {
  if (!data || data.thumbnail_url) return false;
  const pathname = data.image_pathname;
  if (!pathname || typeof pathname !== 'string') return false;
  if (!canPreviewPath(pathname)) return false;
  if (pathname.includes('/thumbnails/')) return false;
  return true;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const limit = Number(argValue('--limit') || 0);

  const snapshot = await db.collection('receipts')
    .select('image_pathname', 'thumbnail_url', 'user_id', 'media_type')
    .get();

  const pending = [];
  snapshot.forEach((doc) => {
    const data = doc.data() || {};
    if (needsThumbnail(data)) pending.push({ id: doc.id, ...data });
  });

  const targets = limit > 0 ? pending.slice(0, limit) : pending;
  console.log(`Receipts scanned: ${snapshot.size}`);
  console.log(`Missing a thumbnail: ${pending.length}`);
  console.log(dryRun ? `Dry run: would fill ${targets.length}` : `Filling ${targets.length}`);

  let filled = 0;
  let skipped = 0;
  let failed = 0;

  for (const receipt of targets) {
    if (dryRun) {
      console.log(`would fill ${receipt.id}`);
      continue;
    }
    try {
      const buffer = await loadReceiptBuffer(receipt.image_pathname);
      const thumb = await createReceiptThumbnail({
        userId: receipt.user_id,
        receiptId: receipt.id,
        buffer,
        mediaType: receipt.media_type,
        filename: receipt.image_pathname,
      });
      if (!thumb) {
        skipped += 1;
        console.log(`skip ${receipt.id} (no preview could be made)`);
        continue;
      }
      await db.collection('receipts').doc(receipt.id).update(thumb);
      filled += 1;
      console.log(`filled ${receipt.id}`);
    } catch (err) {
      failed += 1;
      console.warn(`fail ${receipt.id}: ${err.message}`);
    }
  }

  if (!dryRun) {
    console.log(`Done. filled=${filled} skipped=${skipped} failed=${failed}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
