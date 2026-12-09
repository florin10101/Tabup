const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  calendarDaysSinceDeleted,
  shouldPermanentlyDelete,
  isReceiptDeleted,
  becameSoftDeleted,
  RETENTION_DAYS,
} = require('../utils/receipt-trash');

describe('receipt-trash date retention', () => {
  it('treats missing soft-delete fields as not deleted', () => {
    assert.equal(isReceiptDeleted({}), false);
    assert.equal(isReceiptDeleted({ is_deleted: false }), false);
    assert.equal(isReceiptDeleted({ is_deleted: true }), true);
    assert.equal(isReceiptDeleted({ deleted_at: '2026-01-01T12:00:00.000Z' }), true);
  });

  it('counts calendar days in ET and ignores time of day', () => {
    // deleted midday ET on Nov 1; "now" is midnight ET on Nov 16 → 15 days
    const deletedAt = '2026-11-01T17:00:00.000Z'; // 12:00 ET
    const now = new Date('2026-11-16T05:00:00.000Z'); // 00:00 ET
    assert.equal(calendarDaysSinceDeleted(deletedAt, now), 15);
    assert.equal(shouldPermanentlyDelete(deletedAt, now), true);
  });

  it('does not purge before retention days elapse', () => {
    const deletedAt = '2026-11-01T17:00:00.000Z';
    const now = new Date('2026-11-15T05:00:00.000Z'); // 00:00 ET on day 14
    assert.equal(calendarDaysSinceDeleted(deletedAt, now), 14);
    assert.equal(shouldPermanentlyDelete(deletedAt, now), false);
  });

  it('uses RETENTION_DAYS of 15', () => {
    assert.equal(RETENTION_DAYS, 15);
  });

  it('detects only the transition into Recently Deleted', () => {
    const active = { is_deleted: false, deleted_at: null };
    const deleted = { is_deleted: true, deleted_at: '2026-12-02T12:00:00.000Z' };
    assert.equal(becameSoftDeleted(active, deleted), true);
    assert.equal(becameSoftDeleted(null, deleted), true);
    assert.equal(becameSoftDeleted(deleted, deleted), false);
    assert.equal(becameSoftDeleted(deleted, active), false);
    assert.equal(becameSoftDeleted(active, { ...active, vendor_name: 'Cafe' }), false);
  });
});
