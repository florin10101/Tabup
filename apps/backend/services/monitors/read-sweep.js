/** Read-path sweeps (list endpoints) run at most once a minute per user. */
const READ_SWEEP_INTERVAL_MS = 60 * 1000;

function shouldSkipReadSweep(lastSweptAt, now = Date.now()) {
  const last = typeof lastSweptAt === 'number' ? lastSweptAt : Date.parse(lastSweptAt || '');
  if (!Number.isFinite(last)) return false;
  return now - last < READ_SWEEP_INTERVAL_MS;
}

module.exports = {
  READ_SWEEP_INTERVAL_MS,
  shouldSkipReadSweep,
};
