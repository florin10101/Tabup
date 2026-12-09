# Twilio SMS and MMS ingestion

Tab Up treats one inbound SMS or MMS as one or more receipts. A text message
may contain multiple line items. An image or PDF is processed as a scanned
receipt. The sender must first verify their phone number in Tab Up.

## Environment

Copy the Twilio values into `apps/backend/.env`:

```text
TWILIO_ACCOUNT_SID=AC...
TWILIO_AUTH_TOKEN=...
TWILIO_PHONE_NUMBER=+15742030958
TWILIO_VERIFY_SERVICE_SID=VA...
TWILIO_WEBHOOK_URL=https://public-host.example/api/webhooks/twilio
OPENAI_API_KEY=...
# Optional model override:
OPENAI_MODEL=gpt-6-luna
```

`TWILIO_WEBHOOK_URL` must exactly match the URL configured in Twilio because
the complete URL is part of Twilio's request signature. Never expose these
values in either frontend application.

Install the backend dependency from the repository root:

```powershell
npm install
```

## Twilio Console

After the backend has a public HTTPS URL, open the active Twilio phone number
and configure **A message comes in** as:

```text
Handler: Webhook
Method: HTTP POST
URL: https://public-host.example/api/webhooks/twilio
```

For local development, expose port 8000 through an HTTPS tunnel and use the
tunnel URL for both the Console webhook and `TWILIO_WEBHOOK_URL`.

## Data flow

1. `POST /api/settings/phone-aliases` sends a Twilio Verify code.
2. `POST /api/settings/phone-aliases/verify` approves the sender mapping.
3. Twilio sends inbound SMS/MMS data to `POST /api/webhooks/twilio`.
4. The signature is verified and `inbound_sms_events/{MessageSid}` is created.
5. The background worker resolves the verified sender and runs AI extraction.
6. `receipts/sms_{MessageSid}` is created exactly once for a text message or a
   single image/PDF. Additional MMS attachments use `sms_{MessageSid}_{index}`.

Missing values remain blank and add the `Needs Review` tag. When OpenAI is
not configured, recognizable expense text becomes a review draft rather than
fabricated financial data. Image and PDF messages use the same extraction
pipeline as email and in-app uploads.

## Smoke test

After verifying the sender phone in Tab Up, send:

```text
Keells: sugar 1kg Rs. 400, milk 2 bottles Rs. 1200, total Rs. 1600
```

Then send a receipt photo or PDF to the same Twilio number.

Confirm the Twilio Messaging log reports a successful webhook, the Firestore
event reaches `completed`, and the receipts appear for the sender's Tab Up
account. Photos and PDFs should show a preview; text-only messages should not.
