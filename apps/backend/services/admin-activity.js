const { ACTIVITY_ACTIONS, ACTIVITY_OUTCOMES } = require('./activity-log');

const PAGE_SIZE = 20;
const ACTIONS = Object.values(ACTIVITY_ACTIONS);
const OUTCOMES = Object.values(ACTIVITY_OUTCOMES);

function invalidPage(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function parseActivityFilters(query = {}) {
  const action = query.action === undefined ? 'all' : query.action;
  const outcome = query.outcome === undefined ? 'all' : query.outcome;
  const pageToken = query.pageToken === undefined ? null : query.pageToken;

  if (action !== 'all' && !ACTIONS.includes(action)) throw invalidPage('Invalid activity action');
  if (outcome !== 'all' && !OUTCOMES.includes(outcome)) throw invalidPage('Invalid activity outcome');
  if (pageToken !== null && (typeof pageToken !== 'string' || !pageToken)) {
    throw invalidPage('Invalid activity page');
  }
  return { action, outcome, pageToken };
}

async function listUserActivity(firestore, userId, filters) {
  const { action, outcome, pageToken } = parseActivityFilters(filters);
  const eventsRef = firestore.collection('user_activity').doc(userId).collection('events');
  let query = eventsRef;
  if (action !== 'all') query = query.where('action', '==', action);
  if (outcome !== 'all') query = query.where('outcome', '==', outcome);
  query = query.orderBy('occurred_at', 'desc').limit(PAGE_SIZE + 1);

  if (pageToken) {
    const cursor = await eventsRef.doc(pageToken).get();
    if (!cursor.exists || (action !== 'all' && cursor.data().action !== action)
      || (outcome !== 'all' && cursor.data().outcome !== outcome)) {
      throw invalidPage('Invalid activity page');
    }
    query = query.startAfter(cursor);
  }

  const snapshot = await query.get();
  const documents = snapshot.docs.slice(0, PAGE_SIZE);
  return {
    actions: ACTIONS,
    events: documents.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        action: data.action,
        outcome: data.outcome,
        source: data.source,
        auth_method: data.auth_method || null,
        occurred_at: data.occurred_at,
        resource_id: data.resource_id || null,
        provider_ref: data.provider_ref || null,
        error_code: data.error_code || null,
        http_status: data.http_status || null,
      };
    }),
    nextPageToken: snapshot.docs.length > PAGE_SIZE ? documents.at(-1).id : null,
  };
}

module.exports = { parseActivityFilters, listUserActivity, PAGE_SIZE };
