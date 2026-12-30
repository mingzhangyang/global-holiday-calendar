# Global Holiday Calendar 🌍

An interactive React.js application that showcases cultural celebrations and holidays from around the world. Discover the rich diversity of global traditions through an intuitive calendar interface.

Live: [https://holidays.orangely.xyz](https://holidays.orangely.xyz)

## ✨ Features

### 🗓️ Interactive Calendar
- Clean, intuitive calendar interface with month/year navigation
- Visual indicators (colored dots) showing holidays from different countries
- Responsive design that works seamlessly on desktop and mobile devices
- Easy navigation between months and years with "Today" quick access

### 🎉 Holiday Information
- **Statutory days by default**: the API answers with public holidays only; observances,
  festivals, solar terms and equinoxes live in the `extended` scope and load when asked for
- **One canonical taxonomy** — `public`, `religious`, `seasonal`, `cultural`, `observance` —
  shared by the API, the calendar dots, the category chips and the legend, so a colour on
  screen always means the same thing
- **Self-contained holiday dataset** generated at build time from the open-source
  [date-holidays](https://github.com/commenthol/date-holidays) rules (207 countries, 2015–2035,
  CC BY-SA 4.0) and served from the Worker's own static assets: no third-party holiday API at runtime
- **AI-powered detailed information** using Cloudflare Workers AI (GLM-4.7-Flash, with Llama 3.3 70B fallback)
- **Calculated observances** no provider offers: the 24 Chinese solar terms (China Standard
  Time), equinoxes and solstices (Meeus, resolved to each country's local date), and regional
  seasonal markers
- **Smart caching** in the browser: a month is fetched once per country and year

### 🌐 Country Filtering
- Countries are addressed by **ISO 3166-1 alpha-2 code** everywhere — state, URLs, storage and API
- Country list comes from **the generated dataset**, with a curated short list of ~56 common
  countries shown first and a searchable long tail behind "show all"
- Names are localized per UI language via `Intl.DisplayNames`; flags are derived from the code
- Up to 12 countries at a time, matching what the API answers in one request

### 📱 User Experience
- Calendar first on phones, with a thumb-zone bottom bar that content never hides behind
- Week starts on the day the visitor's locale starts on (Monday in most of the world)
- Holiday names in the local language when the visitor can read it, English otherwise
- Focus-trapped, escape-closing dialogs that return focus where it came from
- Explicit error states with a retry, instead of an empty month

## 🚀 Getting Started

### Prerequisites
- Node.js 22 (same as CI)
- npm or yarn package manager

### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/mingzhangyang/global-holiday-calendar.git
   cd global-holiday-calendar
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **AI holiday backgrounds (Workers AI)**
   
   The application uses a unified Cloudflare Worker architecture (`worker/index.js`) serving both the static frontend and `/api/*` endpoints.

   Holiday backgrounds run on [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/)
   through the `AI` binding in `wrangler.toml`; no API key or secret is needed. Usage is billed
   to the Cloudflare account that deploys the Worker (10,000 free Neurons per day). The default
   models are `@cf/zai-org/glm-4.7-flash` with `@cf/meta/llama-3.3-70b-instruct-fp8-fast` as
   fallback; override them with the `WORKERS_AI_MODEL` / `WORKERS_AI_FALLBACK_MODEL` variables
   (an empty fallback disables it). Workers AI has no local simulation: `wrangler dev` calls it
   remotely and is billed.

   Generated backgrounds are kept in Workers KV, so each holiday, date and language is normally generated
   once and then served from KV everywhere. Create the namespace once and put its id in
   `wrangler.toml` (`HOLIDAY_INFO_KV`):
   ```bash
   npx wrangler kv namespace create HOLIDAY_INFO_KV
   ```

4. **Start the development server**
   ```bash
   npm run dev
   ```
   To run both Vite and the local Cloudflare Worker backend concurrently:
   ```bash
   npm run dev:worker
   ```

5. **Open your browser**
   Navigate to `http://localhost:5173` to view the application.

### Checks

```bash
npm run lint          # ESLint over JS, JSX and TS
npm run typecheck     # tsc --noEmit
npm test              # Vitest, run twice at UTC+14 and UTC−11
npm run test:e2e      # Playwright against a production build (browsers: npm run test:e2e:install)
```

### Build & Deploy

```bash
# Generate the holiday dataset (public/data/; skipped only when the inputs are
# unchanged and every generated file still matches its recorded hash)
npm run build:data

# Build static assets for production (runs build:data first)
npm run build

# Deploy full-stack application (frontend assets + worker) to Cloudflare
npm run deploy
```

The built files, including the dataset under `dist/data/`, are deployed alongside the worker.
A cold `build:data` takes a few minutes; it fails if any country-year cannot be generated or an
official sample date is missing, and writes review signals to `.cache/dataset/report.json`.

## 🛠️ Technology Stack

### Frontend Framework
- **React 19.1.0** - Modern React with hooks for state management
- **Vite 7** - Fast build tool, dev server, and asset pipeline
- **TypeScript 5.9** - The data layer (services, hooks, utils, shared types) is typed;
  view components remain `.jsx` and are next in line

### Styling & UI
- **Tailwind CSS 4.1.11** - Utility-first modern CSS framework
- **Lucide React** - Modern, customizable icons
- **Custom CSS animations** - Glassmorphism, shimmers, and micro-interactions
- **Responsive design** - Mobile-first approach with touch swipe support

### Edge & Serverless Backend
- **Cloudflare Workers** - Serverless runtime hosting both static assets and API routes
- **Cloudflare Workers AI** (GLM-4.7-Flash, Llama 3.3 70B fallback) - Detailed holiday backgrounds through the `AI` binding
- **Workers static assets** - The generated holiday dataset, read through the `ASSETS` binding
- **Workers KV** - Durable, global store for generated AI answers (normally generated once per holiday, date and language)
- **Cloudflare Cache API** - Edge caching for AI answers

### Development Tools
- **Vitest** - Unit and timezone regression testing
- **Playwright** - End-to-end tests over a production build, with every API call stubbed
- **ESLint + typescript-eslint** - Linting for JS, JSX and TS
- **Wrangler** - Cloudflare developer platform CLI

## 📁 Project Structure

```
global-holiday-calendar/
├── e2e/                          # Playwright specs (stubbed API, real build)
│   ├── calendar.spec.ts          # Month paging, holiday dialog, shared links
│   └── fixtures.ts               # API stubs and a deterministic starting URL
├── public/                       # Static assets, icons, manifest, robots.txt
├── src/
│   ├── components/
│   │   ├── AboutModal.jsx        # About and FAQ modal dialog
│   │   ├── Calendar.jsx          # Month grid (presentational — data comes from App)
│   │   ├── CategoryFilter.jsx    # Public / cultural / seasonal chips
│   │   ├── CountryFilter.jsx     # Searchable country picker (ISO codes)
│   │   ├── HolidayListView.jsx   # Chronological list view
│   │   ├── HolidayModal.jsx      # Holiday detail dialog with AI background
│   │   ├── HolidaySearchModal.jsx # ⌘K search over selected countries; opt-in scan of 20 common countries
│   │   ├── HolidayFetchError.jsx # Shared error + retry state for both month views
│   │   ├── Legend.jsx            # Type → colour key, generated from the taxonomy
│   │   ├── MarkdownContent.jsx   # Lazy react-markdown boundary
│   │   ├── MonthNavigationHeader.jsx # The month header both views share
│   │   └── …                     # Widgets, selectors, logo
│   ├── data/trivia/              # Cultural trivia, one lazily loaded module per language
│   ├── hooks/
│   │   ├── useAppInitialization.ts # Geolocation, language, stored preferences
│   │   ├── useCountries.ts       # Country list, localized and sorted
│   │   ├── useDelayedLoading.ts  # Suppresses the spinner on a fast cache hit
│   │   ├── useFocusTrap.ts       # Dialog focus management
│   │   ├── useMonthHolidays.ts   # The single source of month data
│   │   ├── useMonthNavigation.ts # Month paging and the swipe gesture
│   │   ├── useStableCountries.ts # Content-keyed country list for effect deps
│   │   ├── useUpcomingHolidays.ts# Countdown that crosses month and year boundaries
│   │   ├── useSeo.ts             # Document language and state-URL robots policy
│   │   ├── useUrlStateSync.ts    # URL ↔ state synchronization
│   │   └── useViewState.ts       # View mode & month state
│   ├── locales/
│   │   ├── translations.ts       # Registry: English bundled, others loaded on demand
│   │   └── packs/                # One module per language
│   ├── services/
│   │   ├── countryService.ts     # ISO codes, localized names, flags
│   │   ├── holidayApi.ts         # Batched, cached, de-duplicated API client
│   │   ├── i18nService.ts        # Locale detection & language mapping
│   │   └── locationService.ts    # Geo/browser-language country resolution
│   ├── utils/
│   │   ├── calendarExport.ts     # .ics, Google Calendar, share links
│   │   ├── categoryUtils.ts      # Category chips → types → request scope
│   │   ├── dateUtils.ts          # Timezone-safe dates, locale week start
│   │   ├── holidayColors.ts      # The taxonomy's palette and per-holiday type
│   │   └── holidayDisplay.ts     # Which name and which countries to show
│   ├── types.ts                  # Shared Holiday / Country shapes
│   ├── App.jsx                   # Application root and data orchestration
│   └── index.css                 # Global Tailwind styles & design tokens
├── dataset/                      # Build-time holiday dataset (date-holidays → public/data)
│   ├── build.mjs                 # npm run build:data: generate, validate, write shards
│   ├── lib/                      # Generator, record contract, official-calendar probe
│   ├── config/                   # Pinned rule inventory and official date samples
│   └── test/                     # Fixture-engine and real-engine tests
├── worker/
│   ├── countries.js              # ISO helpers, curated short list, English names
│   ├── country-list.js           # GET /api/countries
│   ├── holiday-info.js           # POST /api/holiday-info (AI background)
│   ├── holidays.js               # GET /api/holidays (single + batch, scoped)
│   ├── ics.js                    # GET /api/holidays.ics (subscribable feed)
│   ├── observances.js            # Solar terms, equinoxes/solstices, regional markers
│   ├── pages.js                  # Edge-rendered /{cc}/{yyyy-mm} pages + sitemap
│   ├── search.js                 # GET /api/holidays/search
│   └── index.js                  # Routing for /api/*, indexable pages, static assets
├── shared/                       # Imported by BOTH the Worker and the bundle
│   ├── api-limits.js             # The batch ceiling the API and the picker share
│   ├── holiday-taxonomy.js       # Canonical holiday types and scopes, the one copy
│   └── ics-format.js             # RFC 5545 escaping, dates, and octet-safe folding
├── playwright.config.ts          # E2E config (builds and previews the app)
├── tsconfig.json                 # TypeScript configuration
├── wrangler.toml                 # Cloudflare Worker & Assets configuration
└── README.md
```

## 🎨 Component Architecture

### Calendar Component
- Renders the month grid from the data `App` hands it — it fetches nothing itself
- Builds the grid around the locale's first day of the week
- Colours every dot through the shared taxonomy, so the legend explains the grid
- Responsive layout with touch swipe between months

### HolidayModal Component
- Displays detailed holiday information for every holiday on a date
- Focus trapped while open, escape closes, focus returns to the trigger
- Loads `react-markdown` only when AI background is actually shown
- Add to Google Calendar, download `.ics`, or copy a link that reopens the holiday

### CountryFilter Component
- Selection by ISO code, with search over the full list from `/api/countries`
- Curated countries first, the long tail behind "show all"
- Localized names and code-derived flag emoji
- Caps the selection at what the API answers in one request

### Holiday Data Architecture
- **Self-contained, build-time dataset** served through the Worker ASSETS binding
- **No runtime third-party holiday data provider**
- **AI-powered enrichment** using Cloudflare Workers AI
- **Smart caching** for performance optimization
- **Fallback mechanisms** for reliable data delivery

## 🌟 Key Features in Detail

## 🔧 API Architecture

Everything — the API, the indexable pages and the static assets — is served by one
Cloudflare Worker (`worker/index.js`).

### Endpoints

| Endpoint | What it does |
|---|---|
| `GET /api/holidays?year=2026&country=US` | Statutory public holidays for one country |
| `GET /api/holidays?year=2026&countries=US,GB,JP&scope=all` | Up to 12 countries in one request; `scope=all` adds observances, festivals and seasonal markers |
| `GET /api/holidays/search?q=diwali&year=2026` | Search across the [20 common countries](shared/search-countries.js), or the `countries` you pass (max 20). Not the full country list. |
| `GET /api/holidays.ics?country=CN&years=2` | Subscribable calendar feed (RFC 5545), refreshed daily by the client. An official regional feed marks calculated dates of the next year as tentative; without any calendar for that year it ends early and says so |
| `GET /api/countries` | Generated dataset coverage, curated short list flagged `popular` |
| `POST /api/holiday-info` | AI-written cultural background (rate limited per IP) |
| `GET /api/geo` | Visitor's country from Cloudflare request metadata |
| `GET /{cc}/{yyyy-mm}` | Edge-rendered, indexable page, e.g. `/jp/2026-05` |
| `GET /sitemap.xml` | Generated over a rolling window of months |

`scope` defaults to `public`. Successful complete public responses can be cached;
errors and degraded results use `no-store`. Read-only APIs support GET/HEAD/OPTIONS.
Years must be four digits within 2015-2035; explicit invalid or oversized country
selections return 400 (holiday batch 12, search 20, ICS 5). Search accepts up to
150 characters; ICS accepts 1-3 years within the dataset range. Unknown API paths
return 404, not the SPA. Omitted country/year defaults and valid regional
selections remain supported.

#### Holiday data (`holidays.js`, `shared/holiday-taxonomy.js`)
- Generated offline from pinned date-holidays rules and reviewed corrections;
  the Worker reads and validates its own ASSETS shards.
- Statutory and extended scope, explicit regional rules, stable subscription
  identities and calculated observances are covered by H1/H2.
- A missing or malformed covered shard is unavailable, never an empty calendar.
  Degraded batches/search are non-cacheable; incomplete subscriptions fail closed.

#### Holiday info (`holiday-info.js`)
- **AI Integration**: Workers AI `AI` binding, GLM-4.7-Flash primary (thinking disabled),
  Llama 3.3 70B fallback. The model is called only
  when the holiday already exists in the dataset for that country and year; the prompt
  uses the dataset's name, not the raw request body
- **Rate limited** per IP and aggregate provider attempts (10 per minute per location),
  plus a soft per-location daily budget. Provider calls have bounded bodies, output
  and deadlines, sanitized diagnostics and short per-provider failure cooldowns.
  Configure provider account quotas/billing controls separately; these edge
  measures are not a global hard spend ceiling.

#### Indexable pages (`pages.js`)
- Server-rendered HTML for "public holidays in *country* in *month*", the query the SPA
  could never answer for a crawler
- Canonical URL, `WebPage` JSON-LD, bounded prev/next month links, and a link into the app
- A rolling sitemap lists canonical, covered country/month URLs within the dataset range.
- The app's query-string state URLs remain shareable but are not independent index pages.
  See [H5 SEO discoverability](docs/H5-seo-discoverability.md).

### Data Flow
1. **One month fetch**: `useMonthHolidays` in `App.jsx` is the only place a month is loaded;
   the calendar, the list and the widgets all read its result
2. **Batched**: the selected countries go out as one request, and each country's year is
   cached separately in memory, `localStorage`, and at the edge
3. **Scoped**: only categories beyond public holidays ask for the extended payload
4. **Enriched on demand**: AI background is fetched when a visitor asks for it, then cached
   for a week in the browser

### Holiday Database
The application provides comprehensive global holiday coverage:
- **Offline-generated data** with reviewed corrections and explicit quality states
- **207 countries/territories**, 2015-2035
- **Cultural significance** and historical context via AI
- **Traditional customs** and celebration methods
- **Color-coded indicators** for easy identification

### Responsive Design
- **Mobile-first approach** ensuring great experience on all devices
- **Flexible grid system** that adapts to screen sizes
- **Touch-friendly interactions** for mobile users
- **Optimized typography** for readability

### Accessibility Features
- **Keyboard navigation** support
- **Screen reader friendly** with proper ARIA labels
- **High contrast** color schemes
- **Focus management** for modal interactions

## 🔧 Customization

### Adding Supported Countries & Observances
Countries come from the pinned generated coverage. To promote a covered country
into the curated list, add its ISO code to `POPULAR_COUNTRY_CODES` in
`worker/countries.js` (and its English name to `COUNTRY_NAMES`). See
`docs/data-quality.md` and `docs/H2-data-accuracy.md` for data governance.
API security and operational acceptance are documented in `docs/H3-api-ai-security.md`.

### Styling Customization
Color, surface and accent tokens live as CSS variables in `src/index.css`.
Tailwind 4 is loaded with `@import "tailwindcss"`; there is no `tailwind.config.js`.

### Component Customization
Each component is modular and can be easily customized:
- Modify component props for different behaviors
- Adjust styling classes for visual changes
- Extend functionality with additional features

## 🩺 Maintenance

A [monthly check](.github/workflows/maintenance.yml) tests the live site, known
vulnerabilities, the age of the holiday database, and whether an authority has
published a calendar that is still missing or calculated here. If something needs a
person it opens one issue, labelled `monthly-check`, and closes it when nothing is left.
Try it with `node dataset/maintenance.mjs`. Sources are listed in
`dataset/config/official-watch.json`; sites that refuse automated access become a yearly
reminder. See [updating date-holidays](docs/H2-engine-updates.md) for the holiday database.

## 📱 Browser Support

- **Chrome** (latest)
- **Firefox** (latest)
- **Safari** (latest)
- **Edge** (latest)
- **Mobile browsers** (iOS Safari, Chrome Mobile)

## 🤝 Contributing

Contributions are welcome! Please feel free to submit a Pull Request. For major changes, please open an issue first to discuss what you would like to change.

### Development Guidelines
1. Follow the existing code style and conventions
2. Add appropriate comments for complex logic
3. Test your changes on multiple screen sizes
4. Ensure accessibility standards are maintained

## 📄 License

This project is open source and available under the [MIT License](LICENSE).

## 🙏 Acknowledgments

- Holiday information sourced from various cultural and historical references
- Icons provided by [Lucide React](https://lucide.dev/)
- Built with [React](https://reactjs.org/) and [Tailwind CSS](https://tailwindcss.com/)
- Developed with [Vite](https://vitejs.dev/) for optimal performance

---

**Celebrate diversity. Explore cultures. Connect globally.** 🌍✨
