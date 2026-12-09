-- Add receipt_type column to receipts table
-- Values: 'expense' (default) or 'return'
ALTER TABLE receipts 
ADD COLUMN IF NOT EXISTS receipt_type TEXT DEFAULT 'expense' CHECK (receipt_type IN ('expense', 'return'));
