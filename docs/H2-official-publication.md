# H2.3-B1: reviewed official-scope publication

## Baseline and boundaries

Base: `275c41babed27abecfaf03f5273742ce02e68395`, merged PR #17.
The final #17 CI artifact (run 48935898668, artifact 16600911307) contains
actual published-v3 comparisons for all 30 evidence scopes. Twenty-six scopes
are reviewed; Canada federal employment and India central-government office
calendars remain diagnostic only. No new legal source decisions are invented.

The registry `dataset/config/official-publication.json` pins the canonical
A evidence/correction hashes, frozen engine evidence digest, and every exact
published before tuple (identity, date, name, role and assigned UID). The
build fails for stale/missing/additional tuples, unreviewed additions, changed
scope coverage, changed source citations, or allocation collisions. The
registry must be revised deliberately alongside future reviewed source changes.

## Publication policy

This page covers official calendars only. Years without an official list can be
served from reviewed rules: see [calculated calendars](H2-rule-projections.md).

- Keep original `holidays` and `regionalLedger` data and their allocations
  unchanged. Generate an `officialPublication` overlay in each reviewed
  country-year shard; the Worker independently reconstructs and verifies it.
  The manifest and input hash include the publication registry revision.
- A reviewed country default selects its authoritative public scope. For US
  reviewed years this is the OPM federal observed workday calendar, **not**
  an all-states holiday calendar. Nominal dates remain in the extended view.
- CN statutory dates and partially applicable holidays are distinct. The
  2024 legal baseline and 2026/2027 statutory change are independent scopes;
  do not treat ordinary rest days or compensating workdays as statutory events.
- UK region bank holidays are labeled bank, not nationwide statutory. AU
  ACT/NSW statutory changes are exact-path only. Newly added regional events
  enter country-wide extended inventory but not the country default.
- Complete reviewed regional public lists can supersede raw public-scope
  engine gaps. Extended regional queries still require the existing complete
  ledger; no new blanket regional/legal coverage is inferred. Keep the
  explicit `regionMode=rule-predicted` consent/query syntax; verification is
  per event, and authority metadata identifies the reviewed scope.
- Keep all matched IDs and assigned UIDs. Add ten independently hashed
  official event identities with immutable UIDs. The 38 exclusions are
  scope changes, not globally retired identities. An out-of-scope event may
  cease appearing in an existing public subscription; no new UID is assigned
  to the surviving events, and exclusions are retained in extended inventory
  where the corresponding scope can be served. Old ICS files imported as
  static files are not automatically updated by this migration.

## Product and acceptance

API, search, ICS, SEO, front-end category selection, event sharing and region
subscription preflight use the reviewed data. Display official scope and
source links separately from prediction, including in all eight language
packs. Official scope detail must not substitute an AI-generated legal claim.
Confirmed regional ICS entries require exact scope and evidence markers.
Invalidate the prior client cache namespace. Scope filters retain exclusions
in extended data without asserting that they belong to the reviewed public
calendar. Official provenance for other entries remains unresolved.

CI must run the prior identity and v3 snapshot isolation gates unchanged,
then independently read the generated assets, compare the 26 effective
public scopes in both directions, bind every allocation to the original
published comparison and check new UIDs against all legacy and regional
allocations. The CI artifact includes the official publication audit.
Synthetic raw Worker suites use an isolated empty official registry; new
real-registry integration cases verify the gate and cross-endpoint behavior.

Local validation replays actual frozen identity evidence and reconstructs
regional allocation using the merged regional algorithm. Root public before
sets are supplied by #17's actual published comparisons, not independently
regenerated from the upstream engine. This is a migration replay, not a full
fresh dataset build or a production certification.

## Remaining B work / release boundaries

B1 publishes the 26 reviewed statutory, bank, and federal observed scopes.
B2 should implement separate Chinese annual rest/makeup-workday display and
subscription policy, complete explicit revision/retirement transitions for
future date corrections, and evaluate real Worker size/latency and browser
layout. B1 introduces no date changes to already matched identities. Expanded
CA/IN/institutional scope, further jurisdictions and historical legal coverage
remain H2.3-C; general astronomical/prediction verification remains H2.4.
No production deployment until full CI and independent read-back validation.

## H2.3-C-Final — limited practical publication

Base: merged #19 `e9fcfb6587b9b878526ed0bd8c9c5de77dfe48a3`;
actual ledger comparison: final #19 CI run 49003509641, artifact 16629292306.
Reuse the existing A/B1 registry and overlay (no new publication mechanism).
The three reviewed scopes have 36 full-day events: 35 exact existing ledger
allocations, one new Tasmanian Easter Sunday UID, and two QLD exclusions of
part-day Christmas Eve. Preserve the raw ledgers and original country records.
Anzac Day 2027-04-26 in QLD and Boxing Day 2027-12-28 in TAS already match the
civil date and exact authority alias; the original provider role is nominal,
so bind that existing raw role instead of replacing its UID. Official evidence
records their substitute role separately. All 26 prior plans and 48 prior
correction decisions remain unchanged; the registry revision and source hashes
are updated. Cumulative publication: 29 scopes, 331 events, 11 additions,
40 exclusions. Bump the national browser cache prefix for the changed overlay.

The C1 archive is retained unchanged and diagnostic-only. No claim that the
other regions or years are officially verified; no additional C2/C3 research
in production or new CI requirements. Normal CI must read back all scopes,
verify raw dataset and global UID isolation and exercise the browser. No
production deployment in this change. H2.4/H2.5 are the next product priorities.
