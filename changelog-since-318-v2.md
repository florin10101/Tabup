# Changelog: since PR #318

Range: `d7cbb2f` (PR #318) to `31bb8e8` (PR #324) on `main`.
Six PRs merged (#319 to #324). 32 files changed: 1 added, 0 deleted, 31 modified (+1159 / -458).

This log is built from the net diff of the range. Work that was added and later undone is listed under "Not changed".

---

## Signals

### Signal matching (model judges whole receipts) — #319

Signals with a Track description, or Only include / Leave out chips, are now decided by the model one whole receipt at a time instead of by tag matching. Signals with none of these stay on the keyword path.

| File | Change |
| --- | --- |
| `lib/monitors/judge.ts` | Rewritten (~500 lines). Replaces the tag-based "look closer" pass with whole-receipt judging. The model reads vendor, category, tags, group, notes and every item, then says whether all, some or none of it counts. Items get ids so item-level answers map back reliably. Receipts are judged in groups of 5 (`RECEIPTS_PER_CALL`), up to 12 calls in parallel. Notes limit raised from 300 to 600 characters. `JUDGE_VERSION = 3` forces older judgments to be redone. Adds `judgedSpent` and `pendingReceipts`. `aiJudgeHash` is replaced by a hash covering the signal's wording and the receipt. |
| `lib/monitors/engine.ts` | Adds `isJudgedSignal`, `JudgeSpec` / `judgeSpec` and `judgeCandidates` (replaces `objectiveCandidates`). Only the exact date window is enforced in code. Stores, tags and groups under Leave out drop a receipt outright. Store-name matching now ignores case, spaces, punctuation and a leading "the" (`compactName`). Adds `MANUAL_HASH`, `manualReceiptIds` and `manualReceiptsInRange` for hand-added expenses. |
| `lib/monitors/resolve-chips.ts` | Judged signals no longer go through chip resolution. The Track text is no longer turned into a chip (`topicChip` and `roleOf` removed). Only keyword-only signals still expand their keywords. |
| `lib/monitors/spend.ts` | Adds `reviewStateFor` (returns `{ spent, pending }`). `reviewedSpentFor` now wraps it. Judged signals total the model's decisions and report how many receipts are still waiting. |
| `lib/monitors/types.ts` | Adds optional `isReviewing` to the status summary. |
| `lib/monitors/sweep.ts` | New receipts are judged (up to 10, `judgePending`) before the budget check so alerts see them. Page-load sweeps pass `0` and never wait on the model. |
| `lib/monitors/db.ts` | Adds `addManualMatches` and the `ManualMatchRow` type. Writes confirmed `signal_matches` rows with an upsert on `monitor_id,receipt_id,item_key`. |
| `app/api/monitors/route.ts` | Saving no longer waits on a model for a signal with a Track description. Adds `summarize`. The list builds status from `reviewStateFor`. Receipts still waiting are judged after the response is sent, throttled by `JUDGE_RETRY_MS` (10 s) per signal. Alert check and search index also run after the response. Non-active signals skip loading receipts. |
| `app/api/monitors/[id]/judge/route.ts` | Removes the `lookCloser` option and the in-flight de-dupe map. Calls `judgeNextBatch` directly. Once everything is judged, the budget is checked so an alert can fire right away. |
| `app/api/monitors/[id]/receipts/route.ts` | Adds `judgedResponse`: judged signals return the model's saved decisions plus the count still waiting. Keyword signals also include hand-added expenses that fall in the window. |
| `lib/monitors/use-monitors.ts` | The signal list polls every 3 s while any signal `isReviewing`. |

### Signal card — "Reviewing" state — #319

| File | Change |
| --- | --- |
| `components/monitors/monitor-item.tsx` | While a signal's receipts are being judged, the card shows a skeleton and the label "Reviewing receipts" instead of a $0 amount. Uses `summary.isReviewing`. Layout is otherwise unchanged. |

### Signal detail page (`/signals/[id]`) — #319

| File | Change |
| --- | --- |
| `app/signals/[id]/page.tsx` | Range preset `1Y` is now `YTD` (id `ytd`, label "YTD", copy "year to date"). Annual signals default to `ytd`. Other date ranges are prefetched so switching is quick. Switching range dims the charts (`opacity-60`) instead of replacing them with a skeleton. Adding or removing a chart saves silently (`{ silent: true }`) so the charts don't skeleton. |
| `lib/monitors/use-monitors.ts` | `useMonitorReceipts` takes `prefetchRanges` and loads them into the SWR cache once the current range is shown. `updateMonitorRequest` takes `{ silent }`. |
| `components/monitors/tracker-trend.tsx` | Chart animation disabled (`isAnimationActive={false}`) on the bar and area series. Chart-switch debounce reduced from 150 ms to 50 ms. |
| `components/monitors/intent-summary.tsx` | Chart dropdown (spend / average price / purchases) removed from the signal editor. Track placeholder is now "e.g. home repairs to my rental property" (was "...that may be tax deductible"). |

### Receipts / Items list on a signal — #319, #320, #321

| File | Change |
| --- | --- |
| `components/monitors/objective-review.tsx` | Tab counts are now circular badges: dark on the active tab, muted on the others. The tabs hug their text on mobile (`inline-flex shrink-0`, `flex-none`). The matching phase reports progress as "Reviewing expenses… N of M". New receipts appear after each batch is saved (`onChanged`). CSV export no longer has Reason and Verdict columns (#321). Adds a `+` icon button ("Add expenses") that opens the new dialog (#320). |
| `components/monitors/add-receipts-dialog.tsx` | **Added** (137 lines, #320). Dialog for adding expenses to a signal by hand. Uses the shared pill search input and the standard `Input` with default padding. Search uses the same keyword search as the home page (#322). |
| `app/api/monitors/[id]/matches/route.ts` | Adds `POST { receipt_ids }`. Marks the expenses as confirmed on every item, so they count whether or not the signal's rule would have found them. |
| `lib/monitors/use-monitors.ts` | Adds `addReceiptsToMonitorRequest` and `useReceiptPicker` (fetches `/api/receipts?sortBy=receipt_date&sortOrder=desc` only while the dialog is open). |

### Assistant — #319

| File | Change |
| --- | --- |
| `lib/assistant/prompt.ts` | The assistant calls `listMonitors` before proposing a signal only if a similar one might already exist, and never lists existing signals when creating a new one. |
| `components/assistant/assistant-message.tsx` | The existing-signals list is hidden when the same message drafts a new signal (`tool-proposeBudgetSignal` or `tool-proposeDateReminder`). |

---

## Expense forms — #319

| File | Change |
| --- | --- |
| `components/manual-entry-form.tsx` | "Vendor Name" label is now "Vendor". "Description" is now "Notes" and moves below the tags field. |
| `components/receipt-detail.tsx` | Same label changes ("Vendor", "Notes"). Mileage expenses now have a Notes field (it was regular expenses only). Text in the stored note that isn't the generated route, mileage or round-trip part is parsed as `userNotes`, loaded into the field and saved back. Notes count as an edit when checking for unsaved changes. |

---

## Titles and headings (title case) — #320, #324

| File | Change |
| --- | --- |
| `lib/utils.ts` | Adds `toTitleCase` (minor words stay lowercase except first and last; existing capitals kept) and `titleCaseChildren`. |
| `components/ui/responsive-dialog.tsx` | Dialog and drawer titles are title-cased by default (#320). |
| `components/ui/responsive-alert-dialog.tsx` | Alert dialog titles are title-cased the same way (#320). |
| `components/chats-panel/chats-panel.tsx` | "Delete chat?" is now "Delete Chat?" (#320). |
| `components/help/ticket-close-dialog.tsx` | "Close ticket #n?" is now "Close Ticket #n?" (#320). |
| `components/billing/current-plan-card.tsx` | "Usage this period" is now "Usage This Period" (#324). |
| `lib/settings/sections.ts` | "Receipt matching" is now "Receipt Matching". "Plan and billing" is now "Plan and Billing" (#324). |
| `components/settings/settings-hub.tsx` | "Help and Support", "Contact Support", "My Tickets", "Plan and Billing" (#324). |
| `components/settings/settings-sections.tsx` | "Email Expenses to Tab Up", "Recognized Email Addresses", "Text Expenses to Tab Up", "Recognized Phone Numbers", "Receipt Matching", "Plan and Billing" (#324). |

---

## Error handling — #321

| File | Change |
| --- | --- |
| `app/error.tsx` | The route error boundary now logs `[route-error]` with the pathname, query string and the error to the console. |

---

## Not changed (added, then reverted within the range)

PR #323 redesigned the signal cards and then reverted them. The net result is no layout change.

- Commits `eebf38d`, `0d9551b`, `54836cd`, `81ace92` redesigned the signal cards. `5ff8467` restored `components/monitors/monitor-item.tsx` and `app/page.tsx` to their state before the redesign.
- `monitor-item.tsx` still differs from #318 only by the "Reviewing receipts" state from #319. `app/page.tsx` has no net change.
- `5efdcac` ("Update track field placeholder text") is included above under `components/monitors/intent-summary.tsx`.
- No files were deleted in this range.
