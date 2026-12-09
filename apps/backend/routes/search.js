const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { matchReceiptIds, matchMonitorIds } = require('../services/search/llm-match');
const { consumeUsage } = require('../services/billing/entitlements');

const router = express.Router();

/**
 * POST /api/search - LLM search over receipts or monitors.
 * Body: { query: string, scope: "receipts" | "monitors" }
 *
 * Sends a compact catalog of the user's rows to GPT-6-Luna with the query and
 * returns matching ids (semantic/related concepts included - no embeddings).
 */
router.post('/', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const { query, scope } = req.body || {};

    if (!query?.trim() || (scope !== 'receipts' && scope !== 'monitors')) {
      return res.json({ ids: [] });
    }

    const usage = await consumeUsage(uid, 'semantic_search');
    if (!usage.allowed) return res.status(402).json(usage.payload);

    try {
      const ids =
        scope === 'receipts' ? await matchReceiptIds(uid, query) : await matchMonitorIds(uid, query);
      return res.json({ ids });
    } catch (error) {
      await usage.release();
      throw error;
    }
  } catch (error) {
    console.error('[search] query failed:', error);
    return res.json({ ids: [] });
  }
});

/**
 * POST /api/search/backfill - no-op.
 * Kept so older clients that still call embedding backfill do not 404.
 */
router.post('/backfill', requireAuth, async (_req, res) => {
  return res.json({ processed: 0, remaining: 0, deprecated: true });
});

module.exports = router;
