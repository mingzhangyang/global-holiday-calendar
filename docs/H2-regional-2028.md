# Official 2028 regional calendars

## Baseline and result
Starts from main `634ea58` (#59). Sources were read on 2026-12-29.

From 1 January 2027 rolling subscriptions cover 2027 and 2028. This release publishes 2028 only where the authority has already issued a dated 2028 list. Regions without one keep a feed that ends in 2027 and says so (see [the subscription rules](H2-region-ui.md)).

| Scope | Decision |
| --- | --- |
| GB/ENG, GB/WLS, GB/NIR, GB/SCT `regional-bank` | **Published**: 8, 8, 10 and 9 dates |
| AU/QLD `regional-statutory` | **Published**: 12 dates |
| AU/ACT `regional-statutory` | **Published**: 14 dates |
| AU/TAS `regional-statutory` | **Published**: 10 dates |
| US/DE `regional-state-employee` | **Published**: 11 dates |
| AU/NSW, US/MD, US/NH, US/AL, US/CA | Held: no dated official 2028 list found or readable. All but Alabama are now served as [calculated calendars](H2-rule-projections.md) |

All eight are `official-confirmed`. The reviewed rule sets derive the same 82 full-day dates independently. One rule had to be corrected first: New Year's Day in Tasmania (see below).

## Published sources
- **UK**: [GOV.UK bank holidays](https://www.gov.uk/bank-holidays) and its JSON feed. All four calendars equal the feed in date, name and substitute flag. The nine UK calendars already published were compared with the same feed: no date differs.
- **Queensland**: the state's [public holidays table](https://www.qld.gov.au/recreation/travel/holidays/public), 2026–2029. The Fair Work Ombudsman 2028 page did not load, so it is not cited.
- **ACT**: [ACT Public Holidays 2028](https://www.act.gov.au/__data/assets/pdf_file/0016/3003712/ACT-Public-Holidays-2028.pdf), one page, "correct as of 9 December 2025". act.gov.au refuses automated access, so it was read in full from a browser screenshot supplied by the maintainer.
- **Tasmania**: WorkSafe Tasmania's [public holidays table](https://worksafe.tas.gov.au/topics/laws-and-compliance/public-holidays), 2026–2029, and [section 4 of the Statutory Holidays Act 2000](https://www.legislation.tas.gov.au/view/whole/html/inforce/current/act-2000-096). WorkSafe refuses automated access, so its page was read in full from a PDF that the maintainer printed in a browser on 2026-12-29. The Act was read directly. The 2027 calendar already published equals the table.
- **Delaware**: the [DHR 2028 schedule](https://dhr.delaware.gov/holidays/2028.shtml) and [Title 1 §501](https://delcode.delaware.gov/title1/c005/index.html), both read in full. Merit Rules chapter 5 did not load on this date and keeps its 2026-12-14 check date.

## Decisions a reviewer should check
- **Scotland, January 3 and 4.** GOV.UK lists New Year's Day on January 3 and 2nd January on January 4, both as substitute days. The engine gives the two dates the opposite names. Both holidays are added under new identities and the two mislabelled claims are excluded from this scope, so that no UID carries another holiday's name. The scope is excluded from the UK-wide list, which already has both dates and would show duplicates. That list still contains the engine's two names in its extended view, as before.
- **Queensland and ACT, January 3.** The day is an *additional* holiday; Saturday January 1 is a holiday too. The engine marks January 3 as nominal and the rule set as a substitute. An additional day is neither, so the evidence event has no `engineRole`; the publication tuple still pins the engine's role. Queensland's Christmas Eve (from 18:00) stays outside the full-day calendar.
- **Tasmania, New Year.** WorkSafe's table shows "1 January" for 2028, a Saturday, with the mark "substitute holiday applies". Its own text and section 4(a) of the Act move a weekend New Year's Day to the following Monday, unlike Christmas Day, which keeps its date and gains another. The calendar therefore has January 3 and not January 1. The engine agrees.
- **Tasmanian rule set, version 2.** Version 1 kept January 1 as well. No reviewed year had a weekend New Year, so nothing had contradicted it. Rules only check the data, so no published date was affected.
- **Tasmania, Easter.** Easter Sunday is added under a new identity, as in 2027, because the engine does not have it for Tasmania. Easter Tuesday (generally the Tasmanian Public Service only) and the local holidays stay out.
- **ACT bank holiday.** The list notes a bank holiday on the first Monday in August that does not apply to everyone. It is not one of the listed public holidays and stays out.
- **Delaware, Veterans Day.** DHR lists Friday, November 10. The engine's only claim for that date is a bank substitute, not a statutory one, so the event has a new identity.
- **Delaware, New Year.** The 2028 holiday is observed on December 31, 2027 and is already in the 2027 calendar. The 2028 calendar therefore has no New Year date. Return Day (Sussex County, half day) stays out.

## Identity
82 events: 78 keep the IDs and UIDs that the dataset already assigned, 4 are new (two in Scotland, one in Delaware, one in Tasmania). 11 claims are excluded from their scope only; their raw records and UIDs stay.

New UIDs:
- `ev1-5882fa30192483c7b8b63551cbbabb7044153e95d9d63618372fec2c88ad4449` (Scotland, January 3)
- `ev1-5cfce92bfe80a3dd424e5de8ba57e3e53a038d0b3ad6e95900d8c169b88882e3` (Scotland, January 4)
- `ev1-1a5cf35317ec1cdb80fdd767fc7248ad4bfacee177da264beb35a86abf1e205a` (Delaware, November 10)
- `ev1-ce4d64b11a523ba7bdb9e82a207348625be6273b7227a76f7fdee5b13d8a0b23` (Tasmania, April 16)

Default addresses for England, Wales and Northern Ireland start to include 2028 on 1 January 2027. If this release is live by then, their subscribers never receive the rule-predicted January 1, 2028 row, which the official calendars do not list.

The registries were edited by hand and derived with the H2.7F planner, as in [D7](H2.6B2-D7-alabama-california-2027.md): all planner self-checks passed, `apply-candidate` was not used, and PR review is the review.

## Held
- **NSW**: the official page lists 2026 and 2027 only.
- **Maryland**: the DBM 2028 page does not exist yet (404).
- **New Hampshire**: both calendars are derived from law, not from a dated list, and the law's site did not respond on this date. They can follow once it can be read again.
- **Alabama**: the Personnel page has no 2028 schedule. **California**: 2027 is still unpublished.

GOV.UK, Queensland and Tasmania also list 2029, and the ACT publishes a 2029 list. They are not needed before 1 January 2028.

## Verification
Registry: 49 scopes, 558 events, 19 additions, 81 exclusions. Rules: 51 scopes, all accepted.

Compared with a build of main: 4,158 of 4,179 shards are byte-identical and 18 differ only in the publication revision. AU/2028, GB/2028 and US/2028 gain these scopes; raw rows and regional ledgers are unchanged in all three.

Rolling two-year feeds, real Worker and data at 2027-01-01T12:00Z:

| Region | Events before | Events after |
| --- | ---: | ---: |
| GB/ENG, GB/WLS (explicit basis) | 8 | 16 |
| GB/NIR (explicit basis) | 10 | 20 |
| GB/SCT | 9 | 18 |
| AU/QLD | 13 | 25 |
| AU/ACT | 16 | 30 |
| AU/TAS | 11 | 21 |
| US/DE | 12 | 23 |
