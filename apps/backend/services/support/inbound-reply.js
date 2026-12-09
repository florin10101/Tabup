/**
 * Match inbound support replies to tickets (plus-address primary, Message-ID fallback).
 */

const { findUserByEmailAlias } = require('../../utils/inbound-email');
const {
  findTicketByNumber,
  findTicketByOutboundMessageId,
  addTicketComment,
} = require('./tickets-store');
const { sendTicketChangeEmail, forwardInboundTicketEmailToExchange } = require('./ticket-email');
const { sanitizeText } = require('./sanitize');
const {
  extractBareEmail,
  collectRecipientAddresses,
  isSupportInboundEmail,
  parseTicketNumberFromPlusAddress,
  parseTicketNumberFromSubject,
  parseMessageIdsFromHeaders,
} = require('./support-addresses');

/** Drop quoted reply history so only the new customer text is kept. */
function extractReplyText(text, html) {
  let body = String(text || '').trim();
  if (!body && html) {
    body = String(html)
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&#39;/gi, "'")
      .replace(/&quot;/gi, '"')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }

  const lines = body.split(/\r?\n/);
  const kept = [];
  for (const line of lines) {
    if (/^\s*On .+wrote:\s*$/i.test(line)) break;
    if (/^\s*-{2,}\s*Original Message\s*-{2,}\s*$/i.test(line)) break;
    if (/^\s*From:\s.+/i.test(line) && kept.length > 0) break;
    if (/^\s*>/.test(line)) continue;
    kept.push(line);
  }
  return kept.join('\n').trim();
}

async function senderOwnsTicket(fromAddress, ticket) {
  const from = extractBareEmail(fromAddress);
  if (!from || !ticket) return false;
  if (from === extractBareEmail(ticket.contact_email)) return true;
  const alias = await findUserByEmailAlias(from);
  return Boolean(alias?.user_id && alias.user_id === ticket.user_id);
}

async function resolveTicketForInbound({ emailData, headers }) {
  const recipients = collectRecipientAddresses(emailData);

  for (const address of recipients) {
    const number = parseTicketNumberFromPlusAddress(address);
    if (!number) continue;
    const ticket = await findTicketByNumber(number);
    if (ticket) return { ticket, via: 'plus_address' };
  }

  const messageIds = parseMessageIdsFromHeaders(headers);
  for (const messageId of messageIds) {
    const ticket = await findTicketByOutboundMessageId(messageId);
    if (ticket) return { ticket, via: 'message_id' };
  }

  const subjectNumber = parseTicketNumberFromSubject(emailData?.subject);
  if (subjectNumber) {
    const ticket = await findTicketByNumber(subjectNumber);
    if (ticket) return { ticket, via: 'subject' };
  }

  return { ticket: null, via: null };
}

/**
 * Process a support reply received at support@ / support+tN@.
 */
async function handleSupportInboundReply({ emailData, fetchReceivedEmail }) {
  const emailId = emailData?.email_id;
  const fromAddress = extractBareEmail(emailData?.from);
  if (!emailId) return { ok: false, error: 'Missing email_id' };

  const received = await fetchReceivedEmail(emailId);
  const headers = received?.headers || {};
  const replyText = extractReplyText(received?.text, received?.html);

  const { ticket, via } = await resolveTicketForInbound({ emailData, headers });
  if (!ticket) {
    console.warn('[support-inbound] no ticket matched', {
      emailId,
      to: collectRecipientAddresses(emailData),
      subject: emailData?.subject,
      from: fromAddress,
    });
    return { ok: true, matched: false, reason: 'ticket_not_found' };
  }

  if (!(await senderOwnsTicket(fromAddress, ticket))) {
    console.warn('[support-inbound] sender does not own ticket', {
      emailId,
      ticketId: ticket.id,
      from: fromAddress,
      contact: ticket.contact_email,
    });
    return { ok: true, matched: false, reason: 'sender_mismatch' };
  }

  // Exchange gets the raw inbound message (not a BCC of the summary email).
  await forwardInboundTicketEmailToExchange({
    emailId,
    ticketNumber: ticket.number,
    from: fromAddress || ticket.contact_email,
    subject: received?.subject || emailData?.subject || ticket.subject,
    text: received?.text || '',
    html: received?.html || '',
  });

  if (!replyText) {
    console.warn('[support-inbound] empty reply body', { emailId, ticketId: ticket.id });
    return { ok: true, matched: true, ticketId: ticket.id, via, empty: true };
  }

  if (ticket.status === 'closed') {
    console.warn('[support-inbound] ignoring reply on closed ticket', {
      emailId,
      ticketId: ticket.id,
    });
    return { ok: true, matched: true, ticketId: ticket.id, via, closed: true };
  }

  const updated = await addTicketComment(ticket.id, {
    text: sanitizeText(replyText).slice(0, 4000),
    author_uid: ticket.user_id,
    author_email: fromAddress || ticket.contact_email,
    author_role: 'user',
    requireOpen: true,
    reopenIfAnswered: true,
  });

  if (!updated) return { ok: false, error: 'Ticket missing while saving reply' };

  await sendTicketChangeEmail({
    kind: 'reply',
    number: ticket.number,
    subject: ticket.subject,
    summary: replyText.slice(0, 4000),
    category: ticket.category,
    urgency: ticket.urgency,
    userEmail: fromAddress || ticket.contact_email,
    attachmentCount: 0,
  });

  console.log('[support-inbound] reply attached', {
    ticketId: ticket.id,
    number: ticket.number,
    via,
    emailId,
  });

  return {
    ok: true,
    matched: true,
    ticketId: ticket.id,
    number: ticket.number,
    via,
  };
}

module.exports = {
  isSupportInboundEmail,
  extractReplyText,
  handleSupportInboundReply,
};
