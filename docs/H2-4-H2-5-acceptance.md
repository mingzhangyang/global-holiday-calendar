# H2.4 / H2.5: practical accuracy and release acceptance

Status (2026-12-12): implementation candidate complete for the limited scope below; not released or production-accepted. Baseline main `3cf74c42554dceda580ef8d088ea4ba3baf640dc`, merged PR #20, CI run 49006517297, artifact 16630303165. Raw identity evidence SHA-256: `dd9caf2419a1b5380efea133a379dff5fdc4cad14cf05066103c48dd46753c4e`.

## H2.4: closeout scope

The offline comparison used Swiss Ephemeris 2.10.03 / Moshier, IANA timezone data, and the published NAOJ and HKO reference dates. Neither Swiss Ephemeris nor an external API is a production dependency. Across 2015–2035, 504 Chinese terms, 147 Japanese seasonal dates (seven types), and 16,632 astronomical dates were compared: 17,283 total. Corrections: 1 Chinese solar term, 65 Japanese seasonal dates (including 19 first summer Ox Days), and 1,533 astronomical dates; 1,599 total across 1,391 shards. Correct the existing single annual summer Ox Day record to the first Ox Day in the summer Doyo interval; do not create a second record in years with two. Multi-zone countries use a representative civil timezone, not a claim of date uniformity; use Kyiv for Ukraine, Chicago for the US, Winnipeg for Canada. Near-midnight and future timezone changes remain prediction-sensitive. Fixed cultural markers and hemisphere naming are not certified by this date audit.

Project corrections only after raw v3 and official-publication validation. Existing IDs, ICS UIDs, statutory scope and raw shards remain unchanged. Mark calculated country-context entries `rule-predicted` and ICS `TENTATIVE`; preserve the cultural-detail action for nonregional predictions. Do not relax the raw identity registry or pinned digest.

An additional 42 positive samples from the 2025–2027 CN, HK, GB and IL calendars cover major Chinese lunar dates, western Easter dates, and the daytime civil dates of Pesach, Rosh Hashanah and Yom Kippur (not the previous sunset). All 42 matched actual baseline migration records. The provider lacks Holi and Diwali throughout the three sampled India years. Publish six explicitly dated cultural observances in the country extended inventory only, using dates from IGCAR (2025) and IIRS/ISRO (2026–2027) office calendars. They are representative festival dates, not India-wide statutory entitlements; e.g. Holi celebration dates vary locally. Do not project the new rows into regional calendars or extrapolate beyond the three sourced years. Each has a stable new `ev1` identifier and UID. No existing raw ID/UID is changed; all six new UIDs were checked against all 95,479 raw allocations. If a later provider revision supplies the festival, review the overlap instead of publishing duplicates.

Product boundary: no exhaustive religious/legal calendar research. Moon-sighting dates and unsampled Hindu calendars may differ by jurisdiction. The sample audit verifies dates, not complete legal holiday sets. For example HK's official 2026 general-holiday notice includes 7 April as a historical extra day after the Qingming/Easter overlap; that legal-schedule exception is outside this limited date-sample closeout. Do not represent these results as certification of all national holidays.

## Verification and H2.5 acceptance gates

- Run existing `npm run lint`, `npm run typecheck`, `npm test` in both configured extreme timezones, `npm run build`, and `npm run test:e2e`. The new `node dataset/calculated-date-audit.mjs` CI step checks the actual built shards after official-publication validation; the new Worker integration test covers API, search, public/extended scope, and ICS identity/dates. The local replay used reconstructed baseline rows, not a full new build: 29,893 rows (including 577 held identities with approximated source metadata) in 1,406 targeted shards, derived from all 95,479 actual baseline migration records. All 1,599 target corrections, 42 samples and six additions passed this replay. Five new pure tests passed in each of UTC+14 and UTC−11 using Node's native runner in place of Vitest. Repository-wide CI and Worker integration remain required.
- After approved deployment, run `node dataset/production-smoke.mjs https://holidays.orangely.xyz --expect-h24`. This tests homepage, national and batch API, QLD/TAS official regional scope, search, SEO/sitemap, ICS date/UID/status, India additions and invalid-year handling; 11/11 passed against a local mock server, not production. Use the same command without `--expect-h24` for a baseline deployment. The prior live attempt failed at DNS resolution; web retrieval also could not reach the domain. These are environment limitations, not evidence of a site outage.
- Run `node dataset/production-browser-smoke.mjs https://holidays.orangely.xyz` after `npm ci` and `npm run test:e2e:install`. Covers desktop month navigation, dialog/keyboard, mobile shared link and overflow, Chinese language pack, real national search; records navigation timings. No API data is stubbed; the optional AI endpoint is blocked to keep the smoke read-only. The script was syntax-checked, but this environment lacks Playwright and production connectivity. Actual calendar import in a calendar client, visual/accessibility review, and repeated representative performance measurements remain manual acceptance items. Single-run timing is not a performance SLA.
- Do not mark H2.5 complete until the actual deployed version passes the HTTP and browser smoke checks and the manual release checklist. Do not deploy or merge automatically. Record release SHA, URL, date, test output, and any exception before closing H2.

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
