# H2.2-B1 — source identities and lossless regional evidence

**Status:** implemented offline candidate stage; not a public schema migration.
Baseline: merged #13, main `e167e56a41f36bc6861a31f671aa9ea365e1da73`.
[Final PR CI](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/48908507917)
and [main CI](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/48909234621)
passed. The final PR CI generated 4,179 shards, 199 countries, 95,479 rows;
249 tests passed per timezone and six E2E tests passed. Its real v1-to-v2
scope migration gate passed. The binary report artifact is available on
GitHub but its full contents could not be read through the connector here.

## Why separate candidates from the public v2 projection?

The existing country default is rule-derived. The v2 generator intentionally
keeps one legacy event per name/date and may conflate legal variants, roles,
regional aliases and different rules. Changing every UID without an explicit
migration could duplicate or remove events in subscribed calendars. Neither
same name/date nor the same provider rule proves semantic identity.

This increment captures normalized path-level engine declarations *before*
the legacy projection merges them, and all calculated source records before
name/date suppression. It does not change dates, public v2 rows, API/ICS IDs,
or the region release gate. It adds no runtime network calls or new Cloudflare
assets. The next increment must use the full evidence to adopt a reviewed
canonical model, not simply swap IDs or lift the gate.

## Identity schema (`global-holiday-identity-candidates-v1`)

| Field | Meaning |
|---|---|
| `holidayKey` | SHA-256 of country, source namespace and source key, prefixed `hk1-`. The date-holidays rule string is the pinned engine's source key, not a cross-provider/official identity. |
| `occurrenceId` | Hash of holiday key, civil year, role, and ordinal of a distinct date among occurrences of that rule/role in that year. |
| `id` | Hash of occurrence ID and raw provider legal class (or `calculated`), prefixed `ev1-`. Multiple legal variants share an occurrence ID but not a variant ID. |
| `role`, `civilYear`, `slot` | Nominal versus engine-marked substitute; calculated observances have a separate role. Civil year is the year of the actual date, not a guessed nominal holiday year. |
| `sourceKey` | Raw date-holidays rule, or explicit stable keys at the built-in source declarations (24 solar terms, four astronomical events, and cultural rules). |
| `observedPaths`, `labels` | Exact engine paths where the variant was returned, with grouped selected and local labels, English availability and both language queries' evaluation years. |
| `missingDescendantPaths` | Enumerated descendants where a parent claim is not present in the same variant. Absence is evidence requiring review, never a certified legal exclusion. |
| `rootClaim`, `scope`, `legalNature` | Engine-root claim, country-default visibility, and legal claim from the source type, kept independently. |
| `contextPaths`, `applicability` | Calculated country-context records do not imply claims in all subdivisions. `exact-engine-paths` describes the provider observation, not proof of legal coverage. |
| `reviewReasons`, `verification` | Candidate review reasons; every candidate remains `rule-predicted` and not officially confirmed. |
| `legacyIdCandidates`, `legacyPublishedIds` | Candidate links to legacy name/date row IDs, retained only when the actual v2 row has the same source and date. |

The source tuple has no translated display text or civil date. Within a
single occurrence slot, renaming or moving an event within the same year does
not change the candidate ID. Reordered/inserted dates, changes to provider
rule strings, role, legal class, or cross-year corrections are **not** promised
to be automatically stable. Multiple dates are flagged for review, and the
future curated registry/correction engine must preserve or explicitly map
identities. Engine evaluation years are evidence, not a proof of nominal
cycle year or a substitute-of relation. No official confirmation is inferred.

## Migration and review

Each country-year line in `.cache/dataset/identity-candidates.jsonl` contains
all candidates, exact observed path claims (grouped without dropping path
labels), and a reciprocal migration graph for every actual public v2 row.
`publishedUid` is the existing subscription UID, not the candidate ID. A
`one-to-one-candidate` is a structurally compatible correspondence, not
approval to switch UIDs. A one-to-many split, many-to-one merge, changed
classification, label, or coverage, or candidate with review reasons is
`needs-review`. Unpublished calculated or provider candidates are retained;
missing or duplicate published IDs, duplicate source claims or unmapped
published rows fail the build. The old official checks and completeness gates
remain active. `selectObservedClaims` is internal evidence lookup: it does
not inherit a parent or infer a state from all children. It is not an API.

The report records aggregate counts, reason distributions and the artifact
SHA-256, bound to the existing successful build integrity record. A missing
or altered artifact prevents a cached build skip. The independent CLI verifies
coverage, artifact digest, reciprocal links and recomputes the report counts.
A failed build may leave partial evidence; the CLI rejects a failed report.

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
node dataset/identity-audit.mjs
node dataset/identity-audit.mjs .cache/dataset US 2027 > us-2027-identity.json
node dataset/identity-audit.mjs .cache/dataset GB 2027 > gb-2027-identity.json
npm run test:e2e
# Compare against the exact independently generated v2 base:
node dataset/diff.mjs <v2-base-data> public/data > identity-isolation.json
```

CI uploads the report, candidate NDJSON and comparison. While B1 is in
force, CI builds the exact PR event base, retaining the v1-to-v2 scope gate
and requiring **zero added, removed or changed rows and no coverage changes**
for a v2 base. This intentionally prevents publication changes; B2 must replace
it with explicit reviewed migration gates when adopting the candidate model.
The NDJSON uses date-holidays data under CC BY-SA 3.0; provider version and
license are recorded on the provider records, with source attributions in
`public/data/ATTRIBUTION.txt` and `LICENSE-date-holidays.txt`.

## Next acceptance gates (B2)

1. Regenerate every country-year with the pinned actual engine and inspect
   the evidence artifact. Validate the complete mapping and review all
   splits/merges, same-rule name variants, multiple dates, missing descendants
   and coverage/classification changes. Record reviewed identity decisions,
   not heuristic automatic aliasing. Compare against baseline v2.
2. Introduce an explicit versioned identity registry and approved migration
   decisions; preserve old published subscription UIDs where identity is
   confirmed, allocate distinct stable UIDs for new variants, and test update
   and dedup behavior across two adjacent years. Do not recycle a UID across
   incompatible legal events. Decide how reviewed exceptions/roles/nominal
   years are represented; no inferred statutory status from engine gaps.
3. Adopt the new canonical contract in generator, assets, Worker, frontend,
   search, share and both ICS producers, with exact applicability and proven
   country policies. Keep the public region gate until the data and route
   behavior are accepted. H2.2-C implements the actual region UX integration.
4. Review official corrections in H2.3, astronomical accuracy and verification
   in H2.4. No date correction or production deployment is included in B1.

## Local verification and limits

All changed base blobs were reconstructed from the exact merged commit and
verified by Git object SHA-1. Node 22.16 ran 16 new test bodies in both
Pacific/Kiritimati and Pacific/Niue (only the Vitest import replaced in temporary
copies). The actual built-in calculations were compared with the baseline:
4,179 country-year calls and 17,913 output rows unchanged after excluding the
new source key. JS/MJS syntax, CI YAML and shell syntax were checked.
Full npm installation, Vitest, lint, typecheck, date-holidays all-country
candidate generation, real isolation comparison and Playwright remain
pending because the local network cannot resolve GitHub and complete npm
checkout/dependencies are unavailable. No remote changes or deployment.
