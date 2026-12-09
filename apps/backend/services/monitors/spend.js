/**
 * Reviewed spend
 *
 * One total for every budget signal. Judged signals use the model's decisions;
 * keyword-only signals use keyword matches. Anything the user removed is left out.
 */

const { listSignalMatches } = require('./matches-store');
const { isJudgedSignal, judgeCandidates, judgeSpec, keywordReviewedSpent, periodBoundsFor } = require('./engine');
const { judgedSpent, pendingReceipts } = require('./judge');

/**
 * The signal's total and how many receipts still wait for the model,
 * or null for non-budget signals and on failure.
 */
async function reviewStateFor(userId, monitor, receipts) {
  if (monitor.type !== 'budget') return null;
  const config = monitor.config;

  try {
    const { start, end } = periodBoundsFor(config);
    const stored = await listSignalMatches(userId, monitor.id);

    if (!isJudgedSignal(config)) {
      return { spent: keywordReviewedSpent(config, receipts, start, end, stored), pending: 0 };
    }
    const pending = pendingReceipts(judgeSpec(config), judgeCandidates(config, receipts, start, end), stored).length;
    return { spent: judgedSpent(config, receipts, start, end, stored), pending };
  } catch (error) {
    console.error('[signals] reviewed spend failed:', error);
    return null;
  }
}

async function reviewedSpentFor(userId, monitor, receipts) {
  return (await reviewStateFor(userId, monitor, receipts))?.spent ?? null;
}

module.exports = { reviewStateFor, reviewedSpentFor };
