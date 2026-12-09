const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeLineItem,
  computeSubtotalFromLineItems,
  isMileageReceipt,
  roundMoney,
} = require('../utils/line-items');

describe('line-items utils', () => {
  it('computeSubtotalFromLineItems subtracts per-item discounts', () => {
    const subtotal = computeSubtotalFromLineItems([
      {
        name: 'Milk',
        total: 4,
        discounts: [{ name: 'Coupon', amount: 1 }],
      },
      { name: 'Bread', total: 2.5, discounts: null },
    ]);
    assert.equal(roundMoney(subtotal), 5.5);
  });

  it('normalizeLineItem fills defaults', () => {
    const item = normalizeLineItem({ name: ' Paint ', total: 12 });
    assert.equal(item.name, 'Paint');
    assert.equal(item.quantity, 1);
    assert.equal(item.quantityUnit, 'qty');
    assert.equal(item.isDiscount, false);
  });

  it('isMileageReceipt detects mileage entries', () => {
    assert.equal(isMileageReceipt({ tags: ['Mileage Entry'] }), true);
    assert.equal(isMileageReceipt({ image_pathname: 'mileage/u1/x' }), true);
    assert.equal(isMileageReceipt({ tags: ['Groceries'] }), false);
  });
});
