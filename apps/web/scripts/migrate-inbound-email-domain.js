import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://xaniwwkhlqrqwjtxhyfx.supabase.co'
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!supabaseKey) {
  console.error('[v0] Missing SUPABASE_SERVICE_ROLE_KEY - set this environment variable')
  console.error('[v0] You can find it in your Supabase project settings under API')
  process.exit(1)
}

const supabase = createClient(supabaseUrl, supabaseKey)

async function migrateInboundEmails() {
  try {
    console.log('[v0] Starting inbound email domain migration...')
    console.log('[v0] Connecting to:', supabaseUrl)

    // Fetch all inbound email addresses
    const { data, error: fetchError } = await supabase
      .from('inbound_email_addresses')
      .select('id, email')

    if (fetchError) {
      console.error('[v0] Error fetching emails:', fetchError)
      process.exit(1)
    }

    if (!data || data.length === 0) {
      console.log('[v0] No inbound email addresses found to migrate')
      process.exit(0)
    }

    console.log(`[v0] Found ${data.length} email addresses to migrate`)

    // Update each email to use new domain
    let updated = 0
    for (const record of data) {
      if (record.email.includes('@resend.fkh1.com')) {
        const newEmail = record.email.replace('@resend.fkh1.com', '@mail.receipt-ly.app')
        
        const { error: updateError } = await supabase
          .from('inbound_email_addresses')
          .update({ email: newEmail })
          .eq('id', record.id)

        if (updateError) {
          console.error(`[v0] Error updating ${record.email}:`, updateError)
        } else {
          console.log(`[v0] Updated: ${record.email} → ${newEmail}`)
          updated++
        }
      }
    }

    console.log(`[v0] Migration complete! Updated ${updated} email addresses.`)
    process.exit(0)
  } catch (error) {
    console.error('[v0] Unexpected error:', error)
    process.exit(1)
  }
}

migrateInboundEmails()
