const { generateTrackedObject } = require('../services/ai-usage');
const { z } = require('zod');

const MAX_PHOTOS_PER_BATCH = 20;

const groupingSchema = z.object({
  groups: z
    .array(z.array(z.number().int()))
    .describe('Each inner array lists the image numbers that belong to one single expense, in reading order.'),
});

function allPagePathnames(imagePathname, extraPathnames) {
  return [imagePathname, ...(extraPathnames || [])].filter(Boolean);
}

function mediaTypeFromPathname(pathname) {
  const extension = String(pathname || '').split('.').pop()?.toLowerCase() || '';
  const map = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    heic: 'image/heic',
    heif: 'image/heif',
    pdf: 'application/pdf',
  };
  return map[extension] || 'image/jpeg';
}

function normalizeGroups(groups, count) {
  const seen = new Set();
  const result = [];
  for (const group of groups || []) {
    const valid = group.filter((index) => index >= 0 && index < count && !seen.has(index));
    valid.forEach((index) => seen.add(index));
    if (valid.length > 0) result.push(valid);
  }
  for (let index = 0; index < count; index++) {
    if (!seen.has(index)) result.push([index]);
  }
  return result.sort((a, b) => Math.min(...a) - Math.min(...b));
}

async function groupPhotosWithAI(imageUrls, userId) {
  const separate = imageUrls.map((_, index) => [index]);
  if (imageUrls.length < 2 || imageUrls.length > MAX_PHOTOS_PER_BATCH) return separate;
  if (!process.env.OPENAI_API_KEY) return separate;

  try {
    const { createOpenAI } = await import('@ai-sdk/openai');
    const openai = createOpenAI();
    const modelId = process.env.OPENAI_MODEL || 'gpt-6-luna';
    const { object } = await generateTrackedObject({
      userId: userId || 'system',
      feature: 'receipt_grouping',
      modelId,
      model: openai(modelId),
      schema: groupingSchema,
      messages: [
        {
          role: 'user',
          content: [
            ...imageUrls.flatMap((image, index) => [
              { type: 'text', text: `Image ${index}:` },
              { type: 'image', image },
            ]),
            {
              type: 'text',
              text: `These ${imageUrls.length} photos were submitted together to an expense tracker. Decide which photos belong to the SAME expense and which are separate expenses.

Group photos together when they are pages or parts of one document or transaction, for example:
- a multi-page invoice, repair order, or statement
- the front and back of the same receipt
- one long receipt photographed in several pieces
- a receipt plus its itemized breakdown from the same vendor and transaction

Keep photos separate when they are different transactions, even from the same vendor or on the same day. When unsure, keep them separate.

Return every image number (0 to ${imageUrls.length - 1}) exactly once. Within a group, order the pages in reading order (page 1 first).`,
            },
          ],
        },
      ],
      providerOptions: { openai: { reasoningEffort: 'low' } },
    });
    if (!object) return separate;
    return normalizeGroups(object.groups, imageUrls.length);
  } catch (error) {
    console.error('[receipt-pages] photo grouping failed, treating photos as separate expenses:', error.message);
    return separate;
  }
}

module.exports = {
  MAX_PHOTOS_PER_BATCH,
  allPagePathnames,
  mediaTypeFromPathname,
  normalizeGroups,
  groupPhotosWithAI,
};
