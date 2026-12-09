/**
 * One-shot migration: rewrite inbound_emails onto RESEND_INBOUND_DOMAIN.
 * Prefer keeping the same r#### local-part and only changing the domain
 * (e.g. r4821@tabup.co → r4821@mail.tabup.co). Anything else that is not
 * already valid on the target domain gets a new unique random r#### address.
 *
 * Usage (from apps/backend):
 *   node scripts/migrate-inbound-emails-to-tabup.js
 *
 * Requires Firebase admin credentials (serviceAccountKey.json or ADC)
 * and RESEND_INBOUND_DOMAIN=mail.tabup.co (or leave unset — defaults for this script).
 */

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

if (!process.env.RESEND_INBOUND_DOMAIN) {
  process.env.RESEND_INBOUND_DOMAIN = 'mail.tabup.co';
}

const {
  getInboundDomain,
  isValidInboundEmail,
  allocateInboundLocalPart,
  buildInboundAddress,
} = require('../utils/inbound-email');
const { db } = require('../config/firebase');

const LEGACY_LOCAL_PART = /^(r\d{4})@/i;

async function migrate() {
  const domain = getInboundDomain();
  console.log(`[migrate] inbound domain: ${domain}`);

  const snap = await db.collection('inbound_emails').get();
  console.log(`[migrate] found ${snap.size} inbound_emails docs`);

  const toMigrate = [];

  for (const doc of snap.docs) {
    const data = doc.data() || {};
    const email = data.email || '';
    if (isValidInboundEmail(email, domain)) {
      console.log(`[migrate] keep ${doc.id}: ${email}`);
    } else {
      toMigrate.push({ id: doc.id, data, email });
    }
  }

  let updated = 0;
  for (const row of toMigrate) {
    const legacy = String(row.email || '').trim().match(LEGACY_LOCAL_PART);
    let newEmail;
    if (legacy) {
      const candidate = buildInboundAddress(legacy[1].toLowerCase());
      // Keep local-part when free (or already this user's row).
      const clash = await db
        .collection('inbound_emails')
        .where('email', '==', candidate)
        .limit(1)
        .get();
      const takenByOther = clash.docs.some((doc) => doc.id !== row.id);
      newEmail = takenByOther
        ? buildInboundAddress(await allocateInboundLocalPart())
        : candidate;
    } else {
      newEmail = buildInboundAddress(await allocateInboundLocalPart());
    }

    const nextDoc = {
      user_id: row.data.user_id || row.id,
      email: newEmail,
      isActive: row.data.isActive !== false,
      created_at: row.data.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
      previous_email: row.email || null,
    };
    await db.collection('inbound_emails').doc(row.id).set(nextDoc);
    console.log(`[migrate] ${row.id}: ${row.email || '(none)'} → ${newEmail}`);
    updated += 1;
  }

  console.log(`[migrate] done. updated=${updated}, kept=${snap.size - updated}`);
}

migrate()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[migrate] failed:', err);
    process.exit(1);
  });
