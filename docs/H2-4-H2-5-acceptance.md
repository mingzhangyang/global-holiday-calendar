# H2.4 / H2.5: practical accuracy and release acceptance

Status (2026-12-12): H2.4 is released and H2.5 production acceptance passed for the bounded scope and explicit exceptions below. H2 is closed for that scope. Release main `b03228db19e5cc6ceb1c6b5b8c94eb3238439a82` (merged PR #21), CI run [49013542406](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49013542406), artifact 16633073650. Production: https://holidays.orangely.xyz. The pre-acceptance baseline remains main `3cf74c42554dceda580ef8d088ea4ba3baf640dc`, merged PR #20, CI run 49006517297, artifact 16630303165. Raw identity evidence SHA-256: `dd9caf2419a1b5380efea133a379dff5fdc4cad14cf05066103c48dd46753c4e`.

## H2.4: closeout scope

The offline comparison used Swiss Ephemeris 2.10.03 / Moshier, IANA timezone data, and the published NAOJ and HKO reference dates. Neither Swiss Ephemeris nor an external API is a production dependency. Across 2015–2035, 504 Chinese terms, 147 Japanese seasonal dates (seven types), and 16,632 astronomical dates were compared: 17,283 total. Corrections: 1 Chinese solar term, 65 Japanese seasonal dates (including 19 first summer Ox Days), and 1,533 astronomical dates; 1,599 total across 1,391 shards. Correct the existing single annual summer Ox Day record to the first Ox Day in the summer Doyo interval; do not create a second record in years with two. Multi-zone countries use a representative civil timezone, not a claim of date uniformity; use Kyiv for Ukraine, Chicago for the US, Winnipeg for Canada. Near-midnight and future timezone changes remain prediction-sensitive. Fixed cultural markers and hemisphere naming are not certified by this date audit.

Project corrections only after raw v3 and official-publication validation. Existing IDs, ICS UIDs, statutory scope and raw shards remain unchanged. Mark calculated country-context entries `rule-predicted` and ICS `TENTATIVE`; preserve the cultural-detail action for nonregional predictions. Do not relax the raw identity registry or pinned digest.

An additional 42 positive samples from the 2025–2027 CN, HK, GB and IL calendars cover major Chinese lunar dates, western Easter dates, and the daytime civil dates of Pesach, Rosh Hashanah and Yom Kippur (not the previous sunset). All 42 matched actual baseline migration records. The provider lacks Holi and Diwali throughout the three sampled India years. Publish six explicitly dated cultural observances in the country extended inventory only, using dates from IGCAR (2025) and IIRS/ISRO (2026–2027) office calendars. They are representative festival dates, not India-wide statutory entitlements; e.g. Holi celebration dates vary locally. Do not project the new rows into regional calendars or extrapolate beyond the three sourced years. Each has a stable new `ev1` identifier and UID. No existing raw ID/UID is changed; all six new UIDs were checked against all 95,479 raw allocations. If a later provider revision supplies the festival, review the overlap instead of publishing duplicates.

Product boundary: no exhaustive religious/legal calendar research. Moon-sighting dates and unsampled Hindu calendars may differ by jurisdiction. The sample audit verifies dates, not complete legal holiday sets. For example HK's official 2026 general-holiday notice includes 7 April as a historical extra day after the Qingming/Easter overlap; that legal-schedule exception is outside this limited date-sample closeout. Do not represent these results as certification of all national holidays.

## Verification and H2.5 acceptance gates

The bullets below are the gates as written before release. The production result is in the following section.

- Run existing `npm run lint`, `npm run typecheck`, `npm test` in both configured extreme timezones, `npm run build`, and `npm run test:e2e`. The new `node dataset/calculated-date-audit.mjs` CI step checks the actual built shards after official-publication validation; the new Worker integration test covers API, search, public/extended scope, and ICS identity/dates. The local replay used reconstructed baseline rows, not a full new build: 29,893 rows (including 577 held identities with approximated source metadata) in 1,406 targeted shards, derived from all 95,479 actual baseline migration records. All 1,599 target corrections, 42 samples and six additions passed this replay. Five new pure tests passed in each of UTC+14 and UTC−11 using Node's native runner in place of Vitest. Repository-wide CI and Worker integration remain required.
- After approved deployment, run `node dataset/production-smoke.mjs https://holidays.orangely.xyz --expect-h24`. This tests homepage, national and batch API, QLD/TAS official regional scope, search, SEO/sitemap, ICS date/UID/status, India additions and invalid-year handling; 11/11 passed against a local mock server, not production. Use the same command without `--expect-h24` for a baseline deployment. The prior live attempt failed at DNS resolution; web retrieval also could not reach the domain. These are environment limitations, not evidence of a site outage.
- Run `node dataset/production-browser-smoke.mjs https://holidays.orangely.xyz` after `npm ci` and `npm run test:e2e:install`. Covers desktop month navigation, dialog/keyboard, mobile shared link and overflow, Chinese language pack, real national search; records navigation timings. No API data is stubbed; the optional AI endpoint is blocked to keep the smoke read-only. The script was syntax-checked, but this environment lacks Playwright and production connectivity. Actual calendar import in a calendar client, visual/accessibility review, and repeated representative performance measurements remain manual acceptance items. Single-run timing is not a performance SLA.
- Do not mark H2.5 complete until the actual deployed version passes the HTTP and browser smoke checks and the manual release checklist. Do not deploy or merge automatically. Record release SHA, URL, date, test output, and any exception before closing H2.

## H2.5 production record (2026-12-12)

Accepted against the already deployed site. This PR changes documentation only, not application code or holiday data. No explicit deploy command was recorded for this PR. The [Cloudflare bot](https://github.com/mingzhangyang/global-holiday-calendar/pull/22#issuecomment-7658269929) reported a successful deployment for the original docs-only PR head `60b6eb38`; this confirms the Git integration reacted, not that the production custom domain served that commit. GitHub Actions has no deploy step. The Cloudflare production branch, preview triggers and build watch paths have not been independently verified. A merge to `main` may trigger an automatic production deployment depending on those settings; if avoiding redeployment is required, verify Settings > Build > Branch control and build watch paths in Cloudflare before merging. See [Workers build branches](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/) and [build configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/).

| Item | Result |
| --- | --- |
| URL | https://holidays.orangely.xyz |
| Date | 2026-12-12 |
| Release SHA | `b03228db19e5cc6ceb1c6b5b8c94eb3238439a82` (squash of #21; PR head `15c81b1`) |
| Open PRs | none |
| main CI | [49013542406](https://github.com/mingzhangyang/global-holiday-calendar/actions/runs/49013542406) success: lint, typecheck, both-timezone Vitest, build, identity evidence, official scope, official publication and UID allocation, calculated-date corrections and UID preservation, e2e |
| Artifact | 16633073650 `holiday-data-quality-report` |
| Deploy proof | GitHub Actions does not deploy. The site exposes no git SHA. Live responses matched this commit's correction file and H2.4 markers, and the frontend bundle contains `holiday-cache-v9` |

`node dataset/production-smoke.mjs https://holidays.orangely.xyz --expect-h24` passed 11/11 on three consecutive runs. That covers the homepage, national public/extended lunar dates, the US/JP/GB batch, Queensland and Tasmania regional scope, search, the country page and sitemap (1,401 URLs), ICS/API date and UID agreement, Setsubun 2025-02-02 with the preserved `20250203-` UID prefix and `TENTATIVE` status, the six India cultural rows as extended-only, and invalid year 400. A separate eight-country public query (US, JP, GB, CN, IN, AU, DE, FR, 2026) returned complete for every country.

`node dataset/production-browser-smoke.mjs https://holidays.orangely.xyz` passed 4/4: desktop month navigation and Escape-to-close, mobile shared link with no horizontal overflow, the Chinese language pack, and real national search. Additional checks passed with no uncaught page errors: year picker to February 2028, clicking through to 简体中文, the cultural category filter, a CN+JP mobile search, and the Queensland subscribe control. A stale `holiday-cache-v8` entry was not displayed. The Queensland 2027 feed was a real `text/calendar` document: 13 events, all `STATUS:CONFIRMED`, Anzac Day on 2027-04-26, and no 2027-12-24.

Data spot checks, not a second full-engine rebuild: all 42 CN/HK/GB/IL 2025–2027 traditional samples matched, with no duplicate id or UID in those country-years. CI already audited all 1,599 built-shard corrections; 21 of them were re-read live, including the only solar-term change (CN 2016-07-06 to 2016-07-07), Japanese seasonal dates, and astronomical dates. Each live date was the corrected date, `rule-predicted`, and the UID kept the pre-correction date prefix. All six India festival ids, dates, and extended scope matched `traditional-festival-additions.json` and were absent from the public scope. US Independence Day 2026 is the Friday 2026-07-03 substitute because 4 July is a Saturday; that is not a regression.

Repeated timings, not an SLA or Core Web Vitals result: homepage 115–175 ms (Cloudflare HIT); single-country API about 50–160 ms; eight-country batch 54–378 ms; ICS about 50–92 ms. Three GETs of Japan 2024 were 141, 78, and 70 ms. API responses used `public, max-age=86400` and did not include `cf-cache-status`. Desktop DOMContentLoaded was 145–179 ms and load about 648 ms. With US+JP+GB loaded, month changes took 452 ms, then 79 ms, then 130 ms; the later changes did not refetch the same year. Mobile Chinese CN+JP first paint was about 396–469 ms.

Completed: H2.1 through H2.5 for this product boundary, with explicit closeout exceptions. The separate manual visual/accessibility review is deferred: no independent manual result was recorded. The automated role-based interactions, Escape handling and overflow checks above are useful limited evidence, not a substitute for that review or proof of accessibility conformance. Defer the manual review to normal UI maintenance or a material user-reported issue; do not treat it as passed. Other items not completed and not required to close H2: import of an ICS feed in an external calendar client; a git SHA on the production response; a wording change for unreviewed regions. Unreviewed exact paths stay fail-closed. `US/CA` for 2027 returns 503 because regional rule claims require review (`unreviewed-ancestor-alias` for Washington's Birthday, `missing-ancestor-claim` for Columbus Day). The UI says the data is temporarily unavailable and shows no invented holidays. That copy sounds transient; the hold is the H2.3 decision not to publish unreviewed state calendars. `ZZ` is HTTP 200 with `unsupported` and an empty list; its ICS is 503 incomplete. An invalid year or a non-ISO country is 400 with `no-store`. Omitting `country` still defaults to the United States.

Still out of scope: exhaustive religious or legal calendars, the Hong Kong 7 April 2026 extra general holiday, treating Holi/Diwali as India-wide statutory holidays, Chinese makeup-day UI, and any runtime third-party holiday API.

## Reference sources

- https://eco.mtk.nao.ac.jp/koyomi/yoko/2025/rekiyou252.html
- https://eco.mtk.nao.ac.jp/koyomi/yoko/2026/rekiyou262.html
- https://eco.mtk.nao.ac.jp/koyomi/yoko/2027/rekiyou272.html
- https://eco.mtk.nao.ac.jp/cgi-bin/koyomi/cande/phenomena_sy.cgi?year=2028
- https://eco.mtk.nao.ac.jp/cgi-bin/koyomi/cande/phenomena_sy.cgi?year=2035
- https://www.koyomi8.com/reki_doc/doc_0700.html (first summer Ox Day cross-check 2020–2030)
- https://www.hko.gov.hk/sc/gts/astron2016/Solar_Term_2016.htm
- https://www.hko.gov.hk/en/gts/time/conversion.htm
- https://www.info.gov.hk/gia/general/202405/03/P2024043000417.htm
- https://www.info.gov.hk/gia/general/202505/16/P2025051300353p.htm
- https://www.info.gov.hk/gia/general/202605/15/P2026051400300p.htm
- https://www.gov.uk/bank-holidays
- https://www.hebcal.com/holidays/?i=on
- https://www.hebcal.com/holidays/pesach?i=on
- https://www.igcar.gov.in/holiday_list.html
- https://www.iirs.gov.in/holidaycalender
