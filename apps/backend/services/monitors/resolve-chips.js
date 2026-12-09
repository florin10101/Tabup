/**
 * Signal keyword resolution (port of v0 lib/monitors/resolve-chips.ts).
 *
 * Keyword-only signals expand their keywords once at save / first read.
 * Judged signals (Track text and/or include/exclude chips) skip this step —
 * the model reads the three fields as written.
 */

const { z } = require('zod');
const { generateTrackedObject } = require('../ai-usage');
const { listReceiptsForBudgetCheck } = require('./store');
const { budgetChips, isJudgedSignal } = require('./engine');

const RESOLVER_MODEL = process.env.OPENAI_MODEL || 'gpt-6-luna';
const MAX_TERMS_PER_CHIP = 20;
const MAX_VOCAB_TAGS = 80;
const MAX_VOCAB_VENDORS = 40;

const resolutionSchema = z.object({
  chips: z.array(
    z.object({
      value: z.string().describe('The keyword exactly as given'),
      kind: z
        .enum(['literal', 'semantic'])
        .describe(
          "'literal' if it names one specific business or brand, 'semantic' if it is a concept or category",
        ),
      terms: z
        .array(z.string())
        .describe(
          'Lowercase words or short phrases that would appear in the vendor name, category, tags, or item names of receipts that belong under this keyword. Empty for literal keywords unless the business is commonly written another way.',
        ),
    }),
  ),
});

const SYSTEM_PROMPT = `You prepare keyword filters for a personal expense tracker. Each keyword scopes a spending signal ("how much did I spend on <keyword>"). Decide how each keyword should match the user's receipts.

Receipts have: a vendor name, a category, a list of tags, and line items with their own tags.

Each keyword is either "include" (spending to count) or "leave out" (spending to remove from the signal). Resolve leave-out keywords at exactly their own specificity and never broaden them, since anything they match is removed.

Classify each keyword:
- literal: it names one specific business or brand (e.g. "home depot", "starbucks"). Matching is against the vendor name only. Terms should only list other common spellings of that same business (e.g. "the home depot"), otherwise leave empty.
- semantic: it is a concept, category, product type, or activity (e.g. "travel", "groceries", "fish", "car"). Terms must list the related words that would show up on receipts a person would reasonably count under it.

For semantic keywords, think about everything a person would include:
- "travel" covers flights, airlines, hotels, lodging, rental cars, taxis, rideshare, trains, tolls, parking, and mileage (driving reimbursements are stored as receipts tagged "Mileage Entry" with vendor names shaped like "<address> to <address>").
- "transportation" and "car" and "gas" similarly cover mileage, fuel, tolls, parking, transit, and rideshare.
Include "mileage" whenever driving or vehicle use would reasonably count toward the keyword.

Match at the specificity the user asked for. This is the most important rule, and it applies to every topic (food, home, car, health, travel, hobbies, work, and anything else):
- Every keyword sits somewhere in a hierarchy from broad to narrow. Examples of the same idea in different domains: "home improvement" > "plumbing" > "kitchen sink"; "groceries" > "dairy" > "eggs"; "car" > "maintenance" > "oil change"; "travel" > "flights" > "checked bag". Terms may stay at the keyword's own level or go DOWN to narrower members, but NEVER UP to a broader parent or SIDEWAYS to a sibling.
- A specific item, product or job (e.g. "new sink", "eggs", "oil change", "ribeye", "running shoes") is still semantic, but its terms may only be other names, forms, brands, or spellings of that exact thing (e.g. "new sink" → "sink", "kitchen sink", "bathroom sink", "vanity sink"; "eggs" → "egg", "dozen eggs", "free range eggs"). Never add its parent category ("home repair", "plumbing", "groceries", "dairy", "car maintenance") or sibling items ("faucet", "toilet", "milk", "tire rotation"). Tracking one specific thing must not count spending on a different thing in the same category.
- A broad category (e.g. "home repair", "groceries", "car maintenance", "fitness", "pet care") should list the specific members a person would count under it, including the specific items themselves (e.g. "home repair" → plumbing, electrical, hardware, lumber, paint, tools, sink, faucet, contractor, handyman, repair; "pet care" → vet, pet food, grooming, litter, treats, toys). Be generous and think of what is actually sold or billed.
- A mid-level keyword (e.g. "plumbing", "dairy", "tires") covers exactly its own members and nothing outside them.
- Do not treat a one-off purchase and the general category as the same thing: "new sink" is only that purchase, while "home repair" is the whole category that happens to include it.
- If unsure how specific the user meant, trust the literal wording: a single concrete noun or job means just that thing.

Rules for terms:
- Prefer words that exactly match the tags and vendor names in the user's vocabulary below, but only when they are the same as or narrower than the keyword. A broader tag in the vocabulary (e.g. "fish" for the keyword "salmon") must NOT be used.
- Use single words or short phrases, lowercase, singular form.
- Do not add generic words that would match unrelated spending (e.g. "other", "store", "service", "purchase").
- Do not repeat the keyword itself.
- At most ${MAX_TERMS_PER_CHIP} terms.`;

function topByFrequency(values, limit) {
  const counts = new Map();
  for (const value of values) {
    const key = String(value || '').trim();
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([key]) => key);
}

function cleanTerms(terms, value) {
  const own = String(value || '')
    .trim()
    .toLowerCase();
  const seen = new Set();
  for (const raw of terms || []) {
    const term = String(raw || '')
      .trim()
      .toLowerCase();
    if (term && term !== own && term.length <= 40) seen.add(term);
  }
  return [...seen].slice(0, MAX_TERMS_PER_CHIP);
}

/**
 * Tag and group chips match exactly, so only keyword chips ever need the model.
 * Chips resolved by the earlier scope-based resolver carry a `scope` and are
 * resolved once more so they pick up the broader member terms.
 */
function needsResolution(chip) {
  if (!chip.value?.trim() || chip.kind === 'tag' || chip.kind === 'group') return false;
  return !chip.resolved || chip.scope !== undefined;
}

function hasUnresolvedChips(config) {
  if (isJudgedSignal(config)) return false;
  return budgetChips(config).some(needsResolution);
}

/**
 * Returns the config with every unresolved chip classified and expanded.
 * Never throws: if the model call fails, chips are returned as-is.
 * Judged signals skip resolution entirely.
 */
async function resolveBudgetConfig(userId, config, knownReceipts) {
  if (isJudgedSignal(config)) return config;

  const chips = budgetChips(config);
  const pending = chips.filter(needsResolution);
  if (pending.length === 0) return { ...config, matchValues: chips };

  if (!process.env.OPENAI_API_KEY) {
    console.warn('[signals] OPENAI_API_KEY missing - leaving chips unresolved');
    return { ...config, matchValues: chips };
  }

  try {
    const receipts = knownReceipts || (await listReceiptsForBudgetCheck(userId));
    const tags = topByFrequency(
      receipts.flatMap((r) => r.tags || []),
      MAX_VOCAB_TAGS,
    );
    const vendors = topByFrequency(
      receipts.map((r) => r.vendor_name || ''),
      MAX_VOCAB_VENDORS,
    );

    const { createOpenAI } = await import('@ai-sdk/openai');
    const openai = createOpenAI();

    const { object } = await generateTrackedObject({
      userId,
      feature: 'signal_setup',
      modelId: RESOLVER_MODEL,
      model: openai(RESOLVER_MODEL),
      schema: resolutionSchema,
      system: SYSTEM_PROMPT,
      prompt: `Keywords to resolve:\n${JSON.stringify(pending.map((c) => ({ value: c.value, role: c.exclude ? 'leave out' : 'include' })))}\n\nTags used on this user's receipts:\n${JSON.stringify(tags)}\n\nVendors on this user's receipts:\n${JSON.stringify(vendors)}`,
    });

    const byValue = new Map((object?.chips || []).map((c) => [c.value.trim().toLowerCase(), c]));
    const matchValues = chips.map((chip) => {
      if (!needsResolution(chip)) return chip;
      const result = byValue.get(chip.value.trim().toLowerCase());
      if (!result) return chip;
      const { scope: _scope, itemTerms: _itemTerms, avoid: _avoid, ...rest } = chip;
      return {
        ...rest,
        kind: result.kind,
        terms: cleanTerms(result.terms, chip.value),
        resolved: true,
      };
    });
    return { ...config, matchValues };
  } catch (error) {
    console.error('[signals] Failed to resolve keywords:', error);
    return { ...config, matchValues: chips };
  }
}

module.exports = {
  hasUnresolvedChips,
  resolveBudgetConfig,
};
