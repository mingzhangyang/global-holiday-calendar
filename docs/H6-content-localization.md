# H6 — Holiday content localization

## Scope
- Eight UI locales (en, fr, de, es, zh-CN, zh-TW, ja, ko).
- Stable calculated-source keys for 24 individual solar-term descriptions and names. These describe the traditional Chinese calendar, not weather forecasts or new legal classifications.
- Localized neutral summaries for generated calendar prose; exact known curated cultural fields; original source text explicitly labeled when a translation is not available. Official source notes, references and legal status remain authoritative and unmodified.
- Modal, list, cultural trivia (including 32 fallback cards per language), local search, single-event Google Calendar and ICS export, and native share presentation. The API, server-side global search, English/source-language subscription feed and SEO pages remain canonical; no locale-specific data shards or AI translation calls.
- AI detail UI state is keyed by event identity and language so a previous response cannot render under a different language.
- Existing dataset schema, event names, date calculations, legal nature, UID allocation and canonical share URLs are unchanged. Export display names are separate from the canonical UID source.

## Acceptance
Run npm run lint, npm run typecheck, npm test (both timezones), npm run build, and npm run test:e2e. Inspect China / December 2026 / Major Snow on mobile and desktop in Chinese, switch to English and Traditional Chinese, inspect list and trivia, export and decode Google Calendar details and ICS text. Check all eight languages, statutory Qingming and official evidence, old cached API records, UID invariance and offline PWA.
Production H3/H4 outstanding acceptance items are unaffected. No production deployment or independent translation review is implied by this code change.
