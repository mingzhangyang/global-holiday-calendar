# Holiday data quality

## Source

Holiday data is generated at build time by `dataset/build.mjs` from
date-holidays 3.26.0 (pinned with its integrity hash in `package-lock.json`)
plus the app's calculated observances (`worker/observances.js`). It is written
to `public/data/` and deployed with the static assets; the Worker reads it
through the `ASSETS` binding and calls no holiday API at request time.

The build fails when:

- any country in the engine catalog cannot be generated for any year 2015–2035;
- the engine catalog differs from `dataset/config/countries.json` (dependency drift);
- a popular country (`worker/countries.js`) has no rules;
- an official sample (`dataset/config/official-checks.json`) or an official 2027
  public date (`dataset/config/official-calendars-2027.json`) is missing.

The build is skipped only when its inputs (date-holidays' resolved dependency
tree in `package-lock.json` and the generator sources) are unchanged and every file
in `public/data/` matches the SHA-256 recorded by the last successful build in
`.cache/dataset/integrity.json`; otherwise it regenerates through every gate.

Generator issues (a region that omits a national holiday, classification
conflicts between regions, a missing English name) and extra engine dates next
to an official calendar are review signals, written to
`.cache/dataset/report.json`; they never fail the build.

Dates are rule-calculated. They are not an official guarantee, and annual
government announcements (for example China's working-day adjustments) are not
included.

## API quality status

The holiday and search APIs return `qualityByCountry`, indexed by ISO code.

- `complete`: the country-year shard was read and satisfies the record contract the
  build enforced (`dataset/lib/contract.mjs`: at least one public holiday, dates inside
  the year, scope matching legal nature and root coverage, valid jurisdiction
  inventory, unique event UIDs).
- `unsupported`: the country is not in the pinned coverage (`dataset/config/countries.json`,
  which the build forces the dataset to match exactly), or the year is out of range.
  Coverage never depends on whether an asset is readable.
- `unavailable`: a covered country's shard is missing, unreadable, empty or invalid.
  A wholly failed holiday query returns 502 and a wholly failed search returns 503.

`/api/countries` serves the generated list only after checking it against the same
pinned coverage (one named entry per covered code, nothing else); a truncated or
malformed list is a 503.
- `stale` (browser only): an expired previously complete snapshot is shown on refresh
  failure with the last-known update time.

Anything other than `complete` is served with `no-store`. SEO pages and subscription
feeds return 503 rather than publish an incomplete snapshot; an uncovered country's
page is a 404.

## Classification and region queries (H2.2-A)

The v2 dataset separates the rule engine's legal claim (`legalNature`) from
country-default visibility (`scope`) and display category (`type`).
`legalNature` is `statutory`, `bank`, `sector`, `none`, or `unknown`;
optional/restricted days remain unknown until evidence is reviewed. This is
not official legal certification. A regional statutory row remains
`type=public` and `legalNature=statutory`, even for a single subdivision.
Its country-default scope is extended. Only root statutory rows have
`scope=public`; neither a majority nor all listed subdivisions proves a
national root rule.

Each v2 shard carries the complete engine jurisdiction inventory for that
country-year; the Worker rejects malformed inventories and unknown row paths.
The internal selector provisionally applies root/state rules to descendants
and child-only coverage to a state only when every listed child is covered.
Known omissions, legal conflicts and aliases make that selector unsuitable
for public region calendars until H2.2-B.
A country with no root public records fails the existing build gate until a
reviewed country policy is supplied; it never silently yields an empty default.

The three Worker endpoints retain the same internal selection foundation, but
public region queries are **disabled in H2.2-A**:

- `/api/holidays?country=GB&year=2027&jurisdiction=GB/SCT`
- `/api/holidays/search?countries=GB&year=2027&q=summer&jurisdiction=GB/SCT`
- `/api/holidays.ics?country=GB&year=2027&years=1&jurisdiction=GB/SCT`

Without jurisdiction, scope=public means the country default and scope=all
means the country-wide inventory. Malformed selections return 400 with
no-store; all syntactically valid region selections (including unknown paths)
return 503 with no-store, before reading any shard. They never fall back to
country-level data or emit an empty successful ICS feed. H2.2-B must represent
child exclusions, variant-specific legal nature and aliases before enabling
regional queries. The holiday API still exposes the validated inventory as
jurisdictionInventory (single country) or jurisdictionInventoryByCountry
(batch); that inventory does not certify legal applicability.

For the v1-to-v2 scope migration, PR CI independently builds the exact event
base SHA with its lockfile, compares its real data against the checked build
using --scope-migration, and fails on any unexpected coverage or row change.
The migration JSON, compared commit SHAs and error log are retained with the
quality-report artifact. Later PRs whose base is not v1 skip this one-time
migration gate.


## Current H2 product boundary (C-Final)

The service is a general-purpose holiday calendar, not a comprehensive legal
entitlement database. Preserve the reviewed official scopes and exact UID
allocations. For Queensland 2026/2027 the official full-day list excludes
part-day Christmas Eve; the raw claim and its UID remain in extended evidence.
Tasmania 2027 includes the newly legislated Easter Sunday (28 March). Local,
sector, optional-leave and part-day claims do not establish statewide full-day
legal applicability. Other regions and years remain predictions unless explicitly
reviewed. Do not require exhaustive legal-source coverage to release the product.
Prioritize major traditional/astronomical dates and end-to-end reliability in
H2.4/H2.5. See H2-data-accuracy.md for the superseding closeout decision.
