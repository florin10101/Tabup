const test = require('node:test');
const assert = require('node:assert/strict');
const {
  hashFile,
  normalizeReceiptDate,
  normalizeVendor,
  scoreReceiptPair,
} = require('../utils/duplicate-detection');

function receipt(overrides = {}) {
  return {
    source: 'web-upload',
    vendor_name: 'Cargills Food City (Pvt) Ltd',
    total_amount: 1150,
    currency: 'LKR',
    receipt_date: '2026-08-24',
    line_items: [
      { name: '1kg Sugar' },
      { name: 'Fresh Milk' },
    ],
    ...overrides,
  };
}

test('normalizes date-only and timestamp receipt dates without timezone shifts', () => {
  assert.equal(normalizeReceiptDate('2026-08-24'), '2026-08-24');
  assert.equal(normalizeReceiptDate('2026-08-24T18:30:00.000Z'), '2026-08-24');
  assert.equal(normalizeReceiptDate('2026-02-30'), null);
});

test('normalizes US printed return-policy dates to ISO', () => {
  assert.equal(normalizeReceiptDate('01/12/2027'), '2027-01-12');
  assert.equal(normalizeReceiptDate('1/12/2027'), '2027-01-12');
  assert.equal(normalizeReceiptDate('01/12/27'), '2027-01-12');
  assert.equal(normalizeReceiptDate('POLICY EXPIRES ON: 01/12/2027'), '2027-01-12');
});

test('normalizes common vendor suffixes and punctuation', () => {
  assert.equal(normalizeVendor('Cargills Food City (Pvt) Ltd.'), 'cargills food city');
  assert.equal(normalizeVendor('Scanned Receipt'), '');
});

test('flags same purchase represented by differently formatted channels', () => {
  const result = scoreReceiptPair(
    receipt(),
    receipt({
      source: 'sms-upload',
      vendor_name: 'CARGILLS FOOD CITY',
      line_items: [{ name: 'Sugar 1 kg' }, { name: 'Fresh milk carton' }],
    })
  );
  assert.equal(result.isPotential, true);
  assert.ok(result.score >= 85);
});

test('does not flag equal totals when vendor and date are unrelated', () => {
  const result = scoreReceiptPair(
    receipt(),
    receipt({ vendor_name: 'Dialog', receipt_date: '2026-07-01', line_items: [] })
  );
  assert.equal(result.isPotential, false);
});

test('does not flag same vendor and date when the totals materially differ', () => {
  const result = scoreReceiptPair(receipt(), receipt({ total_amount: 2300, line_items: [] }));
  assert.equal(result.isPotential, false);
});

test('requires more than vendor and amount when both receipts have no date or items', () => {
  const result = scoreReceiptPair(
    receipt({ receipt_date: null, line_items: [] }),
    receipt({ receipt_date: null, line_items: [] })
  );
  assert.equal(result.isPotential, false);
});

test('flags same vendor and amount when dates are one day apart', () => {
  const result = scoreReceiptPair(receipt(), receipt({ receipt_date: '2026-08-25', line_items: [] }));
  assert.equal(result.isPotential, true);
  assert.equal(result.confidence, 'medium');
});

test('does not compare mileage entries with ordinary receipts', () => {
  const result = scoreReceiptPair(receipt(), receipt({ source: 'mileage', tags: ['Mileage Entry'] }));
  assert.equal(result.isPotential, false);
});

test('requires matching trip details for mileage duplicates', () => {
  const first = receipt({
    source: 'mileage',
    tags: ['Mileage Entry'],
    notes: 'Client visit | Colombo to Kandy | 150 miles x $0.70/mi',
  });
  const second = receipt({
    source: 'mileage',
    tags: ['Mileage Entry'],
    notes: 'Client visit | Colombo to Kandy | 150 miles x $0.70/mi',
  });
  assert.equal(scoreReceiptPair(first, second).isPotential, true);
});

test('identical file hashes are high-confidence duplicates', () => {
  const fileHash = hashFile(Buffer.from('receipt bytes'));
  const result = scoreReceiptPair(receipt({ file_hash: fileHash }), receipt({ file_hash: fileHash }));
  assert.equal(result.score, 100);
  assert.equal(result.confidence, 'high');
});

test('matching explicit receipt numbers are high-confidence duplicates', () => {
  const result = scoreReceiptPair(
    receipt({ receipt_number: 'INV-001', total_amount: 10 }),
    receipt({ receipt_number: 'inv 001', total_amount: 999 })
  );
  assert.equal(result.score, 100);
  assert.equal(result.isPotential, true);
});

test('different explicit currencies are never treated as duplicates', () => {
  const result = scoreReceiptPair(receipt({ currency: 'LKR' }), receipt({ currency: 'USD' }));
  assert.equal(result.isPotential, false);
});
