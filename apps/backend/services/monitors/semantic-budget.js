/**
 * Semantic matching helpers for budget Signals.
 *
 * Live GPT matching on every sweep/list was removed - matching is now
 * deterministic via resolve-chips terms (see resolve-chips.js + engine.js),
 * same as v0. These exports remain as no-ops / thin helpers so older callers
 * do not break.
 */

/** Local chip reader - avoid requiring engine.js (circular). */
function semanticChipValues(config) {
  const raw = config?.matchValues;
  if (!Array.isArray(raw) || raw.length === 0) return [];
  if (typeof raw[0] === 'string') {
    if (config.matchType === 'vendor') return [];
    return raw.map((v) => String(v || '').trim().toLowerCase()).filter(Boolean);
  }
  return raw
    .filter((c) => c && c.kind === 'semantic')
    .map((c) => String(c.value || '').trim().toLowerCase())
    .filter(Boolean);
}

/**
 * @deprecated Live LLM budget matching removed. Always returns null so the
 * engine uses resolved chip terms / keyword matching.
 */
async function prepareSemanticBudgetContext() {
  return null;
}

/** No-op - embeddings removed; kept so callers do not break. */
async function hydrateMissingLineItemEmbeddings(receipts) {
  return receipts;
}

module.exports = {
  semanticChipValues,
  prepareSemanticBudgetContext,
  hydrateMissingLineItemEmbeddings,
};
