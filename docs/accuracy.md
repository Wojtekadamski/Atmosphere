# Historical forecast verification / Historia trafności prognoz

## Current free, local implementation

- **Opt-in for each exact selected location.** The explicit button enables recording only for those coordinates, not future GPS positions or every favorite. The module sends no history data and makes no network requests. It reuses weather and observation responses that Atmosphere already receives. Local storage holds the location name/coordinates and finite forecast/measurement values only after consent. It can be paused or deleted per location, or cleared entirely. Browser storage is independent per device/profile/origin, so clearing site data loses the history. It is not a permanent scientific archive.
- At most **3 opted-in locations, 1,200 forecast cases globally, 30 days of past valid times**, plus a hard 1,000,000-character serialized cap (to avoid consuming the usual browser quota). Expired/oldest valid times are removed on launch or use, never chosen by their model error. If quota access fails or the stored data are invalid, no invented history is shown. Multiple tabs are best effort; a later mutation reads the current storage before writing, but this is not a transactional shared database.
- No collection while the web/PWA app is closed, no historical reconstruction, no retrospective model scores from a single current forecast. Collection needs an actual successful forecast response and a *later* successful observation response (regular app use or refresh). Missing observations/failed requests are normal and are not filled. Export CSV to preserve matched rows before browser retention removes them.

## Forecast capture and temporal integrity

A **case** is one location, valid timestamp and retrieval lead band. From the existing weather API we copy only actual finite per-model values for temperature, humidity and wind speed. We never use the consensus, fill missing values, or add the separate MET Norway service. The Nordic Open-Meteo regional model is eligible only when it actually returned the field.

- Record UTC forecast valid time, server `fetchedAt` (retrieval provenance, not model initialization), and client capture time, when a non-aborted response arrives. Capture only future valid times from 1 to 72 hours after that client time and reject invalid/future server retrieval timestamps.
- Fixed lead bands: **1–<6 h, 6–<24 h, 24–72 h** measured from client capture, not a meteorological initialization. First captured response per case wins and missing model values in that snapshot stay missing. A later update never alters the old case. A target may occur in multiple lead bands; these are analyzed independently because they are not independent samples.
- When a user has opted in, recording happens at successful forecast retrieval rather than opening the history view. Observations must have occurred after both the saved data retrieval and capture time.

## Observations and metrics

- Use the existing independent IMGW and NOAA Aviation Weather Center METAR station feeds. Recheck source identity, actual great-circle distance (maximum **25 km**), finite variable values and observation age (no future observation and no more than 2 hours old when received).
- Use the **field-specific timestamp** for IMGW (never substitute the newest timestamp from a different field). For METAR the report's actual `observedAt` is the timestamp if no field-specific timestamp is provided. It is not the report delivery time.
- Compare only observations within **±15 minutes** of the forecast's actual UTC valid time. A report may match different lead bands but not multiple targets within one band. For a case, source and field, choose the closest observation time, then closest station, regardless of prediction error; repeated reports do not inflate sample count. Changing stations does not pool their scores.
- Station data can differ from conditions at the requested forecast point, e.g. due to height, local climate, different wind averaging, and model-grid resolution. METAR humidity is calculated from dewpoint and temperature, not a direct humidity measurement.
- Separate station/source, field and lead band. For each model calculate **N**, MAE = mean(`abs(forecast−observed)`), bias = mean(`forecast−observed`), RMSE = sqrt(mean(`(forecast−observed)^2`)). Positive bias means overprediction. For temperature errors use °C, humidity percentage points, wind km/h; screen display units do not change statistics.
- Missing fields or model values produce no pair, never zero error. Show exact model-specific N, with **<20 pairs explicitly preliminary**. No ranking is shown, even at larger sample sizes, because different models may have different matched cases. Fair comparisons would additionally need paired evaluation on the same station, target, lead, field and observation set and uncertainty estimation across independent weather episodes.
- Precipitation is intentionally omitted: IMGW accumulation is 10 min, METAR may be 1 h, and a forecast quantity's period must be aligned exactly before comparing. Wind direction needs a circular metric and calm/variable-wind treatment. Neither is silently treated as a scalar accuracy score.

CSV exports only stored matched model/observation pairs, station identifier and public station coordinates, distance, UTC timestamps, lead band/hours, values, units and signed error. It includes the explicitly selected location name but not its exact coordinates. Spreadsheet-sensitive text is escaped.

## Future option: unattended server-side collector (design only)

For genuine long-term, reproducible evaluation with the app closed, separate **opt-in public station study** from personal GPS locations. An operator could choose a small public set of station coordinates (from official station catalogs) rather than upload user GPS. A centrally scheduled collector would:

1. At a fixed, documented cadence within provider limits, retrieve forecast outputs with issue/run timestamps if available. Persist immutable forecast snapshots keyed by provider, model/run, site and valid timestamp. Existing API `fetchedAt` alone is not model issue time; label horizons accordingly when true run time is unavailable.
2. Collect observations in a separate append-only stream, with per-variable timestamps, units/accumulation periods, quality flags and provenance. Retain the original receipt time and distinguish corrections from originally observed values; use an explicit revision policy independent of errors.
3. Match using the same fixed site, source, variable, time tolerance and pre-declared lead bands. Persist pair IDs for deduplication. Never use reanalysis as contemporaneous observation or historical model outputs as if they were issued before events without documented provenance.
4. Calculate paired metrics using common target sets and minimum coverage; group by station/lead, choose robust seasonal evaluation and uncertainty intervals that respect temporal autocorrelation. Provide counts and coverage. Align precipitation accumulations before scoring.
5. Apply global provider rate limits, central cache, retry/backoff, provenance/attribution, privacy/retention, storage/run quotas, monitoring, and an operator-controlled off switch. MET Norway remains separately gated until its terms are accepted and is not an extra model in the ensemble.

This is a proposal, not an installed background job. A durable scheduler/database and approved provider usage would be required. Do not promise zero cost or continuous collection without deciding quotas, runtime and storage limits; the present browser-only version is free to operate and does not provision accounts.

## Attribution and references

- [Open-Meteo weather forecast API](https://open-meteo.com/en/docs) – model forecast fields and provenance.
- [IMGW public data API](https://danepubliczne.imgw.pl/apiinfo) – Źródłem pochodzenia danych jest Instytut Meteorologii i Gospodarki Wodnej – Państwowy Instytut Badawczy. Dane Instytutu Meteorologii i Gospodarki Wodnej – Państwowego Instytutu Badawczego zostały przetworzone.
- [NOAA Aviation Weather Center data API](https://aviationweather.gov/data/api/) – METAR station observations, processed and matched with forecasts.
