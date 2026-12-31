# Atmosphere — Multi-model weather aggregator

Weather dashboard in React, TypeScript, Vite and Tailwind, with forecast comparisons, charts, city search, GPS coordinates, favorites, and EN/PL support. Express and Vercel share the same forecast engine in `lib/`.

## Run locally

Requires Node.js 22 and npm.

```bash
npm ci
npm run dev
```

Open http://localhost:3000. No API key is needed for non-commercial use under Open-Meteo's current terms and limits. Optional `PORT` environment variable.

```bash
npm run lint
npm test
npm run build
npm start
```

## Deployment

- Vercel: import the repository, use the Vite preset, Node.js 22, `npm ci`, `npm run build:web`, output `dist`. The `api/` directory contains the four serverless endpoints; `vercel.json` declares these settings.
- Standard Node host: `npm ci`, `npm run build`, `npm start`; binds to `0.0.0.0:$PORT`. The private server bundle goes to `server-dist/`, not the public Vite directory.
- Preview a feature branch before promoting to main. GitHub Actions verifies install, strict null type checking, tests and both builds.

## Data quality and methodology

- Only explicit model values from [Open-Meteo Forecast API](https://open-meteo.com/en/docs) are used. Missing/null values are **unavailable**, not zero, and no synthetic weather is generated. The seven global model series and optional [MET Nordic](https://open-meteo.com/en/docs/metno-api) regional model are identified separately. MET Nordic is queried in its potential Nordic coverage region and only returned numeric fields are used; unsupported regions/horizons stay unavailable.
- The Best Match series supplies weather codes, but is not counted as an independent model.
- Each hourly metric averages available compatible model values with equal weight. The model count varies by metric and hour. Precipitation probability (%) and amount (mm of precipitation including snow water equivalent) are distinct. Agreement is the observed temperature spread; it is **not** a calibrated probability of a correct forecast. Models may share ensemble inputs.
- Median handles both odd/even sample counts; wind direction uses circular mean and is unavailable for calm/ambiguous directions. Apparent temperature comes from the API.
- Timestamps are absolute UTC; labels/days use the returned IANA timezone. Daily temperature range derives from hourly consensus; the daily rain indicator is the maximum hourly precipitation probability, not the probability of rain at any time during the day.
- Current conditions are the forecast for the current hour, not a local sensor observation. Data fetch time is shown. Forecasts are not suitable as a sole source for hazardous-weather decisions.
- The server has a bounded 5-minute in-memory cache and concurrent request deduplication (instance-local on Vercel; no permanent storage). GPS and user-specific labels are not put in a shared CDN cache. City search uses Open-Meteo geocoding; GPS selects coordinates without inventing a city name. The weather endpoint resolves the timezone.
- Data attribution: Open-Meteo and underlying national weather services. See [API pricing and use conditions](https://open-meteo.com/en/pricing) before commercial/public high-traffic deployment.

## Development priorities

The initial device-local model evaluation and maps are implemented. Next priorities: long-running consented collection and comparable sample cohorts, validated calibration/weights, global request budgets and optional background alerts. Do not mix model agreement with accuracy.

See the [native update and weather notification roadmap](docs/notifications-and-updates.md) for the next Android, Windows and PWA stages.


## Independent observations and external forecast

`GET /api/observations?lat=51.11&lon=17.03` returns the nearest recent IMGW (Poland, up to 50 km) and NOAA METAR station (worldwide, up to 100 km), each timestamped, plus optional MET Norway forecast comparison. A station may be distant or report at a different time: values are **not** included in model averages and the difference to the current-hour forecast is not a calibration score. Missing or older observations are unavailable; IMGW fields may have distinct timestamps. NOAA relative humidity is calculated from reported temperature/dew point when both are available. See [IMGW API and attribution](https://danepubliczne.imgw.pl/apiinfo), [NOAA METAR](https://aviationweather.gov/data/api/), and [Geoportal official county boundaries (optional future warning-jurisdiction utility)](https://ogcapi.geoportal.gov.pl/res/ims/maps/PRG/apiFeatures/collections/GranicaPowiatu?f=html). Distance-based observations do not depend on administrative-boundary services; nearby Polish stations may be returned just across a border. Official IMGW warnings are checked separately in the Alerts view against a verified, time-limited PRG county snapshot. An unknown county, an expired snapshot, or an unavailable feed is never reported as an all-clear. The official warning map remains linked; see [weather alerts](docs/weather-alerts.md).

**MET Norway direct service remains disabled by default.** The owner must personally read and accept [Terms of Service](https://api.met.no/doc/TermsOfService) before setting `MET_NORWAY_ENABLED=true` in the Vercel project's environment variables or local process (see [FAQ](https://api.met.no/doc/FAQ)). It is displayed as an external forecast, not an independent extra ensemble member; model provenance may overlap ECMWF. Attribution: [MET Norway Locationforecast](https://api.met.no/weatherapi/locationforecast/2.0/documentation), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); converted units and selected valid forecast hour. For serverless scaling the in-process cache and rate limits are not global; add centralized cache/throttling before substantial public traffic.

The client uses a version-independent REST API, which can later power Android/iOS applications. Test six viewport sizes with `npx playwright install chromium` and `npm run test:responsive` after building.

## Install on iPhone / iPad (no Apple developer subscription)

Open the [production site](https://atmosphere-smoky.vercel.app) in Safari,
select Share → Add to Home Screen, enable Open as Web App if offered, then Add.
The icon opens Atmosphere in a standalone window. The site also displays an
installation guide at the bottom of the dashboard. No App Store account or fee
is required. See [Apple's instructions](https://support.apple.com/guide/iphone/iphea86e5236/ios).

The application shell and icons are cached by a build-versioned service worker.
Weather, search and GPS API responses are never saved in that cache. Live
forecasts still require internet; the app tells you when it is offline.
Favorites and preferences remain local to the browser or installed web app.
Close and reopen the installed app to pick up a newly deployed shell.
The CI also runs iPhone-sized layout checks in WebKit. For local checks, run
`npx playwright install webkit` and `npx playwright test --config=playwright.webkit.config.ts`.

## Android app (APK)

The native Android Studio project is in [`android/`](android/). It loads the same production Atmosphere interface in a restricted HTTPS WebView, with Android location permission and native retry UI. See [Android setup and APK download instructions](docs/android.md), including test APKs through [GitHub Actions](https://github.com/Wojtekadamski/Atmosphere/actions/workflows/android.yml) and permanent release signing without a paid developer account.


## Application views and personalization

The home Forecast tab stays compact (hourly and seven-day outlook by default).
Use Map for weather visualization, Alerts for personal thresholds and official
Polish warnings, Analysis for model accuracy, station observations and detailed
weather metrics, and Settings for theme, units, language, favorite city order,
startup favorite and dashboard cards. Preferences stay on the device.

- [Forecast accuracy and CSV](docs/accuracy.md): explicit opt-in, records only
  forecasts retrieved before their validity time and matches later actual
  observations when the app is used or refreshed. Device-local limited retention;
  not unattended server collection or a model-accuracy claim from small samples.
- [Weather map](docs/weather-map.md): real, opt-in RainViewer past radar, and
  bounded DWD ICON point forecasts for cloud cover and wind. Not satellite
  imagery or a synthesized continuous wind field; provider terms/limits apply.
- [Weather alerts](docs/weather-alerts.md): selected favorite forecast thresholds
  and official IMGW county warnings; not background push or safety guarantees.
- [Advanced model metrics](docs/advanced-weather.md): dew point, sea-level
  pressure, UV, visibility and gusts with actual contributing model counts.

## Android home-screen widgets (1.3.0)

Install the signed APK, long-press the home screen and add the Atmosphere
small, medium or large widget. Select a city independently for each widget; its forecast is refreshed about hourly subject to the
Android scheduler and can be manually refreshed. The widget shows the valid
forecast hour, fetch time and stale status; no background GPS. See
[widget setup and limitations](docs/widget.md).

## Windows notification-area companion

Atmosphere Windows is a native portable x64 app: live forecast temperature
near the clock, a compact six-hour forecast on click, manual city selection,
units and optional startup. No installer or separate .NET runtime is required.
See [Windows download, setup and build instructions](docs/windows.md).
