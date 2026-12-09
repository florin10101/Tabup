const SOURCE_KEYS = [
  'manual', 'mileage', 'webUpload', 'emailAttachment',
  'emailText', 'smsText', 'smsAttachment', 'other',
];

const CHANNEL_KEYS = ['manual', 'email', 'sms'];

function isMileageReceipt(receipt = {}) {
  const source = receipt.source;
  const pathname = String(receipt.image_pathname || '');
  const isMileageTag = Array.isArray(receipt.tags) && receipt.tags.includes('Mileage Entry');
  return source === 'mileage' || isMileageTag || pathname.startsWith('mileage/');
}

function receiptSourceKey(receipt = {}) {
  if (isMileageReceipt(receipt)) return 'mileage';

  const source = receipt.source;
  const pathname = String(receipt.image_pathname || '');

  if (source === 'manual' || (!source && pathname.startsWith('manual/'))) return 'manual';
  if (source === 'web-upload') return 'webUpload';
  if (source === 'email-upload') return 'emailAttachment';
  if (source === 'email-entry') return 'emailText';
  if (['sms-upload', 'mobile-upload', 'mobile-entry'].includes(source)) {
    return receipt.media_type || pathname.startsWith('receipts/')
      ? 'smsAttachment'
      : 'smsText';
  }
  return 'other';
}

function receiptChannelKey(receipt = {}) {
  const source = receipt.source;
  if (source === 'email-upload' || source === 'email-entry') return 'email';
  if (['sms-upload', 'mobile-upload', 'mobile-entry'].includes(source)) return 'sms';
  return 'manual';
}

function emptyChannelCounts() {
  return Object.fromEntries(CHANNEL_KEYS.map((key) => [key, 0]));
}

function countReceiptSources(receipts) {
  const counts = Object.fromEntries(SOURCE_KEYS.map((key) => [key, 0]));
  for (const receipt of receipts) counts[receiptSourceKey(receipt)] += 1;
  return counts;
}

/** App-wide totals: receipts vs mileage, each split by manual / email / sms. */
function countAppWideContent(receipts) {
  const result = {
    receipts: { total: 0, byChannel: emptyChannelCounts() },
    mileage: { total: 0, byChannel: emptyChannelCounts() },
  };
  for (const receipt of receipts) {
    const bucket = isMileageReceipt(receipt) ? result.mileage : result.receipts;
    const channel = receiptChannelKey(receipt);
    bucket.total += 1;
    bucket.byChannel[channel] += 1;
  }
  return result;
}

module.exports = {
  SOURCE_KEYS,
  CHANNEL_KEYS,
  isMileageReceipt,
  receiptSourceKey,
  receiptChannelKey,
  countReceiptSources,
  countAppWideContent,
};
