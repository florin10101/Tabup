const twilio = require('twilio');
const {
  isAllowedTwilioMediaUrl,
  isHttpsUrl,
  MAX_TWILIO_MEDIA_BYTES,
} = require('../utils/twilio-inbound');

let client;

function requireEnvironment(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}

function getTwilioClient() {
  if (!client) {
    client = twilio(
      requireEnvironment('TWILIO_ACCOUNT_SID'),
      requireEnvironment('TWILIO_AUTH_TOKEN')
    );
  }
  return client;
}

async function sendPhoneVerification(phoneNumber) {
  return getTwilioClient()
    .verify.v2.services(requireEnvironment('TWILIO_VERIFY_SERVICE_SID'))
    .verifications.create({ to: phoneNumber, channel: 'sms' });
}

async function checkPhoneVerification(phoneNumber, code) {
  return getTwilioClient()
    .verify.v2.services(requireEnvironment('TWILIO_VERIFY_SERVICE_SID'))
    .verificationChecks.create({ to: phoneNumber, code });
}

function getWebhookUrl(req) {
  if (process.env.TWILIO_WEBHOOK_URL) {
    return process.env.TWILIO_WEBHOOK_URL;
  }

  if (process.env.PUBLIC_BACKEND_URL) {
    return new URL(req.originalUrl, process.env.PUBLIC_BACKEND_URL).toString();
  }

  return `${req.protocol}://${req.get('host')}${req.originalUrl}`;
}

function validateWebhookRequest(req) {
  const authToken = requireEnvironment('TWILIO_AUTH_TOKEN');
  const signature = req.get('X-Twilio-Signature');
  if (!signature) return false;

  return twilio.validateRequest(
    authToken,
    signature,
    getWebhookUrl(req),
    req.body || {}
  );
}

function basicAuthHeader() {
  const accountSid = requireEnvironment('TWILIO_ACCOUNT_SID');
  const authToken = requireEnvironment('TWILIO_AUTH_TOKEN');
  return `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`;
}

function assertMediaSize(contentLengthHeader, buffer) {
  const contentLength = Number.parseInt(contentLengthHeader || '', 10);
  if (Number.isFinite(contentLength) && contentLength > MAX_TWILIO_MEDIA_BYTES) {
    throw new Error('Twilio media exceeds the 10MB limit');
  }
  if (buffer && buffer.length > MAX_TWILIO_MEDIA_BYTES) {
    throw new Error('Twilio media exceeds the 10MB limit');
  }
}

async function downloadTwilioMedia(mediaUrl) {
  if (!isAllowedTwilioMediaUrl(mediaUrl)) {
    throw new Error('Unexpected Twilio media URL');
  }

  const initial = await fetch(mediaUrl, {
    headers: { Authorization: basicAuthHeader() },
    redirect: 'manual',
  });

  let response = initial;
  if ([301, 302, 303, 307, 308].includes(initial.status)) {
    const location = initial.headers.get('location');
    if (!location || !isHttpsUrl(location)) {
      throw new Error('Twilio media redirect is missing a secure location');
    }
    response = await fetch(location, { redirect: 'follow' });
  }

  if (!response.ok) {
    throw new Error(`Failed to download Twilio media: ${response.status}`);
  }

  assertMediaSize(response.headers.get('content-length'));
  const buffer = Buffer.from(await response.arrayBuffer());
  assertMediaSize(null, buffer);

  return {
    buffer,
    contentType: response.headers.get('content-type') || '',
  };
}

/** Outbound SMS reply (used by the conversational SMS agent). */
async function sendSms(to, body) {
  const from = requireEnvironment('TWILIO_PHONE_NUMBER');
  const text = String(body || '').trim();
  if (!text) return null;

  return getTwilioClient().messages.create({
    to,
    from,
    body: text.slice(0, 1600),
  });
}

module.exports = {
  checkPhoneVerification,
  downloadTwilioMedia,
  getTwilioClient,
  sendPhoneVerification,
  sendSms,
  validateWebhookRequest,
};
