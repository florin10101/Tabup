const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildRateId,
  formatRateValue,
  formatRateLabel,
  mapApiRecords,
  toStoredRate,
  sortRates,
  findRateForDate,
  seedRates,
  mileageBusinessUrl,
} = require('../utils/irs-rates');

const SAMPLE_PAYLOAD = {
  data: {
    taxYear: 2026,
    id: 'mileage.business',
    records: [
      {
        id: 'mileage.business',
        taxYear: 2026,
        value: 0.725,
        unit: 'usd_per_mile',
        effectiveFrom: '2026-01-01',
        effectiveTo: '2026-06-30',
        status: 'enacted',
      },
      {
        id: 'mileage.business',
        taxYear: 2026,
        value: 0.76,
        unit: 'usd_per_mile',
        effectiveFrom: '2026-07-01',
        effectiveTo: '2026-12-31',
        status: 'enacted',
      },
      {
        id: 'mileage.business',
        taxYear: 2026,
        value: 0.99,
        unit: 'usd_per_km',
        effectiveFrom: '2026-01-01',
        effectiveTo: '2026-12-31',
      },
    ],
  },
};

test('buildRateId combines tax year and effectiveFrom date', () => {
  assert.equal(buildRateId(2026, '2026-01-01'), '2026_2026-01-01');
  assert.equal(buildRateId(2026, '2026-07-01'), '2026_2026-07-01');
});

test('formatRateValue keeps three decimals only when needed', () => {
  assert.equal(formatRateValue(0.725), '0.725');
  assert.equal(formatRateValue(0.76), '0.76');
  assert.equal(formatRateValue(0.7), '0.70');
});

test('formatRateLabel includes year, per-mile value, and effective month/day range', () => {
  assert.equal(
    formatRateLabel(2026, 0.725, '2026-01-01', '2026-06-30'),
    '2026 - $0.725/mile (Jan 1 – Jun 30)'
  );
  assert.equal(
    formatRateLabel(2025, 0.7, '2025-01-01', '2025-12-31'),
    '2025 - $0.70/mile (Jan 1 – Dec 31)'
  );
});

test('mapApiRecords keeps only usd_per_mile records and maps stored fields', () => {
  const rates = mapApiRecords(SAMPLE_PAYLOAD);
  assert.equal(rates.length, 2);
  assert.deepEqual(rates[0], {
    id: '2026_2026-01-01',
    taxYear: 2026,
    value: 0.725,
    effectiveFrom: '2026-01-01',
    effectiveTo: '2026-06-30',
    unit: 'usd_per_mile',
    label: '2026 - $0.725/mile (Jan 1 – Jun 30)',
  });
  assert.equal(rates[1].id, '2026_2026-07-01');
  assert.equal(rates[1].value, 0.76);
});

test('toStoredRate ignores records without a usable rate or date', () => {
  assert.equal(toStoredRate({ unit: 'usd_per_mile', taxYear: 2026, value: 0.7 }), null);
  assert.equal(toStoredRate({ unit: 'usd_per_km', taxYear: 2026, value: 0.7, effectiveFrom: '2026-01-01' }), null);
});

test('sortRates orders by newest tax year and latest effective date first', () => {
  const sorted = sortRates([
    { taxYear: 2025, effectiveFrom: '2025-01-01' },
    { taxYear: 2026, effectiveFrom: '2026-01-01' },
    { taxYear: 2026, effectiveFrom: '2026-07-01' },
  ]);
  assert.deepEqual(sorted.map((rate) => `${rate.taxYear}_${rate.effectiveFrom}`), [
    '2026_2026-07-01',
    '2026_2026-01-01',
    '2025_2025-01-01',
  ]);
});

test('findRateForDate selects the rate covering the mileage date', () => {
  const rates = sortRates(seedRates());

  assert.equal(findRateForDate(rates, '2026-06-30')?.value, 0.725);
  assert.equal(findRateForDate(rates, '2026-07-01')?.value, 0.76);
  assert.equal(findRateForDate(rates, '2025-12-31')?.value, 0.7);
});

test('findRateForDate returns null for an invalid or uncovered date', () => {
  const rates = sortRates(seedRates());

  assert.equal(findRateForDate(rates, 'not-a-date'), null);
  assert.equal(findRateForDate(rates, '2023-12-31'), null);
});

test('seed rates cover historical years the live API does not return', () => {
  const seeded = seedRates();
  assert.deepEqual(seeded.map((rate) => rate.id), [
    '2024_2024-01-01',
    '2025_2025-01-01',
    '2026_2026-01-01',
    '2026_2026-07-01',
  ]);
});

test('mileageBusinessUrl requests the current tax year by default', () => {
  assert.equal(
    mileageBusinessUrl(2026),
    'https://api.arcandledger.com/v1/tax-parameters/mileage.business?year=2026'
  );
});
