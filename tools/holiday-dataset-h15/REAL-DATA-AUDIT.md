# H1.5 phase 2: real candidate generation and coverage audit

Status as of 2026-12-11: the local audit implementation is tested, but real npm engine execution is blocked by DNS in the current environment. No source switch, publication, production access, remote push, new PR, or CI trigger has been performed for this phase. The next explicit authorization should be to update the existing PR #10 and run the candidate audit workflow; it must not be mistaken for production release approval.

## Baseline

- Repository: https://github.com/mingzhangyang/global-holiday-calendar
- main: `e24197a6bc28c98197c0d205c919303b91c690a7` (H1 #9 merged).
- Draft PR #10 HEAD: `0da0a254c0afbd28f2c5a52459fd76455b160891`; mergeable/clean when checked.
- Existing root CI #17, run 48810039622, completed successfully for that HEAD. This is not the new audit workflow result.
- No stacking or changes to the application's runtime files; this patch adds diagnostics and one isolated CI workflow.

## Actual upstream fixture evidence, not a new engine run

Inspected the Git tree of date-holidays tag v3.26.0 (`0ca148e7630e95025988fe2fedaff072944aa2b5`), with no truncation:

- 199 country-code YAML rule files.
- 8,448 JSON test fixtures (country and subnational) in `test/fixtures/`.
- 2,985 country-level fixtures: exactly 199 for each year 2015 through 2029 inclusive.
- No country-level fixtures for 2030-2035. Those six years account for 1,194 of the 4,179 proposed country-year combinations.
- The 2,985 figure counts fixture files in the tree; it is not an assertion that all their contents are correct or that they were generated in this session.

Source: https://github.com/commenthol/date-holidays/tree/v3.26.0/test/fixtures

Read and compared the actual stored fixture rows for JP 2019 and 2027; US 2015 and 2027; GB 2027 (root, ENG, WLS, SCT, NIR), plus a diagnostic CN 2027 sample. The nine original official sample dates are all present in the relevant fixture, with substitute and regional presence checks where applicable. These are upstream's committed test artifacts, not independently rerun engine output. The whole-calendar table below was later re-derived from the real engine and corrected (see the correction note under it).

### Whole-calendar-year public-date comparison (2027)

Date sets from the cited authorities were compared to distinct `type: public` dates in the upstream fixtures. The US scope is federal observed workdays, not all federal nominal anniversaries or state holidays. It includes December 31, 2027 from the OPM 2028 schedule. UK scopes are official bank-holiday calendars, not all regional observances. Differences require review; they do not authorize an automatic delete or reclassification.

| Scope | Official dates | Fixture public dates | Matched | Missing | Extra |
|---|---:|---:|---:|---:|---:|
| Japan national | 17 | 17 | 17 | 0 | 0 (see correction) |
| US federal observed workdays in calendar year | 12 | 15 | 12 | 0 | 3 |
| England | 8 | 10 | 8 | 0 | 2 |
| Wales | 8 | 10 | 8 | 0 | 2 |
| Scotland | 9 | 13 | 9 | 0 | 4 |
| Northern Ireland | 10 | 12 | 10 | 0 | 2 |

- US extras are the nominal dates June 19, July 4, and December 25. The substitute-day dates June 18, July 5, December 24, and the cross-year December 31 are present. The observed-day name suffix is a potential change to H1's name-based ICS UID. No actual old feed has been acquired or compared; no UID losses have been established or waived.
- England, Wales, Northern Ireland: nominal December 25 and 26 are additional to the official weekday substitutes.
- Scotland: nominal January 2, March 29 (Easter Monday), December 25, and December 26 are additional. Easter Monday is absent from the published Scotland bank-holiday list. Do not treat the fixture's entire public set as an exact substitute for the official Scottish bank-holiday set.
- Japan: the 2027 public date sets coincide, including March 22 substitute day; this is still not a full name, translation, future-year or legal-accuracy review.
- **Correction (real engine, date-holidays 3.26.0).** The Japan row and the "sets coincide" statement above were taken from upstream fixtures. Running the actual engine showed three extra dates for JP 2027 (January 2, January 3 and December 31) because the engine types them `bank` and the adapter mapped `bank` to `public`. `bank` (banks/offices closed, not a statutory holiday) is now mapped to the extended `observance` class, keeping `providerType: bank` for review, and JP 2027 has exactly the 17 official `scope=public` dates. The `bank` type occurs in 21 countries (AD AL AR AS AT AX BL BM CL DE FI GT IE JP LI MX NL NO PY SE SJ); these rows are no longer in `scope=public` and need H2 policy review per country. GB bank holidays are typed `public` by the engine and are unaffected. Real-engine probe for the other scopes: US 3 extra (June 19, July 4, December 25), England/Wales 2 extra each, Scotland 4, Northern Ireland 2, matching the table; all official dates are present.
- CN 2027 contains rule-calculated festival days, including public labels for March 8, May 4, June 1 and August 1, and does not itself prove the official annual schedule and working-day adjustments. Record as a review area; do not invent an official schedule or change H2 policy here.

Authorities checked:

- https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html (Japan Cabinet Office 2027 list; historic CSV is separately available)
- https://www.opm.gov/policy-data-oversight/pay-leave/federal-holidays/ (2027 and cross-year 2028 schedule)
- https://www.gov.uk/bank-holidays (England/Wales, Scotland, Northern Ireland)

Pinned fixture paths and blobs read:

| File under test/fixtures | Git blob SHA |
|---|---|
| JP-2019.json | 2f9e157df4ae63bdd2d8c4a2acb744dcfb8180c9 |
| JP-2027.json | 2401ae24ed3803f1a9737a3fbd17468fe831092b |
| US-2015.json | 79a61599c70b3baf4671bb6d7707837dd408eba8 |
| US-2027.json | aa5ce6d824ed2f12a90dfca57b514a3b93048cce |
| GB-2027.json | 8b5b8a966ef86510cdaff96ad8a11589f4170f73 |
| GB-ENG-2027.json | 3ad8588cde04915a17ba059bc51f89b380ab5b66 |
| GB-WLS-2027.json | 3ad8588cde04915a17ba059bc51f89b380ab5b66 |
| GB-SCT-2027.json | f39d7c14f4bdbe19afb29d71bc7a311edadd38a5 |
| GB-NIR-2027.json | 96b2e220f3d262da04440a16e9977b78ee6e5bd8 |
| CN-2027.json | ec20a7bf40f45f56fa3b9f13fd2a9ce6ad1da6a0 |

## New implementation

- `config/official-calendars-2027.json` and `scripts/probe-official-calendars.mjs`: independent full-calendar date-set check at national/region level, before normalization merges regions. Uses actual engine only, English names with documented fallback, reads adjacent years for cross-year events, applies the existing public/bank taxonomy, reports missing and extra records, and returns a nonzero review status for any difference. Does not alter source data.
- `lib/candidate-audit.mjs` and `scripts/audit-candidates.mjs`: independently read back the generator's candidate-only report and files, verify exact inventory, all country/year rows, actual SHA-256, lock, source commit, record shape, provider types, local-name and jurisdiction provenance, H1 observances, official samples, and no orphaned/extra files. Summarize per year and country and report nominal/observed pairs as a review signal. Fail closed on missing/duplicate/corrupt data or unresolved generator issues. No release eligibility is assigned.
- `.github/workflows/holiday-dataset-audit.yml`: isolated pull_request workflow. Resolves one lock, then runs identical locked dependency installations and full real-engine candidate generation in UTC+14 and UTC-11. Uploads the exact lock, logs, raw audit, independent summaries, official-calendar probes, and a candidate-only archive with upstream license/attribution. A comparison job checks per-shard output digests, statuses and official date results. A failure still retains evidence. No cloud credentials, vendor keys, deployment commands or production R2 bindings; repository token permissions are contents: read. The workflow is intended for an explicitly authorized PR #10 update, not an automatic deployment workflow.
- Four positive/negative date-set probe tests and ten independent readback/comparison tests supplement the existing 49 tests (63 per timezone). The review-fix pass added 12 regression tests (75 per timezone).

## Run the real audit

After applying the patch to the existing PR branch and receiving explicit permission for CI, pushing these tool/workflow changes causes the audit workflow to run in the PR's Linux Node 22.16.0 environment. Root CI still runs independently according to repository settings. No skip-CI flag. The audit may intentionally be red on substantive coverage or policy differences; inspect artifacts before deciding what to fix. Review actual `h15-dependency-lock`, `h15-audit-plus14`, `h15-audit-minus11`, `h15-candidates-UNAPPROVED`, and `h15-timezone-comparison` artifacts. They are not a release and must not be uploaded to R2.

Local equivalent from an actual checkout (new output directories, run from tools/holiday-dataset-h15):

```sh
npm install --package-lock-only --ignore-scripts --no-audit --no-fund
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm test
TZ=Pacific/Kiritimati node scripts/probe-official-calendars.mjs /tmp/h15-official-plus14.json
TZ=Pacific/Kiritimati npm run generate -- /tmp/h15-plus14 /path/to/clean/h1-checkout ./config/inventory.candidate-only.json
node scripts/audit-candidates.mjs inspect /tmp/h15-plus14 /tmp/h15-summary-plus14.json "$(git rev-parse HEAD)"
TZ=Pacific/Niue node scripts/probe-official-calendars.mjs /tmp/h15-official-minus11.json
TZ=Pacific/Niue npm run generate -- /tmp/h15-minus11 /path/to/clean/h1-checkout ./config/inventory.candidate-only.json
node scripts/audit-candidates.mjs inspect /tmp/h15-minus11 /tmp/h15-summary-minus11.json "$(git rev-parse HEAD)"
node scripts/audit-candidates.mjs compare /tmp/h15-summary-plus14.json /tmp/h15-summary-minus11.json /tmp/h15-timezone-comparison.json
cmp /tmp/h15-official-plus14.json /tmp/h15-official-minus11.json
```

Keep each failure's output; do not let shell `set -e` prevent the independent inspection if generation exits with code 2 for coverage gaps. The expected commit argument must match the generation checkout. Archive diagnostics with the upstream LICENSE and attribution if redistributing the data. Never invent a reviewed inventory, license approval or old UID evidence. The workflow resolves a lock once for this audit; retain and review that lock before committing it as the reproducible dependency baseline.

## Current validation and blockers

- Node 22.16.0, `npm run check` passed.
- `npm test`: UTC+14 75/75, UTC-11 75/75, total 150 successful executions, with fixed/synthetic fixtures for the unit tests.
- Real-engine generation (date-holidays 3.26.0, clean checkout of H1 main `e24197a`, `TZ=Pacific/Kiritimati`): 4,179/4,179 country-years generated as candidates, 0 unavailable, 0 unsupported, 95,479 rows. Inspection gates `allCandidateShardsGenerated`, `catalogMatchesPinnedRules` and `officialSamplesPass` all pass. 321 shards carry generator issues; they are review items, not failures: 802 classification conflicts (a name/date typed differently in different regions; the national classification wins, otherwise the most common, then public), 385 national holidays that some regions omit (the row stays `global: true`, the regions are listed in the issue), 21 state-level holidays absent from one child region, and 3 holidays with no English name (CH 2016, 2022, 2033, local name used).
- Issues found in review and fixed: a root-level holiday is nationwide even when states do not repeat it (SO, US federal holidays), a state-level holiday is kept when a child region lacks it (BA/BIH), a missing English name no longer fails the shard (CH), and `bank` days are not `scope=public` (JP).
- CI gates: structural gates (all shards generated, catalog matches, official samples present, no missing official dates, byte parity across timezones) fail the check. Generator issues and extra official dates are reported as review signals (`reviewSignals` in the audit summary) and do not fail it, because per-shard `issuesResolved` review is already required by `release.mjs`.
- `npm view` was unavailable in the original authoring session (EAI_AGAIN); the engine has since been installed and exercised for real.
- Prior advertised country inventory, authorized legacy ICS UID snapshots, review and redistribution evidence remain unresolved. Actual generated output, not file presence or mock tests, must drive follow-up coverage and UID review. Do not reduce 2015-2035 or automatically treat fixture date mismatches as H2 fixes.
- The workflow has still not run in GitHub Actions; the commands above were run locally. Production integration and deployment remain separate gated decisions.
