/**
 * Grant or remove Receiptly's ADMIN custom claim on an existing Firebase user.
 *
 * Usage (from apps/backend):
 *   node scripts/set-admin-role.js grant admin@example.com
 *   node scripts/set-admin-role.js revoke admin@example.com
 *
 * This script uses the same local service account / Application Default
 * Credentials as the backend. Never expose this operation through an
 * unprotected client endpoint.
 */

const { auth } = require('../config/firebase');

async function main() {
  const [action, email] = process.argv.slice(2);

  if (!['grant', 'revoke'].includes(action) || !email) {
    console.error('Usage: node scripts/set-admin-role.js <grant|revoke> <email>');
    process.exitCode = 1;
    return;
  }

  const user = await auth.getUserByEmail(email.trim().toLowerCase());
  const currentClaims = { ...(user.customClaims || {}) };

  if (action === 'grant') {
    await auth.setCustomUserClaims(user.uid, {
      ...currentClaims,
      role: 'ADMIN',
    });
    console.log(`Granted ADMIN access to ${user.email} (${user.uid}).`);
    console.log('The user must sign in again or refresh their ID token before the role is available.');
    return;
  }

  delete currentClaims.role;
  await auth.setCustomUserClaims(user.uid, currentClaims);
  console.log(`Removed ADMIN access from ${user.email} (${user.uid}).`);
  console.log('Existing ID tokens can retain the old claim until they expire.');
}

main().catch((error) => {
  console.error('Failed to update admin role:', error.message || error);
  process.exitCode = 1;
});
