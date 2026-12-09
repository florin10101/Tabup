const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SMS_ACKNOWLEDGEMENT,
  buildSmsWebhookResponse,
} = require('../utils/sms-response');

test('creates one short acknowledgement for a newly accepted SMS', () => {
  const response = buildSmsWebhookResponse(true);
  assert.match(response, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(response, new RegExp(`<Message>${SMS_ACKNOWLEDGEMENT}</Message>`));
  assert.ok(SMS_ACKNOWLEDGEMENT.length <= 160);
});

test('returns empty TwiML when no reply should be charged', () => {
  assert.equal(
    buildSmsWebhookResponse(false),
    '<?xml version="1.0" encoding="UTF-8"?><Response></Response>'
  );
});

test('classifies STOP HELP and START keywords from a whole message', () => {
  const { getSmsKeyword } = require('../utils/sms-response');
  assert.equal(getSmsKeyword('stop'), 'stop');
  assert.equal(getSmsKeyword(' HELP '), 'help');
  assert.equal(getSmsKeyword('START'), 'start');
  assert.equal(getSmsKeyword('Purchased kit for $45'), null);
});

test('replies to STOP HELP and START without treating them as receipts', () => {
  const {
    SMS_HELP_REPLY,
    SMS_START_REPLY,
    SMS_STOP_REPLY,
    buildSmsKeywordResponse,
  } = require('../utils/sms-response');

  assert.match(buildSmsKeywordResponse('stop'), new RegExp(`<Message>${SMS_STOP_REPLY}</Message>`));
  assert.match(buildSmsKeywordResponse('start'), new RegExp(`<Message>${SMS_START_REPLY}</Message>`));
  assert.match(buildSmsKeywordResponse('help'), new RegExp(`<Message>${SMS_HELP_REPLY}</Message>`));
});
