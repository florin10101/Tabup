const test = require('node:test');
const assert = require('node:assert/strict');
const {
  countReceiptSources,
  countAppWideContent,
  receiptSourceKey,
  receiptChannelKey,
  isMileageReceipt,
} = require('../utils/receipt-source-breakdown');

test('separates email text from attachments and SMS text from media', () => {
  const counts = countReceiptSources([
    { source: 'manual' },
    { source: 'mileage' },
    { source: 'web-upload' },
    { source: 'email-upload' },
    { source: 'email-entry' },
    { source: 'sms-upload', image_pathname: 'manual/u1/123' },
    { source: 'sms-upload', image_pathname: 'receipts/u1/photo.jpg', media_type: 'image/jpeg' },
  ]);
  assert.deepEqual(counts, {
    manual: 1, mileage: 1, webUpload: 1, emailAttachment: 1,
    emailText: 1, smsText: 1, smsAttachment: 1, other: 0,
  });
});

test('handles legacy source values without guessing unknown records', () => {
  assert.equal(receiptSourceKey({ source: 'mobile-entry' }), 'smsText');
  assert.equal(receiptSourceKey({ tags: ['Mileage Entry'] }), 'mileage');
  assert.equal(receiptSourceKey({ image_pathname: 'manual/u1/123' }), 'manual');
  assert.equal(receiptSourceKey({ source: 'legacy-import' }), 'other');
});

test('mileage tagged SMS entries stay mileage for source bars and sms for channel', () => {
  const smsMileage = {
    source: 'sms-upload',
    tags: ['Mileage Entry'],
    image_pathname: 'manual/u1/123',
  };
  assert.equal(isMileageReceipt(smsMileage), true);
  assert.equal(receiptSourceKey(smsMileage), 'mileage');
  assert.equal(receiptChannelKey(smsMileage), 'sms');
});

test('app-wide content splits receipts and mileage by channel', () => {
  const stats = countAppWideContent([
    { source: 'manual' },
    { source: 'web-upload' },
    { source: 'email-entry' },
    { source: 'sms-upload', image_pathname: 'manual/u1/1' },
    { source: 'mileage', tags: ['Mileage Entry'] },
    { source: 'sms-upload', tags: ['Mileage Entry'] },
    { source: 'email-entry', tags: ['Mileage Entry'] },
  ]);
  assert.deepEqual(stats.receipts, {
    total: 4,
    byChannel: { manual: 2, email: 1, sms: 1 },
  });
  assert.deepEqual(stats.mileage, {
    total: 3,
    byChannel: { manual: 1, email: 1, sms: 1 },
  });
});
