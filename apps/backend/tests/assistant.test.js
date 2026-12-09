const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  effectiveDate,
  toCompactReceipt,
  toDetailedReceipt,
} = require('../services/assistant/receipt-store');
const {
  normalizeMessages,
  sanitizeToolOutputForHistory,
} = require('../services/assistant/chat');
const { buildSystemPrompt } = require('../services/assistant/prompt');
const { filterReceipts } = require('../services/assistant/search-filter');
const { previousPeriod } = require('../services/assistant/read-tools');

describe('assistant receipt-store helpers', () => {
  it('effectiveDate prefers receipt_date over created_at', () => {
    assert.equal(
      effectiveDate({ receipt_date: '2026-03-15', created_at: '2026-04-01T12:00:00.000Z' }),
      '2026-03-15'
    );
    assert.equal(effectiveDate({ created_at: '2026-04-01T12:00:00.000Z' }), '2026-04-01');
    assert.equal(effectiveDate({}), null);
  });

  it('toCompactReceipt maps fields and sample items', () => {
    const compact = toCompactReceipt(
      {
        id: 'r1',
        vendor_name: 'Home Depot',
        total_amount: 42.18,
        receipt_date: '2026-08-14',
        tags: ['Home Improvement'],
        group_id: 'g1',
        notes: null,
        image_pathname: 'receipts/u1/file.jpg',
        line_items: [{ name: 'Paint' }, { name: 'Brush' }, { name: 'Tape' }],
      },
      new Map([['g1', 'Kitchen Remodel']])
    );

    assert.equal(compact.vendor, 'Home Depot');
    assert.equal(compact.total, 42.18);
    assert.equal(compact.group, 'Kitchen Remodel');
    assert.equal(compact.hasFile, true);
    assert.deepEqual(compact.sampleItems, ['Paint', 'Brush', 'Tape']);
  });

  it('toDetailedReceipt includes line item discounts', () => {
    const detailed = toDetailedReceipt(
      {
        id: 'r2',
        vendor_name: 'Target',
        total_amount: 10,
        line_items: [
          {
            name: 'Milk',
            quantity: 1,
            quantityUnit: 'qty',
            unitPrice: 4,
            total: 4,
            isDiscount: false,
            discounts: [{ name: 'Coupon', amount: 1 }],
          },
        ],
      },
      new Map()
    );

    assert.equal(detailed.lineItems.length, 1);
    assert.equal(detailed.lineItems[0].discounts[0].amount, 1);
    assert.equal(detailed.lineItems[0].total, 4);
    assert.equal(detailed.lineItems[0].netTotal, 3);
  });
});

describe('assistant chat helpers', () => {
  it('normalizeMessages keeps user/assistant string content', () => {
    const out = normalizeMessages([
      { role: 'user', content: 'How much on groceries?' },
      { role: 'assistant', text: 'Let me check' },
      { role: 'tool', content: 'ignore' },
      { role: 'user', content: '' },
    ]);
    assert.equal(out.length, 2);
    assert.equal(out[0].content, 'How much on groceries?');
    assert.equal(out[1].content, 'Let me check');
  });

  it('toModelMessages replays prior tool invocations for follow-up turns', () => {
    const { toModelMessages } = require('../services/assistant/chat');
    const out = toModelMessages([
      { role: 'user', content: 'How much on groceries?' },
      {
        role: 'assistant',
        content: 'You spent $55.',
        toolInvocations: [
          {
            toolName: 'summarizeSpend',
            toolCallId: 'call_1',
            input: { tags: ['Groceries'] },
            output: { total: 55, receiptCount: 1 },
          },
        ],
      },
      { role: 'user', content: 'What about last month?' },
    ]);

    assert.equal(out.length, 5);
    assert.equal(out[0].role, 'user');
    assert.equal(out[0].content, 'How much on groceries?');
    assert.equal(out[1].role, 'assistant');
    assert.equal(out[1].content[0].type, 'tool-call');
    assert.equal(out[1].content[0].toolName, 'summarizeSpend');
    assert.equal(out[2].role, 'tool');
    assert.equal(out[2].content[0].type, 'tool-result');
    assert.equal(out[2].content[0].output.type, 'json');
    assert.equal(out[2].content[0].output.value.total, 55);
    assert.equal(out[3].role, 'assistant');
    assert.equal(out[3].content, 'You spent $55.');
    assert.equal(out[4].role, 'user');
    assert.equal(out[4].content, 'What about last month?');
  });
});

describe('assistant search-filter', () => {
  const receipts = [
    {
      id: '1',
      vendor_name: 'Home Depot',
      total_amount: 40,
      receipt_date: '2026-08-10',
      tags: ['Home Improvement'],
      line_items: [{ name: 'Behr paint Swiss Coffee' }],
      receipt_type: 'expense',
    },
    {
      id: '2',
      vendor_name: 'Whole Foods',
      total_amount: 55,
      receipt_date: '2026-08-20',
      tags: ['Groceries'],
      line_items: [{ name: 'Apples' }],
      receipt_type: 'expense',
    },
    {
      id: '3',
      vendor_name: 'Home Depot',
      total_amount: -15,
      receipt_date: '2026-08-12',
      tags: ['Home Improvement'],
      line_items: [],
      receipt_type: 'return',
    },
  ];

  it('filters by vendor, date, and keyword across line items', () => {
    const matches = filterReceipts(receipts, [], {
      vendors: ['Home Depot'],
      dateFrom: '2026-08-01',
      dateTo: '2026-08-31',
      query: 'paint',
    });
    assert.equal(matches.length, 1);
    assert.equal(matches[0].id, '1');
  });

  it('excludes returns by default', () => {
    const matches = filterReceipts(receipts, [], { vendors: ['Home Depot'] });
    assert.equal(matches.length, 1);
    assert.equal(matches[0].id, '1');
  });

  it('includes returns when receiptType is all', () => {
    const matches = filterReceipts(receipts, [], {
      vendors: ['Home Depot'],
      receiptType: 'all',
    });
    assert.equal(matches.length, 2);
  });

  it('matchMode any ORs tags, vendors, and query', () => {
    const matches = filterReceipts(receipts, [], {
      tags: ['Groceries'],
      vendors: ['Home Depot'],
      matchMode: 'any',
    });
    assert.equal(matches.length, 2);
    assert.deepEqual(
      matches.map((r) => r.id).sort(),
      ['1', '2']
    );
  });

  it('matchMode all (default) ANDs tags and vendors', () => {
    const matches = filterReceipts(receipts, [], {
      tags: ['Groceries'],
      vendors: ['Home Depot'],
    });
    assert.equal(matches.length, 0);
  });

  it('expands travel-like queries to include mileage', () => {
    const withMileage = [
      ...receipts,
      {
        id: '4',
        vendor_name: '123 Main St to 456 Oak Ave',
        total_amount: 30,
        receipt_date: '2026-08-15',
        tags: ['Mileage Entry'],
        line_items: [],
        receipt_type: 'expense',
      },
    ];
    const matches = filterReceipts(withMileage, [], { query: 'travel' });
    assert.equal(matches.some((r) => r.id === '4'), true);
  });
});

describe('previousPeriod', () => {
  it('maps a full calendar month to the previous month', () => {
    assert.deepEqual(previousPeriod('2026-10-01', '2026-10-31'), {
      dateFrom: '2026-09-01',
      dateTo: '2026-09-30',
    });
  });

  it('maps an arbitrary range to the equal-length prior window', () => {
    assert.deepEqual(previousPeriod('2026-10-05', '2026-10-11'), {
      dateFrom: '2026-09-28',
      dateTo: '2026-10-04',
    });
  });
});

describe('sanitizeToolOutputForHistory', () => {
  it('strips summarizeSpend display rows from follow-up history', () => {
    const sanitized = sanitizeToolOutputForHistory('summarizeSpend', {
      total: 40,
      receiptCount: 1,
      display: [{ id: '1', vendor: 'Home Depot', total: 40 }],
      receipts: [{ id: '1', vendor: 'Home Depot', total: 40 }],
    });
    assert.equal(sanitized.display, undefined);
    assert.equal(sanitized.total, 40);
    assert.match(sanitized.note, /already shown/);
  });
});

describe('assistant prompt', () => {
  it('includes profile stats and core rules', () => {
    const prompt = buildSystemPrompt(
      {
        today: '2026-09-28',
        receiptCount: 3,
        earliestDate: '2026-01-01',
        latestDate: '2026-09-01',
        allTags: ['Groceries'],
        topVendors: ['Whole Foods [Groceries]'],
        groups: ['Home'],
      },
      null
    );
    assert.match(prompt, /2026-09-28/);
    assert.match(prompt, /3 receipts/);
    assert.match(prompt, /summarizeSpend/);
    assert.match(prompt, /NEVER invent/);
    assert.match(prompt, /webSearch/);
    assert.match(prompt, /## Scope and boundaries/);
    assert.match(prompt, /Do not call any tools for an out-of-scope request/);
    assert.match(prompt, /Stay in role/);
    assert.match(prompt, /Aim for exactly ONE tool call/);
    assert.match(prompt, /Do NOT call `showReceipts` for the same data/);
    assert.match(prompt, /Frequent vendors \[their usual tags\]/);
    assert.match(prompt, /netTotal/);
    assert.match(prompt, /new sink/);
    assert.match(prompt, /tagged "literal"/);
  });

  it('includes current receipt context when provided', () => {
    const prompt = buildSystemPrompt(
      {
        today: '2026-09-28',
        receiptCount: 1,
        earliestDate: null,
        latestDate: null,
        allTags: [],
        topVendors: [],
        groups: [],
      },
      { type: 'receipt', id: 'abc', summary: 'Target, 2026-01-02, $12, items (2): Milk $4; Bread $3' }
    );
    assert.match(prompt, /Currently viewing/);
    assert.match(prompt, /id: abc/);
    assert.match(prompt, /do NOT answer by only calling/);
    assert.match(prompt, /Questions about the open receipt/);
  });

  it('includes the open help article and how-to instructions', () => {
    const prompt = buildSystemPrompt(
      {
        today: '2026-09-28',
        receiptCount: 0,
        earliestDate: null,
        latestDate: null,
        allTags: [],
        topVendors: [],
        groups: [],
      },
      {
        type: 'help',
        slug: 'forward-email-receipts',
        title: 'Forward email receipts',
        section: 'How forwarding works',
      }
    );
    assert.match(prompt, /Currently viewing/);
    assert.match(prompt, /Forward email receipts/);
    assert.match(prompt, /How forwarding works/);
    assert.match(prompt, /getHelpArticle/);
    assert.match(prompt, /How-to questions \(help center\)/);
    assert.match(prompt, /forward-email-receipts/);
  });
});
