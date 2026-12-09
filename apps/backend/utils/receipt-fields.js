/**
 * Firestore select() allowlists for hot receipt reads.
 * select() cannot exclude fields, so these lists name everything the caller
 * uses and leave out the large ones.
 *
 * email_html can be 400k characters. email_body, search_embedding, and
 * line_item_embeddings are the other fields that dominate the download.
 * GET /api/receipts?id= does not use these lists; that read stays complete.
 * Duplicate scans use RECEIPT_LIST_FIELDS so cleanup does not download
 * email bodies or embeddings.
 */

const OMITTED_HEAVY_RECEIPT_FIELDS = [
  'email_html',
  'email_body',
  'search_embedding',
  'line_item_embeddings',
];

/** Fields the activity list, recycle bin, filters, and duplicate comparison read. */
const RECEIPT_LIST_FIELDS = [
  'user_id',
  'vendor_name',
  'total_amount',
  'subtotal',
  'tax_amount',
  'tax_lines',
  'tip_amount',
  'receipt_date',
  'currency',
  'receipt_number',
  'tags',
  'category',
  'confidence',
  'line_items',
  'receipt_type',
  'return_by_date',
  'return_info',
  'processing_status',
  'processing_error',
  'image_pathname',
  'extra_pathnames',
  'thumbnail_url',
  'thumbnail_pathname',
  'media_type',
  'notes',
  'description',
  'group_id',
  'group_name',
  'source',
  'file_hash',
  'created_at',
  'is_deleted',
  'deleted_at',
  'normalized_vendor',
  'normalized_receipt_date',
  'normalized_currency',
  'duplicate_check_version',
  'duplicate_checked_at',
  'duplicate_status',
  'duplicate_of',
  'duplicate_confidence',
  'duplicate_score',
  'duplicate_reason',
  'source_email_id',
  'sender_email',
  'recipient_email',
  'email_sender_display',
  'email_recipient_display',
  'email_subject',
  'email_received_at',
  'twilio_message_sid',
  'sender_phone',
  'recipient_phone',
];

/** Fields listReceiptsForBudgetCheck copies into the monitor engine. */
const RECEIPT_BUDGET_FIELDS = [
  'vendor_name',
  'total_amount',
  'tags',
  'category',
  'group_id',
  'group_name',
  'notes',
  'tax_amount',
  'tip_amount',
  'receipt_date',
  'created_at',
  'receipt_type',
  'duplicate_status',
  'processing_status',
  'line_items',
  'is_deleted',
  'deleted_at',
];

/** Fields the vendor/tag suggestion query counts. */
const RECEIPT_SUGGESTION_FIELDS = [
  'vendor_name',
  'tags',
  'processing_status',
  'duplicate_status',
  'is_deleted',
  'deleted_at',
];

function selectFields(query, fields) {
  return query.select(...fields);
}

module.exports = {
  OMITTED_HEAVY_RECEIPT_FIELDS,
  RECEIPT_LIST_FIELDS,
  RECEIPT_BUDGET_FIELDS,
  RECEIPT_SUGGESTION_FIELDS,
  selectFields,
};
