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
const { ACCEPTED_FILE_TYPES } = require('../utils/receipt-schema');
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

router.post('/', requireAuth, multipart.single('file'), async (req, res) => {
  let receiptId = null;
  try {
    const uid = req.user.uid;

    if (!req.file) {
      await recordActivitySafely(uid, {
        action: ACTIVITY_ACTIONS.RECEIPT_UPLOAD,
        outcome: ACTIVITY_OUTCOMES.FAILED,
        source: activitySourceFromRequest(req),
        errorCode: 'UPLOAD_MISSING_FILE',
        httpStatus: 400,
      });
      return res.status(400).json({ error: 'No file provided' });
    }

    const mediaType = req.file.mimetype || 'application/octet-stream';

    if (!ACCEPTED_FILE_TYPES.includes(mediaType)) {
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

    const fileHash = hashFile(req.file.buffer);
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

    const pathname = `receipts/${uid}/${Date.now()}-${req.file.originalname || 'photo.jpg'}`;

    const { saveFile } = require('../utils/storage');
    await saveFile(pathname, req.file.buffer, mediaType);

    const pendingData = {
      user_id: uid,
      image_pathname: pathname,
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
        created_at: pendingData.created_at,
      },
    });

    // Dev-only: Cloud Functions freeze after response; production uses processReceipt trigger
    if (shouldRunLocalBackground()) {
      console.log('[upload] Local dev fallback - processing after response');
      setImmediate(() => {
        processReceipt(receiptId, {
          fileBuffer: req.file.buffer,
          mediaType,
          imagePathname: pathname,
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
