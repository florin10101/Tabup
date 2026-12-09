const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  parseMileageNotes,
  formatMileageNotes,
  applyMileageRateForDateChange,
} = require('../utils/mileage-notes');
const { seedRates, findRateForDate } = require('../utils/irs-rates');

test('parseMileageNotes extracts route, miles, rate, and round trip', () => {
  const parsed = parseMileageNotes(
    'Home → Office | 24 miles × $0.70/mi (IRS 2025) | (round trip from 12 mi)'
  );
  assert.equal(parsed.tripFrom, 'Home');
  assert.equal(parsed.tripTo, 'Office');
  assert.equal(parsed.totalMiles, 24);
  assert.equal(parsed.oneWayMiles, 12);
  assert.equal(parsed.rateValue, 0.7);
  assert.equal(parsed.irsYear, '2025');
  assert.equal(parsed.isRoundTrip, true);
});

test('formatMileageNotes rebuilds the standard note string', () => {
  const rate = findRateForDate(seedRates(), '2025-06-15');
  const notes = formatMileageNotes(
    {
      tripFrom: 'Home',
      tripTo: 'Office',
      totalMiles: 24,
      oneWayMiles: 12,
      isRoundTrip: true,
    },
    rate
  );
  assert.equal(notes, 'Home → Office | 24 miles × $0.70/mi (IRS 2025) | (round trip from 12 mi)');
});

test('applyMileageRateForDateChange recalculates total and notes for the new date', () => {
  const rates = seedRates();
  const existing = {
    tags: ['Mileage Entry'],
    receipt_date: '2025-06-15',
    total_amount: 16.8,
    notes: 'Home → Office | 24 miles × $0.70/mi (IRS 2025) | (round trip from 12 mi)',
  };
  const updates = { receipt_date: '2026-08-01' };

  applyMileageRateForDateChange({
    existing,
    updates,
    rates,
    receiptDateProvided: true,
    totalAmountProvided: false,
    notesProvided: false,
  });

  assert.equal(updates.total_amount, 18.24); // 24 * 0.76
  assert.equal(
    updates.notes,
    'Home → Office | 24 miles × $0.76/mi (IRS 2026) | (round trip from 12 mi)'
  );
});

test('applyMileageRateForDateChange respects explicit total/notes overrides', () => {
  const rates = seedRates();
  const existing = {
    tags: ['Mileage Entry'],
    receipt_date: '2025-06-15',
    total_amount: 16.8,
    notes: 'Home → Office | 24 miles × $0.70/mi (IRS 2025)',
  };
  const updates = {
    receipt_date: '2026-08-01',
    total_amount: 99,
    notes: 'custom note',
  };

  applyMileageRateForDateChange({
    existing,
    updates,
    rates,
    receiptDateProvided: true,
    totalAmountProvided: true,
    notesProvided: true,
  });

  assert.equal(updates.total_amount, 99);
  assert.equal(updates.notes, 'custom note');
});

test('applyMileageRateForDateChange ignores non-mileage receipts', () => {
  const rates = seedRates();
  const existing = {
    tags: ['Restaurant'],
    receipt_date: '2025-06-15',
    total_amount: 40,
    notes: 'Lunch',
  };
  const updates = { receipt_date: '2026-08-01' };

  applyMileageRateForDateChange({
    existing,
    updates,
    rates,
    receiptDateProvided: true,
    totalAmountProvided: false,
    notesProvided: false,
  });

  assert.equal(updates.total_amount, undefined);
  assert.equal(updates.notes, undefined);
});
