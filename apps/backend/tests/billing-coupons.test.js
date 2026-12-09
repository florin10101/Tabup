const test = require('node:test');
const assert = require('node:assert/strict');
const {
  CouponError,
  validateCouponInput,
  validatePromoCodeInput,
  createCoupon,
  createPromoCode,
  deleteCoupon,
  listCoupons,
  listPromoCodes,
  updatePromoCode,
  findActivePromoByCode,
  getActivePromoById,
  publicCouponSummary,
  computeDiscountedPriceCents,
} = require('../services/billing/coupons');

const FUTURE = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

function stripeHarness({ promoCreateFails, updateFails, deleteFails, coupons, promos } = {}) {
  const calls = [];
  const stripe = {
    coupons: {
      list: async (params) => {
        calls.push(['coupons.list', params]);
        return { data: coupons || [] };
      },
      create: async (payload) => {
        calls.push(['coupons.create', payload]);
        return {
          id: 'coup_1',
          name: payload.name,
          percent_off: payload.percent_off ?? null,
          amount_off: payload.amount_off ?? null,
          currency: payload.currency || null,
          duration: payload.duration,
          duration_in_months: payload.duration_in_months ?? null,
          max_redemptions: payload.max_redemptions ?? null,
          times_redeemed: 0,
          redeem_by: payload.redeem_by ?? null,
          valid: true,
          created: Math.floor(Date.now() / 1000),
        };
      },
      retrieve: async (id) => {
        calls.push(['coupons.retrieve', id]);
        return {
          id,
          name: 'Saved',
          percent_off: 20,
          amount_off: null,
          currency: null,
          duration: 'once',
          duration_in_months: null,
          max_redemptions: null,
          times_redeemed: 0,
          redeem_by: null,
          valid: true,
          created: Math.floor(Date.now() / 1000),
        };
      },
      del: async (id) => {
        calls.push(['coupons.del', id]);
        if (deleteFails) {
          const error = new Error(deleteFails.message || 'fail');
          Object.assign(error, deleteFails);
          throw error;
        }
        return { id, object: 'coupon', deleted: true };
      },
    },
    promotionCodes: {
      create: async (payload) => {
        calls.push(['promotionCodes.create', payload]);
        if (promoCreateFails) {
          const error = new Error(promoCreateFails.message || 'fail');
          Object.assign(error, promoCreateFails);
          throw error;
        }
        return {
          id: 'promo_1',
          code: payload.code,
          active: true,
          max_redemptions: payload.max_redemptions ?? null,
          times_redeemed: 0,
          expires_at: payload.expires_at ?? null,
          created: Math.floor(Date.now() / 1000),
          restrictions: payload.restrictions || {},
          promotion: payload.promotion,
        };
      },
      list: async (params) => {
        calls.push(['promotionCodes.list', params]);
        return { data: promos || [] };
      },
      retrieve: async (id, params) => {
        calls.push(['promotionCodes.retrieve', id, params]);
        const found = (promos || []).find((promo) => promo.id === id);
        if (!found) {
          const error = new Error('missing');
          error.code = 'resource_missing';
          throw error;
        }
        return found;
      },
      update: async (id, payload) => {
        calls.push(['promotionCodes.update', id, payload]);
        if (updateFails) {
          const error = new Error(updateFails.message || 'fail');
          Object.assign(error, updateFails);
          throw error;
        }
        return {
          id,
          code: 'SAVE20',
          active: payload.active ?? true,
          max_redemptions: null,
          times_redeemed: 1,
          expires_at: null,
          created: Math.floor(Date.now() / 1000),
          restrictions: {},
          promotion: { type: 'coupon', coupon: 'coup_1' },
        };
      },
    },
  };
  return { stripe, calls, deps: { getStripe: () => stripe } };
}

test('validateCouponInput accepts a percent-off coupon', () => {
  const fields = validateCouponInput({
    name: '20% off first month',
    percentOff: 20,
    duration: 'once',
    redeemBy: FUTURE,
    maxRedemptions: 100,
  });
  assert.equal(fields.percentOff, 20);
  assert.equal(fields.amountOffCents, null);
  assert.equal(fields.duration, 'once');
  assert.ok(fields.redeemBy > Math.floor(Date.now() / 1000));
});

test('validateCouponInput rejects mixed discount types', () => {
  assert.throws(
    () => validateCouponInput({
      name: 'Bad',
      percentOff: 10,
      amountOffCents: 500,
      duration: 'once',
    }),
    (error) => error instanceof CouponError && error.status === 400,
  );
});

test('validatePromoCodeInput uppercases the code', () => {
  const fields = validatePromoCodeInput({ code: 'save20', firstTimeTransaction: true });
  assert.equal(fields.code, 'SAVE20');
  assert.equal(fields.firstTimeTransaction, true);
});

test('listCoupons returns Stripe coupons including Dashboard ones', async () => {
  const { deps } = stripeHarness({
    coupons: [{
      id: 'coup_dash',
      name: 'Dashboard coupon',
      percent_off: 15,
      amount_off: null,
      currency: null,
      duration: 'forever',
      duration_in_months: null,
      max_redemptions: null,
      times_redeemed: 3,
      redeem_by: null,
      valid: true,
      created: 1_700_000_000,
    }],
  });
  const result = await listCoupons(deps);
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'coup_dash');
  assert.equal(result[0].percentOff, 15);
});

test('createCoupon creates only the coupon', async () => {
  const { deps, calls } = stripeHarness();
  const result = await createCoupon({
    name: '20% off',
    percentOff: 20,
    duration: 'repeating',
    durationInMonths: 3,
  }, deps);
  assert.equal(result.percentOff, 20);
  assert.equal(result.durationInMonths, 3);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'coupons.create');
});

test('deleteCoupon removes the coupon in Stripe', async () => {
  const { deps, calls } = stripeHarness();
  const result = await deleteCoupon('coup_1', deps);
  assert.deepEqual(result, { id: 'coup_1', deleted: true });
  assert.deepEqual(calls[0], ['coupons.del', 'coup_1']);
});

test('deleteCoupon maps a missing coupon to 404', async () => {
  const { deps } = stripeHarness({
    deleteFails: { code: 'resource_missing', message: 'No such coupon' },
  });
  await assert.rejects(
    () => deleteCoupon('coup_missing', deps),
    (error) => error instanceof CouponError && error.status === 404,
  );
});

test('deleteCoupon requires an id', async () => {
  const { deps } = stripeHarness();
  await assert.rejects(
    () => deleteCoupon('  ', deps),
    (error) => error instanceof CouponError && error.status === 400,
  );
});

test('createPromoCode attaches a code to an existing coupon', async () => {
  const { deps, calls } = stripeHarness();
  const result = await createPromoCode('coup_1', {
    code: 'SAVE20',
    firstTimeTransaction: true,
  }, deps);

  assert.equal(result.code, 'SAVE20');
  assert.equal(result.firstTimeTransaction, true);
  assert.equal(calls[0][0], 'coupons.retrieve');
  assert.equal(calls[1][0], 'promotionCodes.create');
  assert.deepEqual(calls[1][1].promotion, { type: 'coupon', coupon: 'coup_1' });
});

test('createPromoCode maps duplicate codes to 409', async () => {
  const { deps } = stripeHarness({
    promoCreateFails: { code: 'resource_already_exists', message: 'exists' },
  });
  await assert.rejects(
    () => createPromoCode('coup_1', { code: 'SAVE20' }, deps),
    (error) => error instanceof CouponError && error.status === 409,
  );
});

test('listPromoCodes can filter by coupon', async () => {
  const { deps, calls } = stripeHarness({
    promos: [{
      id: 'promo_1',
      code: 'SAVE20',
      active: true,
      max_redemptions: 50,
      times_redeemed: 2,
      expires_at: null,
      created: 1_700_000_000,
      restrictions: { first_time_transaction: true },
      promotion: {
        type: 'coupon',
        coupon: {
          id: 'coup_1',
          name: '20% off',
          percent_off: 20,
          amount_off: null,
          currency: null,
          duration: 'once',
          duration_in_months: null,
          valid: true,
        },
      },
    }],
  });
  const result = await listPromoCodes({ couponId: 'coup_1' }, deps);
  assert.equal(result.length, 1);
  assert.equal(result[0].code, 'SAVE20');
  assert.equal(calls[0][1].coupon, 'coup_1');
});

test('updatePromoCode can deactivate a code', async () => {
  const { deps, calls } = stripeHarness();
  const result = await updatePromoCode('promo_1', { active: false }, deps);
  assert.equal(result.active, false);
  assert.equal(calls[0][0], 'promotionCodes.update');
  assert.equal(calls[0][2].active, false);
});

test('computeDiscountedPriceCents handles percent and amount off', () => {
  assert.equal(computeDiscountedPriceCents(2999, { percent_off: 100, valid: true }), 0);
  assert.equal(computeDiscountedPriceCents(1000, { percent_off: 20, valid: true }), 800);
  assert.equal(computeDiscountedPriceCents(1000, { amount_off: 250, valid: true }), 750);
  assert.equal(computeDiscountedPriceCents(100, { amount_off: 250, valid: true }), 0);
  assert.equal(computeDiscountedPriceCents(1000, { percent_off: 20, valid: false }), null);
});

test('findActivePromoByCode returns an active promo with coupon', async () => {
  const { deps, calls } = stripeHarness({
    promos: [{
      id: 'promo_1',
      code: 'PUBLICBETA',
      active: true,
      promotion: {
        type: 'coupon',
        coupon: {
          id: 'coup_1',
          percent_off: 100,
          amount_off: null,
          valid: true,
        },
      },
    }],
  });
  const found = await findActivePromoByCode('PUBLICBETA', deps);
  assert.equal(found.id, 'promo_1');
  assert.equal(found.coupon.percent_off, 100);
  assert.equal(calls[0][0], 'promotionCodes.list');
  assert.equal(calls[0][1].code, 'PUBLICBETA');
  assert.equal(calls[0][1].active, true);
});

test('getActivePromoById returns null for missing promos', async () => {
  const { deps } = stripeHarness({ promos: [] });
  assert.equal(await getActivePromoById('promo_missing', deps), null);
});

test('publicCouponSummary lists code, name, percent, and the sooner expiry', () => {
  const promoExpiry = Math.floor(Date.now() / 1000) + 86_400;
  const couponExpiry = promoExpiry + 86_400 * 10;
  const summary = publicCouponSummary({
    code: ' launch ',
    expires_at: promoExpiry,
    coupon: {
      name: 'Launch offer',
      percent_off: 25,
      redeem_by: couponExpiry,
      valid: true,
    },
  });
  assert.equal(summary.code, 'launch');
  assert.equal(summary.name, 'Launch offer');
  assert.equal(summary.percentOff, 25);
  assert.equal(summary.expiresAt, new Date(promoExpiry * 1000).toISOString());
});

test('publicCouponSummary uses the coupon redeem-by date when the promo does not expire', () => {
  const redeemBy = Math.floor(Date.now() / 1000) + 86_400;
  const summary = publicCouponSummary({
    code: 'OPEN',
    coupon: { name: 'Open', percent_off: 10, redeem_by: redeemBy },
  });
  assert.equal(summary.expiresAt, new Date(redeemBy * 1000).toISOString());
  assert.equal(summary.percentOff, 10);
});

test('publicCouponSummary returns null without a coupon object', () => {
  assert.equal(publicCouponSummary({ code: 'X', coupon: 'coup_1' }), null);
  assert.equal(publicCouponSummary(null), null);
});
