const test = require('node:test');
const assert = require('node:assert/strict');
const { ACTIVITY_OUTCOMES, ACTIVITY_SOURCES, buildActivityEvent } = require('../services/activity-log');
const { signalAction, signalActivityDetails } = require('../services/signal-activity');

test('classifies signal changes without including signal names or config', () => {
  assert.equal(signalAction('create'), 'signal.create');
  assert.equal(signalAction('update'), 'signal.update');
  assert.equal(signalAction('update', 'paused'), 'signal.pause');
  assert.equal(signalAction('update', 'active'), 'signal.resume');
  assert.equal(signalAction('delete'), 'signal.delete');
  assert.throws(() => signalAction('read'), /Unknown signal operation/);

  const event = buildActivityEvent('user-1', signalActivityDetails({
    operation: 'update', status: 'paused', outcome: ACTIVITY_OUTCOMES.SUCCESS,
    source: ACTIVITY_SOURCES.SMS, monitorId: 'monitor-1',
  }));
  assert.equal(event.action, 'signal.pause');
  assert.equal(event.source, 'sms');
  assert.equal(event.resource_id, 'monitor-1');
  assert.equal(event.name, undefined);
  assert.equal(event.config, undefined);
});

test('does not record arbitrary client input as a signal ID', () => {
  const details = signalActivityDetails({
    operation: 'delete', outcome: ACTIVITY_OUTCOMES.FAILED,
    monitorId: 'private/name', errorCode: 'SIGNAL_NOT_FOUND', httpStatus: 404,
  });
  const event = buildActivityEvent('user-1', details);
  assert.equal(event.resource_id, undefined);
  assert.equal(event.error_code, 'SIGNAL_NOT_FOUND');
  assert.equal(event.http_status, 404);
});
