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

## C-Final decision (2026-12-12)

The earlier C2–C5 expansion plan is superseded. The final #19 CI
[49003509641](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49003509641)
[artifact 16629292306](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49003509641/artifacts/16629292306)
includes actual v3 ledger comparisons for all 12 C1 scopes (126 matched, 24
missing, 26 extra, zero ambiguous). These are review signals, not a legal-defect
count. Promote only QLD 2026/2027 and TAS 2027 as specified in the reviewed
registry; keep this C1 archive unchanged for comparison, including its strict
original role hints and special claims. The validator allows overlap only with
an identical source-linked reviewed full-day scope (reviewed raw matching role
may differ). No additional regional evidence collection or comprehensive legal
certification is required for H2.3 closeout. C2/C3 research is not merged.
