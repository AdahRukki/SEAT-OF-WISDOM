# Loading, cache and offline sync recovery

Target branch: `integration/report-card-production`. Prepared from remote commit `f850f550a0ba2115e5a9fade27ee619019bf6e47`. No production database, migration or deployment was run.

## Findings and fixes

The loading message comes from an inline boot watchdog; it does not establish that a browser cache caused the failure. A reproducible JavaScript error was found in Finance: the class-breakdown dialog accessed `data.summary.totalFees` even when closed, and an older ledger response with entries but no summary crashed the page. The shared ledger reader now accepts the earlier entries-only contract, supplies missing summary/type breakdown fields using the existing shared tuition functions, and rejects malformed responses explicitly. The dialog guards absent nested fields. No saved tuition amounts or Finance rules were changed.

The production static handler previously sent `index.html` for missing JavaScript bundles. Missing `/assets/` requests now return 404 rather than HTML with a JavaScript URL. HTML and the service worker use `no-store`; hashed assets use immutable caching. Bootstrap records actual runtime errors without wiping pending work. A slow-load watchdog no longer automatically deletes caches. Boot success is signalled after React commits, and the outer render boundary also covers provider errors.

Default query freshness is 30 seconds, with visible-page polling at that interval and automatic focus/reconnect refetching. Existing deliberate per-query overrides remain. HTTP API caching was already disabled by server middleware; the fetch helper also uses `no-store`.

Persisted read caches now have a user namespace and build identifier. A user change cancels/discards the prior in-memory query cache; an incompatible app build does not restore its old read cache. The former shared query-cache key is discarded, without touching queued writes. Authentication data is not persisted in that read cache. Service-worker private API responses are isolated by token user ID and build; unauthenticated/cookie-only requests cannot fall back to another user's cached response. Cache-storage failures no longer block successful network responses. None of this changes server authentication or school permissions.

Reconnect handling gives pending scores/payments priority, refreshes mounted queries, then warms only already-visited eligible queries in the selected school. It no longer enumerates all four schools. Successful GET requests do not continuously restart synchronization. Online, focus, visibility and actual API recovery events trigger checks; pending work also retries in the background.

Queue replay has a 15-second request deadline covering headers and body. Compatible disjoint score batches combine up to 100 rows; overlapping edits remain sequential. Assessment upserts take a PostgreSQL transaction/advisory lock on student/subject/term/session so concurrent retries retain one row. Existing score validation, optional-subject eligibility and historical-class preservation remain in place. This uses existing tables and requires no migration.

Payment ordering and original client request IDs are retained. Duplicate queued payment IDs are suppressed, and existing server duplicate protection remains. A failed payment is not overtaken; a new online payment joins older pending payments rather than bypassing them. A 207 score response containing errors, an unsuccessful POST/404, server failures, network failures and authorization failures preserve the operation for retry. There is no retry-budget deletion. Successful completion removes only the completed operation IDs from the latest queue, preserving work added during synchronization. Web Locks prevent concurrent replay across supported tabs. Interfaces remain interactive while replay runs.

Authentication failure/logout now clears credentials and in-memory read data rather than all local storage/IndexedDB. Pending operations and payment drafts survive. Work is tagged with its user; another account cannot replay or see that account's pending list. The secondary Firebase helper also retains failed operations and namespaces its local private data.

## Legacy limitations

Pre-update pending operations are assigned only to the authenticated user present when the new code first loads. Work with no attributable original user is retained in storage, not silently replayed under a different login. Such legacy work needs review on the original device/account. Deleted operations from an older version's exhausted retry budget cannot be recreated by this update. Never clear browser site data to troubleshoot pending work.

Offline data cannot become current without reaching the server. Other devices refresh their active views on the default 30-second interval or on focus/reconnect; this is polling rather than a new cross-device push service. Deliberate query overrides, inactive/offline tabs and unavailable connectivity limit freshness. Failed validation/permission operations stay pending until corrected or access is restored.

The public site referenced in the repository was checked read-only: its HTML and referenced JS/CSS were retrievable. The exact live failure was not certified against an authenticated production session. Production-browser tests below run against built assets and the actual Express static handler with fixture APIs, not the live database.

## Verification

- `npm run test:regression`: 194 pass, one existing PostgreSQL integration test skipped because its separate test database is not configured.
- 16 focused offline/cache/legacy-contract/score tests pass and verify batching, ordering, 207/401/404/500 handling, pending-write preservation, user/build isolation, CacheStorage failure, reconnect ordering and no cross-school prefetch. Real score replay SQL runs in disposable PGlite.
- `npm run test:sidebar:browser`: 23 passing desktop/mobile navigation and Finance checks. Fixtures select the branch's existing Finance sections instead of assuming all sections render together; warning-summary fixtures now use the shared ledger contract.
- `node --test scripts/tests/app-runtime.browser.mjs`: three passing production MIME/cache headers, missing-asset 404, fresh-browser login with no runtime exceptions, installed offline shell after reload, pending queue preservation.
- `npm run build`: passes. Rebuild with the production environment before deployment.
- `npm run check`: 132 existing diagnostics versus 133 on `f850f55`; no new diagnostic categories, compared with `scripts/compare-sidebar-types.mjs`. The repository is not fully TypeScript-clean.

Browser tests use Playwright Chromium (`npx playwright install chromium`). No live payments or scores are submitted by these checks.

## VPS deployment

Run in the actual application checkout. Stop if `git status` shows server-local changes; preserve them before proceeding. No reset, force checkout, `db:push`, record deletion or new migration is part of this release.

```bash
cd /var/www/SEAT-OF-WISDOM
git status --short
git fetch origin integration/report-card-production
git switch integration/report-card-production
git pull --ff-only origin integration/report-card-production
npm ci
npm run build
git rev-parse --short HEAD
pm2 restart seatofwisdom --update-env
pm2 status
pm2 logs seatofwisdom --lines 50 --nostream
```

Use the existing production environment variables and process manager. Schedule the build/restart in the normal maintenance window: the repository's existing build replaces `dist/public`, so serving files during that build can briefly interrupt asset requests. Do not publish just the HTML or copy assets from a different build. Keep the previous release available for code rollback; preserve all newer financial/history records.

Verify locally on the VPS after restart:

```bash
curl -sS -I http://127.0.0.1:5000/portal/login
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:5000/assets/missing-release.js
```

Expect login HTTP 200 with `Cache-Control: no-store` and missing asset HTTP 404. Check the public reverse-proxy URL too; proxy caching must not override HTML/API/service-worker `no-store` headers.

Then verify a fresh incognito login, Finance Overview/Ledger/class breakdown, teacher score entry and report-card access. On a test account/device, queue scores and a payment while offline, restore connectivity, confirm one saved result/payment in the correct school/period, and verify pending work survives session expiry and remains invisible to another login. Test cross-device freshness after 30 seconds/focus. Install the offered app update/reload the installed app without clearing site data. Record the deployed commit and live outcomes before declaring production fixed.

## Follow-up: public homepage startup

A live follow-up check found the public homepage entry was 4,027,666 bytes and returned without compression. The downloaded live entry and public Firebase configuration rendered in a clean local browser, so the screenshot alone did not establish a JavaScript exception. Loading all management/reporting code before mounting the public page remained an unnecessary startup dependency.

The public entry is now about 423 KB (roughly 89% smaller). Management, reporting and secondary pages load on demand through React Suspense without changing their URLs or permissions. React mounts immediately; optional Firebase initialization no longer gates rendering. Background Firebase rejection is handled, and password-reset actions explicitly await Firebase readiness.

The production manifest makes the lazy login bundle and all its static dependencies critical offline assets. Offline login remains available after installation/reload. Service-worker cache writes run in the background and cache reads have bounded waits, so storage delays cannot hold an otherwise successful network response indefinitely. A stalled initial download offers **Retry loading**, preserving pending local work. An invalid cached Activity Log response now shows a loading error in that panel instead of crashing activity-only sub-admin sessions on refresh.

Production tests additionally verify the homepage entry stays below 600 KB, no management bundles or Firebase are requested for the public homepage, login renders with a stalled Firebase request, and the lazy login bundle remains precached. Deployment commands and the no-migration requirement above are unchanged. Live-device performance remains subject to the connection and reverse-proxy configuration; verify the public homepage on the affected device after deploying this follow-up.
