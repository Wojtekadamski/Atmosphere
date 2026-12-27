/**
 * Actual station observations, never forecast-model output.
 * NOAA Aviation Weather Center: https://aviationweather.gov/data/api/
 * Schema: https://aviationweather.gov/data/schema/openapi.yaml
 *
 * This module is intended for the server only (AWC does not support CORS).
 */
export interface Observation {
  source: 'NOAA METAR';
  station: string;
  latitude: number;
  longitude: number;
  /** Great-circle distance from the requested location to the station. */
  distanceKm: number;
  /** Observation time, not the time the report was received by the API. */
  observedAt: string;
  temperature: number | null;
  humidity: number | null;
  /** Relative humidity is calculated from reported air temperature and dewpoint. */
  humidityDerived: boolean;
  windSpeed: number | null; // km/h
  windDirection: number | null; // degrees; null for variable/calm/missing
  precipitation?: number | null; // mm
  precipitationPeriod?: '1h';
}

export const MAX_STATION_DISTANCE_KM = 100;
export const MAX_OBSERVATION_AGE_MS = 2 * 60 * 60 * 1000;
const EARTH_RADIUS_KM = 6371;
const CACHE_TTL_MS = 5 * 60 * 1000;
const FAILURE_TTL_MS = 60 * 1000;
const TIMEOUT_MS = 4000;
const MAX_CACHE_ENTRIES = 128;
// Deliberately below the AWC limit of 100 requests per minute. Per process.
const MAX_REQUESTS_PER_MINUTE = 60;
const MAX_IN_FLIGHT = 8;
const RESPONSE_LIMIT = 400;

const ENDPOINT = 'https://aviationweather.gov/api/data/metar';
type Report = Omit<Observation, 'distanceKm'> & { timeMs: number };
type Box = [south: number, west: number, north: number, east: number];
type CacheEntry = { expiresAt: number; reports: Report[] };
type ClientState = {
  cache: Map<string, CacheEntry>;
  pending: Map<string, Promise<Report[]>>;
  requestTimes: number[];
  blockedUntil: number;
  inFlight: number;
};
// Tests and clients with injected fetchers do not contaminate the real client cache.
const clients = new WeakMap<typeof fetch, ClientState>();

function clientState(fetcher: typeof fetch): ClientState {
  let state = clients.get(fetcher);
  if (!state) {
    state = { cache: new Map(), pending: new Map(), requestTimes: [], blockedUntil: 0, inFlight: 0 };
    clients.set(fetcher, state);
  }
  return state;
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function inRange(value: unknown, min: number, max: number): number | null {
  const n = finite(value);
  return n !== null && n >= min && n <= max ? n : null;
}

function radians(degrees: number): number {
  return degrees * Math.PI / 180;
}

function degrees(radian: number): number {
  return radian * 180 / Math.PI;
}

function distanceKm(lat: number, lon: number, stationLat: number, stationLon: number): number {
  const dLat = radians(stationLat - lat);
  const dLon = radians(stationLon - lon);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(lat)) * Math.cos(radians(stationLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(Math.max(0, Math.min(1, a))));
}

function tile(lat: number, lon: number): { key: string; boxes: Box[] } {
  // Quarter-degree centers share requests for nearby searches. The greatest
  // center-to-location error is under 20 km, so a 125 km query cap covers
  // the complete 100 km search circle for every point in the tile.
  const centerLat = Math.round(lat * 4) / 4;
  const roundedLon = Math.round(lon * 4) / 4;
  const centerLon = roundedLon === 180 ? -180 : roundedLon;
  const key = `${centerLat}:${centerLon}`;
  const angular = 125 / EARTH_RADIUS_KM;
  const deltaLat = degrees(angular);
  const south = Math.max(-90, Math.floor((centerLat - deltaLat) * 1000) / 1000);
  const north = Math.min(90, Math.ceil((centerLat + deltaLat) * 1000) / 1000);
  // A spherical cap reaching a pole spans all longitudes.
  if (south === -90 || north === 90) return { key, boxes: [[south, -180, north, 180]] };
  const deltaLon = degrees(Math.asin(Math.min(1, Math.sin(angular) / Math.cos(radians(centerLat)))));
  // NOAA permits at most three decimals. Round outward, never shrink the box.
  const west = Math.floor((centerLon - deltaLon) * 1000) / 1000;
  const east = Math.ceil((centerLon + deltaLon) * 1000) / 1000;
  if (west < -180) return { key, boxes: [[south, west + 360, north, 180], [south, -180, north, east]] };
  if (east > 180) return { key, boxes: [[south, west, north, 180], [south, -180, north, east - 360]] };
  return { key, boxes: [[south, west, north, east]] };
}

function fresh(timeMs: number, now: number): boolean {
  return Number.isFinite(timeMs) && timeMs > 0 && timeMs <= now && now - timeMs <= MAX_OBSERVATION_AGE_MS;
}

function relativeHumidity(temp: number | null, dewpoint: number | null): number | null {
  if (temp === null || dewpoint === null || dewpoint > temp) return null;
  // NOAA NWS vapor pressure formula, with identical 6.11 factors cancelled:
  // https://www.weather.gov/media/epz/wxcalc/vaporPressure.pdf
  const exponent = (t: number) => 7.5 * t / (237.3 + t);
  const humidity = 100 * 10 ** (exponent(dewpoint) - exponent(temp));
  return Number.isFinite(humidity) && humidity >= 0 && humidity <= 100 ? Math.round(humidity) : null;
}

function parseReport(raw: unknown, now: number): Report | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const station = typeof row.icaoId === 'string' && /^[A-Z0-9]{4}$/.test(row.icaoId) ? row.icaoId : null;
  const latitude = inRange(row.lat, -90, 90);
  const longitude = inRange(row.lon, -180, 180);
  const obsTime = finite(row.obsTime);
  // AWC documents obsTime as integer UNIX seconds. Do not substitute reportTime or receiptTime.
  const timeMs = obsTime !== null && Number.isSafeInteger(obsTime) ? obsTime * 1000 : NaN;
  if (station === null || latitude === null || longitude === null || !fresh(timeMs, now)) return null;

  const temperature = inRange(row.temp, -100, 70);
  const dewpoint = inRange(row.dewp, -100, 70);
  const humidity = relativeHumidity(temperature, dewpoint);
  const knots = inRange(row.wspd, 0, 400);
  const windSpeed = knots === null ? null : Math.round(knots * 1.852 * 100) / 100;
  const windDirection = knots === 0 ? null : inRange(row.wdir, 0, 360);
  // Only NOAA's explicit previous-hour precipitation total is used, never a
  // probability or an inference from present-weather codes like RA.
  const inches = inRange(row.precip, 0, 100);
  const mm = inches !== null ? inches * 25.4 : NaN;
  const precipitation = Number.isFinite(mm) ? Math.round(mm * 1000) / 1000 : null;
  if (temperature === null && humidity === null && windSpeed === null && windDirection === null && precipitation === null) return null;
  return {
    source: 'NOAA METAR', station, latitude, longitude, timeMs,
    observedAt: new Date(timeMs).toISOString(),
    temperature, humidity, humidityDerived: humidity !== null,
    windSpeed, windDirection, precipitation,
    ...(precipitation !== null ? { precipitationPeriod: '1h' as const } : {}),
  };
}

function retryDelay(response: Response, now: number): number {
  const value = response.headers.get('Retry-After');
  if (value) {
    const seconds = Number(value);
    if (Number.isFinite(seconds)) return Math.max(FAILURE_TTL_MS, seconds * 1000);
    const date = Date.parse(value);
    if (Number.isFinite(date)) return Math.max(FAILURE_TTL_MS, date - now);
  }
  return FAILURE_TTL_MS;
}

async function requestBox(box: Box, fetcher: typeof fetch, state: ClientState): Promise<Report[]> {
  const now = Date.now();
  state.requestTimes = state.requestTimes.filter(t => t > now - 60_000);
  if (now < state.blockedUntil || state.requestTimes.length >= MAX_REQUESTS_PER_MINUTE ||
      state.inFlight >= MAX_IN_FLIGHT) throw new Error('METAR request budget unavailable');
  state.requestTimes.push(now);
  state.inFlight++;
  const params = new URLSearchParams({
    bbox: box.map(n => n.toFixed(3)).join(','),
    format: 'json',
    hours: '2',
  });
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('METAR request timed out'));
    }, TIMEOUT_MS);
  });
  const request = async () => {
    const response = await fetcher(`${ENDPOINT}?${params}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'AtmosphereWeather/1.0' },
      signal: controller.signal,
    });
    if (response.status === 204) return [];
    if (response.status === 429 || response.status === 403) {
      state.blockedUntil = Math.max(state.blockedUntil, Date.now() + retryDelay(response, Date.now()));
      throw new Error('METAR service throttled');
    }
    if (!response.ok) throw new Error('METAR service unavailable');
    const data: unknown = await response.json();
    // At the documented result limit the response may be incomplete, so do not
    // claim a nearest station based on potentially truncated results.
    if (!Array.isArray(data) || data.length >= RESPONSE_LIMIT) throw new Error('Invalid/incomplete METAR data');
    const reports: Report[] = [];
    const received = Date.now();
    for (const raw of data) {
      const report = parseReport(raw, received);
      if (report) reports.push(report);
    }
    return reports;
  };
  try {
    return await Promise.race([request(), deadline]);
  } finally {
    clearTimeout(timer!);
    state.inFlight--;
  }
}

function remember(state: ClientState, key: string, value: CacheEntry): void {
  for (const [k, item] of state.cache) {
    if (item.expiresAt <= Date.now()) state.cache.delete(k);
  }
  state.cache.delete(key);
  if (state.cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = state.cache.keys().next().value;
    if (oldest !== undefined) state.cache.delete(oldest);
  }
  state.cache.set(key, value);
}

async function reportsForTile(lat: number, lon: number, fetcher: typeof fetch): Promise<Report[]> {
  const state = clientState(fetcher);
  const { key, boxes } = tile(lat, lon);
  const cached = state.cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.reports;
  const pending = state.pending.get(key);
  if (pending) return pending;
  // Prevent a flood of unique coordinates creating an unbounded pending map.
  if (state.pending.size >= MAX_IN_FLIGHT) return [];
  const task = (async () => {
    try {
      // Dateline searches need both geographic halves. If either fails, we
      // cannot reliably determine the nearest station.
      const reports = (await Promise.all(boxes.map(box => requestBox(box, fetcher, state)))).flat();
      remember(state, key, { expiresAt: Date.now() + CACHE_TTL_MS, reports });
      return reports;
    } catch {
      remember(state, key, { expiresAt: Date.now() + FAILURE_TTL_MS, reports: [] });
      return [];
    }
  })();
  state.pending.set(key, task);
  try {
    return await task;
  } finally {
    state.pending.delete(key);
  }
}

/**
 * Returns the nearest usable observation (METAR or SPECI) at most 100 km and
 * two hours away in distance and age, or null when the source has none.
 * Units are °C, %, km/h, degrees, and optionally mm over the explicit last hour.
 */
export async function getMetarObservation(
  lat: number, lon: number, fetcher: typeof fetch = fetch,
): Promise<Observation | null> {
  if (inRange(lat, -90, 90) === null || inRange(lon, -180, 180) === null) return null;
  const reports = await reportsForTile(lat, lon, fetcher);
  const now = Date.now();
  const latest = new Map<string, Report>();
  for (const report of reports) {
    if (!fresh(report.timeMs, now)) continue;
    const previous = latest.get(report.station);
    if (!previous || report.timeMs > previous.timeMs) latest.set(report.station, report);
  }
  let nearest: Report | null = null;
  let bestDistance = Infinity;
  for (const report of latest.values()) {
    const distance = distanceKm(lat, lon, report.latitude, report.longitude);
    if (distance > MAX_STATION_DISTANCE_KM) continue;
    if (distance < bestDistance || (distance === bestDistance && nearest && (
      report.timeMs > nearest.timeMs ||
      (report.timeMs === nearest.timeMs && report.station < nearest.station)
    ))) {
      nearest = report;
      bestDistance = distance;
    }
  }
  if (!nearest) return null;
  const { timeMs: _time, ...observation } = nearest;
  return { ...observation, distanceKm: Math.round(bestDistance * 10) / 10 };
}

