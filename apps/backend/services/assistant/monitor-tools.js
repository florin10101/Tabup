/**
 * Assistant tools for listing/managing monitors and proposing signal drafts.
 * Web chat uses propose* tools (confirm-before-write). Direct create tools are
 * available for SMS-style paths if needed later.
 */

const { tool } = require('ai');
const { z } = require('zod');
const {
  listMonitors,
  getMonitor,
  updateMonitor,
  listReceiptsForBudgetCheck,
} = require('../monitors/store');
const { describeMonitorStatus } = require('../monitors/engine');
const { ACTIVITY_OUTCOMES, ACTIVITY_SOURCES } = require('../activity-log');
const { recordSignalActivity } = require('../signal-activity');
const {
  applyBudgetOverrides,
  applyDateOverrides,
  monitorToIntent,
} = require('../monitors/intent');
const { checkSignalCapacity, limitToolOutput } = require('../billing/entitlements');

async function withStatus(userId, monitor) {
  const receipts = monitor.type === 'budget' ? await listReceiptsForBudgetCheck(userId) : [];
  const { reviewedSpentFor } = require('../monitors/spend');
  return {
    ...monitor,
    status_summary: describeMonitorStatus(
      monitor,
      receipts,
      new Date(),
      await reviewedSpentFor(userId, monitor, receipts),
    ),
  };
}

function createMonitorManageTools(userId, source = ACTIVITY_SOURCES.APP) {
  return {
    listMonitors: tool({
      description:
        "List the user's active and paused signals. Use to check what's already set up before creating a duplicate, or when the user asks 'what signals do I have?'.",
      inputSchema: z.object({}),
      execute: async () => {
        const monitors = await listMonitors(userId);
        const needsReceipts = monitors.some((m) => m.type === 'budget');
        const receipts = needsReceipts ? await listReceiptsForBudgetCheck(userId) : [];
        const { reviewedSpentFor } = require('../monitors/spend');
        const monitorsWithStatus = await Promise.all(monitors.map(async (m) => ({
          id: m.id,
          name: m.name,
          type: m.type,
          status: m.status,
          config: m.config,
          createdBy: m.created_by,
          status_summary: describeMonitorStatus(
            m,
            receipts,
            new Date(),
            await reviewedSpentFor(userId, m, receipts),
          ),
        })));
        return { success: true, monitors: monitorsWithStatus };
      },
    }),

    pauseOrResumeMonitor: tool({
      description:
        'Pause or resume an existing signal by ID. Use listMonitors first if the ID is not already known.',
      inputSchema: z.object({
        monitorId: z.string(),
        action: z.enum(['pause', 'resume']),
      }),
      execute: async ({ monitorId, action }) => {
        if (action === 'resume') {
          const current = await getMonitor(userId, monitorId);
          if (current && current.status !== 'active') {
            const capacity = await checkSignalCapacity(userId);
            if (!capacity.allowed) {
              return { success: false, error: capacity.payload.message, ...limitToolOutput(capacity.payload) };
            }
          }
        }

        const updated = await updateMonitor(userId, monitorId, {
          status: action === 'pause' ? 'paused' : 'active',
        });
        if (!updated) {
          await recordSignalActivity(userId, {
            operation: 'update', status: action === 'pause' ? 'paused' : 'active',
            outcome: ACTIVITY_OUTCOMES.FAILED, monitorId,
            source,
            errorCode: 'SIGNAL_NOT_FOUND',
          });
          return { success: false, error: 'Signal not found' };
        }
        await recordSignalActivity(userId, {
          operation: 'update', status: action === 'pause' ? 'paused' : 'active',
          outcome: ACTIVITY_OUTCOMES.SUCCESS, monitorId,
          source,
        });
        return {
          success: true,
          message: `Signal "${updated.name}" ${action === 'pause' ? 'paused' : 'resumed'}.`,
        };
      },
    }),
  };
}

function createProposeMonitorTools(userId) {
  return {
    proposeBudgetSignal: tool({
      description:
        "Draft a recurring budget signal for the user to review and confirm. Use for requests like 'let me know when I've spent my grocery budget this month', 'alert me if I spend over $200 at restaurants this week', or 'track my home improvement spending'. This does NOT create the signal - it renders an editable draft card; the user confirms (or tweaks) it to actually save. Supports multiple categories/vendors in one signal.",
      inputSchema: z.object({
        name: z.string().describe("Short human-readable name, e.g. 'Grocery budget'"),
        matchValues: z
          .array(
            z.object({
              value: z.string(),
              kind: z.enum(['literal', 'semantic', 'tag', 'group']).optional(),
              exclude: z.boolean().optional().describe('True when the user asked to leave this keyword out.'),
            }),
          )
          .describe(
            "Only the exact keyword(s) the user named to include (e.g. [{ value: 'grocery', kind: 'semantic' }] for 'grocery spending'). Never expand a category into synonyms, plurals, tags, or store names unless the user explicitly named them. Mark anything the user says to leave out with exclude:true. Empty unless the user names stores/categories to include or exclude. For judgment-based rules, leave this empty and put the complete rule in objective.",
          ),
        amount: z.number().min(0).describe('Dollar threshold. Placeholder when trackOnly is true.'),
        period: z.enum(['weekly', 'monthly', 'annual']),
        trackOnly: z.boolean().optional().describe('True when watching spend with no alert threshold.'),
        metric: z
          .enum(['spend', 'avg_price', 'purchases'])
          .optional()
          .describe(
            "Trackers only: what to chart over time. 'avg_price' for price-change questions ('how much do I pay for eggs over time'), 'purchases' for how often something is bought, otherwise 'spend' (default).",
          ),
        objective: z
          .string()
          .optional()
          .describe(
            'Plain-language rule describing what the signal tracks (for example tax-deductible rental-property expenses). Keep every detail the user gave. A budget signal with an objective is described by this text, not by keywords.',
          ),
        taxYear: z.number().int().optional().describe('Calendar year when the user named a tax or calendar year.'),
      }),
      execute: async ({ name, matchValues, amount, period, trackOnly, metric, objective, taxYear }) => ({
        success: true,
        mode: 'create',
        draft: {
          kind: 'budget',
          name,
          matchValues,
          amount,
          period,
          trackOnly: trackOnly ?? false,
          metric: metric ?? 'spend',
          objective: objective ?? '',
          taxYear: taxYear ?? null,
        },
      }),
    }),

    proposeDateReminder: tool({
      description:
        "Draft a date-based reminder for the user to review and confirm - return deadlines, warranty expirations, bill due dates, subscription renewals. Use for 'remind me to return this by the 30th', 'let me know 2 days before my warranty expires', or 'remind me every month when my Netflix renews'. This does NOT create the reminder - it renders an editable draft card the user confirms. Set recurring=true for subscriptions/rent/memberships that repeat.",
      inputSchema: z.object({
        label: z.string(),
        dueDate: z.string().describe('YYYY-MM-DD'),
        reminderDaysBefore: z.number().int().min(0).max(60),
        vendorName: z.string().nullable(),
        recurring: z.boolean().optional(),
        cadence: z.enum(['monthly', 'annual']).optional(),
      }),
      execute: async ({ label, dueDate, reminderDaysBefore, vendorName, recurring, cadence }) => ({
        success: true,
        mode: 'create',
        draft: {
          kind: 'date',
          name: label,
          dueDate,
          reminderDaysBefore,
          vendorName: vendorName ?? null,
          recurring: recurring ?? false,
          cadence: cadence ?? 'monthly',
        },
      }),
    }),

    proposeSignalEdit: tool({
      description:
        "Draft an edit to an existing signal for the user to review and confirm. Call listMonitors first to get the signal's id if you don't already have it. Provide only the fields the user wants to change - everything else is carried over from the current signal. This does NOT save the change; it renders an editable draft card pre-filled with the current settings plus your changes, which the user confirms.",
      inputSchema: z.object({
        monitorId: z.string(),
        name: z.string().optional(),
        matchValues: z
          .array(z.object({
            value: z.string(),
            kind: z.enum(['literal', 'semantic', 'tag', 'group']).optional(),
            exclude: z.boolean().optional(),
          }))
          .optional(),
        amount: z.number().min(0).optional(),
        period: z.enum(['weekly', 'monthly', 'annual']).optional(),
        trackOnly: z.boolean().optional(),
        metric: z
          .enum(['spend', 'avg_price', 'purchases'])
          .optional()
          .describe(
            'Trackers only: change what is charted over time (total spend, average item price, or purchase count)',
          ),
        objective: z.string().optional(),
        taxYear: z.number().int().nullable().optional(),
        dueDate: z.string().optional(),
        reminderDaysBefore: z.number().int().min(0).max(60).optional(),
        vendorName: z.string().nullable().optional(),
        recurring: z.boolean().optional(),
        cadence: z.enum(['monthly', 'annual']).optional(),
      }),
      execute: async ({ monitorId, ...changes }) => {
        const monitor = await getMonitor(userId, monitorId);
        if (!monitor) return { success: false, error: 'Signal not found' };

        const current = monitorToIntent(monitor);
        const draft =
          current.kind === 'budget'
            ? applyBudgetOverrides(current, {
                name: changes.name,
                matchValues: changes.matchValues,
                amount: changes.amount,
                period: changes.period,
                trackOnly: changes.trackOnly,
                metric: changes.metric,
                objective: changes.objective,
                taxYear: changes.taxYear,
              })
            : applyDateOverrides(current, {
                name: changes.name,
                dueDate: changes.dueDate,
                reminderDaysBefore: changes.reminderDaysBefore,
                vendorName: changes.vendorName,
                recurring: changes.recurring,
                cadence: changes.cadence,
              });

        return {
          success: true,
          mode: 'edit',
          monitorId,
          draft,
          existingConfig: monitor.config,
        };
      },
    }),

    proposeDeleteSignal: tool({
      description:
        'Draft deletion of a signal for confirmation. Does NOT delete - renders a confirm card.',
      inputSchema: z.object({
        monitorId: z.string(),
      }),
      execute: async ({ monitorId }) => {
        const monitor = await getMonitor(userId, monitorId);
        if (!monitor) return { success: false, error: 'Signal not found' };
        return { success: true, monitor: await withStatus(userId, monitor) };
      },
    }),
  };
}

module.exports = {
  createMonitorManageTools,
  createProposeMonitorTools,
};
