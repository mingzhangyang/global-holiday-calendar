# H2 — Global holiday accuracy and jurisdiction governance

Status: **H2 closed** after H2.5 production acceptance on 2026-12-12.
Release main `b03228db19e5cc6ceb1c6b5b8c94eb3238439a82`, CI run 49013542406,
https://holidays.orangely.xyz. See [H2-4-H2-5-acceptance.md](H2-4-H2-5-acceptance.md).
This document distinguishes implemented code, evidence, and proposed designs.
It is not a statement that the dates are all officially verified.

## Historical H2.1 baseline and scope (2026-12-11)

Repository `mingzhangyang/global-holiday-calendar`, main
`53feb64e0d18af6810bfcd84e7b81f4d11eddcac` (PRs #9, #10, #11 merged; no open PRs
or H2 branch returned by the GitHub queries on 2026-12-11). No remote write,
PR or deployment was performed. Reviewed README, `docs/data-quality.md`,
`dataset/build.mjs`, generator/contract/cache/official audit, generator tests,
Worker holidays/search/ICS/quality tests, frontend export/types/navigation and CI.
No repository-level AGENTS.md was present in the recursive main tree.

Evidence: [main commit](https://github.com/mingzhangyang/global-holiday-calendar/commit/53feb64e0d18af6810bfcd84e7b81f4d11eddcac),
[CI run 48887994525](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/48887994525).
The `checks` and `e2e` jobs succeeded. The checks job log independently confirms
both time zones had 214 passing tests (22 files each) and a real-engine cold
build generated the following baseline:

| Metric | H1.5 baseline | H2.1 result |
| --- | ---: | --- |
| Countries/territories | 199 | Not measured |
| Calendar years | 2015–2035 | Not measured |
| Shards | 4,179 | Not measured |
| Holiday rows | 95,479 | Not measured |
| Generator issues | 1,211 | Not measured |
| Shards with generator issues | 321 | Not measured |
| Extra official-calendar comparison rows | 13 | Not measured |
| Published-calendar comparison | Not implemented | Not measured |
| Legacy regional legal-classification signals | Not measured | Not measured |

The original generator/record schema and published date/classification values are
not intentionally changed by H2.1. The input hash and report will change; do not
claim a zero row delta until a real-engine comparison has run.

H2 does not introduce a live holiday API, databases, KV/R2/D1, a new UI overhaul,
AI-security work or an unrelated SEO redesign. Keep H1 completeness and degraded
response handling, including non-cacheable failures and no incomplete successful
ICS feeds. Keep both UTC+14 and UTC−11 tests. No backward compatibility layer for
unreleased new data semantics is required. Public repository CI must run normally
when pushing is separately authorized.

## Original H2 delivery order and exit gates (historical)

The current plan is the H2.3-C-Final decision at the end of this document;
the following table records the original plan, not current status.

| Phase | Requested work | Implementation and exit gate | State |
| --- | --- | --- | --- |
| H2.1 | A | Diagnostic report and dataset diff; baseline and full-engine report; preserve all signals, assign review queue | Code prepared; full report pending |
| H2.2 | B, C, G identity | Shared v2 contract, region inventory/default policies, exact jurisdiction coverage, stable identity and legal variants, Worker/client integration for new schema | Proposed; depends on H2.1 full evidence |
| H2.3 | D, E | Deterministic offline correction engine; official scope-aware annual fixtures with both missing and extra checks; 9-country 2026/2027 + historical tests | Proposed; depends on H2.2 contract |
| H2.4 | F, G confirmation | Astronomical and traditional rules, local dates/time zones, independent confirmation/provenance statuses | Proposed; depends on H2.2/3 |
| H2.5 | H | All consumer paths, i18n, date limits, stable ICS identity/status, Playwright, final full-engine diff and production readiness | Proposed; CRLF fix prepared early |

Each phase must update this document and `docs/data-quality.md` when behavior
changes. H2.2 must migrate generator, contract, shards, Worker and consumers
coherently, not ship a generator-only classification change that silently alters
country defaults. H2.3–5 must not mark unverified rows as official.

## H2.1 implementation and review taxonomy

`dataset/lib/quality-audit.mjs` classifies all known v1 warning prefixes and
retains unrecognized signals verbatim as P1 review items. It reports affected
country-years, counts by code/category/priority/country/year, source evidence,
and a suggested action. `dataset/build.mjs` embeds the summary, audits the
actual serialized shard (not a second raw-engine probe), and records the
legacy regional-public rows separately. Cache reuse also requires a current
H2 audit report; existing output integrity checks remain. No existing generator
or official sample/calendar gate is removed or weakened. A malformed published
calendar spec fails the build; observed differences stay visible for review.

`official-calendars-2027.json` now explicitly distinguishes Japan's national
public calendar, US federal observed workdays, and GB regional bank calendars.
An OPM nominal weekend date next to an observed date is a scope discrepancy,
not automatically an invalid holiday. A regional bank calendar is not a
national statutory calendar. Date-only set equality cannot establish names,
legal classification, partial-day rules or substitute linkage. Source-specific
identity-aware equality is a required H2.3 exit gate. Existing official sample
checks are not relaxed. The new published-calendar review is diagnostic until
its scopes and known legitimate extra dates have been validated.

The national audit uses nationwide rows only; the regional audit uses inherited
national rows, explicitly applicable state rows, or rows covering every listed
child. Partial child coverage alone does not imply statewide coverage. This is
an audit of the **existing v1 representation**, not an assertion that all engine
jurisdiction inventories are official administrative boundaries.

| Issue class | Initial priority | Detection / next action |
| --- | --- | --- |
| Missing statutory holiday | P1 | Official date missing in final or engine set; verify scope and identity |
| Extra statutory holiday | P1 | Official comparison extra rows; distinguish nominal dates, actual dates, bank-only or regional exceptions |
| Date offset | P1 | Investigate missing/extra pairs against official identity; no automatic pairing |
| Substitute/workday | P1 | Audit known substitute samples; separate observed, substitute and compensatory workday in H2.2–3 |
| National/local mixing | P1 | Quantify v1 regional-public demotion and inclusion in the country default |
| Jurisdiction rule conflict | P1 | National/state rule absent in descendants; verify applicability and exception law |
| Identity/duplicate | P1/P2 | Preserve classification/name collision warnings; separate variants with stable identity in H2.2 |
| Name/translation | P2 | Preserve missing English and local-name conflict evidence; reviewed aliases |
| Historical rule expiry | P1 | Not yet measured; effective-date fixtures and reviewed corrections in H2.3 |
| Future unconfirmed dates | P1 | Not yet measured; evidence/verification status in H2.4 |
| Structural coverage / build failure | P0 | Keep existing hard failure checks; never publish incomplete data |
| Unknown signal | P1 | Retained unmodified; triage rather than suppress |

The report records the evidence for every existing generator warning, official
missing date/extra row and legacy regional discrepancy. These are distinct
metrics, not a single defect total. A warning is not a confirmed legal error.
Report counts for unavailable measurements are null, never zero.

Known code-level defects (not full-engine findings):

- `generator.mjs`: `MAJORITY_SHARE` and `regionalShare` demote regional statutory
  holidays with minority coverage to cultural and admit majority coverage into
  country default public scope. Remove this rule in H2.2, not by deleting checks.
- `generator.mjs`: name/date-based UID groups legal and substitute variants,
  then picks root or most-covered variant. A regional rename can create a second
  event. Preserve legal variants/aliases; add negative tests for collisions.
- `official-calendar-audit.mjs`: raw-engine comparison checks dates rather than
  the final publication. H2.1 adds the published layer; H2.3 strengthens it.
- `checkOfficial`: a national sample can match a majority-region public row in
  v1; national scope must be explicit in H2.2.
- `src/types.ts`: client model lacks several jurisdiction/verification fields.
  Review cross-country aggregation, cache keys, default filtering and URL state.
- `worker/ics.js` and `src/utils/calendarExport.ts`: previously omitted trailing
  CRLF. Both now use `serializeIcsLines`; RFC 5545 §3.1
  (https://www.rfc-editor.org/rfc/rfc5545.html#section-3.1). UTF-8 75-octet folding
  and exclusive all-day DTEND remain. UID and confirmation status work is still
  pending H2.2/H2.4, including unconditional `STATUS:CONFIRMED` today.
- `MonthYearPicker.jsx`: hardcoded 2020–2030 differs from 2015–2035; month arrows,
  URL parsing and today/upcoming/search paths need a shared range in H2.5.

## Proposed v2 record contract (H2.2; not yet shipped)

Use a small number of independent dimensions instead of one mixed category:

| Field | Meaning / constraints |
| --- | --- |
| `id` | Stable occurrence identity for one country, holiday key, cycle year, role and applicable legal variant. Independent of display name and corrected date. |
| `holidayKey` | Stable curated/source-backed holiday identity; provider rule keys are evidence, not universal identity. Never guess aliases from name alone. |
| `date` | ISO civil date in the stated legal jurisdiction; not a UTC conversion of midnight. |
| `legalNature` | `statutory`, `bank`, `sector`, `none`, `unknown`. A statutory bank holiday can have `statutory` with an additional sector restriction. |
| `kind` | `holiday`, `religious`, `cultural`, `astronomical`, `observance`, `workday`. Can coexist with a statutory legal nature. |
| `jurisdictions` | Exact covered legal paths, national root only when truly national; explicit exclusions when supported by evidence. |
| `role` | `nominal`, `observed`, `substitute`, `additional`, `compensatory-workday`; link to nominal occurrence when applicable. |
| `verification` | `official-confirmed`, `official-rule-derived`, `rule-predicted`, `pending-confirmation`; evidence references and `corrected`/correction IDs orthogonal to status. |
| `name`, `localName`, `aliases` | Display and search values; never identity. |
| `provenance` | Source/rule/version and reviewed correction IDs; compact source catalog rather than duplicated prose in every shard. |

Exact names are proposed for implementation review. Avoid storing multiple
contradictory classifications; a display category or `scope` must be derived
by one shared predicate, not treated as legal evidence. A country may have
federal, country-wide, sector-only or regional calendars: encode a small explicit
country-default policy (for example US federal default, GB common bank dates
with clearly labeled constituent calendars). Do not count regions or population
to determine legal applicability. A nation without an established root rule
must not be called officially nationwide just because all engine paths agree;
use explicit policy and evidence. For AU, CA, IN and DE preserve state/province
and local rules; support child queries only if the inventory identifies them.

A region selector appears only where useful. Use canonical path values in
calendar/search/upcoming/share/ICS and cache keys. National rows appear in
regional results only when applicable; include exclusion/inheritance rules.
Return a clear invalid/unsupported region response rather than silently using
another calendar. Keep `quality.status=complete` only as coverage/readability
contract; show verification independently. Preserve distinct legal and regional
variants when cross-country UI groups events; group display, not source identity.

## H2.3 official evidence and correction plan

Priority: official dated annual announcement/legal regulation > reviewed
long-term official rule > pinned engine > cultural/astronomical calculation.
Keep a reviewed, versioned source/override inventory under `dataset/config/`.
No build-time web calls. Each correction needs a stable ID, country/path, year
or effective period, exact selector and expected match cardinality, operation,
source URL and authority, review date, explanation, verification state and a
regression fixture. Supported operations: add/remove, amend date/name/nature,
change jurisdictions, add substitute or workday and apply historical exceptions.
No silent no-op, ambiguous selector or contradictory equal-priority rule.
Record before/after evidence in the report; build validates after correction.

Initial source queue (not a claim of completed certification). The first three
links are already repository fixtures; the others are entry points located for
future scope-aware review, not imported correction rules.

| Country | Official source / scope | Review work |
| --- | --- | --- |
| JP | https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html | Cabinet Office holidays; 2019/2020/2021 special dates, substitutes, citizens' holiday, equinoxes |
| US | https://www.opm.gov/policy-data-oversight/pay-leave/federal-holidays/ | Federal observed workdays vs nominal statutory days; federal law, state sources, Juneteenth effective year |
| GB | https://www.gov.uk/bank-holidays | England/Wales, Scotland, Northern Ireland calendars and substitute dates |
| CN | https://www.beijing.gov.cn/zhengce/zhengcefagui/202511/t20251104_4258873.html (State Council 2026 notice republished by Beijing, 国办发明电〔2025〕7号); https://sousuo.www.gov.cn/zcwjk/policyDocumentLibrary | Statutory law vs annual rest/work schedule; 2027 notice independently confirm; historical policy revisions |
| DE | https://www.gesetze-im-internet.de/einigvtr/art_2.html ; https://www.gesetze-bayern.de/Content/Document/BayFTG-1 | Länder statutes and municipality scope; all states, not just Bavaria |
| FR | https://www.service-public.gouv.fr/particuliers/vosdroits/F2405 | National legal days, Alsace-Moselle and overseas scope; Good Friday conditional at municipal level |
| CA | https://www.canada.ca/en/services/jobs/workplace/federal-labour-standards/vacations-holidays.html | Federal labour standards apply to federally regulated employees; province/territory sources required |
| AU | https://www.fairwork.gov.au/employment-conditions/public-holidays/2026-public-holidays ; https://www.fairwork.gov.au/employment-conditions/public-holidays | State/territory and partial-day arrangements; official state links and NES |
| IN | https://dopt.gov.in/ ; https://ctb.rajbhasha.gov.in/pdf/holiday_list_2026.pdf (candidate 2026 DoPT memorandum; not yet reviewed) | Central government office scope, restricted holidays, state/UT gazettes; 2027 official notice and local lunar decisions |

Only compare authoritative scopes with their corresponding output. Do not use
federal offices as evidence for every workplace. Annual fixture coverage must be
explicit for 2026/2027 and representative historical years; record the review
version and any unavailable annual announcements. Exact matching must include
negative expectations and known nominal/observed distinctions; do not simply
ignore extras. No corrections have been applied in H2.1.

## H2.4–5 observances and integration gates

Audit `worker/observances.js`: Chinese solar terms, Japanese Setsubun/Higan/
Hachijuhachiya/Hangesho, equinoxes/solstices, leap/year boundaries, actual IANA
zones and DST, and multi-zone jurisdiction date policy. Distinguish astronomical
instant from local civil date and traditional rule date. Recheck 2025 Japanese
examples with a reliable source; do not replace changing dates with constants.
Verify prediction vs published official dates and reviewed correction markers.

Integrate country inventory, calendar/list/upcoming/search/URL/share, ICS export
and feed, SEO country/month pages and all eight locale packs. Add stable ICS UIDs
and accurate confirmation status; no incomplete successful subscriptions.
Validate RFC 5545 UTF-8 octet folding, CRLF, escaping, all-day DTEND and date range.
Constrain month picker, arrow/swipe, URL state, search/upcoming and exports to the
supported dataset years. Test region selection, reload, share, subscription and
quality failures with Playwright. Do not expand to H3–5 scope outside H2 needs.

## Reproducible baseline and H2.1 verification

Run in a complete repository checkout with Node 22 (CI's version). Save the
original generated assets and report outside the modified worktree. Do not commit
these large generated files. A force build must use the real `date-holidays`
3.26.0 engine with its pinned dependencies; synthetic fixtures are only unit tests.

```sh
# In an independent checkout at 53feb64 (before applying H2):
npm ci
node dataset/build.mjs --force --out .cache/h2-baseline/data --cache .cache/h2-baseline/report
# Preserve this baseline directory while applying H2.1 in the main worktree.
# In the H2 checkout (paths below assume baseline assets copied here):
npm ci
node dataset/build.mjs --force
node dataset/audit.mjs .cache/dataset/report.json .cache/h2-baseline/report/report.json > .cache/h2-audit-comparison.json
node dataset/diff.mjs .cache/h2-baseline/data public/data > .cache/h2-dataset-diff.json
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```

`dataset/diff.mjs` verifies coverage and manifest counts before comparing IDs,
records and legacy classification tuples. It rejects missing/extra shards,
duplicate IDs and cross-schema comparisons. v1 name/date changes are additions
and removals, not automatically inferred corrections; H2.2/G must introduce a
reviewed cross-schema mapping before reporting v1→v2 identity changes.

Acceptance evidence in this execution: the container could not resolve
`github.com`; repository cloning and npm dependency installation were unavailable.
Exact source blobs for the five modified existing files and the unchanged contract
were reconstructed from the read-only GitHub connector and checked against their
Git blob SHA-1 values. A local patch was created, not a remote branch or commit.
The 11 executable new test bodies passed in both Pacific/Kiritimati (UTC+14) and
Pacific/Niue (UTC−11) via Node 22.16's built-in test runner, substituting only the
`vitest` import in temporary copies; the actual shared ICS serializer and client
TypeScript export were run. The additional Worker ICS test requires the full
repository and Vitest. Syntax checks passed for modified JS/MJS files.

Pending: `npm ci`, lint, typecheck, repository Vitest, complete real-engine build,
actual 1,211-signal distribution, published comparison results, data diff, and
Playwright. No H2.1 full-engine acceptance is claimed. Before H2.2, attach both
real reports and full diff, triage every signal (including unknown), and record
counts, country/year impact, confirmed causes and proposed evidence-backed fixes.

## Ongoing governance after H2

1. Monitor official authorities for annual notices and legal changes; collect
   and date source evidence independently of normal builds.
2. Review scope, effective years, affected identities and legal nature; encode
   a narrowly scoped correction plus positive and negative regression tests.
3. Generate all supported country-years offline, compare previous and new data,
   review every newly introduced P0/P1 discrepancy; document justified nominal
   dates and other legitimate differences instead of suppressing checks.
4. Run the complete CI matrix and publish a reviewable source/version/diff
   record; deploy only with separate authorization. Verify production API/ICS
   and no-store errors without asserting unverified country-years are official.
5. Keep annual schedules pending until the official announcement is reviewed;
   retain historical rules and prior evidence. Re-audit engine version changes.

## 2026-12-11: H2.2-A implementation checkpoint

Base: `3ce8b06077f60367b9ec55cd598c69d8747310b0` (PR #12 merged;
no open PRs at inspection). Main CI run 48901762022 succeeded; H2.1 PR
CI run 48898722033 reported 231 tests per timezone and 4,179 generated
shards, 95,479 rows, 1,211 generator signals in 321 shards and 13 extra
engine calendar dates. The full audit report was not retained as an artifact.
This patch adds a report and manifest artifact upload to the checks job.

H2.2 is split into A (scope and regional-query foundation), B (legal variant
separation, stable identity and country-specific applicability policy), and
subsequent UI integration. A intentionally makes no date corrections or
identity migration. The v2 shard adds `legalNature` and a validated
`jurisdictionInventory`, preserving `type`, `scope` and raw `providerType`.
The default calendar is national-root statutory holidays only; a regional
statutory holiday remains public in type but is extended in country-default
scope. Neither a majority nor all enumerated regions implies national status.
The holiday, search and ICS endpoints share one applicability foundation;
public jurisdiction queries are gated until H2.2-B.
The client cache is versioned, and cross-country display grouping does not
combine different legal classes, substitutes or regional events. The legend
and SEO copy distinguish public holidays from national-only holidays.

**Not a production-ready regional legal calendar yet.** The engine inventory
and root/state inheritance are provisional rule claims. The legacy generator
still groups same-name/date variants and may choose one classification for
multiple jurisdictions; conflicts and missing child rules remain audit signals.
B must preserve variant-specific legal nature, scope and exclusions, and
introduce stable occurrence identities independent of translated names.
No root-less country is automatically assigned a majority fallback: if the
real engine exposes one, the full build must fail pending reviewed policy.
The country list/region selector, URL state, recent holidays and browser
subscription/export integration remain to be completed. Official evidence,
workday arrangements and confirmation levels follow in later H2 work.
All three public endpoints reject valid region queries with 503/no-store
before reading assets; malformed selections receive 400/no-store. The gate
prevents publication of incorrect region calendars from missing children,
legal conflicts and aliases, while preserving country-level queries.

The explicit scope-only diff mode checks exact v1/v2 coverage and IDs, allows
only type/scope/legalNature changes, and rejects unexpected date/name/other
changes. This is an isolated-migration regression check, not a requirement to
retain an incorrect historical total across H2. Unexpected additions/removals
must be investigated and documented, not concealed.
PR CI now builds the exact pull-request event base separately using its own
lockfile when that base is v1, runs the real scope migration comparison, and
fails on mismatches. The checked/base SHAs, comparison JSON and diagnostic
log are retained with the quality report. A non-v1 base skips this one-time
migration gate.

Local tests: 10 core regression tests in each of Pacific/Kiritimati and
Pacific/Niue via Node 22 test runner (only the Vitest import in temporary
copies substituted). Full repository dependencies could not be installed;
Worker integration and client regression tests are supplied but not yet run.
Before merge/release, apply to a clean checkout of the base and run:

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
# Build the H2.1 base independently, then compare the real assets:
node dataset/diff.mjs <H2.1-data-dir> public/data --scope-migration
node dataset/audit.mjs .cache/dataset/report.json <H2.1-report.json>
```

Review all 4,179 country-year results and save the audit, manifest and diff.
No deployment, push or PR was authorized for this checkpoint.

## H2.2-B1: lossless source claims and identity candidate migration evidence

See [H2-identity-candidates.md](H2-identity-candidates.md). The merged #13
baseline explicitly blocks region requests until legal variants and exceptions
are resolved. B1 creates a separate, versioned offline identity evidence
artifact for every country-year, preserving source rules, exact observed
paths, labels, legal/role variants and links to existing public row IDs/UIDs.
The public v2 projection, subscriptions and region release gate remain
unchanged. CI must compare the actual v2 base assets row-for-row and upload
both the evidence and the isolation diff. B2 adoption requires reviewing
ambiguous mappings, actual country-year coverage and subscription continuity;
B1 is not the completion or release of H2.2-B.

## H2.2-B2.1 — guarded canonical identity adoption

The merged B1 evidence has 90,938 reciprocal one-to-one candidates and 4,541
review-required public rows. See [H2-public-identity.md](H2-public-identity.md).
B2.1 adopts canonical IDs for the former in public schema v3, preserves the
legacy IDs and every existing subscription UID, and retains a separate
unresolved state for the latter. The source evidence digest and totals are
pinned in the versioned registry; changes fail closed. The v2 -> v3 CI gate
compares the reconstructed legacy projection exactly and independently verifies
the allocation against the evidence. Regional public endpoints remain gated.
B2.2 must adjudicate actual legal/coverage conflicts, implement reviewed
registry revisions and UID allocations for new variants, and finish regional
release validation. No official dates or legal claims are corrected here.

## H2.2-B2.2 — exact claims, regional release gate and UID continuity

See [H2-public-identity.md](H2-public-identity.md#b22--exact-path-regional-ledger-and-reviewed-uid-transitions).
B2.2 retains the legacy country projection and introduces the exact-path
regional ledger, explicit historical dispositions, new independent variant
UIDs, reviewed exception and UID transition registries, and independent
build/CI verification. The frozen B1 artifact replay retains 236,528 claims
in 118,719 variants and preserves 95,479 historical subscription UIDs.
Explicit rule-predicted regional requests can be served only when the exact
scope passes its completeness checks: 5,809 of 7,875 public path-years and
5,319 all path-years. No implicit legal exclusions or official confirmations.
The remaining path-year issues are retained in the review queue; authority-
backed data corrections are H2.3, not inferred from engine omissions.
H2.2-C integrates regional selection, search and subscriptions in the UI.
Full real-engine build, independent v2/v3 diff, Worker integration tests,
asset-size/performance assessment and CI are release gates.

## H2.2-C — region-aware product integration

One country may select one exact provider path using the year-specific validated
inventory. National comparison is unchanged. The client uses an isolated,
nonpersistent regional request path and never falls back to national or stale
rows after a regional error. Calendar, list, upcoming, search, event sharing
and ICS use the same jurisdiction and explicit rule-predicted mode. The UI
labels prediction, excludes national-only calculations from region calendars,
and exposes no region-scoped AI legal explanation. A rolling two-year
subscription is checked before exposing its exact URL. Region URLs are
noindex; month controls respect 2015–2035. See [H2-region-ui.md](H2-region-ui.md)
for acceptance and remaining official evidence requirements.

## H2.3-A — official evidence and deterministic offline correction

See [H2-official-evidence.md](H2-official-evidence.md). The first revision
records 30 scoped annual calendars across nine countries, 349 official events
and 48 reviewed scope decisions. Frozen real-engine replay reconciles 26
scopes; four non-equivalent employment/office scopes remain diagnostic-only.
CI verifies the same evidence against actual v3 rows and exact regional
ledgers, preserving all previous gates. China statutory days, annual rest
days and makeup workdays are separate. This increment changes no public data
or subscription UID. H2.3-B must implement and verify published corrections;
remaining authority coverage and regional decisions are H2.3-C work.

## H2.3-B1 — reviewed official-scope publication

See [H2-official-publication.md](H2-official-publication.md). Based on #17's
actual published v3 audit, apply the 26 reviewed scopes through an immutable
raw-data overlay. Preserve 285 matched scope allocations and all raw UID
allocations, allocate 10 new identities, and exclude 38 claims only from their
reviewed public scope. Federal observed workdays, UK bank holidays and
national statutory dates remain explicitly distinct. Official region public
lists may supersede incomplete engine public claims, never extended coverage.
The independent read-back audit and existing raw snapshot isolation gates
are both mandatory. Official work/rest notices and remaining legal coverage
are separate follow-up work; no unreviewed authority claim is promoted.

## H2.3-C1 — additional Australian regional evidence

See [H2-regional-expansion.md](H2-regional-expansion.md). Add 12 diagnostic
scopes, 150 general full-day claims and 53 special applicability claims for
NT, QLD, SA, TAS, VIC and WA in 2026/2027. The existing official evidence
audit reports exact engine and regional ledger comparisons separately from
the pinned A/B1 registry. No new legal correction, publication or UID is
authorized. Complete actual snapshot review before C5 publication.

## H2.3-C-Final — practical closeout (supersedes C2–C5 expansion plans)

Product scope is a useful general holiday calendar, not an exhaustive labour-law
database. Prioritize common national public holidays, widely used state/province
calendars, major cultural/traditional dates and reliable subscriptions. Stop the
planned exhaustive country/year, municipal, sector, institutional and part-day
legal inventory; do not use evidence-coverage percentages as a product goal.
Unmerged C2/C3 research remains research, not part of the release or CI inputs.

From #19's actual read-back evidence, publish only Queensland 2026/2027 and
Tasmania 2027 full-day lists: remove two part-day Christmas Eve entries from the
reviewed public scopes (retain their UIDs in extended inventory), add Tasmania
Easter Sunday on 28 March 2027, and keep the existing Anzac/Boxing Day substitute
civil dates and allocations. Reuse the existing reviewed overlay and audit;
no new runtime architecture. The prior 26 reviewed scopes are retained. The
new total is 29 reviewed scopes, 331 events, 11 cumulative additions and 40
cumulative scope exclusions. Do not extrapolate the new official scope beyond
its reviewed year; other years remain rule predictions. No wider legal accuracy
claim. Part-day and local details stay in the diagnostic archive, not a new UI.

H2.3 is implementation-closeout pending normal CI/review. Next H2.4: check major
traditional holidays, lunar dates, solar terms/equinoxes and timezone correctness;
mark uncertain dates as predictions. H2.5: validate API, search, calendar, sharing,
ICS, mobile, i18n and production performance. Defer specialized Chinese makeup-day
UI, retrospective legal transitions and institutional/municipal scope expansion
unless actual usage or a material error justifies them. Production deployment
requires separate approval and fresh evidence. See H2-official-publication.md.

## H2.4 / H2.5 closeout (2026-12-12)

The paragraph above is the plan at H2.3-C-Final. It is done. PR #21 merged as
main `b03228db19e5cc6ceb1c6b5b8c94eb3238439a82`; main CI 49013542406 passed,
including the built-shard calculated-date and UID audit. Production
https://holidays.orangely.xyz matched that release: 1,599 date corrections and
six India cultural rows, with existing ICS UID prefixes preserved. HTTP smoke
passed 11/11 three times with `--expect-h24`; the real-browser smoke passed 4/4.
H2 stops here. Do not resume exhaustive regional, municipal, or religious
coverage. Unreviewed paths such as `US/CA` stay fail-closed. Details, timings,
and exceptions are in H2-4-H2-5-acceptance.md.
