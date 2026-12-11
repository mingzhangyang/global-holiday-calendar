# H1: holiday data integrity

The holiday and search APIs return `qualityByCountry`, indexed by ISO code. Each entry has `status`, optional `sources` and `updatedAt`.

- `complete`: configured providers answered and at least one has statutory coverage. This is not an official accuracy guarantee. Calendarific is optional.
- `partial`: some data is available, but coverage or provider success is not confirmed.
- `unsupported`: no confirmed statutory coverage and the secondary provider is disabled. Calculated observances may remain.
- `unavailable`: no usable upstream dataset; a wholly failed holiday query returns 502 and wholly failed search returns 503.
- `stale` (browser only): an expired previously complete snapshot is shown on refresh failure with the last-known update time.

Incomplete results are never stored as fresh in Worker or browser caches and are served with no-store. Versioned cache keys invalidate old entries; Worker cache keys distinguish whether the secondary provider is configured. The calendar, list, countdown and search signal incomplete data. SEO pages and subscription feeds return 503/no-store rather than publish incomplete snapshots. Country picker labels are discovery hints, not guarantees for a year.

## Verification before release

- Run npm ci, lint, typecheck, test, build and Playwright e2e.
- Check valid-empty, unsupported, malformed success, provider failure, recovery, and partial multi-country requests.
- Check ICS returns a non-calendar 503 and a complete retry returns a valid feed.
- Check country coverage and provider configuration before deploying Worker and assets together. No secrets or production changes are required for tests.
- Statutory dates, regional coverage and deduplication are H2, not part of H1.
