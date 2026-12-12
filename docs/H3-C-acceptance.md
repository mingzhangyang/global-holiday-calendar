# H3-C: production acceptance and closeout candidate

**Status (2026-12-12): source/review and PR CI accepted; production acceptance BLOCKED; H3 not closed.**

## Release evidence

- Repository: `mingzhangyang/global-holiday-calendar`.
- Main: `2a43cdf0467692c96d72e622803a8b6c7217fe14`, squash of [PR #24](https://github.com/mingzhangyang/global-holiday-calendar/pull/24), merged at 21:48:07 UTC. No open PRs at inspection. H3-A / PR #23 is already merged.
- Final PR head: `9b3f30ff810852efd8c732acfe67d28dca320c38`. Both Git commit objects point at the identical tree `b453df5d92e464967a78b435e08791f0965af362`, and have the same parent `d120f32cdfe1bcd5272c1c49668d2a59a51ae515`. This proves the merged contents match the reviewed PR, not what the live custom domain serves.
- [Independent GPR review](https://github.com/mingzhangyang/global-holiday-calendar/pull/24#pullrequestreview-6315628548) recorded zero new findings (P0/P1/P2/P3), comment review rather than formal approval. [PR CI 49026122390](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49026122390) completed successfully: npm ci, lint, typecheck, both-timezone Vitest (`Pacific/Kiritimati`, `Pacific/Niue` per package.json), build, identity/official-publication/calculated-date evidence, PR identity migration verification, Playwright E2E. E2E uses mocked API/AI responses; it is not deployed-site verification.
- [Merged main CI 49030476933](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49030476933): rechecked at the end of this acceptance pass, status completed, conclusion success. No CI was manually triggered or rerun.
- [Cloudflare Git integration](https://github.com/mingzhangyang/global-holiday-calendar/pull/24#issuecomment-7659830137) reported deployment success for PR head `9b3f30ff`. The production-branch deployment and actual custom-domain response were not independently verified. The merged commit status endpoint returned pending/no statuses at initial inspection. GitHub Actions does not deploy. No explicit deployment initiated here.

## H3-C HTTP smoke

`production-security-smoke.mjs` is a standalone Node 22+ acceptance script (candidate repository path `dataset/production-security-smoke.mjs`). It makes at most 36 sequential, bounded, same-origin requests; the full positive fixture makes 31. Timeout is 15s per request, redirect following disabled, response size capped at 5 MiB, no automatic retries, no keys. It stops after the first transport failure before any additional tests. The only AI endpoint requests allowed by the script are GET/OPTIONS, POST `{}`, or POST of 4097 spaces. None has a valid holiday identity, so no provider invocation should occur on the reviewed handler. The oversize test is a single bounded input, not a load test. Run only against the approved deployed site; do not add it to PR CI. Some environments may return a transient limiter 429 on the invalid-body test; investigate rather than pressure testing or repeatedly retrying. A 503 from the limiter is also a deployment/configuration failure to investigate, not a pass.

The 18 groups cover SPA, actual referenced same-origin compiled JS, dataset manifest, SSR/sitemap, country list and geo, national and batch calendars, reviewed regional path, normal search, ICS/API UID+date agreement, HEAD, unknown routes, read-only methods, CORS preflight, malformed inputs, oversize/short query behavior, invalid AI input and calendar availability. Success/error caching and the four H3-B headers are checked where applicable. The enforcing CSP remains deliberately limited to base-uri, object-src, frame-ancestors and form-action; it is not a script-src XSS isolation guarantee. No performance SLA is inferred from single-run timings.

### Actual execution results

| Item | Result | Evidence / limitation |
| --- | --- | --- |
| Transport: `curl` to custom domain | BLOCKED | curl exit 6, could not resolve host |
| Browser/web retrieval of homepage and four public GET paths | BLOCKED | retrieval tool could not access URLs; no HTTP status obtained |
| New production HTTP smoke | BLOCKED | `live-http-attempt.json`, one request attempted, Node fetch EAI_AGAIN, exit 2, no responses; this is an execution-environment limitation, not evidence of production outage |
| Script syntax | PASS | `node --check` on both scripts |
| Local positive HTTP fixture | PASS | `fixture-positive.json`, 18/18 groups, 31 requests, provider fetches 0, exit 0 |
| Local negative HTTP fixture | PASS as a detector test | `fixture-missing-header.json`: intentionally omit nosniff on static JS, 17/18 groups pass, exactly one intended failure, smoke exit 1; provider fetches 0 |
| Live production browser smoke | NOT RUN | cannot reach site; previous PR Playwright CI is not a replacement |
| Actual Worker limits/Cache API behavior and provider-account controls | NOT VERIFIED | no supported authenticated account/dashboard connection |

The fixture harness uses the earlier H3-B isolated replay, actual pinned router/HTTP guards/AI/search/ICS/country parser, and synthetic dataset projection, regional selection, coverage, SSR/sitemap, static assets, and limiter. Static header behavior is simulated; actual Cloudflare static serving is not tested. The fixture data are deliberately small/fake and not holiday-accuracy evidence. The harness forbids all upstream fetches and asserts zero. Its purpose is to verify the new smoke script and its ability to detect a real missing-header condition, not to repeat or claim the full repository test suite.

## Remaining release gates (operator and live checks)

1. Confirm production Cloudflare deployment for the merged release (or a deployment with the same reviewed tree), on both configured custom-domain routes if both are used. Record date and revision from dashboard; public HTTP behavior is an additional check, not an exact deployed SHA proof. Verify the production Rate Limiting binding `HOLIDAY_INFO_RATE_LIMITER` (namespace 1001, 10/60s), secret names only, plan limits and relevant aggregate failure/rate/spend metrics. Do not copy keys or billing identifiers into a public PR.
2. On a network with access, run the security smoke and existing browser smoke below. The browser smoke blocks optional AI requests; no genuine model invocation is required. The previous H2 data smoke is optional if broader release verification is desired; H3 does not reopen data governance. Record exit codes and outputs. Any unexpected 4xx/5xx, missing static header, malformed calendar feed or broken UI should be investigated based on actual evidence before changing production code.
3. Verify AI-02 cost protection. Cloudflare rate limits are approximate and location-local; the daily read-modify-write Cache API counter is non-atomic and location-local, and the cooldown is advisory. These cannot bound global spend by themselves. In Google AI Studio select the project actually used by this Worker, inspect billing tier, rate limits, current spend, and project spend cap. For eligible billing accounts Google Cloud supports a monthly project/service spend cap for Gemini API; alerts-only budgets do not pause usage, and enforcement may lag and incur overage. Record approved cap amount and currency, scope, status and date, or free-tier/no-paid-use evidence. For BigModel record actual model/account quota, available package/prepaid balance, auto-recharge and whether further paid usage can occur when balance/quota is exhausted. Do not assume a balance or alert is a hard cap. If bounded cost protection cannot be verified, seek explicit operator approval for a bounded alternative (such as disabling an unbounded optional provider) or documented risk acceptance; no settings changed here. Do not mark AI-02 closed based on repository tests.
4. Once these remaining checks pass (the merged main CI has passed), document release evidence and close H3. No further feature-development PR is justified by current evidence; a small acceptance record and reusable script suffice unless live checks identify a material problem. The operator decides any monetary ceiling or provider disablement. This candidate has not been pushed.

### Commands (on accessible network, from approved checkout)

```sh
# Copy production-security-smoke.mjs into dataset/ if not yet committed.
node dataset/production-security-smoke.mjs https://holidays.orangely.xyz > h3-security-live.json
# Use existing browser smoke after normal dependency / browser setup.
npm ci
npm run test:e2e:install
node dataset/production-browser-smoke.mjs https://holidays.orangely.xyz
# Optional existing H2 release smoke; no paid AI.
node dataset/production-smoke.mjs https://holidays.orangely.xyz --expect-h24
```

### Account review links (no authentication performed)

- [Cloudflare Workers dashboard](https://dash.cloudflare.com/) and [Rate Limiting binding semantics](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).
- [Google AI Studio Spend](https://aistudio.google.com/spend), [Google AI Studio Billing](https://aistudio.google.com/billing), [Cloud Billing spend-cap budgets](https://docs.cloud.google.com/billing/docs/how-to/budgets-spend-caps), [alerts vs spend-cap budgets](https://docs.cloud.google.com/billing/docs/how-to/budget-api-overview).
- [BigModel platform](https://open.bigmodel.cn/), [user entitlements](https://docs.bigmodel.cn/cn/guide/platform/equity-explain).
- [Cloudflare static asset headers](https://developers.cloudflare.com/workers/static-assets/headers/).

No production modification, deployment, manual CI run, load test, paid AI call or account configuration change was made in H3-C. H3 implementation is merged; H3 production and financial-risk acceptance remain open.
