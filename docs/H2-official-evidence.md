# H2.3-A: official evidence and offline scoped correction

Status: implementation and frozen real-engine replay complete; fresh CI and
published-snapshot comparison pending. Base: `0eec0c71958935494cfc16e0e9f8c0bf4f141fff`
(merged #16). No public v3 shard, region release gate, or subscription UID is
changed by A. This is not an official certification of the full dataset.

## Evidence and coverage

`dataset/config/official-evidence.json` contains 24 named authority documents,
checked 2026-12-12, 30 scoped annual calendars, 349 identified events, and three
Chinese work/rest notices. The source catalog records authority, URL, document
scope and applicable effective dates where necessary. Each event has an explicit
key, civil date, label aliases and holiday role. Scope is part of identity:

| Country | Years | Scope | Policy |
|---|---|---|---|
| CN | 2024, 2026, 2027 | All-citizen statutory holidays; separate annual rest/work notices | Reviewed |
| US | 2020, 2021, 2026, 2027 | OPM federal observed workdays, including next-year New Year observations | Reviewed |
| JP | 2026, 2027 | Public Holiday Act national calendar | Reviewed |
| GB | 2023 (ENG), 2026, 2027 | ENG/WLS/SCT/NIR bank holidays | Reviewed |
| DE | 2026, 2027 | Common nationwide statutory dates | Reviewed |
| FR | 2026, 2027 | National statutory dates, excluding local additions | Reviewed |
| AU | 2026, 2027 | ACT and NSW full-day public holidays | Reviewed |
| CA | 2026, 2027 | Federal labour-standard entitlements, nominal dates | Diagnostic only |
| IN | 2026, 2027 | Delhi central-government offices (2026); Survey of India printing press office (2027) | Diagnostic only |

Later regional scopes for 2028: [H2-regional-2028.md](H2-regional-2028.md).

The 2027 Indian source is not a nationwide gazette. Federal employment scope
is not provincial law in Canada. Australia's other jurisdictions, German
state laws, French local exceptions, Canadian provinces and Indian states/UTs
require independent evidence. The historical fixtures are selected legal
transitions, not a complete historical official calendar. No date outside the
explicit evidence is labeled officially verified.

China's Order 795 applies from 2025-01-01. The 2024 fixture preserves the prior
11 all-citizen statutory days, and the 2026/2027 fixtures record 13 each.
Explicit annual-notice rest days are 28/33/29, respectively; makeup working
days are 8/6/5. Ordinary unlisted weekends are not expanded or inferred.
Annual rest days and statutory days overlap, rather than being additive.

## Reconciliation contract

1. Load only pinned local evidence and registry; no network calls in build,
   audit or request handling. Validate evidence schema, source references,
   roles, effective dates, duplicate identities and registry digest.
2. Bind the raw identity NDJSON to its successful report and pinned SHA-256.
   Select exact positive statutory claims by country, civil year and path.
3. Compare both directions by reciprocal unique date, exact alias and optional
   role. A matching date cannot conceal a second identity. No fuzzy matching.
4. Apply only explicit registry decisions: `add-to-scope` requires the precise
   missing official event; `exclude-from-scope` requires the exact extra
   candidate tuple (ID, path, date, name, rule, role and provider type).
   Preserve the original claim and the before/after record. Reject stale,
   duplicate or unused decisions. Any new ambiguity or unresolved difference
   blocks the corrected projection for a reviewed scope.
5. Emit separate `of1` scope event identities and links to existing candidate
   and legacy IDs/UIDs. New additions have no allocated public UID yet.
   Neither an observed-workday exclusion nor a region-specific exclusion
   deletes a nominal holiday from the source graph or another legal scope.
6. In CI, independently compare each scope with actual v3 public rows or its
   exact regional ledger. The latter is explicitly *not* proof of regional
   endpoint readiness. Published discrepancies are report findings in A,
   not silently rewritten or declared resolved. Existing identity and migration
   gates remain unchanged.

The evidence review revision `h2-3-a-2026-12-12` pins date-holidays 3.26.0 and
B1 identity artifact SHA-256
`dd9caf2419a1b5380efea133a379dff5fdc4cad14cf05066103c48dd46753c4e`.
The 48 explicit decisions contain 10 additions and 38 exclusions from individual
scopes. The frozen real-engine replay covers all 4,179 source shards and
produces 295 corrected events in 26 reviewed scopes, with no unresolved
reviewed-scope discrepancy; 4 non-equivalent scopes remain diagnostic-only.

## Verification

After normal `npm ci`, `npm test`, and `npm run build`, run:

```sh
node dataset/identity-audit.mjs
node dataset/official-evidence-audit.mjs
```

CI uploads `.cache/dataset/official-evidence-audit.json` alongside existing
quality evidence. To replay the previously verified B1 artifact offline:

```sh
node dataset/official-evidence-audit.mjs --cache /path/to/extracted-cache --evidence-only --output audit.json
```

The explicit `--evidence-only` mode does not verify published v3 assets. It is
not the default CI command. Run in both Pacific/Kiritimati and Pacific/Niue;
results must be byte-identical. The local tests use temporary copies with the
Node native runner because full dependencies were not available. Full Vitest,
fresh real-engine generation, published comparison and Playwright remain
required CI gates.

## H2.3 exit work

A delivers a deterministic offline correction projection, not a production
migration. B must review actual v3 discrepancies, define an explicit versioned
published correction and UID allocation/retirement policy, and independently
verify that unrelated rows and historical subscription identities do not change.
C extends authority coverage and makes path-specific legal decisions where
sources permit. Keep non-equivalent employment/office scopes distinct and
publish no unverified claim as an official holiday. Annual updates require a
new evidence revision, source review, bidirectional comparison and regression
checks; never regenerate the decision registry from new mismatches automatically.
