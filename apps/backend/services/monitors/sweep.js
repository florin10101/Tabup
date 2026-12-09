/**
 * Monitor sweeps - evaluate monitors against receipts and create alerts.
 * No cron: called lazily on API reads and after receipt mutations.
 * Every fired signal also creates a chat_sessions row (kind: "alert") so
 * the signal shows up as a continuable AI chat in the Chats panel.
 */

const {
  createAlert,
  createMonitor,
  listMonitors,
  listReceiptsForBudgetCheck,
  updateMonitor,
} = require('./store');
const {
  budgetScopeLabel,
  describeMonitorStatus,
  detectReturnDeadline,
  evaluateBudgetMonitor,
  evaluateDateMonitor,
  isJudgedSignal,
  nextDueDate,
} = require('./engine');
const { judgeNextBatch } = require('./judge');
const { reviewedSpentFor } = require('./spend');
const { createChatSession } = require('../assistant/sessions-store');
const { shouldSkipReadSweep } = require('./read-sweep');
const { db } = require('../../config/firebase');
const { randomUUID } = require('crypto');

const READ_SWEEP_COLLECTION = 'monitor_read_sweeps';

function formatMoney(amount) {
  return `$${Math.abs(amount).toFixed(2)}`;
}

/**
 * Creates an unread alert chat whose opening message carries the signal
 * card (via a showMonitor tool invocation the web UI already knows how to
 * render). Failures are logged and swallowed - the alerts row has already
 * been created, so a chat hiccup shouldn't block the sweep.
 */
async function createAlertChatSession(userId, input) {
  const monitorWithStatus = {
    ...input.monitor,
    status_summary: describeMonitorStatus(input.monitor, input.receipts ?? []),
  };

  const openingMessage = {
    id: randomUUID(),
    role: 'assistant',
    content: input.message,
    toolInvocations: [
      {
        toolName: 'showMonitor',
        toolCallId: randomUUID(),
        output: { success: true, monitor: monitorWithStatus },
      },
    ],
  };

  await createChatSession(userId, {
    kind: 'alert',
    title: input.title,
    monitorId: input.monitor.id,
    messages: [openingMessage],
    unread: true,
  }).catch((error) => console.error('[monitors/sweep] failed to create alert chat session:', error));
}

/**
 * Re-evaluates every active budget monitor. Optional judgePending judges that
 * many waiting receipts before the budget check so new expenses can alert;
 * page-load sweeps pass 0 and never wait on the model.
 */
async function sweepBudgetMonitors(userId, knownReceipts, judgePending = 10) {
  const [monitors, receipts] = await Promise.all([
    listMonitors(userId, { status: 'active', type: 'budget' }),
    knownReceipts || listReceiptsForBudgetCheck(userId),
  ]);

  for (const monitor of monitors) {
    const config = monitor.config;
    if (judgePending > 0 && !config.trackOnly && isJudgedSignal(config)) {
      await judgeNextBatch(userId, monitor.id, config, { limit: judgePending, receipts }).catch((error) =>
        console.error('[monitors] judging new receipts failed:', error),
      );
    }
    const reviewedSpent = await reviewedSpentFor(userId, monitor, receipts);
    const evaluation = evaluateBudgetMonitor(config, receipts, new Date(), reviewedSpent);

    if (evaluation.shouldFire) {
      const periodNoun =
        config.period === 'weekly' ? 'week' : config.period === 'annual' ? 'year' : 'month';
      const title = `Budget signal: ${monitor.name}`;
      const message = `You've spent ${formatMoney(evaluation.spent)} on ${budgetScopeLabel(config)} this ${periodNoun}, over your ${formatMoney(config.amount)} budget.`;
      await createAlert(userId, {
        monitorId: monitor.id,
        title,
        message,
        severity: 'warning',
        data: { spent: evaluation.spent, budget: config.amount, period: config.period },
      });
      await createAlertChatSession(userId, { monitor, title, message, receipts });
      await updateMonitor(userId, monitor.id, {
        config: {
          ...config,
          lastAlertedPeriod: evaluation.periodKey,
          lastAlertedAmount: evaluation.spent,
        },
        last_triggered_at: new Date().toISOString(),
      });
    }
  }
}

async function sweepDateMonitors(userId) {
  const monitors = await listMonitors(userId, { status: 'active', type: 'date' });

  for (const monitor of monitors) {
    const config = monitor.config;
    if (monitor.last_triggered_at && !config.recurrence) continue;

    const evaluation = evaluateDateMonitor(config);
    if (evaluation.shouldFire) {
      const dueLabel =
        evaluation.daysUntilDue < 0
          ? `${Math.abs(evaluation.daysUntilDue)} day${Math.abs(evaluation.daysUntilDue) === 1 ? '' : 's'} ago`
          : evaluation.daysUntilDue === 0
            ? 'today'
            : `in ${evaluation.daysUntilDue} day${evaluation.daysUntilDue === 1 ? '' : 's'}`;

      const title = config.label;
      const message = `${config.label}${config.vendorName ? ` (${config.vendorName})` : ''} - due ${dueLabel}.`;
      await createAlert(userId, {
        monitorId: monitor.id,
        title,
        message,
        severity: evaluation.daysUntilDue < 0 ? 'critical' : 'warning',
        data: { dueDate: config.dueDate, daysUntilDue: evaluation.daysUntilDue },
      });
      await createAlertChatSession(userId, { monitor, title, message });

      if (config.recurrence) {
        await updateMonitor(userId, monitor.id, {
          config: { ...config, dueDate: nextDueDate(config.dueDate, config.recurrence.cadence) },
          last_triggered_at: new Date().toISOString(),
        });
      } else {
        await updateMonitor(userId, monitor.id, {
          status: 'completed',
          last_triggered_at: new Date().toISOString(),
        });
      }
    }
  }
}

/** Page-load sweeps never wait on the model (judgePending=0). */
async function sweepAllMonitors(userId) {
  await Promise.all([sweepBudgetMonitors(userId, undefined, 0), sweepDateMonitors(userId)]);
}

/**
 * List endpoints (monitors, alerts, chat sessions) share one sweep per user
 * per minute. Receipt create/update still calls sweepBudgetMonitors directly.
 * Soft-delete does not. The signal list recomputes spend from current
 * receipts on read, and removing a receipt cannot push spend over a budget.
 */
async function sweepAllMonitorsForRead(userId) {
  if (!userId) return;
  const ref = db.collection(READ_SWEEP_COLLECTION).doc(userId);
  const claimed = await db.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    if (shouldSkipReadSweep(snap.data()?.last_swept_at)) return false;
    transaction.set(ref, {
      user_id: userId,
      last_swept_at: new Date().toISOString(),
    }, { merge: true });
    return true;
  });
  if (!claimed) return;

  try {
    await sweepAllMonitors(userId);
  } catch (error) {
    await ref.set({ last_swept_at: null }, { merge: true }).catch(() => {});
    throw error;
  }
}

async function maybeCreateReturnDeadlineMonitor(userId, receiptId, receipt) {
  const detected = detectReturnDeadline(receipt);
  if (!detected) return null;

  // Avoid duplicate auto-reminders when the same receipt is re-processed.
  try {
    const existing = await listMonitors(userId, { type: 'date' });
    if (existing.some((m) => m.source_receipt_id === receiptId)) {
      return null;
    }
  } catch (err) {
    console.warn('[monitors/sweep] duplicate check failed:', err.message);
  }

  const config = {
    dueDate: detected.dueDate,
    label: detected.label,
    reminderDaysBefore: detected.reminderDaysBefore,
    vendorName: detected.vendorName,
  };

  return createMonitor(userId, {
    name: detected.label,
    type: 'date',
    config,
    sourceReceiptId: receiptId,
    createdBy: 'ai',
  });
}

/**
 * Shared post-create hook for every ingestion path:
 * auto return-deadline signal (when returnByDate is present) + budget sweep.
 * Best-effort - never throws to callers.
 */
async function runPostReceiptMonitorHooks(userId, receiptId, receipt = {}) {
  if (!userId || !receiptId) return;
  try {
    await maybeCreateReturnDeadlineMonitor(userId, receiptId, {
      vendorName: receipt.vendorName ?? receipt.vendor_name ?? null,
      returnByDate: receipt.returnByDate ?? receipt.return_by_date ?? null,
      receiptType: receipt.receiptType ?? receipt.receipt_type ?? 'expense',
    });
    await sweepBudgetMonitors(userId);
  } catch (err) {
    console.warn('[monitors/sweep] post-receipt hooks failed:', err.message);
  }
}

module.exports = {
  sweepBudgetMonitors,
  sweepDateMonitors,
  sweepAllMonitors,
  sweepAllMonitorsForRead,
  maybeCreateReturnDeadlineMonitor,
  runPostReceiptMonitorHooks,
};
