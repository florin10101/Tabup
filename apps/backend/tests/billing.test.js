const test = require('node:test');
const assert = require('node:assert/strict');
const {
  PLAN_ORDER,
  comparePlans,
  formatPrice,
  buildLimitMessage,
  buildSmsAssistantLimitMessage,
  dailyTokenLimit,
  isDailyKind,
  isPackageId,
  isPlanId,
  isQualitativeKind,
  limitFor,
  nextPlanId,
  DEFAULT_PLANS,
} = require('../services/billing/plans');
const { packageFromDoc, validatePackageWrite } = require('../services/billing/packages');
const { subscriptionPatchForStripeSync } = require('../services/billing/sync');
const { toPublicCard } = require('../services/billing/payment-methods');
const { planFromProduct, positiveInt } = require('../services/billing/catalog');
const { pendingChange, adminGrantExpired, calendarMonthPeriod, calendarDayPeriod } = require('../services/billing/entitlements');

test('plan order and comparisons match Free, Plus, Pro, Max', () => {
  assert.deepEqual(PLAN_ORDER, ['free', 'plus', 'pro', 'max']);
  assert.equal(comparePlans('plus', 'free') > 0, true);
  assert.equal(comparePlans('pro', 'max') < 0, true);
  assert.equal(nextPlanId('free'), 'plus');
  assert.equal(nextPlanId('max'), null);
  assert.equal(isPlanId('plus'), true);
  assert.equal(isPlanId('enterprise'), false);
  assert.equal(isPackageId('enterprise'), true);
  assert.equal(isPackageId('Plus'), false);
  assert.equal(nextPlanId('starter', ['free', 'starter', 'plus']), 'plus');
  assert.equal(comparePlans('starter', 'plus', ['free', 'starter', 'plus']) < 0, true);
});

test('prices and limit copy match the plan cards', () => {
  assert.equal(formatPrice(0), '$0');
  assert.equal(formatPrice(299), '$2.99');
  assert.equal(limitFor(DEFAULT_PLANS.free.limits, 'ai_scan'), 15);
  assert.equal(limitFor(DEFAULT_PLANS.plus.limits, 'active_signal'), 5);
  assert.equal(isQualitativeKind('semantic_search'), true);
  assert.equal(isQualitativeKind('assistant_input_token'), true);
  assert.equal(isQualitativeKind('ai_scan'), false);
  assert.equal(isDailyKind('assistant_input_token_daily'), true);
  assert.equal(isQualitativeKind('assistant_input_token_daily'), true);
  assert.equal(limitFor(DEFAULT_PLANS.free.limits, 'assistant_input_token'), 45000);
  assert.equal(limitFor(DEFAULT_PLANS.free.limits, 'assistant_output_token'), 15000);
  assert.equal(dailyTokenLimit(45000, 15), 6750);
  assert.equal(limitFor(DEFAULT_PLANS.free.limits, 'assistant_input_token_daily'), 6750);
  assert.equal(limitFor(DEFAULT_PLANS.free.limits, 'assistant_output_token_daily'), 2250);
  assert.match(buildLimitMessage('ai_scan', 15, 'Free'), /all 15 AI expense scans/);
  assert.match(buildLimitMessage('assistant_input_token', 45000, 'Free'), /this month's AI Assistant quota/);
  assert.doesNotMatch(buildLimitMessage('assistant_input_token', 45000, 'Free'), /45000|45,000/);
  assert.match(buildLimitMessage('assistant_input_token', 45000, 'Free'), /Upgrade/);
  assert.match(buildLimitMessage('assistant_input_token_daily', 6750, 'Free'), /daily AI Assistant quota/);
  assert.doesNotMatch(buildLimitMessage('assistant_input_token_daily', 6750, 'Free'), /6750|6,750/);
  assert.match(buildLimitMessage('assistant_output_token_daily', 2250, 'Plus'), /daily AI Assistant quota/);
  assert.match(buildLimitMessage('active_signal', 1, 'Free'), /1 active Signal/);
});

test('SMS assistant limit messages name the next package and stay short', () => {
  const dailyFree = buildSmsAssistantLimitMessage({
    kind: 'assistant_input_token_daily',
    planId: 'free',
    planName: 'Free',
    nextPlanId: 'plus',
  });
  assert.match(dailyFree, /today's daily AI Assistant quota/);
  assert.match(dailyFree, /Free/);
  assert.match(dailyFree, /Upgrade to Plus in the app/);
  assert.ok(dailyFree.length <= 320);

  const monthlyPlus = buildSmsAssistantLimitMessage({
    kind: 'assistant_output_token',
    planId: 'plus',
    planName: 'Plus',
    nextPlanId: 'pro',
  });
  assert.match(monthlyPlus, /this month's AI Assistant quota/);
  assert.match(monthlyPlus, /Plus/);
  assert.match(monthlyPlus, /Upgrade to Pro in the app/);
  assert.ok(monthlyPlus.length <= 320);

  const monthlyMax = buildSmsAssistantLimitMessage({
    kind: 'assistant_input_token',
    planId: 'max',
    planName: 'Max',
    nextPlanId: null,
  });
  assert.match(monthlyMax, /Max/);
  assert.match(monthlyMax, /wait until it resets/);
  assert.doesNotMatch(monthlyMax, /Upgrade to/);
});

test('stripe product metadata overrides the fallback plan', () => {
  const plan = planFromProduct(
    {
      name: 'Tab Up Plus',
      metadata: {
        tabup_plan: 'plus',
        ai_scans_per_month: '80',
        features: 'Eighty scans|More Signals',
      },
      default_price: {
        id: 'price_plus',
        active: true,
        unit_amount: 499,
        recurring: { interval: 'month' },
      },
    },
    DEFAULT_PLANS.plus,
  );
  assert.equal(plan.name, 'Plus');
  assert.equal(plan.priceCents, 499);
  assert.equal(plan.stripePriceId, 'price_plus');
  assert.equal(plan.limits.aiScansPerMonth, 80);
  assert.equal(plan.limits.activeSignals, DEFAULT_PLANS.plus.limits.activeSignals);
  assert.deepEqual(plan.features, ['Eighty scans', 'More Signals']);
  assert.equal(positiveInt('nope', 3), 3);
  assert.equal(planFromProduct({ name: 'Yearly', metadata: {}, default_price: { id: 'p', active: true, unit_amount: 100, recurring: { interval: 'year' } } }, DEFAULT_PLANS.pro), null);
});

test('pending plan changes prefer a scheduled downgrade, then cancellation', () => {
  const downgrade = pendingChange(
    { pending_plan_id: 'plus', pending_change_at: '2026-12-01T00:00:00.000Z', cancel_at_period_end: false },
    'pro',
  );
  assert.deepEqual(downgrade, { planId: 'plus', effectiveAt: '2026-12-01T00:00:00.000Z' });

  const cancel = pendingChange(
    { pending_plan_id: null, pending_change_at: null, cancel_at_period_end: true, current_period_end: '2026-12-01T00:00:00.000Z' },
    'plus',
  );
  assert.equal(cancel.planId, 'free');

  assert.equal(pendingChange(null, 'free'), null);
});

test('package records validate and round-trip from stored fields', () => {
  const fields = validatePackageWrite({
    name: 'Starter',
    priceCents: 499,
    sortOrder: 4,
    popular: true,
    features: [' Forty scans '],
    limits: {
      aiScansPerMonth: 40,
      activeSignals: 3,
      signalCreationsPerMonth: 6,
      assistantInputTokensPerMonth: 120000,
      assistantOutputTokensPerMonth: 40000,
      assistantInputDailyPercent: 20,
      assistantOutputDailyPercent: 10,
      semanticSearchesPerMonth: 100,
    },
  }, { isFree: false });
  assert.equal(fields.priceCents, 499);
  assert.deepEqual(fields.features, ['Forty scans']);
  assert.equal(fields.limits.assistantInputDailyPercent, 20);
  assert.equal(fields.limits.assistantOutputDailyPercent, 10);

  const stored = packageFromDoc('starter', fields);
  assert.equal(stored.name, 'Starter');
  assert.equal(stored.limits.aiScansPerMonth, 40);
  assert.equal(stored.limits.assistantInputTokensPerMonth, 120000);
  assert.equal(stored.limits.assistantOutputTokensPerMonth, 40000);
  assert.equal(stored.limits.assistantInputDailyPercent, 20);
  assert.equal(stored.limits.assistantOutputDailyPercent, 10);
  assert.equal(stored.popular, true);
  assert.equal(stored.hidden, false);
  assert.equal(stored.promoCode, null);
  assert.equal(stored.stripePromoCodeId, null);
  assert.equal(packageFromDoc('nope!', fields), null);

  const withPromo = packageFromDoc('starter', {
    ...fields,
    promoCode: 'PUBLICBETA',
    stripePromoCodeId: 'promo_abc',
  });
  assert.equal(withPromo.promoCode, 'PUBLICBETA');
  assert.equal(withPromo.stripePromoCodeId, 'promo_abc');

  const hidden = validatePackageWrite({ ...fields, hidden: true }, { isFree: false });
  assert.equal(hidden.hidden, true);
  assert.equal(packageFromDoc('starter', hidden).hidden, true);
  assert.throws(
    () => validatePackageWrite({ ...fields, hidden: true, priceCents: 0 }, { isFree: true }),
    (error) => error.status === 400,
  );

  const legacy = packageFromDoc('starter', {
    ...fields,
    limits: {
      aiScansPerMonth: 40,
      activeSignals: 3,
      signalCreationsPerMonth: 6,
      assistantQueriesPerMonth: 80,
      semanticSearchesPerMonth: 100,
    },
  });
  assert.equal(legacy.limits.assistantInputTokensPerMonth, 120000);
  assert.equal(legacy.limits.assistantOutputTokensPerMonth, 40000);
  assert.equal(legacy.limits.assistantInputDailyPercent, 15);
  assert.equal(legacy.limits.assistantOutputDailyPercent, 15);

  assert.throws(
    () => validatePackageWrite({ ...fields, priceCents: 10 }, { isFree: false }),
    (error) => error.status === 400,
  );
  assert.throws(
    () => validatePackageWrite({ ...fields, priceCents: 100 }, { isFree: true }),
    (error) => error.status === 400,
  );
  assert.throws(
    () => validatePackageWrite({
      ...fields,
      limits: { ...fields.limits, assistantInputDailyPercent: 101 },
    }, { isFree: false }),
    (error) => error.status === 400,
  );
});

test('saved cards expose only the brand, last4 and expiry', () => {
  const card = toPublicCard({
    id: 'pm_123',
    card: { brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2028 },
  }, 'pm_123');
  assert.deepEqual(card, {
    id: 'pm_123',
    brand: 'visa',
    last4: '4242',
    expMonth: 12,
    expYear: 2028,
    isDefault: true,
  });
});

test('stripe sync keeps an administrator grant when the billed subscription ends', () => {
  const preserved = subscriptionPatchForStripeSync(
    { managed_by: 'admin', plan_id: 'partner', status: 'active' },
    { live: false, customerId: 'cus_1', inactiveStatus: 'canceled' },
  );
  assert.equal(preserved.stripe_customer_id, 'cus_1');
  assert.equal(preserved.stripe_subscription_id, null);
  assert.equal(preserved.plan_id, undefined);
  assert.equal(preserved.managed_by, undefined);

  const reset = subscriptionPatchForStripeSync(
    { managed_by: null, plan_id: 'plus' },
    { live: false, customerId: 'cus_1', inactiveStatus: 'canceled' },
  );
  assert.equal(reset.plan_id, 'free');
  assert.equal(reset.managed_by, null);

  const live = subscriptionPatchForStripeSync(
    { managed_by: 'admin', plan_id: 'partner' },
    { live: true, customerId: 'cus_1', planPatch: { plan_id: 'plus', stripe_subscription_id: 'sub_1' } },
  );
  assert.equal(live.plan_id, 'plus');
  assert.equal(live.stripe_subscription_id, 'sub_1');
  assert.equal(live.managed_by, null);
  assert.equal(live.assigned_by, null);
});

test('an administrator grant with an end date stops when that date passes', () => {
  const grant = {
    managed_by: 'admin',
    cancel_at_period_end: true,
    current_period_end: '2026-11-01T00:00:00.000Z',
  };
  assert.equal(adminGrantExpired(grant, new Date('2026-11-01T00:00:00.000Z')), true);
  assert.equal(adminGrantExpired(grant, new Date('2026-10-31T00:00:00.000Z')), false);
  assert.equal(adminGrantExpired({ ...grant, cancel_at_period_end: false }, new Date('2026-12-01T00:00:00.000Z')), false);
  assert.equal(adminGrantExpired({ managed_by: null, cancel_at_period_end: true, current_period_end: grant.current_period_end }, new Date('2026-12-01T00:00:00.000Z')), false);
});

test('free usage periods follow the UTC calendar month', () => {
  const period = calendarMonthPeriod(new Date('2026-11-15T12:00:00.000Z'));
  assert.equal(period.start, '2026-11-01T00:00:00.000Z');
  assert.equal(period.end, '2026-12-01T00:00:00.000Z');
});

test('assistant daily caps use the UTC calendar day and percent of monthly', () => {
  const day = calendarDayPeriod(new Date('2026-11-15T12:00:00.000Z'));
  assert.equal(day.start, '2026-11-15T00:00:00.000Z');
  assert.equal(day.end, '2026-11-16T00:00:00.000Z');
  assert.equal(dailyTokenLimit(1000, 0), 0);
  assert.equal(dailyTokenLimit(1000, 100), 1000);
  assert.equal(dailyTokenLimit(1000, 15), 150);
  assert.equal(dailyTokenLimit(999, 15), 149);
});
