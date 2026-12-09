/**
 * SMS agent tools - reuse assistant write tools + direct monitor writes
 * (SMS has no confirm cards, so create/delete monitors immediately).
 */

const { tool } = require('ai');
const { z } = require('zod');
const { db } = require('../../config/firebase');
const { createReceiptStore } = require('../assistant/receipt-store');
const { createWriteTools } = require('../assistant/write-tools');
const { RECEIPT_SOURCES } = require('../../utils/receipt-source');
const {
  listMonitors,
  createMonitor,
  deleteMonitor,
  listReceiptsForBudgetCheck,
} = require('../monitors/store');
const { describeMonitorStatus } = require('../monitors/engine');
const { sweepBudgetMonitors } = require('../monitors/sweep');
const { ACTIVITY_OUTCOMES, ACTIVITY_SOURCES } = require('../activity-log');
const { recordSignalActivity } = require('../signal-activity');
const { checkSignalCapacity, consumeSignalCreation, limitToolOutput } = require('../billing/entitlements');

async function reserveSignalCreation(userId) {
  const capacity = await checkSignalCapacity(userId);
  if (!capacity.allowed) {
    return { ok: false, output: { success: false, error: capacity.payload.message, ...limitToolOutput(capacity.payload) } };
  }
  const creation = await consumeSignalCreation(userId);
  if (!creation.allowed) {
    return { ok: false, output: { success: false, error: creation.payload.message, ...limitToolOutput(creation.payload) } };
  }
  return { ok: true, release: creation.release };
}

async function withStatus(userId, monitor) {
  const receipts = monitor.type === 'budget' ? await listReceiptsForBudgetCheck(userId) : [];
  return { ...monitor, status_summary: describeMonitorStatus(monitor, receipts) };
}

function createDirectMonitorTools(userId) {
  return {
    createBudgetMonitor: tool({
      description:
        "Create a recurring budget signal that fires when the user's spend in one or more categories, vendors, or overall crosses a dollar threshold within a week, month, or year. Use for requests like 'let me know when I've spent my grocery budget this month' or 'alert me if I spend over $200 at restaurants this week' or 'let me know if I spend more than $5000 on travel this year'. Supports multiple categories/vendors in one signal, e.g. 'alert me if I spend more than $50 on salmon or tuna'.",
      inputSchema: z.object({
        name: z.string().describe("Short human-readable name, e.g. 'Grocery budget'"),
        matchValues: z
          .array(
            z.object({
              value: z.string().describe("The keyword itself, e.g. 'home depot', 'travel', or 'fish'"),
            }),
          )
          .describe(
            "Keywords defining scope - matches if spend on ANY keyword crosses the threshold. Use the user's own words at their exact specificity (a specific item stays specific, e.g. 'new sink' is never widened to 'home repair'; a broad category stays broad, e.g. 'home repair' is never narrowed to 'sink'); related terms and vendor-vs-category handling are worked out automatically when the signal is saved. Empty array for total spending.",
          ),
        amount: z.number().positive().describe('Dollar threshold that triggers the signal'),
        period: z.enum(['weekly', 'monthly', 'annual']).describe('Recurring window the threshold applies to'),
      }),
      execute: async ({ name, matchValues, amount, period }) => {
        const reserved = await reserveSignalCreation(userId);
        if (!reserved.ok) return reserved.output;

        const { resolveBudgetConfig } = require('../monitors/resolve-chips');
        let created;
        try {
          const config = await resolveBudgetConfig(userId, {
            matchValues: (matchValues || []).map((chip) => ({
              value: String(chip.value || '').trim().toLowerCase(),
              kind: 'semantic',
            })).filter((chip) => chip.value),
            amount,
            period,
            lastAlertedPeriod: null,
            lastAlertedAmount: null,
          });
          created = await createMonitor(userId, {
            name,
            type: 'budget',
            config,
            createdBy: 'ai',
          });
        } catch (error) {
          await reserved.release();
          throw error;
        }
        await recordSignalActivity(userId, {
          operation: 'create', outcome: ACTIVITY_OUTCOMES.SUCCESS,
          source: ACTIVITY_SOURCES.SMS, monitorId: created.id,
        });
        await sweepBudgetMonitors(userId).catch((error) =>
          console.error('[sms-agent] budget sweep failed:', error),
        );
        const article = period === 'annual' ? 'an' : 'a';
        return {
          success: true,
          monitorId: created.id,
          message: `Created ${article} ${period} budget signal: ${name} at $${amount.toFixed(2)}.`,
          monitor: await withStatus(userId, created),
        };
      },
    }),

    createDateReminder: tool({
      description:
        "Create a reminder that fires as a specific due date approaches - return deadlines, warranty expirations, bill due dates, subscription renewals, or any date the user wants a heads-up on. Use for requests like 'remind me to return this by the 30th', 'let me know 2 days before my warranty expires', or 'remind me every month when my Netflix renews'. Set recurring=true for subscriptions/rent/memberships that repeat - the reminder will automatically reschedule to the next cycle after it fires instead of needing to be recreated.",
      inputSchema: z.object({
        label: z.string().describe("Short description, e.g. 'Return window for REI jacket'"),
        dueDate: z.string().describe('Due date (or next renewal) in YYYY-MM-DD format'),
        reminderDaysBefore: z
          .number()
          .int()
          .min(0)
          .max(60)
          .describe('Days before due date to fire. Use 0 to alert on the day itself.'),
        vendorName: z.string().nullable().describe('Optional vendor/store name for context'),
        sourceReceiptId: z.string().nullable().describe('Receipt ID this reminder relates to, if any'),
        recurring: z
          .boolean()
          .optional()
          .describe('True for subscriptions/rent/memberships that repeat'),
        cadence: z
          .enum(['monthly', 'annual'])
          .optional()
          .describe("How often it repeats when recurring is true. Default 'monthly'."),
      }),
      execute: async ({
        label,
        dueDate,
        reminderDaysBefore,
        vendorName,
        sourceReceiptId,
        recurring,
        cadence,
      }) => {
        const reserved = await reserveSignalCreation(userId);
        if (!reserved.ok) return reserved.output;

        const config = {
          dueDate,
          label,
          reminderDaysBefore,
          vendorName: vendorName ?? null,
          recurrence: recurring ? { cadence: cadence ?? 'monthly' } : null,
        };
        let created;
        try {
          created = await createMonitor(userId, {
            name: label,
            type: 'date',
            config,
            sourceReceiptId: sourceReceiptId ?? null,
            createdBy: 'ai',
          });
        } catch (error) {
          await reserved.release();
          throw error;
        }
        await recordSignalActivity(userId, {
          operation: 'create', outcome: ACTIVITY_OUTCOMES.SUCCESS,
          source: ACTIVITY_SOURCES.SMS, monitorId: created.id,
        });
        return {
          success: true,
          monitorId: created.id,
          message: recurring
            ? `Created a recurring ${cadence ?? 'monthly'} reminder: ${label}, next due ${dueDate}.`
            : `Created a reminder: ${label}, due ${dueDate}.`,
          monitor: await withStatus(userId, created),
        };
      },
    }),

    listMonitors: tool({
      description:
        "List the user's signals. Use to check what's already set up before creating a duplicate, or when the user asks 'what signals do I have?'.",
      inputSchema: z.object({}),
      execute: async () => {
        const monitors = await listMonitors(userId);
        const needsReceipts = monitors.some((m) => m.type === 'budget');
        const receipts = needsReceipts ? await listReceiptsForBudgetCheck(userId) : [];
        return {
          success: true,
          monitors: monitors.map((m) => ({
            id: m.id,
            name: m.name,
            type: m.type,
            status: m.status,
            config: m.config,
            createdBy: m.created_by,
            status_summary: describeMonitorStatus(m, receipts),
          })),
        };
      },
    }),

    deleteMonitor: tool({
      description:
        "Permanently delete a signal by ID. Use listMonitors first if the ID isn't already known.",
      inputSchema: z.object({
        monitorId: z.string(),
      }),
      execute: async ({ monitorId }) => {
        const ok = await deleteMonitor(userId, monitorId);
        await recordSignalActivity(userId, {
          operation: 'delete', outcome: ok ? ACTIVITY_OUTCOMES.SUCCESS : ACTIVITY_OUTCOMES.FAILED,
          source: ACTIVITY_SOURCES.SMS, monitorId,
          ...(!ok ? { errorCode: 'SIGNAL_NOT_FOUND' } : {}),
        });
        return ok
          ? { success: true, message: 'Signal deleted.' }
          : { success: false, error: 'Failed to delete signal' };
      },
    }),
  };
}

function createGetRecentReceiptsTool(userId) {
  return tool({
    description:
      'Get recent receipts/expenses for the user. Useful for context when user refers to "last receipt" or "recent entries".',
    inputSchema: z.object({
      limit: z.number().int().min(1).max(20).nullable().describe('Number of recent receipts to fetch (default 5)'),
    }),
    execute: async ({ limit }) => {
      const cap = Math.min(limit ?? 5, 20);
      const snapshot = await db
        .collection('receipts')
        .where('user_id', '==', userId)
        .orderBy('created_at', 'desc')
        .limit(cap)
        .get()
        .catch(async (err) => {
          console.warn('[sms-agent] recent receipts ordered query failed:', err.message);
          return db.collection('receipts').where('user_id', '==', userId).limit(cap).get();
        });

      const receipts = [];
      const { isReceiptDeleted } = require('../../utils/receipt-trash');
      snapshot.forEach((doc) => {
        const data = doc.data() || {};
        if (isReceiptDeleted(data)) return;
        if (data.duplicate_status === 'duplicate' || data.processing_status === 'failed') return;
        receipts.push({
          id: doc.id,
          vendor: data.vendor_name ?? null,
          amount: data.total_amount ?? null,
          date: data.receipt_date ?? null,
          tags: data.tags || [],
          groupId: data.group_id ?? null,
          createdAt: data.created_at ?? null,
        });
      });
      receipts.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

      return { success: true, receipts: receipts.slice(0, cap) };
    },
  });
}

/**
 * Full SMS agent tool set: reused write tools + getRecentReceipts + direct monitors.
 */
function createSmsAgentTools(userId) {
  const store = createReceiptStore(userId);
  const write = createWriteTools({
    userId, store, attachments: [], manualSource: RECEIPT_SOURCES.SMS_UPLOAD,
  });

  return {
    createManualEntry: write.createManualEntry,
    createMileageEntry: write.createMileageEntry,
    updateReceipt: write.updateReceipt,
    assignCategory: write.assignCategory,
    assignGroup: write.assignGroup,
    listGroups: write.listGroups,
    createGroup: write.createGroup,
    getRecentReceipts: createGetRecentReceiptsTool(userId),
    ...createDirectMonitorTools(userId),
  };
}

module.exports = {
  createSmsAgentTools,
  createDirectMonitorTools,
};
