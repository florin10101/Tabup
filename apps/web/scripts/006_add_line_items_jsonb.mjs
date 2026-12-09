import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!supabaseUrl || !supabaseServiceKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}

const supabase = createClient(supabaseUrl, supabaseServiceKey)

async function runMigration() {
  console.log('Running migration: Add line_items JSONB column to receipts...')

  // Add columns one at a time to handle "already exists" gracefully
  const columns = [
    { name: 'subtotal', type: 'DECIMAL(10, 2)' },
    { name: 'tax_amount', type: 'DECIMAL(10, 2)' },
    { name: 'tip_amount', type: 'DECIMAL(10, 2)' },
    { name: 'line_items', type: "JSONB DEFAULT '[]'::jsonb" },
  ]

  for (const col of columns) {
    const { error } = await supabase.rpc('exec_sql', {
      sql: `ALTER TABLE receipts ADD COLUMN IF NOT EXISTS ${col.name} ${col.type};`
    }).maybeSingle()
    
    if (error) {
      // Try direct SQL if RPC not available
      console.log(`Note: Could not add ${col.name} via RPC, may need manual migration`)
    } else {
      console.log(`Added column: ${col.name}`)
    }
  }

  console.log('')
  console.log('Migration complete!')
  console.log('')
  console.log('If columns were not added automatically, run this SQL in your Supabase dashboard:')
  console.log('')
  console.log(`ALTER TABLE receipts 
ADD COLUMN IF NOT EXISTS subtotal DECIMAL(10, 2),
ADD COLUMN IF NOT EXISTS tax_amount DECIMAL(10, 2),
ADD COLUMN IF NOT EXISTS tip_amount DECIMAL(10, 2),
ADD COLUMN IF NOT EXISTS line_items JSONB DEFAULT '[]'::jsonb;`)
}

runMigration().catch(console.error)
