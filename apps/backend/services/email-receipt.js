const { db } = require('../config/firebase');
const { getEmailPreviewHtml, getEmailReceiptContent, getForwardedFromNote } = require('../utils/email-content');
const { RECEIPT_SOURCES } = require('../utils/receipt-source');
const { normalizeCurrency, normalizeReceiptDate } = require('../utils/duplicate-detection');
const { detectPotentialDuplicateSafely } = require('./duplicate-detector');
const { runPostReceiptMonitorHooks } = require('./monitors/sweep');
const { generateTrackedObject } = require('./ai-usage');
const { ACTIVITY_ACTIONS, ACTIVITY_OUTCOMES, ACTIVITY_SOURCES, recordActivitySafely } = require('./activity-log');
const { inboundActivityId } = require('../utils/inbound-activity-id');

async function recordEmailTextOutcome(payload, outcome, { receiptId, errorCode } = {}) {
  await recordActivitySafely(payload.userId, {
    action: ACTIVITY_ACTIONS.EMAIL_TEXT,
    outcome,
    source: ACTIVITY_SOURCES.EMAIL,
    providerRef: payload.emailId,
    resourceId: receiptId,
    errorCode,
    eventId: inboundActivityId('email-text', payload.emailId, outcome),
  });
}

function getDraftExtraction(subject, body) {
  const content = `${subject}\n${body}`;
  const looksLikeExpense = /\b(bought|paid|spent|purchase|expense|cost|total|receipt|invoice|for)\b/i.test(content) &&
    /\d/.test(content);

  return {
    isExpense: looksLikeExpense,
    vendorName: null,
    totalAmount: null,
    receiptDate: null,
    currency: null,
    receiptNumber: null,
    description: body || subject,
    tags: ['Email Entry', 'Needs Review'],
    confidence: 'low',
    lineItems: [],
    receiptType: 'expense',
    returnByDate: null,
  };
}

async function extractEmailExpense(subject, body, userId) {
  if (!process.env.OPENAI_API_KEY) {
    console.warn('[email-entry] OPENAI_API_KEY is not configured; creating a review draft');
    return getDraftExtraction(subject, body);
  }

  const { createOpenAI } = await import('@ai-sdk/openai');
  const { z } = await import('zod');

  const schema = z.object({
    isExpense: z.boolean(),
    vendorName: z.string().nullable(),
    totalAmount: z.number().nullable(),
    receiptDate: z.string().nullable(),
    currency: z.string().nullable(),
    receiptNumber: z.string().nullable(),
    description: z.string().nullable(),
    tags: z.array(z.string()).max(3),
    confidence: z.enum(['high', 'medium', 'low']),
    receiptType: z.enum(['expense', 'return']).nullable(),
    returnByDate: z
      .string()
      .nullable()
      .describe(
        "Return/exchange deadline YYYY-MM-DD if the email/receipt text itself states a return policy with an explicit date or day window. Resolve day windows from receiptDate. Null if none is stated - do not invent store defaults.",
      ),
    lineItems: z.array(z.object({
      name: z.string(),
      quantity: z.number().positive().nullable(),
      quantityUnit: z.enum(['qty', 'gal', 'lb', 'oz', 'kg', 'g', 'L', 'mL', 'ft', 'in', 'yd', 'm']).nullable(),
      unitPrice: z.number().nullable(),
      total: z.number().nullable(),
    })),
  });

  const openai = createOpenAI();
  const modelId = process.env.OPENAI_MODEL || 'gpt-6-luna';
  // v0 has no separate email-text prompt: body-only emails are converted to PDF
  // and run through RECEIPT_EXTRACTION_PROMPT. For Tab Up's text-entry path,
  // mirror the v0 SMS text prompt and also capture printed return deadlines.
  const prompt = `Extract receipt information from this email. The user is sending their receipt details via email.

Subject: "${subject}"
Email body: "${body}"

Extract vendor name, total amount, date if mentioned, line items, and any return/exchange deadline that is explicitly stated in the text (returnByDate as YYYY-MM-DD). If a day window is stated (e.g. "30-day returns") and receiptDate is known, compute returnByDate from that. If the text doesn't contain valid receipt information, return empty values. Do not invent a return policy.`

  const { object } = await generateTrackedObject({
    userId,
    feature: 'email_receipt',
    modelId,
    model: openai(modelId),
    schema,
    prompt,
  });

  // v0 does not use isExpense; treat empty extractions as non-expense so we can ignore them.
  const hasSignal =
    !!object.vendorName ||
    object.totalAmount != null ||
    (Array.isArray(object.lineItems) && object.lineItems.length > 0);
  return {
    ...object,
    isExpense: hasSignal,
  };
}

function getEmailReceiptId(emailId) {
  const safeId = String(emailId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!safeId) throw new Error('Invalid inbound email ID');
  return `email_${safeId}`;
}

async function processEmailTextReceiptCore(payload) {
  const receiptRef = db.collection('receipts').doc(getEmailReceiptId(payload.emailId));
  const existing = await receiptRef.get();
  if (existing.exists) {
    return { status: 'duplicate', receiptId: receiptRef.id };
  }

  const content = getEmailReceiptContent(payload);
  if (!content.subject && !content.body) {
    await recordEmailTextOutcome(payload, ACTIVITY_OUTCOMES.IGNORED, {
      errorCode: 'EMAIL_NO_TEXT_CONTENT',
    });
    return { status: 'ignored', reason: 'Email has no text content' };
  }

  const extraction = await extractEmailExpense(content.subject, content.body, payload.userId);
  if (!extraction?.isExpense) {
    await recordEmailTextOutcome(payload, ACTIVITY_OUTCOMES.IGNORED, {
      errorCode: 'EMAIL_NOT_AN_EXPENSE',
    });
    return { status: 'ignored', reason: 'Email was not recognized as an expense' };
  }

  const needsReview = !extraction.vendorName || extraction.totalAmount == null ||
    extraction.lineItems.some((item) => item.total == null);
  const tags = [...new Set([
    'Email Entry',
    ...(extraction.tags || []),
    ...(needsReview ? ['Needs Review'] : []),
  ])];
  const lineItems = extraction.lineItems.map((item) => ({
    name: item.name,
    quantity: item.quantity ?? 1,
    quantityUnit: item.quantityUnit || 'qty',
    unitPrice: item.unitPrice ?? 0,
    total: item.total ?? 0,
    isDiscount: false,
    discounts: null,
  }));
  const now = new Date().toISOString();
  const receiptDate = normalizeReceiptDate(extraction.receiptDate);
  const currency = normalizeCurrency(extraction.currency);

  const receiptType = extraction.receiptType || 'expense';
  const returnByDate = normalizeReceiptDate(extraction.returnByDate);

  const receiptData = {
    user_id: payload.userId,
    vendor_name: extraction.vendorName || 'Email Expense',
    total_amount: extraction.totalAmount ?? null,
    subtotal: null,
    tax_amount: null,
    tip_amount: null,
    line_items: lineItems,
    tags,
    confidence: extraction.confidence || 'low',
    image_pathname: null,
    media_type: null,
    notes: getForwardedFromNote(payload.senderDisplay || payload.fromAddress),
    receipt_date: receiptDate,
    currency,
    receipt_number: extraction.receiptNumber || null,
    receipt_type: receiptType,
    return_by_date: returnByDate,
    source: RECEIPT_SOURCES.EMAIL_ENTRY,
    source_email_id: payload.emailId,
    sender_email: payload.fromAddress || null,
    recipient_email: payload.toAddress || null,
    email_sender_display: payload.senderDisplay || payload.fromAddress || null,
    email_recipient_display: payload.recipientDisplay || payload.toAddress || null,
    email_subject: content.subject || null,
    email_body: content.body || null,
    email_html: getEmailPreviewHtml(payload),
    email_received_at: payload.receivedAt || now,
    processing_status: 'completed',
    created_at: payload.receivedAt || now,
  };

  const created = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(receiptRef);
    if (snapshot.exists) return false;
    transaction.create(receiptRef, receiptData);
    return true;
  });

  if (created) {
    await detectPotentialDuplicateSafely(receiptRef.id);
    await runPostReceiptMonitorHooks(payload.userId, receiptRef.id, {
      vendorName: receiptData.vendor_name,
      returnByDate,
      receiptType,
    });
    await recordEmailTextOutcome(payload, ACTIVITY_OUTCOMES.SUCCESS, {
      receiptId: receiptRef.id,
    });
  }

  return {
    status: created ? 'completed' : 'duplicate',
    receiptId: receiptRef.id,
  };
}

async function processEmailTextReceipt(payload) {
  try {
    return await processEmailTextReceiptCore(payload);
  } catch (error) {
    await recordEmailTextOutcome(payload, ACTIVITY_OUTCOMES.FAILED, {
      errorCode: 'EMAIL_TEXT_PROCESSING_FAILED',
    });
    throw error;
  }
}

module.exports = {
  getEmailReceiptId,
  processEmailTextReceipt,
};
