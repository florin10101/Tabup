-- Create email_aliases table for linking multiple sender emails to one account
CREATE TABLE IF NOT EXISTS email_aliases (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(email)
);

-- Index for fast lookup by email (used in webhook)
CREATE INDEX IF NOT EXISTS idx_email_aliases_email ON email_aliases(email);

-- Index for listing user's aliases
CREATE INDEX IF NOT EXISTS idx_email_aliases_user_id ON email_aliases(user_id);

-- Enable RLS
ALTER TABLE email_aliases ENABLE ROW LEVEL SECURITY;

-- Users can only see their own aliases
CREATE POLICY "Users can view own aliases" ON email_aliases
  FOR SELECT USING (auth.uid() = user_id);

-- Users can insert their own aliases
CREATE POLICY "Users can insert own aliases" ON email_aliases
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Users can delete their own aliases
CREATE POLICY "Users can delete own aliases" ON email_aliases
  FOR DELETE USING (auth.uid() = user_id);
