/**
 * Support mailbox helpers for plus-addressed ticket Reply-To and Message-IDs.
 */

function supportMailbox() {
  return String(process.env.SUPPORT_EMAIL || 'support@mail.tabup.co')
    .trim()
    .toLowerCase();
}

/** Human support team inbox on Exchange (copies / raw forwards land here). */
function exchangeMailbox() {
  return String(process.env.SUPPORT_EXCHANGE_EMAIL || 'support@tabup.co')
    .trim()
    .toLowerCase();
}

function supportDomain() {
  const mailbox = supportMailbox();
  const at = mailbox.lastIndexOf('@');
  return at >= 0 ? mailbox.slice(at + 1) : 'mail.tabup.co';
}

function supportLocalPart() {
  const mailbox = supportMailbox();
  const at = mailbox.lastIndexOf('@');
  return at >= 0 ? mailbox.slice(0, at) : 'support';
}

/** Reply-To for customer-facing ticket emails: support+t{number}@domain */
function ticketReplyToAddress(ticketNumber) {
  const number = Number(ticketNumber);
  if (!Number.isFinite(number) || number <= 0) return supportMailbox();
  return `${supportLocalPart()}+t${number}@${supportDomain()}`;
}

/** Stable Message-ID we control so replies can be threaded back to the ticket. */
function buildTicketMessageId(ticketId) {
  const safeId = String(ticketId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 64);
  const nonce = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `<tabup-ticket-${safeId}-${nonce}@${supportDomain()}>`;
}

function normalizeMessageId(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const match = raw.match(/<([^>]+)>/);
  return (match?.[1] || raw).trim().toLowerCase();
}

function extractBareEmail(maybeEmail) {
  if (!maybeEmail) return '';
  const s = Array.isArray(maybeEmail) ? String(maybeEmail[0] || '') : String(maybeEmail);
  const lower = s.toLowerCase().trim();
  const match = lower.match(/<([^>]+)>/);
  return (match?.[1] || lower).trim();
}

function collectRecipientAddresses(emailData) {
  const bags = [emailData?.to, emailData?.received_for, emailData?.cc];
  const out = [];
  for (const bag of bags) {
    const list = Array.isArray(bag) ? bag : bag ? [bag] : [];
    for (const entry of list) {
      const email = extractBareEmail(entry);
      if (email) out.push(email);
    }
  }
  return out;
}

function isSupportInboundAddress(address) {
  const email = extractBareEmail(address);
  if (!email) return false;
  const mailbox = supportMailbox();
  if (email === mailbox) return true;
  const local = supportLocalPart();
  const domain = supportDomain();
  const escapedLocal = local.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedDomain = domain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escapedLocal}(?:\\+[^@]+)?@${escapedDomain}$`, 'i').test(email);
}

function isSupportInboundEmail(emailData) {
  return collectRecipientAddresses(emailData).some((address) => isSupportInboundAddress(address));
}

/** Parse support+t123@domain → 123 */
function parseTicketNumberFromPlusAddress(address) {
  const email = extractBareEmail(address);
  if (!email) return null;
  const local = supportLocalPart();
  const domain = supportDomain();
  const escapedLocal = local.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedDomain = domain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = email.match(new RegExp(`^${escapedLocal}\\+t(\\d+)@${escapedDomain}$`, 'i'));
  if (!match) return null;
  const number = Number(match[1]);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function parseTicketNumberFromSubject(subject) {
  const match = String(subject || '').match(/#\s*(\d+)\b/);
  if (!match) return null;
  const number = Number(match[1]);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function parseMessageIdsFromHeaders(headers) {
  if (!headers || typeof headers !== 'object') return [];
  const get = (name) => {
    const key = Object.keys(headers).find((entry) => entry.toLowerCase() === name.toLowerCase());
    return key ? String(headers[key] || '') : '';
  };
  const raw = `${get('in-reply-to')} ${get('references')}`;
  const ids = [];
  const re = /<[^>]+>/g;
  let match;
  while ((match = re.exec(raw))) {
    const id = normalizeMessageId(match[0]);
    if (id && !ids.includes(id)) ids.push(id);
  }
  for (const token of raw.split(/\s+/)) {
    const id = normalizeMessageId(token);
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

module.exports = {
  supportMailbox,
  exchangeMailbox,
  ticketReplyToAddress,
  buildTicketMessageId,
  normalizeMessageId,
  extractBareEmail,
  collectRecipientAddresses,
  isSupportInboundEmail,
  isSupportInboundAddress,
  parseTicketNumberFromPlusAddress,
  parseTicketNumberFromSubject,
  parseMessageIdsFromHeaders,
};
