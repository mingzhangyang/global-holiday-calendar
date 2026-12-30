# Updating date-holidays

The holiday rules of every country come from [date-holidays](https://github.com/commenthol/date-holidays). A new release fixes dates, but also respells names and rewrites rules. This app derives event IDs and subscription UIDs from exactly those, so a plain version bump would replace nearly every event in every subscription.

Two things prevent that:

- **`dataset/config/engine-adapter.json`** maps new spellings and rewritten rules back to the published ones. Corrected dates, new holidays and abolished holidays pass through.
- **`dataset/rebind.mjs`** binds the reviewed official calendars to the new engine rows. An official event keeps its date, name and UID; where the engine row has another UID or name, the published one is stored as `retainedUid` / `retainedName`.

## Steps

1. `npm install -DE date-holidays@X`. Stay on a release that runs on the project's Node version (4.x needs `Temporal`).
2. Set `SOURCE_VERSION` in `dataset/lib/contract.mjs` and the same version in `shared/regional-ledger.js` and `engine-adapter.json`. The build refuses an adapter reviewed for another version.
3. Keep a copy of the current `public/data`, then run `node dataset/build.mjs --force`. It fails on the stale registries, but writes the evidence that the next step needs.
4. Compare: `node dataset/engine-diff.mjs <old public/data> public/data --out report.json`. For each renamed holiday or rewritten rule, add an alias to the adapter, unless the old name was wrong.
5. `node dataset/rebind.mjs` lists what changes in the official calendars; `--write` saves it. It stops, and writes nothing, if an official event has lost its engine row or a new row is not explained by a reviewed decision.
6. `node dataset/build.mjs --force` must pass now. Run the tests and audits, and compare again.

In a pull request, CI builds both versions and fails if an official calendar lost or changed an event. The other differences are in the `engine-diff.json` artifact.

The monthly check says when a much newer release is available.

## 3.26.0 to 3.40.1 (December 2026)

- **Names.** The old published name stays, and with it the UID, unless it was wrong, misspelt, not English, or changed by law.
- **Dates.** Real corrections pass through, for example Christmas and Victory Day in Bangladesh, new and abolished holidays in Slovakia, Hungary, Italy, Vietnam and Taiwan, and substitute days in South Korea.
- **Korea.** Seollal and Chuseok rules now start on the eve. The adapter shifts them, so the main day keeps its date and UID.
- **Canada.** The engine now lists five federal holidays by province only. `shared/federal-holidays.js` keeps them on the national list; provinces follow the engine and are no longer held back for lacking them.
- **China and Victoria.** Solar terms and school terms are left out: the app calculates solar terms itself, and school terms are not one-day holidays.
- **Licence.** The data is now CC BY-SA 4.0.
