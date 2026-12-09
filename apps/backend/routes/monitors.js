const express = require('express');
const { requireAuth } = require('../middleware/auth');
const {
  listMonitors,
  createMonitor,
  getMonitor,
  updateMonitor,
  deleteMonitor,
  listAlerts,
  getUnreadAlertCount,
  markAlertRead,
  markAllAlertsRead,
  listReceiptsForBudgetCheck,
} = require('../services/monitors/store');
const {
  describeMonitorStatus,
  budgetReceiptsInRange,
  effectiveDate,
  matchedAmountForReceipt,
  periodBoundsFor,
  expenseRowsForReceipt,
  isJudgedSignal,
  judgeSpec,
  judgeCandidates,
  MANUAL_HASH,
  RECEIPT_LEVEL_KEY,
  manualReceiptsInRange,
  objectiveItemsForReceipt,
} = require('../services/monitors/engine');
const {
  listSignalMatches,
  updateSignalMatchStatus,
  setReceiptReviewStatus,
  addManualMatches,
} = require('../services/monitors/matches-store');
const {
  judgeNextBatch,
  judgeSignalInBackground,
  judgeHash,
  visibleMatches,
  pendingReceipts,
} = require('../services/monitors/judge');
const { reviewStateFor } = require('../services/monitors/spend');
const { hasUnresolvedChips, resolveBudgetConfig } = require('../services/monitors/resolve-chips');
const { trackerCharts } = require('../services/monitors/intent');
const { sweepAllMonitorsForRead, sweepBudgetMonitors } = require('../services/monitors/sweep');
const { ACTIVITY_OUTCOMES } = require('../services/activity-log');
const { recordSignalActivity } = require('../services/signal-activity');
const { activitySourceFromRequest } = require('../utils/activity-source');
const { checkSignalCapacity, consumeSignalCreation } = require('../services/billing/entitlements');

const router = express.Router();

const JUDGE_RETRY_MS = 10 * 1000;
const RESOLVE_RETRY_MS = 5 * 60 * 1000;
const lastJudgeAttempt = new Map();
const lastResolveAttempt = new Map();
const MAX_MANUAL_IDS = 500;

async function prepareBudgetConfig(userId, config, receipts) {
  if (isJudgedSignal(config)) return config;
  return resolveBudgetConfig(userId, config, receipts);
}

function summarize(monitor, receipts, state) {
  return {
    ...describeMonitorStatus(monitor, receipts, new Date(), state?.spent ?? null),
    isReviewing: (state?.pending ?? 0) > 0,
  };
}

async function recordSignalRequestActivity(req, details) {
  await recordSignalActivity(req.user.uid, {
    ...details,
    source: activitySourceFromRequest(req),
  });
}

function todayIso() {
  return new Date().toISOString().split('T')[0];
}

/** Drop embedding vectors before sending receipts to the client. */
function stripReceiptEmbeddings(receipt) {
  if (!receipt || typeof receipt !== 'object') return receipt;
  const { search_embedding, line_item_embeddings, ...rest } = receipt;
  return rest;
}

router.get('/', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    await sweepAllMonitorsForRead(uid).catch((error) => console.error('[monitors] sweep failed:', error));

    const status = req.query.status || undefined;
    const type = req.query.type || undefined;
    const monitors = await listMonitors(uid, { status, type });

    const needsReceipts = monitors.some((m) => m.type === 'budget' && m.status === 'active');
    const receipts = needsReceipts ? await listReceiptsForBudgetCheck(uid) : [];

    const now = Date.now();
    const unresolved = monitors.filter(
      (monitor) =>
        monitor.type === 'budget' &&
        !isJudgedSignal(monitor.config) &&
        hasUnresolvedChips(monitor.config) &&
        now - (lastResolveAttempt.get(monitor.id) || 0) > RESOLVE_RETRY_MS,
    );
    if (unresolved.length > 0) {
      unresolved.forEach((monitor) => lastResolveAttempt.set(monitor.id, now));
      setImmediate(() => {
        Promise.all(
          unresolved.map(async (monitor) => {
            const config = await resolveBudgetConfig(uid, monitor.config, receipts);
            if (hasUnresolvedChips(config)) return;
            await updateMonitor(uid, monitor.id, { config });
          }),
        ).catch((error) => console.error('[monitors] background keyword resolution failed:', error));
      });
    }

    const states = await Promise.all(
      monitors.map((monitor) =>
        monitor.type === 'budget' && monitor.status === 'active'
          ? reviewStateFor(uid, monitor, receipts)
          : Promise.resolve(null),
      ),
    );

    const unjudged = monitors.filter(
      (monitor, index) =>
        monitor.status === 'active' &&
        (states[index]?.pending || 0) > 0 &&
        now - (lastJudgeAttempt.get(monitor.id) || 0) > JUDGE_RETRY_MS,
    );
    if (unjudged.length > 0) {
      unjudged.forEach((monitor) => lastJudgeAttempt.set(monitor.id, now));
      setImmediate(() => {
        Promise.all(
          unjudged.map((monitor) =>
            judgeSignalInBackground(uid, monitor.id, monitor.config, receipts),
          ),
        ).catch((error) => console.error('[monitors] background judging failed:', error));
      });
    }

    const monitorsWithStatus = monitors.map((monitor, index) => ({
      ...monitor,
      status_summary: summarize(monitor, receipts, states[index]),
    }));

    res.json({ monitors: monitorsWithStatus });
  } catch (error) {
    console.error('[monitors] list failed:', error);
    res.status(500).json({ error: 'Failed to list monitors' });
  }
});

router.post('/', requireAuth, async (req, res) => {
  let monitorId = null;
  try {
    const uid = req.user.uid;
    const { name, type, config, sourceReceiptId } = req.body || {};

    if (!name?.trim() || !type || !config) {
      await recordSignalRequestActivity(req, {
        operation: 'create', outcome: ACTIVITY_OUTCOMES.FAILED,
        errorCode: 'SIGNAL_INVALID_INPUT', httpStatus: 400,
      });
      return res.status(400).json({ error: 'name, type, and config are required' });
    }

    const capacity = await checkSignalCapacity(uid);
    if (!capacity.allowed) {
      await recordSignalRequestActivity(req, {
        operation: 'create', outcome: ACTIVITY_OUTCOMES.FAILED,
        errorCode: 'SIGNAL_LIMIT_REACHED', httpStatus: 402,
      });
      return res.status(402).json(capacity.payload);
    }

    const creation = await consumeSignalCreation(uid);
    if (!creation.allowed) {
      await recordSignalRequestActivity(req, {
        operation: 'create', outcome: ACTIVITY_OUTCOMES.FAILED,
        errorCode: 'SIGNAL_CREATION_LIMIT_REACHED', httpStatus: 402,
      });
      return res.status(402).json(creation.payload);
    }

    let monitor;
    let receipts = [];
    try {
      receipts = type === 'budget' ? await listReceiptsForBudgetCheck(uid) : [];
      let finalConfig = type === 'budget' ? await prepareBudgetConfig(uid, config, receipts) : config;
      // Every tracker starts with its spend chart, whichever path created it.
      if (type === 'budget' && finalConfig.trackOnly && !(finalConfig.charts && finalConfig.charts.length)) {
        finalConfig = { ...finalConfig, charts: trackerCharts(finalConfig) };
      }
      monitor = await createMonitor(uid, {
        name: name.trim(),
        type,
        config: finalConfig,
        sourceReceiptId,
        createdBy: 'user',
      });
    } catch (error) {
      await creation.release();
      throw error;
    }
    monitorId = monitor.id;

    let state = null;
    if (monitor.type === 'budget') {
      state = await reviewStateFor(uid, monitor, receipts);
      setImmediate(() => {
        Promise.all([
          isJudgedSignal(monitor.config)
            ? judgeSignalInBackground(uid, monitor.id, monitor.config, receipts)
            : Promise.resolve(),
          sweepBudgetMonitors(uid, receipts, 0),
        ]).catch((error) => console.error('[monitors] post-create work failed:', error));
      });
    }

    await recordSignalRequestActivity(req, {
      operation: 'create', outcome: ACTIVITY_OUTCOMES.SUCCESS, monitorId,
    });
    res.json({ monitor: { ...monitor, status_summary: summarize(monitor, receipts, state) } });
  } catch (error) {
    console.error('[monitors] create failed:', error);
    await recordSignalRequestActivity(req, {
      operation: 'create', outcome: ACTIVITY_OUTCOMES.FAILED, monitorId,
      errorCode: 'SIGNAL_CREATE_FAILED', httpStatus: 500,
    });
    res.status(500).json({ error: 'Failed to create monitor' });
  }
});

router.patch('/', requireAuth, async (req, res) => {
  const requestedStatus = req.body?.status;
  const monitorId = req.body?.id;
  try {
    const uid = req.user.uid;
    const { id, status, config, name } = req.body || {};
    if (!id) {
      await recordSignalRequestActivity(req, {
        operation: 'update', status, outcome: ACTIVITY_OUTCOMES.FAILED,
        errorCode: 'SIGNAL_ID_REQUIRED', httpStatus: 400,
      });
      return res.status(400).json({ error: 'Monitor id is required' });
    }

    if (status === 'active') {
      const current = await getMonitor(uid, id);
      if (current && current.status !== 'active') {
        const capacity = await checkSignalCapacity(uid);
        if (!capacity.allowed) {
          await recordSignalRequestActivity(req, {
            operation: 'update', status, outcome: ACTIVITY_OUTCOMES.FAILED, monitorId: id,
            errorCode: 'SIGNAL_LIMIT_REACHED', httpStatus: 402,
          });
          return res.status(402).json(capacity.payload);
        }
      }
    }

    const isBudgetConfig = !!config && ('matchValues' in config || 'objective' in config || 'period' in config);
    const receipts = isBudgetConfig || status === 'active' ? await listReceiptsForBudgetCheck(uid) : [];
    const finalConfig = isBudgetConfig ? await prepareBudgetConfig(uid, config, receipts) : config;
    const monitor = await updateMonitor(uid, id, { status, config: finalConfig, name });
    if (!monitor) {
      await recordSignalRequestActivity(req, {
        operation: 'update', status, outcome: ACTIVITY_OUTCOMES.FAILED, monitorId: id,
        errorCode: 'SIGNAL_NOT_FOUND', httpStatus: 404,
      });
      return res.status(404).json({ error: 'Monitor not found' });
    }

    let state = null;
    if (monitor.type === 'budget' && monitor.status === 'active') {
      state = await reviewStateFor(uid, monitor, receipts);
      setImmediate(() => {
        Promise.all([
          isJudgedSignal(monitor.config)
            ? judgeSignalInBackground(uid, monitor.id, monitor.config, receipts)
            : Promise.resolve(),
          sweepBudgetMonitors(uid, receipts, 0),
        ]).catch((error) => console.error('[monitors] post-update work failed:', error));
      });
    }

    await recordSignalRequestActivity(req, {
      operation: 'update', status, outcome: ACTIVITY_OUTCOMES.SUCCESS, monitorId: id,
    });
    res.json({ monitor: { ...monitor, status_summary: summarize(monitor, receipts, state) } });
  } catch (error) {
    console.error('[monitors] update failed:', error);
    await recordSignalRequestActivity(req, {
      operation: 'update', status: requestedStatus, outcome: ACTIVITY_OUTCOMES.FAILED,
      monitorId, errorCode: 'SIGNAL_UPDATE_FAILED', httpStatus: 500,
    });
    res.status(500).json({ error: 'Failed to update monitor' });
  }
});

router.delete('/', requireAuth, async (req, res) => {
  const monitorId = req.body?.id;
  try {
    const uid = req.user.uid;
    const { id } = req.body || {};
    if (!id) {
      await recordSignalRequestActivity(req, {
        operation: 'delete', outcome: ACTIVITY_OUTCOMES.FAILED,
        errorCode: 'SIGNAL_ID_REQUIRED', httpStatus: 400,
      });
      return res.status(400).json({ error: 'Monitor id is required' });
    }

    const success = await deleteMonitor(uid, id);
    if (!success) {
      await recordSignalRequestActivity(req, {
        operation: 'delete', outcome: ACTIVITY_OUTCOMES.FAILED, monitorId: id,
        errorCode: 'SIGNAL_NOT_FOUND', httpStatus: 404,
      });
      return res.status(404).json({ error: 'Monitor not found' });
    }
    await recordSignalRequestActivity(req, {
      operation: 'delete', outcome: ACTIVITY_OUTCOMES.SUCCESS, monitorId: id,
    });
    res.json({ success: true });
  } catch (error) {
    console.error('[monitors] delete failed:', error);
    await recordSignalRequestActivity(req, {
      operation: 'delete', outcome: ACTIVITY_OUTCOMES.FAILED, monitorId,
      errorCode: 'SIGNAL_DELETE_FAILED', httpStatus: 500,
    });
    res.status(500).json({ error: 'Failed to delete monitor' });
  }
});

router.get('/alerts', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    await sweepAllMonitorsForRead(uid).catch((error) => console.error('[monitors] sweep failed:', error));

    const unreadOnly = req.query.unreadOnly === 'true';
    const limit = Number(req.query.limit ?? '50');

    const [alerts, unreadCount] = await Promise.all([
      listAlerts(uid, { unreadOnly, limit }),
      getUnreadAlertCount(uid),
    ]);

    res.json({ alerts, unreadCount });
  } catch (error) {
    console.error('[monitors] alerts list failed:', error);
    res.status(500).json({ error: 'Failed to list alerts' });
  }
});

router.patch('/alerts', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const { id, markAll } = req.body || {};
    const success = markAll
      ? await markAllAlertsRead(uid)
      : id
        ? await markAlertRead(uid, id)
        : false;

    if (!success) return res.status(500).json({ error: 'Failed to update alert' });
    res.json({ success: true });
  } catch (error) {
    console.error('[monitors] alerts update failed:', error);
    res.status(500).json({ error: 'Failed to update alert' });
  }
});

function resolveWindow(config, query, allReceipts) {
  const rangeAll = query.range === 'all';
  const fromParam = query.from;
  const toParam = query.to;

  if (rangeAll) {
    const matches = budgetReceiptsInRange(config, allReceipts, '0001-01-01', todayIso());
    const oldest = matches.length
      ? effectiveDate(matches[matches.length - 1]) ?? todayIso()
      : todayIso();
    return { periodKey: null, start: oldest, end: todayIso() };
  }
  if (fromParam && toParam) {
    return { periodKey: null, start: fromParam, end: toParam };
  }
  const bounds = periodBoundsFor(config);
  return { periodKey: bounds.periodKey, start: bounds.start, end: bounds.end };
}

function judgedReceiptsResponse(monitor, config, allReceipts, stored, window) {
  const spec = judgeSpec(config);
  const candidates = judgeCandidates(config, allReceipts, window.start, window.end);
  const matches = visibleMatches(candidates, stored, spec);

  const byReceipt = new Map();
  for (const match of matches) {
    const list = byReceipt.get(match.receipt_id) || [];
    list.push(match);
    byReceipt.set(match.receipt_id, list);
  }

  const receipts = candidates
    .filter((receipt) => byReceipt.has(receipt.id))
    .map((receipt) => {
      const items = byReceipt.get(receipt.id) || [];
      return {
        ...stripReceiptEmbeddings(receipt),
        matches: items,
        matched_amount: Number(
          items.filter((item) => item.status !== 'dismissed').reduce((sum, item) => sum + item.amount, 0).toFixed(2),
        ),
      };
    });

  const sum = (status) =>
    Number(matches.filter((m) => m.status === status).reduce((total, m) => total + m.amount, 0).toFixed(2));
  const count = (status) => matches.filter((m) => m.status === status).length;

  return {
    monitor,
    reviewed: true,
    objective: true,
    receipts,
    spent: Number((sum('pending') + sum('confirmed')).toFixed(2)),
    periodKey: window.periodKey,
    periodStart: window.start,
    periodEnd: window.end,
    pendingJudgment: pendingReceipts(spec, candidates, stored).length,
    untaggedReceipts: 0,
    unclearItems: 0,
    counts: { pending: count('pending'), confirmed: count('confirmed'), dismissed: count('dismissed') },
    totals: { pending: sum('pending'), confirmed: sum('confirmed'), dismissed: sum('dismissed') },
  };
}

function keywordReceiptsResponse(monitor, config, allReceipts, stored, window) {
  const inRange = budgetReceiptsInRange(config, allReceipts, window.start, window.end);
  const storedByKey = new Map(stored.map((row) => [`${row.receipt_id}|${row.item_key}`, row]));
  const now = new Date().toISOString();
  const manualIds = new Set(
    manualReceiptsInRange(allReceipts, inRange, stored, window.start, window.end).map((r) => r.id),
  );
  const manualOnly = allReceipts.filter((receipt) => manualIds.has(receipt.id));

  const receipts = [...inRange, ...manualOnly].map((receipt) => {
    const amount = manualIds.has(receipt.id)
      ? Number((receipt.total_amount || 0).toFixed(2))
      : Number(matchedAmountForReceipt(receipt, config).toFixed(2));
    const wholeRow = storedByKey.get(`${receipt.id}|${RECEIPT_LEVEL_KEY}`);
    const wholeRemoved = wholeRow?.status === 'dismissed';
    const items = expenseRowsForReceipt(receipt, config);
    const itemsTotal = Number(items.reduce((sum, item) => sum + item.amount, 0).toFixed(2));
    const listsItems = items.length > 0 && Math.abs(itemsTotal - amount) < 0.01;

    const build = (key, name, rowAmount) => {
      const row = storedByKey.get(`${receipt.id}|${key}`);
      const removed = key === RECEIPT_LEVEL_KEY
        ? wholeRemoved
        : wholeRemoved || row?.status === 'dismissed';
      return {
        id: row?.id || `kw:${receipt.id}:${key}`,
        monitor_id: monitor.id,
        receipt_id: receipt.id,
        item_key: key,
        item_name: name,
        amount: Number(rowAmount.toFixed(2)),
        verdict: 'likely',
        reason: '',
        status: removed ? 'dismissed' : 'pending',
        input_hash: 'keyword',
        judged_at: row?.judged_at || now,
        reviewed_at: row?.reviewed_at || null,
      };
    };

    const receiptMatches = listsItems
      ? items.map((item) => build(item.key || RECEIPT_LEVEL_KEY, item.name, item.amount))
      : [
          build(
            RECEIPT_LEVEL_KEY,
            items.length > 0
              ? items.slice(0, 2).map((item) => item.name).join(', ')
                + (items.length > 2 ? ` +${items.length - 2}` : '')
              : '',
            amount,
          ),
        ];

    return {
      ...stripReceiptEmbeddings(receipt),
      matches: receiptMatches,
      matched_amount: Number(
        receiptMatches
          .filter((match) => match.status !== 'dismissed')
          .reduce((total, match) => total + match.amount, 0)
          .toFixed(2),
      ),
    };
  });

  const allMatches = receipts.flatMap((receipt) => receipt.matches);
  const sum = (status) => Number(
    allMatches.filter((match) => match.status === status)
      .reduce((total, match) => total + match.amount, 0)
      .toFixed(2),
  );
  const count = (status) => allMatches.filter((match) => match.status === status).length;

  return {
    monitor,
    reviewed: true,
    objective: false,
    receipts,
    spent: sum('pending'),
    periodKey: window.periodKey,
    periodStart: window.start,
    periodEnd: window.end,
    pendingJudgment: 0,
    untaggedReceipts: 0,
    unclearItems: 0,
    counts: { pending: count('pending'), confirmed: 0, dismissed: count('dismissed') },
    totals: { pending: sum('pending'), confirmed: 0, dismissed: sum('dismissed') },
  };
}

router.get('/:id/receipts', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const monitor = await getMonitor(uid, req.params.id);
    if (!monitor) return res.status(404).json({ error: 'Monitor not found' });

    if (monitor.type !== 'budget') {
      return res.json({ monitor, receipts: [], spent: 0, periodKey: null, periodStart: null });
    }

    const allReceipts = await listReceiptsForBudgetCheck(uid);
    const config = monitor.config;
    const window = resolveWindow(config, req.query, allReceipts);
    const stored = await listSignalMatches(uid, monitor.id);

    if (isJudgedSignal(config)) {
      return res.json(judgedReceiptsResponse(monitor, config, allReceipts, stored, window));
    }
    return res.json(keywordReceiptsResponse(monitor, config, allReceipts, stored, window));
  } catch (error) {
    console.error('[monitors] receipts failed:', error);
    res.status(500).json({ error: 'Failed to load monitor receipts' });
  }
});

router.post('/:id/judge', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const monitor = await getMonitor(uid, req.params.id);
    if (!monitor) return res.status(404).json({ error: 'Monitor not found' });
    if (monitor.type !== 'budget') return res.status(400).json({ error: 'Only budget signals can be judged' });
    if (!isJudgedSignal(monitor.config)) {
      return res.json({ judged: 0, remaining: 0, failed: 0 });
    }

    const body = req.body || {};
    const result = await judgeNextBatch(uid, monitor.id, monitor.config, {
      from: typeof body.from === 'string' ? body.from : null,
      to: typeof body.to === 'string' ? body.to : null,
    });

    if (result.judged > 0 && result.remaining === 0 && !monitor.config.trackOnly) {
      setImmediate(() => {
        sweepBudgetMonitors(uid, undefined, 0).catch((error) =>
          console.error('[monitors] post-judge sweep failed:', error),
        );
      });
    }
    return res.json(result);
  } catch (error) {
    console.error('[monitors] judge failed:', error);
    return res.status(500).json({ error: 'Failed to judge expenses' });
  }
});

router.post('/:id/matches', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const ids = Array.isArray(req.body?.receipt_ids)
      ? req.body.receipt_ids.filter((value) => typeof value === 'string' && value.trim())
      : [];
    if (ids.length === 0 || ids.length > MAX_MANUAL_IDS) {
      return res.status(400).json({ error: 'Provide between 1 and 500 valid receipt ids' });
    }

    const monitor = await getMonitor(uid, req.params.id);
    if (!monitor || monitor.type !== 'budget') return res.status(404).json({ error: 'Monitor not found' });
    const config = monitor.config;

    const wanted = new Set(ids);
    const receipts = (await listReceiptsForBudgetCheck(uid)).filter((receipt) => wanted.has(receipt.id));
    if (receipts.length === 0) return res.status(404).json({ error: 'Receipts not found' });

    let entries;
    if (isJudgedSignal(config)) {
      const spec = judgeSpec(config);
      entries = receipts.flatMap((receipt) =>
        objectiveItemsForReceipt(receipt).map((item) => ({
          receipt_id: receipt.id,
          item_key: item.key,
          item_name: item.name,
          amount: Number(item.amount.toFixed(2)),
          input_hash: judgeHash(spec, receipt),
        })),
      );
    } else {
      entries = receipts.map((receipt) => ({
        receipt_id: receipt.id,
        item_key: RECEIPT_LEVEL_KEY,
        item_name: '',
        amount: Number((receipt.total_amount || 0).toFixed(2)),
        input_hash: MANUAL_HASH,
      }));
    }

    const ok = await addManualMatches(uid, monitor.id, entries);
    if (!ok) return res.status(500).json({ error: 'Failed to add receipts' });
    return res.json({ success: true, added: receipts.length });
  } catch (error) {
    console.error('[monitors] add matches failed:', error);
    return res.status(500).json({ error: 'Failed to add receipts' });
  }
});

router.patch('/:id/matches', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const { ids, all, receipts, status } = req.body || {};
    if (!['pending', 'confirmed', 'dismissed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }
    let ok = false;
    if (all === 'likely') ok = await updateSignalMatchStatus(uid, req.params.id, { allLikely: true }, status);
    else if (Array.isArray(ids)) ok = await updateSignalMatchStatus(uid, req.params.id, { ids }, status);
    else if (Array.isArray(receipts)) ok = await setReceiptReviewStatus(uid, req.params.id, receipts, status);
    else return res.status(400).json({ error: 'Provide ids, receipts, or all' });
    return res.json({ success: ok });
  } catch (error) {
    console.error('[monitors] match review failed:', error);
    return res.status(500).json({ error: 'Failed to update matches' });
  }
});

module.exports = router;
