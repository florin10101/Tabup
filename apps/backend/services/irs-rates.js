const { db } = require('../config/firebase');
const {
  mapApiRecords,
  seedRates,
  sortRates,
  mileageBusinessUrl,
  toStoredRate,
} = require('../utils/irs-rates');

const COLLECTION = 'irs_mileage_rates';
const FETCH_TIMEOUT_MS = 8000;

function collectionRef() {
  return db.collection(COLLECTION);
}

function toFirestoreDoc(rate) {
  return {
    taxYear: rate.taxYear,
    value: rate.value,
    effectiveFrom: rate.effectiveFrom,
    effectiveTo: rate.effectiveTo,
    unit: rate.unit,
    updatedAt: new Date().toISOString(),
  };
}

function fromFirestoreDoc(data) {
  return toStoredRate({
    taxYear: data.taxYear,
    value: data.value,
    effectiveFrom: data.effectiveFrom,
    effectiveTo: data.effectiveTo,
    unit: data.unit,
  });
}

async function fetchCurrentYearRatesFromApi() {
  const response = await fetch(mileageBusinessUrl(), {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'TabUp/1.0',
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Arc & Ledger mileage API failed (${response.status})`);
  }

  const payload = await response.json();
  return mapApiRecords(payload);
}

async function upsertRates(rates) {
  if (!rates.length) return;

  const batch = db.batch();
  for (const rate of rates) {
    batch.set(collectionRef().doc(rate.id), toFirestoreDoc(rate), { merge: true });
  }
  await batch.commit();
}

async function seedMissingRates(rates) {
  if (!rates.length) return;

  const refs = rates.map((rate) => collectionRef().doc(rate.id));
  const snapshots = await db.getAll(...refs);
  const missing = [];

  snapshots.forEach((snap, index) => {
    if (!snap.exists) missing.push(rates[index]);
  });

  if (missing.length) await upsertRates(missing);
}

async function listStoredRates() {
  const snapshot = await collectionRef().get();
  const rates = [];

  snapshot.forEach((doc) => {
    const rate = fromFirestoreDoc(doc.data() || {});
    if (rate) rates.push(rate);
  });

  return sortRates(rates);
}

async function syncAndListIrsRates() {
  try {
    const apiRates = await fetchCurrentYearRatesFromApi();
    await upsertRates(apiRates);
  } catch (error) {
    console.error('[irs-rates] Failed to sync current-year rates from Arc & Ledger:', error.message);
  }

  try {
    await seedMissingRates(seedRates());
  } catch (error) {
    console.error('[irs-rates] Failed to seed IRS rates:', error.message);
  }

  return listStoredRates();
}

module.exports = {
  COLLECTION,
  syncAndListIrsRates,
};
