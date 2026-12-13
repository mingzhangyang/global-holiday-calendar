# H4 — Product experience, frontend performance and interaction quality

## H4.1: source audit and first patch candidate (2026-12-12)

**Status: source audit and first local patch prepared; isolated browser layout regression passed; full repository verification and live UX audit pending. Not released.**

Baseline: [`f144713bf59f23ee79ee7975472de4993c590ac8`](https://github.com/mingzhangyang/global-holiday-calendar/commit/f144713bf59f23ee79ee7975472de4993c590ac8), merged [PR #25](https://github.com/mingzhangyang/global-holiday-calendar/pull/25). No open PRs at inspection; [main CI 49033875158](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49033875158) completed successfully. CI is evidence for the baseline, not for this patch. Read README, H2 region UI and H3-C acceptance, current frontend sources and existing E2E fixtures at the pinned revision. No remote changes made.

H3 implementation remains merged. Keep both H3 release gates open: production deployment/security/browser acceptance and provider-account cost protection. See `docs/H3-C-acceptance.md`. No H3 code or dataset rules changed here; no paid AI request or deployment.

### Product audit

The following observations are from source inspection, except the explicitly labelled isolated CSS reproduction. They are not claims about the deployed site's appearance. Production domain DNS resolution failed from the container (`curl` exit 6), and separate web retrieval also failed. This is an environment blocker, not evidence of a site outage. GitHub connector reads succeeded, but git clone/ls-remote could not resolve github.com. Node 22 and Chromium are present; the repository and locked npm dependencies are not locally available, and the npm cache is empty.

| Area | Existing contract / observation | Disposition |
| --- | --- | --- |
| First visit/default country/language | `useAppInitialization.ts`: URL and stored country preferences, `/api/geo` then locale fallback; `useI18n.ts` and `i18nService.ts`: preferred/browser language, lazy packs. Empty stored arrays are treated like no preference, late geo may restore a country after manual clearing; no bounded geo timeout in `locationService.ts`. | P2: reproduce explicit clear/reload, delayed geo and selection races in the full app before deciding default semantics. |
| Calendar/home hierarchy | `App.jsx` puts the calendar first on mobile, filters/legend later; active country chips, categories, region selector, month view, insights and FAQ. Mobile day cells show dots; desktop shows names. | P2: verify 320px and 390px, 1/3/12 countries and long names; do not redesign without measured/visual evidence. |
| Country/region | `CountryFilter.jsx` searches localized/English names and codes, caps at shared limit; mobile filter is collapsed below the calendar/results. `RegionSelector.jsx` uses exact year inventory and validation, no silent national fallback. | P2: measure effort to change country on phone, keep H2 legal/quality semantics intact. |
| Month/year/Today and view | Shared `MonthNavigationHeader`, `MonthYearPicker`, swipe navigation and bounded dates; URL persists month and view. `MonthYearPicker` is a fixed-width anchored popover with `aria-modal=true` but no focus trap. | P2: small-width clipping and keyboard/focus behavior in full browser; choose non-modal semantics or proper modal interaction based on actual design. |
| Detail and About | Holiday details are lazy and portal-mounted, `z-50`; focus trap, body scroll lock, explicit AI opt-in. About is also `z-50` but lacks dialog semantics and focus trapping. Bottom nav `z-[9990]` intercepts clicks above both. | P1: patch nav layer. P2: About semantics/focus in H4.4, actual modal keyboard and safe-area checks. |
| Search | `HolidaySearchModal.jsx`: cached selected-year index, opt-in 20-country search, aborts obsolete global requests, preserves local/partial results. Previous panel used unconstrained height/margin and no real close button: X cleared input while labelled Close. A 250 ms debounce can leave old results selectable while raw query changes. | P1/P2: patch viewport layout and real close; preserve retry/provenance and explicit search scope. P2 follow-up: reproduce fast typing + Enter and stale selection; avoid speculative filtering rewrite. |
| Dialog stacking | `App.jsx`: global Ctrl/Command+K toggles search even while detail/About is open. | P2: patch shortcut guard and close mobile header menu on shortcut. |
| Categories | Statutory default; canonical taxonomy and explicit extended scope. Legend counts displayed category. | Preserve; validate only visually and functionally. |
| Upcoming/cultural knowledge | `useUpcomingHolidays`, upcoming/breakdown/trivia components use data status; trivia modules loaded on demand; regional trivia/AI intentionally omitted. | Keep; inspect mobile density, stale/empty/error states. No new home modules. |
| Share and calendar exports | `calendarExport.ts` handles native share/clipboard, stable event identity, region scope, RFC 5545 export. `RegionSelector` validates complete rolling feed before exposing it. `shareHoliday` can return `failed` while detail only acknowledges copied/shared. | P2: give explicit localized feedback / selectable fallback if clipboard unavailable, test ICS and existing feed contract. Do not weaken H2 fail-closed checks. |
| Mobile bottom navigation | Safe-area padding present; old layer outranked portals and header. Four controls lacked minimum height and view `aria-pressed`. | P1/P2: patch layer, 44px minimum height, equal flexible controls and pressed states; preserve four controls. |
| Dark mode and eight locales | Theme uses light/dark/system, persisted preference and media-query listener; translations lazy except English. Several hard-coded English ARIA labels and non-modal selectors remain. | P2: verify representative locales/dark contrast and overflow; correct only substantive issues. |
| Loading/empty/unavailable/AI failure | Month hooks discard stale view-key results, full error vs partial warning, list no-confirmed-results vs empty, search retry and AI error. Existing tests cover mocked failures. | Preserve. Check first load and all degraded states on actual app; no paid AI. |
| Reduced motion | `src/index.css` contains smooth scroll, animations, infinite shimmer and transitions but no prefers-reduced-motion override; components include pulse/bounce. | P2: focused H4.4 pass; do not invent a theme setting. |

P3: decoration, chip/legend cosmetic consolidation, trivia/FAQ spacing and general styling consistency are optional; defer unless browser inspection shows an obvious problem. Avoid broad palette or layout changes during blocked visual audit.

### First patch: mobile navigation and search

- `src/components/MobileBottomNav.jsx`: move bottom nav to z-30 (above main z-10, below header z-40 and detail/About portal z-50). Keep existing safe-area padding and mobile-only breakpoint. Make controls flexible with min-height 44px, visible focus feedback, wrapping labels and `aria-pressed` for view switches; decorative icons hidden from accessibility tree.
- `src/components/HolidaySearchModal.jsx`: constrain search to available dynamic viewport with flex-column/min-height-zero layout; cap quality region and scroll results independently, let footer and country metadata wrap; close button remains in header and has a 44px target. Replace the formerly mislabelled clear-input X and redundant header ESC badge with a real Close control (one fewer redundant hint; no extra toolbar). Users still edit or select/delete input normally; if dedicated clear is wanted, use a separately labelled control after usability testing rather than overload Close. The existing search debounce, global request cancellation and quality contract are unchanged.
- `src/App.jsx`: ignore search shortcut while a holiday detail or About is open; close header menu when using the shortcut otherwise. Preserve toggling search with Ctrl/Command+K and existing Escape handling.
- `e2e/calendar.spec.ts`: update the existing retry keyboard test comment (same Tab sequence, now the real Close button).
- `e2e/h4-mobile.spec.ts`: three regressions for mobile hit-testing/close/pressed state, short viewport with 12 results plus partial quality, and keyboard shortcut non-stacking. Every AI route in these tests is intercepted locally. These three tests are authored but not executed in this environment.

No new project dependency, provider, feature, Worker or dataset change. Do not push before approval; run all project checks on a full checkout first.

### Local validation evidence

The patch was generated from exact source read through GitHub at the pinned revision. It is a unified diff, not a cloned working tree. `git apply --stat` parsed the tracked-file patch. The complete original `MobileBottomNav.jsx` was reconstructed locally, its Git blob verified as `74aa737d3f672a17a308c106fa0aa07f8665a3ac` (matches GitHub), and `git apply --check` and `git apply` succeeded for this one file. Global TypeScript syntax parsing passed for the patched nav JSX and new E2E TypeScript. This is not project typechecking. Full-tree `git apply --check` remains required.

A real Chromium 144.0.7559.96 browser ran isolated HTML fixtures using the exact old/new affected Tailwind class strings extracted from the patch, the original detail z-50 portal, representative nav labels and synthetic search rows/warnings. Compiled via system Tailwind 4.1.10 (project requests ^4.1.11). This reproduction does not execute React hooks, real API, iOS Safari, actual keyboard resizing, or the real app build. No network calls were permitted. The evidence and fixture scripts are delivered outside the repository patch to avoid introducing a parallel test framework. Use existing Playwright tests for full app acceptance.

| Isolated browser result | Before | After |
| --- | --- | --- |
| Search panel exceeds viewport (12 search configurations) | 4/12 | 0/12 |
| 320×420 English, warning present, panel bottom (CSS px) | 638 | 408 |
| Same case, footer bottom (CSS px) | 637 | 407 |
| Same case, scrollable result region height (CSS px) | 320 | 175 |
| Mobile nav intercepts detail overlay pointer (4 configurations) | 4/4 | 0/4 |
| After: search panel, footer, close inside viewport, independent scrolling, simulated close | n/a | 12/12 |
| After: detail layering, all 4 nav targets at least 44×44, simulated close | n/a | 4/4 |

32 before/after fixture cases: three viewports (320×420, 390×844, 1280×720), English/French and with/without quality warning (24 search cases) plus two mobile widths and two languages (8 layer cases). All 16 after cases passed. JSON includes per-case bounds and hit-test results. This is a layout metric, not a frontend speed metric.

| Project-level validation | Status |
| --- | --- |
| Latest main CI | PASS at baseline only |
| npm ci / lint / typecheck / Vitest both timezones / build | BLOCKED / not executed: no repository checkout, no network or dependency cache |
| Existing and new repository Playwright specs | NOT RUN: full application build unavailable |
| Live production browser smoke / H3 security acceptance | BLOCKED: production hostname not reachable in environment |
| Provider account spend protection | OPEN: operator/account confirmation required |

### Performance baseline and follow-up (H4.3)

Existing source already splits About and holiday detail, lazy loads Markdown and seven locale packs, uses a single month data hook, batches/de-duplicates annual national requests, and distinguishes scoped/lean/full entries. Do not duplicate those optimizations. Search is eagerly imported; potential lazy boundary should be considered only after bundle analysis (do not sacrifice first search response). `holidayApi.ts` stores per-country/year/scope/description entries in memory/localStorage with 24h TTL and allows marked stale fallback; no eviction of old persisted keys is apparent in the inspected client, so measure storage growth before changing cache behavior. Region data intentionally has no persisted stale fallback. Upcoming and month fetches may share national requests; measure actual network traces, particularly year boundaries and regional inventory. No bundle or runtime latency numbers are available; do not substitute historical CI or isolated CSS measurements.

Once a network-enabled checkout is available, run the existing suite and production browser smoke (blocks optional AI). Collect cold/warm desktop + mobile resource bytes, script parse/execution/long tasks, DOMContentLoaded and interaction readiness, month paging latency, API counts and repeated cache-hit behavior; record exact build SHA, device/profile and cache state for comparison. Do not add a performance infrastructure or service merely to collect these measurements.

### Acceptance and remaining PRs

Proposed grouping: one PR for this mobile/search batch plus documentation and regressions; second PR for proven core UX issues and focused performance changes; optional third PR for accessibility/consistency and acceptance. Start each subsequent PR only after prior merge and main recheck. This is not a fixed mandate to use three PRs.

Before pushing this batch on an accessible checkout:

```sh
git rev-parse HEAD  # compare with the recorded pinned baseline; rebase/review if main advanced
git apply --check /path/to/H4.1.patch
git apply /path/to/H4.1.patch
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
# Existing production smoke, only when access is available and operator authorizes live verification:
node dataset/production-browser-smoke.mjs https://holidays.orangely.xyz
```

Confirm first visit / explicit stored selection / URL restoration; single/multiple countries and exact regions; both views, boundary years and Today; search and details; share exact ID, ICS file and subscription; representative English/Chinese/French/Japanese, dark mode; partial/stale/unavailable and mocked AI failure; reduced motion, keyboard/focus, safe areas and real mobile behavior. H1–H3 must not regress. Preserve and separately resolve H3 outstanding live/account checks. No manual CI triggers, no paid AI, no deployment. Final H4 acceptance cannot be marked complete until actual full-app evidence is recorded.

## H4.2: core interaction improvements (2026-12-12)

**Status: local patch candidate, not pushed. Full application and production verification remain pending.**

Baseline: [`455937c8a97cada83b73d9f7fc6ab4688f43655c`](https://github.com/mingzhangyang/global-holiday-calendar/commit/455937c8a97cada83b73d9f7fc6ab4688f43655c), merged [PR #26](https://github.com/mingzhangyang/global-holiday-calendar/pull/26). The final PR [CI 49036977616](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49036977616) and merged-main [CI 49037949772](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49037949772) both succeeded. No other open PR at the final recheck. These are baseline checks, not H4.2 CI. The H4.1 historical record above describes its original candidate; the reviewed and merged PR also contains follow-up focus-restoration fixes and additional regressions.

### Source findings and implementation

| Priority | Evidence on the pinned main | Decision |
| --- | --- | --- |
| P2 | Mobile country picker sits beneath the calendar and FAQ, starts collapsed, and the top view-name chip repeats existing navigation state. | Replace that chip with a country-filter shortcut. Expand and focus/scroll to the existing search input; reuse the single picker, with no new toolbar, modal or home module. Preserve calendar-first layout and country/region selection contracts. |
| P2 | `getStoredCountries` returned an empty array for missing, corrupt and deliberately empty preferences. A pending geo result could restore a country after the user cleared the selection, or overwrite a choice when localStorage failed. | Distinguish missing/invalid storage from an explicitly empty array. URL country preference takes precedence, then saved preference, then auto detection. Track manual changes in a ref independently of storage; never replace a manual choice with late geo. Explicit language plus country preference skips unnecessary geo. Empty selection survives reload when localStorage is available; no new persistence guarantee when storage is blocked. Existing URL format and geo/browser language precedence remain intact. |
| P2 | The `/api/geo` fetch was unbounded, including response JSON reading. | Abort after 2500 ms and fall back to the existing locale-derived country. Clear the timer on every exit; manual choices remain authoritative. |
| P2 | `MonthYearPicker` was absolutely positioned inside an overflow-hidden calendar/list card. French June/July both became `Jui` when sliced to three characters. Its `aria-modal` did not provide native modality. | Use a viewport-bounded native `dialog.showModal()` with scrolling, Escape/backdrop close, focus return, scroll lock, full month names, selected state, and 44px month/year targets. Prevent the picker from initiating the calendar swipe or opening global search via Ctrl/Command+K. Keep the existing 2015–2035 date limits, arrows and Today behavior. Current major browser versions support native dialog; real iOS/other browser checks are still required. |
| P2 | The local search index is already loaded; a 250 ms debounce leaves the old query's matches available immediately after a new keystroke. A fast Enter may select the wrong holiday. | Normalize and filter the current input synchronously; clear previous global results, errors and quality and abort their request in the input handler when the normalized query changes. Keep global search explicitly opt-in and preserve same-query retry behavior. This is a correctness fix, not a measured performance claim; measure local filtering cost in H4.3. |
| P2 | Native share success was reported as copied, and failed native share/clipboard fallback could be silent. | Distinguish shared/copied status, show a selectable link on failure using the existing `buildHolidayShareUrl`, and treat native cancellation as cancellation. Keep the existing share/export identity, legal evidence and feed readiness rules. |

Five added translation keys are present in all eight language packs (year navigation, picker label, shared and share fallback). No new dependency, Worker/API schema, data governance, storage technology or paid AI call. Existing H4.1 search and mobile focus/viewport fixes remain in the base.

### Local verification actually performed

The container still cannot resolve github.com for a direct git checkout. Exact source was read via the connected GitHub API at the pinned commit. The unified diff was generated against those files; three complete original files were reconstructed locally and verified by Git blob SHA before `git apply --check` and `git apply`:

| File | Pinned original blob | Patched local blob |
| --- | --- | --- |
| `src/hooks/useAppInitialization.ts` | `0fb99d865e599d27e94376652a16909005c4527f` | `3c6f9089948a93ce5591052c3204efefd6f24c3a` |
| `src/services/locationService.ts` | `9ff669a7a791c2ba0897d03e61b6801b5b483bf7` | `4297947aa93262eea6d62b0fe5243d7810d91ac0` |
| `src/components/MonthYearPicker.jsx` | `adfd786995d77e89c976506cdda2678c905f4925` | `3bc8718fedaac90c251f767c1cb325387d8972ff` |

- **12/12 isolated logic cases passed.** Node 22.16.0 and system TypeScript 5.8.3 transpile and execute the exact old/new initialization and patched location service with deterministic hook, storage, timer and fetch doubles. Eight initialization cases cover first visit, URL priority, saved empty and legacy preferences, malformed preference and manual-selection races with/without writable storage. Four service cases cover success, HTTP failure, timeout and stalled JSON. Six old behavior differences reproduce in the comparison. Explicit language/country reduces simulated geo calls from 1 to 0. The stalled request aborts at 2500 ms configured deadline, 2502 ms measured in this run. No real API call. This is a mocked-hook harness, not a React runtime or full application test.
- **18/18 patched Chromium layout cases passed.** Real Chromium 144.0.7559.96, system Tailwind 4.1.10, exact affected picker utility class strings and native browser dialog, synthetic calendar/list cards and English/French/Simplified Chinese labels. Three viewports (320×300, 390×844, 1280×720), two card heights and three languages. All 12 month targets are reachable at least 44px high; modal bounds remain inside the viewport; pointer Close and Escape restore trigger focus. Original comparison: 12/18 fixtures have one or more clipped month hit targets; 6/18 show duplicate month labels (French). At 320×300 French list, original panel bottom = 415px with 3/12 initially reachable targets; new panel bottom = 284px with all 12 reachable and independent scrolling (content 364px, client 266px). These are isolated DOM/CSS reproductions, not live screenshots or real React integration. Do not infer overall app layout or device/browser support from these fixtures.
- System TypeScript syntax parsing passed for all three reconstructed original and patched files and both new test files. It is not repository typecheck. The remaining source hunks are generated against the pinned connector source; full checkout patch application and project checks are still required.
- Added `e2e/h4-core.spec.ts`: 10 Playwright scenarios (URL precedence, explicit clear/reload, late geo/denied storage, mobile country shortcut, calendar/list short viewport picker, French labels, rapid search selection, share fallback and truthful native share). All holiday-info requests in these scenarios are intercepted; no live AI. Added `src/services/locationService.test.ts`: four Vitest tests with mocked fetch and fake timers. The actual repository Playwright/Vitest tests were **authored, not executed** here.

The review bundle contains the reproducible isolated harnesses, before/after source files, raw JSON evidence, tests and unified patch. No screenshots from a live application or production environment are claimed. The local fixture scripts stay outside the repository, avoiding a new test framework.

### Acceptance / remaining work

- Baseline main CI: pass. Candidate `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` (both configured timezones), `npm run build` and `npm run test:e2e`: not run (full checkout/locked dependencies unavailable). Normal PR CI is required before merge; do not manually trigger or rerun CI. Apply the patch only to the verified base or re-check/rebase explicitly if main advances.
- H4.2 live UX: not verified. Check country shortcut keyboard/scroll on a physical phone, native dialog on iOS Safari/Firefox, desktop/list/calendar, both themes and long translations, rapid search behavior and share/ICS/subscription paths with actual app data. Do not mark mocked tests as production acceptance. No new global redesign, multi-country display rework or subscription rewrite absent concrete browser evidence.
- H4.3: collect real cold/warm bundle and request metrics, cache behavior, month paging/typing cost, and mobile performance. No speed or bundle-size claims from this H4.2 patch beyond the isolated geo and filter correctness observations.
- H4.4: finish About dialog semantics/focus, reduced-motion handling, representative contrast/keyboard/overflow issues. Keep changes focused and combine H4.3/H4.4 where justified to stay within the planned 2–4 PRs. H4.5: reuse the existing production browser smoke and full regression suite.
- H3 implementation remains merged; production deployment/security/browser acceptance and provider account spend protection remain OPEN. No deployment, remote write, manual CI run or paid AI request was performed during this candidate work.

## H4.3 + H4.4: measured frontend hot paths and accessibility (2026-12-12)

**Status: local candidate; not pushed. Focused isolated verification passed; complete app and production verification pending.**

Baseline: [`f71f2c2deaf576724f6aeea6455204286d10da4e`](https://github.com/mingzhangyang/global-holiday-calendar/commit/f71f2c2deaf576724f6aeea6455204286d10da4e), merged [PR #27](https://github.com/mingzhangyang/global-holiday-calendar/pull/27). Final reviewed PR CI [49040424622](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49040424622) and main CI [49041399183](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49041399183) succeeded. No open PR at the final base check. This includes the reviewed follow-up that cancels delayed shared-link lookup when the month picker opens. The H4.2 record above is its historical candidate, not the status of merged code. Baseline CI is not evidence of candidate CI.

### H4.3: performance work and limits

Reviewed current `Calendar`, `HolidayListView`, `HolidaySearchModal`, `holidayApi`, month/upcoming hooks, language packs and their existing tests. Keep one month-data source, national request batching/in-flight deduplication, locale lazy loading and stale/partial/regional quality behavior. Do not change API, Worker, cache capacity, TTL, persistence, stale selection or lazy search boundary without full-app measurements. The direct git checkout and production domain still fail DNS resolution in this environment; npm dependencies and production build are unavailable. No cold/warm bundle, network waterfalls, LCP, INP, full month navigation or real mobile timing is claimed.

Two concrete repeated-work sites were addressed:

- Calendar/list/search date rendering: use one memoized `Intl.DateTimeFormat` for the same locale and options instead of calling `Date.toLocaleDateString(locale, options)` for every displayed date on every render. Recreate on locale change; search creates its formatter only while open. Preserve `parseDateKey`, date-only timezone behavior, localized text and list/search invalid-date fallback. No dataset/timezone change.
- Local cached search: `src/utils/holidaySearch.ts` keeps the previous name/localName/description substring predicate, original order and object identity, empty-query limit of eight and nonempty limit of 15. Stop after 15 matches instead of building all matches and discarding the tail. Sparse/absent queries still scan every row; no ranking change, network request or global-search behavior change.

#### Actual isolated measurements

Chromium 144.0.7559.96, Node 22.16.0, system TypeScript 5.8.3, Tailwind 4.1.10. Date comparison runs in real Chromium in Pacific/Kiritimati and Pacific/Niue, across the eight locale mappings and calendar/list/search formatter options. All 2,016 date strings (48 combinations of locale/timezone/options, each 42 dates) matched exactly. Invalid-date fallback text matched in these combinations. Calendar timing uses three representative locales (`en-US`, `fr-FR`, `zh-CN`) in both timezones, five alternating-order samples each, 25 repetitions of formatting 42 dates per sample. Median of per-render formatter-only times: **4.118 ms before, 0.048 ms after**. The after timing measures reuse of an already created formatter, not first-time construction, React rendering or app startup. The result is a microbenchmark, not a whole-page speedup.

The exact new TypeScript search helper was transpiled and executed in Chromium, against the original predicate on a 1,200-row synthetic index. Ten queries (empty, broad, late/rare, no match, local-language and description) returned identical ordered results. The common query `holiday` matched every fourth row, so inspected records fell from 1,200 to 57 (95.25% fewer inspected records, not a measured speed improvement); the late and absent cases remained 1,200, empty query remained zero predicate visits. Do not extrapolate these results to actual dataset composition. Standalone strict TypeScript checking of the helper passed.

### H4.4: focused interaction and accessibility

- About: existing portal and `useFocusTrap` now provide an accessible named modal, initial focus, Tab/Shift+Tab wrapping, Escape and focus restoration. Close control is 44 by 44 CSS px with localized name. Restore prior body overflow, not an unconditional empty value. App restores the mobile menu opener before its controls unmount, and menu cleanup restores the original body style. Search also locks background scrolling while open; remove the redundant 50ms focus timer so it cannot steal focus after the visitor moves to another control.
- Explicit About/search opening cancels the one-shot shared-holiday lookup, including the global search shortcut and bottom navigation, to prevent a delayed result from opening another modal over the chosen dialog. Leave canonical/legacy share-link lookup and identity resolution unchanged when no explicit navigation supersedes it.
- Category chips retain radio semantics with one tab stop (selected item), arrow-key wrapping and Home/End navigation. Native header view buttons use a named group and `aria-pressed` rather than an incomplete tablist pattern. Preserve selection, existing URL behavior and visual design. Today in the calendar has `aria-current=date`; decorative icons and six new accessibility labels are localized in all eight packs. The results section now uses a short screen-reader-only month/country/category/loading status instead of making the whole changing calendar and widgets a live region. Existing data-quality/error notices remain separate; no new success assertion or hidden quality status.
- Strengthen the shared focus indicator with a solid 2px outline and 2px offset using existing light/dark primary text tokens; give the category scroll container enough padding for the outline. Add a `prefers-reduced-motion: reduce` override for animations, transitions and smooth scrolling; normal system preference keeps previous effects. No separate theme/motion settings or dependency.

#### Actual isolated browser verification

The exact original `AboutModal.jsx`, `CategoryFilter.jsx`, `index.css` and existing `useFocusTrap.ts` were reconstructed and their Git blob SHA values matched the pinned revision. `git apply --check` and `git apply` passed on the three changed files. Patched blob SHAs: About `c049a4865b64f064cd59ef79044e665fc261739e`, Category `9dd70d32987dd5d771108ad54c8e6edf78f81913`, CSS `201a735e80319e40a8e87aaacc42712f5da71b98`. All 38 tracked code/locale hunks were compared at their exact line positions with the pinned connector source (FNV-1a context fingerprints); no mismatch. Full repository checkout is still unavailable. TypeScript syntax parsing/transpilation passed for both versions of the verified JSX, existing hook, helper and new tests. This is not a full project typecheck.

Four before and four after real Chromium DOM fixtures (320x480 and 1280x800, light and dark) executed the actual transpiled CategoryFilter/About callbacks and shared focus hook using a minimal JSX renderer and mocked React effect/ref lifecycle and translations; exact project CSS compiled by system Tailwind. No actual React app, server requests, network, or AI. All **4/4 patched scenarios passed**: arrow selection/wrap/Home/End/Tab exit, dialog name/modality/initial focus/Tab wrapping/44px close/scroll lock/Escape/opener and prior overflow restoration, solid focus ring, zero fade/shimmer/spin/pulse animation and zero transition duration with reduced motion, automatic scroll, and preservation of normal motion. Before fixtures lacked these arrow controls, named modal and initial/wrapped focus; reduced-motion preference left the original animations running. This verifies specific browser interactions, not a screen-reader or WCAG conformance audit.

### Regression tests and H4.5 acceptance

Added four Vitest cases in `src/utils/holidaySearch.test.ts` (limits, ordered identity, early stop, local names/descriptions/missing fields) and eight Playwright scenarios in `e2e/h4-accessibility.spec.ts` (desktop/mobile About focus, radio keyboard behavior, native view control, reduced motion/light/dark focus, search scroll/focus, delayed shared lookup against About/search). Every fixture AI endpoint is intercepted. These repository tests were authored and syntax-checked but **not executed** in this environment. Full lint/typecheck/Vitest in both timezones/build/Playwright remains required. Normal PR CI only after explicit approval, no manual triggers/reruns.

For H4.5, keep the release verification compact: normal CI and existing production browser smoke, cold/warm resource counts/bytes and timing for representative calendar/list/search mobile/desktop on actual build SHA, one real phone (including Safari if available), keyboard and a representative screen-reader pass (theme/language selectors, calendar, results, modal focus), dark/light, reduced motion, long labels, empty/partial/stale/failure, multi-country and exact region, share and ICS/subscription. No claim of exhaustive contrast/AT coverage or general frontend performance baseline; measure before further optimization. Only fix demonstrated high-value failures, not cosmetic or speculative refinements. H3 live production acceptance and provider-account spend protection remain OPEN. No deployment, paid AI request, manual CI or remote write in this candidate.

## H4.5: merged-code acceptance and release closeout (2026-12-12 US Eastern / 2026-12-13 UTC)

**Status: H4.1–H4.4 implementation merged; merged-code CI and Cloudflare build PASS. Production acceptance BLOCKED in this environment. H4.5 is not fully closed.** This record supersedes earlier candidate-only verification statuses without changing their historical evidence. H4.5 makes no application, data, Worker, dependency or CI workflow change; only this record and the existing opt-in production browser smoke are updated. No push, PR, deployment, manual CI invocation/rerun, paid AI request or provider account change in this candidate.

### Verified release baseline

- Latest main: [`441994d606fcee6e5e12e0cdb204ae1502d6aead`](https://github.com/mingzhangyang/global-holiday-calendar/commit/441994d606fcee6e5e12e0cdb204ae1502d6aead); no open PR at the final check. Merged [PR #28](https://github.com/mingzhangyang/global-holiday-calendar/pull/28) final head `1fbd829a1b9b6904aaa855ebfb40dbaa19fcf720`. The two commits have identical Git tree `11212401d812732176a0d1e77625b6456e10d4bc`. This includes review follow-ups after the original H4.3/H4.4 candidate.
- Final PR [CI 49044126775](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49044126775) PASS, including PR-only real scope/identity migration verification. Actual job logs show 53 Vitest files / 418 tests passing in **each** of Pacific/Kiritimati and Pacific/Niue; full Playwright run 42 passed (32.0 s).
- Merged-main [CI 49044907912](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49044907912) PASS, completed 2026-12-13T00:21:49Z. Actual [checks log](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49044907912/job/150859816924) shows 53 files / 418 tests in each timezone, lint/typecheck/build; actual [E2E log](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49044907912/job/150859816919) shows 42 passed (27.0 s). Main workflow's PR-only identity migration check is not required for the push event; evidence is from the successful PR workflow. Playwright uses local built preview + API fixtures, not production or paid AI. No claim of real-device or assistive-technology coverage from Chromium automation.
- Cloudflare GitHub check `Workers Builds: global-holiday-calendar` for this exact main SHA: completed/success at 2026-12-13T00:21:39Z, build ID `97d3c009-6768-4123-97db-eb6eba85c1d9`. This is positive build evidence, not independent confirmation of which Worker version or frontend assets are serving at the custom domain. GitHub's deployment-list endpoint is not accessible from the connector; no direct Cloudflare account inspection.

### Actual build-size baseline (Vite logs)

Compare pre-H4 main `f144713bf59f23ee79ee7975472de4993c590ac8` ([checks job 150823993891](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49033875158/job/150823993891)), post-H4.2 main `f71f2c2deaf576724f6aeea6455204286d10da4e` ([checks job 150848424118](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49041399183/job/150848424118)), and current main checks job above. Units are the rounded kB reported by Vite, not transfer bytes measured on production.

| Asset | Before H4 raw / gzip (kB) | After H4.2 raw / gzip (kB) | After H4.4 raw / gzip (kB) |
| --- | ---: | ---: | ---: |
| Entry JS | 332.74 / 102.26 | 335.42 / 103.08 | 337.03 / 103.63 |
| CSS | 73.12 / 12.17 | 74.42 / 12.45 | 74.21 / 12.49 |
| Entry JS + CSS | 405.86 / 114.43 | 409.84 / 115.53 | 411.24 / 116.12 |
| About chunk | 3.59 / 1.29 | 3.59 / 1.29 | 3.71 / 1.30 |
| HolidayModal chunk | 11.34 / 3.39 | 11.84 / 3.52 | 11.84 / 3.52 |
| MarkdownContent chunk | 119.20 / 36.64 | 119.20 / 36.64 | 119.20 / 36.64 |

Combined entry JS/CSS gzip growth +1.69 kB (~1.48%) over H4. The HTML entry, language chunks and lazy modal/Markdown chunks remain separate. Entry JS/CSS observed in both merged-main jobs: `/assets/index-Bkmx3Xmy.js` and `/assets/index-B4imWFU8.css`. Keep as release fingerprint evidence for this tested build, not a guarantee that another build environment emits identical filenames. No justification for more speculative frontend splitting, caching or visual refactors from these static metrics. H4.3's isolated hot-path measurements remain valid in their limited context; actual site LCP, INP, network resource/transfer cost and real-device performance are not measured here.

### Production access and smoke candidate

- Direct DNS lookup for github.com, registry.npmjs.org and holidays.orangely.xyz returned no addresses; HTTPS HEAD failed with curl exit 6 (could not resolve host). Web retrieval of the homepage, country list and public US/GB calendar API did not return a response. A real Chromium 144.0.7559.96 navigation to the production homepage, with non-read/AI request blocking, failed `net::ERR_BLOCKED_BY_ADMINISTRATOR`. Even a synthetic local HTTP browser fixture was blocked by the same execution environment policy. No production HTTP status, asset hash, API payload, screenshot or live timing was observed. This is an environment blocker, not evidence that the public site is offline. No attempts to bypass the restriction.
- Preserve the original four production browser checks in `dataset/production-browser-smoke.mjs`; add two compact H4 scenarios (desktop keyboard/category/About/list; short mobile list/picker/search/reduced motion). Compare observed entry JS/CSS paths with an optional pair of expected paths from the intended build log; both are necessary for fingerprint matching. Capture cold fresh-context and warm same-context reload measurements for calendar and mobile list, plus search-open-to-match observation, same-origin resource counts and browser-observed transfer bytes. Routing disables browser HTTP caching, so the warm comparison is **application storage only**, not an HTTP cache or cold/warm user benchmark. Asset matches establish frontend fingerprint consistency, not Worker commit identity. Report JSON with statuses; exit 1 for failure, 2 if blocked with no failures, 0 for all checks passing. Without expected paths, generic smoke may pass but build fingerprint remains unverified.
- Context-level routing blocks every non-GET/HEAD request and every `/api/holiday-info` request (including query and trailing slash); service workers disabled; unexpected blocked requests fail a completed scenario. No AI click, real AI call, mutation or new CI step. Node `--check` succeeded. Deterministic Node VM tests executed the exact request-guard, metric collector and asset-check functions with mocks: guard 7/7 (read, write and AI paths), resource accounting passed (cross-origin exclusion, navigation bytes and script/style/API counts), fingerprint 4/4 (match, incorrect entry, incorrect CSS, generic unpinned mode). The npm-locked `@playwright/test` package is not installed locally; full enhanced script/browser scenarios are authored, **not run** against either a real deployed app or full local build. The helper test is not network/HTTP or app verification. The full app CI results above refer to the merged code, not this smoke-only candidate.

Run in a network-enabled terminal from a checkout containing this smoke update, after verifying Cloudflare's deployed Worker version for the intended commit. The expected paths below are for the tested `441994d` build; refresh from current build logs if the intended build changes. If Cloudflare emits different hashes for an independently verified build, document that mapping rather than removing the assertion. No automatic deployment or CI invocation:

```sh
set -o pipefail
npm ci
npm run test:e2e:install
H4_EXPECTED_ENTRY=/assets/index-Bkmx3Xmy.js \
H4_EXPECTED_CSS=/assets/index-B4imWFU8.css \
node dataset/production-browser-smoke.mjs https://holidays.orangely.xyz | tee h4-browser-smoke.txt
```

In a Bash shell, set `set -o pipefail` before the pipeline, so a nonzero smoke exit cannot be masked by `tee`. Retain the JSON output, actual deployed version, UTC run time and browser/device context; repeat once only if required to distinguish transient failures. Run the existing read-only data/API smoke separately: `node dataset/production-smoke.mjs https://holidays.orangely.xyz --expect-h24` (public multi-country, reviewed regional, search and ICS identity; no AI calls). Check the rolling subscription via the actual copied feed URL with read-only GET/HEAD, or reuse the separately authorized H3 security smoke, which covers subscription headers. H3's security smoke/account gates remain independent. Do not issue valid paid AI requests in H4 acceptance.

### Final acceptance gates

| Gate | State and evidence |
| --- | --- |
| H4.1–H4.4 merged code / project tests | PASS, exact tree and actual PR + main CI logs |
| Frontend build / Cloudflare build | PASS, exact main build logs and check; static bundle baseline recorded |
| Deployed version / live six-scenario browser smoke | BLOCKED; confirm actual deployed version and matching assets, then real smoke 6/6 |
| Production API, regional data, share / ICS / subscription | BLOCKED; reuse existing production checks, no paid AI; mocked full-app E2E and data audits passed |
| Live cold/warm application measurements, HTTP-cache/CWV baseline | NOT MEASURED; collect smoke observations first; separate normal-browser measurements for real HTTP cache, representative page performance, LCP/INP as available |
| Real phone / Safari and representative screen reader, long labels, both themes | NOT RUN; compact manual pass, including theme/language selector keyboard, modal opener restoration, empty/partial/stale/unavailable state and date/view/navigation. Chromium emulation is not physical device/AT verification |
| H3 deployment/security verification and account-level provider quotas/spend protection | OPEN from H3, not closed by H4 or by successful build |

No evidence of a new application defect requiring an additional functional patch in this acceptance run. Keep H4 development complete; keep H4.5 production acceptance open until the outstanding live evidence is obtained. After collecting it, update this record rather than expanding the project scope. Candidate changes are limited to the smoke script and this documentation.
