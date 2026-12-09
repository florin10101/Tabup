-- Add file_hash column for duplicate detection
ALTER TABLE public.receipts 
ADD COLUMN IF NOT EXISTS file_hash TEXT;

-- Create a unique index on user_id + file_hash to prevent duplicate files per user
CREATE UNIQUE INDEX IF NOT EXISTS idx_receipts_user_file_hash 
ON public.receipts(user_id, file_hash) 
WHERE file_hash IS NOT NULL;

-- Create a composite index for metadata-based duplicate detection
-- (same vendor, amount, and date within the same user)
CREATE INDEX IF NOT EXISTS idx_receipts_metadata_duplicate 
ON public.receipts(user_id, vendor_name, total_amount, receipt_date);
