const crypto = require('crypto');

function normalizeE164(value) {
  if (typeof value !== 'string') return null;

  const trimmed = value.trim();
  const normalized = trimmed.startsWith('+')
    ? `+${trimmed.slice(1).replace(/\D/g, '')}`
    : null;

  if (!normalized || !/^\+[1-9]\d{7,14}$/.test(normalized)) {
    return null;
  }

  return normalized;
}

function phoneMappingId(phoneNumber) {
  return crypto.createHash('sha256').update(phoneNumber).digest('hex');
}

function normalizePrimaryPhone(value) {
  if (value == null) return null;

  const raw = String(value).trim();
  if (!raw) return null;

  if (raw.startsWith('+')) {
    const normalized = normalizeE164(raw);
    return normalized && /^\+1\d{10}$/.test(normalized) ? normalized : null;
  }

  const digits = raw.replace(/\D/g, '');
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (ten.length !== 10) return null;
  return `+1${ten}`;
}

module.exports = { normalizeE164, normalizePrimaryPhone, phoneMappingId };
