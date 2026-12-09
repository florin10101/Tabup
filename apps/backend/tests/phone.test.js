const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeE164, normalizePrimaryPhone, phoneMappingId } = require('../utils/phone');

test('normalizeE164 accepts international phone formatting', () => {
  assert.equal(normalizeE164('+94 77 123 4567'), '+94771234567');
  assert.equal(normalizeE164('+1 (574) 203-0958'), '+15742030958');
});

test('normalizeE164 rejects local, malformed, and oversized numbers', () => {
  assert.equal(normalizeE164('0771234567'), null);
  assert.equal(normalizeE164('+0123456789'), null);
  assert.equal(normalizeE164('+1234567890123456'), null);
  assert.equal(normalizeE164('hello'), null);
});

test('normalizePrimaryPhone accepts US 10-digit and +1 E.164', () => {
  assert.equal(normalizePrimaryPhone('5742030958'), '+15742030958');
  assert.equal(normalizePrimaryPhone('15742030958'), '+15742030958');
  assert.equal(normalizePrimaryPhone('+1 (574) 203-0958'), '+15742030958');
  assert.equal(normalizePrimaryPhone(null), null);
  assert.equal(normalizePrimaryPhone(''), null);
});

test('normalizePrimaryPhone rejects non-US and incomplete numbers', () => {
  assert.equal(normalizePrimaryPhone('574203095'), null);
  assert.equal(normalizePrimaryPhone('+94 77 123 4567'), null);
  assert.equal(normalizePrimaryPhone('hello'), null);
});

test('phoneMappingId is stable without exposing the phone number', () => {
  const id = phoneMappingId('+12025550143');
  assert.equal(id, phoneMappingId('+12025550143'));
  assert.equal(id.length, 64);
  assert.equal(id.includes('12025550143'), false);
});
