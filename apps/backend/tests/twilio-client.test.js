const test = require('node:test');
const assert = require('node:assert/strict');
const twilio = require('twilio');

test('validateWebhookRequest accepts only the correctly signed URL and form body', () => {
  const previousAuthToken = process.env.TWILIO_AUTH_TOKEN;
  const previousWebhookUrl = process.env.TWILIO_WEBHOOK_URL;
  const authToken = 'test_auth_token';
  const url = 'https://example.test/api/webhooks/twilio';
  const body = {
    MessageSid: 'SM12345678901234567890123456789012',
    From: '+12025550143',
    To: '+15742030958',
    Body: 'Bought sugar for 400',
  };

  process.env.TWILIO_AUTH_TOKEN = authToken;
  process.env.TWILIO_WEBHOOK_URL = url;
  const signature = twilio.getExpectedTwilioSignature(authToken, url, body);
  const { validateWebhookRequest } = require('../services/twilio-client');

  const request = {
    body,
    originalUrl: '/api/webhooks/twilio',
    protocol: 'https',
    get(name) {
      if (name.toLowerCase() === 'x-twilio-signature') return signature;
      if (name.toLowerCase() === 'host') return 'example.test';
      return undefined;
    },
  };

  assert.equal(validateWebhookRequest(request), true);
  assert.equal(validateWebhookRequest({ ...request, body: { ...body, Body: 'tampered' } }), false);

  if (previousAuthToken === undefined) delete process.env.TWILIO_AUTH_TOKEN;
  else process.env.TWILIO_AUTH_TOKEN = previousAuthToken;
  if (previousWebhookUrl === undefined) delete process.env.TWILIO_WEBHOOK_URL;
  else process.env.TWILIO_WEBHOOK_URL = previousWebhookUrl;
});

test('downloadTwilioMedia follows HTTPS redirects without forwarding Twilio auth', async () => {
  const previousAccountSid = process.env.TWILIO_ACCOUNT_SID;
  const previousAuthToken = process.env.TWILIO_AUTH_TOKEN;
  const originalFetch = global.fetch;
  const accountSid = 'ACaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const mediaUrl = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages/MM12345678901234567890123456789012/Media/ME12345678901234567890123456789012`;
  const calls = [];

  process.env.TWILIO_ACCOUNT_SID = accountSid;
  process.env.TWILIO_AUTH_TOKEN = 'test_auth_token';
  global.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), authorization: options.headers?.Authorization || null });
    if (String(url).includes('api.twilio.com')) {
      return new Response(null, {
        status: 307,
        headers: { location: 'https://cdn.example.test/receipt.jpg' },
      });
    }
    return new Response(Buffer.from('fakeimage'), {
      status: 200,
      headers: { 'content-type': 'image/jpeg' },
    });
  };

  try {
    const { downloadTwilioMedia } = require('../services/twilio-client');
    const result = await downloadTwilioMedia(mediaUrl);
    assert.equal(result.contentType, 'image/jpeg');
    assert.equal(result.buffer.toString(), 'fakeimage');
    assert.equal(calls.length, 2);
    assert.match(calls[0].authorization, /^Basic /);
    assert.equal(calls[1].authorization, null);
    await assert.rejects(
      () => downloadTwilioMedia('https://evil.example/receipt.jpg'),
      /Unexpected Twilio media URL/
    );
  } finally {
    global.fetch = originalFetch;
    if (previousAccountSid === undefined) delete process.env.TWILIO_ACCOUNT_SID;
    else process.env.TWILIO_ACCOUNT_SID = previousAccountSid;
    if (previousAuthToken === undefined) delete process.env.TWILIO_AUTH_TOKEN;
    else process.env.TWILIO_AUTH_TOKEN = previousAuthToken;
  }
});
