const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const {
  OMITTED_HEAVY_RECEIPT_FIELDS,
  RECEIPT_LIST_FIELDS,
  RECEIPT_BUDGET_FIELDS,
  RECEIPT_SUGGESTION_FIELDS,
} = require('../utils/receipt-fields');
const { shouldSkipReadSweep, READ_SWEEP_INTERVAL_MS } = require('../services/monitors/read-sweep');
const {
  firebaseDownloadUrl,
  localThumbnailFileUrl,
  renderPreviewJpeg,
  canPreviewPath,
} = require('../services/receipt-thumbnail');

const REQUIRED_LIST_FIELDS = [
  'line_items',
  'total_amount',
  'subtotal',
  'tax_amount',
  'tip_amount',
  'tags',
  'receipt_date',
  'created_at',
  'image_pathname',
  'duplicate_status',
  'duplicate_of',
  'duplicate_reason',
  'processing_status',
  'processing_error',
  'thumbnail_url',
];

describe('receipt field masks', () => {
  it('omits the heavy fields from every hot read', () => {
    for (const fields of [RECEIPT_LIST_FIELDS, RECEIPT_BUDGET_FIELDS, RECEIPT_SUGGESTION_FIELDS]) {
      for (const heavy of OMITTED_HEAVY_RECEIPT_FIELDS) {
        assert.equal(fields.includes(heavy), false, heavy);
      }
    }
  });

  it('keeps the fields the activity list and monitor engine read', () => {
    for (const field of REQUIRED_LIST_FIELDS) {
      assert.equal(RECEIPT_LIST_FIELDS.includes(field), true, field);
    }
    for (const field of ['line_items', 'total_amount', 'tags', 'receipt_date', 'duplicate_status', 'processing_status']) {
      assert.equal(RECEIPT_BUDGET_FIELDS.includes(field), true, field);
    }
    assert.deepEqual(RECEIPT_SUGGESTION_FIELDS, [
      'vendor_name',
      'tags',
      'processing_status',
      'duplicate_status',
      'is_deleted',
      'deleted_at',
    ]);
  });
});

describe('read-path sweep debounce', () => {
  it('skips a sweep that is under 60 seconds old and runs again at the boundary', () => {
    const now = Date.parse('2026-11-30T15:33:00.000Z');
    assert.equal(shouldSkipReadSweep(new Date(now - 1000).toISOString(), now), true);
    assert.equal(shouldSkipReadSweep(new Date(now - (READ_SWEEP_INTERVAL_MS - 1)).toISOString(), now), true);
    assert.equal(shouldSkipReadSweep(new Date(now - READ_SWEEP_INTERVAL_MS).toISOString(), now), false);
    assert.equal(shouldSkipReadSweep(null, now), false);
    assert.equal(shouldSkipReadSweep('', now), false);
  });
});

describe('receipt thumbnails', () => {
  it('builds an img URL without putting the original on a public path', () => {
    const url = firebaseDownloadUrl('receiptly-8440b.firebasestorage.app', 'receipts/u1/thumbnails/r1.jpg', 'token-1');
    assert.match(url, /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/receiptly-8440b\.firebasestorage\.app\/o\/receipts%2Fu1%2Fthumbnails%2Fr1\.jpg\?alt=media&token=token-1$/);
    assert.equal(
      localThumbnailFileUrl('receipts/u1/thumbnails/r1.jpg'),
      '/api/receipts/file?pathname=receipts%2Fu1%2Fthumbnails%2Fr1.jpg',
    );
    assert.equal(canPreviewPath('manual/u1/1'), false);
    assert.equal(canPreviewPath('receipts/u1/photo.jpg'), true);
  });

  it('renders a small jpeg for a photo and for the first page of a PDF', async () => {
    const sharp = require('sharp');
    const photo = await sharp({
      create: { width: 1200, height: 1600, channels: 3, background: { r: 40, g: 90, b: 160 } },
    }).jpeg().toBuffer();
    const photoPreview = await renderPreviewJpeg(photo, 'image/jpeg', 'receipts/u1/photo.jpg');
    assert.ok(photoPreview);
    assert.ok(photoPreview.length < photo.length);
    assert.equal(photoPreview[0], 0xff);
    assert.equal(photoPreview[1], 0xd8);
    const meta = await sharp(photoPreview).metadata();
    assert.ok(meta.width <= 480);
    assert.ok(meta.height <= 800);

    const pdf = await PDFDocument.create();
    const page = pdf.addPage([400, 600]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    page.drawText('Preview', { x: 40, y: 300, size: 24, font });
    const pdfPreview = await renderPreviewJpeg(Buffer.from(await pdf.save()), 'application/pdf', 'receipts/u1/scan.pdf');
    assert.ok(pdfPreview);
    assert.ok(pdfPreview.length < 200_000);
    assert.equal(pdfPreview[0], 0xff);
    assert.equal(await renderPreviewJpeg(photo, 'image/jpeg', 'manual/u1/1'), null);
  });
});
