-- Migration: Add line items and amount breakdown to receipts table
-- Using JSONB for line_items to keep it simple and avoid separate table management

-- Add new columns to receipts table
ALTER TABLE receipts 
ADD COLUMN IF NOT EXISTS subtotal DECIMAL(10, 2),
ADD COLUMN IF NOT EXISTS tax_amount DECIMAL(10, 2),
ADD COLUMN IF NOT EXISTS tip_amount DECIMAL(10, 2),
ADD COLUMN IF NOT EXISTS line_items JSONB DEFAULT '[]'::jsonb;

-- Add comments for documentation
COMMENT ON COLUMN receipts.subtotal IS 'Sum of line items before tax and tip';
COMMENT ON COLUMN receipts.tax_amount IS 'Tax amount extracted from receipt';
COMMENT ON COLUMN receipts.tip_amount IS 'Tip/gratuity amount if applicable';
COMMENT ON COLUMN receipts.line_items IS 'Array of line items [{name, quantity, unitPrice, total}]';
