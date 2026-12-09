const ARC_LEDGER_MILEAGE_URL = 'https://api.arcandledger.com/v1/tax-parameters/mileage.business';
const USD_PER_MILE = 'usd_per_mile';

const SEED_RATES = Object.freeze([
  { taxYear: 2024, value: 0.67, effectiveFrom: '2024-01-01', effectiveTo: '2024-12-31', unit: USD_PER_MILE },
  { taxYear: 2025, value: 0.7, effectiveFrom: '2025-01-01', effectiveTo: '2025-12-31', unit: USD_PER_MILE },
  { taxYear: 2026, value: 0.725, effectiveFrom: '2026-01-01', effectiveTo: '2026-06-30', unit: USD_PER_MILE },
  { taxYear: 2026, value: 0.76, effectiveFrom: '2026-07-01', effectiveTo: '2026-12-31', unit: USD_PER_MILE },
]);

function buildRateId(taxYear, effectiveFrom) {
  return `${taxYear}_${effectiveFrom}`;
}

function normalizeIsoDate(value) {
  if (!value) return null;
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function formatMonthDay(isoDate) {
  const normalized = normalizeIsoDate(isoDate);
  if (!normalized) return '';
  const [year, month, day] = normalized.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

function formatRateValue(value) {
  const three = Number(value).toFixed(3);
  return three.endsWith('0') ? Number(value).toFixed(2) : three;
}

function formatRateLabel(taxYear, value, effectiveFrom, effectiveTo) {
  const start = formatMonthDay(effectiveFrom);
  const end = formatMonthDay(effectiveTo);
  const datePart = start && end && start !== end ? `${start} – ${end}` : start;
  return `${taxYear} - $${formatRateValue(value)}/mile${datePart ? ` (${datePart})` : ''}`;
}

function toStoredRate(record, fallbackTaxYear) {
  if (!record || record.unit !== USD_PER_MILE) return null;

  const taxYear = Number(record.taxYear ?? fallbackTaxYear);
  const value = Number(record.value);
  const effectiveFrom = normalizeIsoDate(record.effectiveFrom);
  if (!Number.isFinite(taxYear) || !Number.isFinite(value) || !effectiveFrom) return null;

  const effectiveTo = normalizeIsoDate(record.effectiveTo);
  return {
    id: buildRateId(taxYear, effectiveFrom),
    taxYear,
    value,
    effectiveFrom,
    effectiveTo,
    unit: USD_PER_MILE,
    label: formatRateLabel(taxYear, value, effectiveFrom, effectiveTo),
  };
}

function mapApiRecords(payload) {
  const records = payload?.data?.records;
  if (!Array.isArray(records)) return [];

  const fallbackTaxYear = payload?.data?.taxYear;
  const mapped = [];
  const seen = new Set();

  for (const record of records) {
    const rate = toStoredRate(record, fallbackTaxYear);
    if (!rate || seen.has(rate.id)) continue;
    seen.add(rate.id);
    mapped.push(rate);
  }

  return mapped;
}

function sortRates(rates) {
  return [...rates].sort((a, b) => {
    if (b.taxYear !== a.taxYear) return b.taxYear - a.taxYear;
    return String(b.effectiveFrom).localeCompare(String(a.effectiveFrom));
  });
}

function findRateForDate(rates, date) {
  const targetDate = normalizeIsoDate(date);
  if (!targetDate || !Array.isArray(rates)) return null;

  return (
    rates.find(
      (rate) =>
        rate.effectiveFrom <= targetDate &&
        (!rate.effectiveTo || rate.effectiveTo >= targetDate)
    ) || null
  );
}

function seedRates() {
  return SEED_RATES.map((record) => toStoredRate(record)).filter(Boolean);
}

function currentYear() {
  return new Date().getFullYear();
}

function mileageBusinessUrl(year = currentYear()) {
  return `${ARC_LEDGER_MILEAGE_URL}?year=${year}`;
}

module.exports = {
  ARC_LEDGER_MILEAGE_URL,
  USD_PER_MILE,
  SEED_RATES,
  buildRateId,
  normalizeIsoDate,
  formatMonthDay,
  formatRateValue,
  formatRateLabel,
  toStoredRate,
  mapApiRecords,
  sortRates,
  findRateForDate,
  seedRates,
  currentYear,
  mileageBusinessUrl,
};
