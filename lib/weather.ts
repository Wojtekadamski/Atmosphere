import type { AdvancedMetricKey, AdvancedProviderData, AdvancedWeatherMetrics, CurrentConditions, DailyPoint, HourlyPoint, Location, ProviderHourData, ProviderId, WeatherAggregatedData } from '../src/types.js';
import { ApiError, coordinates, fetchJson, stringParam, TtlCache, type Query } from './http.js';

export const MODELS = {
  ecmwf: 'ecmwf_ifs025', gfs: 'gfs_seamless', ukmo: 'ukmo_seamless',
  icon: 'icon_seamless', gem: 'gem_seamless', jma: 'jma_seamless',
  meteofrance: 'meteofrance_seamless', metno: 'metno_nordic',
} as const satisfies Record<ProviderId, string>;
export const PROVIDER_IDS = Object.keys(MODELS) as ProviderId[];
const GLOBAL_MODELS = PROVIDER_IDS.filter(id => id !== 'metno').map(id => MODELS[id]);
// Open-Meteo hourly field definitions: https://open-meteo.com/en/docs
// Every explicit model is queried in the existing bounded forecast request. Missing
// values stay null; additional metrics never fall back to the automatic best_match.
const ADVANCED_FIELDS = {
  dewPoint: { field: 'dew_point_2m', min: -120, max: 100, decimals: 1 },
  pressureMsl: { field: 'pressure_msl', min: 100, max: 1500, decimals: 1 },
  uvIndex: { field: 'uv_index', min: 0, max: 50, decimals: 1 },
  visibility: { field: 'visibility', min: 0, max: 1_000_000, decimals: 0 },
  windGusts: { field: 'wind_gusts_10m', min: 0, max: 500, decimals: 1 },
} as const satisfies Record<AdvancedMetricKey,{field:string;min:number;max:number;decimals:number}>;
const ADVANCED_KEYS = Object.keys(ADVANCED_FIELDS) as AdvancedMetricKey[];
const FIELDS = ['temperature_2m','apparent_temperature','precipitation_probability','precipitation','relative_humidity_2m','wind_speed_10m','wind_direction_10m','weather_code',
  ...Object.values(ADVANCED_FIELDS).map(definition=>definition.field)];
type Raw = { timezone?: unknown; hourly?: Record<string, unknown> };

const finite = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null;
const within = (value: unknown, min: number, max: number): number | null => {
  const n = finite(value); return n !== null && n >= min && n <= max ? n : null;
};
const rounded = (x: number, decimals = 1) => Math.round(x * 10 ** decimals) / 10 ** decimals;
const values = (xs: (number | null)[]) => xs.filter((x): x is number => x !== null && Number.isFinite(x));
export function mean(xs: (number | null)[], decimals = 1): number | null {
  const v = values(xs); return v.length ? rounded(v.reduce((a,b) => a+b, 0) / v.length, decimals) : null;
}
export function median(xs: (number | null)[]): number | null {
  const v = values(xs).sort((a,b) => a-b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return rounded(v.length % 2 ? v[mid] : (v[mid-1] + v[mid])/2);
}
const min = (xs: (number | null)[]) => {const v=values(xs);return v.length ? Math.min(...v) : null;};
const max = (xs: (number | null)[]) => {const v=values(xs);return v.length ? Math.max(...v) : null;};
export function circularMean(xs: (number | null)[]): number | null {
  const v = values(xs);
  if (!v.length) return null;
  const sin = v.reduce((sum,d) => sum + Math.sin(d * Math.PI / 180), 0);
  const cos = v.reduce((sum,d) => sum + Math.cos(d * Math.PI / 180), 0);
  if (Math.hypot(sin,cos) / v.length < 0.05) return null;
  return ((Math.round(Math.atan2(sin,cos) * 180/Math.PI) % 360) + 360) % 360;
}

function series(raw: Raw, field: string, model?: string): unknown[] {
  const value = raw.hourly?.[model ? `${field}_${model}` : field];
  return Array.isArray(value) ? value : [];
}
function epochTimes(raw: Raw): number[] {
  const t = series(raw,'time');
  if (!t.length || t.length > 200 || t.some(x => typeof x !== 'number' || !Number.isSafeInteger(x))) throw new ApiError(502,'Invalid forecast timestamps');
  const times = t as number[];
  if (times.some((x,i) => i > 0 && x <= times[i-1])) throw new ApiError(502,'Invalid forecast order');
  return times;
}
function provider(raw: Raw, index: number, model?: string): ProviderHourData {
  const get = (field: string) => series(raw,field,model)[index];
  return {
    temp: within(get('temperature_2m'),-100,100),
    feelsLike: within(get('apparent_temperature'),-120,120),
    rainProb: within(get('precipitation_probability'),0,100),
    rainAmount: within(get('precipitation'),0,1000),
    humidity: within(get('relative_humidity_2m'),0,100),
    windSpeed: within(get('wind_speed_10m'),0,500),
    windDirection: within(get('wind_direction_10m'),0,360),
    advanced: Object.fromEntries(ADVANCED_KEYS.map(key=>{
      const definition=ADVANCED_FIELDS[key];
      return [key,within(get(definition.field),definition.min,definition.max)];
    })) as AdvancedProviderData,
  };
}
const missing = (): ProviderHourData => ({temp:null,feelsLike:null,rainProb:null,rainAmount:null,humidity:null,windSpeed:null,windDirection:null,
  advanced:Object.fromEntries(ADVANCED_KEYS.map(key=>[key,null])) as AdvancedProviderData});

function advancedMetrics(providers:Record<ProviderId,ProviderHourData>):AdvancedWeatherMetrics {
  return Object.fromEntries(ADVANCED_KEYS.map(key=>{
    const contributors = PROVIDER_IDS.filter(id=>finite(providers[id].advanced?.[key]) !== null);
    const metricValues = contributors.map(id=>providers[id].advanced?.[key] ?? null);
    return [key,{
      mean:mean(metricValues,ADVANCED_FIELDS[key].decimals),
      min:min(metricValues), max:max(metricValues),
      count:contributors.length, models:contributors,
    }];
  })) as AdvancedWeatherMetrics;
}

function localParts(epoch: number, timezone: string) {
  const date = new Date(epoch*1000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23', weekday:'short',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p=>p.type===type)?.value || '';
  const localDate = `${part('year')}-${part('month')}-${part('day')}`;
  const displayTime = `${part('hour')}:${part('minute')}`;
  return { localDate, displayTime, hour:Number(part('hour')), dayName:part('weekday'), formattedDate:`${localDate} ${displayTime}` };
}
function weatherCode(value: unknown): number|null {
  const code = within(value,0,99); return code !== null && Number.isInteger(code) ? code : null;
}
function validZone(zone: unknown): string {
  if (typeof zone !== 'string') throw new ApiError(502,'Missing forecast timezone');
  try { new Intl.DateTimeFormat('en',{timeZone:zone}).format(); return zone; }
  catch { throw new ApiError(502,'Invalid forecast timezone'); }
}

export function aggregateForecast(raw: Raw, regional?: Raw, fetchedAt = new Date().toISOString()) {
  const timezone = validZone(raw.timezone);
  const times = epochTimes(raw);
  let regionIndex = new Map<number,number>();
  if (regional) {
    try { regionIndex = new Map(epochTimes(regional).map((epoch,index)=>[epoch,index])); }
    catch { regional = undefined; }
  }
  const hourly: HourlyPoint[] = times.map((epoch,i) => {
    const providers = {} as Record<ProviderId,ProviderHourData>;
    for (const id of PROVIDER_IDS) {
      if (id === 'metno') {
        const index = regionIndex.get(epoch);
        providers[id] = regional && index !== undefined ? provider(regional,index) : missing();
      } else providers[id] = provider(raw,i,MODELS[id]);
    }
    const rows = Object.values(providers);
    const field = (key: Exclude<keyof ProviderHourData,'advanced'>) => rows.map(p=>p[key]);
    const temperatures = field('temp');
    return {
      time: new Date(epoch*1000).toISOString(), ...localParts(epoch,timezone), providers,
      averageTemp: mean(temperatures), medianTemp: median(temperatures), minTemp: min(temperatures), maxTemp: max(temperatures),
      averageRainProb: mean(field('rainProb'),0), averageRainAmount: mean(field('rainAmount')), maxRainProb: max(field('rainProb')),
      averageHumidity: mean(field('humidity'),0), averageFeelsLike: mean(field('feelsLike')),
      averageWindSpeed: mean(field('windSpeed')), averageWindDirection: circularMean(rows.map(p=>p.windSpeed !== null && p.windSpeed > 0 ? p.windDirection : null)),
      modelCounts: { temperature: values(temperatures).length, rainProb: values(field('rainProb')).length, rainAmount: values(field('rainAmount')).length, wind: values(field('windSpeed')).length },
      weatherCode: weatherCode(series(raw,'weather_code','best_match')[i]),
      advanced: advancedMetrics(providers),
    };
  });
  if (!hourly.some(h=>h.modelCounts.temperature > 0)) throw new ApiError(502,'No valid model temperatures returned');
  return { timezone, hourly, daily: dailyForecast(hourly), fetchedAt };
}

export function dailyForecast(hourly: HourlyPoint[]): DailyPoint[] {
  const groups = new Map<string,HourlyPoint[]>();
  for (const h of hourly) {
    const rows = groups.get(h.localDate) || []; rows.push(h); groups.set(h.localDate,rows);
  }
  return Array.from(groups, ([date,rows]) => {
    const providers = {} as DailyPoint['providers'];
    for (const id of PROVIDER_IDS) {
      const t = rows.map(r=>r.providers[id].temp);
      const rain = rows.map(r=>r.providers[id].rainProb);
      providers[id] = { highTemp: max(t), lowTemp: min(t), rainProb: max(rain), hours: values(t).length };
    }
    return {
      date, dayOfWeek: new Intl.DateTimeFormat('en',{timeZone:'UTC',weekday:'long'}).format(new Date(date+'T12:00:00Z')),
      highTemp: max(rows.map(r=>r.averageTemp)), lowTemp: min(rows.map(r=>r.averageTemp)),
      rainProb: max(rows.map(r=>r.averageRainProb)), weatherCode: max(rows.map(r=>r.weatherCode)), providers,
    };
  });
}
export function currentForecast(hourly: HourlyPoint[], now = Date.now()): CurrentConditions {
  // Forecast for the currently valid hour, not a sensor observation. Do not select tomorrow's
  // forecast merely because present data is missing.
  const row = hourly.find(h=>Date.parse(h.time)<=now && now<Date.parse(h.time)+3_600_000);
  if (!row) throw new ApiError(502,'No forecast for current hour');
  const providerTemps = Object.fromEntries(PROVIDER_IDS.map(id=>[id,row.providers[id].temp])) as CurrentConditions['providerTemps'];
  const spreadDeg = row.modelCounts.temperature >= 2 && row.maxTemp !== null && row.minTemp !== null ? rounded(row.maxTemp-row.minTemp) : null;
  return { time:row.time, localTime:row.formattedDate, temp:row.averageTemp, feelsLike:row.averageFeelsLike, rainProb:row.averageRainProb,
    humidity:row.averageHumidity, windSpeed:row.averageWindSpeed, windDirection:row.averageWindDirection,
    weatherCode:row.weatherCode, providerTemps, spreadDeg, modelCounts:row.modelCounts, advanced:row.advanced };
}

function forecastUrl(latitude:number,longitude:number,models:string,days:number) {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({latitude:String(latitude),longitude:String(longitude),hourly:FIELDS.join(','),
    timezone:'auto',timeformat:'unixtime',forecast_days:String(days),models}).toString();
  return url;
}
const weatherCache = new TtlCache<ReturnType<typeof aggregateForecast>>(5*60_000,128);
export async function fetchForecast(query: Query): Promise<WeatherAggregatedData> {
  const {latitude,longitude} = coordinates(query);
  const locationName = stringParam(query,'name') || 'Selected location';
  const region = stringParam(query,'region'), country = stringParam(query,'country');
  const countryCode = stringParam(query,'countryCode',2).toUpperCase();
  // Only select the regional Nordic model in a broad potential coverage envelope.
  // Out-of-coverage API errors are isolated; all its values remain null.
  const nordic = latitude >= 54 && latitude <= 72 && longitude >= 3 && longitude <= 32;
  const key = `${latitude.toFixed(4)}:${longitude.toFixed(4)}`;
  const data = await weatherCache.get(key,async () => {
    const primary = fetchJson(forecastUrl(latitude,longitude,[...GLOBAL_MODELS,'best_match'].join(','),7)) as Promise<Raw>;
    const regional = nordic ? (fetchJson(forecastUrl(latitude,longitude,MODELS.metno,3)) as Promise<Raw>).catch(()=>undefined) : Promise.resolve(undefined);
    const [global,local] = await Promise.all([primary,regional]);
    return aggregateForecast(global,local);
  });
  const location:Location = {id:`${latitude}-${longitude}`,name:locationName,region,country,countryCode,latitude,longitude,timezone:data.timezone};
  const current = currentForecast(data.hourly);
  const today = current.localTime.slice(0,10);
  return {location,current,hourly:data.hourly,daily:data.daily.filter(day=>day.date>=today),fetchedAt:data.fetchedAt};
}

export type WidgetForecastHour = Pick<HourlyPoint, 'time'|'displayTime'|'averageTemp'|'weatherCode'|'averageRainProb'|'averageWindSpeed'>;
export type ForecastSummary = Pick<WeatherAggregatedData, 'location'|'current'|'fetchedAt'> & {nextHours:WidgetForecastHour[]};
/**
 * Native widgets need the current valid-hour forecast, not seven days of
 * model arrays. Project the same bounded/cached forecast, with identical
 * validation and time semantics, instead of creating another upstream query.
 */
export async function fetchForecastResponse(
  query: Query, load: (query: Query)=>Promise<WeatherAggregatedData> = fetchForecast
): Promise<WeatherAggregatedData | ForecastSummary> {
  const summary = stringParam(query,'summary',1);
  if (summary !== '' && summary !== '1') throw new ApiError(400,'Invalid summary');
  const data = await load(query);
  if (summary === '1') {
    const currentTime = Date.parse(data.current.time);
    const nextHours: WidgetForecastHour[] = data.hourly
      .filter(hour => Date.parse(hour.time) > currentTime)
      .sort((a,b) => Date.parse(a.time)-Date.parse(b.time))
      .slice(0,6)
      .map(({time,displayTime,averageTemp,weatherCode,averageRainProb,averageWindSpeed}) => ({time,displayTime,averageTemp,weatherCode,averageRainProb,averageWindSpeed}));
    return { location:data.location, current:data.current, fetchedAt:data.fetchedAt, nextHours };
  }
  return data;
}
