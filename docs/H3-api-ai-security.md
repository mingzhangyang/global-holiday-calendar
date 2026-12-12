# H3 - API, AI security and Worker reliability

## Baseline and scope (2026-12-12)

- Repository: `mingzhangyang/global-holiday-calendar`, public, default branch `main`.
- Reviewed commit: `54967aa3b087e635946bdc36df526add766074fb` (PR #22 merged at 19:59:25 UTC); no open PR at initial inspection.
- [Baseline CI](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49019453502): `checks` and `e2e` successful. This is evidence for the unmodified main only, not for this patch.
- H2 is closed; see `docs/H2-data-accuracy.md` and `docs/H2-4-H2-5-acceptance.md`. Do not reopen data coverage, regional or astronomical rules under H3.
- Audit evidence: pinned GitHub source/configuration and existing tests/docs. Full checkout and dependency installation were blocked by DNS/network restrictions in the execution container. Cloudflare dashboard policies, provider account quotas, deployed bindings and secret values were not inspected. No production probing, paid AI requests, push, PR, CI rerun or deployment was performed.

## H3.1 Findings

Locations refer to the baseline commit (before patch). P0 = critical, P1 = substantial security/cost risk, P2 = practical hardening/reliability, P3 = maintenance. No confirmed P0 in reviewed code. These are code-derived risks, not evidence of an incident.

| ID | Priority | Location and observed behavior | Trigger / impact | Action / state |
| --- | --- | --- | --- | --- |
| AI-01 | P1 | `worker/holiday-info.js`: `buildInfoCacheKey`, `handleHolidayInfo`, `resolveKnownHoliday`; cache key built from raw country name, before validated country/year lookup | Different resolved countries sharing the supplied country string, or an invalid holiday date, can receive unrelated cached output | Batch A: validate dataset identity first; canonical code/name/year/language key; version namespace; replay reproduced original mismatch and verifies fix |
| AI-02 | P1 | `worker/holiday-info.js`: `takeDailyBudget`, provider fallback; asynchronous/non-atomic Cache API increment; one admission covers two attempts | Overlapping requests or primary failure undercount paid provider attempts | Batch A: await budget write, charge each attempt, reuse existing limiter with aggregate per-location key; residual non-atomic/location-local counting and global spend remain open pending account quota verification |
| AI-03 | P2 | `worker/holiday-info.js`: `callGemini`, `callZhipu`; fetch and JSON body lack deadline and explicit output cap | Hung upstream, oversized output or unexpectedly large response wastes time/resources | Batch A: 12s abort deadline covering headers and body, 1600 output tokens, 128 KiB provider body, 12000-character background, one attempt per provider |
| AI-04 | P2 | `worker/holiday-info.js`: `handleHolidayInfo`; `request.json()` before bounded parsing; rate limit after dataset lookup | Large payloads and repeated unknown holidays consume Worker resources before protection | Batch A: stream-based 4096-byte cap and early IP limit; validated fields and real dates; fail closed when limiter unavailable |
| AI-05 | P2 | `worker/holiday-info.js`: Gemini API key in URL, upstream error text in logs | Provider error text or request URLs may disclose sensitive information in diagnostics | Batch A: `x-goog-api-key`, reject redirects, fixed structured event/kind/status, generic public errors; actual secret disclosure not established |
| AI-06 | P2 | `worker/holiday-info.js`: fallback on provider failure without accounting for second attempt; no output safety distinction | Failure or filtering can lead to avoidable second provider call | Batch A: do not fall back after safety block; charge fallback separately, no retry within provider; assess short cooldown for repeated 429/5xx in Batch B |
| AI-07 | P2 | `src/services/holidayApi.ts`: AI localStorage cache key and timestamp checks; `src/components/HolidayModal.jsx` cache usage | Old entries or missing timestamps can persist; annual context can mix | Batch A: v2 browser key by name/code/language/year, validate timestamp and bounded string, pass actual holiday date; leave normal holiday caches intact |
| AI-08 | P2 | `src/components/MarkdownContent.jsx`: ReactMarkdown default safe HTML behavior but allows remote links/images | Model can emit external tracking image or misleading clickable link; no confirmed script execution | Batch A: skip HTML, disallow images and anchors while preserving text and other Markdown; E2E spec added, pending execution |
| API-01 | P2 | `worker/search.js:16-36`, `worker/ics.js:17-40`, `worker/index.js:13-43,55-62`: method inconsistency; unrecognized API path may fall through SPA | POST to read-only endpoint invokes work; nonexistent API path may return HTML | Batch B: method guards, Allow, JSON API 404, preserve GET/OPTIONS and ICS feed compatibility |
| API-02 | P2 | `worker/holidays.js:51-56,70`, `worker/search.js:16-36`, `worker/ics.js:17-40`, `worker/countries.js:84-91`: parseInt accepts suffixes; search has no max query length; ICS malformed year falls back; batches truncate to existing limits | Malformed inputs are accepted or can waste work; wrong year silent fallback | Batch B: strict canonical year/years validation and documented query cap; keep omitted defaults, region rules and normal batch semantics; preserve 12/20/5-country and 3-year bounds |
| API-03 | P2 | `worker/index.js` routing and asset fallback; `worker/ics.js:26-29` invalid-country response; no `public/_headers` found; no uniform app-level header policy in reviewed code | Errors may lack explicit no-store; inconsistent browser defense; static asset-first routing needs separate verification | Batch B: consolidate response/error handling, appropriate security headers for both Worker and static assets; retain public CORS and successful caching. CSP must allow verified app scripts/analytics or be tested report-only first (`index.html` has inline scripts and Google tag). Do not claim deployed headers absent without live verification |
| DOC-01 | P3 | `README.md`, `.env.example`: obsolete Nager/Calendarific setup descriptions; README runtime guidance differs from CI Node 22 | Misleading operator setup | Correct with Batch B; no third-party holiday runtime dependency restored |

### Existing controls to preserve

- Dataset-derived holiday names and country resolution constrain AI prompt injection; no arbitrary user chat/tool invocation. Language allowlist remains. Model content still requires safe rendering and is not authoritative legal advice.
- `worker/holidays.js:119-136`, `worker/search.js:49-80`, `worker/ics.js` and `worker/country-list.js:19-37` already preserve degraded/no-store semantics and fail incomplete ICS feeds. Batch ceilings and bounded dataset years exist; do not duplicate them.
- ICS escaping/folding and stable identifiers, SEO escaping/JSON-LD serialization (`worker/pages.js`), and client structured-data textContent (`src/hooks/useSeo.ts`) are established defenses; no new data migration.
- `wrangler.toml`: 10 requests/60s rate-limit binding, Worker secrets for providers, static assets, workers.dev and preview URLs disabled; no new binding or dependency needed for A. Inspect actual deployed configuration and relevant plan limits in B/C.

## Delivery plan (2-3 substantive PRs)

### A: H3.1 / AI safety and spend protection (current local patch)

- Bound JSON stream and model result, validate exact dates and known complete dataset records before cache access or generation. Canonical cache keys prevent country/year alias pollution; only validated success is stored. Browser POST response is `no-store`; internal AI cache remains seven days. Old AI cache entries are ignored, not deleted (temporary cold cache after release).
- Preserve existing Gemini-primary, Zhipu-fallback provider selection and model configuration. Each provider has a 12-second network deadline (up to two attempts, at most about 24s for provider network work, not a whole-request latency guarantee). No repeated same-provider retry. Safety-filtered responses do not trigger fallback. Provider response/body errors are never included in public output or logs.
- Existing limiter uses disjoint per-IP and constant aggregate provider-attempt keys, each configured 10/60s per location. 400 attempted calls/day/location is a soft budget, not an exact quota. Count failed attempts and fallback; fail closed on budget/limiter storage errors. Limits are initial conservative operating choices; normal usage and 429s must be assessed. Cache read occurs after IP limit, so hits also count toward that IP limit.
- No Turnstile, persistent database, queue or cross-request Promise sharing. Cloudflare rate limits are permissive and location-local; Cache API is location-local and read-modify-write is not atomic. Account-level quotas/billing protection must be verified before claiming P1 closure. Evaluate actual usage before considering stronger infrastructure.
- Frontend retains layout and existing holiday interactions; only AI cache format and safe output rendering change. No provider/secret calls from the browser.

### B: H3.2/H3.3 / API boundaries and remaining Worker reliability

Start only after A is reviewed and merged. Normalize methods, invalid inputs and error/cache headers for ordinary APIs; retain public CORS, feeds, valid region/search behavior and existing successful caching. Check cache write/error handling and resource ceilings against actual Worker limits. Assess client-level in-flight deduplication, provider cooldown and abort behavior; avoid sharing request-bound I/O across Worker requests. Check provider account quota protection and operational visibility. Configure CSP/static response headers only after checking actual scripts, assets and mobile interaction. Correct stale docs. No paid production tests without explicit authorization.

### C: H3.4 / acceptance and remaining fixes, if needed

After B merges, run all checks and low-risk production validation on the approved deployed version; close only evidenced findings. If no additional substantive code is required, fold acceptance into B/release documentation rather than opening a gratuitous PR. Target 2-3 PRs total, max 4. Do not stack PRs.

## Acceptance evidence for A

| Check | Actual status |
| --- | --- |
| Baseline GitHub CI | Passed: run 49019453502, before A |
| Source integrity | Both original Worker files reconstructed byte-for-byte and verified with Git blob IDs (`3010184c5bd73c643905a3de77068f04abc7d9d2`, `700f764113f434c111fcc4d2a0d5f1258a87e4ef`); frontend changes constructed from pinned connector source and checked against exact touched excerpts, not a complete checkout |
| Targeted isolated Node replay, UTC+14 / UTC-11 | 13/13 per timezone, Node 22.16.0; actual patched handler, original handler for comparison, extracted browser cache functions; mocked dataset, provider fetch, Cache API, rate limiter and localStorage. Not Vitest or real Worker integration |
| JS/TS syntax and patch whitespace | Modified Worker JS and new E2E TS syntax checked; diff checked; frontend excerpt application checked |
| Repo `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` | Not run on A: full checkout/dependencies unavailable |
| Actual Worker/Vitest integration suite | Not run; regression tests added for later execution |
| `npm run test:e2e` and desktop/mobile browser | Not run; added stubbed AI safety scenario, full browser smoke still needed |
| New GitHub CI / production | Not run; no push or deploy |

Replay demonstrates the baseline cross-country cache mismatch and budget undercount, and the corresponding patched behavior with simulated provider/cache bindings. It also exercises invalid inputs, rate-limit/budget failures, oversized output, upstream safety block, timeout/body handling and browser cache isolation/expiry. All provider credentials used in replay are fake. These results do not prove Cloudflare distributed rate-limit behavior or model compatibility in production.

Before A can be accepted, apply to a clean checkout at the reviewed commit, run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, and `npm run test:e2e` using project CI conventions. Verify actual Worker tests and both extreme timezone runs. Require GPR independent review and normal PR CI; do not manually rerun CI. Verify that any automatic deployment triggered by GitHub integration is understood and approved before pushing/merging. No active deployment authorization is implied.

## H3 exit gates

- No open P0/P1; P2 fixes or justified deferments documented. Confirm provider quota/financial cap rather than describing soft Worker counters as global limits.
- Normal API/search/regions/ICS and calendar use unchanged; malformed inputs/methods/oversize rejected; degraded/error responses not cached. AI failure must not impair base calendar.
- Regression tests for cache isolation, limiter, timeout/429/5xx/fallback, safe display and sensitive information; actual Worker integration and both timezone unit runs, lint, typecheck, build, E2E, desktop/mobile interactions and normal CI pass.
- After deployment is separately approved, use low-frequency ordinary public API/ICS/search smoke checks, existing browser smoke scripts, response headers and invalid AI requests that cannot invoke providers. Verify deployed rate-limit configuration and provider-account budgets. Do not pressure-test or intentionally incur paid calls. Any required paid check needs separate approval.
- Record deployed revision/date/evidence and remaining operational limitations. Stop H3 when risks are adequately controlled, not when every theoretical improvement has been implemented.

## External implementation references

- [Cloudflare Workers Rate Limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) - location-local and permissive, not hard global accounting.
- [Cloudflare cache behavior](https://developers.cloudflare.com/workers/reference/how-the-cache-works/) - Cache API contents are location-local.
- [Cloudflare Worker errors](https://developers.cloudflare.com/workers/observability/errors/) - request-bound I/O considerations.
- [Gemini generateContent API](https://ai.google.dev/api/generate-content) - generationConfig/maxOutputTokens.
- [BigModel API documentation](https://docs.bigmodel.cn/) - chat completions max_tokens; validate chosen model and account settings before release.
