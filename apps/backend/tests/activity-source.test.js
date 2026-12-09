const test = require('node:test');
const assert = require('node:assert/strict');
const { activitySourceFromRequest } = require('../utils/activity-source');

test('uses only recognized client markers for activity source', () => {
  assert.equal(activitySourceFromRequest({ headers: { 'x-receiptly-client': 'web' } }), 'web');
  assert.equal(activitySourceFromRequest({ headers: { 'x-receiptly-client': 'mobile' } }), 'mobile');
  assert.equal(activitySourceFromRequest({ headers: { 'x-receiptly-client': 'unknown' } }), 'app');
  assert.equal(activitySourceFromRequest({ headers: {} }), 'app');
});
