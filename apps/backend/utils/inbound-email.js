const crypto = require('crypto');

const LOCAL_PART_SPACE = 10000;
const MAX_ALLOCATION_ATTEMPTS = 12;
const LOCAL_PART_PATTERN = /^r\d{4}$/;

function getDb() {
  return require('../config/firebase').db;
}

function getInboundDomain() {
  return (process.env.RESEND_INBOUND_DOMAIN || '').trim().toLowerCase();
}

function requireInboundDomain() {
  const domain = getInboundDomain();
  if (!domain) {
    throw new Error('RESEND_INBOUND_DOMAIN is not configured');
  }
  return domain;
}

function formatInboundLocalPart(n) {
  return `r${String(n).padStart(4, '0')}`;
}

/**
 * Random local-part in the form r####, for example r4821.
 */
function generateRandomLocalPart() {
  return formatInboundLocalPart(crypto.randomInt(0, LOCAL_PART_SPACE));
}

function normalizeLocalPart(localPart) {
  return String(localPart || '').trim().toLowerCase();
}

/**
 * True when email is r####@{domain}, such as r4821@mail.tabup.co.
 */
function isValidInboundEmail(email, domain = getInboundDomain()) {
  if (!domain || !email) return false;
  const match = String(email).trim().toLowerCase().match(/^([^@]+)@(.+)$/);
  if (!match) return false;
  return match[2] === String(domain).trim().toLowerCase() && LOCAL_PART_PATTERN.test(match[1]);
}

/**
 * Build a full inbound address from a local-part.
 */
function buildInboundAddress(localPart) {
  const domain = requireInboundDomain();
  return `${String(localPart).trim().toLowerCase()}@${domain}`;
}

async function inboundEmailTaken(email) {
  const snap = await getDb()
    .collection('inbound_emails')
    .where('email', '==', email)
    .limit(1)
    .get();
  return !snap.empty;
}

async function listTakenLocalParts() {
  const domain = requireInboundDomain();
  const suffix = `@${domain}`;
  const snap = await getDb().collection('inbound_emails').select('email').get();
  const taken = new Set();
  snap.forEach((doc) => {
    const email = String(doc.data()?.email || '').trim().toLowerCase();
    if (!email.endsWith(suffix)) return;
    const localPart = email.slice(0, email.length - suffix.length);
    if (LOCAL_PART_PATTERN.test(localPart)) taken.add(localPart);
  });
  return taken;
}

/**
 * Allocate a unique random r#### local-part.
 * Random guesses are checked against stored addresses. If those collide,
 * an unused number from 0000–9999 is chosen at random.
 * Pass isTaken / randomLocalPart / listTaken to test without Firestore.
 */
async function allocateInboundLocalPart({
  isTaken = inboundEmailTaken,
  randomLocalPart = generateRandomLocalPart,
  listTaken = listTakenLocalParts,
  randomInt = (upper) => crypto.randomInt(0, upper),
} = {}) {
  for (let attempt = 0; attempt < MAX_ALLOCATION_ATTEMPTS; attempt += 1) {
    const localPart = normalizeLocalPart(randomLocalPart());
    if (!LOCAL_PART_PATTERN.test(localPart)) continue;
    if (!(await isTaken(buildInboundAddress(localPart)))) return localPart;
  }

  const taken = await listTaken();
  const free = [];
  for (let n = 0; n < LOCAL_PART_SPACE; n += 1) {
    const localPart = formatInboundLocalPart(n);
    if (!taken.has(localPart)) free.push(localPart);
  }
  if (free.length === 0) {
    throw new Error('Inbound email address pool exhausted');
  }

  while (free.length > 0) {
    const index = randomInt(free.length);
    const [localPart] = free.splice(index, 1);
    if (!(await isTaken(buildInboundAddress(localPart)))) return localPart;
  }
  throw new Error('Failed to allocate a unique inbound email address');
}

function keptInboundEmail(existing, uid, domain) {
  if (!existing) return null;
  if (existing.user_id && existing.user_id !== uid) return null;
  if (!isValidInboundEmail(existing.email, domain)) return null;
  return {
    ...existing,
    user_id: uid,
    email: String(existing.email).trim().toLowerCase(),
  };
}

/**
 * Ensure inbound_emails/{uid} exists with a stable address on RESEND_INBOUND_DOMAIN.
 * Keeps an address that is already r####@domain; allocates a random unique one otherwise.
 */
async function getOrCreateInboundEmail(uid) {
  const domain = requireInboundDomain();
  const db = getDb();
  const ref = db.collection('inbound_emails').doc(uid);
  const snap = await ref.get();
  const existing = snap.exists ? snap.data() : null;
  const kept = keptInboundEmail(existing, uid, domain);

  if (kept) {
    if (existing.user_id !== uid || existing.email !== kept.email) {
      const normalized = {
        ...kept,
        updated_at: new Date().toISOString(),
      };
      await ref.set(normalized, { merge: true });
      return normalized;
    }
    return existing;
  }

  for (let attempt = 0; attempt < MAX_ALLOCATION_ATTEMPTS; attempt += 1) {
    const localPart = await allocateInboundLocalPart();
    const email = buildInboundAddress(localPart);

    const result = await db.runTransaction(async (tx) => {
      const currentSnap = await tx.get(ref);
      const current = currentSnap.exists ? currentSnap.data() : null;
      const alreadyKept = keptInboundEmail(current, uid, domain);
      if (alreadyKept) {
        return { status: 'existing', doc: current };
      }

      const takenSnap = await tx.get(
        db.collection('inbound_emails').where('email', '==', email).limit(1)
      );
      if (!takenSnap.empty && takenSnap.docs[0].id !== uid) {
        return { status: 'collision' };
      }

      const doc = {
        user_id: uid,
        email,
        isActive: current?.isActive !== false,
        created_at: current?.created_at || new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      tx.set(ref, doc);
      return { status: 'created', doc };
    });

    if (result.status === 'collision') continue;
    return result.doc;
  }

  throw new Error('Failed to allocate a unique inbound email address');
}

async function findUserByInboundAddress(toAddress) {
  if (!toAddress) return null;
  const normalized = String(toAddress).trim().toLowerCase();
  const snap = await getDb()
    .collection('inbound_emails')
    .where('email', '==', normalized)
    .limit(1)
    .get();

  if (snap.empty) return null;

  const doc = snap.docs[0];
  const data = doc.data() || {};
  return {
    user_id: data.user_id || doc.id,
    isActive: data.isActive !== false,
  };
}

async function findUserByEmailAlias(fromAddress) {
  if (!fromAddress) return null;
  const normalized = String(fromAddress).trim().toLowerCase();
  const snap = await getDb()
    .collection('email_aliases')
    .where('email', '==', normalized)
    .limit(1)
    .get();

  if (!snap.empty) {
    const doc = snap.docs[0];
    const data = doc.data() || {};
    return {
      user_id: data.user_id || null,
    };
  }

  try {
    const { auth } = require('../config/firebase');
    const user = await auth.getUserByEmail(normalized);
    return { user_id: user.uid };
  } catch (error) {
    if (error?.code !== 'auth/user-not-found') {
      console.warn('[inbound-email] primary email lookup failed:', error.message);
    }
  }

  return null;
}

module.exports = {
  getInboundDomain,
  requireInboundDomain,
  generateRandomLocalPart,
  isValidInboundEmail,
  buildInboundAddress,
  allocateInboundLocalPart,
  getOrCreateInboundEmail,
  findUserByInboundAddress,
  findUserByEmailAlias,
  LOCAL_PART_SPACE,
  MAX_ALLOCATION_ATTEMPTS,
};
