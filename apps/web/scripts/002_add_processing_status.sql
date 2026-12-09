-- Add processing status columns for background receipt processing
-- This migration adds support for receipts that are uploaded immediately but processed
-- in the background via waitUntil(), allowing users to navigate away while processing continues

ALTER TABLE public.receipts 
ADD COLUMN IF NOT EXISTS processing_status TEXT DEFAULT 'completed' 
  CHECK (processing_status IN ('pending', 'processing', 'completed', 'failed'));

ALTER TABLE public.receipts 
ADD COLUMN IF NOT EXISTS processing_error TEXT;

ALTER TABLE public.receipts 
ADD COLUMN IF NOT EXISTS media_type TEXT;

-- Create partial index for efficiently querying pending/processing receipts
-- This helps the polling mechanism find receipts that need status updates
CREATE INDEX IF NOT EXISTS idx_receipts_processing_status ON public.receipts(processing_status) 
WHERE processing_status IN ('pending', 'processing');

COMMENT ON COLUMN public.receipts.processing_status IS 'Background processing state: pending (uploaded, awaiting AI), processing (AI parsing in progress), completed (done), failed (error occurred)';
COMMENT ON COLUMN public.receipts.processing_error IS 'Error message if processing_status is failed';
COMMENT ON COLUMN public.receipts.media_type IS 'Original file MIME type (e.g., image/jpeg, application/pdf) for AI parsing';
