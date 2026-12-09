-- Migration: Add line items support to receipts
-- This adds granular line item tracking with quantity, price, and totals
-- Also adds subtotal, tax, and tip fields to the receipts table

-- Add new columns to receipts table for totals breakdown
ALTER TABLE receipts 
ADD COLUMN IF NOT EXISTS subtotal DECIMAL(10, 2),
ADD COLUMN IF NOT EXISTS tax_amount DECIMAL(10, 2),
ADD COLUMN IF NOT EXISTS tip_amount DECIMAL(10, 2);

-- Create the receipt_line_items table
CREATE TABLE IF NOT EXISTS receipt_line_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id UUID NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  quantity DECIMAL(10, 3) DEFAULT 1,
  unit_price DECIMAL(10, 2),
  total_price DECIMAL(10, 2) NOT NULL,
  sort_order INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create index for faster lookups by receipt
CREATE INDEX IF NOT EXISTS idx_receipt_line_items_receipt_id ON receipt_line_items(receipt_id);

-- Enable RLS on the new table
ALTER TABLE receipt_line_items ENABLE ROW LEVEL SECURITY;

-- RLS policy: users can only see line items for their own receipts
CREATE POLICY "Users can view their own receipt line items"
  ON receipt_line_items
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM receipts 
      WHERE receipts.id = receipt_line_items.receipt_id 
      AND receipts.user_id = auth.uid()
    )
  );

-- RLS policy: users can insert line items for their own receipts
CREATE POLICY "Users can insert their own receipt line items"
  ON receipt_line_items
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM receipts 
      WHERE receipts.id = receipt_line_items.receipt_id 
      AND receipts.user_id = auth.uid()
    )
  );

-- RLS policy: users can update line items for their own receipts
CREATE POLICY "Users can update their own receipt line items"
  ON receipt_line_items
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM receipts 
      WHERE receipts.id = receipt_line_items.receipt_id 
      AND receipts.user_id = auth.uid()
    )
  );

-- RLS policy: users can delete line items for their own receipts
CREATE POLICY "Users can delete their own receipt line items"
  ON receipt_line_items
  FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM receipts 
      WHERE receipts.id = receipt_line_items.receipt_id 
      AND receipts.user_id = auth.uid()
    )
  );

-- Add comment for documentation
COMMENT ON TABLE receipt_line_items IS 'Individual line items for receipts with quantity and price tracking';
COMMENT ON COLUMN receipts.subtotal IS 'Sum of line items before tax and tip';
COMMENT ON COLUMN receipts.tax_amount IS 'Tax amount extracted from receipt';
COMMENT ON COLUMN receipts.tip_amount IS 'Tip/gratuity amount if applicable';
