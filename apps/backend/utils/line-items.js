/**
 * Line item normalization and subtotal math (aligned with web receipt-breakdown).
 */

const { z } = require('zod');

const quantityUnitEnum = z.enum(['qty', 'gal', 'lb', 'oz', 'kg', 'g', 'L', 'mL', 'ft', 'in', 'yd', 'm']);

const itemDiscountSchema = z.object({
  name: z.string(),
  amount: z.number().positive(),
});

const lineItemInputSchema = z.object({
  name: z.string().describe('Item name or description'),
  quantity: z.number().positive().describe('Quantity purchased'),
  quantityUnit: quantityUnitEnum.describe('Unit of measurement'),
  unitPrice: z.number().describe('Price per unit before item-level discounts'),
  total: z.number().describe('Line total before subtracting item-level discounts'),
  isDiscount: z.boolean().describe('True for standalone order-wide discount rows'),
  discounts: z
    .array(itemDiscountSchema)
    .nullable()
    .describe('Per-item discounts, or null'),
  categoryTags: z.array(z.string()).nullable().describe('Optional category tags for this item'),
});

function roundMoney(value) {
  return Number(Number(value).toFixed(2));
}

function normalizeLineItem(item) {
  const discounts =
    Array.isArray(item?.discounts) && item.discounts.length > 0
      ? item.discounts
          .filter((d) => d && typeof d.amount === 'number' && d.amount > 0)
          .map((d) => ({
            name: String(d.name || 'Discount').trim() || 'Discount',
            amount: d.amount,
          }))
      : null;

  return {
    name: String(item?.name || 'Unnamed item').trim() || 'Unnamed item',
    quantity: item?.quantity ?? 1,
    quantityUnit: item?.quantityUnit || 'qty',
    unitPrice: item?.unitPrice ?? 0,
    total: item?.total ?? 0,
    isDiscount: Boolean(item?.isDiscount),
    discounts: discounts && discounts.length > 0 ? discounts : null,
    categoryTags:
      Array.isArray(item?.categoryTags) && item.categoryTags.length > 0
        ? item.categoryTags.map((t) => String(t).trim()).filter(Boolean)
        : null,
  };
}

function normalizeLineItems(items) {
  if (!Array.isArray(items)) return [];
  return items.map(normalizeLineItem);
}

function computeSubtotalFromLineItems(lineItems) {
  return lineItems.reduce((sum, item) => {
    const discountTotal = (item.discounts || []).reduce(
      (acc, disc) => acc + (Number(disc.amount) || 0),
      0
    );
    return sum + (Number(item.total) || 0) - discountTotal;
  }, 0);
}

function isMileageReceipt(receipt) {
  const tags = Array.isArray(receipt?.tags) ? receipt.tags : [];
  if (tags.includes('Mileage Entry')) return true;
  const path = receipt?.image_pathname || '';
  return path.startsWith('mileage/');
}

module.exports = {
  lineItemInputSchema,
  quantityUnitEnum,
  roundMoney,
  normalizeLineItem,
  normalizeLineItems,
  computeSubtotalFromLineItems,
  isMileageReceipt,
};
