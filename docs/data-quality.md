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
  the year, scope matching type, unique event UIDs).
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

## Classification

`scope=public` is the engine's `public` type. `bank` days (offices close, not
statutory: e.g. JP 2 Jan, 3 Jan, 31 Dec) are `observance` in the `extended` scope and
keep `providerType: "bank"`. `school` and `optional` days are `cultural`.

A regional public holiday (`global: false`, with `subdivisionCodes`/`jurisdictions`)
stays `public` only when it covers more than half of the country's top-level
regions (US states, DE Länder, GB nations; a region counts when it or all of its
listed sub-regions observe the day). Otherwise it is a local holiday: `cultural`,
`scope=extended`, `providerType: "public"`. This keeps state-only days out of the
default view (US 2027: 15 public, 62 local) while every row still says where it is
statutory. State-specific official samples accept such a local holiday.

The split counts regions, not population, so it can misjudge a few countries whose
top-level regions are uneven (for example FR, where Good Friday covers most listed
regions but not metropolitan France); those are data-review items.
