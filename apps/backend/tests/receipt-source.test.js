const test = require('node:test');
const assert = require('node:assert/strict');
const { RECEIPT_SOURCES, getManualReceiptSource } = require('../utils/receipt-source');

test('receipt source values match the supported ingestion channels', () => {
  assert.deepEqual(Object.values(RECEIPT_SOURCES), [
    'manual',
    'mileage',
    'web-upload',
    'email-upload',
    'email-entry',
    'sms-upload',
  ]);
});

test('manual receipt source is derived from the Mileage Entry tag', () => {
  assert.equal(getManualReceiptSource(['Manual Entry']), 'manual');
  assert.equal(getManualReceiptSource(['Mileage Entry']), 'mileage');
  assert.equal(getManualReceiptSource(undefined), 'manual');
});
