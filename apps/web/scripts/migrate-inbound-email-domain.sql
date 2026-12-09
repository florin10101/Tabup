-- Migration: Update inbound email addresses to use new domain
-- Changes all existing inbound_email_addresses to use mail.receipt-ly.app

UPDATE inbound_email_addresses
SET email_address = REPLACE(email_address, '@resend.fkh1.com', '@mail.receipt-ly.app')
WHERE email_address LIKE '%@resend.fkh1.com';

-- Verify the update
SELECT COUNT(*) as updated_records FROM inbound_email_addresses WHERE email_address LIKE '%@mail.receipt-ly.app';
