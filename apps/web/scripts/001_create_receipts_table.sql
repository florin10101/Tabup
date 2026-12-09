-- Create receipts table to store parsed receipt data
CREATE TABLE IF NOT EXISTS public.receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  vendor_name TEXT,
  total_amount DECIMAL(10, 2),
  category TEXT DEFAULT 'uncategorized',
  confidence TEXT CHECK (confidence IN ('high', 'medium', 'low')),
  image_pathname TEXT NOT NULL,
  notes TEXT,
  receipt_date DATE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create index for faster queries by user
CREATE INDEX IF NOT EXISTS idx_receipts_user_id ON public.receipts(user_id);
CREATE INDEX IF NOT EXISTS idx_receipts_created_at ON public.receipts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_receipts_category ON public.receipts(category);

-- Enable Row Level Security
ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;

-- Policy: Users can only view their own receipts
CREATE POLICY "receipts_select_own" ON public.receipts 
  FOR SELECT USING (auth.uid() = user_id);

-- Policy: Users can only insert their own receipts
CREATE POLICY "receipts_insert_own" ON public.receipts 
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Policy: Users can only update their own receipts
CREATE POLICY "receipts_update_own" ON public.receipts 
  FOR UPDATE USING (auth.uid() = user_id);

-- Policy: Users can only delete their own receipts
CREATE POLICY "receipts_delete_own" ON public.receipts 
  FOR DELETE USING (auth.uid() = user_id);

-- Function to automatically update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger to auto-update updated_at
DROP TRIGGER IF EXISTS receipts_updated_at ON public.receipts;
CREATE TRIGGER receipts_updated_at
  BEFORE UPDATE ON public.receipts
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();
