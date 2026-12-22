const express = require('express');
const crypto = require('crypto');
const { db } = require('../config/firebase');
const { groupPhotosWithAI, MAX_PHOTOS_PER_BATCH } = require('../utils/receipt-pages');
const { saveFile } = require('../utils/storage');
const { isAllowedReceiptFileType, resolveReceiptMediaType } = require('../utils/receipt-media');
const { findUserByInboundAddress, findUserByEmailAlias } = require('../utils/inbound-email');
const { validateWebhookRequest } = require('../services/twilio-client');
const { findUserForPhone, processSmsEvent, queueSmsEvent } = require('../services/sms-receipt');
const { normalizeE164 } = require('../utils/phone');
const { buildSmsKeywordResponse, buildSmsWebhookResponse, getSmsKeyword } = require('../utils/sms-response');
const { setSmsOptIn } = require('../utils/user-settings');
const { isTwilioMessageSid, isValidInboundTwilioMessage, parseInboundTwilioMedia } = require('../utils/twilio-inbound');
const { processEmailTextReceipt } = require('../services/email-receipt');
const { getForwardedFromNote } = require('../utils/email-content');
const { RECEIPT_SOURCES } = require('../utils/receipt-source');
const { findExactFileDuplicate, hashFile } = require('../services/duplicate-detector');
const { ACTIVITY_ACTIONS, ACTIVITY_OUTCOMES, ACTIVITY_SOURCES, recordActivitySafely } = require('../services/activity-log');
const { inboundActivityId } = require('../utils/inbound-activity-id');
const { getStripe } = require('../services/stripe');
const { handleStripeEvent } = require('./billing');
const { isSupportInboundEmail, handleSupportInboundReply } = require('../services/support/inbound-reply');

const router = express.Router();

router.post('/stripe', express.raw({ type: 'application/json' }), async (req, res) => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const signature = req.headers['stripe-signature'];
  if (!secret || !signature) {
    console.error('[billing] stripe webhook: missing STRIPE_WEBHOOK_SECRET or signature header');
    return res.status(400).json({ error: 'Webhook not configured' });
  }

  let event;
  try {
    event = getStripe().webhooks.constructEvent(req.body, signature, secret);
  } catch (error) {
    console.error('[billing] stripe webhook: signature verification failed:', error);
    return res.status(400).json({ error: 'Invalid signature' });
  }

  try {
    await handleStripeEvent(event);
  } catch (error) {
    console.error('[billing] stripe webhook: handler failed:', event.type, error);
    return res.status(500).json({ error: 'Handler failed' });
  }

  return res.json({ received: true });
});

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const TELNYX_PUBLIC_KEY = process.env.TELNYX_PUBLIC_KEY;

function verifyTelnyxSignature(req) {
  if (!TELNYX_PUBLIC_KEY) return true;
  const signature = req.headers['telnyx-signature-ed25519'];
  const timestamp = req.headers['telnyx-timestamp'];
  return !!(signature && timestamp);
}

function extractBareEmail(maybeEmail) {
  if (!maybeEmail) return '';
  const s = Array.isArray(maybeEmail) ? String(maybeEmail[0] || '') : String(maybeEmail);
  const lower = s.toLowerCase().trim();
  // Handles: "Name <email@domain.com>"
  const match = lower.match(/<([^>]+)>/);
  return (match?.[1] || lower).trim();
}

function sanitizeFilename(filename) {
  // Keep only filename portion and strip any path separators.
  const base = String(filename || 'receipt').split(/[/\\]/).pop();
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 160);
}

function emailAttachmentReceiptId(emailId, attachmentId) {
  const value = `email_${emailId}_${attachmentId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  return value.slice(0, 1400);
}

function extractHtmlInlineFiles(html) {
  if (!html) return [];
  const files = [];
  const imageRegex = /data:(image\/[^;]+);base64,([A-Za-z0-9+/=]+)/g;
  let match;
  let imgIndex = 0;
  while ((match = imageRegex.exec(html)) !== null) {
    files.push({
      id: `html-image-${imgIndex}`,
      filename: `inline-image-${imgIndex}.${match[1].split('/')[1] || 'jpg'}`,
      contentType: match[1],
      buffer: Buffer.from(match[2], 'base64'),
    });
    imgIndex += 1;
  }
  const pdfRegex = /data:(application\/pdf);base64,([A-Za-z0-9+/=]+)/g;
  let pdfIndex = 0;
  while ((match = pdfRegex.exec(html)) !== null) {
    files.push({
      id: `html-pdf-${pdfIndex}`,
      filename: `inline-pdf-${pdfIndex}.pdf`,
      contentType: match[1],
      buffer: Buffer.from(match[2], 'base64'),
    });
    pdfIndex += 1;
  }
  return files;
}

async function recordEmailAttachmentOutcome(userId, emailId, attachmentPart, outcome, { receiptId, errorCode } = {}) {
  await recordActivitySafely(userId, {
    action: ACTIVITY_ACTIONS.RECEIPT_UPLOAD,
    outcome,
    source: ACTIVITY_SOURCES.EMAIL,
    providerRef: emailId,
    resourceId: receiptId,
    errorCode,
    eventId: inboundActivityId('email-attachment', emailId, outcome, attachmentPart),
  });
}

// ----------------------------------------------------
// RESEND WEBHOOK (Email Inbound)
// ----------------------------------------------------
router.post('/resend', express.text({ type: '*/*' }), async (req, res) => {
  let matchedUserId = null;
  let receivedEmailId = null;
  let intakeType = null;
  try {
    const rawBody = req.body;
    let payload;
    try {
      if (rawBody && typeof rawBody === 'object' && !Buffer.isBuffer(rawBody)) {
        payload = rawBody;
      } else {
        payload = JSON.parse(String(rawBody || ''));
      }
    } catch (err) {
      return res.status(400).json({ error: 'Invalid JSON' });
    }

    if (payload.type !== 'email.received') {
      return res.json({ success: true, message: 'Event ignored' });
    }

    let emailData = payload.data;
    if (!emailData) return res.status(400).json({ error: 'No email data' });

    if (!RESEND_API_KEY) {
      return res.status(500).json({ error: 'RESEND_API_KEY is not configured' });
    }

    const email_id = emailData.email_id;
    receivedEmailId = email_id;
    if (!email_id) {
      return res.status(400).json({ error: 'Missing email_id' });
    }

    const toAddress = extractBareEmail(emailData.to);
    const fromAddress = extractBareEmail(emailData.from);
    if (!toAddress) {
      return res.status(400).json({ error: 'Invalid recipient (to)' });
    }

    console.log('[inbound-email] received:', { email_id, toAddress, fromAddress });

    // Support ticket replies land on support@ / support+tN@ — handle before receipt intake.
    if (isSupportInboundEmail(emailData)) {
      const result = await handleSupportInboundReply({
        emailData,
        fetchReceivedEmail: async (id) => {
          const emailResponse = await fetch(`https://api.resend.com/emails/receiving/${id}`, {
            method: 'GET',
            headers: { Authorization: `Bearer ${RESEND_API_KEY}` },
          });
          if (!emailResponse.ok) {
            const errText = await emailResponse.text();
            throw new Error(`Failed to load received email (${emailResponse.status}): ${errText}`);
          }
          return emailResponse.json();
        },
      });
      if (!result.ok) {
        return res.status(500).json({ error: result.error || 'Failed to process support reply' });
      }
      return res.json({ success: true, supportReply: result });
    }

    // 1) Resolve user by unique inbound address (To:)
    const inboundMatch = await findUserByInboundAddress(toAddress);
    let user_id = inboundMatch?.user_id || null;
    let isActive = inboundMatch?.isActive ?? true;

    // 2) Fallback: match sender (From:) to a saved email alias
    if (!user_id && fromAddress) {
      const aliasMatch = await findUserByEmailAlias(fromAddress);
      user_id = aliasMatch?.user_id || null;
    }

    if (!user_id) {
      console.warn('[inbound-email] unknown sender/recipient; no user matched', { toAddress, fromAddress });
      return res.json({ success: true, message: 'No matching user for inbound email' });
    }
    matchedUserId = user_id;

    if (!isActive) {
      await recordEmailAttachmentOutcome(user_id, email_id, 'address', ACTIVITY_OUTCOMES.IGNORED, {
        errorCode: 'EMAIL_ADDRESS_INACTIVE',
      });
      return res.status(403).json({ error: 'Inbound email address is inactive' });
    }

    // 3) Determine which attachments to process from webhook metadata.
    // Gmail often sends photos as content_disposition: "inline" (not "attachment").
    const attachmentsMeta = Array.isArray(emailData.attachments) ? emailData.attachments : [];
    const candidateAttachments = attachmentsMeta.filter((att) => {
      const filename = att?.filename || '';
      const contentType = att?.content_type || '';
      return isAllowedReceiptFileType(contentType, filename);
    });

    let htmlBody = emailData.html || '';
    if (candidateAttachments.length === 0 || !htmlBody) {
      const emailResponse = await fetch(
        `https://api.resend.com/emails/receiving/${email_id}`,
        {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${RESEND_API_KEY}`,
          },
        }
      );
      if (emailResponse.ok) {
        const receivedEmail = await emailResponse.json();
        htmlBody = receivedEmail.html || htmlBody;
        emailData = { ...emailData, ...receivedEmail };
      } else if (candidateAttachments.length === 0) {
        const errText = await emailResponse.text();
        console.error('[email-entry] email retrieval failed:', emailResponse.status, errText);
        await recordActivitySafely(user_id, {
          action: ACTIVITY_ACTIONS.EMAIL_TEXT,
          outcome: ACTIVITY_OUTCOMES.FAILED,
          source: ACTIVITY_SOURCES.EMAIL,
          providerRef: email_id,
          errorCode: 'EMAIL_CONTENT_RETRIEVAL_FAILED',
          eventId: inboundActivityId('email-text', email_id, ACTIVITY_OUTCOMES.FAILED),
        });
        return res.status(500).json({ error: 'Failed to retrieve email content' });
      }
    }

    const htmlFiles = extractHtmlInlineFiles(htmlBody);
    if (candidateAttachments.length === 0 && htmlFiles.length === 0) {
      intakeType = 'text';
      const result = await processEmailTextReceipt({
        emailId: email_id,
        userId: user_id,
        fromAddress,
        toAddress,
        senderDisplay: emailData.from || fromAddress,
        recipientDisplay: emailData.to || toAddress,
        subject: emailData.subject || '',
        text: emailData.text || '',
        html: htmlBody,
        receivedAt: emailData.created_at || payload.created_at,
      });

      console.log('[email-entry] processing result:', { email_id, ...result });
      return res.json({
        success: true,
        processed: result.status === 'completed' ? 1 : 0,
        result,
      });
    }

    // 4) List & download attachment bytes from Resend Receiving API
    intakeType = 'attachment';
    const downloaded = [];
    if (candidateAttachments.length > 0) {
      const listResponse = await fetch(
        `https://api.resend.com/emails/receiving/${email_id}/attachments`,
        {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${RESEND_API_KEY}`,
          },
        }
      );

      if (!listResponse.ok) {
        const errText = await listResponse.text();
        console.error('[inbound-email] attachment list failed:', listResponse.status, errText);
        await recordEmailAttachmentOutcome(user_id, email_id, 'list', ACTIVITY_OUTCOMES.FAILED, {
          errorCode: 'EMAIL_ATTACHMENT_LIST_FAILED',
        });
        return res.status(500).json({ error: 'Failed to list attachments' });
      }

      const attachmentsResponse = await listResponse.json();
      const attachmentsData = attachmentsResponse?.data || [];

      for (const [attachmentIndex, meta] of candidateAttachments.entries()) {
        const attachmentId = meta?.id;
        const filename = meta?.filename || 'receipt';
        const contentType = (meta?.content_type || '').toLowerCase();
        const attachmentInfo = attachmentsData.find((a) => a.id === attachmentId);
        if (!attachmentInfo?.download_url) {
          downloaded.push({ id: attachmentId || `index-${attachmentIndex}`, filename, error: 'download_url not found for attachment' });
          continue;
        }
        const downloadResp = await fetch(attachmentInfo.download_url);
        if (!downloadResp.ok) {
          downloaded.push({ id: attachmentId || `index-${attachmentIndex}`, filename, error: `download failed: ${downloadResp.status}` });
          continue;
        }
        downloaded.push({
          id: attachmentId || `index-${attachmentIndex}`,
          filename,
          contentType,
          buffer: Buffer.from(await downloadResp.arrayBuffer()),
          resolvedHint: attachmentInfo.content_type || contentType,
        });
      }
    }

    for (const htmlFile of htmlFiles) downloaded.push(htmlFile);

    const allowed = [];
    const results = [];
    const seenHashes = new Set();
    for (const item of downloaded) {
      if (item.error || !item.buffer) {
        results.push({ success: false, filename: item.filename, error: item.error || 'Missing file' });
        continue;
      }
      const resolvedContentType = resolveReceiptMediaType({
        contentType: item.resolvedHint || item.contentType,
        filename: item.filename,
        buffer: item.buffer,
      });
      if (!resolvedContentType || !isAllowedReceiptFileType(resolvedContentType, item.filename, item.buffer)) {
        await recordEmailAttachmentOutcome(user_id, email_id, item.id, ACTIVITY_OUTCOMES.IGNORED, {
          errorCode: 'EMAIL_DISALLOWED_FILE_TYPE',
        });
        results.push({ filename: item.filename, success: false, error: 'Disallowed file type' });
        continue;
      }
      const contentHash = hashFile(item.buffer);
      if (seenHashes.has(contentHash)) continue;
      seenHashes.add(contentHash);
      allowed.push({ ...item, resolvedContentType });
    }

    const imageIndexes = allowed.flatMap((item, index) => (item.resolvedContentType.startsWith('image/') ? [index] : []));
    let groups = allowed.map((_, index) => [index]);
    if (imageIndexes.length >= 2 && imageIndexes.length <= MAX_PHOTOS_PER_BATCH) {
      const dataUrls = imageIndexes.map((index) => `data:${allowed[index].resolvedContentType};base64,${allowed[index].buffer.toString('base64')}`);
      const imageGroups = await groupPhotosWithAI(dataUrls, user_id);
      groups = [
        ...imageGroups.map((group) => group.map((i) => imageIndexes[i])),
        ...allowed.flatMap((item, index) => (item.resolvedContentType.startsWith('image/') ? [] : [[index]])),
      ];
    }

    for (const group of groups) {
      const first = allowed[group[0]];
      const attachmentPart = first.id;
      try {
        const deterministicId = emailAttachmentReceiptId(email_id, first.id);
        const docRef = db.collection('receipts').doc(deterministicId);
        if ((await docRef.get()).exists) {
          results.push({
            success: false,
            duplicate: true,
            filename: first.filename,
            receiptId: docRef.id,
            error: 'This email attachment was already processed',
          });
          continue;
        }

        const pageHashes = group.map((index) => hashFile(allowed[index].buffer));
        const fileHash = pageHashes.length === 1
          ? pageHashes[0]
          : crypto.createHash('sha256').update(pageHashes.join(':')).digest('hex');
        const exactDuplicate = await findExactFileDuplicate(user_id, fileHash);
        if (exactDuplicate) {
          await recordEmailAttachmentOutcome(user_id, email_id, attachmentPart, ACTIVITY_OUTCOMES.DUPLICATE, {
            receiptId: exactDuplicate.id,
            errorCode: 'EMAIL_EXACT_FILE_DUPLICATE',
          });
          results.push({
            success: false,
            duplicate: true,
            filename: first.filename,
            receiptId: exactDuplicate.id,
            error: 'This exact receipt file already exists',
          });
          continue;
        }

        const timestamp = Date.now();
        const pathnames = [];
        for (const index of group) {
          const page = allowed[index];
          const pathname = `receipts/${user_id}/${timestamp}-p${index}-${sanitizeFilename(page.filename)}`;
          await saveFile(pathname, page.buffer, page.resolvedContentType);
          pathnames.push(pathname);
        }
        const [pathname, ...extraPathnames] = pathnames;

        const pendingData = {
          user_id,
          image_pathname: pathname,
          extra_pathnames: extraPathnames,
          media_type: first.resolvedContentType,
          vendor_name: null,
          total_amount: null,
          tags: [],
          notes: getForwardedFromNote(emailData.from || fromAddress),
          processing_status: 'pending',
          source: RECEIPT_SOURCES.EMAIL_UPLOAD,
          file_hash: fileHash,
          created_at: new Date().toISOString(),
          source_email_id: email_id,
          source_attachment_id: first.id || null,
          sender_email: fromAddress || null,
        };

        await docRef.create(pendingData);
        await recordEmailAttachmentOutcome(user_id, email_id, attachmentPart, ACTIVITY_OUTCOMES.ACCEPTED, {
          receiptId: docRef.id,
        });

        console.log('[inbound-email] created pending receipt:', docRef.id, { pathname, pages: pathnames.length });
        results.push({
          success: true,
          filename: first.filename,
          receiptId: docRef.id,
        });
      } catch (attErr) {
        console.error('[inbound-email] failed to process attachment:', first.filename, attErr);
        await recordEmailAttachmentOutcome(user_id, email_id, attachmentPart, ACTIVITY_OUTCOMES.FAILED, {
          errorCode: 'EMAIL_ATTACHMENT_PROCESSING_FAILED',
        });
        results.push({
          success: false,
          filename: first.filename,
          error: attErr instanceof Error ? attErr.message : String(attErr),
        });
      }
    }

    return res.json({ success: true, processed: results.length, results });
  } catch (error) {
    console.error('Resend webhook error:', error);
    if (matchedUserId && receivedEmailId) {
      if (intakeType === 'text') {
        await recordActivitySafely(matchedUserId, {
          action: ACTIVITY_ACTIONS.EMAIL_TEXT,
          outcome: ACTIVITY_OUTCOMES.FAILED,
          source: ACTIVITY_SOURCES.EMAIL,
          providerRef: receivedEmailId,
          errorCode: 'EMAIL_TEXT_PROCESSING_FAILED',
          eventId: inboundActivityId('email-text', receivedEmailId, ACTIVITY_OUTCOMES.FAILED),
        });
      } else {
        await recordEmailAttachmentOutcome(matchedUserId, receivedEmailId, 'webhook', ACTIVITY_OUTCOMES.FAILED, {
          errorCode: 'EMAIL_WEBHOOK_FAILED',
        });
      }
    }
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ----------------------------------------------------
// TWILIO WEBHOOK (SMS Inbound)
// ----------------------------------------------------
router.post('/twilio', express.urlencoded({ extended: false, limit: '16kb' }), async (req, res) => {
  try {
    if (!validateWebhookRequest(req)) {
      return res.status(401).type('text/plain').send('Invalid Twilio signature');
    }

    const messageSid = String(req.body.MessageSid || '');
    const from = String(req.body.From || '');
    const to = String(req.body.To || '');
    const body = String(req.body.Body || '').trim();
    const media = parseInboundTwilioMedia(req.body);

    if (!isTwilioMessageSid(messageSid) || !isValidInboundTwilioMessage({ messageSid, from, to, body, media })) {
      return res.status(400).type('text/plain').send('Invalid inbound message');
    }

    if (body.length > 1600) {
      return res.status(413).type('text/plain').send('Message is too long');
    }

    const keyword = getSmsKeyword(body);
    if (keyword) {
      const normalizedFrom = normalizeE164(from);
      if (normalizedFrom) {
        try {
          const uid = await findUserForPhone(normalizedFrom);
          if (uid && keyword === 'stop') await setSmsOptIn(uid, false);
          if (uid && keyword === 'start') await setSmsOptIn(uid, true);
        } catch (error) {
          console.error('[sms] Keyword preference update failed', {
            messageSid,
            keyword,
            error: error.message,
          });
        }
      }
      return res.status(200).type('text/xml').send(buildSmsKeywordResponse(keyword));
    }

    const created = await queueSmsEvent({
      messageSid,
      from,
      to,
      body,
      numSegments: Number.parseInt(req.body.NumSegments || '1', 10) || 1,
      numMedia: media.length,
      media,
    });

    // Empty TwiML - the conversational SMS agent replies asynchronously via
    // the Twilio Messages API after tool-calling completes.
    res.status(200).type('text/xml').send(buildSmsWebhookResponse(false));

    if (created) {
      setImmediate(() => processSmsEvent(messageSid).catch((error) => {
        console.error('[sms] Unhandled processing error', { messageSid, error: error.message });
      }));
    }
  } catch (error) {
    console.error('[sms] Twilio webhook error:', error.message);
    if (!res.headersSent) {
      res.status(500).type('text/plain').send('Webhook processing failed');
    }
  }
});

module.exports = router;
