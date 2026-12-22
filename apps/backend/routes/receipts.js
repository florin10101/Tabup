const express = require('express');
const multipart = require('../middleware/multipart');
const { db, storage } = require('../config/firebase');
const { requireAuth } = require('../middleware/auth');
const { getFilePath, saveFile } = require('../utils/storage');
const { getManualReceiptSource } = require('../utils/receipt-source');
const { ACTIVITY_ACTIONS, ACTIVITY_OUTCOMES, recordActivitySafely } = require('../services/activity-log');
const { activitySourceFromRequest } = require('../utils/activity-source');
const { attachEmailPreview, withForwardedFromNote } = require('../utils/email-content');
const { normalizeReceiptDate } = require('../utils/duplicate-detection');
const { normalizeTaxLines } = require('../utils/receipt-schema');
const {
  detectPotentialDuplicateSafely,
  dismissPotentialDuplicate,
  hashFile,
} = require('../services/duplicate-detector');
const {
  RETENTION_DAYS,
  isReceiptDeleted,
  calendarDaysSinceDeleted,
  softDeleteReceiptDoc,
  permanentlyDeleteReceiptDoc,
  restoreReceiptDoc,
} = require('../utils/receipt-trash');
const {
  RECEIPT_LIST_FIELDS,
  RECEIPT_SUGGESTION_FIELDS,
  selectFields,
} = require('../utils/receipt-fields');
function stripSearchEmbedding(receipt) {
  if (!receipt || typeof receipt !== 'object') return receipt;
  const { search_embedding, line_item_embeddings, ...rest } = receipt;
  return rest;
}

async function sweepBudgetsSafely(userId) {
  try {
    const { sweepBudgetMonitors } = require('../services/monitors/sweep');
    await sweepBudgetMonitors(userId);
  } catch (err) {
    console.warn('[receipts] budget sweep failed:', err.message);
  }
}

function withTrashMeta(receipt) {
  if (!receipt || !isReceiptDeleted(receipt)) return receipt;
  const daysSince = calendarDaysSinceDeleted(receipt.deleted_at);
  return {
    ...receipt,
    days_until_permanent_delete: Math.max(0, RETENTION_DAYS - daysSince),
  };
}

async function runPostReceiptHooksSafely(userId, receiptId, receipt) {
  try {
    const { runPostReceiptMonitorHooks } = require('../services/monitors/sweep');
    await runPostReceiptMonitorHooks(userId, receiptId, receipt);
  } catch (err) {
    console.warn('[receipts] post-receipt monitor hooks failed:', err.message);
  }
}

const router = express.Router();
const { groupPhotosWithAI, MAX_PHOTOS_PER_BATCH } = require('../utils/receipt-pages');

router.post('/group', requireAuth, async (req, res) => {
  const images = req.body?.images;
  if (
    !Array.isArray(images) ||
    images.length > MAX_PHOTOS_PER_BATCH ||
    !images.every((image) => typeof image === 'string' && image.startsWith('data:image/'))
  ) {
    return res.status(400).json({ error: 'Invalid images' });
  }
  const groups = await groupPhotosWithAI(images, req.user.uid);
  return res.json({ groups });
});

// GET /api/receipts/suggestions - vendors + tags for signal chip autocomplete
router.get('/suggestions', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const snapshot = await selectFields(
      db.collection('receipts').where('user_id', '==', uid),
      RECEIPT_SUGGESTION_FIELDS,
    ).limit(500).get();
    const vendorCounts = new Map();
    const categoryCounts = new Map();
    const groupsSnapshot = await db.collection('groups').where('user_id', '==', uid).get();

    snapshot.forEach((doc) => {
      const data = doc.data() || {};
      if (isReceiptDeleted(data)) return;
      if (data.processing_status === 'failed' || data.duplicate_status === 'duplicate') return;
      const vendor = (data.vendor_name || '').trim();
      if (vendor) vendorCounts.set(vendor, (vendorCounts.get(vendor) || 0) + 1);
      for (const tag of data.tags || []) {
        const cleaned = String(tag || '').trim();
        if (cleaned) categoryCounts.set(cleaned, (categoryCounts.get(cleaned) || 0) + 1);
      }
    });

    const sortByCount = (map) =>
      [...map.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([name]) => name)
        .slice(0, 40);

    const groups = groupsSnapshot.docs.map((doc) => doc.data()?.name).filter(Boolean).sort();
    res.json({ vendors: sortByCount(vendorCounts), categories: sortByCount(categoryCounts), groups });
  } catch (error) {
    console.error('[receipts] suggestions failed:', error);
    res.status(500).json({ error: 'Failed to load suggestions' });
  }
});

router.post('/backfill-tags', requireAuth, async (req, res) => {
  try {
    const { from, to } = req.body || {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '')) {
      return res.status(400).json({ error: 'from and to are required (YYYY-MM-DD)' });
    }
    const { backfillPurposeTags } = require('../services/monitors/backfill-tags');
    return res.json(await backfillPurposeTags(req.user.uid, { from, to }));
  } catch (error) {
    console.error('[receipts] purpose-tag backfill failed:', error);
    return res.status(500).json({ error: 'Failed to tag receipts' });
  }
});

// GET /api/receipts/file?pathname=...
router.get('/file', async (req, res) => {
  try {
    const { pathname } = req.query;
    if (!pathname) {
      return res.status(400).send('Missing pathname');
    }

    // 1. Prefer Firebase Cloud Storage
    try {
      const bucket = storage.bucket();
      if (bucket && bucket.name) {
        const file = bucket.file(pathname);
        const [exists] = await file.exists();
        if (exists) {
          res.setHeader('Cache-Control', 'public, max-age=86400');
          const [metadata] = await file.getMetadata();
          if (metadata && metadata.contentType) {
            res.setHeader('Content-Type', metadata.contentType);
          }
          return file.createReadStream().pipe(res);
        }
      }
    } catch (fbErr) {
      console.warn('[receipts/file] Firebase Storage read failed:', fbErr.message);
    }

    // 2. Local disk fallback (development when bucket is unset)
    const localFile = getFilePath(pathname);
    if (localFile) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.sendFile(localFile);
    }

    // 2. Clean fallback SVG preview for mock / missing images
    const rawName = pathname.split('/').pop().replace(/^[0-9]+-/, '').replace(/\.[^/.]+$/, '');
    const cleanVendor = decodeURIComponent(rawName) || 'Receipt';

    const svg = `
      <svg width="400" height="520" viewBox="0 0 400 520" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#6366f1" />
            <stop offset="100%" stop-color="#4f46e5" />
          </linearGradient>
        </defs>
        <rect width="400" height="520" rx="16" fill="#f8fafc"/>
        <rect x="20" y="20" width="360" height="480" rx="12" fill="#ffffff" stroke="#e2e8f0" stroke-width="1.5"/>
        
        <circle cx="200" cy="80" r="28" fill="#eef2ff"/>
        <path d="M192 72h16v16h-16z" fill="#4f46e5"/>
        
        <text x="200" y="140" font-family="system-ui, -apple-system, sans-serif" font-size="18" font-weight="700" fill="#0f172a" text-anchor="middle">Scanned Receipt</text>
        <text x="200" y="165" font-family="system-ui, -apple-system, sans-serif" font-size="13" fill="#64748b" text-anchor="middle">${cleanVendor}</text>
        
        <line x1="45" y1="195" x2="355" y2="195" stroke="#e2e8f0" stroke-width="1.5" stroke-dasharray="4,4"/>
        
        <rect x="45" y="225" width="180" height="10" rx="5" fill="#f1f5f9"/>
        <rect x="295" y="225" width="60" height="10" rx="5" fill="#f1f5f9"/>
        
        <rect x="45" y="255" width="140" height="10" rx="5" fill="#f1f5f9"/>
        <rect x="305" y="255" width="50" height="10" rx="5" fill="#f1f5f9"/>
        
        <rect x="45" y="285" width="160" height="10" rx="5" fill="#f1f5f9"/>
        <rect x="285" y="285" width="70" height="10" rx="5" fill="#f1f5f9"/>
        
        <line x1="45" y1="330" x2="355" y2="330" stroke="#cbd5e1" stroke-width="1.5"/>
        
        <text x="45" y="370" font-family="system-ui, -apple-system, sans-serif" font-size="14" font-weight="600" fill="#334155">Status</text>
        <text x="355" y="370" font-family="system-ui, -apple-system, sans-serif" font-size="14" font-weight="700" fill="#16a34a" text-anchor="end">Verified &amp; Processed</text>
      </svg>
    `;
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(svg);
  } catch (error) {
    console.error('Error serving receipt file:', error);
    res.status(500).send('Error serving file');
  }
});

// GET /api/receipts
router.get('/', requireAuth, async (req, res) => {
  try {
    const { id, sortBy = 'created_at', sortOrder = 'desc', category, search, trash } = req.query;
    const uid = req.user.uid;
    const trashOnly = trash === '1' || trash === 'true';

    let receiptsRef = db.collection('receipts').where('user_id', '==', uid);

    if (id) {
      const doc = await db.collection('receipts').doc(id).get();
      const data = doc.exists ? doc.data() : null;
      if (!doc.exists || data.user_id !== uid) {
        return res.json({ receipts: [] });
      }
      if (isReceiptDeleted(data) && !trashOnly) {
        return res.json({ receipts: [] });
      }
      if (!isReceiptDeleted(data) && trashOnly) {
        return res.json({ receipts: [] });
      }
      return res.json({
        receipts: [
          stripSearchEmbedding(
            withTrashMeta(
              withForwardedFromNote(attachEmailPreview({ id: doc.id, ...data }))
            )
          ),
        ],
      });
    }

    if (category && category !== 'all') {
      receiptsRef = receiptsRef.where('category', '==', category);
    }

    // We cannot do case-insensitive substring search easily in Firestore, 
    // so we will just fetch and filter in memory if search is provided.
    // Or we could sort here if no search.

    const snapshot = await selectFields(receiptsRef, RECEIPT_LIST_FIELDS).get();
    let receipts = [];
    snapshot.forEach(doc => {
      const data = doc.data() || {};
      if (trashOnly ? !isReceiptDeleted(data) : isReceiptDeleted(data)) return;
      const { email_html, email_body, ...rest } = data;
      receipts.push(
        stripSearchEmbedding(
          withTrashMeta({
            id: doc.id,
            ...rest,
            has_email_html: Boolean(email_html) || rest.source === 'email-entry',
          })
        )
      );
    });

    if (search) {
      const lowerSearch = search.toLowerCase();
      receipts = receipts.filter(r => r.vendor_name && r.vendor_name.toLowerCase().includes(lowerSearch));
    }

    // Sort in memory (simplifies Firestore composite index requirements during early development)
    const effectiveSortBy = trashOnly && sortBy === 'created_at' ? 'deleted_at' : sortBy;
    receipts.sort((a, b) => {
      let valA = a[effectiveSortBy];
      let valB = b[effectiveSortBy];

      // If sorting by receipt_date, fallback to created_at
      if (effectiveSortBy === 'receipt_date') {
        if (!valA && valB) return sortOrder === 'desc' ? 1 : -1;
        if (valA && !valB) return sortOrder === 'desc' ? -1 : 1;
        if (!valA && !valB) {
          valA = a.created_at;
          valB = b.created_at;
        }
      }

      if (valA < valB) return sortOrder === 'desc' ? 1 : -1;
      if (valA > valB) return sortOrder === 'desc' ? -1 : 1;
      return 0;
    });

    res.json({ receipts, retention_days: trashOnly ? RETENTION_DAYS : undefined });
  } catch (error) {
    console.error('Error fetching receipts:', error);
    res.status(500).json({ error: 'Failed to fetch receipts' });
  }
});

// POST /api/receipts/manual
router.post('/manual', requireAuth, async (req, res) => {
  let receiptId = null;
  try {
    const uid = req.user.uid;
    const { vendorName, description, totalAmount, receiptDate, groupId, notes, tags } = req.body;

    const combinedNotes = [description, notes].filter(Boolean).join(" | ") || null;

    const receiptData = {
      user_id: uid,
      vendor_name: vendorName || null,
      total_amount: totalAmount !== undefined ? totalAmount : null,
      tags: Array.isArray(tags) && tags.length > 0 ? tags : [],
      confidence: 'high',
      image_pathname: `manual/${uid}/${Date.now()}`,
      notes: combinedNotes,
      receipt_date: normalizeReceiptDate(receiptDate),
      group_id: groupId || null,
      source: getManualReceiptSource(tags),
      currency: 'USD',
      processing_status: 'completed',
      created_at: new Date().toISOString()
    };

    const docRef = await db.collection('receipts').add(receiptData);
    receiptId = docRef.id;
    await detectPotentialDuplicateSafely(docRef.id);
    // Manual entries have no printed return policy - hook is a no-op for date reminders.
    await runPostReceiptHooksSafely(uid, docRef.id, {
      vendorName: receiptData.vendor_name,
      returnByDate: null,
      receiptType: 'expense',
    });
    const saved = await docRef.get();
    const savedData = saved.data() || {};
    await recordActivitySafely(req.user.uid, {
      action: ACTIVITY_ACTIONS.RECEIPT_CREATE_MANUAL,
      outcome: ACTIVITY_OUTCOMES.SUCCESS,
      source: activitySourceFromRequest(req),
      resourceId: receiptId,
    });
    res.json({
      success: true,
      receipt: stripSearchEmbedding({ id: saved.id, ...savedData }),
    });
  } catch (error) {
    console.error('Error creating manual receipt:', error);
    await recordActivitySafely(req.user.uid, {
      action: ACTIVITY_ACTIONS.RECEIPT_CREATE_MANUAL,
      outcome: ACTIVITY_OUTCOMES.FAILED,
      source: activitySourceFromRequest(req),
      resourceId: receiptId,
      errorCode: 'MANUAL_RECEIPT_CREATE_FAILED',
      httpStatus: 500,
    });
    res.status(500).json({ error: 'Failed to create manual receipt' });
  }
});

// NOTE: /api/receipts/background-upload is handled by routes/background-upload.js


// PATCH /api/receipts
router.patch('/', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const { id, vendor_name, total_amount, tags, receipt_date, group_id, notes, subtotal, tax_amount, tax_lines, tip_amount, line_items, currency, receipt_number, duplicate_status } = req.body;

    if (!id) return res.status(400).json({ error: 'Missing receipt ID' });

    const docRef = db.collection('receipts').doc(id);
    const doc = await docRef.get();

    const existing = doc.exists ? doc.data() : null;
    if (!doc.exists || existing.user_id !== uid) {
      return res.status(404).json({ error: 'Receipt not found' });
    }
    if (isReceiptDeleted(existing)) {
      return res.status(404).json({ error: 'Receipt not found' });
    }

    const updates = {};
    if (vendor_name !== undefined) updates.vendor_name = vendor_name;
    if (total_amount !== undefined) updates.total_amount = total_amount;
    if (tags !== undefined) updates.tags = tags;
    if (receipt_date !== undefined) updates.receipt_date = normalizeReceiptDate(receipt_date);
    if (group_id !== undefined) updates.group_id = group_id;
    if (notes !== undefined) updates.notes = notes;
    if (subtotal !== undefined) updates.subtotal = subtotal;
    if (tax_amount !== undefined) updates.tax_amount = tax_amount;
    if (tax_lines !== undefined) updates.tax_lines = tax_lines == null ? null : normalizeTaxLines(tax_lines);
    if (tip_amount !== undefined) updates.tip_amount = tip_amount;
    if (line_items !== undefined) updates.line_items = line_items;
    if (currency !== undefined) updates.currency = currency || null;
    if (receipt_number !== undefined) updates.receipt_number = receipt_number || null;

    await docRef.update(updates);
    const comparisonFieldsChanged = [
      vendor_name,
      total_amount,
      receipt_date,
      notes,
      line_items,
      currency,
      receipt_number,
      tags,
    ].some((value) => value !== undefined);

    if (comparisonFieldsChanged) {
      await detectPotentialDuplicateSafely(id, { force: true });
    } else if (duplicate_status === null || duplicate_status === 'dismissed') {
      await dismissPotentialDuplicate(id);
    }
    const updatedDoc = await docRef.get();
    const updatedData = updatedDoc.data() || {};
    await sweepBudgetsSafely(uid);

    res.json({ receipt: stripSearchEmbedding({ id: updatedDoc.id, ...updatedData }) });
  } catch (error) {
    console.error('Error updating receipt:', error);
    res.status(500).json({ error: 'Failed to update receipt' });
  }
});

// POST /api/receipts/restore - restore a soft-deleted receipt from the recycle bin
router.post('/restore', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const id = req.body?.id;
    if (!id) return res.status(400).json({ error: 'Missing receipt ID' });

    const docRef = db.collection('receipts').doc(id);
    const doc = await docRef.get();
    const data = doc.exists ? doc.data() : null;

    if (!doc.exists || data.user_id !== uid) {
      return res.status(404).json({ error: 'Receipt not found' });
    }
    if (!isReceiptDeleted(data)) {
      return res.status(400).json({ error: 'Receipt is not in the recycle bin' });
    }

    await restoreReceiptDoc(docRef);
    await detectPotentialDuplicateSafely(id, { force: true });
    await sweepBudgetsSafely(uid);

    const restored = await docRef.get();
    res.json({
      success: true,
      receipt: stripSearchEmbedding({ id: restored.id, ...restored.data() }),
    });
  } catch (error) {
    console.error('Error restoring receipt:', error);
    res.status(500).json({ error: 'Failed to restore receipt' });
  }
});

// DELETE /api/receipts/purge - permanently delete a soft-deleted receipt
router.delete('/purge', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const id = req.body?.id || req.query?.id;
    if (!id) return res.status(400).json({ error: 'Missing receipt ID' });

    const docRef = db.collection('receipts').doc(id);
    const doc = await docRef.get();
    const data = doc.exists ? doc.data() : null;

    if (!doc.exists || data.user_id !== uid) {
      return res.status(404).json({ error: 'Receipt not found' });
    }
    if (!isReceiptDeleted(data)) {
      return res.status(400).json({ error: 'Receipt is not in the recycle bin' });
    }

    await permanentlyDeleteReceiptDoc(docRef, uid, id, data);
    res.json({ success: true });
  } catch (error) {
    console.error('Error permanently deleting receipt:', error);
    res.status(500).json({ error: 'Failed to permanently delete receipt' });
  }
});

// DELETE /api/receipts - soft-delete (move to recycle bin)
router.delete('/', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const id = req.body?.id || req.query?.id;

    if (!id) return res.status(400).json({ error: 'Missing receipt ID' });

    const docRef = db.collection('receipts').doc(id);
    const doc = await docRef.get();
    const data = doc.exists ? doc.data() : null;

    if (!doc.exists || data.user_id !== uid) {
      return res.status(404).json({ error: 'Receipt not found' });
    }

    if (isReceiptDeleted(data)) {
      return res.json({ success: true, alreadyDeleted: true });
    }

    await softDeleteReceiptDoc(docRef, uid, id);
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting receipt:', error);
    res.status(500).json({ error: 'Failed to delete receipt' });
  }
});

// PATCH & POST /api/receipts/:id/image - upload/attach image to existing receipt
const handleReceiptImageUpload = async (req, res) => {
  try {
    const uid = req.user.uid;
    const { id } = req.params;

    if (!id) return res.status(400).json({ error: 'Missing receipt ID' });
    if (!req.file) return res.status(400).json({ error: 'No image file provided' });

    const docRef = db.collection('receipts').doc(id);
    const doc = await docRef.get();

    const existing = doc.exists ? doc.data() : null;
    if (!doc.exists || existing.user_id !== uid || isReceiptDeleted(existing)) {
      return res.status(404).json({ error: 'Receipt not found' });
    }

    const mediaType = req.file.mimetype || 'image/jpeg';
    const originalName = req.file.originalname || 'receipt.jpg';
    const pathname = `receipts/${uid}/${Date.now()}-${originalName}`;
    const fileHash = hashFile(req.file.buffer);

    await saveFile(pathname, req.file.buffer, mediaType);

    // Update receipt record in Firestore
    const imageUpdate = {
      image_pathname: pathname,
      media_type: mediaType,
      file_hash: fileHash,
    };
    try {
      const { createReceiptThumbnail } = require('../services/receipt-thumbnail');
      const thumb = await createReceiptThumbnail({
        userId: uid,
        receiptId: id,
        buffer: req.file.buffer,
        mediaType,
        filename: pathname,
      });
      if (thumb) Object.assign(imageUpdate, thumb);
    } catch (thumbErr) {
      console.warn('[receipts] thumbnail failed:', thumbErr.message);
    }
    await docRef.update(imageUpdate);

    const updatedDoc = await docRef.get();
    res.json({
      success: true,
      receipt: { id: updatedDoc.id, ...updatedDoc.data() },
    });
  } catch (error) {
    console.error('Error attaching image to receipt:', error);
    res.status(500).json({ error: error.message || 'Failed to upload image' });
  }
};

router.patch('/:id/image', requireAuth, multipart.single('file'), handleReceiptImageUpload);
router.post('/:id/image', requireAuth, multipart.single('file'), handleReceiptImageUpload);

module.exports = router;

