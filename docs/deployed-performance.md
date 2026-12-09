# Deployed performance: findings and implementation plan

Handoff for a fresh chat. The production web app feels slow because of how the Firebase deploy is shaped and how a few hot endpoints work. The function process itself is fast. Do not treat `us-central1` as the wrong region for US users. The data stores are in a different US region from the functions, and the hot requests do too much work.

Nothing in this document has been implemented. Do not change product behavior while fixing it. Verify with the log query at the bottom before calling it done.

Production app is `apps/web` and `apps/backend`. The v0 POC under `v0-6789676769678-main/` is not what is deployed.

## What is deployed

Firebase project `receiptly-8440b`. Hosting site `receiptly-8440b` serves `apps/web/dist`. `firebase.json` rewrites `/api/**` to Cloud Function `api` in `us-central1`, and everything else to `/index.html`.

| Piece | Where it actually runs |
|---|---|
| Hosting CDN | Global. A test from India was served by the Mumbai edge. |
| Cloud Function `api` | `us-central1` (Iowa). Cloud Run service `api`, revision `api-00045-reg`, ready 2026-11-26. Node 22. |
| `processreceipt`, `processsmsreceipt` | `us-central1`. Firestore triggers. |
| `purgedeletedreceipts` | `us-central1`. Scheduler. |
| Firestore `(default)` | **`us-east1`** |
| Storage bucket `receiptly-8440b.firebasestorage.app` | **`US-EAST1`** |

`api` settings read from Cloud Run on 2026-11-30:

- min instances 1, **max instances 3**
- concurrency 80
- 2 CPU, 2Gi memory
- timeout 300 seconds
- startup CPU boost on
- ingress open to the public

`processreceipt` and `processsmsreceipt` use the same 2 CPU / 2Gi / concurrency 80 / min 1 / max 3 shape, and they load the same source file as `api`, so their cold starts pay for the whole Express app. `purgedeletedreceipts` is 1 CPU, 512Mi, timeout 540s, max 3, no min instance. These three do not share `api`'s CPUs. They are not the home-screen delay. They do cost three always-on 2-CPU services (`api` plus the two triggers).

Code defaults live in `apps/backend/index.js` (`functionOpts`: region `us-central1`, timeout 300, memory `2GiB`, cpu 2, `minInstances: 1`). The max of 3 is on the deployed service (`run.googleapis.com/maxScale`), not in that file.

`/api/health` on a warm instance takes about **5ms** (8 samples, max 16ms). A trivial request is not waiting on the region, the bundle of routes, or a cold start.

## Evidence

Cloud Logging for `api`, 2026-11-25 through 2026-11-30, 2,968 HTTP requests. Latency is Cloud Run's own request time in Iowa. It does not include the browser's network trip to Google, except that file responses include the time spent sending the body.

| Request | Count | Median | p90 | Max | What the body looked like |
|---|---|---|---|---|---|
| `GET /api/receipts/file` | 510 | **3.5s** | 9.5s | 12.8s | 428 of 510 took over 1s. Under 100KB averaged 0.26s. 100KB–1.5MB averaged about 4s. 1.5–4MB averaged 5.9s. Over 4MB averaged 7.1s. Largest file 5.8MB. |
| `GET /api/monitors` | 138 | **1.3s** | 2.7s | 15.1s | 97 took over 1s. Response averages 1.4KB. A **304 still averaged 1.3s**. |
| `GET /api/assistant/sessions` | 463 | **0.58s** | 1.5s | 14.6s | A **304 still averaged 0.69s**. Largest body 352KB. |
| `GET /api/receipts` | 811 | **0.25s** | 0.77s | 12.9s | 590 were 304 and still averaged 0.33s. 200s averaged 0.59s. Largest body 143KB. |
| `POST /api/assistant/chat` | 7 | 5.8s | 12.5s | 12.5s | The model call. It occupies the same instance. |

One real home-screen open at `2026-11-30T15:33:00Z`:

| Call | Time | Response |
|---|---|---|
| `GET /api/monitors` | 4.55s | 3.6KB |
| `GET /api/assistant/sessions` | 2.14s | 343KB |
| `GET /api/receipts?sortBy=created_at&sortOrder=desc` | 1.38s | 143KB |
| profile, groups, billing, inbound email, appearance | 0.32–0.81s | under 3KB |
| 5 photos via `/api/receipts/file` | 1.9–2.6s each | 2.2–2.9MB each |

The list has to finish before the photos start, so that open was several seconds of data plus another two seconds of images.

On `2026-11-26T15:09:56Z`, profile, groups, billing, settings, and monitors all finished in the same instant after **11–14 seconds**, with bodies of a few hundred bytes. That is one stuck or newly started instance holding every route. It is rare next to the medians above. Do not "fix" it by raising memory.

Receipt list calls often arrive in pairs a fraction of a second apart. One page dedupes that URL for a full second, so two clients were open (two tabs, or browser and phone). That is not a second fetcher in the home page.

Internet scanners request `/api/.env`, `/api/.git/config`, and similar paths. Those 404 in a few milliseconds. Ignore them.

A direct health check from India took about 260ms of network, while the function spent 5ms. US users do not pay the India hop. The seconds in the table above are the part a US user still waits for.

## Why each slow request is slow

### Photos: `GET /api/receipts/file`

`apps/backend/routes/receipts.js` (`router.get('/file')`) does not require auth. It calls Storage `exists()`, then `getMetadata()`, then streams the original object. The home list renders every card with no windowing (`ActivityReceiptList` in `apps/web/src/app/page.tsx`) and sets `imageUrl` to `/api/receipts/file?pathname=...`. `ReceiptThumbnail` in `apps/web/src/components/receipt-card-content.tsx` puts that URL on an `<img>`. An img tag cannot send a Firebase auth header.

Storage rules (`storage.rules`) only allow `receipts/{userId}/**` when `request.auth.uid == userId`. That is why the function proxies the file. The proxy also returns a placeholder SVG when the object is missing, and it can fall back to local disk in development. Keep that route.

Storage is in `us-east1` and the function is in `us-central1`, so every byte is read across regions and then sent to the browser. Latency climbs once the file is a real photo, and climbs again past about 1.5MB.

### Signal list: `GET /api/monitors`

`apps/backend/routes/monitors.js` calls `sweepAllMonitors` on every list. `apps/backend/services/monitors/sweep.js` always loads up to 2,000 receipts (`listReceiptsForBudgetCheck` in `apps/backend/services/monitors/store.js`) even when the user has no budget signal. The route then loads those receipts again if any budget signal exists, and each budget signal loads its `matches` subcollection (`apps/backend/services/monitors/matches-store.js` does an extra monitor-doc read plus the whole subcollection). The JSON is a few KB. The time is the sweep. A 304 still does the work because Express computes the body before comparing the ETag.

`GET /api/monitors/alerts` sweeps as well.

### Chat list: `GET /api/assistant/sessions`

`apps/backend/routes/assistant.js` calls `sweepAllMonitors` again, then `listChatSessions` (`apps/backend/services/assistant/sessions-store.js`) returns up to 100 sessions **including every message**. The home header mounts `ChatsToggleButton`, which polls this every 30 seconds (`apps/web/src/lib/assistant/use-chat-sessions.ts`). `loadSession` in `apps/web/src/lib/assistant/use-assistant.ts` uses `session.messages` from that list. `GET /api/assistant/sessions/:id` already returns one full session.

### Receipt list: `GET /api/receipts`

`apps/backend/routes/receipts.js` `GET /` has no limit. It downloads every field, then drops `email_html`, `search_embedding`, and `line_item_embeddings`. Email HTML may be up to 400,000 characters (`MAX_EMAIL_HTML_LENGTH` in `apps/backend/utils/email-content.js`). Firestore still sends it. The home page polls this every 10 seconds (`refreshInterval: 10000` in `apps/web/src/app/page.tsx`) so processing receipts and other devices show up. Most polls are 304 and still take a few hundred milliseconds. The client filters and searches the full list (`activityFilters`, year-to-date default). Do not paginate this until those filters move to the server.

`GET /api/receipts?id=` must stay a full document read. That path is what shows the email preview.

### Same process, small cap

Every route shares one Node process. A monitor sweep, a chat-list sweep, a receipt poll, and a handful of multi-megabyte image streams share 2 CPUs. Max instances is 3, so a burst cannot scale past 240 in-flight requests, and each new instance has to load Stripe, Twilio, the AI SDK, `pdf-lib`, and every router (`apps/backend/index.js` requires them all at startup). `verifyIdToken(token, true)` in `apps/backend/middleware/auth.js` also does an Auth revocation check on every authenticated call. That is a small cost next to the sweep and the photos. Leave revocation checking in place.

### Frontend bundle

The deployed JS is one file, `/assets/index-8-69RaCx.js`, **2,255,504 bytes** (615KB gzip). `apps/web/src/App.tsx` statically imports every page, including admin, the receipt editor, and the mileage map, so Leaflet, Recharts, Stripe, and Firebase are in the first download. `apps/web/vite.config.ts` has no manual chunks. `pdfjs-dist` is already dynamically imported. Local `vite dev` never builds this file, which is why production feels heavier on first load. This is secondary to the API times above.

## Implement these, in this order

Preserve the behaviors in the next section. After each backend change, the existing responses for fields the UI reads must stay the same shape.

### 1. Stop reading receipt fields the caller does not use

Firestore `select()` is an allowlist. Build the allowlist by grepping `apps/web` and the monitor engine for fields they read. Always omit `email_html`, `email_body`, `search_embedding`, and `line_item_embeddings` on:

- `GET /api/receipts` when no `id` is given (`apps/backend/routes/receipts.js`)
- `listReceiptsForBudgetCheck` (`apps/backend/services/monitors/store.js`)
- the suggestions query in the same receipts router (`limit(500)` full documents)

Keep the single-id receipt read complete so email preview still works. Do not drop `line_items`, amounts, tags, dates, `image_pathname`, duplicate fields, or processing fields.

### 2. Run the signal sweep at most once a minute per user

Keep `sweepAllMonitors`. Add a per-user timestamp and skip the read-path sweep when the last one was under about 60 seconds ago. Call sites to guard:

- `GET /api/monitors`
- `GET /api/monitors/alerts`
- `GET /api/assistant/sessions`

Receipt create and update already call `sweepBudgetMonitors` / `runPostReceiptMonitorHooks`. Those must keep running immediately so a new expense still updates budget signals. Date signals then show up on the next refresh after the minute, instead of on every poll.

### 3. Return chat messages only when a chat is opened

`GET /api/assistant/sessions` should omit `messages` (empty array or absent). The panel only needs id, kind, title, unread, `monitor_id`, and `last_message_at`. When a row is opened, call the existing `GET /api/assistant/sessions/:id`, then `loadSession`. Unread badge, delete, and continuing a chat stay the same. The 30-second poll becomes a small list.

### 4. Serve a thumbnail from Storage, and keep the file route

At processing time, write a small preview (photo, or the first page of a PDF) and store a URL the browser can load without an Authorization header. Put that URL on the receipt. Point card thumbnails at it. If it is missing or the image errors, use `/api/receipts/file` exactly as now, including the placeholder SVG. The receipt detail page keeps loading the original file.

Existing receipts have no preview. Fallback covers them. A backfill can fill previews later. Do not require the backfill for the app to work.

Storage rules stay private. A download token or signed URL created when the preview is written is enough for the img tag. Do not make the original receipt objects public.

### 5. Poll the full receipt list only while something is processing

In `apps/web/src/app/page.tsx`, keep the 10-second refresh while any receipt is `pending` or `processing`. Otherwise refresh on focus and about once a minute. Same list, same cross-device sync, far fewer full reads while the screen is idle.

### 6. Split the production JavaScript by route

`React.lazy` for admin, the receipt editor, maps, and charts. Home, login, and the receipt list stay in the first file. Navigation stays the same.

### 7. Put the functions in `us-east1` with Firestore and Storage

Move `api`, `processreceipt`, `processsmsreceipt`, and `purgedeletedreceipts` to `us-east1`. Update `functionOpts.region` in `apps/backend/index.js` and the hosting rewrite region in `firebase.json`. Firestore cannot be moved. Leaving the functions in Iowa means every receipt read and every photo still crosses to South Carolina.

This is a redeploy. Hosting must point at the new region in the same release as the functions, or `/api/**` will 404. Expect one cold start after the move. Do this after 1–4 so the new region is not immediately filled with the old sweep and full-size photos.

### 8. Raise `api` max instances only if logs still queue

Max 3 is tight while photos flow through the function. After thumbnails bypass it, 3 instances may be enough for the remaining JSON. If the post-fix logs still show the 11-second "everything finishes at once" stall under normal use, raise **only** `api`'s max instance count. Do not raise memory, and do not give every route its own function.

## Behavior that must stay the same

- Activity search, filters, and year-to-date totals still run on the full receipt list the client already holds.
- Opening one receipt still returns email HTML and the original file.
- A new expense still updates budget signals immediately.
- Date signals still appear without a redeploy, within about a minute of the app refreshing.
- Opening a chat still shows the full transcript.
- Cards for old receipts, manual entries, and missing files still render.
- Deactivating an account still fails `verifyIdToken(..., true)` on authenticated API calls.
- Local `npm run dev` still proxies `/api` to the local server and can still read files from disk when Storage is unset.

## Do not do these

- Do not paginate `GET /api/receipts` in this pass.
- Do not turn off the revocation check.
- Do not delete `/api/receipts/file`.
- Do not remove sweeps. Debounce the read path only.
- Do not split every Express route into its own Cloud Function.
- Do not move the functions to a non-US region. The audience is in the US. `us-east1` matches the data.
- Do not treat the India-to-Iowa health-check time as the bug. Server time is the bug.

## How to prove the fix

Redeploy, open the home screen once, wait for the list and the thumbnails, then compare Cloud Logging to the table above. From a machine where `gcloud` is already logged into `receiptly-8440b`:

```
gcloud logging read "resource.type=cloud_run_revision AND resource.labels.service_name=api AND httpRequest.requestUrl!=\"\"" --freshness=1d --limit=200 --format="table(timestamp,httpRequest.status,httpRequest.latency,httpRequest.requestUrl)"
```

Targets for the same account that produced the 15:33 open:

- `GET /api/monitors` and `GET /api/assistant/sessions` under a few hundred milliseconds when the sweep is skipped, and the session list body far below 352KB.
- `GET /api/receipts` no longer a pair every 10 seconds while nothing is processing. A 304 may remain. The work before it should drop.
- Card images should not be multi-megabyte `/api/receipts/file` calls. The file route remains for the original on the detail page and for receipts with no preview.
- `/api/health` stays a few milliseconds.

`gcloud` on this workstation can fail TLS with `CERTIFICATE_VERIFY_FAILED` inside the Cloud SDK. The user terminal succeeded without a workaround. If the agent shell hits that error, `CLOUDSDK_AUTH_DISABLE_SSL_VALIDATION=true` was enough for read-only `gcloud` calls. Do not set that in the app, and do not print access tokens.

Cloud Run env for `api` holds live third-party secrets. `gcloud run services describe api` prints them. Do not copy those values into this doc, a chat, or a commit. Rotate them if a full describe was saved anywhere.
