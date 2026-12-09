const test = require('node:test');
const assert = require('node:assert/strict');
const { assignUserPlan, cancelUserSubscription, parseEndsAt } = require('../services/admin-subscriptions');

const NOW = '2026-11-11T12:00:00.000Z';

function harness(initial) {
  const writes = [];
  const stripeCalls = [];
  const activity = [];
  const state = {
    row: initial?.row ?? null,
    plan: initial?.plan ?? {
      id: 'partner',
      name: 'Partner',
      hidden: true,
      stripePriceId: 'price_partner',
    },
  };
  const stripe = {
    subscriptions: {
      retrieve: async (id) => {
        stripeCalls.push(['retrieve', id]);
        return initial?.subscription || {
          id,
          schedule: 'sched_1',
          items: { data: [{ id: 'si_1', price: { id: 'price_old' } }] },
        };
      },
      update: async (id, values) => {
        stripeCalls.push(['update', id, values]);
        return { id };
      },
      cancel: async (id) => {
        stripeCalls.push(['cancel', id]);
        return { id };
      },
    },
    subscriptionSchedules: {
      release: async (id) => {
        stripeCalls.push(['release', id]);
      },
    },
  };
  const deps = {
    now: NOW,
    loadUser: async (uid) => uid,
    getPlan: async (id) => (state.plan && state.plan.id === id ? state.plan : null),
    getSubscription: async () => state.row,
    upsertSubscription: async (uid, patch) => {
      writes.push([uid, patch]);
      state.row = { ...(state.row || {}), ...patch };
      return state.row;
    },
    syncCustomer: async (...args) => {
      stripeCalls.push(['sync', ...args]);
    },
    getStripe: () => stripe,
    recordActivity: async (...args) => {
      activity.push(args);
    },
  };
  return { deps, writes, stripeCalls, activity, state };
}

test('assigns a hidden package without charging and cancels Stripe billing', async () => {
  const { deps, writes, stripeCalls, activity } = harness({
    row: {
      plan_id: 'plus',
      status: 'active',
      stripe_subscription_id: 'sub_123',
      stripe_customer_id: 'cus_123',
      managed_by: null,
    },
  });

  const result = await assignUserPlan('user-1', {
    planId: 'partner',
    mode: 'manual',
    endsAt: '2026-12-01T00:00:00.000Z',
    actorUid: 'admin-1',
  }, deps);

  assert.equal(result.planId, 'partner');
  assert.deepEqual(stripeCalls[0], ['cancel', 'sub_123']);
  const patch = writes.at(-1)[1];
  assert.equal(patch.plan_id, 'partner');
  assert.equal(patch.managed_by, 'admin');
  assert.equal(patch.assigned_by, 'admin-1');
  assert.equal(patch.stripe_subscription_id, null);
  assert.equal(patch.cancel_at_period_end, true);
  assert.equal(patch.current_period_start, null);
  assert.equal(patch.current_period_end, '2026-12-01T00:00:00.000Z');
  assert.deepEqual(activity, [['user-1', 'partner', 'manual']]);
});

test('changes the billed subscription onto a hidden package price', async () => {
  const { deps, writes, stripeCalls, activity } = harness({
    row: {
      plan_id: 'plus',
      status: 'active',
      stripe_subscription_id: 'sub_123',
      stripe_customer_id: 'cus_123',
      managed_by: null,
    },
  });

  await assignUserPlan('user-1', {
    planId: 'partner',
    mode: 'stripe',
    actorUid: 'admin-1',
  }, deps);

  assert.deepEqual(stripeCalls[0], ['retrieve', 'sub_123']);
  assert.deepEqual(stripeCalls[1], ['release', 'sched_1']);
  assert.equal(stripeCalls[2][0], 'update');
  assert.equal(stripeCalls[2][2].items[0].price, 'price_partner');
  assert.equal(stripeCalls[2][2].cancel_at_period_end, false);
  assert.deepEqual(stripeCalls[3], ['sync', 'cus_123', 'user-1']);
  assert.equal(writes.at(-1)[1].managed_by, null);
  assert.deepEqual(activity, [['user-1', 'partner', 'stripe']]);
});

test('rejects a billed change when the user has no Stripe subscription', async () => {
  const { deps, stripeCalls } = harness({
    row: { plan_id: 'free', status: 'active', stripe_subscription_id: null, stripe_customer_id: null },
  });
  await assert.rejects(
    assignUserPlan('user-1', { planId: 'partner', mode: 'stripe', actorUid: 'admin-1' }, deps),
    { status: 400, message: 'This user has no billed subscription to change.' },
  );
  assert.equal(stripeCalls.length, 0);
});

test('rejects an unknown package and a past end date', async () => {
  const { deps } = harness({ plan: null, row: null });
  await assert.rejects(
    assignUserPlan('user-1', { planId: 'missing', mode: 'manual', actorUid: 'admin-1' }, deps),
    { status: 400 },
  );
  assert.throws(() => parseEndsAt('2020-01-01T00:00:00.000Z', new Date(NOW)), { status: 400 });
  assert.equal(parseEndsAt('', new Date(NOW)), null);
});

test('cancels a billed subscription immediately and at period end', async () => {
  const immediate = harness({
    row: {
      plan_id: 'plus',
      status: 'active',
      stripe_subscription_id: 'sub_123',
      stripe_customer_id: 'cus_123',
    },
  });
  await cancelUserSubscription('user-1', { when: 'now', actorUid: 'admin-1' }, immediate.deps);
  assert.deepEqual(immediate.stripeCalls[0], ['cancel', 'sub_123']);
  assert.equal(immediate.writes.at(-1)[1].plan_id, 'free');
  assert.equal(immediate.writes.at(-1)[1].managed_by, null);
  assert.deepEqual(immediate.activity, [['user-1', 'free', 'cancel_now']]);

  const later = harness({
    row: {
      plan_id: 'plus',
      status: 'active',
      stripe_subscription_id: 'sub_123',
      stripe_customer_id: 'cus_123',
    },
  });
  await cancelUserSubscription('user-1', { when: 'period_end', actorUid: 'admin-1' }, later.deps);
  assert.equal(later.stripeCalls[2][2].cancel_at_period_end, true);
  assert.deepEqual(later.activity, [['user-1', 'plus', 'cancel_period_end']]);
});

test('cancels an open-ended administrator grant only immediately', async () => {
  const { deps } = harness({
    row: {
      plan_id: 'partner',
      status: 'active',
      managed_by: 'admin',
      stripe_subscription_id: null,
      current_period_end: null,
    },
  });
  await assert.rejects(
    cancelUserSubscription('user-1', { when: 'period_end', actorUid: 'admin-1' }, deps),
    { status: 400 },
  );
  const result = await cancelUserSubscription('user-1', { when: 'now', actorUid: 'admin-1' }, deps);
  assert.equal(result.planId, 'free');
});

test('refuses to cancel a user who is already on Free', async () => {
  const { deps } = harness({
    row: { plan_id: 'free', status: 'canceled', stripe_subscription_id: null },
  });
  await assert.rejects(
    cancelUserSubscription('user-1', { when: 'now', actorUid: 'admin-1' }, deps),
    { status: 400, message: 'This user does not have a subscription to cancel.' },
  );
});
