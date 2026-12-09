/**
 * GPT-6-Luna matching for Search / Signals / Assistant.
 *
 * Replaces text-embedding-3-small + cosine similarity: compact receipt (or
 * monitor) rows are sent with the query in one generateObject call, and the
 * model returns matching ids (and optional matched amounts for budget Signals).
 */

const { z } = require('zod');
const { db } = require('../../config/firebase');
const { isMileageReceipt } = require('../../utils/line-items');

const CHAT_MODEL = process.env.OPENAI_MODEL || 'gpt-6-luna';
const MAX_ROWS = Number(process.env.LLM_MATCH_MAX_ROWS || 2000);
const MAX_LINE_ITEMS = 12;

function chatModelId() {
  return process.env.OPENAI_MODEL || process.env.OPENAI_ASSISTANT_MODEL || CHAT_MODEL;
}

function compactLineItem(item) {
  if (!item || item.isDiscount) return null;
  const name = String(item.name || '').trim();
  if (!name) return null;
  const tags = Array.isArray(item.categoryTags)
    ? item.categoryTags.filter(Boolean).slice(0, 3).join('/')
    : '';
  const total = item.total != null ? Number(item.total) : null;
  const parts = [name];
  if (total != null && Number.isFinite(total)) parts.push(`$${Math.abs(total).toFixed(2)}`);
  if (tags) parts.push(tags);
  return parts.join(' ');
}

/** One-line receipt summary for the LLM catalog. */
function compactReceipt(receipt) {
  if (!receipt?.id) return null;
  const date = String(receipt.receipt_date || receipt.created_at || '').slice(0, 10) || '?';
  const vendor = String(receipt.vendor_name || 'Unknown').replace(/\|/g, '/');
  const rawTotal = Number(receipt.total_amount);
  const total = Number.isFinite(rawTotal) ? `$${rawTotal.toFixed(2)}` : '?';
  const tags = Array.isArray(receipt.tags)
    ? receipt.tags.filter(Boolean).slice(0, 6).join(',')
    : '';
  const items = (Array.isArray(receipt.line_items) ? receipt.line_items : [])
    .map(compactLineItem)
    .filter(Boolean)
    .slice(0, MAX_LINE_ITEMS);
  const notes = String(receipt.notes || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  const mileage = isMileageReceipt(receipt) ? 'mileage/travel' : '';
  const receiptType = (receipt.receipt_type ?? 'expense') === 'return' ? 'return' : 'expense';
  const bits = [`id=${receipt.id}`, date, vendor, total, `type=${receiptType}`];
  if (tags) bits.push(`tags=${tags}`);
  if (mileage) bits.push(mileage);
  if (notes) bits.push(`notes=${notes}`);
  if (items.length) bits.push(`items=${items.join('; ')}`);
  return bits.join(' | ');
}

function compactMonitor(monitor) {
  if (!monitor?.id) return null;
  const config = monitor.config || {};
  const chips = Array.isArray(config.matchValues)
    ? config.matchValues
        .map((v) => (typeof v === 'string' ? v : v?.value))
        .filter(Boolean)
        .join(',')
    : '';
  const bits = [
    `id=${monitor.id}`,
    monitor.type || '?',
    String(monitor.name || '').replace(/\|/g, '/'),
    monitor.status || '',
  ];
  if (chips) bits.push(`scope=${chips}`);
  if (config.amount != null) bits.push(`$${config.amount}`);
  if (config.period) bits.push(String(config.period));
  if (config.dueDate) bits.push(`due=${config.dueDate}`);
  if (config.vendorName) bits.push(`vendor=${config.vendorName}`);
  return bits.join(' | ');
}

async function loadUserReceipts(userId, limit = MAX_ROWS) {
  const snapshot = await db.collection('receipts').where('user_id', '==', userId).limit(limit).get();
  const rows = [];
  const { isReceiptDeleted } = require('../../utils/receipt-trash');
  snapshot.forEach((doc) => {
    const data = doc.data() || {};
    if (isReceiptDeleted(data)) return;
    if (data.duplicate_status === 'duplicate' || data.processing_status === 'failed') return;
    rows.push({ id: doc.id, ...data });
  });
  return rows;
}

async function loadUserMonitors(userId, limit = MAX_ROWS) {
  const snapshot = await db.collection('monitors').where('user_id', '==', userId).limit(limit).get();
  const rows = [];
  snapshot.forEach((doc) => {
    rows.push({ id: doc.id, ...doc.data() });
  });
  return rows;
}

function searchPromptForKind(kind) {
  if (kind === 'monitors') {
    return `You are the search engine for an expense tracking app's Signals tab. Signals are budget alerts and date reminders. Each row is: id | name • type • keywords • period • amount • other details.

Given a search query, return the IDs of the signals the user is looking for.
- Match on meaning, not just spelling: "food" matches a groceries or restaurants budget, "travel" matches airline, hotel or mileage budgets, "subscriptions" matches recurring reminders.
- Match at the query's specificity, for any topic: a specific query ("new sink") matches only signals about that exact thing, while a broad query ("home repair") also matches signals about the specific items inside it (sinks, plumbing, hardware). A signal for one specific item does not match a query for a different item in the same category.
- A signal matches if its name or keywords fall under the query's concept, or if the query names its vendor, period or amount.
- Return only IDs from the list. Do not invent IDs. Order by relevance.
- If nothing is a reasonable match, return an empty list.`;
  }

  return `You are the search engine for an expense tracking app. Each row is a receipt: id | vendor • category • tags • notes • line item names • amount • date • type.

Given a search query, return the IDs of the receipts the user is looking for.
- Match on meaning, not just spelling. The query can be a vendor, a product, a concept or a category ("groceries", "office supplies", "travel", "paint"). Check line item names, tags and notes as well as the vendor.
- Infer categories the way a person would. Supermarkets and food shops count as groceries, hotels, airlines, rideshare, tolls and parking count as travel, hardware stores sell tools and building supplies.
- Mileage reimbursements count as travel, transportation, car and gas. They are tagged "Mileage Entry" and have vendor names shaped like "<address> to <address>".
- If the query contains an amount, date or month, match receipts with that amount, date or month.
- Match at the specificity of the query, for any topic. A specific product or job ("new sink", "eggs", "oil change") only matches receipts with that thing, not other items in its category. A broad category ("home repair", "groceries", "car maintenance") matches every member of it.
- Prefer precision: leave out receipts that are only vaguely related. But do include every receipt that clearly fits.
- Return only IDs from the list. Do not invent IDs. Order by relevance.
- If nothing is a reasonable match, return an empty list.`;
}

async function getOpenAI() {
  const { createOpenAI } = await import('@ai-sdk/openai');
  return createOpenAI();
}

/**
 * Ask the chat model which catalog ids match a free-text query.
 * @returns {Promise<string[]>}
 */
async function matchIdsWithLlm({ userId, query, catalogLines, kind }) {
  const trimmed = String(query || '').trim();
  if (!trimmed || catalogLines.length === 0) return [];
  if (!process.env.OPENAI_API_KEY) {
    console.warn('[llm-match] OPENAI_API_KEY missing - returning no matches');
    return [];
  }

  const { generateTrackedObject } = require('../ai-usage');
  const openai = await getOpenAI();
  const schema = z.object({
    ids: z
      .array(z.string())
      .describe(
        'IDs of the rows that match the query, most relevant first. Empty if nothing matches.'
      ),
  });

  const prompt = `${searchPromptForKind(kind)}

Query: ${JSON.stringify(trimmed)}

Rows:
${catalogLines.join('\n')}`;

  try {
    const { object } = await generateTrackedObject({
      userId,
      feature: kind === 'monitors' ? 'signal_search' : 'receipt_search',
      modelId: chatModelId(),
      model: openai(chatModelId()),
      schema,
      prompt,
    });
    const allowed = new Set(
      catalogLines
        .map((line) => {
          const match = /^id=([^\s|]+)/.exec(line);
          return match ? match[1] : null;
        })
        .filter(Boolean)
    );
    return (object.ids || []).filter((id) => allowed.has(id));
  } catch (error) {
    console.error('[llm-match] matchIdsWithLlm failed:', error);
    return [];
  }
}

async function matchReceiptIds(userId, query, receipts = null) {
  const rows = receipts || (await loadUserReceipts(userId));
  const catalogLines = rows.map(compactReceipt).filter(Boolean);
  return matchIdsWithLlm({ userId, query, catalogLines, kind: 'receipts' });
}

async function matchMonitorIds(userId, query, monitors = null) {
  const rows = monitors || (await loadUserMonitors(userId));
  const catalogLines = rows.map(compactMonitor).filter(Boolean);
  return matchIdsWithLlm({ userId, query, catalogLines, kind: 'monitors' });
}

module.exports = {
  CHAT_MODEL,
  MAX_ROWS,
  compactReceipt,
  compactMonitor,
  compactLineItem,
  loadUserReceipts,
  loadUserMonitors,
  matchIdsWithLlm,
  matchReceiptIds,
  matchMonitorIds,
};
