const crypto = require('crypto');
const { db } = require('../config/firebase');
const { groupPhotosWithAI, MAX_PHOTOS_PER_BATCH } = require('../utils/receipt-pages');
const { normalizeE164, phoneMappingId } = require('../utils/phone');
const { RECEIPT_SOURCES } = require('../utils/receipt-source');
const { hashFile } = require('../utils/duplicate-detection');
const { findExactFileDuplicate } = require('./duplicate-detector');
const { downloadTwilioMedia, sendSms } = require('./twilio-client');
const { processReceipt } = require('./process-receipt');
const { saveFile } = require('../utils/storage');
const { isAllowedReceiptFileType, resolveReceiptMediaType } = require('../utils/receipt-media');
const { extensionForMediaType, smsReceiptId } = require('../utils/twilio-inbound');
const {
  processMessage,
  acknowledgeReceiptSubmission,
  needsSmsAssistant,
} = require('./sms-agent/agent');
const { ACTIVITY_ACTIONS, ACTIVITY_OUTCOMES, ACTIVITY_SOURCES, recordActivitySafely } = require('./activity-log');
const { inboundActivityId } = require('../utils/inbound-activity-id');

const MAX_PROCESSING_ATTEMPTS = 3;
const PROCESSING_LEASE_MS = 5 * 60 * 1000;

async function recordSmsOutcome(uid, messageSid, outcome, { receiptId, errorCode } = {}) {
  if (!uid) return;
  await recordActivitySafely(uid, {
    action: ACTIVITY_ACTIONS.SMS_MESSAGE,
    outcome,
    source: ACTIVITY_SOURCES.SMS,
    providerRef: messageSid,
    resourceId: receiptId,
    errorCode,
    eventId: inboundActivityId('sms', messageSid, outcome),
  });
}

async function findUserForPhone(phoneNumber) {
  const mapping = await db.collection('phone_number_mappings')
    .doc(phoneMappingId(phoneNumber))
    .get();
  if (!mapping.exists) return null;

  const data = mapping.data();
  if (data.phone_number !== phoneNumber || data.active !== true || !data.user_id) return null;
  return data.user_id;
}

function mergeSmsTags(existingTags = []) {
  return [...new Set(['SMS Entry', ...existingTags])];
}

async function processSmsMediaReceipts({ messageSid, uid, from, to, body, media, receivedAt }) {
  const receiptIds = [];
  let sawAllowedMedia = false;
  const allowedItems = [];

  for (const item of media) {
    const downloaded = await downloadTwilioMedia(item.url);
    const mediaType = resolveReceiptMediaType({
      contentType: downloaded.contentType || item.contentType,
      buffer: downloaded.buffer,
    });
    if (!mediaType || !isAllowedReceiptFileType(mediaType, null, downloaded.buffer)) {
      continue;
    }
    sawAllowedMedia = true;
    allowedItems.push({ item, downloaded, mediaType });
  }

  const imageIndexes = allowedItems.flatMap((entry, index) => (entry.mediaType.startsWith('image/') ? [index] : []));
  let groups = allowedItems.map((_, index) => [index]);
  if (imageIndexes.length >= 2 && imageIndexes.length <= MAX_PHOTOS_PER_BATCH) {
    const dataUrls = imageIndexes.map((index) => {
      const entry = allowedItems[index];
      return `data:${entry.mediaType};base64,${entry.downloaded.buffer.toString('base64')}`;
    });
    const imageGroups = await groupPhotosWithAI(dataUrls, uid);
    groups = [
      ...imageGroups.map((group) => group.map((i) => imageIndexes[i])),
      ...allowedItems.flatMap((entry, index) => (entry.mediaType.startsWith('image/') ? [] : [[index]])),
    ];
  }

  for (const group of groups) {
    const first = allowedItems[group[0]];
    const receiptId = smsReceiptId(messageSid, first.item.index, groups.length);
    const receiptRef = db.collection('receipts').doc(receiptId);
    const existing = await receiptRef.get();
    const existingStatus = existing.exists ? existing.data().processing_status : null;

    if (existing.exists && existingStatus === 'completed') {
      receiptIds.push(receiptId);
      continue;
    }

    const pageHashes = group.map((index) => hashFile(allowedItems[index].downloaded.buffer));
    const fileHash = pageHashes.length === 1
      ? pageHashes[0]
      : crypto.createHash('sha256').update(pageHashes.join(':')).digest('hex');
    const exactDuplicate = await findExactFileDuplicate(uid, fileHash, receiptId);
    if (exactDuplicate) {
      receiptIds.push(exactDuplicate.id);
      continue;
    }

    const pathnames = [];
    for (const index of group) {
      const entry = allowedItems[index];
      const extension = extensionForMediaType(entry.mediaType);
      const pathname = `receipts/${uid}/${Date.now()}-sms-${entry.item.index}.${extension}`;
      await saveFile(pathname, entry.downloaded.buffer, entry.mediaType);
      pathnames.push(pathname);
    }
    const [pathname, ...extraPathnames] = pathnames;

    const now = new Date().toISOString();
    const receiptData = {
      user_id: uid,
      vendor_name: null,
      total_amount: null,
      subtotal: null,
      tax_amount: null,
      tip_amount: null,
      line_items: [],
      tags: ['SMS Entry'],
      confidence: null,
      image_pathname: pathname,
      extra_pathnames: extraPathnames,
      media_type: first.mediaType,
      notes: body || null,
      receipt_date: null,
      currency: null,
      receipt_number: null,
      source: RECEIPT_SOURCES.SMS_UPLOAD,
      twilio_message_sid: messageSid,
      sender_phone: from,
      recipient_phone: to,
      // Not "pending": the receipts onCreate trigger would otherwise extract twice.
      processing_status: 'processing',
      file_hash: fileHash,
      created_at: existing.exists ? existing.data().created_at : (receivedAt || now),
    };

    if (existing.exists) {
      await receiptRef.set(receiptData, { merge: true });
    } else {
      await receiptRef.create(receiptData);
    }

    await processReceipt(receiptId, {
      fileBuffer: first.downloaded.buffer,
      mediaType: first.mediaType,
      imagePathname: pathname,
      extraPathnames,
    });
    const processed = await receiptRef.get();
    if (processed.data()?.processing_status === 'failed') {
      throw new Error(processed.data().processing_error || 'SMS media processing failed');
    }
    await receiptRef.update({ tags: mergeSmsTags(processed.data()?.tags) });

    receiptIds.push(receiptId);
  }

  return { receiptIds, sawAllowedMedia };
}

async function loadProcessedReceiptSummaries(receiptIds) {
  const summaries = [];
  for (const receiptId of receiptIds || []) {
    const snap = await db.collection('receipts').doc(receiptId).get();
    if (!snap.exists) continue;
    const data = snap.data() || {};
    summaries.push({
      receiptId,
      vendor: data.vendor_name ?? null,
      amount: data.total_amount ?? null,
      tags: data.tags || [],
      confidence: data.confidence ?? null,
    });
  }
  return summaries;
}

async function replyViaSms(to, text) {
  const body = String(text || '').trim();
  if (!body) return;

  try {
    await sendSms(to, body);
  } catch (error) {
    console.error('[sms] Failed to send agent reply:', error.message);
  }
}

async function claimEvent(messageSid) {
  const eventRef = db.collection('inbound_sms_events').doc(messageSid);
  const now = Date.now();

  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(eventRef);
    if (!snapshot.exists) return null;

    const event = snapshot.data();
    if (['completed', 'ignored'].includes(event.status)) return null;

    const leaseExpiresAt = event.lease_expires_at
      ? new Date(event.lease_expires_at).getTime()
      : 0;
    if (event.status === 'processing' && leaseExpiresAt > now) return null;

    const attempts = (event.attempts || 0) + 1;
    if (attempts > MAX_PROCESSING_ATTEMPTS) {
      transaction.update(eventRef, {
        status: 'failed',
        processing_error: 'Maximum processing attempts exceeded',
        updated_at: new Date().toISOString(),
      });
      return { ...event, attempts, maxAttemptsExceeded: true };
    }

    transaction.update(eventRef, {
      status: 'processing',
      attempts,
      lease_expires_at: new Date(now + PROCESSING_LEASE_MS).toISOString(),
      updated_at: new Date().toISOString(),
    });

    return { ...event, attempts };
  });
}

async function processSmsEvent(messageSid) {
  const eventRef = db.collection('inbound_sms_events').doc(messageSid);
  const event = await claimEvent(messageSid);
  if (!event) return;
  let linkedUid = event.user_id || null;

  if (event.maxAttemptsExceeded) {
    if (!linkedUid) {
      const from = normalizeE164(event.from);
      if (from) linkedUid = await findUserForPhone(from);
    }
    await recordSmsOutcome(linkedUid, messageSid, ACTIVITY_OUTCOMES.FAILED, {
      errorCode: 'SMS_MAX_ATTEMPTS_EXCEEDED',
    });
    return;
  }

  try {
    const from = normalizeE164(event.from);
    const expectedTo = normalizeE164(process.env.TWILIO_PHONE_NUMBER || '');
    const to = normalizeE164(event.to);

    if (!from || !to || !expectedTo || to !== expectedTo) {
      await eventRef.update({
        status: 'ignored',
        processing_error: 'Invalid sender or destination number',
        updated_at: new Date().toISOString(),
      });
      return;
    }

    const uid = await findUserForPhone(from);
    if (!uid) {
      await eventRef.update({
        status: 'ignored',
        processing_error: 'Sender is not linked to exactly one verified Tab Up account',
        updated_at: new Date().toISOString(),
      });
      return;
    }
    linkedUid = uid;

    const media = Array.isArray(event.media) ? event.media : [];
    const body = String(event.body || '').trim();
    let processedReceipts = [];
    let receiptIds = [];

    if (media.length > 0) {
      const mediaResult = await processSmsMediaReceipts({
        messageSid,
        uid,
        from,
        to,
        body,
        media,
        receivedAt: event.received_at,
      });

      if (mediaResult.sawAllowedMedia) {
        receiptIds = mediaResult.receiptIds || [];
        processedReceipts = await loadProcessedReceiptSummaries(receiptIds);
      } else if (!body) {
        await eventRef.update({
          status: 'ignored',
          user_id: uid,
          processing_error: 'Inbound media was not a supported receipt image or PDF',
          updated_at: new Date().toISOString(),
        });
        await recordSmsOutcome(uid, messageSid, ACTIVITY_OUTCOMES.IGNORED, {
          errorCode: 'SMS_UNSUPPORTED_MEDIA',
        });
        return;
      }
    }

    if (!body && processedReceipts.length === 0) {
      await eventRef.update({
        status: 'ignored',
        user_id: uid,
        processing_error: 'Message was empty',
        updated_at: new Date().toISOString(),
      });
      await recordSmsOutcome(uid, messageSid, ACTIVITY_OUTCOMES.IGNORED, {
        errorCode: 'SMS_EMPTY_MESSAGE',
      });
      return;
    }

    // Receipt-photo submits skip the assistant LLM; only conversational /
    // follow-up turns (tag, assign, questions, mileage, etc.) use the agent.
    const messageText = body || (processedReceipts.length ? 'I sent a receipt photo' : '');
    const agentResult = needsSmsAssistant(body, processedReceipts.length ? processedReceipts : null)
      ? await processMessage({
        userId: uid,
        phoneNumber: from,
        messageText,
        processedReceipts: processedReceipts.length ? processedReceipts : null,
      })
      : await acknowledgeReceiptSubmission({
        userId: uid,
        phoneNumber: from,
        messageText: body,
        processedReceipts,
      });

    // User initiated this thread - always reply (STOP/START handled earlier).
    await replyViaSms(from, agentResult.response);

    const now = new Date().toISOString();
    await eventRef.update({
      status: 'completed',
      user_id: uid,
      receipt_id: receiptIds[0] || null,
      receipt_ids: receiptIds,
      agent_response: agentResult.response || null,
      processing_error: null,
      lease_expires_at: null,
      updated_at: now,
    });
    await recordSmsOutcome(uid, messageSid, ACTIVITY_OUTCOMES.SUCCESS, {
      receiptId: receiptIds[0] || null,
    });
  } catch (error) {
    const shouldRetry = event.attempts < MAX_PROCESSING_ATTEMPTS;
    console.error('[sms] Processing failed', {
      messageSid,
      error: error.message,
      statusCode: error.statusCode || error.status,
      responseBody: error.responseBody,
      cause: error.cause?.message,
    });
    await eventRef.update({
      status: shouldRetry ? 'queued' : 'failed',
      processing_error: error.message || 'SMS processing failed',
      lease_expires_at: null,
      updated_at: new Date().toISOString(),
    });
    if (!shouldRetry) {
      await recordSmsOutcome(linkedUid, messageSid, ACTIVITY_OUTCOMES.FAILED, {
        errorCode: 'SMS_PROCESSING_FAILED',
      });
    }
  }
}

async function queueSmsEvent(payload) {
  const eventRef = db.collection('inbound_sms_events').doc(payload.messageSid);
  const now = new Date().toISOString();

  return db.runTransaction(async (transaction) => {
    const existing = await transaction.get(eventRef);
    if (existing.exists) return false;

    transaction.create(eventRef, {
      provider: 'twilio',
      message_sid: payload.messageSid,
      from: payload.from,
      to: payload.to,
      body: payload.body,
      num_segments: payload.numSegments,
      num_media: payload.numMedia,
      media: Array.isArray(payload.media) ? payload.media : [],
      status: 'queued',
      attempts: 0,
      received_at: now,
      created_at: now,
      updated_at: now,
    });
    return true;
  });
}

async function processQueuedSmsEvents() {
  const snapshot = await db.collection('inbound_sms_events')
    .where('status', 'in', ['queued', 'processing'])
    .limit(10)
    .get();

  await Promise.all(snapshot.docs.map((document) => processSmsEvent(document.id)));
}

let workerTimer;
function startSmsWorker() {
  if (workerTimer) return;
  setTimeout(() => processQueuedSmsEvents().catch((error) => {
    console.error('[sms] Initial queue scan failed:', error.message);
  }), 1000);
  workerTimer = setInterval(() => processQueuedSmsEvents().catch((error) => {
    console.error('[sms] Queue scan failed:', error.message);
  }), 30000);
  workerTimer.unref?.();
}

module.exports = {
  findUserForPhone,
  processQueuedSmsEvents,
  processSmsEvent,
  queueSmsEvent,
  startSmsWorker,
};
