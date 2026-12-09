/**
 * Read / analysis tools for the receipt assistant (ported from v0).
 */

const { tool } = require('ai');
const { generateTrackedText } = require('../ai-usage');
const { z } = require('zod');
const {
  MAX_RESULT_ROWS,
  MAX_DISPLAY_ROWS,
  effectiveDate,
  toCompactReceipt,
  toDetailedReceipt,
} = require('./receipt-store');
const { loadReceiptBuffer } = require('../process-receipt');
const { resolveReceiptMediaType } = require('../../utils/receipt-media');

const CHAT_MODEL = process.env.OPENAI_MODEL || 'gpt-6-luna';
const MAX_EXPORT_ROWS = 5000;

const filterSchema = z.object({
  query: z
    .string()
    .nullable()
    .describe(
      "Free-text search across vendor name, notes, tags and individual line item names. Use short keywords ('paint', 'behr eggshell'). Any keyword matching is enough, so prefer fewer, broader words."
    ),
  dateFrom: z.string().nullable().describe('Inclusive start date in YYYY-MM-DD format'),
  dateTo: z.string().nullable().describe('Inclusive end date in YYYY-MM-DD format'),
  tags: z
    .array(z.string())
    .nullable()
    .describe('Only include receipts carrying any of these tags (substring, case-insensitive)'),
  vendors: z
    .array(z.string())
    .nullable()
    .describe('Only include receipts from any of these vendors (substring, case-insensitive)'),
  minAmount: z.number().nullable().describe('Minimum absolute receipt total in dollars'),
  maxAmount: z.number().nullable().describe('Maximum absolute receipt total in dollars'),
  group: z.string().nullable().describe('Only include receipts in this group/project name'),
  receiptType: z
    .enum(['expense', 'return', 'all'])
    .nullable()
    .describe("Defaults to 'expense'. Use 'all' to include returns/refunds alongside purchases."),
  matchMode: z
    .enum(['all', 'any'])
    .nullable()
    .describe(
      "How query, tags and vendors combine. 'all' (default) requires every one to match. Use 'any' to define a category in ONE call, e.g. groceries = tags ['Groceries'] OR vendors ['Kroger','Trader Joe'] OR query 'grocery'. Date, amount, group and type filters always apply."
    ),
});

function toFilters(input) {
  return {
    matchMode: input.matchMode,
    query: input.query,
    dateFrom: input.dateFrom,
    dateTo: input.dateTo,
    tags: input.tags,
    vendors: input.vendors,
    minAmount: input.minAmount,
    maxAmount: input.maxAmount,
    group: input.group,
    receiptType: input.receiptType,
  };
}

function round(value) {
  return Number(value.toFixed(2));
}

function monthKey(date) {
  return date ? date.slice(0, 7) : 'unknown';
}

/**
 * The comparison range for a period. A range inside one calendar month that
 * starts on the 1st ("this month", "October") maps to the same days of the
 * previous month; anything else maps to the equal-length range just before it.
 */
function previousPeriod(dateFrom, dateTo) {
  const start = new Date(`${dateFrom}T00:00:00Z`);
  const end = new Date(`${dateTo}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return null;
  const toIso = (date) => date.toISOString().slice(0, 10);

  const sameMonth =
    start.getUTCFullYear() === end.getUTCFullYear() && start.getUTCMonth() === end.getUTCMonth();
  if (sameMonth && start.getUTCDate() === 1) {
    const prevStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1));
    const prevLastDay = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 0)
    ).getUTCDate();
    const monthLastDay = new Date(
      Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)
    ).getUTCDate();
    const endDay =
      end.getUTCDate() === monthLastDay ? prevLastDay : Math.min(end.getUTCDate(), prevLastDay);
    const prevEnd = new Date(Date.UTC(prevStart.getUTCFullYear(), prevStart.getUTCMonth(), endDay));
    return { dateFrom: toIso(prevStart), dateTo: toIso(prevEnd) };
  }

  const day = 86_400_000;
  const length = end.getTime() - start.getTime() + day;
  return {
    dateFrom: toIso(new Date(start.getTime() - length)),
    dateTo: toIso(new Date(start.getTime() - day)),
  };
}

function csvEscape(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildTransactionsCsv(rows, groupNames) {
  const headers = ['Date', 'Vendor', 'Amount', 'Type', 'Tags', 'Group', 'Items', 'Notes'];
  const lines = [headers.join(',')];

  for (const receipt of rows) {
    const compact = toCompactReceipt(receipt, groupNames);
    lines.push(
      [
        csvEscape(compact.date ?? ''),
        csvEscape(compact.vendor),
        csvEscape(compact.total.toFixed(2)),
        csvEscape(compact.type),
        csvEscape(compact.tags.join('; ')),
        csvEscape(compact.group ?? ''),
        csvEscape(compact.sampleItems.join('; ')),
        csvEscape(compact.notes ?? ''),
      ].join(',')
    );
  }

  return lines.join('\r\n');
}

async function getOpenAIModel() {
  const { createOpenAI } = await import('@ai-sdk/openai');
  const openai = createOpenAI();
  return openai(CHAT_MODEL);
}

function createReadTools({ store, userId }) {
  return {
    searchReceipts: tool({
      description:
        "Search the user's receipts. Matches on vendor, notes, tags AND individual line items, so use it to find what was actually purchased. Returns compact receipt rows plus the total across all matches. All amounts are what was actually paid, after discounts. Always call this (or summarizeSpend) before answering a question about receipts. If \"## Currently viewing\" already names the receipt, use that id instead of searching for it again.",
      inputSchema: filterSchema.extend({
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_RESULT_ROWS)
          .nullable()
          .describe(`Max rows to return, up to ${MAX_RESULT_ROWS}. Defaults to 20.`),
      }),
      execute: async ({ limit, ...filterInput }) => {
        const [matches, groupNames] = await Promise.all([
          store.search(toFilters(filterInput)),
          store.getGroupNames(),
        ]);

        const sorted = [...matches].sort((a, b) =>
          (effectiveDate(b) ?? '').localeCompare(effectiveDate(a) ?? '')
        );
        const cap = Math.min(limit ?? 20, MAX_RESULT_ROWS);
        const total = matches.reduce((sum, receipt) => sum + (receipt.total_amount ?? 0), 0);

        return {
          matchCount: matches.length,
          returned: Math.min(cap, sorted.length),
          truncated: sorted.length > cap,
          totalAcrossAllMatches: round(total),
          receipts: sorted.slice(0, cap).map((receipt) => toCompactReceipt(receipt, groupNames)),
        };
      },
    }),

    getReceiptDetails: tool({
      description:
        'Get the full saved record for specific receipts: every line item with quantity and price, subtotal, tax, tip and notes. Each item\'s `total` is BEFORE its own discounts; `netTotal` is what was actually paid, so use `netTotal` for any spend on an item. Use when the user asks what is on a receipt / what they bought, when "## Currently viewing" does not list enough item detail, or after searchReceipts when you need item-level detail. Prefer this over only calling showReceipts.',
      inputSchema: z.object({
        receiptIds: z
          .array(z.string())
          .min(1)
          .max(10)
          .describe('Receipt IDs from searchReceipts or the Currently viewing receipt id'),
      }),
      execute: async ({ receiptIds }) => {
        const [rows, groupNames] = await Promise.all([
          store.getByIds(receiptIds),
          store.getGroupNames(),
        ]);
        return {
          found: rows.length,
          missingIds: receiptIds.filter((id) => !rows.some((row) => row.id === id)),
          receipts: rows.map((receipt) => toDetailedReceipt(receipt, groupNames)),
        };
      },
    }),

    summarizeSpend: tool({
      description:
        'Compute exact spending totals for a filter in ONE call. Totals are net of discounts. Returns the total, count, average, breakdowns by vendor, tag and month, every matching receipt (compact), and optionally the same figures for the previous period with the change. It also renders the verifiable receipt table to the user automatically once you have answered - only the last summarizeSpend call in a turn is shown, so a corrected call must be the complete final filter. Do NOT call showReceipts afterwards. ALWAYS use this instead of adding amounts yourself - never do arithmetic in your head.',
      inputSchema: filterSchema.extend({
        compareToPreviousPeriod: z
          .boolean()
          .nullable()
          .describe(
            'When true (requires dateFrom and dateTo), also totals the same filter over the equal-length period immediately before and returns the change. Use this instead of a second summarizeSpend call.'
          ),
        title: z
          .string()
          .nullable()
          .describe("Short heading for the receipt table, e.g. 'Groceries, Oct 2026'"),
      }),
      execute: async ({ compareToPreviousPeriod, title, ...filterInput }) => {
        const filters = toFilters(filterInput);
        const previousRange =
          compareToPreviousPeriod && filters.dateFrom && filters.dateTo
            ? previousPeriod(filters.dateFrom, filters.dateTo)
            : null;

        const [matches, previousMatches, groupNames, groups] = await Promise.all([
          store.search(filters),
          previousRange ? store.search({ ...filters, ...previousRange }) : Promise.resolve(null),
          store.getGroupNames(),
          store.getGroups(),
        ]);

        const byVendor = new Map();
        const byTag = new Map();
        const byMonth = new Map();
        let total = 0;

        for (const receipt of matches) {
          const amount = receipt.total_amount ?? 0;
          total += amount;

          const vendor = receipt.vendor_name?.trim() || 'Unknown vendor';
          const vendorEntry = byVendor.get(vendor) ?? { total: 0, count: 0 };
          byVendor.set(vendor, {
            total: vendorEntry.total + amount,
            count: vendorEntry.count + 1,
          });

          const month = monthKey(effectiveDate(receipt));
          const monthEntry = byMonth.get(month) ?? { total: 0, count: 0 };
          byMonth.set(month, {
            total: monthEntry.total + amount,
            count: monthEntry.count + 1,
          });

          for (const rawTag of receipt.tags ?? []) {
            const tag = String(rawTag).trim();
            if (!tag) continue;
            const tagEntry = byTag.get(tag) ?? { total: 0, count: 0 };
            byTag.set(tag, { total: tagEntry.total + amount, count: tagEntry.count + 1 });
          }
        }

        const rank = (map) =>
          [...map.entries()]
            .sort((a, b) => Math.abs(b[1].total) - Math.abs(a[1].total))
            .slice(0, 12)
            .map(([name, value]) => ({ name, total: round(value.total), count: value.count }));

        const sorted = [...matches].sort((a, b) =>
          (effectiveDate(b) ?? '').localeCompare(effectiveDate(a) ?? '')
        );
        const groupColors = new Map(groups.map((group) => [group.id, group.color]));
        const previousTotal = previousMatches
          ? previousMatches.reduce((sum, receipt) => sum + (receipt.total_amount ?? 0), 0)
          : null;

        return {
          title: title ?? null,
          dateRange: { from: filters.dateFrom ?? null, to: filters.dateTo ?? null },
          previousPeriod:
            previousRange && previousMatches && previousTotal !== null
              ? {
                  from: previousRange.dateFrom,
                  to: previousRange.dateTo,
                  total: round(previousTotal),
                  receiptCount: previousMatches.length,
                  changeAmount: round(total - previousTotal),
                  changePercent:
                    previousTotal !== 0
                      ? round(((total - previousTotal) / Math.abs(previousTotal)) * 100)
                      : null,
                }
              : null,
          // Rendered by the client as the receipt table; stripped from the
          // model's view in toModelOutput / history sanitize to keep prompts small.
          display: sorted.slice(0, MAX_DISPLAY_ROWS).map((receipt) => ({
            ...toCompactReceipt(receipt, groupNames),
            filePath: receipt.image_pathname,
            thumbnailUrl: receipt.thumbnail_url || null,
            groupColor: receipt.group_id ? groupColors.get(receipt.group_id) ?? null : null,
          })),
          receipts: sorted.slice(0, MAX_RESULT_ROWS).map((receipt) => {
            const compact = toCompactReceipt(receipt, groupNames);
            return {
              id: compact.id,
              vendor: compact.vendor,
              date: compact.date,
              total: compact.total,
              tags: compact.tags,
            };
          }),
          receiptsTruncated: sorted.length > MAX_RESULT_ROWS,
          total: round(total),
          receiptCount: matches.length,
          average: matches.length > 0 ? round(total / matches.length) : 0,
          largest: sorted.length
            ? (() => {
                const biggest = [...matches].sort(
                  (a, b) => Math.abs(b.total_amount ?? 0) - Math.abs(a.total_amount ?? 0)
                )[0];
                return toCompactReceipt(biggest, groupNames);
              })()
            : null,
          byVendor: rank(byVendor),
          byTag: rank(byTag),
          byMonth: [...byMonth.entries()]
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([month, value]) => ({ month, total: round(value.total), count: value.count })),
        };
      },
      toModelOutput: ({ output }) => {
        const { display: _display, ...forModel } = output && typeof output === 'object' ? output : {};
        return {
          type: 'json',
          value: { ...forModel, note: 'The receipt table is already shown to the user.' },
        };
      },
    }),

    exportTransactionsCsv: tool({
      description:
        "Generate a downloadable CSV export of the user's receipts/transactions matching a filter - e.g. 'export all transactions between March 1 and March 31' or 'give me a CSV of my Home Depot purchases'. Use the same filters as searchReceipts/summarizeSpend. Always call searchReceipts or summarizeSpend first if you need to confirm what matches before exporting. Call this once you know the filter the user wants exported.",
      inputSchema: filterSchema.extend({
        filename: z
          .string()
          .nullable()
          .describe("Suggested file name without extension, e.g. 'transactions-march-2026'. Defaults to 'transactions'."),
      }),
      execute: async ({ filename, ...filterInput }) => {
        const [matches, groupNames] = await Promise.all([
          store.search(toFilters(filterInput)),
          store.getGroupNames(),
        ]);

        const sorted = [...matches].sort((a, b) =>
          (effectiveDate(a) ?? '').localeCompare(effectiveDate(b) ?? '')
        );
        const truncated = sorted.length > MAX_EXPORT_ROWS;
        const rows = sorted.slice(0, MAX_EXPORT_ROWS);
        const csv = buildTransactionsCsv(rows, groupNames);
        const total = matches.reduce((sum, receipt) => sum + (receipt.total_amount ?? 0), 0);
        const safeName = (filename?.trim() || 'transactions').replace(/[^a-zA-Z0-9-_]+/g, '-');

        return {
          success: true,
          filename: `${safeName}.csv`,
          rowCount: rows.length,
          truncated,
          totalAcrossAllMatches: round(total),
          csv,
        };
      },
    }),

    readReceiptFile: tool({
      description:
        "Read the original receipt image or PDF with vision to answer a question the saved data can't. Use for details never extracted into line items - exact paint colour names or codes, SKUs, model numbers, store address, cashier, payment card, warranty or return-policy text. Ask one focused question at a time.",
      inputSchema: z.object({
        receiptId: z.string().describe('The receipt ID whose file should be read'),
        question: z
          .string()
          .describe(
            "The specific question to answer from the file, e.g. 'What is the exact paint color name and code?'"
          ),
      }),
      execute: async ({ receiptId, question }) => {
        const [receipt] = await store.getByIds([receiptId]);
        if (!receipt) {
          return { success: false, error: 'Receipt not found or not accessible.' };
        }

        const pathname = receipt.image_pathname;
        if (!pathname || pathname.startsWith('manual/') || pathname.startsWith('mileage/')) {
          return {
            success: false,
            error: 'This is a manual entry with no receipt file attached.',
            receiptId,
          };
        }

        try {
          const buffer = await loadReceiptBuffer(pathname);
          const contentType =
            resolveReceiptMediaType({
              contentType: receipt.media_type,
              filename: pathname,
              buffer,
            }) ||
            receipt.media_type ||
            'image/jpeg';
          const isPdf =
            contentType === 'application/pdf' || pathname.toLowerCase().endsWith('.pdf');
          const base64 = buffer.toString('base64');
          const model = await getOpenAIModel();

          const { text } = await generateTrackedText({
            userId,
            feature: 'assistant_receipt_read',
            modelId: CHAT_MODEL,
            model,
            messages: [
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: `Read this receipt carefully and answer the question. Quote exact text from the receipt where relevant (product names, colour codes, SKUs). If the answer genuinely is not on the receipt, say so plainly.\n\nQuestion: ${question}`,
                  },
                  isPdf
                    ? { type: 'file', data: base64, mediaType: 'application/pdf' }
                    : { type: 'image', image: `data:${contentType};base64,${base64}` },
                ],
              },
            ],
          });

          return {
            success: true,
            receiptId,
            vendor: receipt.vendor_name,
            question,
            answer: text,
          };
        } catch (error) {
          console.error('[assistant] readReceiptFile failed:', error);
          return {
            success: false,
            receiptId,
            error: error instanceof Error ? error.message : 'Failed to read receipt file',
          };
        }
      },
    }),

    webSearch: tool({
      description:
        "Search the internet. Use ONLY when the answer isn't in the user's receipt data - current prices, whether a product is discontinued, store return policies, what a product actually is. Never use it for questions about the user's own spending.",
      inputSchema: z.object({
        query: z.string().describe('A specific, self-contained web search question'),
      }),
      execute: async ({ query }) => {
        try {
          const { createOpenAI } = await import('@ai-sdk/openai');
          const openai = createOpenAI();
          const searchModel =
            process.env.OPENAI_MODEL || process.env.OPENAI_ASSISTANT_MODEL || CHAT_MODEL;

          const result = await generateTrackedText({
            userId,
            feature: 'assistant_web_search',
            modelId: searchModel,
            model: openai.responses(searchModel),
            prompt: `${query}\n\nAnswer concisely in 2-4 sentences.`,
            tools: {
              web_search: openai.tools.webSearch(),
            },
          });

          const sources = (result.sources || [])
            .map((source) => {
              if (!source) return null;
              if (source.sourceType && source.sourceType !== 'url') return null;
              const url = source.url;
              if (!url) return null;
              return { title: source.title || url, url };
            })
            .filter(Boolean)
            .slice(0, 6);

          // Fall back to extracting URLs from provider metadata / tool results
          // when the SDK doesn't surface `sources` on OpenAI web search.
          if (sources.length === 0) {
            for (const step of result.steps || []) {
              for (const toolResult of step.toolResults || []) {
                const output = toolResult.output;
                const rows = Array.isArray(output)
                  ? output
                  : Array.isArray(output?.sources)
                    ? output.sources
                    : Array.isArray(output?.results)
                      ? output.results
                      : Array.isArray(output?.value)
                        ? output.value
                        : [];
                for (const row of rows) {
                  if (row?.url) {
                    sources.push({ title: row.title || row.name || row.url, url: row.url });
                  }
                  if (sources.length >= 6) break;
                }
              }
            }
          }

          return {
            success: true,
            query,
            answer: result.text || '',
            sources,
          };
        } catch (error) {
          console.error('[assistant] webSearch failed:', error);
          return {
            success: false,
            query,
            error: error instanceof Error ? error.message : 'Web search failed',
          };
        }
      },
    }),

    proposeDeleteReceipt: tool({
      description:
        "Draft moving a specific receipt/expense to Recently Deleted for the user to review and confirm. Use for requests like 'delete this receipt', 'remove that Home Depot purchase', or 'get rid of the duplicate entry'. This does NOT delete anything - it renders a confirmation card showing the receipt; only the user's explicit confirm on that card moves it to Recently Deleted in Settings (permanently purged after 15 days). Use searchReceipts first if you need to find the right receipt id.",
      inputSchema: z.object({
        receiptId: z.string().describe('The receipt ID to delete'),
      }),
      execute: async ({ receiptId }) => {
        const [rows, groupNames] = await Promise.all([
          store.getByIds([receiptId]),
          store.getGroupNames(),
        ]);
        const receipt = rows[0];
        if (!receipt) return { success: false, error: 'Receipt not found or not accessible.' };
        return { success: true, receipt: toCompactReceipt(receipt, groupNames) };
      },
    }),

    showReceipts: tool({
      description:
        "Display receipts to the user as clickable cards or a table. Call this only ONCE, as your last tool call, after you have confirmed exactly which receipts answer the question - pass only those ids, never candidates you ruled out or an exploratory search. Only the last call is shown, after your written answer. Use layout 'cards' for 1-3 receipts (Q&A style answers) and 'table' for 4 or more. Do not use it after summarizeSpend, which renders its own table. Keep your written summary short - this tool renders the receipt detail.",
      inputSchema: z.object({
        receiptIds: z.array(z.string()).min(1).max(50).describe('Receipt IDs to display, most relevant first'),
        layout: z.enum(['cards', 'table']).describe("'cards' for a few receipts, 'table' for many"),
        title: z.string().nullable().describe("Short heading, e.g. 'Grocery receipts, March 2026'"),
      }),
      execute: async ({ receiptIds, layout, title }) => {
        const [rows, groupNames, groups] = await Promise.all([
          store.getByIds(receiptIds),
          store.getGroupNames(),
          store.getGroups(),
        ]);
        const groupColors = new Map(groups.map((group) => [group.id, group.color]));
        const receipts = rows.map((receipt) => ({
          ...toCompactReceipt(receipt, groupNames),
          filePath: receipt.image_pathname,
          thumbnailUrl: receipt.thumbnail_url || null,
          groupColor: receipt.group_id ? groupColors.get(receipt.group_id) ?? null : null,
        }));
        return {
          layout,
          title: title ?? null,
          total: round(receipts.reduce((sum, receipt) => sum + receipt.total, 0)),
          receipts,
        };
      },
    }),
  };
}

module.exports = {
  createReadTools,
  toFilters,
  filterSchema,
  previousPeriod,
};
