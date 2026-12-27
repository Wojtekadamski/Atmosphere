// Server-side only. The project owner must accept MET Norway's terms before enabling access.
// https://api.met.no/doc/TermsOfService
// Data available under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
// https://api.met.no/weatherapi/locationforecast/2.0/documentation
// https://api.met.no/doc/locationforecast/datamodel

export type ExternalForecast = {
  source: 'MET Norway';
  validAt: string;
  fetchedAt: string;
  temperature: number | null;
  humidity: number | null;
  windSpeed: number | null; // km/h
  windDirection: number | null;
  precipitation: number | null; // mm, next_1_hours only
  precipitationPeriod: string | null; // ISO UTC start/end interval
  explanation?: string;
};

type Hour = Omit<ExternalForecast, 'source' | 'fetchedAt' | 'explanation'>;
type ForecastData = { hours: Hour[]; fetchedAt: string; lastModified: string | null };
type CacheEntry = {
  retryAt: number;
  data: ForecastData | null;
  available: boolean;
};
type State = {
  cache: Map<string, CacheEntry>;
  pending: Map<string, Promise<ForecastData | null>>;
  recentRequests: number[];
  blockedUntil: number;
};

const URL_BASE = 'https://api.met.no/weatherapi/locationforecast/2.0/compact';
const USER_AGENT = 'Atmosphere/0.1 https://github.com/Wojtekadamski/Atmosphere';
const HOUR_MS = 60 * 60 * 1000;
// Outside the Nordic region, MET asks clients to wait at least 3 hours between
// identical queries. Apply the longer interval everywhere, including the Nordic
// and Arctic regions; HTTP Expires can extend it further.
const MIN_INTERVAL_MS = 3 * HOUR_MS;
const TIMEOUT_MS = 5000;
const MAX_ENTRIES = 128;
const MAX_CONCURRENT = 4;
const MAX_REQUESTS_PER_SECOND = 10;
const MAX_FORECAST_ROWS = 512;

const states = new WeakMap<typeof fetch, State>();

function stateFor(fetcher: typeof fetch): State {
  let state = states.get(fetcher);
  if (!state) {
    state = { cache: new Map(), pending: new Map(), recentRequests: [], blockedUntil: 0 };
    states.set(fetcher, state);
  }
  return state;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function number(value: unknown, min = -Infinity, max = Infinity): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value : null;
}

function coordinate(value: number): string {
  // Truncate rather than retaining unbounded user-supplied GPS precision.
  // Remove signed zero to give identical coordinates identical cache keys.
  const scaled = Math.abs(value) * 10_000;
  const nearest = Math.round(scaled);
  // Preserve already-precise values such as 0.0003 whose binary product
  // can be 2.9999999999999996; do not round arbitrary extra decimals.
  const digits = Math.abs(scaled - nearest) <= Number.EPSILON * Math.max(1, scaled) * 2
    ? nearest : Math.floor(scaled);
  const truncated = (value < 0 ? -digits : digits) / 10_000;
  return (truncated === 0 ? 0 : truncated).toFixed(4);
}

function parseUtcTime(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function parseHours(body: unknown): Hour[] | null {
  const properties = record(record(body)?.properties);
  const units = record(record(properties?.meta)?.units);
  const rows = properties?.timeseries;
  if (!units || !Array.isArray(rows) || rows.length === 0 || rows.length > MAX_FORECAST_ROWS) return null;
  const hours: Hour[] = [];
  for (const raw of rows) {
    const row = record(raw);
    const time = parseUtcTime(row?.time);
    const data = record(row?.data);
    if (time === null || !data) continue;
    const instant = record(record(data.instant)?.details);
    const nextHour = record(record(data.next_1_hours)?.details);
    const temperature = units.air_temperature === 'celsius' ? number(instant?.air_temperature) : null;
    const humidity = units.relative_humidity === '%' ? number(instant?.relative_humidity, 0, 100) : null;
    const windMs = units.wind_speed === 'm/s' ? number(instant?.wind_speed, 0) : null;
    const windSpeed = windMs === null ? null : number(windMs * 3.6, 0);
    const windDirection = units.wind_from_direction === 'degrees' ? number(instant?.wind_from_direction, 0, 360) : null;
    const precipitation = units.precipitation_amount === 'mm' ? number(nextHour?.precipitation_amount, 0) : null;
    const validAt = new Date(time).toISOString();
    if ([temperature, humidity, windSpeed, windDirection, precipitation].every(value => value === null)) continue;
    hours.push({
      validAt, temperature, humidity, windSpeed, windDirection, precipitation,
      precipitationPeriod: precipitation === null ? null : validAt + '/' + new Date(time + HOUR_MS).toISOString()
    });
  }
  return hours.length ? hours.sort((a, b) => Date.parse(a.validAt) - Date.parse(b.validAt)) : null;
}

function currentForecast(data: ForecastData | null): ExternalForecast | null {
  if (!data) return null;
  const now = Date.now();
  // Only a forecast for the current UTC hour. Do not select tomorrow's first
  // forecast, silently use an old timestamp, or interpolate between rows.
  let selected: Hour | undefined;
  for (let i = data.hours.length - 1; i >= 0; i--) {
    const hour = data.hours[i];
    const time = Date.parse(hour.validAt);
    if (time <= now && now - time < HOUR_MS) {
      selected = hour;
      break;
    }
  }
  return selected ? {
    ...selected,
    source: 'MET Norway',
    fetchedAt: data.fetchedAt,
    explanation: 'Locationforecast is a forecast, not an observation. Outside the Nordic and Arctic forecast areas MET Norway uses ECMWF; model information may therefore overlap with other providers. Wind speed converted from m/s to km/h. Precipitation is for the hour starting at validAt.'
  } : null;
}

function retryAt(headers: Headers, now: number): number {
  const expires = Date.parse(headers.get('Expires') ?? '');
  const control = headers.get('Cache-Control') ?? '';
  const maxAge = /(?:^|,)\s*max-age\s*=\s*"?([0-9]+)"?\s*(?:$|,)/i.exec(control);
  const age = Number(headers.get('Age') ?? 0);
  const remaining = maxAge && Number.isFinite(age) && age >= 0
    ? Math.max(0, Number(maxAge[1]) - age) * 1000 : 0;
  return Math.max(now + MIN_INTERVAL_MS,
    Number.isFinite(expires) ? expires : 0,
    Number.isFinite(remaining) ? now + remaining : 0);
}

function retryAfter(headers: Headers, now: number): number {
  const value = headers.get('Retry-After');
  if (value === null) return now + 5 * 60_000;
  const time = /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value);
  return Number.isFinite(time) && time > now ? time : now + 5 * 60_000;
}

function lastModified(headers: Headers): string | null {
  const value = headers.get('Last-Modified');
  return value && Number.isFinite(Date.parse(value)) ? value : null;
}

type Attempt = { result: ForecastData | null; entry: CacheEntry; blockUntil?: number };

async function download(
  fetcher: typeof fetch, url: string, previous: CacheEntry | undefined, signal: AbortSignal,
  onCacheHeaders: (retry: number, noStore: boolean) => void
): Promise<Attempt> {
  const headers: Record<string, string> = {
    'User-Agent': USER_AGENT,
    'Accept': 'application/json',
    'Accept-Encoding': 'gzip, deflate'
  };
  if (previous?.data?.lastModified) headers['If-Modified-Since'] = previous.data.lastModified;
  // Native server-side fetch. Do not send cache-bypass headers to the provider.
  const response = await fetcher(url, { headers, signal, redirect: 'follow' });
  const now = Date.now();
  const nextRetry = retryAt(response.headers, now);
  const noStore = /(?:^|,)\s*no-store\s*(?:$|,)/i.test(response.headers.get('Cache-Control') ?? '');
  onCacheHeaders(nextRetry, noStore);
  if (response.status === 304 && previous?.data) {
    const data = previous.data;
    const updated = { ...data, lastModified: lastModified(response.headers) ?? data.lastModified };
    return { result: updated, entry: { retryAt: nextRetry, data: noStore ? null : updated, available: !noStore } };
  }
  // 203 signals a deprecated service. Prefer a clear unavailable value over
  // silently depending on a product that may stop working shortly.
  if (!response.ok || response.status === 203) {
    if (response.status === 203) console.warn('MET Norway Locationforecast returned 203 (deprecated API)');
    const blockUntil = response.status === 429 ? retryAfter(response.headers, now) : undefined;
    return {
      result: null,
      blockUntil,
      entry: { retryAt: Math.max(nextRetry, blockUntil ?? 0), data: noStore ? null : previous?.data ?? null, available: false }
    };
  }
  let hours: Hour[] | null = null;
  try { hours = parseHours(await response.json()); } catch { /* malformed or truncated response */ }
  if (!hours) {
    return { result: null, entry: { retryAt: nextRetry, data: noStore ? null : previous?.data ?? null, available: false } };
  }
  const data = { hours, fetchedAt: new Date(Date.now()).toISOString(), lastModified: lastModified(response.headers) };
  return { result: data, entry: { retryAt: nextRetry, data: noStore ? null : data, available: !noStore } };
}

async function attempt(
  fetcher: typeof fetch, url: string, previous: CacheEntry | undefined
): Promise<Attempt> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let receivedRetry = 0;
  let receivedNoStore = false;
  try {
    return await Promise.race([
      download(fetcher, url, previous, controller.signal, (retry, noStore) => {
        receivedRetry = retry;
        receivedNoStore = noStore;
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error('MET Norway request timed out'));
        }, TIMEOUT_MS);
      })
    ]);
  } catch {
    // Network, timeout, malformed JSON and other failures are not fabricated
    // values. Retain the throttle and any prior validator, but don't serve stale data.
    return { result: null, entry: { retryAt: Math.max(Date.now() + MIN_INTERVAL_MS, receivedRetry),
      data: receivedNoStore ? null : previous?.data ?? null, available: false } };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Fetch a separate MET Norway current-hour forecast. Call server-side only
 * after the owner has read and accepted the provider's terms. A per-process
 * bounded cache and request coalescing avoid duplicate requests; large
 * deployments must additionally enforce the provider's total rate limit.
 */
export async function getMetNorwayForecast(
  lat: number, lon: number, fetcher: typeof fetch = fetch
): Promise<ExternalForecast | null> {
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) return null;
  const state = stateFor(fetcher);
  const query = 'lat=' + coordinate(lat) + '&lon=' + coordinate(lon);
  const existing = state.cache.get(query);
  const pending = state.pending.get(query);
  if (pending) return currentForecast(await pending);
  const now = Date.now();
  if (existing && existing.retryAt > now) return existing.available ? currentForecast(existing.data) : null;
  if (now < state.blockedUntil || state.pending.size >= MAX_CONCURRENT) return null;

  // Reserve capacity for a request before starting it. Do not evict an
  // entry whose minimum retry time has not elapsed; doing so could cause
  // forbidden duplicate requests if the same location is requested again.
  if (!existing && state.cache.size + state.pending.size >= MAX_ENTRIES) {
    const evictable = Array.from(state.cache.entries()).find(([key, value]) => value.retryAt <= now && !state.pending.has(key));
    if (!evictable) return null;
    state.cache.delete(evictable[0]);
  }
  state.recentRequests = state.recentRequests.filter(time => now - time < 1000);
  if (state.recentRequests.length >= MAX_REQUESTS_PER_SECOND) return null;
  state.recentRequests.push(now);

  const request = attempt(fetcher, URL_BASE + '?' + query, existing).then(outcome => {
    state.cache.set(query, outcome.entry);
    if (outcome.blockUntil) state.blockedUntil = Math.max(state.blockedUntil, outcome.blockUntil);
    return outcome.result;
  }).finally(() => state.pending.delete(query));
  state.pending.set(query, request);
  return currentForecast(await request);
}

