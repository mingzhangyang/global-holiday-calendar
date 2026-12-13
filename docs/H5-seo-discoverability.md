# H5 — SEO and discoverability

## Status and scope (2026-12-12 US Eastern)

H5.1 is a local patch candidate, pending operator review, full repository checks and production acceptance. H5.2–H5.5 are not complete. No remote branch, commit, PR, deployment or manual CI trigger was created. The base is main `abe4a1b8e347b2c250d709bc2e5ad262fee59899` (PR #29 merged). Read-only checks at the end of preparation: no open PRs; main GitHub `checks`, `e2e`, and Cloudflare `Workers Builds: global-holiday-calendar` all completed successfully. These results apply to the base, not this patch.

- H3 production security acceptance and provider-account cost protection remain OPEN.
- H4 real production browser, real-device/accessibility and performance acceptance remain OPEN.
- H5 production HTTP, actual Search Console indexing/performance and account access remain UNVERIFIED. No Search Console evidence is available; no impressions, rankings, clicks or index counts are inferred.

## H5.1 audit and implementation

| ID | Priority | Confirmed source evidence | Candidate change / remaining work |
| --- | --- | --- | --- |
| SEO-01 | P1 | `worker/index.js` returned the root asset for missing GET/HEAD paths, including malformed country/month URLs and missing static assets. | Remove catch-all SPA success fallback. Only the root is the app entry. Invalid landing paths and missing assets return the actual asset 404. Keep API routing/guards unchanged. |
| SEO-02 | P1 | Both custom domains exist in `wrangler.toml`; month path redirect used request origin and root assets could bypass Worker. | Permanent document redirects from singular to plural host; normalize month case, trailing slash and ignored query, plus `/index.html` and sitemap variants. Preserve the query for interactive share URLs. Selective Worker-first for `/`, `/index.html`, `/robots.txt`; SSR and sitemap already have no matching static assets. Static asset/API requests on the alias are not guaranteed redirects, by design. |
| SEO-03 | P1 | `App.jsx` and `useSeo.ts` replaced the canonical with selected countries, month, view, category, region and language; hreflang used the same personalized state. | Stable root canonical/title/description/social metadata in `index.html`; server `X-Robots-Tag: noindex, follow` and `no-store` for directly requested root query variants; JS mirrors noindex for initial query entry before URL-state effects. Bare-root visits remain indexable as the app changes the address bar. Keep interactive languages, filters and share behavior; do not advertise nonexistent localized landing pages. |
| SEO-04 | P2 | `handleSitemap` used request host, all curated codes and an unclamped rolling window, with today's date on every `lastmod`. | Use fixed production origin; keep covered countries and years 2015–2035; retain the existing -6/+18 month window; remove unsupported freshness/frequency claims. No sitemap index needed at this scale. |
| SEO-05 | P2 | Month JSON-LD claimed an offline Event, with scheduled attendance and country venue, for every public holiday. SPA also emitted duplicate breadcrumb targets and FAQ schema for personalized state. | Replace month schema with accurate `WebPage` metadata describing the visible calendar, remove unstable client-generated schema; retain static site schema. No rich-result eligibility promised. |
| SEO-06 | P2 | Month prev/next navigation could exceed dataset bounds; the footer linked to a filtered app rather than the canonical homepage. | Clamp links to supported years, add canonical homepage link, keep filtered app CTA. Root-to-country/year discovery remains H5.2/H5.4 work. |
| SEO-07 | P3 | Month HTML lacked consistent robots/social metadata; homepage Twitter used `property`, robots.txt had nonstandard Host. | Add explicit SSR metadata, standardize Twitter attributes, remove redundant googlebot/obsolete keywords/Host declarations. |

No confirmed P0. Priorities are based on source behavior, not measured Google indexing loss. Actual production status/redirects must be sampled after deployment. No data rules, traditional calculations, identity/UIDs or upstream services changed.

## Interim index policy

- Index `https://holidays.orangely.xyz/` and supported English `/cc/YYYY-MM` pages. The latter have actual server-rendered body content, date/time elements, and self canonical. Existing complete zero-holiday months stay readable 200 (not a claim of missing data); unavailable/incomplete data stays retryable 503; unsupported country/year/month routes are 404. Only actual covered codes are recognized.
- Root query combinations, including all eight interactive languages, regional filters, invalid filters and tracking parameters, remain functional application entries but are not independent search landing pages. Preserve all parameters when redirecting a root alias. The client leaves the indexable homepage metadata stable instead of rewriting it per filter. `html lang` still follows the interactive UI. English static title is deliberately stable pending genuinely localized landing pages. No fabricated `hreflang` or `x-default`. Do not block those URLs in robots.txt, so crawlers can read noindex. In H5.3 revisit language-only and tracking-only URL handling when stable localized pages exist. Invalid interactive state can still display the application's existing validation/fallback behavior; it is not claimed to have a dedicated server-side 404 policy.
- Month query parameters have never affected the English SSR content; permanently redirect them to the clean page, not to an invented language variant. Locale UI is available via interactive app link. An invalid path on the alias may redirect to the same path at the primary host, then return 404. Host normalization applies to documents routed through Worker; no broad redirection of API requests or all static assets.
- Sitemap retains the original popular-country set and 25-month window, clipped to supported years. In December 2026 it includes December 2027. URLs are unique, canonical, query-free and match supported paths by construction. Live asset availability/quality still needs verification; no per-sitemap-request fan-out to thousands of dataset shards. No request-time `lastmod`; only introduce meaningful dates backed by content revision evidence.

## Tests and evidence

New `worker/seo.test.js` contains nine Vitest regression cases: root/query policy; invalid paths and static assets; alias and path normalization; month metadata/visible content/JSON-LD; complete empty vs unavailable data; navigation bounds; sitemap uniqueness, window and stability; HEAD/method/API routing. Existing page and HTTP-security tests are updated for the new contracts. No CI workflow change.

The working environment could read pinned GitHub source but could not clone the repository or install the locked npm dependencies. Exact local baseline blobs verified against GitHub object SHAs: `worker/pages.js` (811e63ca47a63c736b00ec8ef4f958ae840470b3), `worker/index.js` (aa8460ada7c1224459ef27cc6c4950c358009dd3), `worker/http.js` (1cc18eb7963f7ded5a682b125421c4ccba84e0b9), `worker/countries.js` (01deddaf94c77942ad4037a3a05a36d4e37f45bb), `worker/coverage.js` (ac754f4f6b8873be0f0a0795eb3c8fb6810a6ed4), `dataset/config/countries.json` (418edc1f6ad7837cf842c652cd6c4cc6b9b3d7ca). Applied the Worker hunks to exact local baseline files. Syntax checks passed. Ran the new nine assertions under Node v22.16.0 `node --test` with a small Vitest compatibility adapter and synthetic API/data/ASSETS fixtures: Pacific/Kiritimati 9/9, Pacific/Niue 9/9. This is isolated routing/rendering regression evidence, NOT the real Vitest runner, full dataset or Cloudflare runtime. The adapter/stubs are not repository changes. The existing changed test suites, frontend hooks and actual browser are not executed in this environment.

Full check gate on an accessible checkout of the pinned base, before approval/merge: `git apply --check` for the complete patch; `npm ci`; `npm run lint`; `npm run typecheck`; `npm test`; `npm run build`; `npm run test:e2e` (including new SEO tests). All five npm checks are NOT RUN for the candidate. Confirm actual `wrangler` config/build acceptance. Main's existing passing CI is not a substitute.

## Production acceptance / operational risk

No live HTTP responses or browser results were obtained in this environment. Verify both domains, canonical redirect targets and no redirect loops, GET/HEAD, root and parameterized root (noindex before JS and after JS), month data and bounds, nonexistent path/static asset, sitemap and representative URLs, API/ICS continuity, compiled bundle size and Worker response times. Sample at least US, GB, FR, JP and CN, including 2027 and an empty complete month. Check real DOM in all eight interactive languages and shared/region links. Confirm actual Worker routing bypasses no policy on document requests, that normal asset delivery remains asset-first, and compare root TTFB and invocation counts against baseline. Selective `run_worker_first` increases counted root document invocations; free-tier exhaustion can result in 429. Check plan, capacity and metrics; if unacceptable, review an edge redirect/HTML response policy alternative instead of weakening acceptance. No cost/account configuration changed.

## Next batches and final closeout

- H5.2: pilot country/year pages for US, GB, FR, JP, CN using existing shards and honest jurisdiction/quality disclosure. Link via lightweight homepage country/year discovery and month back-links. Prioritize annual query intent, preserve monthly pages; assess upcoming holidays and selected festival pages only if distinct useful content exists. No bulk AI text or combinatorial expansion.
- H5.3/H5.4: real localized landing-page pilot only when localized body exists, reciprocal hreflang/self canonical, language switch semantic mapping, sitemap and internal link consistency, crawl budget; review tracking-only and invalid filter URL policy. Keep sitemap simple.
- H5.5: reusable read-only live SEO smoke, compare production headers and rendered DOM, validate structured data and links, capture build/performance evidence. Obtain authorized Search Console data (baseline then weekly/monthly trends): indexed count, valid canonical URL index rate, impressions, clicks, CTR, top queries/pages, duplicate canonical, Soft 404 and crawl errors. Calculate index rate against the defined eligible URL cohort, not total possible query combinations. Do not infer search outcomes from build or smoke success.

Final status: H5.1 implementation candidate ready for review, full validation pending; H5.2–H5.5 pending. Production and actual search outcome gates remain separate. No promise of ranking or indexing increases.

## Reference guidance

- [Google canonicalization](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls)
- [Google robots meta and X-Robots-Tag](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag)
- [Google localized versions](https://developers.google.com/search/docs/specialty/international/localized-versions)
- [Google sitemap and lastmod](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)
- [Google event structured data](https://developers.google.com/search/docs/appearance/structured-data/event)
- [Schema.org WebPage](https://schema.org/WebPage)
- [Cloudflare static asset binding and selective Worker routing](https://developers.cloudflare.com/workers/static-assets/binding/)
- [Cloudflare billing and limits](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)
