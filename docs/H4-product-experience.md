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
