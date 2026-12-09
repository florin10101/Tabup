const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  compactReceipt,
  compactMonitor,
  compactLineItem,
} = require('../services/search/llm-match');

describe('llm-match compact helpers', () => {
  it('compactReceipt joins vendor, tags, notes, and items', () => {
    const line = compactReceipt({
      id: 'r1',
      vendor_name: 'United Airlines',
      tags: ['Travel'],
      notes: 'SFO → JFK business trip',
      line_items: [{ name: 'Baggage fee', total: 42.5, categoryTags: ['airfare'] }],
      total_amount: 42.5,
      receipt_date: '2026-03-01',
      receipt_type: 'expense',
    });
    assert.match(line, /id=r1/);
    assert.match(line, /United Airlines/);
    assert.match(line, /Travel/);
    assert.match(line, /SFO/);
    assert.match(line, /Baggage fee/);
    assert.match(line, /airfare/);
    assert.match(line, /type=expense/);
    assert.match(line, /\$42\.50/);
  });

  it('compactReceipt keeps signed totals and marks returns', () => {
    const line = compactReceipt({
      id: 'ret1',
      vendor_name: 'Home Depot',
      tags: ['hardware'],
      total_amount: -25,
      receipt_date: '2026-03-01',
      receipt_type: 'return',
      line_items: [],
    });
    assert.match(line, /type=return/);
    assert.match(line, /-\$25\.00|\$\-25\.00/);
  });

  it('compactLineItem joins name, total, and category tags', () => {
    assert.equal(
      compactLineItem({
        name: 'Cricket bat',
        total: 35,
        categoryTags: ['sports equipment', 'cricket'],
      }),
      'Cricket bat $35.00 sports equipment/cricket'
    );
    assert.equal(compactLineItem({ name: '', categoryTags: [] }), null);
  });

  it('compactReceipt marks mileage entries', () => {
    const line = compactReceipt({
      id: 'm1',
      vendor_name: 'Mileage Reimbursement',
      tags: ['Mileage Entry'],
      notes: 'From: Home To: Office',
      image_pathname: 'mileage/u1/1',
      total_amount: 12,
    });
    assert.match(line, /mileage\/travel/i);
  });

  it('compactMonitor includes scope chips', () => {
    const line = compactMonitor({
      id: 'sig1',
      name: 'Fish budget',
      type: 'budget',
      status: 'active',
      config: {
        matchValues: [
          { value: 'fish', kind: 'semantic' },
          { value: 'whole foods', kind: 'literal' },
        ],
        amount: 100,
        period: 'monthly',
      },
    });
    assert.match(line, /id=sig1/);
    assert.match(line, /Fish budget/);
    assert.match(line, /fish/);
    assert.match(line, /whole foods/);
  });
});
