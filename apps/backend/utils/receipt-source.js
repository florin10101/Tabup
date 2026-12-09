const RECEIPT_SOURCES = Object.freeze({
  MANUAL: 'manual',
  MILEAGE: 'mileage',
  WEB_UPLOAD: 'web-upload',
  EMAIL_UPLOAD: 'email-upload',
  EMAIL_ENTRY: 'email-entry',
  SMS_UPLOAD: 'sms-upload',
});

function getManualReceiptSource(tags) {
  return Array.isArray(tags) && tags.includes('Mileage Entry')
    ? RECEIPT_SOURCES.MILEAGE
    : RECEIPT_SOURCES.MANUAL;
}

module.exports = {
  RECEIPT_SOURCES,
  getManualReceiptSource,
};
