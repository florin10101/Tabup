/**
 * Monitors / Signals service - re-exports commonly needed helpers.
 */

const store = require('./store');
const engine = require('./engine');
const sweep = require('./sweep');
const intent = require('./intent');
const parseSchema = require('./parse-schema');

module.exports = {
  // store
  listMonitors: store.listMonitors,
  createMonitor: store.createMonitor,
  getMonitor: store.getMonitor,
  updateMonitor: store.updateMonitor,
  deleteMonitor: store.deleteMonitor,
  deleteMonitorsForSourceReceipt: store.deleteMonitorsForSourceReceipt,
  createAlert: store.createAlert,
  listAlerts: store.listAlerts,
  getUnreadAlertCount: store.getUnreadAlertCount,
  markAlertRead: store.markAlertRead,
  markAllAlertsRead: store.markAllAlertsRead,
  listReceiptsForBudgetCheck: store.listReceiptsForBudgetCheck,

  // engine
  budgetChips: engine.budgetChips,
  joinValues: engine.joinValues,
  effectiveDate: engine.effectiveDate,
  currentPeriodBounds: engine.currentPeriodBounds,
  matchesBudgetReceipt: engine.matchesBudgetReceipt,
  matchedAmountForReceipt: engine.matchedAmountForReceipt,
  budgetReceiptsInRange: engine.budgetReceiptsInRange,
  budgetPeriodReceipts: engine.budgetPeriodReceipts,
  isJudgedSignal: engine.isJudgedSignal,
  judgeSpec: engine.judgeSpec,
  judgeCandidates: engine.judgeCandidates,
  MANUAL_HASH: engine.MANUAL_HASH,
  RECEIPT_LEVEL_KEY: engine.RECEIPT_LEVEL_KEY,
  evaluateBudgetMonitor: engine.evaluateBudgetMonitor,
  evaluateDateMonitor: engine.evaluateDateMonitor,
  nextDueDate: engine.nextDueDate,
  describeMonitorStatus: engine.describeMonitorStatus,
  budgetScopeLabel: engine.budgetScopeLabel,
  detectReturnDeadline: engine.detectReturnDeadline,

  // spend / judge
  reviewStateFor: require('./spend').reviewStateFor,
  reviewedSpentFor: require('./spend').reviewedSpentFor,
  judgeNextBatch: require('./judge').judgeNextBatch,
  judgeSignalInBackground: require('./judge').judgeSignalInBackground,

  // resolve-once chip expansion (OpenAI only on save / first unresolved read)
  hasUnresolvedChips: require('./resolve-chips').hasUnresolvedChips,
  resolveBudgetConfig: require('./resolve-chips').resolveBudgetConfig,
  hydrateMissingLineItemEmbeddings: require('./semantic-budget').hydrateMissingLineItemEmbeddings,

  // sweep
  sweepBudgetMonitors: sweep.sweepBudgetMonitors,
  sweepDateMonitors: sweep.sweepDateMonitors,
  sweepAllMonitors: sweep.sweepAllMonitors,
  sweepAllMonitorsForRead: sweep.sweepAllMonitorsForRead,
  maybeCreateReturnDeadlineMonitor: sweep.maybeCreateReturnDeadlineMonitor,
  runPostReceiptMonitorHooks: sweep.runPostReceiptMonitorHooks,

  // intent
  monitorToIntent: intent.monitorToIntent,
  buildMonitorInput: intent.buildMonitorInput,
  applyBudgetOverrides: intent.applyBudgetOverrides,
  applyDateOverrides: intent.applyDateOverrides,

  // parse-schema
  signalChipSchema: parseSchema.signalChipSchema,
  budgetIntentSchema: parseSchema.budgetIntentSchema,
  dateIntentSchema: parseSchema.dateIntentSchema,
  monitorIntentSchema: parseSchema.monitorIntentSchema,
  MONITOR_INTENT_PROMPT: parseSchema.MONITOR_INTENT_PROMPT,
};
