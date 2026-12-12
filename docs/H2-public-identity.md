# H2.2-B2.1: guarded public identity migration

## Evidence and scope

Base: `58dcd173db40361543736615096a8d919fcc43eb`, merged PR #14. Final PR CI
[48914279964](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/48914279964)
passed. The actual [B1 artifact 16590357040](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/48914279964/artifacts/16590357040)
was downloaded and its 132,411,301-byte NDJSON checked against SHA-256
`dd9caf2419a1b5380efea133a379dff5fdc4cad14cf05066103c48dd46753c4e`.
Its isolation diff reported zero added, removed or changed rows and no
coverage changes. 199 countries, 4,179 shards, 95,479 published rows,
218,615 engine path claims, 17,913 calculated claims and 95,216 candidates.
90,938 reciprocal one-to-one mappings had no review reasons; 4,541 were held.
All 95,479 historical subscription UIDs were unique.

The B2.1 policy adopts only structurally unambiguous mappings. This is not
review or confirmation of the underlying law. It intentionally does not
publish new legal variants or exclusions, change dates, or enable regions.

## Public v3 contract and identity allocation

- Public shards and manifest declare `global-holiday-dataset-v3` and
  `h2-b2-identity-registry-v1`. The internal generator still produces the v2
  projection used to build and audit the evidence; these are distinct schemas.
- `id` is the `ev1-` candidate ID for adopted rows. `identity` records the
  `hk1-` holiday key, `oc1-` occurrence ID, role and slot. IDs derive from
  source identity, not displayed text/date, within the documented B1 limits.
- `legacyId` retains the exact v2 row key, including calculated rows.
  `icsUid` retains the exact previously published subscription UID for every
  row. Both ICS producers use it. Earlier manually downloaded single-event
  browser files used a different UID format; re-importing those old manual
  exports can still duplicate events. Unversioned/ad-hoc browser records
  continue to use the old browser fallback.
- `identity.status=needs-review` keeps the old primary ID and records all
  candidate IDs and review reasons. Legal attributes and coverage are NOT
  automatically chosen from candidate conflicts. No candidate is silently
  granted an incompatible historical UID.
- The Worker rejects old or malformed public shards. The offline audit
  reconstructs the complete v2 row and independently reapplies the evidence
  allocation; CI compares reconstructed v2 against a separately built base.
- The browser cache is versioned, same-country distinct IDs cannot collapse
  in display grouping, and new adopted share links resolve the exact ID.
  Legacy links use name/date. The year in the link remains the fetch hint;
  cross-year corrections require an explicit future migration/resolver.

## Registry and release gate

`dataset/config/identity-registry.json` is a versioned seed of the exact
verified evidence and allocation counts, bound to the build input hash.
Every generated evidence byte must match that seed before assets can be
published or reused. The complete frozen graph provides the allocation
without committing a huge duplicate registry. Any rule/provider/identity
change or corrected date that changes the graph fails closed. B2.2 must
introduce an explicit reviewed registry revision and preserve prior UID
allocations across those corrections; updating the digest alone is NOT a
valid correction workflow. The present validator intentionally requires
all previous UID tuples to match; future reviewed corrections will need
an explicit historical UID mapping and a corresponding contract migration.
No new runtime API, external dependency, or Cloudflare resource is added.

## Remaining review work

Held rows are concentrated in US 891, CH 507, CA 418, BR 390, AU 374,
ES 361, IN 189, DE 181, BE 126 and UA 118. Counts span 2015-2035.
For 2026-2027 among the nine priority countries: US 86, CA 40, AU 37,
IN 18, DE 18, FR 6, CN/JP/GB zero. Zero identity conflict does not prove
calendar accuracy. Across all countries: 3,703 coverage changes, 2,317
merges, 1,527 classification changes, 1,021 splits; reasons overlap.
Use the source evidence to adjudicate each conflict, record authority and
scope, specify exact positive claims and exclusions, and allocate new UIDs
only for genuinely distinct records. Then validate date and region policies,
including the existing official fixture gates. Public region routes remain
503/no-store until accepted; do not bypass this gate on the basis of B2.1.

## Acceptance

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
node dataset/identity-audit.mjs
node dataset/diff.mjs <independently-built-v2-data> public/data --identity-migration
npm run test:e2e
```

The migration must have no added/removed/changed legacy rows or changed
jurisdiction inventories and must reproduce the pinned evidence digest.
A passed artifact allocation test is not a fresh real-engine build.
Local test and environment limitations are in the delivery validation record.
No push, PR, merge, or production deployment was authorized for this phase.

## B2.2 — exact-path regional ledger and reviewed UID transitions

This supersedes the B2.1-only release gate described above. The v3 country
projection remains compatible with all 95,479 historical subscription UIDs.
The independent `regionalLedger` retains every source claim (218,615 engine,
17,913 calculated) from the frozen B1 artifact, and contains 118,719 canonical
variants: 90,938 retained, 27,781 newly allocated. All 4,541 held legacy rows
have an explicit `retain-legacy-separate-variants` disposition; that is an
engineering identity decision, not an official legal adjudication. New
identities use source, exact jurisdiction, year, role, occurrence slot and
legal variant, not the display name or date. The old ambiguous identity is
never assigned to multiple distinct variants.

Region selection requires `regionMode=rule-predicted`, a single exact
jurisdiction, and a validated ledger. Examples (subject to a successful build
and the path/year/scope review gate):

- `/api/holidays?country=US&year=2027&jurisdiction=US/CA&regionMode=rule-predicted`
- `/api/holidays/search?country=US&year=2027&jurisdiction=US/CA&regionMode=rule-predicted&q=new`
- `/api/holidays.ics?country=US&year=2027&jurisdiction=US/CA&regionMode=rule-predicted&years=1`

No implicit parent inheritance; no inference of missing local claims. A
missing ancestor claim, unreviewed ancestor alias, same-path label collision,
or missing exact statutory calendar blocks the affected scope. Country-context
calculations remain in the country-wide view. Without opt-in, the existing
503/no-store gate remains. Invalid selectors return 400; unavailable regional
data returns 503/no-store. Multi-year ICS fails entirely if any year is
unavailable. Regional events are `rule-predicted`, not official confirmations;
ICS exports mark them `TENTATIVE`. National compatibility behavior is unchanged.

Frozen B1 evidence: 7,875 regional path-years; 5,809 public-ready and 2,066
blocked; 5,319 all-ready and 2,556 blocked. These are path-year/scope counts,
not unique countries or numbers of officially verified legal holidays.
`regionalReviewQueue` in the build report identifies the exact issues.
`dataset/config/regional-reviews.json` is deliberately empty: no official
exceptions were verified in this phase. A review must bind country, year,
path, ancestor, candidate, expected name/date, action, authority, source URL,
review date and reason; alias acceptance must reference an exact local variant.
Source corrections and same-path collisions require the official evidence work
of H2.3, not a broad override. Regional UX, region-aware share resolution and
subscription selection are H2.2-C.

Initial migration verifies every v2 UID against the independent baseline,
including uniqueness across national and regional allocations. New regional
occurrence slots are computed within the exact path, source rule and role,
independently of B1 country-wide candidate slots. Later registry revisions
require the previous approved UID history and its pinned digest, with
cumulative retired IDs/UIDs and transferred-away ID reservations. See [the UID revision procedure](H2-uid-revisions.md)
for the audit command and approval/storage requirements. The frozen registry
still rejects changed source evidence until a reviewed correction revision
is implemented. Review validation alone is not a correction engine.

Acceptance also requires exact new-build ledger/evidence comparison,
verified legacy projection and UID continuity, and full Worker/Playwright
integration CI. The ledger adds approximately 145 MiB of compact uncompressed
JSON across existing shards (largest ledger about 728 KiB in artifact replay);
measure generated asset sizes and regional request performance before release.
No new runtime service or external API is introduced. No production deployment
is included in this local implementation.
