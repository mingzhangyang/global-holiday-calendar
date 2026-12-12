# H2.3-C1 — Australian regional legal evidence (diagnostic increment)

Base: `09ca48358058408d6363160d43d89c0f50abd9e5` (merged #18), main CI
[48995387195](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/48995387195)
succeeded. This increment does not change the 26 published reviewed scopes,
raw records, public projection, regional completeness gate or ICS allocations.

## Evidence boundaries

`dataset/config/regional-official-evidence.json` records 12 diagnostic annual
scopes for NT, QLD, SA, TAS, VIC and WA (2026/2027), 150 general full-day
claims, 53 separately typed special claims and 11 source references. ACT/NSW
remain in the original reviewed registry. Dates and jurisdiction details are
recorded from the relevant state/territory authorities and Fair Work's annual
summaries; the source catalog records URLs and review date.

- Distinguish additional public days from substitutes; NT and QLD 2027
  Anzac Day is observed on 26 April; WA also observes the nominal 25 April.
- NT/SA Christmas Eve and New Year's Eve start at 19:00 local time; QLD
  Christmas Eve starts at 18:00. None is a full-day statewide claim.
- Tasmania's 2026 amendment to the Statutory Holidays Act added Easter
  Sunday effective 9 October 2026. The state law and WorkSafe table establish
  28 March 2027, absent from the older federal guide. Do not backdate to 2026.
  Easter Tuesday is generally a public-service holiday, not a general day.
- Victorian Melbourne Cup and WA King's Birthday have local alternatives.
  Their default dates are recorded separately; exact local legal boundaries
  and provider paths are not adjudicated. The reviewed 2027 Victorian AFL
  and WA alternative-date sources do not yet provide those dates.
- The WA 2028 legislative changes require a separate effective-period audit.
  No current-year rule is extrapolated into that period.
- Regional shows and special sector/partial-day entries are evidence, not a
  full mapping of municipalities or employee entitlements. Further local
  notices and source-path review are still required.

## Audit and release boundary

The existing `dataset/official-evidence-audit.mjs` command validates the
extension and compares each scope in both directions with exact-path raw
engine claims and the actual v3 regional ledger. It uses the existing
reciprocal identity/alias/role matching. Same-date special-claim candidates
are only review hints: missing/extra/ambiguous records remain in the report,
never removed or accepted merely because of a date match. The ledger is
not proof that a regional endpoint can be served.

The new `regionalExpansion` section of the existing CI artifact carries a
separate version, evidence digest, source catalog, summary and exact scope
results. The previous evidence hashes, corrections, summary, publication
registry, raw identity gates and independent publication audit remain intact.
No new correction decision or UID is allocated. The extension validator
rejects incomplete/duplicate path-year coverage, overlap with existing
scopes, promotion to reviewed status, invalid dates or source references,
invalid partial-day intervals and special/full-day identity overlap.

Local unit tests may run via a temporary Node native-runner copy; full
repository CI and the real-engine read-back are mandatory before accepting
this evidence. Next, review every actual discrepancy and special applicability
case before proposing registry additions and UID-preserving publication.

## Subsequent batches

C2: German Länder and French local law; C3: Canadian provinces and Indian
state/office scopes; C4: historical/effective legal transitions, Chinese
annual rest/makeup workdays and exceptional holidays; C5: explicit reviewed
publication, UID continuity and exact-path completeness. H2.4 covers
traditional and astronomical dates and prediction status; H2.5 covers full
consumer validation, performance and production acceptance.

## Frozen-engine replay (2026-12-12)

Source: [merged #18 main CI evidence artifact 16625534138](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/48995387195/artifacts/16625534138).
The successful report and 4,179-shard NDJSON match SHA-256
`dd9caf2419a1b5380efea133a379dff5fdc4cad14cf05066103c48dd46753c4e`.
All six paths exist in both years. A temporary replay using the base exact
engine-scope selection and comparison helpers produced byte-identical results
in Pacific/Kiritimati and Pacific/Niue: 126 matches, 24 missing full-day
claims, 26 extra engine candidates, and zero ambiguous matches. These are
comparison signals, not 50 confirmed legal defects. Examples include missing
Tasmanian Easter Sunday 2027, missing Easter Sunday in NT/SA/WA, nominal
versus substitute role differences, a Victorian AFL label difference and
part-day Christmas Eve claims represented as ordinary public candidates.
Two pending dates remain unconfirmed in the consulted authority tables.
The artifact contains no actual regional-ledger shards for these new scopes;
therefore the replay does not verify the published comparison. Nine new test
bodies passed in each timezone via temporary Node native-runner copies.
Full repository Vitest/lint/typecheck, fresh build, independent published
read-back and browser tests remain CI gates.

# H2.3-C2 — German Länder and French local law (diagnostic increment)

Prepared on top of the exact C1 files submitted in PR #19
(`cae4c09973844e09d1e5ffd48627184dd3642763`); C1 must be merged and the
patch rebased/checked before a separate C2 PR. No new branch or deployment.

## Evidence and scope

`dataset/config/european-regional-evidence.json` contains 52 path-year scopes
(2026/2027), 588 general full-day claims, 14 municipality-specific claims and
13 official sources. The Australian evidence file and existing A/B1 source,
correction and publication registries are unchanged.

| Country | Paths | Years | General full-day claims | Special claims |
| --- | ---: | --- | ---: | ---: |
| DE | 16 states | 2026, 2027 | 348 | 8 |
| FR | 10 provider paths | 2026, 2027 | 240 | 6 |

- Germany: use the nationwide and state holiday sections of the Bundesbank
  annual tables, NOT the TARGET or Bundesbank business-closure lists. The
  Brandenburg FTG explicitly includes Easter and Pentecost Sundays; neither
  may be inferred for the other states. Bavarian Assumption depends on the
  municipal determination from the 2022 census (effective August 2025),
  and Augsburg's Peace Festival applies to the city. Corpus Christi is not
  statewide in Saxony or Thuringia; Saxony's ordinance can apply only to
  surviving municipal parts after reorganization. The statewide list is a
  diagnostic authority comparison, not a separately reviewed statute for
  every state or a complete municipal mapping. Berlin's one-off 2025 and
  2028 dates belong to the historical/effective-period review in C4.
- France: Labour Code L3133-1 and L3134-13 distinguish the general statutory
  dates, the second day of Christmas in Alsace-Moselle and the conditional
  Good Friday holiday in eligible communes. L3134-14 commercial-opening
  decisions in Moselle are a separate scope. L3422-2 gives the distinct
  abolition commemoration dates for Guadeloupe, Guyane, Martinique, Mayotte,
  Reunion, Saint-Barthelemy and Saint-Martin. Compare only FR's exact provider
  paths; do not silently apply the result to separate country/territory
  roots or infer extra local, employer or sector-specific holidays. The
  French statutory holiday designation does not imply that every employee
  is entitled to every such day off.

## Audit and safeguards

The validator has explicit AU and Europe profiles, both requiring all
specified exact path-years, rejecting country/path mismatches, root or
unreviewed child scopes, overlaps and promotion to reviewed status. C2 uses
its own evidence file, version, digest and `europeanRegionalExpansion` report
section. The shared audit implementation compares raw engine and published
regional-ledger claims independently. No changes to reviewed publication,
regional completeness or historical UID allocation; a same-date special
claim is a review hint, never an automatic correction or exclusion.

## Validation (frozen-engine replay; not full build)

Reused the successful merged #18 CI evidence artifact 16625534138. Verified
SHA-256 `dd9caf2419a1b5380efea133a379dff5fdc4cad14cf05066103c48dd46753c4e`,
all 4,179 unique source shards, and exact path inventories for all C1/C2
scopes. The replay used copies of the unchanged base engine selection and
reciprocal match helpers plus the actual modified extension library. The
C1 scope results and summary are identical to the earlier replay. Both
Pacific/Kiritimati and Pacific/Niue produced byte-identical new results:

| Country | Matched | Missing | Extra | Ambiguous |
| --- | ---: | ---: | ---: | ---: |
| DE | 348 | 0 | 2 | 0 |
| FR | 240 | 0 | 14 | 0 |
| Total | 588 | 0 | 16 | 0 |

The extra candidates are Bavaria Assumption (2), Good Friday in the three
Alsace-Moselle departments (6), and Good Friday and Victor Schoelcher Day
in Guadeloupe and Martinique (8). The first two groups have municipality-
specific legal conditions, while the overseas extras require separate
local/sector legal review before deciding their publication eligibility.
Do not treat the 16 review signals as 16 confirmed legal defects.

Nine new C2 test bodies and nine unchanged C1 test bodies passed per timezone
(36 executions) via temporary native Node test copies. Syntax and diff
checks passed. The artifact does not contain actual regional ledger shards
for these added scopes. Full npm install, Vitest/lint/typecheck, fresh real-
engine build, independent actual published comparison and browser tests
remain mandatory CI gates. The local environment could not resolve github.com.
