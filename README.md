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

- Vercel: import the repository, use the Vite preset, Node.js 22, `npm ci`, `npm run build:web`, output `dist`. The `api/` directory contains the three serverless endpoints; `vercel.json` declares these settings.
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

Historical forecast verification against observations, validated calibration/weights and optional weather maps, then persistent caching/history if traffic warrants it. Do not mix model agreement with accuracy.
