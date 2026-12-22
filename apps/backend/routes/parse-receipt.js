const express = require('express');
const multipart = require('../middleware/multipart');
const { requireAuth } = require('../middleware/auth');
const { db } = require('../config/firebase');
const { RECEIPT_SOURCES } = require('../utils/receipt-source');
const { normalizeReceiptDate } = require('../utils/duplicate-detection');
const {
  buildReceiptAiContent,
  resolveReceiptMediaType,
  shouldUseMockReceipts,
} = require('../utils/receipt-media');
const {
  detectPotentialDuplicateSafely,
  findExactFileDuplicate,
  hashFile,
} = require('../services/duplicate-detector');
const { receiptSchema, taxFieldsFromParsed } = require('../utils/receipt-schema');
const { runPostReceiptMonitorHooks } = require('../services/monitors/sweep');
const { generateTrackedObject } = require('../services/ai-usage');
const { checkScanCapacity, consumeUsage } = require('../services/billing/entitlements');
const { reconcileExtraction } = require('../utils/receipt-reconciliation');

const router = express.Router();

// ---------- Realistic Mock Receipts for Testing ----------
const MOCK_RECEIPTS = [
  {
    vendorName: "Whole Foods Market",
    receiptType: "expense",
    totalAmount: 48.75,
    subtotal: 44.50,
    taxAmount: 4.25,
    tipAmount: null,
    tags: ["Groceries", "Organic"],
    confidence: "high",
    lineItems: [
      { name: "Organic Honeycrisp Apples", quantity: 2.5, quantityUnit: "lb", unitPrice: 3.49, total: 8.73, isDiscount: false, discounts: null },
      { name: "Organic Pastured Eggs (1 doz)", quantity: 1, quantityUnit: "qty", unitPrice: 6.99, total: 6.99, isDiscount: false, discounts: null },
      { name: "Artisan Sourdough Bread", quantity: 1, quantityUnit: "qty", unitPrice: 5.49, total: 5.49, isDiscount: false, discounts: null },
      { name: "Oat Milk (64 fl oz)", quantity: 2, quantityUnit: "qty", unitPrice: 4.49, total: 8.98, isDiscount: false, discounts: null },
      { name: "Organic Extra Virgin Olive Oil", quantity: 1, quantityUnit: "qty", unitPrice: 14.31, total: 14.31, isDiscount: false, discounts: null }
    ]
  },
  {
    vendorName: "Target",
    receiptType: "expense",
    totalAmount: 32.40,
    subtotal: 29.80,
    taxAmount: 2.60,
    tipAmount: null,
    tags: ["Supplies", "Retail"],
    confidence: "high",
    lineItems: [
      { name: "Notebook 3-Pack Spiral", quantity: 1, quantityUnit: "qty", unitPrice: 7.99, total: 7.99, isDiscount: false, discounts: null },
      { name: "Gel Pens 0.7mm Black (4pk)", quantity: 2, quantityUnit: "qty", unitPrice: 4.50, total: 9.00, isDiscount: false, discounts: null },
      { name: "USB-C Fast Charging Cable 6ft", quantity: 1, quantityUnit: "qty", unitPrice: 12.81, total: 12.81, isDiscount: false, discounts: null }
    ]
  },
  {
    vendorName: "Blue Bottle Coffee",
    receiptType: "expense",
    totalAmount: 16.85,
    subtotal: 13.50,
    taxAmount: 1.35,
    tipAmount: 2.00,
    tags: ["Coffee & Cafe", "Dining"],
    confidence: "high",
    lineItems: [
      { name: "Hayes Valley Espresso", quantity: 1, quantityUnit: "qty", unitPrice: 4.75, total: 4.75, isDiscount: false, discounts: null },
      { name: "Almond Croissant", quantity: 1, quantityUnit: "qty", unitPrice: 5.25, total: 5.25, isDiscount: false, discounts: null },
      { name: "Cold Brew Oat Latte", quantity: 1, quantityUnit: "qty", unitPrice: 3.50, total: 3.50, isDiscount: false, discounts: null }
    ]
  },
  {
    vendorName: "Trader Joe's",
    receiptType: "expense",
    totalAmount: 27.60,
    subtotal: 25.20,
    taxAmount: 2.40,
    tipAmount: null,
    tags: ["Groceries", "Food"],
    confidence: "high",
    lineItems: [
      { name: "Mandarin Orange Chicken", quantity: 1, quantityUnit: "qty", unitPrice: 4.99, total: 4.99, isDiscount: false, discounts: null },
      { name: "Organic Bananas", quantity: 1, quantityUnit: "lb", unitPrice: 0.99, total: 0.99, isDiscount: false, discounts: null },
      { name: "Everything Bagel Seasoning", quantity: 1, quantityUnit: "qty", unitPrice: 2.49, total: 2.49, isDiscount: false, discounts: null },
      { name: "Cold Brew Coffee Concentrate", quantity: 1, quantityUnit: "qty", unitPrice: 8.99, total: 8.99, isDiscount: false, discounts: null },
      { name: "Dark Chocolate Peanut Butter Cups", quantity: 1, quantityUnit: "qty", unitPrice: 4.49, total: 4.49, isDiscount: false, discounts: null },
      { name: "Organic Baby Spinach", quantity: 1, quantityUnit: "qty", unitPrice: 3.25, total: 3.25, isDiscount: false, discounts: null }
    ]
  }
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

router.post('/', requireAuth, multipart.single('file'), async (req, res) => {
  try {
    const uid = req.user?.uid || 'anonymous';
    let mediaType = 'image/jpeg';
    let base64Content = null;
    let processedImageData = null;

    // 1. Support multipart/form-data
    if (req.file) {
      mediaType = req.file.mimetype || 'image/jpeg';
      base64Content = req.file.buffer.toString('base64');
      processedImageData = `data:${mediaType};base64,${base64Content}`;
    }
    // 2. Support JSON body (base64)
    else if (req.body && (req.body.imageData || req.body.file)) {
      const rawImage = req.body.imageData || req.body.file;
      mediaType = req.body.mediaType || 'image/jpeg';

      if (typeof rawImage === 'string') {
        if (!rawImage.startsWith('data:')) {
          processedImageData = `data:${mediaType};base64,${rawImage}`;
          base64Content = rawImage;
        } else {
          processedImageData = rawImage;
          const prefixIndex = rawImage.indexOf(';base64,');
          if (prefixIndex === -1) {
            return res.status(400).json({ error: 'Invalid image data format.' });
          }
          base64Content = rawImage.slice(prefixIndex + 8);
        }
      }
    }

    if (!base64Content && !req.file) {
      return res.status(400).json({ error: 'No file or image data provided' });
    }

    const fileBuffer = req.file?.buffer || Buffer.from(base64Content, 'base64');
    mediaType = resolveReceiptMediaType({
      contentType: mediaType,
      filename: req.file?.originalname,
      buffer: fileBuffer,
    }) || mediaType || 'image/jpeg';
    const fileHash = hashFile(fileBuffer);
    const exactDuplicate = await findExactFileDuplicate(uid, fileHash);
    if (exactDuplicate) {
      return res.status(409).json({
        error: 'Duplicate receipt file',
        message: 'This exact receipt file has already been uploaded.',
        duplicateType: 'file_hash',
        existingReceiptId: exactDuplicate.id,
      });
    }

    const capacity = await checkScanCapacity(uid);
    if (!capacity.allowed) return res.status(402).json(capacity.payload);

    let processedOutput = null;

    // If OpenAI API key is available, run AI extraction
    if (process.env.OPENAI_API_KEY && base64Content) {
      const reservation = await consumeUsage(uid, 'ai_scan');
      if (!reservation.allowed) return res.status(402).json(reservation.payload);
      try {
        const { createOpenAI } = await import('@ai-sdk/openai');

        const openai = createOpenAI();
        const modelId = process.env.OPENAI_MODEL || 'gpt-6-luna';
        const messageContent = buildReceiptAiContent({
          base64Content,
          mediaType,
          filename: req.file?.originalname,
          fileBuffer,
        });

        const extractOnce = async (thinkingLevel, abortSignal) => {
          const { object } = await generateTrackedObject({
            userId: uid,
            feature: 'receipt_extraction',
            modelId,
            model: openai(modelId),
            schema: receiptSchema,
            messages: [{ role: 'user', content: messageContent }],
            abortSignal,
            providerOptions: { openai: { reasoningEffort: thinkingLevel } },
          });
          return object;
        };

        const object = await reconcileExtraction(
          await extractOnce('low'),
          (abortSignal) => extractOnce('high', abortSignal),
        );

        if (object) {
          processedOutput = {
            ...object,
            receiptDate: object.receiptDateConfidence === 'low' ? null : object.receiptDate,
            returnByDate: normalizeReceiptDate(object.returnByDate),
          };
        }
      } catch (aiErr) {
        await reservation.release();
        console.warn('AI receipt extraction failed:', aiErr.message);
        return res.status(500).json({ error: 'Failed to process receipt. Please try again.' });
      }
    }

    if (!processedOutput) {
      if (!shouldUseMockReceipts()) {
        return res.status(500).json({ error: 'Failed to process receipt. Please try again.' });
      }
      processedOutput = getMockReceiptData();
    }

    const fileExt = mediaType === 'application/pdf' ? 'pdf' : 'jpg';
    const imagePathname = `receipts/${uid}/${Date.now()}.${fileExt}`;

    const { saveFile } = require('../utils/storage');
    if (req.file) {
      await saveFile(imagePathname, req.file.buffer, mediaType);
    } else if (base64Content) {
      await saveFile(imagePathname, base64Content, mediaType);
    }

    const receiptData = {
      user_id: uid,
      vendor_name: processedOutput.vendorName || 'Scanned Receipt',
      total_amount: processedOutput.totalAmount ?? null,
      subtotal: processedOutput.subtotal ?? null,
      ...taxFieldsFromParsed(processedOutput),
      tip_amount: processedOutput.tipAmount ?? null,
      line_items: processedOutput.lineItems || [],
      tags: processedOutput.tags && processedOutput.tags.length > 0 ? processedOutput.tags : ['Receipt'],
      confidence: processedOutput.confidence || 'high',
      image_pathname: imagePathname,
      receipt_date: normalizeReceiptDate(processedOutput.receiptDate),
      currency: processedOutput.currency || null,
      receipt_number: processedOutput.receiptNumber || null,
      receipt_type: processedOutput.receiptType || 'expense',
      return_by_date: normalizeReceiptDate(processedOutput.returnByDate) || null,
      return_info: processedOutput.returnInfo ?? null,
      file_hash: fileHash,
      processing_status: 'completed',
      source: RECEIPT_SOURCES.WEB_UPLOAD,
      created_at: new Date().toISOString(),
    };

    const docRef = await db.collection('receipts').add(receiptData);
    try {
      const { createReceiptThumbnail } = require('../services/receipt-thumbnail');
      const thumb = await createReceiptThumbnail({
        userId: uid,
        receiptId: docRef.id,
        buffer: fileBuffer,
        mediaType,
        filename: imagePathname,
      });
      if (thumb) await docRef.update(thumb);
    } catch (thumbErr) {
      console.warn('[parse-receipt] thumbnail failed:', thumbErr.message);
    }
    await detectPotentialDuplicateSafely(docRef.id);
    await runPostReceiptMonitorHooks(uid, docRef.id, {
      vendorName: receiptData.vendor_name,
      returnByDate: receiptData.return_by_date,
      receiptType: receiptData.receipt_type,
    });
    const saved = await docRef.get();
    const savedReceipt = { id: saved.id, ...saved.data() };
    res.json({
      success: true,
      receipt: savedReceipt,
      data: savedReceipt,
    });
  } catch (error) {
    console.error('Receipt parsing error:', error);
    const message = error.message || 'Failed to process receipt. Please try again.';
    const isStorageError =
      /Firebase Storage|FIREBASE_STORAGE_BUCKET|save file locally/i.test(message);
    res.status(500).json({
      error: isStorageError ? message : 'Failed to process receipt. Please try again.',
    });
  }
});

module.exports = router;
