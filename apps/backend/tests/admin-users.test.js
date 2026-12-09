const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseListQuery,
  filterAndSortUsers,
  paginateUsers,
  listAdminUsers,
} = require('../services/admin-users');

function user(overrides = {}) {
  return {
    uid: 'u1',
    email: 'alex@example.com',
    displayName: 'Alex Example',
    phoneNumber: null,
    disabled: false,
    role: 'USER',
    createdAt: '2024-06-01T12:00:00.000Z',
    lastSignInAt: '2024-07-01T12:00:00.000Z',
    profile: {
      firstName: 'Alex',
      lastName: 'Example',
      onboardingCompleted: true,
      smsOptIn: false,
    },
    ...overrides,
  };
}

test('parseListQuery applies defaults and clamps values', () => {
  assert.deepEqual(parseListQuery({}), {
    limit: 25,
    page: 1,
    q: '',
    status: 'all',
    role: 'all',
    sortBy: 'createdAt',
    sortOrder: 'desc',
    createdFrom: null,
    createdTo: null,
  });

  const parsed = parseListQuery({
    limit: '500',
    page: '0',
    q: '  Sam  ',
    status: 'DISABLED',
    role: 'admin',
    sortBy: 'email',
    sortOrder: 'asc',
    createdFrom: '2024-01-01',
    createdTo: '2024-01-31',
  });
  assert.equal(parsed.limit, 100);
  assert.equal(parsed.page, 1);
  assert.equal(parsed.q, 'sam');
  assert.equal(parsed.status, 'disabled');
  assert.equal(parsed.role, 'ADMIN');
  assert.equal(parsed.sortBy, 'email');
  assert.equal(parsed.sortOrder, 'asc');
  assert.equal(parsed.createdFrom, Date.parse('2024-01-01T00:00:00.000Z'));
  assert.equal(parsed.createdTo, Date.parse('2024-01-31T23:59:59.999Z'));
});

test('filters by status, role, search, and created date range', () => {
  const users = [
    user({ uid: 'a', email: 'active@x.com', disabled: false, role: 'USER', createdAt: '2024-02-01T00:00:00.000Z' }),
    user({ uid: 'b', email: 'admin@x.com', disabled: false, role: 'ADMIN', createdAt: '2024-03-01T00:00:00.000Z', profile: { firstName: 'Sam', lastName: 'Admin' } }),
    user({ uid: 'c', email: 'gone@x.com', disabled: true, role: 'USER', createdAt: '2024-04-01T00:00:00.000Z' }),
  ];

  const filtered = filterAndSortUsers(users, {
    q: 'sam',
    status: 'active',
    role: 'ADMIN',
    sortBy: 'createdAt',
    sortOrder: 'desc',
    createdFrom: Date.parse('2024-02-15T00:00:00.000Z'),
    createdTo: Date.parse('2024-03-15T23:59:59.999Z'),
  });

  assert.deepEqual(filtered.map((item) => item.uid), ['b']);
});

test('sorts by email ascending and last sign-in descending', () => {
  const users = [
    user({ uid: '1', email: 'zeta@x.com', lastSignInAt: '2024-01-01T00:00:00.000Z' }),
    user({ uid: '2', email: 'alpha@x.com', lastSignInAt: null }),
    user({ uid: '3', email: 'beta@x.com', lastSignInAt: '2024-05-01T00:00:00.000Z' }),
  ];

  assert.deepEqual(
    filterAndSortUsers(users, {
      q: '', status: 'all', role: 'all', sortBy: 'email', sortOrder: 'asc', createdFrom: null, createdTo: null,
    }).map((item) => item.email),
    ['alpha@x.com', 'beta@x.com', 'zeta@x.com']
  );

  assert.deepEqual(
    filterAndSortUsers(users, {
      q: '', status: 'all', role: 'all', sortBy: 'lastSignInAt', sortOrder: 'desc', createdFrom: null, createdTo: null,
    }).map((item) => item.uid),
    ['3', '1', '2']
  );
});

test('paginateUsers returns the requested page and totals', () => {
  const users = Array.from({ length: 7 }, (_, index) => user({ uid: `u${index}` }));
  const page = paginateUsers(users, 2, 3);
  assert.equal(page.page, 2);
  assert.equal(page.total, 7);
  assert.equal(page.totalPages, 3);
  assert.equal(page.hasMore, true);
  assert.deepEqual(page.users.map((item) => item.uid), ['u3', 'u4', 'u5']);
});

test('listAdminUsers loads auth users, applies filters, and paginates', async () => {
  const authUsers = [
    {
      uid: 'u1',
      email: 'one@x.com',
      emailVerified: true,
      displayName: 'One',
      phoneNumber: null,
      disabled: false,
      customClaims: { role: 'ADMIN' },
      providerData: [],
      metadata: { creationTime: '2024-01-01T00:00:00.000Z', lastSignInTime: '2024-02-01T00:00:00.000Z' },
    },
    {
      uid: 'u2',
      email: 'two@x.com',
      emailVerified: false,
      displayName: 'Two',
      phoneNumber: null,
      disabled: true,
      customClaims: {},
      providerData: [],
      metadata: { creationTime: '2024-03-01T00:00:00.000Z', lastSignInTime: null },
    },
  ];

  const auth = {
    listUsers: async () => ({ users: authUsers, pageToken: undefined }),
  };
  const db = {
    collection: (name) => ({
      doc: (id) => ({ id, path: id }),
      where: () => ({
        get: async () => ({
          docs: name === 'identity_signals'
            ? [{
              data: () => ({
                user_id: 'u1',
                signal_type: 'name',
                signal_value: 'Ada Lovelace',
                created_at: '2024-01-02T00:00:00.000Z',
              }),
            }]
            : [],
        }),
      }),
    }),
    getAll: async (...refs) => refs.map((ref) => ({
      id: ref.id,
      exists: ref.id === 'u1',
      data: () => ({ first_name: 'Ada', last_name: 'Admin', onboarding_completed: true }),
    })),
  };

  const serializeUser = (firebaseUser, settings, nameSignal = null) => {
    const parts = typeof nameSignal === 'string' ? nameSignal.trim().split(/\s+/) : [];
    const firstName = parts[0] || settings?.first_name || null;
    const lastName = parts.length > 1 ? parts.slice(1).join(' ') : (settings?.last_name || null);
    return {
      uid: firebaseUser.uid,
      email: firebaseUser.email,
      displayName: [firstName, lastName].filter(Boolean).join(' ') || firebaseUser.displayName,
      phoneNumber: firebaseUser.phoneNumber,
      disabled: firebaseUser.disabled === true,
      role: firebaseUser.customClaims?.role === 'ADMIN' ? 'ADMIN' : 'USER',
      createdAt: firebaseUser.metadata?.creationTime || null,
      lastSignInAt: firebaseUser.metadata?.lastSignInTime || null,
      profile: {
        firstName,
        lastName,
        onboardingCompleted: settings?.onboarding_completed === true,
        smsOptIn: false,
      },
    };
  };

  const result = await listAdminUsers(auth, db, serializeUser, {
    status: 'active',
    role: 'ADMIN',
    sortBy: 'email',
    sortOrder: 'asc',
    limit: '10',
    page: '1',
  });

  assert.equal(result.total, 1);
  assert.equal(result.users[0].uid, 'u1');
  assert.equal(result.users[0].profile.firstName, 'Ada');
  assert.equal(result.users[0].profile.lastName, 'Lovelace');
});
