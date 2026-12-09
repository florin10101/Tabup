/**
 * Parse / rebuild mileage entry notes.
 * Format: "from → to | X miles × $Y/mi (IRS YEAR) | (round trip from Z mi)"
 */

const { formatRateValue, findRateForDate } = require('./irs-rates');

function parseMileageNotes(notes) {
  const defaults = {
    tripFrom: '',
    tripTo: '',
    totalMiles: null,
    oneWayMiles: null,
    irsYear: '',
    rateValue: null,
    isRoundTrip: false,
  };

  if (!notes || typeof notes !== 'string') return defaults;

  const parts = notes.split(' | ');
  const routePart = parts[0] || '';
  const mileagePart = parts[1] || '';
  const roundTripPart = parts[2] || '';

  const arrowIdx = routePart.indexOf(' → ');
  const tripFrom = arrowIdx !== -1 ? routePart.slice(0, arrowIdx).trim() : '';
  const tripTo = arrowIdx !== -1 ? routePart.slice(arrowIdx + 3).trim() : '';

  const milesMatch = mileagePart.match(/^([\d.]+)\s*miles/);
  const yearMatch = mileagePart.match(/IRS\s*(\d{4})/);
  const rateMatch = mileagePart.match(/\$([\d.]+)\/mi/);
  const totalMiles = milesMatch ? Number(milesMatch[1]) : null;
  const irsYear = yearMatch ? yearMatch[1] : '';
  const rateValue = rateMatch ? Number(rateMatch[1]) : null;

  const isRoundTrip = roundTripPart.includes('round trip');
  const roundTripMilesMatch = roundTripPart.match(/from\s*([\d.]+)\s*mi/);
  const oneWayMiles =
    isRoundTrip && roundTripMilesMatch ? Number(roundTripMilesMatch[1]) : totalMiles;

  return {
    tripFrom,
    tripTo,
    totalMiles: Number.isFinite(totalMiles) ? totalMiles : null,
    oneWayMiles: Number.isFinite(oneWayMiles) ? oneWayMiles : null,
    irsYear,
    rateValue: Number.isFinite(rateValue) ? rateValue : null,
    isRoundTrip,
  };
}

function formatMileageNotes({ tripFrom, tripTo, totalMiles, oneWayMiles, isRoundTrip }, rate) {
  const noteParts = [
    tripFrom && tripTo ? `${tripFrom} → ${tripTo}` : null,
    Number.isFinite(totalMiles) && rate
      ? `${totalMiles} miles × $${formatRateValue(rate.value)}/mi (IRS ${rate.taxYear})`
      : null,
    isRoundTrip && Number.isFinite(oneWayMiles)
      ? `(round trip from ${oneWayMiles} mi)`
      : null,
  ].filter(Boolean);

  return noteParts.length > 0 ? noteParts.join(' | ') : null;
}

function isMileageReceipt(receipt) {
  return Array.isArray(receipt?.tags) && receipt.tags.includes('Mileage Entry');
}

/**
 * When a mileage entry's trip date changes, apply the IRS rate that covers
 * that date and refresh total_amount + notes unless the caller overrode them.
 */
function applyMileageRateForDateChange({
  existing,
  updates,
  rates,
  receiptDateProvided,
  totalAmountProvided,
  notesProvided,
}) {
  if (!receiptDateProvided) return updates;
  if (!isMileageReceipt({ tags: updates.tags || existing.tags })) return updates;

  const effectiveDate = updates.receipt_date || existing.receipt_date;
  if (!effectiveDate) return updates;

  const rateInfo = findRateForDate(rates, effectiveDate);
  if (!rateInfo) return updates;

  const notesSource = notesProvided ? updates.notes : existing.notes;
  const parsed = parseMileageNotes(notesSource);
  const totalMiles = parsed.totalMiles;
  if (!Number.isFinite(totalMiles) || totalMiles <= 0) return updates;

  if (!totalAmountProvided) {
    updates.total_amount = Number((totalMiles * rateInfo.value).toFixed(2));
  }

  if (!notesProvided) {
    updates.notes = formatMileageNotes(
      {
        tripFrom: parsed.tripFrom,
        tripTo: parsed.tripTo,
        totalMiles,
        oneWayMiles: parsed.oneWayMiles,
        isRoundTrip: parsed.isRoundTrip,
      },
      rateInfo
    );
  }

  return updates;
}

module.exports = {
  parseMileageNotes,
  formatMileageNotes,
  isMileageReceipt,
  applyMileageRateForDateChange,
};
