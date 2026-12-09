const FEATURE_GROUPS = Object.freeze({
  assistant: ['assistant_chat', 'assistant_web_search', 'sms_assistant'],
  receipts: ['assistant_receipt_read', 'receipt_search', 'receipt_extraction', 'email_receipt'],
  signals: ['signal_setup', 'signal_search'],
});

const VALID_GROUPS = ['all', ...Object.keys(FEATURE_GROUPS), 'other'];

function eventGroup(feature) {
  return Object.keys(FEATURE_GROUPS).find((group) => FEATURE_GROUPS[group].includes(feature)) || 'other';
}

function filterAndPageAiEvents(events, group = 'all', pageToken = null, pageSize = 20) {
  if (!VALID_GROUPS.includes(group)) return null;

  const matching = events
    .filter((event) => group === 'all' || eventGroup(event.feature) === group)
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))
      || b.id.localeCompare(a.id));
  const cursorIndex = pageToken ? matching.findIndex((event) => event.id === pageToken) : -1;
  if (pageToken && cursorIndex < 0) return null;

  const page = matching.slice(cursorIndex + 1, cursorIndex + 1 + pageSize + 1);
  const documents = page.slice(0, pageSize);
  return {
    documents,
    nextPageToken: page.length > pageSize ? documents.at(-1).id : null,
  };
}

module.exports = { eventGroup, filterAndPageAiEvents, VALID_GROUPS };
