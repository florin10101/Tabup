const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeTaxLines, taxFieldsFromParsed } = require('../utils/receipt-schema');

test('normalizeTaxLines keeps each printed tax line and fills a missing name', () => {
  assert.deepEqual(
    normalizeTaxLines([
      { name: 'Tax 1', amount: 1.25 },
      { name: '  ', amount: 3.74 },
      { name: 'Ignored', amount: 'nope' },
    ]),
    [
      { name: 'Tax 1', amount: 1.25 },
      { name: 'Tax 2', amount: 3.74 },
    ]
  );
});

test('taxFieldsFromParsed stores separate lines and their sum as the combined tax', () => {
  assert.deepEqual(
    taxFieldsFromParsed({
      taxAmount: 9.99,
      taxLines: [
        { name: 'Tax 1', amount: 1.25 },
        { name: 'Tax 2', amount: 3.74 },
      ],
    }),
    {
      tax_amount: 4.99,
      tax_lines: [
        { name: 'Tax 1', amount: 1.25 },
        { name: 'Tax 2', amount: 3.74 },
      ],
    }
  );
});

test('taxFieldsFromParsed keeps a single tax amount when no lines are present', () => {
  assert.deepEqual(taxFieldsFromParsed({ taxAmount: 4.25, taxLines: [] }), {
    tax_amount: 4.25,
    tax_lines: [],
  });
});
