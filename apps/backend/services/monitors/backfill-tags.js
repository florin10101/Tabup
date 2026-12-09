const { z } = require('zod');
const { generateTrackedObject } = require('../ai-usage');
const { listReceiptsForBudgetCheck, updateReceiptLineItems } = require('./store');
const { effectiveDate } = require('./engine');
const { PURPOSE_MODEL, PURPOSE_TAGS, PURPOSE_TAG_PROMPT_LIST } = require('./purpose-tags');

const schema = z.object({
  receipts: z.array(z.object({
    id: z.string(),
    items: z.array(z.object({ i: z.number(), tags: z.array(z.enum(PURPOSE_TAGS)) })),
  })),
});

function needsTags(receipt) {
  return (receipt.line_items || []).some((item) =>
    !item.isDiscount && item.name?.trim() && !(item.purposeTags?.length));
}

async function backfillPurposeTags(userId, window) {
  const receipts = await listReceiptsForBudgetCheck(userId);
  const pending = receipts.filter((receipt) => {
    const date = effectiveDate(receipt);
    return needsTags(receipt) && date && date >= window.from && date <= window.to;
  });
  const batch = pending.slice(0, 60);
  if (!batch.length) return { tagged: 0, remaining: 0 };
  if (!process.env.OPENAI_API_KEY) return { tagged: 0, remaining: pending.length };

  const payload = batch.map((receipt, r) => ({
    id: `r${r}`,
    vendor: receipt.vendor_name || '',
    items: (receipt.line_items || []).map((item, i) => ({ i, name: item.name }))
      .filter(({ i }) => {
        const item = receipt.line_items[i];
        return !item.isDiscount && item.name?.trim() && !item.purposeTags?.length;
      }),
  }));
  const { createOpenAI } = await import('@ai-sdk/openai');
  const openai = createOpenAI();
  const { object } = await generateTrackedObject({
    userId,
    feature: 'signal_matching',
    modelId: PURPOSE_MODEL,
    model: openai(PURPOSE_MODEL),
    schema,
    system: `Label every expense item with 1-2 purpose tags:\n${PURPOSE_TAG_PROMPT_LIST}`,
    prompt: JSON.stringify(payload),
  });
  const byReceipt = new Map((object?.receipts || []).map((entry) =>
    [entry.id, new Map(entry.items.map((item) => [item.i, item.tags]))]));
  let tagged = 0;
  await Promise.all(batch.map(async (receipt, r) => {
    const labels = byReceipt.get(`r${r}`);
    if (!labels) return;
    const items = (receipt.line_items || []).map((item, i) =>
      !item.isDiscount && item.name?.trim() && !item.purposeTags?.length
        ? { ...item, purposeTags: labels.get(i)?.length ? labels.get(i) : ['other'] }
        : item);
    if (await updateReceiptLineItems(userId, receipt.id, items)) tagged += 1;
  }));
  return { tagged, remaining: pending.length - tagged };
}

module.exports = { backfillPurposeTags, needsTags };
