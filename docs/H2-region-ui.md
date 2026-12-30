# H2.2-C: region selection and product integration

Baseline: merged PR #15, `2379004a243ff57c9d34a18fe9bae6ae8b6ecae4`.
The final PR run 48928291935 passed 308 tests in each timezone, 6 E2E tests,
real 199-country / 4,179-shard generation and exact 95,479-row legacy migration.
The merged-main run 48929085797 also succeeded. Its region ledger is not
an official legal source: 5,809/7,875 public path-years are structurally ready.

## UI and request contract

- One country, one optional exact engine path. Multiple countries still use
  national comparison; changing country clears region. The region list is
  fetched from the current year’s validated single-country inventory, not
  guessed from a generic ISO list. Common path names are human-readable;
  other paths display their literal provider codes.
- `jurisdiction` and `regionMode=rule-predicted` are a pair in the address bar,
  request, share and subscription URL. Malformed/multi-country/mismatched
  selection requires explicit reset, never silently becomes national.
- Region rows require exact path, country, year, scope, rule-predicted
  verification, adopted IDs and UIDs; statutory scope uses `legalNature`,
  not country-default `scope`. No persisted or stale regional cache. Only
  identical in-flight requests coalesce. Error/unknown/blocked data remains
  unavailable. Old results are hidden immediately when the view key changes.
- Calendar/list/legend/stats, upcoming (including next-year lookup), and
  selected-region search share that contract. Global search is disabled in
  region mode, and country-level cultural trivia and AI detail are omitted
  rather than implying a regional legal explanation. All eight locale packs
  contain the region labels and status copy. Region proper names are not
  translated or inferred from unknown provider codes.
- Shared holiday links keep the exact country, path, mode, year/date and
  stable event ID; statutory events use public scope and other events all
  scope. National links remove stale region parameters. Missing canonical
  IDs never open a different event with the same name.
- Subscription control exposes a rolling two-year URL only after its actual
  response is a complete ICS (for regions, matching path and tentative events).
  The address is selectable and has a webcal link. It follows public/all
  request scope, not narrower display categories. Later refreshes may fail
  as data readiness changes; that is deliberate fail-closed behavior.
- An official regional calendar is published year by year, so from 1 January
  UTC the later rolling year usually has none yet. If the first year has an
  official public calendar, the feed then ends at the last year before the
  unpublished ones instead of answering 503. It says so with
  `X-HOLIDAY-COVERED-THROUGH:<year>` and a matching `X-WR-CALDESC`, and the
  subscription control shows which year is still to come. The next year joins
  the same address once it is published.
  - A next year with [calculated dates](H2-rule-projections.md) counts as
    present: the feed is complete, those events are tentative, the description
    names the year and the control shows a notice.
  - "Unpublished" means that the shard loads, passes every check and holds no
    calendar for the selection: the chosen basis has no reviewed scope, or the
    unreviewed regional rules are held. A missing, failing, malformed or
    mismatched shard, a year between two others, an unpublished first year,
    extended scope and regions without an official calendar all keep the 503.
  - The client accepts a single-year feed only with that property and only if
    every event is an official one of the current UTC year.
  - While the next year has no calendar, the control puts the basis in the
    address even when there is only one. That year may be published with
    several, and an address without a basis would then answer 400.
  - Known limit: an address without a basis can include rule-predicted rows for
    the next year. If a data update later holds that year for review, those rows
    leave the feed, and calendar clients may remove them.
- Region URLs get noindex metadata; national indexable pages are unchanged.
  The date navigation and URL parser enforce 2015–2035.

## Release checks

Run npm ci, lint, typecheck, both Vitest timezones, build and Playwright.
In addition to existing tests, cover rapid region/scope/year changes, blocked
regions, absent inventory, no accidental fallback or persisted region cache,
exact-ID sharing, public-only readiness and incomplete multi-year ICS. Verify
responsive selector and subscription behavior in both themes and all eight
languages on desktop and mobile. Test with real Worker assets (not only the
Playwright stubs), including a known ready path and a blocked path from the
latest audit. Confirm dataset generation and canonical UID/legacy projection
remain unchanged. Inspect network bytes, latency and Worker CPU for the
largest ledgers. No new infrastructure or runtime external API is introduced.

H2.3 still owns official source corrections and legal decisions. H2.2-C does
not convert rule predictions to verified facts or release blocked paths.
