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
