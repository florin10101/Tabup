/**
 * Shared receipt AI extraction + Firestore update pipeline.
 * Used by:
 *  - Cloud Function processReceipt (Firestore onCreate)
 *  - Local Express dev fallback (setImmediate when not in production / emulator)
 */

const { db, storage } = require('../config/firebase');
const { getFilePath, isFirebaseStorageConfigured } = require('../utils/storage');
const { normalizeReceiptDate } = require('../utils/duplicate-detection');
const {
  buildReceiptAiContent,
  resolveReceiptMediaType,
  shouldUseMockReceipts,
} = require('../utils/receipt-media');
const { receiptSchema, taxFieldsFromParsed } = require('../utils/receipt-schema');
const { allPagePathnames, mediaTypeFromPathname } = require('../utils/receipt-pages');
const { reconcileExtraction } = require('../utils/receipt-reconciliation');
const { detectPotentialDuplicateSafely } = require('./duplicate-detector');
const { generateTrackedObject } = require('./ai-usage');
const { ACTIVITY_ACTIONS, ACTIVITY_OUTCOMES, ACTIVITY_SOURCES, recordActivitySafely } = require('./activity-log');
const { RECEIPT_SOURCES } = require('../utils/receipt-source');
const { consumeUsage, LimitReachedError } = require('./billing/entitlements');
const MOCK_RECEIPTS = [
  {
    vendorName: 'Whole Foods Market',
    receiptType: 'expense',
    totalAmount: 48.75,
    subtotal: 44.5,
    taxAmount: 4.25,
    tipAmount: null,
    tags: ['Groceries', 'Organic'],
    confidence: 'high',
    lineItems: [
      { name: 'Organic Honeycrisp Apples', quantity: 2.5, quantityUnit: 'lb', unitPrice: 3.49, total: 8.73, isDiscount: false, discounts: null },
      { name: 'Organic Pastured Eggs (1 doz)', quantity: 1, quantityUnit: 'qty', unitPrice: 6.99, total: 6.99, isDiscount: false, discounts: null },
      { name: 'Artisan Sourdough Bread', quantity: 1, quantityUnit: 'qty', unitPrice: 5.49, total: 5.49, isDiscount: false, discounts: null },
      { name: 'Oat Milk (64 fl oz)', quantity: 2, quantityUnit: 'qty', unitPrice: 4.49, total: 8.98, isDiscount: false, discounts: null },
      { name: 'Organic Extra Virgin Olive Oil', quantity: 1, quantityUnit: 'qty', unitPrice: 14.31, total: 14.31, isDiscount: false, discounts: null },
    ],
  },
  {
    vendorName: 'Target',
    receiptType: 'expense',
    totalAmount: 32.4,
    subtotal: 29.8,
    taxAmount: 2.6,
    tipAmount: null,
    tags: ['Supplies', 'Retail'],
    confidence: 'high',
    lineItems: [
      { name: 'Notebook 3-Pack Spiral', quantity: 1, quantityUnit: 'qty', unitPrice: 7.99, total: 7.99, isDiscount: false, discounts: null },
      { name: 'Gel Pens 0.7mm Black (4pk)', quantity: 2, quantityUnit: 'qty', unitPrice: 4.5, total: 9.0, isDiscount: false, discounts: null },
      { name: 'USB-C Fast Charging Cable 6ft', quantity: 1, quantityUnit: 'qty', unitPrice: 12.81, total: 12.81, isDiscount: false, discounts: null },
    ],
  },
  {
    vendorName: 'Blue Bottle Coffee',
    receiptType: 'expense',
    totalAmount: 16.85,
    subtotal: 13.5,
    taxAmount: 1.35,
    tipAmount: 2.0,
    tags: ['Coffee & Cafe', 'Dining'],
    confidence: 'high',
    lineItems: [
      { name: 'Hayes Valley Espresso', quantity: 1, quantityUnit: 'qty', unitPrice: 4.75, total: 4.75, isDiscount: false, discounts: null },
      { name: 'Almond Croissant', quantity: 1, quantityUnit: 'qty', unitPrice: 5.25, total: 5.25, isDiscount: false, discounts: null },
      { name: 'Cold Brew Oat Latte', quantity: 1, quantityUnit: 'qty', unitPrice: 3.5, total: 3.5, isDiscount: false, discounts: null },
    ],
  },
  {
    vendorName: "Trader Joe's",
    receiptType: 'expense',
    totalAmount: 27.6,
    subtotal: 25.2,
    taxAmount: 2.4,
    tipAmount: null,
    tags: ['Groceries', 'Food'],
    confidence: 'high',
    lineItems: [
      { name: 'Mandarin Orange Chicken', quantity: 1, quantityUnit: 'qty', unitPrice: 4.99, total: 4.99, isDiscount: false, discounts: null },
      { name: 'Organic Bananas', quantity: 1, quantityUnit: 'lb', unitPrice: 0.99, total: 0.99, isDiscount: false, discounts: null },
      { name: 'Everything Bagel Seasoning', quantity: 1, quantityUnit: 'qty', unitPrice: 2.49, total: 2.49, isDiscount: false, discounts: null },
      { name: 'Cold Brew Coffee Concentrate', quantity: 1, quantityUnit: 'qty', unitPrice: 8.99, total: 8.99, isDiscount: false, discounts: null },
      { name: 'Dark Chocolate Peanut Butter Cups', quantity: 1, quantityUnit: 'qty', unitPrice: 4.49, total: 4.49, isDiscount: false, discounts: null },
      { name: 'Organic Baby Spinach', quantity: 1, quantityUnit: 'qty', unitPrice: 3.25, total: 3.25, isDiscount: false, discounts: null },
    ],
  },
];

let mockIndex = 0;

function getMockReceiptData() {
  const sample = MOCK_RECEIPTS[mockIndex % MOCK_RECEIPTS.length];
  mockIndex++;
  return {
    ...sample,
    currency: 'USD',
    receiptNumber: null,
    receiptDate: new Date().toISOString().split('T')[0],
  };
}

async function thumbnailFieldsFor(receiptId, userId, buffer, mediaType, filename) {
  if (!userId || !buffer) return {};
  try {
    const { createReceiptThumbnail } = require('./receipt-thumbnail');
    const thumb = await createReceiptThumbnail({
      userId,
      receiptId,
      buffer,
      mediaType,
      filename,
    });
    return thumb || {};
  } catch (err) {
    console.warn('[process-receipt] thumbnail failed:', err.message);
    return {};
  }
}

async function updateReceiptWithData(receiptId, data) {
  console.log('[process-receipt] updating receipt', receiptId, '→ status:', data.processing_status);
  try {
    await db.collection('receipts').doc(receiptId).update(data);
    console.log('[process-receipt] updated receipt', receiptId, 'OK');
  } catch (err) {
    console.error('[process-receipt] failed to update receipt', receiptId, err.message);
    throw err;
  }
}

/**
 * Run OpenAI extraction on a base64-encoded image/PDF.
 * Uses mock data only in local/dev when OPENAI_API_KEY is unset.
 */
async function runAiExtraction(pages, userId) {
  if (!userId) return extractReceipt(pages, userId);

  const reservation = await consumeUsage(userId, 'ai_scan');
  if (!reservation.allowed) throw new LimitReachedError(reservation.payload);

  try {
    const first = await extractReceipt(pages, userId, 'low');
    return await reconcileExtraction(first, (abortSignal) => extractReceipt(pages, userId, 'high', abortSignal));
  } catch (error) {
    await reservation.release();
    throw error;
  }
}

async function extractReceipt(pages, userId, thinkingLevel = 'low', abortSignal) {
  if (!process.env.OPENAI_API_KEY) {
    if (!shouldUseMockReceipts()) {
      throw new Error('OPENAI_API_KEY is not configured');
    }
    console.log('[process-receipt] OPENAI_API_KEY not set - using mock data');
    await new Promise((res) => setTimeout(res, 800));
    return getMockReceiptData();
  }

  const { createOpenAI } = await import('@ai-sdk/openai');

  const openai = createOpenAI();
  const modelId = process.env.OPENAI_MODEL || 'gpt-6-luna';

  const messageContent = buildReceiptAiContent({
    pages,
  });

  // Use the full receipt schema (includes returnByDate) so auto date reminders work.
  const { object } = await generateTrackedObject({
    userId,
    feature: 'receipt_extraction',
    modelId,
    model: openai(modelId),
    schema: receiptSchema,
    messages: [{ role: 'user', content: messageContent }],
    abortSignal,
    providerOptions: { openai: { reasoningEffort: thinkingLevel } },
  });

  if (object && object.receiptDateConfidence === 'low') {
    object.receiptDate = null;
  }
  if (object) {
    object.returnByDate = normalizeReceiptDate(object.returnByDate);
  }

  return object;
}

/**
 * Load receipt file bytes from Firebase Storage or local disk (dev).
 */
async function loadReceiptBuffer(imagePathname) {
  if (!imagePathname) {
    throw new Error('Missing image_pathname');
  }

  if (isFirebaseStorageConfigured()) {
    const bucket = storage.bucket();
    const file = bucket.file(imagePathname);
    const [buf] = await file.download();
    return buf;
  }

  const localPath = getFilePath(imagePathname);
  if (!localPath) {
    throw new Error(`Receipt file not found: ${imagePathname}`);
  }
  return require('fs').readFileSync(localPath);
}

/**
 * Full processing pipeline for a pending receipt.
 * @param {string} receiptId
 * @param {{ fileBuffer?: Buffer, mediaType?: string, imagePathname?: string }} [options]
 *        If fileBuffer is omitted, loads from Storage/disk via imagePathname (or Firestore doc).
 */
async function processReceipt(receiptId, options = {}) {
  console.log('[process-receipt] started for receipt:', receiptId);

  let mediaType = options.mediaType;
  let fileBuffer = options.fileBuffer;
  let imagePathname = options.imagePathname;
  let extraPathnames = options.extraPathnames;
  let userId = options.userId;
  let receiptSource = options.receiptSource;

  if (!fileBuffer || !mediaType || !userId || extraPathnames === undefined) {
    const snap = await db.collection('receipts').doc(receiptId).get();
    if (!snap.exists) {
      throw new Error(`Receipt ${receiptId} not found`);
    }
    const data = snap.data();
    userId = userId || data.user_id;
    receiptSource = receiptSource || data.source;
    mediaType = mediaType || data.media_type;
    imagePathname = imagePathname || data.image_pathname;
    extraPathnames = extraPathnames || data.extra_pathnames || [];
  }

  const activitySource = receiptSource === RECEIPT_SOURCES.EMAIL_UPLOAD
    ? ACTIVITY_SOURCES.EMAIL
    : receiptSource === RECEIPT_SOURCES.SMS_UPLOAD
      ? ACTIVITY_SOURCES.SMS
      : receiptSource === RECEIPT_SOURCES.WEB_UPLOAD
        ? ACTIVITY_SOURCES.WEB : ACTIVITY_SOURCES.APP;
  let failureCode = 'RECEIPT_FILE_LOAD_FAILED';
  let thumbnailFields = {};

  try {
    if (!fileBuffer) {
      fileBuffer = await loadReceiptBuffer(imagePathname);
    }

    mediaType = resolveReceiptMediaType({
      contentType: mediaType,
      filename: imagePathname,
      buffer: fileBuffer,
    }) || mediaType || 'image/jpeg';

    thumbnailFields = await thumbnailFieldsFor(receiptId, userId, fileBuffer, mediaType, imagePathname);

    console.log('[process-receipt] extracting', receiptId, { mediaType, bytes: fileBuffer.length });

    failureCode = 'RECEIPT_PROCESSING_START_FAILED';
    await updateReceiptWithData(receiptId, { processing_status: 'processing', ...thumbnailFields });

    failureCode = 'RECEIPT_EXTRACTION_FAILED';
    const pagePathnames = allPagePathnames(imagePathname, extraPathnames);
    const extraPages = [];
    for (let i = 1; i < pagePathnames.length; i++) {
      const pathname = pagePathnames[i];
      const buffer = await loadReceiptBuffer(pathname);
      extraPages.push({
        base64Content: buffer.toString('base64'),
        mediaType: mediaTypeFromPathname(pathname),
        filename: pathname,
        fileBuffer: buffer,
      });
    }
    const pages = [
      {
        base64Content: fileBuffer.toString('base64'),
        mediaType,
        filename: imagePathname,
        fileBuffer,
      },
      ...extraPages,
    ];
    const parsedData = await runAiExtraction(pages, userId);

    failureCode = 'RECEIPT_SAVE_FAILED';
    if (parsedData) {
      console.log(
        '[process-receipt] extracted for',
        receiptId,
        '- vendor:',
        parsedData.vendorName,
        'amount:',
        parsedData.totalAmount
      );
      await updateReceiptWithData(receiptId, {
        vendor_name: parsedData.vendorName || 'Scanned Receipt',
        total_amount: parsedData.totalAmount ?? null,
        subtotal: parsedData.subtotal ?? null,
        ...taxFieldsFromParsed(parsedData),
        tip_amount: parsedData.tipAmount ?? null,
        receipt_date: normalizeReceiptDate(parsedData.receiptDate),
        currency: parsedData.currency || null,
        receipt_number: parsedData.receiptNumber || null,
        tags: parsedData.tags && parsedData.tags.length > 0 ? parsedData.tags : ['Receipt'],
        confidence: parsedData.confidence || 'high',
        line_items: parsedData.lineItems || [],
        receipt_type: parsedData.receiptType || 'expense',
        return_by_date: parsedData.returnByDate || null,
        return_info: parsedData.returnInfo ?? null,
        processing_status: 'completed',
        processing_error: null,
        ...thumbnailFields,
      });

      // Auto return-deadline signal + budget sweep (best-effort; never fail processing).
      try {
        const snap = await db.collection('receipts').doc(receiptId).get();
        const userId = snap.data()?.user_id;
        if (userId) {
          const { runPostReceiptMonitorHooks } = require('./monitors/sweep');
          await runPostReceiptMonitorHooks(userId, receiptId, {
            vendorName: parsedData.vendorName || null,
            returnByDate: parsedData.returnByDate || null,
            receiptType: parsedData.receiptType || 'expense',
          });
        }
      } catch (monitorErr) {
        console.warn('[process-receipt] monitor hook failed:', monitorErr.message);
      }
    } else {
      await updateReceiptWithData(receiptId, {
        processing_status: 'completed',
        processing_error: null,
        ...thumbnailFields,
      });
    }

    failureCode = 'RECEIPT_POST_PROCESS_FAILED';
    await detectPotentialDuplicateSafely(receiptId);

    console.log('[process-receipt] completed for receipt:', receiptId);
    await recordActivitySafely(userId, {
      action: ACTIVITY_ACTIONS.RECEIPT_PROCESS,
      outcome: ACTIVITY_OUTCOMES.SUCCESS,
      source: activitySource,
      resourceId: receiptId,
      eventId: `receipt-process-${receiptId}-success`,
    });
  } catch (err) {
    console.error('[process-receipt] FAILED for receipt:', receiptId, err.message);
    try {
      await updateReceiptWithData(receiptId, {
        processing_status: 'failed',
        processing_error: err.message || 'Unknown error',
        ...thumbnailFields,
      });
    } catch (updateError) {
      console.error('[process-receipt] Failed to store processing error:', receiptId, updateError);
    }
    await recordActivitySafely(userId, {
      action: ACTIVITY_ACTIONS.RECEIPT_PROCESS,
      outcome: ACTIVITY_OUTCOMES.FAILED,
      source: activitySource,
      resourceId: receiptId,
      eventId: `receipt-process-${receiptId}-failed`,
      errorCode: failureCode,
    });
  }
}

module.exports = {
  processReceipt,
  runAiExtraction,
  updateReceiptWithData,
  loadReceiptBuffer,
};
