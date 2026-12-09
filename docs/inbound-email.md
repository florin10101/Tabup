# Inbound email receipts (Firebase + Resend)

This app should support submitting receipts by email, not only by upload.

1. Each signed-up user gets a unique inbound email address.
2. Users send receipt images from their personal email to that address.
3. When mail arrives, the image is submitted into the app as a pending receipt and processed like a normal upload.

The POC in `v0-6789676769678-main` implemented this with Resend, a custom domain, and Vercel. The current app is on Firebase (Functions, Hosting, Firestore, Storage) and does not have a domain yet.

## How the POC actually works

It does **not** create a real mailbox per user at Resend. Resend is a **catch-all** on one inbound domain. The app invents a unique local-part, stores it, and later matches the `To:` address.

Flow:

1. User opens Settings → `GET`/`POST /api/settings/inbound-email` allocates something like `r4821@mail.tabup.co` (random unique `r` + 4 digits).
2. That string is stored in Firestore (`inbound_emails/{uid}`). Nothing is provisioned at Resend.
3. User emails a photo from Gmail/Outlook **to that address**.
4. MX for `mail.tabup.co` points at Resend, so **any** address on that domain is received.
5. Resend POSTs `email.received` to `https://<vercel-app>/api/webhooks/resend`. The body is **metadata only** (`from`, `to`, `email_id`, attachment ids).
6. The webhook:
   - Verifies the Svix signature
   - Looks up the user by `to` (inbound address), then by sender email / aliases, then (POC extra) identity signals on the receipt
   - Fetches body + attachments from `https://api.resend.com/emails/receiving/{email_id}`
   - Uploads files, creates a **pending** receipt, runs AI in the background

So the “unique email” is just a routing key. Resend never needs one inbox per user.

POC sources:

- Address assignment: `v0-6789676769678-main/app/api/settings/inbound-email/route.ts`
- Webhook: `v0-6789676769678-main/app/api/webhooks/resend/route.ts`

## What already exists on Firebase

| Piece | Status |
|---|---|
| Unique address on signup/settings | `GET`/`POST /api/settings/inbound-email` writes a random unique `r` + 4 digit address at `inbound_emails/{uid}` |
| Settings + home UI to copy the address | Present |
| Email aliases (allowed *from* addresses) | Present |
| Webhook route | Receives Resend `email.received`, resolves user by `To:`, creates pending receipts |
| Upload → Storage → pending Firestore doc → `processReceipt` trigger | Working for camera/file upload |

Current files:

- `apps/backend/routes/settings.js` - inbound email + aliases
- `apps/backend/routes/webhooks.js` - Resend stub
- `apps/backend/routes/background-upload.js` - the pipeline email should reuse
- `apps/backend/services/process-receipt.js` - AI extraction on pending receipts
- `apps/backend/utils/storage.js` - Firebase Storage (local disk fallback in dev)
- `apps/backend/index.js` - Hosting rewrite target; `processReceipt` Firestore trigger
- `firebase.json` - `/api/**` → Cloud Function `api`

The right design is: **the email webhook should do the same as `background-upload`**, then let the existing Firestore trigger parse the image.

```mermaid
sequenceDiagram
  participant User as User Gmail
  participant Resend as Resend inbound
  participant Fn as Cloud Function /api/webhooks/resend
  participant FS as Firestore
  participant Storage as Firebase Storage
  participant AI as processReceipt trigger

  User->>Resend: send image to r0001@mail.tabup.co
  Resend->>Fn: email.received webhook
  Fn->>Resend: GET /emails/receiving/{id} + attachments
  Fn->>Storage: saveFile(receipts/{uid}/...)
  Fn->>FS: receipts.add({ processing_status: pending })
  FS->>AI: onDocumentCreated
  AI->>FS: vendor, total, line items
```

Vercel vs Firebase only changes **where the webhook lives** and **where the file is stored** (Vercel Blob → Firebase Storage). Resend stays.

## Domain vs Firebase hosting

You do **not** need a custom domain for Firebase Hosting. You **do** need an inbound mail host (Resend-managed or your own) for unique addresses.

Firebase Hosting already gives Resend a public HTTPS URL, for example:

`https://<project>.web.app/api/webhooks/resend`

No custom domain is required for that. Firebase also **cannot** receive SMTP mail. Functions / Hosting / Firestore / Storage have no inbound mailbox.

For the **mail domain**, two options:

### A. No domain yet (fine for bringing this up)

Use Resend’s free managed catch-all, e.g. `r1234@cool-hedgehog.resend.app`.

Any local-part on that host is received. Addresses look less branded, but the feature works with zero DNS.

### B. Production (same as the POC)

Buy a cheap domain, add it in Resend, put the inbound MX on a **subdomain** (`mail.yourdomain.com` or `inbound.yourdomain.com`), not the root if you also use that domain for normal email. Then addresses look like `r1234@mail.yourdomain.com`.

Do not put Resend MX on the same host as Google Workspace / Microsoft 365 unless you intend to steal all mail for that host.

When you later buy a domain, change `RESEND_INBOUND_DOMAIN`, add MX on `mail.`, and rewrite stored addresses (same idea as the POC migration scripts).

## What to implement

### 1. DNS / Resend (ops, not code)

1. In Resend → Receiving, either copy the `*.resend.app` host **or** verify a subdomain and add the MX they show.
2. Add a webhook: event `email.received`, URL `https://<your-firebase-hosting>/api/webhooks/resend`.
3. Store as Cloud Functions secrets: `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `RESEND_INBOUND_DOMAIN`.

Resend docs:

- Receiving overview: https://resend.com/docs/dashboard/receiving/introduction
- Custom domains / MX: https://resend.com/docs/dashboard/receiving/custom-domains
- Avoid MX conflicts: https://resend.com/docs/knowledge-base/how-do-i-avoid-conflicting-with-my-mx-records

### 2. Assign the address on signup

Addresses are created when Settings loads (`GET`/`POST /api/settings/inbound-email`):

- Domain from `RESEND_INBOUND_DOMAIN` (production: `mail.tabup.co`).
- Local-part is `r` plus four random digits (`r4821`, `r0037`, …). Allocation checks `inbound_emails` and picks another free number on collision. An address that is already `r####@domain` is kept.
- Once assigned, the address is stable; old uid-prefix / other-domain values are rewritten on next access or via `apps/backend/scripts/migrate-inbound-emails-to-tabup.js`.

Store both `email` and `user_id` so you can query by address.

### 3. Finish the webhook (the real gap)

Reuse the POC logic in `v0-6789676769678-main/app/api/webhooks/resend/route.ts`, but stop at “pending receipt” - do **not** port Vercel Blob, `waitUntil`, or the identity-matching block unless you need it.

For each inbound mail:

1. Verify Svix signature (the stub already does this).
2. Ignore events other than `email.received`.
3. Parse `to` / `from` (handle `Name <addr@x>` and arrays).
4. Resolve user:
   - `inbound_emails` where `email == toAddress` and `isActive`
   - else `email_aliases` / Firebase Auth email on `from`
5. Fetch attachments via Resend:
   - `GET https://api.resend.com/emails/receiving/{email_id}`
   - `GET .../emails/receiving/{email_id}/attachments` then download `download_url`
6. Keep images and PDFs (same filters as the POC).
7. `saveFile('receipts/{uid}/{timestamp}-{filename}', buffer, contentType)` - already in `apps/backend/utils/storage.js`.
8. `db.collection('receipts').add({ user_id, image_pathname, media_type, processing_status: 'pending', ... })` - same shape as `background-upload.js`.
9. Return 200 quickly. `processReceipt` already runs on `receipts/{id}` create.

Skip the POC’s “email body → PDF” and identity-signal matching for v1. Unique `To:` address is enough if you auto-create it on signup.

### 4. Express raw-body gotcha

`apps/backend/index.js` runs `express.json()` on almost every request. Svix verification needs the **raw string**. The webhook’s `express.text()` will not see that if JSON already parsed the body.

Skip the JSON parser for `/api/webhooks/**` (or use `express.raw()` / `verify` to stash `req.rawBody`), same pattern already used for multipart.

The webhook must **not** use `requireAuth`. Resend is not a logged-in user; the Svix secret is the auth.

### 5. Firestore query

`inbound_emails` is keyed by uid. Lookup by `to` needs:

```js
db.collection('inbound_emails').where('email', '==', toAddress).limit(1)
```

Single-field equality is auto-indexed. Optionally add a mapping doc `inbound_email_lookup/{normalizedEmail}` → `{ uid }` for a direct get.

## What to ignore from the POC

- Vercel, Next.js routes, Supabase, Vercel Blob
- Old Supabase domain migration scripts (`resend.fkh1.com` → `mail.receipt-ly.app`); use `apps/backend/scripts/migrate-inbound-emails-to-tabup.js` for Firestore instead
- Identity-signal matching (nice if someone emails a shared inbox; not needed for unique per-user addresses)
- Converting a text-only email body to PDF

## Practical recommendation

1. Set `RESEND_INBOUND_DOMAIN=mail.tabup.co` in Cloud Functions secrets / env.
2. Deploy the backend so new addresses are random unique `r` + 4 digit addresses on `mail.tabup.co`.
3. Run `node scripts/migrate-inbound-emails-to-tabup.js` from `apps/backend` to rewrite existing `inbound_emails` onto the new domain (keeps the same `r####` local-part when possible).
3. Run `node apps/backend/scripts/migrate-inbound-emails-to-tabup.js` once to rewrite existing `inbound_emails` docs.

Resend is still the right inbound provider. Firebase replaces Vercel as the webhook host and Blob/Supabase as storage - it does not replace inbound email.
