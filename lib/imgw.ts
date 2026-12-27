/** Independent observations from the official IMGW-PIB station feed (not model forecasts).
 * Sources: https://danepubliczne.imgw.pl/apiinfo (endpoint and attribution),
 * https://imgw.pl/edukacja/slowniki-hydrologiczno-meteorologiczne/ (UTC in IMGW databases),
 * https://obserwator.imgw.pl/2024/02/19/pod-wiatr/ (station wind in m/s).
 * Optional future warning-jurisdiction lookup uses the official PRG county polygons, https://ogcapi.geoportal.gov.pl/res/ims/maps/PRG/apiFeatures/collections/GranicaPowiatu?f=html.
 * Never send the exact requested location to IMGW or PRG: station feed is nationwide,
 * and the optional PRG utility receives only a 0.1-degree tile bbox. Station
 * observations only use the nationwide feed and true station distance.
 */
export const IMGW_ATTRIBUTION = 'Źródłem pochodzenia danych jest Instytut Meteorologii i Gospodarki Wodnej – Państwowy Instytut Badawczy. Dane Instytutu Meteorologii i Gospodarki Wodnej – Państwowego Instytutu Badawczego zostały przetworzone.';
export const IMGW_WARNING_MAP = 'https://meteo.imgw.pl/';
export const IMGW_SOURCE_URL = 'https://danepubliczne.imgw.pl/apiinfo';
export const IMGW_STATIONS_URL = 'https://danepubliczne.imgw.pl/api/data/meteo/';
const COUNTY_URL = 'https://ogcapi.geoportal.gov.pl/res/ims/maps/PRG/apiFeatures/collections/GranicaPowiatu/items';
const MAX_DISTANCE_KM = 50;
const MAX_AGE_MS = 2 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 7000;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const MAX_COUNTY_FEATURES = 24;
const MAX_CACHED_TILES = 8;

export type ObservationField = 'temperature' | 'humidity' | 'windSpeed' | 'windDirection' | 'precipitation';
export interface Observation {
  source: 'IMGW';
  station: string;
  latitude: number;
  longitude: number;
  distanceKm: number;
  /** Most recent timestamp among the returned fields (UTC). Each field has its own timestamp. */
  observedAt: string;
  temperature: number | null;
  humidity: number | null;
  /** Average measured wind speed, converted from m/s to km/h. */
  windSpeed: number | null;
  windDirection: number | null;
  /** 10-minute observed accumulation, millimetres, not the forecast or hourly total. */
  precipitation: number | null;
  precipitationPeriod?: string;
  fieldObservedAt?: Partial<Record<ObservationField, string>>;
}

type JsonObject = Record<string, unknown>;
const object = (value: unknown): JsonObject | null => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null;

function number(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value.trim()))) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

/** IMGW databases use UTC. Reject impossible calendar dates instead of JS normalization. */
function parseObservationTime(value: unknown, now: number): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) return null;
  const iso = value.replace(' ', 'T') + '.000Z';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== iso || ms > now || now - ms > MAX_AGE_MS) return null;
  return iso;
}

function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * rad / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))));
}

async function getJson(url: string, fetcher: typeof fetch): Promise<unknown> {
  const abort = new AbortController();
  let timeout: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => { abort.abort(); reject(new Error('IMGW/PRG request timed out')); }, REQUEST_TIMEOUT_MS);
  });
  const work = async () => {
    const response = await fetcher(url, { signal: abort.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`IMGW/PRG request failed (HTTP ${response.status})`);
    if (Number(response.headers.get('content-length')) > MAX_RESPONSE_BYTES) throw new Error('IMGW/PRG response too large');
    // Bound the bytes before JSON parsing, even if Content-Length is missing/compressed.
    if (!response.body) throw new Error('Empty IMGW/PRG response');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let body = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_RESPONSE_BYTES) {
          abort.abort();
          throw new Error('IMGW/PRG response too large');
        }
        body += decoder.decode(value, { stream: true });
      }
      body += decoder.decode();
      return JSON.parse(body) as unknown;
    } finally { reader.releaseLock(); }
  };
  try { return await Promise.race([work(), deadline]); }
  finally { clearTimeout(timeout!); }
}

type Cached<T> = { until: number; promise: Promise<T> };
type CountyPolygon = number[][][];
type County = { code: string; polygons: CountyPolygon[] };
type Cache = { stations?: Cached<JsonObject[]>; counties: Map<string, Cached<County[]>> };
const caches = new WeakMap<typeof fetch, Cache>();
function cacheFor(fetcher: typeof fetch): Cache {
  let state = caches.get(fetcher);
  if (!state) { state = { counties: new Map() }; caches.set(fetcher, state); }
  return state;
}

function stations(fetcher: typeof fetch): Promise<JsonObject[]> {
  const cache = cacheFor(fetcher);
  if (cache.stations && cache.stations.until > Date.now()) return cache.stations.promise;
  const promise = getJson(IMGW_STATIONS_URL, fetcher).then(data => {
    if (!Array.isArray(data) || data.length > 2000) throw new Error('Unexpected IMGW stations feed');
    return data.map(object).filter((row): row is JsonObject => row !== null);
  }).catch(error => { if (cache.stations?.promise === promise) delete cache.stations; throw error; });
  cache.stations = { until: Date.now() + 2 * 60_000, promise };
  return promise;
}

function readCounty(data: unknown): County | null {
  const row = object(data);
  const props = object(row?.properties);
  const geometry = object(row?.geometry);
  if (typeof props?.kod !== 'string' || !/^\d{4}$/.test(props.kod) || !geometry) return null;
  const raw = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : null;
  if (!Array.isArray(raw) || !raw.length) return null;
  const valid = raw.every(poly => Array.isArray(poly) && poly.length && poly.every(ring =>
    Array.isArray(ring) && ring.length >= 4 && ring.every(point => Array.isArray(point) && point.length >= 2 &&
      typeof point[0] === 'number' && typeof point[1] === 'number' &&
      Number.isFinite(point[0]) && Number.isFinite(point[1]) && Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90) &&
      ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]));
  return valid ? { code: props.kod, polygons: raw as CountyPolygon[] } : null;
}

function counties(lat: number, lon: number, fetcher: typeof fetch): Promise<County[]> {
  // Coarse tile avoids transmitting a precise position, but the eventual
  // membership check below uses the original coordinate, not the tile centre.
  const tileLat = Math.floor(lat * 10) / 10;
  const tileLon = Math.floor(lon * 10) / 10;
  const bbox = [tileLon, tileLat, tileLon + 0.1, tileLat + 0.1].map(n => n.toFixed(1)).join(',');
  const cache = cacheFor(fetcher).counties;
  const existing = cache.get(bbox);
  if (existing && existing.until > Date.now()) {
    cache.delete(bbox); cache.set(bbox, existing);
    return existing.promise;
  }
  cache.delete(bbox);
  const query = new URLSearchParams({ bbox, limit: String(MAX_COUNTY_FEATURES), f: 'json' });
  const promise = getJson(COUNTY_URL + '?' + query, fetcher).then(data => {
    const collection = object(data);
    const rows = collection?.features;
    if (collection?.type !== 'FeatureCollection' || !Array.isArray(rows) || rows.length > MAX_COUNTY_FEATURES ||
      collection.numberMatched !== rows.length || collection.numberReturned !== rows.length) throw new Error('Incomplete PRG polygons');
    const parsed = rows.map(readCounty);
    if (parsed.some(row => row === null)) throw new Error('Invalid PRG polygon');
    return parsed as County[];
  }).catch(error => { if (cache.get(bbox)?.promise === promise) cache.delete(bbox); throw error; });
  while (cache.size >= MAX_CACHED_TILES) cache.delete(cache.keys().next().value!);
  cache.set(bbox, { until: Date.now() + 24 * 60 * 60_000, promise });
  return promise;
}

/** 1 = strictly inside a ring, 0 = outside, -1 = on boundary (ambiguous). */
function ringContains(ring: number[][], x: number, y: number): number {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length - 1; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    const dx = xj - xi, dy = yj - yi;
    const lengthSq = dx * dx + dy * dy;
    if (lengthSq > 0) {
      const t = ((x - xi) * dx + (y - yi) * dy) / lengthSq;
      if (t >= 0 && t <= 1 && Math.hypot(x - (xi + t * dx), y - (yi + t * dy)) < 1e-10) return -1;
    }
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside ? 1 : 0;
}

function polygonContains(polygon: CountyPolygon, x: number, y: number): number {
  const outer = ringContains(polygon[0], x, y);
  if (outer !== 1) return outer;
  for (const hole of polygon.slice(1)) {
    const state = ringContains(hole, x, y);
    if (state < 0) return -1;
    if (state === 1) return 0;
  }
  return 1;
}

/** Return a geographically verified PRG county code, not a nearest town's code.
 * No result abroad, on an ambiguous border, or on upstream errors.
 */
export async function getPolishCountyCode(lat: number, lon: number, fetcher: typeof fetch = fetch): Promise<string | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < 49 || lat > 55 || lon < 14 || lon > 24.3) return null;
  try {
    const found = new Set<string>();
    for (const county of await counties(lat, lon, fetcher)) {
      for (const polygon of county.polygons) {
        const result = polygonContains(polygon, lon, lat);
        if (result === -1) return null;
        if (result === 1) found.add(county.code);
      }
    }
    return found.size === 1 ? [...found][0] : null;
  } catch { return null; }
}

function observation(row: JsonObject, lat: number, lon: number, now: number): Observation | null {
  if (typeof row.kod_stacji !== 'string' || !/^\d{9}$/.test(row.kod_stacji) ||
      typeof row.nazwa_stacji !== 'string' || !row.nazwa_stacji.trim() || row.nazwa_stacji.length > 120) return null;
  const latitude = number(row.lat, 49, 55);
  const longitude = number(row.lon, 14, 24.3);
  if (latitude === null || longitude === null) return null;
  const distanceKm = haversine(lat, lon, latitude, longitude);
  if (distanceKm > MAX_DISTANCE_KM) return null;
  const fieldObservedAt: NonNullable<Observation['fieldObservedAt']> = {};
  function read(field: ObservationField, key: string, min: number, max: number): number | null {
    const val = number(row[key], min, max);
    const time = parseObservationTime(row[key + '_data'], now);
    if (val === null || time === null) return null;
    fieldObservedAt[field] = time;
    return val;
  }
  const temperature = read('temperature', 'temperatura_powietrza', -100, 70);
  const humidity = read('humidity', 'wilgotnosc_wzgledna', 0, 100);
  // Avoid selecting an otherwise closer precipitation-only station when
  // the user wants independent temperature and humidity observations.
  if (temperature === null && humidity === null) return null;
  const windMs = read('windSpeed', 'wiatr_srednia_predkosc', 0, 150);
  const windSpeed = windMs === null ? null : windMs * 3.6;
  const windDirection = read('windDirection', 'wiatr_kierunek', 0, 360);
  const precipitation = read('precipitation', 'opad_10min', 0, 500);
  const observedAt = Object.values(fieldObservedAt).sort().at(-1)!;
  return { source: 'IMGW', station: row.nazwa_stacji.trim(), latitude, longitude,
    distanceKm, observedAt, temperature, humidity, windSpeed, windDirection, precipitation,
    ...(precipitation !== null ? { precipitationPeriod: '10 min' } : {}), fieldObservedAt };
}

/** Nearest available Polish station, at most 50 km away; can be useful just
 * across an international border. No administrative lookup is necessary for
 * distance-based station observations, and no warning jurisdiction is inferred.
 * Never infer a missing reading or blend measurements from different stations.
 */
export async function getImgwObservation(lat: number, lon: number, fetcher: typeof fetch = fetch): Promise<Observation | null> {
  // A generous rectangular prefilter avoids downloading a nationwide feed
  // for distant locations. The exact great-circle distance is still mandatory.
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < 48.5 || lat > 55.5 || lon < 13.2 || lon > 25.1) return null;
  try {
    const rows = await stations(fetcher);
    const now = Date.now();
    let best: Observation | null = null;
    for (const row of rows) {
      const candidate = observation(row, lat, lon, now);
      if (candidate && (best === null || candidate.distanceKm < best.distanceKm)) best = candidate;
    }
    return best;
  } catch (error) {
    console.warn('IMGW station feed unavailable:', error instanceof Error ? error.message : 'Unexpected upstream error');
    return null;
  }
}

