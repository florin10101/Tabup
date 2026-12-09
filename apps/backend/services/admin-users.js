const SORT_FIELDS = new Set(['createdAt', 'lastSignInAt', 'email', 'name']);
const STATUS_VALUES = new Set(['all', 'active', 'disabled']);
const ROLE_VALUES = new Set(['all', 'ADMIN', 'USER']);

function parseListQuery(query = {}) {
  const requestedLimit = Number.parseInt(query.limit, 10);
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(100, Math.max(1, requestedLimit))
    : 25;

  const requestedPage = Number.parseInt(query.page, 10);
  const page = Number.isFinite(requestedPage) && requestedPage > 0
    ? requestedPage
    : 1;

  const q = typeof query.q === 'string' ? query.q.trim().toLowerCase() : '';

  const statusRaw = typeof query.status === 'string' ? query.status.trim().toLowerCase() : 'all';
  const status = STATUS_VALUES.has(statusRaw) ? statusRaw : 'all';

  const roleRaw = typeof query.role === 'string' ? query.role.trim().toUpperCase() : 'all';
  const role = roleRaw === 'ALL' ? 'all' : (ROLE_VALUES.has(roleRaw) ? roleRaw : 'all');

  const sortByRaw = typeof query.sortBy === 'string' ? query.sortBy.trim() : 'createdAt';
  const sortBy = SORT_FIELDS.has(sortByRaw) ? sortByRaw : 'createdAt';

  const sortOrderRaw = typeof query.sortOrder === 'string' ? query.sortOrder.trim().toLowerCase() : 'desc';
  const sortOrder = sortOrderRaw === 'asc' ? 'asc' : 'desc';

  const createdFrom = parseDateBoundary(query.createdFrom, 'start');
  const createdTo = parseDateBoundary(query.createdTo, 'end');

  return { limit, page, q, status, role, sortBy, sortOrder, createdFrom, createdTo };
}

function parseDateBoundary(value, edge) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(`${value.trim()}T${edge === 'end' ? '23:59:59.999' : '00:00:00.000'}Z`);
  return Number.isNaN(date.getTime()) ? null : date.getTime();
}

function userDisplayName(user) {
  const profileName = [user.profile?.firstName, user.profile?.lastName].filter(Boolean).join(' ').trim();
  return profileName || user.displayName || '';
}

function matchesSearch(user, q) {
  if (!q) return true;
  const haystack = [
    user.email,
    user.displayName,
    user.uid,
    user.phoneNumber,
    user.profile?.firstName,
    user.profile?.lastName,
    userDisplayName(user),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(q);
}

function matchesFilters(user, filters) {
  if (filters.status === 'active' && user.disabled) return false;
  if (filters.status === 'disabled' && !user.disabled) return false;
  if (filters.role !== 'all' && user.role !== filters.role) return false;
  if (!matchesSearch(user, filters.q)) return false;

  if (filters.createdFrom != null || filters.createdTo != null) {
    const createdAt = user.createdAt ? Date.parse(user.createdAt) : NaN;
    if (!Number.isFinite(createdAt)) return false;
    if (filters.createdFrom != null && createdAt < filters.createdFrom) return false;
    if (filters.createdTo != null && createdAt > filters.createdTo) return false;
  }

  return true;
}

function compareNullableString(a, b, order) {
  const left = (a || '').toLowerCase();
  const right = (b || '').toLowerCase();
  if (!left && !right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  const result = left.localeCompare(right);
  return order === 'asc' ? result : -result;
}

function compareNullableDate(a, b, order) {
  const left = a ? Date.parse(a) : NaN;
  const right = b ? Date.parse(b) : NaN;
  const leftOk = Number.isFinite(left);
  const rightOk = Number.isFinite(right);
  if (!leftOk && !rightOk) return 0;
  if (!leftOk) return 1;
  if (!rightOk) return -1;
  const result = left - right;
  return order === 'asc' ? result : -result;
}

function sortUsers(users, sortBy, sortOrder) {
  return [...users].sort((a, b) => {
    if (sortBy === 'email') return compareNullableString(a.email, b.email, sortOrder);
    if (sortBy === 'name') return compareNullableString(userDisplayName(a), userDisplayName(b), sortOrder);
    if (sortBy === 'lastSignInAt') return compareNullableDate(a.lastSignInAt, b.lastSignInAt, sortOrder);
    return compareNullableDate(a.createdAt, b.createdAt, sortOrder);
  });
}

function filterAndSortUsers(users, filters) {
  const filtered = users.filter((user) => matchesFilters(user, filters));
  return sortUsers(filtered, filters.sortBy, filters.sortOrder);
}

function paginateUsers(users, page, limit) {
  const total = users.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * limit;
  return {
    users: users.slice(start, start + limit),
    page: safePage,
    limit,
    total,
    totalPages,
    hasMore: safePage < totalPages,
  };
}

async function listAllAuthUsers(auth) {
  const users = [];
  let pageToken;
  do {
    const result = await auth.listUsers(1000, pageToken);
    users.push(...result.users);
    pageToken = result.pageToken;
  } while (pageToken);
  return users;
}

async function loadSettingsByUid(db, uids) {
  const settingsByUid = new Map();
  for (let index = 0; index < uids.length; index += 100) {
    const chunk = uids.slice(index, index + 100);
    const refs = chunk.map((uid) => db.collection('user_settings').doc(uid));
    const snapshots = refs.length ? await db.getAll(...refs) : [];
    for (const snapshot of snapshots) {
      settingsByUid.set(snapshot.id, snapshot.exists ? snapshot.data() : null);
    }
  }
  return settingsByUid;
}

async function loadNameSignalsByUid(db) {
  const snapshot = await db.collection('identity_signals')
    .where('signal_type', '==', 'name')
    .get();
  const nameByUid = new Map();
  for (const doc of snapshot.docs) {
    const data = doc.data() || {};
    const uid = data.user_id;
    const value = typeof data.signal_value === 'string' ? data.signal_value.trim() : '';
    if (!uid || !value) continue;

    const stamp = Date.parse(data.updated_at || data.created_at || '') || 0;
    const existing = nameByUid.get(uid);
    if (!existing || stamp >= existing.stamp) {
      nameByUid.set(uid, { value, stamp });
    }
  }

  const flattened = new Map();
  for (const [uid, entry] of nameByUid.entries()) {
    flattened.set(uid, entry.value);
  }
  return flattened;
}

async function listAdminUsers(auth, db, serializeUser, query = {}) {
  const filters = parseListQuery(query);
  const authUsers = await listAllAuthUsers(auth);
  const uids = authUsers.map((user) => user.uid);
  const [settingsByUid, nameByUid] = await Promise.all([
    loadSettingsByUid(db, uids),
    loadNameSignalsByUid(db),
  ]);
  const serialized = authUsers.map((user) => (
    serializeUser(user, settingsByUid.get(user.uid), nameByUid.get(user.uid) || null)
  ));
  const sorted = filterAndSortUsers(serialized, filters);
  return paginateUsers(sorted, filters.page, filters.limit);
}

module.exports = {
  SORT_FIELDS,
  parseListQuery,
  matchesFilters,
  sortUsers,
  filterAndSortUsers,
  paginateUsers,
  loadNameSignalsByUid,
  listAdminUsers,
};
