const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  evaluateBudgetMonitor,
  evaluateDateMonitor,
  detectReturnDeadline,
  budgetScopeLabel,
  nextDueDate,
  matchedAmountForReceipt,
  matchedLineItemsForReceipt,
  matchesBudgetReceipt,
} = require('../services/monitors/engine');
const { buildMonitorInput, monitorToIntent } = require('../services/monitors/intent');
const { hasUnresolvedChips } = require('../services/monitors/resolve-chips');

describe('monitor engine', () => {
  it('fires budget when spend crosses threshold', () => {
    const config = {
      matchValues: [{ value: 'target', kind: 'literal' }],
      amount: 50,
      period: 'monthly',
      lastAlertedPeriod: null,
      lastAlertedAmount: null,
    };
    const receipts = [
      {
        id: '1',
        vendor_name: 'Target',
        total_amount: 60,
        tags: [],
        receipt_date: new Date().toISOString().slice(0, 10),
        created_at: new Date().toISOString(),
        receipt_type: 'expense',
        duplicate_status: null,
        processing_status: 'completed',
        line_items: [],
      },
    ];
    const result = evaluateBudgetMonitor(config, receipts);
    assert.equal(result.shouldFire, true);
    assert.equal(result.spent, 60);
  });

  it('does not fire track-only budgets', () => {
    const config = {
      matchValues: [],
      amount: 10,
      period: 'monthly',
      trackOnly: true,
    };
    const receipts = [
      {
        id: '1',
        vendor_name: 'Anywhere',
        total_amount: 100,
        tags: [],
        receipt_date: new Date().toISOString().slice(0, 10),
        created_at: new Date().toISOString(),
        receipt_type: 'expense',
        duplicate_status: null,
        processing_status: 'completed',
        line_items: [],
      },
    ];
    assert.equal(evaluateBudgetMonitor(config, receipts).shouldFire, false);
  });

  it('fires date reminders when within reminder window', () => {
    const due = new Date();
    due.setUTCDate(due.getUTCDate() + 2);
    const dueDate = due.toISOString().slice(0, 10);
    const result = evaluateDateMonitor({
      dueDate,
      label: 'Test',
      reminderDaysBefore: 3,
    });
    assert.equal(result.shouldFire, true);
  });

  it('detects return deadlines with enough days remaining', () => {
    const detected = detectReturnDeadline({
      vendorName: 'REI',
      returnByDate: '2099-06-01',
      receiptType: 'expense',
    });
    assert.ok(detected);
    assert.equal(detected.label, 'Return window for REI');
  });

  it('advances recurring due dates', () => {
    assert.equal(nextDueDate('2026-01-31', 'monthly'), '2026-02-28');
    assert.equal(nextDueDate('2026-03-15', 'annual'), '2027-03-15');
  });

  it('counts only matching line items for semantic chips', () => {
    const config = {
      matchValues: [{ value: 'fish', kind: 'semantic' }],
      amount: 20,
      period: 'monthly',
    };
    const receipt = {
      id: '1',
      vendor_name: 'Whole Foods',
      total_amount: 50,
      tags: ['groceries'],
      receipt_date: '2026-03-01',
      created_at: '2026-03-01T00:00:00Z',
      receipt_type: 'expense',
      duplicate_status: null,
      processing_status: 'completed',
      line_items: [
        { name: 'Halibut', total: 12, isDiscount: false, categoryTags: ['fish'], discounts: null },
        { name: 'Bread', total: 4, isDiscount: false, categoryTags: [], discounts: null },
      ],
    };
    assert.equal(matchedAmountForReceipt(receipt, config), 12);
    assert.equal(budgetScopeLabel(config), 'fish spending');
  });

  it('matches line items via categoryTags when names differ', () => {
    const config = {
      matchValues: [{ value: 'car detailing kit', kind: 'semantic' }],
      amount: 20,
      period: 'monthly',
    };
    const receipt = {
      id: '2',
      vendor_name: 'AutoZone',
      total_amount: 80,
      tags: ['auto'],
      receipt_date: '2026-03-01',
      created_at: '2026-03-01T00:00:00Z',
      receipt_type: 'expense',
      duplicate_status: null,
      processing_status: 'completed',
      line_items: [
        {
          name: 'car detailing',
          total: 35,
          isDiscount: false,
          categoryTags: ['car detailing', 'car care'],
          discounts: null,
        },
        { name: 'floor mats', total: 45, isDiscount: false, categoryTags: ['car accessories'], discounts: null },
      ],
    };
    assert.equal(matchedAmountForReceipt(receipt, config), 35);
  });

  it('matches semantic chips via resolved terms without live LLM', () => {
    const sportsStore = {
      id: 'sports-1',
      vendor_name: 'Sports Direct',
      total_amount: 120,
      tags: ['sports equipment'],
      receipt_type: 'expense',
      line_items: [
        { name: 'Badminton racket', total: 40, isDiscount: false, categoryTags: ['sports equipment'] },
      ],
    };
    const mixedCart = {
      id: 'mixed-1',
      vendor_name: 'Department Store',
      total_amount: 90,
      tags: ['shopping'],
      receipt_type: 'expense',
      line_items: [
        { name: 'Cricket bat', total: 35, isDiscount: false, categoryTags: ['sports equipment'] },
        { name: 'Laundry detergent', total: 12, isDiscount: false, categoryTags: ['household'] },
      ],
    };
    const groceryOnly = {
      id: 'grocery-1',
      vendor_name: 'Whole Foods',
      total_amount: 50,
      tags: ['groceries'],
      receipt_type: 'expense',
      line_items: [{ name: 'Milk', total: 5, isDiscount: false, categoryTags: ['dairy'] }],
    };

    const config = {
      matchValues: [
        {
          value: 'sports equipment',
          kind: 'semantic',
          terms: ['racket', 'bat', 'sports equipment'],
          scope: 'item',
          resolved: true,
        },
      ],
      amount: 100,
      period: 'monthly',
    };
    assert.equal(matchedAmountForReceipt(sportsStore, config), 120);
    assert.equal(matchedAmountForReceipt(mixedCart, config), 35);
    assert.equal(matchesBudgetReceipt(groceryOnly, config), false);
    assert.equal(matchesBudgetReceipt(mixedCart, config), true);
    assert.equal(hasUnresolvedChips(config), false);
  });

  it('matches semantic line items by category tags and chip terms', () => {
    const config = {
      matchValues: [
        { value: 'fish', kind: 'semantic', terms: ['salmon', 'tuna', 'halibut'], resolved: true },
      ],
      amount: 20,
      period: 'monthly',
    };
    const receipt = {
      id: '1',
      vendor_name: 'Whole Foods',
      total_amount: 50,
      tags: ['groceries'],
      receipt_type: 'expense',
      line_items: [
        { name: 'Halibut', total: 12, isDiscount: false, categoryTags: ['fish'], discounts: null },
        { name: 'Bread', total: 4, isDiscount: false, categoryTags: [], discounts: null },
      ],
    };
    assert.equal(matchedAmountForReceipt(receipt, config), 12);
  });

  it('includes vendor refunds in budget Signals and credits spend', () => {
    const today = new Date().toISOString().slice(0, 10);
    const config = {
      matchValues: [{ value: 'home depot', kind: 'literal' }],
      amount: 500,
      period: 'monthly',
      trackOnly: true,
    };
    const expenseA = {
      id: 'hd-1',
      vendor_name: 'The Home Depot #1234',
      total_amount: 80,
      tags: ['hardware'],
      receipt_date: today,
      created_at: `${today}T10:00:00Z`,
      receipt_type: 'expense',
      line_items: [],
    };
    const expenseB = {
      id: 'hd-2',
      vendor_name: 'Home Depot',
      total_amount: 45.5,
      tags: ['hardware'],
      receipt_date: today,
      created_at: `${today}T11:00:00Z`,
      receipt_type: 'expense',
      line_items: [],
    };
    const refund = {
      id: 'hd-3',
      vendor_name: 'THE HOME DEPOT',
      total_amount: -25,
      tags: ['hardware'],
      receipt_date: today,
      created_at: `${today}T12:00:00Z`,
      receipt_type: 'return',
      line_items: [],
    };

    assert.equal(matchesBudgetReceipt(refund, config), true);
    assert.equal(matchedAmountForReceipt(refund, config), -25);

    const result = evaluateBudgetMonitor(config, [expenseA, expenseB, refund]);
    assert.equal(result.spent, 100.5);
  });

  it('applies refund sign to semantic line-item amounts', () => {
    const config = {
      matchValues: [{ value: 'fish', kind: 'semantic', terms: ['salmon'], resolved: true }],
      amount: 20,
      period: 'monthly',
    };
    const refund = {
      id: 'ret-1',
      vendor_name: 'Whole Foods',
      total_amount: -40,
      tags: ['groceries'],
      receipt_date: '2026-03-01',
      created_at: '2026-03-01T00:00:00Z',
      receipt_type: 'return',
      line_items: [
        { name: 'Salmon', total: 18, isDiscount: false, categoryTags: ['fish'], discounts: null },
        { name: 'Bread', total: 4, isDiscount: false, categoryTags: [], discounts: null },
      ],
    };

    assert.equal(matchesBudgetReceipt(refund, config), true);
    assert.equal(matchedAmountForReceipt(refund, config), -18);
  });
});

describe('monitor intent', () => {
  it('round-trips budget intent to config', () => {
    const intent = {
      kind: 'budget',
      name: 'Groceries',
      matchValues: [{ value: 'Trader Joe\'s', kind: 'literal' }],
      amount: 200,
      period: 'monthly',
      trackOnly: false,
    };
    const built = buildMonitorInput(intent);
    assert.equal(built.type, 'budget');
    assert.equal(built.name, 'Groceries');
    assert.equal(built.config.amount, 200);
    assert.deepEqual(built.config.matchValues, [{ value: 'trader joe\'s', kind: 'literal' }]);

    const back = monitorToIntent({
      id: 'x',
      user_id: 'u',
      name: built.name,
      type: 'budget',
      status: 'active',
      config: built.config,
      source_receipt_id: null,
      created_by: 'user',
      last_triggered_at: null,
      created_at: '',
      updated_at: '',
    });
    assert.equal(back.kind, 'budget');
    assert.equal(back.amount, 200);
    assert.equal(back.metric, 'spend');
    assert.equal(built.config.charts, undefined);
  });

  it('stores price and purchase charts on a tracker', () => {
    const built = buildMonitorInput({
      kind: 'budget',
      name: 'Eggs',
      matchValues: [{ value: 'eggs', kind: 'semantic' }],
      amount: 0,
      period: 'monthly',
      trackOnly: true,
      metric: 'avg_price',
    });
    assert.equal(built.config.metric, 'avg_price');
    assert.deepEqual(built.config.charts, ['spend', 'avg_price']);

    const edited = buildMonitorInput(
      {
        kind: 'budget',
        name: 'Eggs',
        matchValues: [{ value: 'eggs', kind: 'semantic' }],
        amount: 0,
        period: 'monthly',
        trackOnly: true,
        metric: 'purchases',
      },
      built.config,
    );
    assert.deepEqual(edited.config.charts, ['spend', 'avg_price', 'purchases']);
  });
});

describe('matched line items', () => {
  it('returns the priced items a semantic chip picked out', () => {
    const config = {
      matchValues: [{ value: 'eggs', kind: 'semantic', terms: ['egg'], resolved: true }],
      amount: 0,
      period: 'monthly',
      trackOnly: true,
    };
    const receipt = {
      id: '1',
      vendor_name: 'Market',
      total_amount: 12,
      tags: ['groceries'],
      receipt_date: '2026-03-01',
      created_at: '2026-03-01',
      receipt_type: 'expense',
      line_items: [
        { name: 'Dozen eggs', total: 4.5, isDiscount: false, categoryTags: ['egg'] },
        { name: 'Milk', total: 3, isDiscount: false, categoryTags: ['dairy'] },
      ],
    };
    const items = matchedLineItemsForReceipt(receipt, config);
    assert.equal(items.length, 1);
    assert.equal(items[0].name, 'Dozen eggs');
    assert.equal(items[0].amount, 4.5);
  });
});

describe('exclude chips and tax year', () => {
  const {
    periodBoundsFor,
    keywordReviewedSpent,
    isJudgedSignal,
    judgeSpec,
    judgeCandidates,
    MANUAL_HASH,
    manualReceiptsInRange,
  } = require('../services/monitors/engine');
  const { pendingReceipts, judgedSpent, visibleMatches } = require('../services/monitors/judge');

  it('drops receipts a leave-out chip names', () => {
    const config = {
      matchValues: [
        { value: 'groceries', kind: 'semantic', terms: ['grocery'], resolved: true },
        { value: 'alcohol', kind: 'semantic', terms: ['wine', 'beer'], exclude: true, resolved: true },
      ],
      amount: 0,
      period: 'monthly',
      trackOnly: true,
    };
    const groceries = {
      id: 'g-1',
      vendor_name: 'Whole Foods',
      total_amount: 40,
      tags: ['groceries'],
      receipt_type: 'expense',
      line_items: [{ name: 'Milk', total: 5, isDiscount: false, categoryTags: ['dairy'] }],
    };
    const wine = {
      id: 'g-2',
      vendor_name: 'Wine Shop',
      total_amount: 22,
      tags: ['alcohol'],
      receipt_type: 'expense',
      line_items: [{ name: 'Cabernet', total: 22, isDiscount: false, categoryTags: ['wine'] }],
    };
    assert.equal(matchesBudgetReceipt(groceries, config), true);
    assert.equal(matchesBudgetReceipt(wine, config), false);
  });

  it('pins the window to a tax year', () => {
    const bounds = periodBoundsFor({ period: 'monthly', taxYear: 2025, matchValues: [], amount: 0 });
    assert.equal(bounds.start, '2025-01-01');
    assert.equal(bounds.end, '2025-12-31');
    assert.equal(bounds.periodKey, '2025');
  });

  it('subtracts dismissed keyword receipts from reviewed spend', () => {
    const today = new Date().toISOString().slice(0, 10);
    const config = {
      matchValues: [{ value: 'target', kind: 'literal' }],
      amount: 0,
      period: 'monthly',
      trackOnly: true,
    };
    const receipts = [
      {
        id: 't-1',
        vendor_name: 'Target',
        total_amount: 30,
        tags: [],
        receipt_date: today,
        created_at: `${today}T00:00:00Z`,
        receipt_type: 'expense',
        line_items: [],
      },
      {
        id: 't-2',
        vendor_name: 'Target',
        total_amount: 12,
        tags: [],
        receipt_date: today,
        created_at: `${today}T01:00:00Z`,
        receipt_type: 'expense',
        line_items: [],
      },
    ];
    const stored = [{ receipt_id: 't-1', item_key: '', status: 'dismissed', verdict: 'likely', amount: 30 }];
    assert.equal(keywordReviewedSpent(config, receipts, today, today, stored), 12);
  });

  it('treats track text and chips as judged signals', () => {
    assert.equal(isJudgedSignal({ objective: 'home repairs', matchValues: [], amount: 0, period: 'monthly' }), true);
    assert.equal(
      isJudgedSignal({ matchValues: [{ value: 'travel', kind: 'semantic' }], amount: 0, period: 'monthly' }),
      true,
    );
    assert.equal(isJudgedSignal({ matchValues: [], amount: 100, period: 'monthly' }), false);
  });

  it('builds a stable judgeSpec from track and chips', () => {
    const spec = judgeSpec({
      objective: ' rental repairs ',
      matchValues: [
        { value: 'Home Depot', kind: 'literal' },
        { value: 'alcohol', kind: 'semantic', exclude: true },
      ],
      amount: 0,
      period: 'monthly',
    });
    assert.equal(spec.track, 'rental repairs');
    assert.deepEqual(spec.onlyInclude, [{ value: 'Home Depot', kind: 'literal' }]);
    assert.deepEqual(spec.leaveOut, [{ value: 'alcohol', kind: 'semantic' }]);
  });

  it('judge candidates are expenses in the date window only', () => {
    const today = new Date().toISOString().slice(0, 10);
    const receipts = [
      {
        id: 'a',
        vendor_name: 'A',
        total_amount: 10,
        receipt_date: today,
        created_at: `${today}T00:00:00Z`,
        receipt_type: 'expense',
        line_items: [],
      },
      {
        id: 'b',
        vendor_name: 'B',
        total_amount: 10,
        receipt_date: '2020-01-01',
        created_at: '2020-01-01T00:00:00Z',
        receipt_type: 'expense',
        line_items: [],
      },
      {
        id: 'c',
        vendor_name: 'C',
        total_amount: 10,
        receipt_date: today,
        created_at: `${today}T00:00:00Z`,
        receipt_type: 'return',
        line_items: [],
      },
    ];
    const candidates = judgeCandidates({ matchValues: [], amount: 0, period: 'monthly' }, receipts, today, today);
    assert.deepEqual(candidates.map((r) => r.id), ['a']);
  });

  it('includes hand-added expenses in keyword reviewed spend', () => {
    const today = new Date().toISOString().slice(0, 10);
    const config = {
      matchValues: [{ value: 'target', kind: 'literal' }],
      amount: 0,
      period: 'monthly',
      trackOnly: true,
    };
    const receipts = [
      {
        id: 't-1',
        vendor_name: 'Target',
        total_amount: 30,
        tags: [],
        receipt_date: today,
        created_at: `${today}T00:00:00Z`,
        receipt_type: 'expense',
        line_items: [],
      },
      {
        id: 'm-1',
        vendor_name: 'Other Store',
        total_amount: 18,
        tags: [],
        receipt_date: today,
        created_at: `${today}T01:00:00Z`,
        receipt_type: 'expense',
        line_items: [],
      },
    ];
    const stored = [
      { receipt_id: 'm-1', item_key: '', status: 'confirmed', verdict: 'likely', amount: 18, input_hash: MANUAL_HASH },
    ];
    const found = [{ id: 't-1' }];
    assert.equal(manualReceiptsInRange(receipts, found, stored, today, today).map((r) => r.id).join(), 'm-1');
    assert.equal(keywordReviewedSpent(config, receipts, today, today, stored), 48);
  });

  it('judged spent uses visible non-dismissed matches and reports pending', () => {
    const today = new Date().toISOString().slice(0, 10);
    const config = {
      objective: 'home repairs',
      matchValues: [],
      amount: 0,
      period: 'monthly',
      trackOnly: true,
    };
    const receipts = [
      {
        id: 'r1',
        vendor_name: 'Home Depot',
        total_amount: 40,
        tags: [],
        receipt_date: today,
        created_at: `${today}T00:00:00Z`,
        receipt_type: 'expense',
        line_items: [{ name: 'Pipe', total: 40, isDiscount: false, categoryTags: [], purposeTags: [] }],
      },
      {
        id: 'r2',
        vendor_name: 'Lowes',
        total_amount: 15,
        tags: [],
        receipt_date: today,
        created_at: `${today}T01:00:00Z`,
        receipt_type: 'expense',
        line_items: [{ name: 'Nails', total: 15, isDiscount: false, categoryTags: [], purposeTags: [] }],
      },
    ];
    const stored = [
      {
        receipt_id: 'r1',
        item_key: '0:pipe:40.00',
        amount: 40,
        verdict: 'likely',
        status: 'pending',
        input_hash: 'ai:stale',
      },
    ];
    const candidates = judgeCandidates(config, receipts, today, today);
    assert.equal(pendingReceipts(judgeSpec(config), candidates, stored).length, 2);
    assert.equal(judgedSpent(config, receipts, today, today, stored), 40);
    assert.equal(visibleMatches(candidates, stored, judgeSpec(config)).length, 1);
  });
});
