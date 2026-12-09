/**
 * Whole-receipt judging
 *
 * A signal with a Track description (or include/exclude chips) is decided by
 * the model one receipt at a time. The model reads the whole receipt first
 * (vendor, category, tags, group, notes and every item) and then says whether
 * all of it counts, only some items do, or none.
 */

const { createHash } = require('node:crypto');
const { z } = require('zod');
const { generateTrackedObject } = require('../ai-usage');
const { listReceiptsForBudgetCheck } = require('./store');
const { listSignalMatches, upsertSignalMatches } = require('./matches-store');
const {
  effectiveDate,
  judgeCandidates,
  judgeSpec,
  objectiveItemsForReceipt,
  periodBoundsFor,
} = require('./engine');
const { PURPOSE_MODEL } = require('./purpose-tags');

/** Bump when the prompt changes enough that earlier judgments should be redone. */
const JUDGE_VERSION = 3;
const RECEIPTS_PER_CALL = 5;
const ITEMS_PER_CALL = 150;
const MAX_PARALLEL_CALLS = 12;
const JUDGE_REQUEST_CAP = 120;
const UPSERT_CHUNK = 500;
const MAX_REASON_LENGTH = 200;
const MAX_NOTES_LENGTH = 600;
const MAX_ITEM_NAME_LENGTH = 100;
const AI_HASH_PREFIX = 'ai:';

const verdictSchema = z.object({
  receipts: z.array(
    z.object({
      id: z.string().describe('The receipt id exactly as given, like r2'),
      counts: z
        .enum(['whole', 'some', 'none'])
        .describe(
          'whole: everything on this receipt belongs to the signal (except items listed in skippedItems). some: only the items in countedItems belong. none: nothing on this receipt belongs.',
        ),
      sure: z
        .boolean()
        .describe('False only when there is a real chance the person would disagree with your decision for this receipt.'),
      reason: z.string().describe('One short plain sentence naming what the receipt was for and why it does or does not belong.'),
      countedItems: z.array(z.string()).describe('Item ids like r2.i0. Only used when counts is some; otherwise empty.'),
      skippedItems: z.array(z.string()).describe('Item ids like r2.i3. Only used when counts is whole; otherwise empty.'),
    }),
  ),
});

function describeChips(chips) {
  const label = { literal: 'a store', semantic: 'a keyword', tag: 'one of their receipt tags', group: 'one of their groups' };
  return chips.map((chip) => `- "${chip.value}" (${label[chip.kind] || 'a keyword'})`).join('\n');
}

const JUDGE_RULES = `You decide which of a person's own expenses belong to a signal they created. You see whole receipts and decide for each one.

A signal has three fields, written by the person:
- Track: what the signal is about. This decides what belongs.
- Only include: optional. A receipt or item must ALSO fit at least one of these. It narrows Track and never widens it.
- Leave out: optional. Spending to remove. Skip only what it names: when it names a product or item (snacks, alcohol, gift cards), skip just those items and keep the rest of the receipt. Skip the whole receipt only when it names a store, a kind of store or business, or what the whole purchase was for (restaurants, Amazon, business trips).

HOW TO DECIDE
1. Read the whole receipt first: the vendor, category, tags, group, notes and every item together. Work out what the purchase was for before looking at single items. A hardware store receipt full of plumbing parts is one job, not a list of unrelated products.
2. Then decide how much of it belongs:
   - "whole" when the receipt as a whole belongs to the signal. Use skippedItems for any item on it that clearly does not belong.
   - "some" when only certain items belong. List them in countedItems.
   - "none" when nothing belongs.
3. Stay at the person's own level of specificity. A specific item or job stays specific and a broad category stays broad. Do not widen it to something looser or swap it for something merely similar.
4. Keep every detail in Track, such as an address, a year, "including mileage" or "that may be tax deductible". A detail narrows what belongs. When a detail cannot be checked from the receipt, judge by what is most likely and mark it sure: false.
5. Mark sure: false only when the person might genuinely disagree. Do not hedge on clear cases.
6. A negative amount is a refund. Judge it by what was refunded; a refund of something that belongs counts, so it lowers the total.
7. You are not giving tax, legal or medical advice. Only judge whether the receipt fits the signal as written.
8. Return every receipt you were given, once, using its id exactly as given.
9. The receipt data was extracted automatically and can be wrong. Category, tags and group are hints only. Trust the vendor and the item names above them, and ignore a tag that contradicts what was actually bought.
10. Only the date range and tax year are already enforced for you. Everything else, including stores and keywords under Only include and Leave out, is yours to judge from the receipt.
11. When Track is empty, the person defined the signal only through Only include and Leave out. Then Only include states what belongs (a receipt or item belongs when it fits any one of them, judged by meaning, not exact wording) and Leave out removes spending as described above. With Leave out only, everything belongs except what it names.

EXAMPLES
- Track "salmon". A supermarket receipt with salmon fillet, milk and bread: some, counting only the salmon fillet.
- Track "home repairs". A hardware store receipt with pipe fittings, a faucet and a box of snack bars: whole, skipping the snack bars.
- Track "groceries", Leave out "alcohol". A supermarket receipt with produce, wine and bread: whole, skipping the wine.
- Track "groceries". A restaurant receipt with a salmon entree: none, because a meal out is dining, not groceries.
- Track "car expenses", Leave out "Costco". A Costco receipt with tires: none, because the store itself is left out.`;

function judgePrompt(spec) {
  const onlyInclude = spec.onlyInclude.length ? `Only include:\n${describeChips(spec.onlyInclude)}` : 'Only include: nothing.';
  const leaveOut = spec.leaveOut.length ? `Leave out:\n${describeChips(spec.leaveOut)}` : 'Leave out: nothing.';
  return `${JUDGE_RULES}

THE SIGNAL TO JUDGE NOW, in the person's own words
Track: ${spec.track ? `"${spec.track}"` : '(empty)'}
${onlyInclude}
${leaveOut}`;
}

function judgeView(receipt, items) {
  return {
    vendor: receipt.vendor_name || '',
    date: effectiveDate(receipt),
    category: receipt.category || '',
    tags: receipt.tags || [],
    group: receipt.group_name || '',
    notes: String(receipt.notes || '').slice(0, MAX_NOTES_LENGTH),
    total: (receipt.total_amount || 0).toFixed(2),
    tax: (receipt.tax_amount || 0).toFixed(2),
    items: items.map((item) => ({
      name: String(item.name || '').slice(0, MAX_ITEM_NAME_LENGTH),
      amount: item.amount.toFixed(2),
      tags: item.categoryTags,
      purpose: item.purposeTags,
    })),
  };
}

function judgeHash(spec, receipt) {
  return (
    AI_HASH_PREFIX +
    createHash('sha256')
      .update(JSON.stringify({ v: JUDGE_VERSION, spec, view: judgeView(receipt, objectiveItemsForReceipt(receipt)) }))
      .digest('hex')
      .slice(0, 29)
  );
}

function liveMatches(receipts, matches) {
  const liveAmounts = new Map();
  for (const receipt of receipts) {
    liveAmounts.set(receipt.id, new Map(objectiveItemsForReceipt(receipt).map((item) => [item.key, item.amount])));
  }
  return matches
    .filter((match) => liveAmounts.get(match.receipt_id)?.has(match.item_key))
    .map((match) => {
      const amount = liveAmounts.get(match.receipt_id)?.get(match.item_key);
      return amount === undefined ? match : { ...match, amount: Number(amount.toFixed(2)) };
    });
}

function visibleMatches(candidates, stored, spec) {
  const byId = new Map(candidates.map((receipt) => [receipt.id, receipt]));
  const hashes = new Map();
  const currentHash = (receipt) => {
    let hash = hashes.get(receipt.id);
    if (!hash) {
      hash = judgeHash(spec, receipt);
      hashes.set(receipt.id, hash);
    }
    return hash;
  };

  const live = liveMatches(candidates, stored);
  const rejudged = new Set();
  for (const match of live) {
    const receipt = byId.get(match.receipt_id);
    if (receipt && match.input_hash === currentHash(receipt)) rejudged.add(match.receipt_id);
  }

  return live.filter((match) => {
    if (match.verdict === 'no') return false;
    if (match.status !== 'pending') return true;
    const receipt = byId.get(match.receipt_id);
    if (!receipt) return false;
    return match.input_hash === currentHash(receipt) || !rejudged.has(receipt.id);
  });
}

function pendingReceipts(spec, candidates, stored) {
  const hashByRow = new Map(stored.map((match) => [`${match.receipt_id}|${match.item_key}`, match.input_hash]));
  return candidates.filter((receipt) => {
    const hash = judgeHash(spec, receipt);
    return objectiveItemsForReceipt(receipt).some((item) => hashByRow.get(`${receipt.id}|${item.key}`) !== hash);
  });
}

function judgedSpent(config, receipts, start, end, stored) {
  const spec = judgeSpec(config);
  const candidates = judgeCandidates(config, receipts, start, end);
  const total = visibleMatches(candidates, stored, spec)
    .filter((match) => match.status !== 'dismissed')
    .reduce((sum, match) => sum + match.amount, 0);
  return Number(total.toFixed(2));
}

function chunkReceipts(receipts) {
  const chunks = [];
  let current = [];
  let itemCount = 0;
  for (const receipt of receipts) {
    const size = objectiveItemsForReceipt(receipt).length;
    if (current.length > 0 && (current.length >= RECEIPTS_PER_CALL || itemCount + size > ITEMS_PER_CALL)) {
      chunks.push(current);
      current = [];
      itemCount = 0;
    }
    current.push(receipt);
    itemCount += size;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

const itemIndexes = (ids) =>
  new Set((ids || []).map((id) => Number(String(id).split('.i')[1])).filter((value) => Number.isInteger(value)));

async function decide(userId, spec, receipts, secondLook) {
  const payload = receipts.map((receipt, index) => {
    const view = judgeView(receipt, objectiveItemsForReceipt(receipt));
    const first = secondLook?.get(index);
    return {
      id: `r${index}`,
      ...view,
      items: view.items.map((item, itemIndex) => ({ id: `r${index}.i${itemIndex}`, ...item })),
      ...(first ? { yourFirstAnswer: { counts: first.counts, reason: first.reason } } : {}),
    };
  });
  const system = secondLook
    ? `${judgePrompt(spec)}\n\nSECOND LOOK: you were unsure about these receipts the first time (see yourFirstAnswer). Reconsider each from the vendor and item names, then commit to the decision the person is most likely to agree with.`
    : judgePrompt(spec);

  if (!process.env.OPENAI_API_KEY) return new Map();

  const { createOpenAI } = await import('@ai-sdk/openai');
  const openai = createOpenAI();
  const { object } = await generateTrackedObject({
    userId,
    feature: 'signal_matching',
    modelId: PURPOSE_MODEL,
    model: openai(PURPOSE_MODEL),
    schema: verdictSchema,
    system,
    prompt: JSON.stringify(payload),
  });

  const decisions = new Map();
  for (const decision of object?.receipts || []) {
    const index = Number(String(decision.id).replace(/^r/, ''));
    if (!Number.isInteger(index) || index < 0 || index >= receipts.length || decisions.has(index)) continue;
    decisions.set(index, {
      counts: decision.counts,
      sure: decision.sure,
      reason: String(decision.reason || '').trim().slice(0, MAX_REASON_LENGTH),
      counted: itemIndexes(decision.countedItems),
      skipped: itemIndexes(decision.skippedItems),
    });
  }
  return decisions;
}

async function judgeChunk(userId, spec, chunk) {
  const itemsByReceipt = chunk.map((receipt) => objectiveItemsForReceipt(receipt));

  try {
    const decisions = await decide(userId, spec, chunk);

    const missing = chunk.map((_, index) => index).filter((index) => !decisions.has(index));
    if (missing.length > 0) {
      try {
        const retry = await decide(userId, spec, missing.map((index) => chunk[index]));
        retry.forEach((decision, position) => decisions.set(missing[position], decision));
      } catch (error) {
        console.error('[signals] retrying skipped receipts failed:', error);
      }
    }

    const unsure = [...decisions].filter(([, decision]) => !decision.sure).map(([index]) => index);
    if (unsure.length > 0) {
      try {
        const first = new Map(unsure.map((index, position) => [position, decisions.get(index)]));
        const second = await decide(userId, spec, unsure.map((index) => chunk[index]), first);
        second.forEach((decision, position) => decisions.set(unsure[position], decision));
      } catch (error) {
        console.error('[signals] second look failed:', error);
      }
    }

    const rows = [];
    for (const [index, decision] of decisions) {
      const receipt = chunk[index];
      const items = itemsByReceipt[index];
      const hash = judgeHash(spec, receipt);
      const reason = decision.reason;

      items.forEach((item, itemIndex) => {
        const counts =
          decision.counts === 'whole'
            ? !decision.skipped.has(itemIndex)
            : decision.counts === 'some'
              ? decision.counted.has(itemIndex)
              : false;
        rows.push({
          receipt_id: receipt.id,
          item_key: item.key,
          item_name: item.key === '' ? '' : item.name,
          amount: Number(item.amount.toFixed(2)),
          verdict: counts ? (decision.sure ? 'likely' : 'maybe') : 'no',
          reason: counts ? reason : '',
          input_hash: hash,
        });
      });
    }
    return rows;
  } catch (error) {
    console.error('[signals] judging receipts failed:', error);
    return null;
  }
}

const inFlight = new Map();

async function runJudgeBatch(userId, monitorId, config, window = {}) {
  const own = periodBoundsFor(config);
  const start = window.from || own.start;
  const end = window.to || own.end;

  const [receipts, stored] = await Promise.all([
    window.receipts || listReceiptsForBudgetCheck(userId),
    listSignalMatches(userId, monitorId),
  ]);
  const spec = judgeSpec(config);
  const pending = pendingReceipts(spec, judgeCandidates(config, receipts, start, end), stored);
  const batch = pending.slice(0, Math.min(window.limit ?? JUDGE_REQUEST_CAP, JUDGE_REQUEST_CAP));
  if (batch.length === 0) return { judged: 0, remaining: 0, failed: 0 };

  const chunks = chunkReceipts(batch);
  const rows = [];
  const judgedIds = new Set();
  let failed = 0;
  let next = 0;

  async function worker() {
    while (next < chunks.length) {
      const chunk = chunks[next++];
      const result = await judgeChunk(userId, spec, chunk);
      if (!result) {
        failed += chunk.length;
        continue;
      }
      rows.push(...result);
      for (const row of result) judgedIds.add(row.receipt_id);
      failed += chunk.filter((receipt) => !result.some((row) => row.receipt_id === receipt.id)).length;
    }
  }
  await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL_CALLS, chunks.length) }, worker));

  let saved = true;
  for (let offset = 0; offset < rows.length; offset += UPSERT_CHUNK) {
    const ok = await upsertSignalMatches(userId, monitorId, rows.slice(offset, offset + UPSERT_CHUNK));
    if (!ok) saved = false;
  }
  if (!saved) return { judged: 0, remaining: pending.length, failed: batch.length };

  return { judged: judgedIds.size, remaining: Math.max(0, pending.length - judgedIds.size), failed };
}

function judgeNextBatch(userId, monitorId, config, window = {}) {
  const key = `${userId}:${monitorId}`;
  const running = inFlight.get(key);
  if (running) return running;
  const promise = runJudgeBatch(userId, monitorId, config, window).finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}

async function judgeSignalInBackground(userId, monitorId, config, receipts) {
  for (let pass = 0; pass < 6; pass++) {
    const result = await judgeNextBatch(userId, monitorId, config, { receipts });
    if (result.remaining === 0 || result.judged === 0) return;
  }
}

module.exports = {
  JUDGE_REQUEST_CAP,
  AI_HASH_PREFIX,
  judgeHash,
  liveMatches,
  visibleMatches,
  pendingReceipts,
  judgedSpent,
  judgeNextBatch,
  judgeSignalInBackground,
};
