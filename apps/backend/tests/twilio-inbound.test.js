const test = require('node:test');
const assert = require('node:assert/strict');
const {
  extensionForMediaType,
  isAllowedTwilioMediaUrl,
  isTwilioMessageSid,
  isValidInboundTwilioMessage,
  parseInboundTwilioMedia,
  smsReceiptId,
} = require('../utils/twilio-inbound');

const ACCOUNT_SID = 'ACaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const SMS_SID = 'SM12345678901234567890123456789012';
const MMS_SID = 'MM12345678901234567890123456789012';
const MEDIA_URL = `https://api.twilio.com/2010-04-01/Accounts/${ACCOUNT_SID}/Messages/${MMS_SID}/Media/ME12345678901234567890123456789012`;

test('accepts Twilio SMS and MMS message SIDs', () => {
  assert.equal(isTwilioMessageSid(SMS_SID), true);
  assert.equal(isTwilioMessageSid(MMS_SID), true);
  assert.equal(isTwilioMessageSid('CA12345678901234567890123456789012'), false);
  assert.equal(isTwilioMessageSid('SM123'), false);
});

test('parses inbound Twilio media URLs and content types', () => {
  const previousAccountSid = process.env.TWILIO_ACCOUNT_SID;
  process.env.TWILIO_ACCOUNT_SID = ACCOUNT_SID;
  const secondUrl = `https://api.twilio.com/2010-04-01/Accounts/${ACCOUNT_SID}/Messages/${MMS_SID}/Media/ME22345678901234567890123456789012`;

  try {
    assert.deepEqual(parseInboundTwilioMedia({
      NumMedia: '2',
      MediaUrl0: MEDIA_URL,
      MediaContentType0: 'image/jpeg',
      MediaUrl1: secondUrl,
      MediaContentType1: 'application/pdf',
    }), [
      { index: 0, url: MEDIA_URL, contentType: 'image/jpeg' },
      { index: 1, url: secondUrl, contentType: 'application/pdf' },
    ]);
    assert.deepEqual(parseInboundTwilioMedia({ NumMedia: '0' }), []);
    assert.deepEqual(parseInboundTwilioMedia({ NumMedia: '1', MediaUrl0: '' }), []);
    assert.deepEqual(parseInboundTwilioMedia({
      NumMedia: '1',
      MediaUrl0: 'https://evil.example/receipt.jpg',
      MediaContentType0: 'image/jpeg',
    }), []);
  } finally {
    if (previousAccountSid === undefined) delete process.env.TWILIO_ACCOUNT_SID;
    else process.env.TWILIO_ACCOUNT_SID = previousAccountSid;
  }
});

test('allows media-only inbound messages and rejects empty ones', () => {
  assert.equal(isValidInboundTwilioMessage({
    messageSid: MMS_SID,
    from: '+12025550143',
    to: '+15742030958',
    body: '',
    media: [{ index: 0, url: MEDIA_URL, contentType: 'image/jpeg' }],
  }), true);
  assert.equal(isValidInboundTwilioMessage({
    messageSid: SMS_SID,
    from: '+12025550143',
    to: '+15742030958',
    body: 'Bought coffee for 5',
    media: [],
  }), true);
  assert.equal(isValidInboundTwilioMessage({
    messageSid: MMS_SID,
    from: '+12025550143',
    to: '+15742030958',
    body: '',
    media: [],
  }), false);
});

test('only allows Twilio media URLs for the configured account', () => {
  assert.equal(isAllowedTwilioMediaUrl(MEDIA_URL, ACCOUNT_SID), true);
  assert.equal(isAllowedTwilioMediaUrl('http://api.twilio.com/2010-04-01/Accounts/AC/Messages/MM/Media/ME', ACCOUNT_SID), false);
  assert.equal(isAllowedTwilioMediaUrl(`https://evil.example/Accounts/${ACCOUNT_SID}/Messages/${MMS_SID}/Media/ME12345678901234567890123456789012`, ACCOUNT_SID), false);
  assert.equal(isAllowedTwilioMediaUrl(MEDIA_URL.replace(ACCOUNT_SID, 'ACbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'), ACCOUNT_SID), false);
});

test('maps media types to file extensions and receipt ids', () => {
  assert.equal(extensionForMediaType('image/jpeg'), 'jpg');
  assert.equal(extensionForMediaType('application/pdf'), 'pdf');
  assert.equal(smsReceiptId(MMS_SID, 0, 1), `sms_${MMS_SID}`);
  assert.equal(smsReceiptId(MMS_SID, 1, 2), `sms_${MMS_SID}_1`);
});
