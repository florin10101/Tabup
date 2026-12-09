const { z } = require('zod');
const { generateTrackedObject } = require('../ai-usage');
const { PURPOSE_MODEL, PURPOSE_TAGS, PURPOSE_TAG_PROMPT_LIST } = require('./purpose-tags');
const { updateMonitor } = require('./store');

const PROFILE_VERSION = 2;
const schema = z.object({
  tags: z.array(z.enum(PURPOSE_TAGS)),
  terms: z.array(z.string()),
  vendors: z.array(z.string()),
});

function currentProfile(config) {
  const objective = config.objective?.trim();
  const profile = config.objectiveProfile;
  return objective && profile?.objective === objective && profile.version === PROFILE_VERSION
    && Array.isArray(profile.vendors) ? profile : null;
}

async function resolveObjectiveProfile(userId, config) {
  const cached = currentProfile(config);
  if (cached) return cached;
  const objective = config.objective?.trim();
  if (!objective || !process.env.OPENAI_API_KEY) return null;
  const { createOpenAI } = await import('@ai-sdk/openai');
  const openai = createOpenAI();
  const { object } = await generateTrackedObject({
    userId,
    feature: 'signal_setup',
    modelId: PURPOSE_MODEL,
    model: openai(PURPOSE_MODEL),
    schema,
    system: `You help a person sort their own expenses against a rule they wrote. Turn the rule into search criteria used to find matching line items. You are not judging tax, legal, or medical eligibility; only describe what kinds of purchases the rule is about.

Purpose tags available:
${PURPOSE_TAG_PROMPT_LIST}

Choose tags a qualifying item would carry, and keywords likely to appear in item names. Include common synonyms and typical products. Also name the vendors where such purchases are typically made.

Be precise with tags. Every item carrying a tag you pick is treated as a likely match, so only pick a tag when nearly everything under it fits the rule.`,
    prompt: `Rule: "${objective}"`,
  });
  if (!object) return null;
  return {
    objective,
    tags: [...new Set(object.tags)].filter((tag) => tag !== 'other').slice(0, 4),
    terms: [...new Set(object.terms.map((term) => term.toLowerCase().trim()).filter(Boolean))].slice(0, 25),
    vendors: [...new Set(object.vendors.map((term) => term.toLowerCase().trim()).filter(Boolean))].slice(0, 12),
    version: PROFILE_VERSION,
  };
}

async function ensureObjectiveProfile(userId, monitorId, config) {
  const profile = await resolveObjectiveProfile(userId, config);
  if (profile && !currentProfile(config)) {
    await updateMonitor(userId, monitorId, { config: { ...config, objectiveProfile: profile } });
  }
  return profile;
}

module.exports = { currentProfile, resolveObjectiveProfile, ensureObjectiveProfile };
