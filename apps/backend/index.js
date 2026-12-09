require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { onRequest } = require('firebase-functions/v2/https');
const { onDocumentCreated, onDocumentUpdated } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { processReceipt } = require('./services/process-receipt');
const webhooksRouter = require('./routes/webhooks');
const { processSmsEvent, startSmsWorker } = require('./services/sms-receipt');
const {
  ET_TIME_ZONE,
  becameSoftDeleted,
  purgeExpiredDeletedReceipts,
  runSoftDeleteCleanup,
} = require('./utils/receipt-trash');

const app = express();

app.use(cors({ origin: true }));
app.set('trust proxy', 1);

// Provider webhooks use their own body formats and must run before JSON parsing.
app.use('/api/webhooks', webhooksRouter);

// Skip JSON parsing for multipart requests because Busboy needs the raw body.
app.use((req, res, next) => {
  if (req.headers['content-type']?.includes('multipart/form-data')) {
    return next();
  }
  return express.json({ limit: '35mb' })(req, res, next);
});

const receiptsRouter = require('./routes/receipts');
const groupsRouter = require('./routes/groups');
const settingsRouter = require('./routes/settings');
const parseReceiptRouter = require('./routes/parse-receipt');
const backgroundUploadRouter = require('./routes/background-upload');
const distanceRouter = require('./routes/distance');
const mapsRouter = require('./routes/maps');
const irsRatesRouter = require('./routes/irs-rates');
const assistantRouter = require('./routes/assistant');
const monitorsRouter = require('./routes/monitors');
const searchRouter = require('./routes/search');
const accountRouter = require('./routes/account');
const adminRouter = require('./routes/admin');
const activityRouter = require('./routes/activity');
const billingRouter = require('./routes/billing');
const supportRouter = require('./routes/support');

app.use('/api/receipts/background-upload', backgroundUploadRouter);
app.use('/api/receipts', receiptsRouter);
app.use('/api/groups', groupsRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/parse-receipt', parseReceiptRouter);
app.use('/api/distance', distanceRouter);
app.use('/api/maps', mapsRouter);
app.use('/api/irs-rates', irsRatesRouter);
app.use('/api/assistant', assistantRouter);
app.use('/api/monitors', monitorsRouter);
app.use('/api/search', searchRouter);
app.use('/api/account', accountRouter);
app.use('/api/admin', adminRouter);
app.use('/api/activity', activityRouter);
app.use('/api/billing', billingRouter);
app.use('/api/support', supportRouter);
app.get('/health', (req, res) => {
  res.json({ status: 'ok', message: 'Backend is running' });
});

// Multipart / upload errors (Busboy)
app.use((err, req, res, next) => {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'File is too large. Maximum size is 10MB.' });
  }
  if (/Unexpected end of form/i.test(err.message || '')) {
    console.error('[multipart]', err.message);
    return res.status(400).json({
      error: 'Upload was incomplete. Please try again.',
      details: err.message,
    });
  }
  next(err);
});

const functionOpts = {
  region: 'us-east1',
  timeoutSeconds: 300,
  memory: '2GiB',
  cpu: 2,
  minInstances: 1,
  // Region moves create new Cloud Run services. Keep the cap already deployed
  // in Iowa so they do not inherit the platform default.
  maxInstances: 3,
};

/** HTTPS Cloud Function wrapping Express (Hosting rewrites /api/** here). */
exports.api = onRequest(
  {
    ...functionOpts,
    cors: true,
  },
  app
);

/**
 * After a receipt moves to Recently Deleted, drop duplicate pointers and
 * linked return-deadline signals. Not part of the delete HTTP response.
 */
exports.cleanupSoftDeletedReceipt = onDocumentUpdated(
  {
    document: 'receipts/{receiptId}',
    region: 'us-east1',
    timeoutSeconds: 120,
    memory: '512MiB',
    maxInstances: 3,
  },
  async (event) => {
    const change = event.data;
    if (!change) return;

    const snapshotData = (snap) => {
      if (!snap || snap.exists === false) return null;
      return snap.data() || null;
    };
    const before = snapshotData(change.before);
    const after = snapshotData(change.after);
    if (!becameSoftDeleted(before, after)) return;

    const uid = after?.user_id;
    const receiptId = event.params.receiptId;
    if (!uid || !receiptId) return;
    await runSoftDeleteCleanup(uid, receiptId);
  }
);

/** Firestore trigger: process pending receipts after upload. */
exports.processReceipt = onDocumentCreated(
  {
    document: 'receipts/{receiptId}',
    ...functionOpts,
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;

    const data = snap.data();
    if (!data || data.processing_status !== 'pending') return;

    await processReceipt(event.params.receiptId, {
      mediaType: data.media_type,
      imagePathname: data.image_pathname,
    });
  }
);

/** Firestore trigger: reliably process queued inbound SMS in Cloud Functions. */
exports.processSmsReceipt = onDocumentCreated(
  {
    document: 'inbound_sms_events/{messageSid}',
    ...functionOpts,
  },
  async (event) => {
    const snap = event.data;
    if (!snap || snap.data()?.status !== 'queued') return;
    await processSmsEvent(event.params.messageSid);
  }
);

/**
 * Daily recycle-bin purge at 00:00 Eastern Time.
 * Permanently deletes soft-deleted receipts whose deleted_at date is >= 15 days old
 * (date-only comparison; time of day is ignored).
 */
exports.purgeDeletedReceipts = onSchedule(
  {
    schedule: '0 0 * * *',
    timeZone: ET_TIME_ZONE,
    region: 'us-east1',
    timeoutSeconds: 540,
    memory: '512MiB',
    maxInstances: 3,
  },
  async () => {
    const result = await purgeExpiredDeletedReceipts();
    console.log(
      `[purgeDeletedReceipts] scanned=${result.scanned} purged=${result.purged} skipped=${result.skipped}`
    );
  }
);

// Local Node server (npm run dev / npm start)
if (require.main === module) {
  const PORT = process.env.PORT || 8000;
  startSmsWorker();
  app.listen(PORT, () => {
    console.log(`Backend server is running on port ${PORT}`);
  });
}

module.exports.app = app;
