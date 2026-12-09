import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!supabaseUrl || !supabaseServiceKey) {
  console.error('Missing Supabase credentials')
  process.exit(1)
}

const supabase = createClient(supabaseUrl, supabaseServiceKey)

async function runMigration() {
  try {
    console.log('Starting migration: Adding line items table...')

    // 1. Add new columns to receipts table
    console.log('Adding subtotal, tax_amount, tip_amount to receipts table...')
    const { error: alterError } = await supabase.rpc('exec', {
      sql: `
        ALTER TABLE receipts 
        ADD COLUMN IF NOT EXISTS subtotal DECIMAL(10, 2),
        ADD COLUMN IF NOT EXISTS tax_amount DECIMAL(10, 2),
        ADD COLUMN IF NOT EXISTS tip_amount DECIMAL(10, 2)
      `
    })

    if (alterError && !alterError.message.includes('already exists')) {
      console.log('Note: Could not add columns via RPC. Will use direct SQL execution.')
    }

    // 2. Create receipt_line_items table
    console.log('Creating receipt_line_items table...')
    const { error: createTableError } = await supabase.rpc('exec', {
      sql: `
        CREATE TABLE IF NOT EXISTS receipt_line_items (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          receipt_id UUID NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
          item_name VARCHAR(255) NOT NULL,
          quantity DECIMAL(10, 2) NOT NULL DEFAULT 1,
          unit_price DECIMAL(10, 2) NOT NULL,
          total_price DECIMAL(10, 2) NOT NULL,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_receipt_line_items_receipt_id ON receipt_line_items(receipt_id);
      `
    })

    if (createTableError && !createTableError.message.includes('already exists')) {
      console.log('Note: Could not create table via RPC. Will use direct Supabase client.')
    }

    // Try using raw query execution
    console.log('Executing migration using raw SQL...')
    const { error: execError } = await supabase.rpc('exec', {
      sql: `
        BEGIN;
        
        ALTER TABLE receipts 
        ADD COLUMN IF NOT EXISTS subtotal DECIMAL(10, 2),
        ADD COLUMN IF NOT EXISTS tax_amount DECIMAL(10, 2),
        ADD COLUMN IF NOT EXISTS tip_amount DECIMAL(10, 2);
        
        CREATE TABLE IF NOT EXISTS receipt_line_items (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          receipt_id UUID NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
          item_name VARCHAR(255) NOT NULL,
          quantity DECIMAL(10, 2) NOT NULL DEFAULT 1,
          unit_price DECIMAL(10, 2) NOT NULL,
          total_price DECIMAL(10, 2) NOT NULL,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        );
        
        CREATE INDEX IF NOT EXISTS idx_receipt_line_items_receipt_id ON receipt_line_items(receipt_id);
        
        COMMIT;
      `
    })

    if (execError) {
      console.log('RPC method not available. Please run the SQL migration manually or check Supabase setup.')
      console.log('Error details:', execError.message)
    } else {
      console.log('✓ Migration completed successfully!')
    }

    process.exit(0)
  } catch (error) {
    console.error('Migration failed:', error)
    process.exit(1)
  }
}

runMigration()
