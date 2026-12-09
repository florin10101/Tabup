const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');

const serviceAccountPath = path.join(__dirname, 'serviceAccountKey.json');
const storageBucket = process.env.STORAGE_BUCKET || undefined;

if (!admin.apps.length) {
  if (fs.existsSync(serviceAccountPath)) {
    // Local development: use service account key file
    const serviceAccount = require(serviceAccountPath);
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
      storageBucket,
    });
  } else {
    // Cloud Functions / GCP: Application Default Credentials
    admin.initializeApp({
      storageBucket,
    });
  }
}

const db = admin.firestore();
const auth = admin.auth();
const storage = admin.storage();

module.exports = { admin, db, auth, storage };
