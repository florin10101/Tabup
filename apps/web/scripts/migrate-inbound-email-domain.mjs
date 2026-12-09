import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!supabaseUrl || !supabaseServiceKey) {
  console.error('Missing Supabase credentials')
  process.exit(1)
}

const supabase = createClient(supabaseUrl, supabaseServiceKey)

async function migrateInboundEmailDomain() {
  try {
    console.log('Starting inbound email domain migration...')
    console.log('Updating @resend.fkh1.com addresses to @mail.receipt-ly.app')

    // Get all records with old domain
    const { data: oldRecords, error: fetchError } = await supabase
      .from('inbound_email_addresses')
      .select('id, inbound_email')
      .like('inbound_email', '%@resend.fkh1.com')

    if (fetchError) {
      throw new Error(`Failed to fetch records: ${fetchError.message}`)
    }

    console.log(`Found ${oldRecords?.length || 0} records with old domain`)

    if (!oldRecords || oldRecords.length === 0) {
      console.log('No records to migrate')
      process.exit(0)
    }

    // Update each record
    for (const record of oldRecords) {
      const newEmail = record.inbound_email.replace('@resend.fkh1.com', '@mail.receipt-ly.app')
      
      const { error: updateError } = await supabase
        .from('inbound_email_addresses')
        .update({ inbound_email: newEmail })
        .eq('id', record.id)

      if (updateError) {
        console.error(`Failed to update ${record.id}: ${updateError.message}`)
      } else {
        console.log(`✓ Updated: ${record.inbound_email} → ${newEmail}`)
      }
    }

    console.log('Migration complete!')
    process.exit(0)
  } catch (error) {
    console.error('Migration failed:', error)
    process.exit(1)
  }
}

migrateInboundEmailDomain()
