const {
  countAppWideContent,
  isMileageReceipt,
  receiptChannelKey,
} = require('../utils/receipt-source-breakdown');
const { estimateOpenAiCost } = require('../utils/openai-cost');

const ASSISTANT_QUERY_FEATURES = Object.freeze(['assistant_chat', 'sms_assistant']);
const TOP_AI_USERS_LIMIT = 10;
const EVENT_FETCH_CONCURRENCY = 20;
const TREND_DAYS = 30;

function emptyTokens() {
  return { input: 0, output: 0, total: 0 };
}

function addTokens(target, data = {}) {
  target.input += data.input_tokens || data.input || 0;
  target.output += data.output_tokens || data.output || 0;
  target.total += data.total_tokens || data.total || 0;
}

function dayKeyFromValue(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function buildDaySeries(days = TREND_DAYS, now = new Date()) {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const series = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const day = new Date(end);
    day.setUTCDate(end.getUTCDate() - offset);
    const key = day.toISOString().slice(0, 10);
    series.push({
      day: key,
      label: `${day.getUTCMonth() + 1}/${day.getUTCDate()}`,
    });
  }
  return series;
}

function shiftDayKey(dayKey, deltaDays) {
  const date = new Date(`${dayKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + deltaDays);
  return date.toISOString().slice(0, 10);
}

function countReceiptHealth(receipts) {
  const health = {
    completed: 0,
    pending: 0,
    processing: 0,
    failed: 0,
    duplicate: 0,
    other: 0,
  };
  for (const receipt of receipts) {
    if (receipt.duplicate_status === 'duplicate') {
      health.duplicate += 1;
      continue;
    }
    const status = receipt.processing_status;
    if (status === 'completed' || status === 'pending' || status === 'processing' || status === 'failed') {
      health[status] += 1;
    } else {
      health.other += 1;
    }
  }
  return health;
}

function countSignals(docs) {
  const byStatus = { active: 0, paused: 0, completed: 0, other: 0 };
  for (const doc of docs) {
    const status = doc.data()?.status;
    if (status === 'active' || status === 'paused' || status === 'completed') byStatus[status] += 1;
    else byStatus.other += 1;
  }
  return {
    total: docs.length,
    byStatus,
  };
}

function buildReceiptTrends(receipts, days = TREND_DAYS, now = new Date()) {
  const series = buildDaySeries(days, now);
  const byDay = new Map(series.map((row) => [row.day, {
    manual: 0,
    email: 0,
    sms: 0,
    total: 0,
    failed: 0,
    duplicate: 0,
  }]));

  for (const receipt of receipts) {
    const day = dayKeyFromValue(receipt.created_at);
    if (!day || !byDay.has(day)) continue;
    const bucket = byDay.get(day);
    bucket.total += 1;
    if (receipt.duplicate_status === 'duplicate') bucket.duplicate += 1;
    else if (receipt.processing_status === 'failed') bucket.failed += 1;

    if (!isMileageReceipt(receipt)) {
      bucket[receiptChannelKey(receipt)] += 1;
    }
  }

  return {
    receiptsByChannel: series.map((row) => {
      const bucket = byDay.get(row.day);
      return {
        day: row.day,
        label: row.label,
        manual: bucket.manual,
        email: bucket.email,
        sms: bucket.sms,
        total: bucket.manual + bucket.email + bucket.sms,
      };
    }),
    receiptHealth: series.map((row) => {
      const bucket = byDay.get(row.day);
      const total = bucket.total;
      return {
        day: row.day,
        label: row.label,
        total,
        failed: bucket.failed,
        duplicate: bucket.duplicate,
        failedRate: total > 0 ? Number(((bucket.failed / total) * 100).toFixed(1)) : 0,
        duplicateRate: total > 0 ? Number(((bucket.duplicate / total) * 100).toFixed(1)) : 0,
      };
    }),
  };
}

function buildUserTrends(userTimestamps, days = TREND_DAYS, now = new Date()) {
  const series = buildDaySeries(days, now);
  const createdDays = userTimestamps
    .map((user) => dayKeyFromValue(user.createdAt))
    .filter(Boolean);
  const signInDays = userTimestamps
    .map((user) => dayKeyFromValue(user.lastSignInAt))
    .filter(Boolean);

  return series.map((row) => {
    const windowStart = shiftDayKey(row.day, -6);
    let newUsers = 0;
    let active7d = 0;
    for (const created of createdDays) {
      if (created === row.day) newUsers += 1;
    }
    for (const signedIn of signInDays) {
      if (signedIn >= windowStart && signedIn <= row.day) active7d += 1;
    }
    return {
      day: row.day,
      label: row.label,
      newUsers,
      active7d,
    };
  });
}

async function countUsersAnalytics(auth, db) {
  let active = 0;
  let disabled = 0;
  const uids = [];
  const userTimestamps = [];
  let pageToken;

  do {
    const result = await auth.listUsers(1000, pageToken);
    for (const user of result.users) {
      uids.push(user.uid);
      userTimestamps.push({
        createdAt: user.metadata?.creationTime || null,
        lastSignInAt: user.metadata?.lastSignInTime || null,
      });
      if (user.disabled === true) disabled += 1;
      else active += 1;
    }
    pageToken = result.pageToken;
  } while (pageToken);

  let onboarded = 0;
  let smsOptIn = 0;
  for (let index = 0; index < uids.length; index += 100) {
    const chunk = uids.slice(index, index + 100);
    const refs = chunk.map((uid) => db.collection('user_settings').doc(uid));
    const snapshots = refs.length ? await db.getAll(...refs) : [];
    for (const snapshot of snapshots) {
      if (!snapshot.exists) continue;
      const data = snapshot.data() || {};
      if (data.onboarding_completed === true) onboarded += 1;
      if (data.sms_opt_in === true) smsOptIn += 1;
    }
  }

  return {
    totals: {
      total: active + disabled,
      active,
      disabled,
      onboarded,
      smsOptIn,
    },
    userTimestamps,
  };
}

async function mapPool(items, concurrency, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await mapper(items[index], index);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, Math.max(items.length, 1)) },
    () => worker()
  );
  await Promise.all(workers);
  return results;
}

async function loadUserAiEvents(db, uid) {
  const snapshot = await db.collection('ai_usage').doc(uid).collection('events').get();
  return snapshot.docs.map((doc) => ({ id: doc.id, user_id: uid, ...doc.data() }));
}

function summarizeAiFromEvents(eventsByUser) {
  const tokens = emptyTokens();
  const byFeature = {};
  const cost = {
    estimatedUsd: 0,
    pricedRequests: 0,
    unpricedRequests: 0,
    byFeatureUsd: {},
  };
  let assistantChat = 0;
  let smsAssistant = 0;
  const perUser = [];
  const allEvents = [];

  for (const { uid, events } of eventsByUser) {
    const userTokens = emptyTokens();
    let userCost = 0;
    let userRequests = 0;

    for (const event of events) {
      allEvents.push(event);
      userRequests += 1;
      addTokens(tokens, event);
      addTokens(userTokens, event);

      const feature = event.feature || 'other';
      if (!byFeature[feature]) {
        byFeature[feature] = { ...emptyTokens(), request_count: 0 };
      }
      byFeature[feature].request_count += 1;
      addTokens(byFeature[feature], event);

      if (feature === 'assistant_chat') assistantChat += 1;
      if (feature === 'sms_assistant') smsAssistant += 1;

      const estimated = estimateOpenAiCost(event);
      if (estimated === null) {
        cost.unpricedRequests += 1;
      } else {
        cost.pricedRequests += 1;
        cost.estimatedUsd += estimated;
        userCost += estimated;
        cost.byFeatureUsd[feature] = (cost.byFeatureUsd[feature] || 0) + estimated;
      }
    }

    if (events.length > 0) {
      perUser.push({
        uid,
        estimatedCostUsd: userCost,
        inputTokens: userTokens.input,
        outputTokens: userTokens.output,
        totalTokens: userTokens.total,
        requestCount: userRequests,
      });
    }
  }

  perUser.sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd || b.totalTokens - a.totalTokens);

  return {
    tokens,
    byFeature,
    cost,
    assistantQueries: assistantChat + smsAssistant,
    assistantByFeature: { assistant_chat: assistantChat, sms_assistant: smsAssistant },
    topUsers: perUser.slice(0, TOP_AI_USERS_LIMIT),
    events: allEvents,
  };
}

function summarizeAiFromSummaries(docs) {
  const tokens = emptyTokens();
  const byFeature = {};
  let assistantChat = 0;
  let smsAssistant = 0;

  for (const doc of docs) {
    const data = doc.data() || {};
    addTokens(tokens, data);
    for (const [feature, featureTotals] of Object.entries(data.features || {})) {
      if (!byFeature[feature]) {
        byFeature[feature] = { ...emptyTokens(), request_count: 0 };
      }
      byFeature[feature].request_count += featureTotals.request_count || 0;
      addTokens(byFeature[feature], featureTotals);
      if (feature === 'assistant_chat') assistantChat += featureTotals.request_count || 0;
      if (feature === 'sms_assistant') smsAssistant += featureTotals.request_count || 0;
    }
  }

  return {
    tokens,
    byFeature,
    assistantQueries: assistantChat + smsAssistant,
    assistantByFeature: { assistant_chat: assistantChat, sms_assistant: smsAssistant },
  };
}

async function loadAiAnalytics(db) {
  const usageSnapshot = await db.collection('ai_usage').get();
  const uids = usageSnapshot.docs.map((doc) => doc.id);

  const eventsByUser = await mapPool(uids, EVENT_FETCH_CONCURRENCY, async (uid) => ({
    uid,
    events: await loadUserAiEvents(db, uid),
  }));

  const fromEvents = summarizeAiFromEvents(eventsByUser);

  if (fromEvents.tokens.total === 0 && usageSnapshot.size > 0) {
    const fromSummaries = summarizeAiFromSummaries(usageSnapshot.docs);
    return {
      ...fromSummaries,
      cost: fromEvents.cost,
      topUsers: fromEvents.topUsers,
      events: fromEvents.events,
    };
  }

  return fromEvents;
}

async function enrichTopAiUsers(auth, db, topUsers) {
  return mapPool(topUsers, 10, async (entry) => {
    try {
      const [user, settingsSnapshot, signalsSnapshot] = await Promise.all([
        auth.getUser(entry.uid),
        db.collection('user_settings').doc(entry.uid).get(),
        db.collection('identity_signals').where('user_id', '==', entry.uid).get(),
      ]);
      const settings = settingsSnapshot.exists ? settingsSnapshot.data() : null;
      const nameSignal = signalsSnapshot.docs
        .map((doc) => doc.data())
        .filter((signal) => signal.signal_type === 'name')
        .map((signal) => (typeof signal.signal_value === 'string' ? signal.signal_value.trim() : ''))
        .find(Boolean) || '';
      const profileName = [settings?.first_name, settings?.last_name].filter(Boolean).join(' ').trim();
      return {
        ...entry,
        email: user.email || null,
        displayName: nameSignal || profileName || user.displayName || null,
      };
    } catch {
      return { ...entry, email: null, displayName: null };
    }
  });
}

async function loadAppAnalytics(auth, db) {
  const [usersResult, receiptsSnapshot, signalsSnapshot, ai] = await Promise.all([
    countUsersAnalytics(auth, db),
    db.collection('receipts')
      .select(
        'source',
        'image_pathname',
        'media_type',
        'tags',
        'created_at',
        'processing_status',
        'duplicate_status',
      )
      .get(),
    db.collection('monitors').select('status').get(),
    loadAiAnalytics(db),
  ]);

  const receipts = receiptsSnapshot.docs.map((doc) => doc.data());
  const content = countAppWideContent(receipts);
  const topAiUsers = await enrichTopAiUsers(auth, db, ai.topUsers || []);
  const receiptTrends = buildReceiptTrends(receipts);

  return {
    users: usersResult.totals,
    receipts: content.receipts,
    mileage: content.mileage,
    receiptHealth: countReceiptHealth(receipts),
    signals: countSignals(signalsSnapshot.docs),
    assistantQueries: ai.assistantQueries,
    assistantByFeature: ai.assistantByFeature,
    tokens: ai.tokens,
    tokensByFeature: ai.byFeature,
    cost: ai.cost,
    topAiUsers,
    trends: {
      days: TREND_DAYS,
      receiptsByChannel: receiptTrends.receiptsByChannel,
      receiptHealth: receiptTrends.receiptHealth,
      users: buildUserTrends(usersResult.userTimestamps),
    },
  };
}

module.exports = {
  ASSISTANT_QUERY_FEATURES,
  TREND_DAYS,
  buildDaySeries,
  buildReceiptTrends,
  buildUserTrends,
  countReceiptHealth,
  countSignals,
  summarizeAiFromEvents,
  summarizeAiFromSummaries,
  loadAppAnalytics,
};
