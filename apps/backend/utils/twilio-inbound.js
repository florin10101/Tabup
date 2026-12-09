const MAX_TWILIO_INBOUND_MEDIA = 10;
const MAX_TWILIO_MEDIA_BYTES = 10 * 1024 * 1024;

const MEDIA_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'application/pdf': 'pdf',
};

function isTwilioMessageSid(messageSid) {
  return /^(SM|MM)[a-zA-Z0-9]{32}$/.test(String(messageSid || ''));
}

function parseInboundTwilioMedia(body = {}) {
  const rawCount = Number.parseInt(body.NumMedia || '0', 10);
  const numMedia = Number.isFinite(rawCount)
    ? Math.min(Math.max(rawCount, 0), MAX_TWILIO_INBOUND_MEDIA)
    : 0;
  const media = [];

  for (let index = 0; index < numMedia; index += 1) {
    const url = String(body[`MediaUrl${index}`] || '').trim();
    const contentType = String(body[`MediaContentType${index}`] || '').trim();
    if (!url || !isAllowedTwilioMediaUrl(url)) continue;
    media.push({ index, url, contentType });
  }

  return media;
}

function isAllowedTwilioMediaUrl(mediaUrl, accountSid = process.env.TWILIO_ACCOUNT_SID) {
  try {
    const parsed = new URL(mediaUrl);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'api.twilio.com') return false;
    if (accountSid && !parsed.pathname.includes(`/${accountSid}/`)) return false;
    return /\/Media\/[A-Za-z0-9]+/.test(parsed.pathname);
  } catch {
    return false;
  }
}

function isHttpsUrl(value) {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function extensionForMediaType(mediaType) {
  return MEDIA_EXTENSIONS[String(mediaType || '').toLowerCase()] || 'bin';
}

function smsReceiptId(messageSid, mediaIndex = 0, mediaCount = 0) {
  if (!mediaCount || mediaCount === 1) return `sms_${messageSid}`;
  return `sms_${messageSid}_${mediaIndex}`;
}

function isValidInboundTwilioMessage({ messageSid, from, to, body, media }) {
  const hasBody = Boolean(String(body || '').trim());
  const hasMedia = Array.isArray(media) && media.length > 0;
  return isTwilioMessageSid(messageSid) && Boolean(from) && Boolean(to) && (hasBody || hasMedia);
}

module.exports = {
  MAX_TWILIO_INBOUND_MEDIA,
  MAX_TWILIO_MEDIA_BYTES,
  extensionForMediaType,
  isAllowedTwilioMediaUrl,
  isHttpsUrl,
  isTwilioMessageSid,
  isValidInboundTwilioMessage,
  parseInboundTwilioMedia,
  smsReceiptId,
};
