/**
 * POST /api/receipts/background-upload
 *
 * Handles receipt upload:
 *  1. Accepts multipart file
 *  2. Validates file type
 *  3. Creates a "pending" receipt in Firestore and returns immediately
 *  4. AI extraction runs via Cloud Function processReceipt (Firestore onCreate),
 *     or via a local-only setImmediate fallback when not in production
 */

const express = require('express');
const multipart = require('../middleware/multipart');
const crypto = require('crypto');
const { ACCEPTED_FILE_TYPES } = require('../utils/receipt-schema');
const { MAX_PHOTOS_PER_BATCH } = require('../utils/receipt-pages');
const { requireAuth } = require('../middleware/auth');
const { db } = require('../config/firebase');
const { processReceipt } = require('../services/process-receipt');
const { ACTIVITY_ACTIONS, ACTIVITY_OUTCOMES, recordActivitySafely } = require('../services/activity-log');
const { activitySourceFromRequest } = require('../utils/activity-source');
const { RECEIPT_SOURCES } = require('../utils/receipt-source');
const { findExactFileDuplicate, hashFile } = require('../services/duplicate-detector');
const { checkScanCapacity } = require('../services/billing/entitlements');

const router = express.Router();

/**
 * Local Express without Functions emulator: process after response.
 * Skip on Cloud Functions/Run, emulator, and production (Firestore trigger handles it).
 */
function shouldRunLocalBackground() {
  if (process.env.FUNCTION_TARGET || process.env.K_SERVICE) return false;
  if (process.env.FUNCTIONS_EMULATOR) return false;
  if (process.env.NODE_ENV === 'production') return false;
  return true;
}

router.post('/', requireAuth, multipart.array('file'), async (req, res) => {
  let receiptId = null;
  try {
    const uid = req.user.uid;
    const files = Array.isArray(req.files) && req.files.length > 0 ? req.files : (req.file ? [req.file] : []);

    if (files.length === 0) {
      await recordActivitySafely(uid, {
        action: ACTIVITY_ACTIONS.RECEIPT_UPLOAD,
        outcome: ACTIVITY_OUTCOMES.FAILED,
        source: activitySourceFromRequest(req),
        errorCode: 'UPLOAD_MISSING_FILE',
        httpStatus: 400,
      });
      return res.status(400).json({ error: 'No file provided' });
    }
    if (files.length > MAX_PHOTOS_PER_BATCH) {
      return res.status(400).json({ error: 'Too many pages for one expense' });
    }

    const mediaType = files[0].mimetype || 'application/octet-stream';

    if (files.some((file) => !ACCEPTED_FILE_TYPES.includes(file.mimetype || ''))) {
      await recordActivitySafely(uid, {
        action: ACTIVITY_ACTIONS.RECEIPT_UPLOAD,
        outcome: ACTIVITY_OUTCOMES.FAILED,
        source: activitySourceFromRequest(req),
        errorCode: 'UPLOAD_INVALID_FILE_TYPE',
        httpStatus: 400,
      });
      return res.status(400).json({
        error: `Invalid file type. Accepted types: ${ACCEPTED_FILE_TYPES.join(', ')}`,
      });
    }

    const capacity = await checkScanCapacity(uid);
    if (!capacity.allowed) return res.status(402).json(capacity.payload);

    const pageHashes = files.map((file) => hashFile(file.buffer));
    const fileHash = pageHashes.length === 1
      ? pageHashes[0]
      : crypto.createHash('sha256').update(pageHashes.join(':')).digest('hex');
    const exactDuplicate = await findExactFileDuplicate(uid, fileHash);
    if (exactDuplicate) {
      await recordActivitySafely(uid, {
        action: ACTIVITY_ACTIONS.RECEIPT_UPLOAD,
        outcome: ACTIVITY_OUTCOMES.FAILED,
        source: activitySourceFromRequest(req),
        errorCode: 'UPLOAD_DUPLICATE_FILE',
        httpStatus: 409,
      });
      return res.status(409).json({
        error: 'Duplicate receipt file',
        message: 'This exact receipt file has already been uploaded.',
        duplicateType: 'file_hash',
        existingReceiptId: exactDuplicate.id,
      });
    }

    const timestamp = Date.now();
    const pathnames = files.map((file, index) =>
      `receipts/${uid}/${timestamp}-p${index}-${file.originalname || 'photo.jpg'}`
    );
    const pathname = pathnames[0];
    const extraPathnames = pathnames.slice(1);

    const { saveFile } = require('../utils/storage');
    await Promise.all(files.map((file, index) => saveFile(pathnames[index], file.buffer, file.mimetype || mediaType)));

    const pendingData = {
      user_id: uid,
      image_pathname: pathname,
      extra_pathnames: extraPathnames,
      media_type: mediaType,
      vendor_name: null,
      total_amount: null,
      tags: [],
      processing_status: 'pending',
      source: RECEIPT_SOURCES.WEB_UPLOAD,
      file_hash: fileHash,
      created_at: new Date().toISOString(),
    };

    const docRef = await db.collection('receipts').add(pendingData);
    receiptId = docRef.id;

    console.log('[upload] Created pending receipt:', receiptId);

    await recordActivitySafely(uid, {
      action: ACTIVITY_ACTIONS.RECEIPT_UPLOAD,
      outcome: ACTIVITY_OUTCOMES.ACCEPTED,
      source: activitySourceFromRequest(req),
      resourceId: receiptId,
      eventId: `receipt-upload-${receiptId}`,
    });

    res.json({
      success: true,
      receipt: {
        id: receiptId,
        processing_status: 'pending',
        image_pathname: pathname,
        extra_pathnames: extraPathnames,
        created_at: pendingData.created_at,
      },
    });

    // Dev-only: Cloud Functions freeze after response; production uses processReceipt trigger
    if (shouldRunLocalBackground()) {
      console.log('[upload] Local dev fallback - processing after response');
      setImmediate(() => {
        processReceipt(receiptId, {
          fileBuffer: files[0].buffer,
          mediaType,
          imagePathname: pathname,
          extraPathnames,
        }).catch((err) => {
          console.error('[upload] Unhandled background error:', err.message);
        });
      });
    }
  } catch (err) {
    console.error('[upload] Route error:', err.message);
    if (!res.headersSent) {
      await recordActivitySafely(req.user.uid, {
        action: ACTIVITY_ACTIONS.RECEIPT_UPLOAD,
        outcome: ACTIVITY_OUTCOMES.FAILED,
        source: activitySourceFromRequest(req),
        resourceId: receiptId,
        errorCode: 'UPLOAD_FAILED',
        httpStatus: 500,
      });
      res.status(500).json({ error: 'Upload failed', details: err.message });
    }
  }
});

module.exports = router;
