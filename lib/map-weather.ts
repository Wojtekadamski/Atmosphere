/** Weather map data is either original radar frames or explicit model grid points.
 * No image/forecast synthesis, fabricated coverage, or nearest-frame substitution. */
export const RADAR_DOCS = 'https://www.rainviewer.com/api/weather-maps-api.html';
export const RADAR_TERMS = 'https://www.rainviewer.com/api.html';
export const RADAR_TRANSITION = 'https://www.rainviewer.com/api/transition-faq.html';
export const RADAR_LIVE_MAP = 'https://www.rainviewer.com/';
export const RADAR_METADATA = 'https://api.rainviewer.com/public/weather-maps.json';
export const RADAR_HOST = 'https://tilecache.rainviewer.com';
export const MODEL_DOCS = 'https://open-meteo.com/en/docs';
export const MAX_RADAR_TILE_REQUESTS = 90; // 100/IP/min upstream cap: leave headroom for metadata etc.
export type RadarFrame = { time: number; path: string }; // epoch seconds, generated frame time (not sensor time)
export type RadarTimeline = { generated: number; frames: RadarFrame[] };
export type MapCoordinate = { latitude: number; longitude: number };
export type ModelHour = { time: number; cloudCover: number | null; windSpeed: number | null; windDirection: number | null };
export type ModelPoint = MapCoordinate & { hourly: ModelHour[] };
export type MapForecast = { model: 'DWD ICON', fetchedAt: string, times: number[], points: ModelPoint[] };
const obj = (x: unknown): Record<string, unknown> | null => (x !== null && typeof x === 'object' && !Array.isArray(x)) ? x as Record<string, unknown> : null;
const within = (value: unknown, min: number, max: number): number | null => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null;
const safeEpoch = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0 && x < 4_102_444_800;
const validRadarPath = (x: unknown): x is string => typeof x === 'string' && /^\/v2\/radar\/[A-Za-z0-9_-]{1,64}$/.test(x);

export function parseRadarTimeline(input: unknown, nowMs = Date.now()): RadarTimeline | null {
  const metadata = obj(input), radar = obj(metadata?.radar);
  if (metadata?.host !== RADAR_HOST || !safeEpoch(metadata.generated) || !Array.isArray(radar?.past) || radar.past.length > 32) return null;
  const now = nowMs / 1000;
  if (metadata.generated > now + 120 || now - metadata.generated > 45 * 60) return null;
  const unique = new Map<number, RadarFrame>();
  for (const raw of radar.past) {
    const frame = obj(raw);
    if (!safeEpoch(frame?.time) || !validRadarPath(frame?.path) || frame.time > Math.min(metadata.generated + 120, now + 120) || metadata.generated - frame.time > 3 * 3600) continue;
    if (!unique.has(frame.time)) unique.set(frame.time, { time: frame.time, path: frame.path });
  }
  const frames = [...unique.values()].sort((a,b) => a.time - b.time).slice(-13);
  if (!frames.length || now - frames[frames.length-1].time > 45*60) return null;
  return { generated: metadata.generated, frames };
}

export function radarTileTemplate(path: string): string {
  if (!validRadarPath(path)) throw new Error('Invalid RainViewer radar frame');
  // 512px tile; only supported Universal Blue palette #2. Smooth OFF and no distinct snow palette.
  return `${RADAR_HOST}${path}/512/{z}/{x}/{y}/2/0_0.png`;
}
export const radarCoverageTemplate = `${RADAR_HOST}/v2/coverage/0/512/{z}/{x}/{y}/0/0_0.png`;

/** A conservative per-page/local rolling budget. Never bypass it through a proxy. */
export class RadarRequestBudget {
  private requests: number[] = [];
  reserve(now = Date.now()): boolean {
    this.requests = this.requests.filter(time => now >= time && now - time < 60_000);
    if (this.requests.length >= MAX_RADAR_TILE_REQUESTS) return false;
    this.requests.push(now);
    return true;
  }
}

export function coarseGrid(points: readonly MapCoordinate[]): MapCoordinate[] {
  const unique = new Map<string, MapCoordinate>();
  for (const p of points.slice(0,9)) {
    if (!Number.isFinite(p.latitude) || !Number.isFinite(p.longitude) || Math.abs(p.latitude)>85.1) continue;
    const latitude = Math.max(-85, Math.min(85, Math.round(p.latitude * 10) / 10));
    const longitude = Math.round((((p.longitude + 180) % 360 + 360) % 360 - 180) * 10) / 10;
    const normalized = longitude === 180 ? -180 : longitude;
    unique.set(`${latitude.toFixed(1)},${normalized.toFixed(1)}`, { latitude, longitude: normalized });
  }
  return [...unique.values()].sort((a,b) => a.latitude-b.latitude || a.longitude-b.longitude);
}

export function gridQuery(points: readonly MapCoordinate[]) {
  const grid = coarseGrid(points);
  return new URLSearchParams({lat:grid.map(p=>p.latitude.toFixed(1)).join(','),lon:grid.map(p=>p.longitude.toFixed(1)).join(',')});
}

/** Parse actual reported grid-cell coordinates and synchronized UTC time arrays.
 * Missing weather values remain null; an invalid source/units response fails closed. */
export function parseMapForecast(input: unknown, nowMs = Date.now()): MapForecast | null {
  const rows = Array.isArray(input) ? input : [input];
  if (!rows.length || rows.length > 9) return null;
  const points = new Map<string,ModelPoint>();
  const times = new Set<number>();
  for (const row of rows) {
    const entry = obj(row), hourly = obj(entry?.hourly), units = obj(entry?.hourly_units);
    const latitude = within(entry?.latitude,-90,90), longitude = within(entry?.longitude,-180,180);
    if (latitude === null || longitude === null || entry?.utc_offset_seconds !== 0 || !hourly || units?.time !== 'unixtime' ||
      units.cloud_cover !== '%' || units.wind_speed_10m !== 'km/h' || units.wind_direction_10m !== '°') continue;
    const t = hourly.time;
    if (!Array.isArray(t) || !t.length || t.length>25 || t.some((v,i)=>!safeEpoch(v) || (i>0 && v<=t[i-1]))) continue;
    const clouds = Array.isArray(hourly.cloud_cover) ? hourly.cloud_cover : [];
    const speeds = Array.isArray(hourly.wind_speed_10m) ? hourly.wind_speed_10m : [];
    const directions = Array.isArray(hourly.wind_direction_10m) ? hourly.wind_direction_10m : [];
    const samples: ModelHour[] = [];
    t.forEach((time,i)=>{
      if (time*1000 < nowMs-2*3600_000 || time*1000>nowMs+26*3600_000) return;
      const cloudCover = within(clouds[i],0,100), windSpeed=within(speeds[i],0,500);
      const windDirection = windSpeed===0 ? null : within(directions[i],0,360);
      if (cloudCover===null && windSpeed===null && windDirection===null) return;
      samples.push({time,cloudCover,windSpeed,windDirection});
      times.add(time);
    });
    if(samples.length) points.set(`${latitude},${longitude}`,{latitude,longitude,hourly:samples});
  }
  if(!points.size || !times.size) return null;
  return {model:'DWD ICON',fetchedAt:new Date(nowMs).toISOString(),times:[...times].sort((a,b)=>a-b),points:[...points.values()]};
}
