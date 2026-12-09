const MAX_EMAIL_TEXT_LENGTH = 20000;
const MAX_EMAIL_HTML_LENGTH = 400000;
const MIN_USABLE_HTML_LENGTH = 20;

function decodeHtmlEntities(value) {
  const namedEntities = {
    amp: '&',
    apos: "'",
    gt: '>',
    lt: '<',
    nbsp: ' ',
    quot: '"',
  };

  return String(value || '').replace(
    /&(#(?:x[0-9a-f]+|\d+)|amp|apos|gt|lt|nbsp|quot);/gi,
    (match, entity) => {
      if (entity[0] === '#') {
        const isHex = entity[1]?.toLowerCase() === 'x';
        const valueText = entity.slice(isHex ? 2 : 1);
        const codePoint = Number.parseInt(valueText, isHex ? 16 : 10);
        if (Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
          try {
            return String.fromCodePoint(codePoint);
          } catch (_error) {
            return match;
          }
        }
        return match;
      }

      return namedEntities[entity.toLowerCase()] ?? match;
    }
  );
}

function htmlToPlainText(html) {
  return decodeHtmlEntities(
    String(html || '')
      .replace(/<\s*(script|style)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
      .replace(/<\s*br\s*\/?>/gi, '\n')
      .replace(/<\s*\/\s*(p|div|li|tr|h[1-6])\s*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function getEmailReceiptContent({ subject, text, html }) {
  const normalizedSubject = String(subject || '').replace(/\s+/g, ' ').trim();
  const normalizedBody = String(text || '').trim() || htmlToPlainText(html);

  return {
    subject: normalizedSubject.slice(0, 500),
    body: normalizedBody.slice(0, MAX_EMAIL_TEXT_LENGTH),
  };
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrapPlainTextAsHtml(text) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:16px;font-family:system-ui,sans-serif;white-space:pre-wrap;word-wrap:break-word;color:#111;">${escapeHtml(text)}</body></html>`;
}

function getEmailPreviewHtml({ html, text } = {}) {
  const rawHtml = String(html || '').trim();
  if (rawHtml.length >= MIN_USABLE_HTML_LENGTH && rawHtml.length <= MAX_EMAIL_HTML_LENGTH) {
    return rawHtml;
  }

  const plainText = (String(text || '').trim() || htmlToPlainText(rawHtml)).slice(0, MAX_EMAIL_TEXT_LENGTH);
  return wrapPlainTextAsHtml(plainText);
}

function getForwardedFromNote(from) {
  const value = String(from || '').trim();
  return value ? `Forwarded from: ${value}` : 'Forwarded from:';
}

function withForwardedFromNote(receipt) {
  if (!receipt) return receipt;
  if (receipt.source !== 'email-entry' && receipt.source !== 'email-upload') {
    return receipt;
  }

  const from = receipt.email_sender_display || receipt.sender_email;
  if (!String(from || '').trim()) return receipt;

  return {
    ...receipt,
    notes: getForwardedFromNote(from),
  };
}

function attachEmailPreview(receipt) {
  if (!receipt || receipt.source !== 'email-entry' || receipt.email_html) {
    return receipt;
  }

  return {
    ...receipt,
    email_html: getEmailPreviewHtml({
      html: '',
      text: receipt.email_body || receipt.email_subject || '',
    }),
  };
}

module.exports = {
  MAX_EMAIL_HTML_LENGTH,
  MAX_EMAIL_TEXT_LENGTH,
  MIN_USABLE_HTML_LENGTH,
  decodeHtmlEntities,
  escapeHtml,
  getEmailPreviewHtml,
  getForwardedFromNote,
  withForwardedFromNote,
  attachEmailPreview,
  getEmailReceiptContent,
  htmlToPlainText,
  wrapPlainTextAsHtml,
};
