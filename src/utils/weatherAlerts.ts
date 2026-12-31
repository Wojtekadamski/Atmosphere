import type { HourlyPoint, Location } from '../types.js';

export interface ImgwWarning {
  id:string;
  event:string;
  degree:1|2|3;
  text:string;
  comment:string;
  office:string;
  probability:number|null;
  validFrom:string;
  validUntil:string;
  publishedAt:string;
}
export interface ImgwWarningsResult {
  status:'available'|'unavailable'|'outsidePoland'|'jurisdictionUnknown';
  countyCode:string|null;
  checkedAt:string|null; // actual time the upstream nationwide list was fetched
  warnings:ImgwWarning[];
  sourceUrl:string;
  warningMap:string;
  attribution:string;
  jurisdictionReason?:'snapshotExpired'|'outsideVerifiedInterior';
  countyBoundary?:{source:string;sourceUrl:string;documentationUrl:string;layerDate:string;retrievedDate:string;reviewDate:string;expiresAt:string;method:string;verifiedCounties:number};
}

export type AlertKind = 'precipitation'|'frost'|'wind';
export type Horizon = 24|48|72;
export interface AlertSettings {
  horizonHours:Horizon;
  precipitation:{enabled:boolean; probabilityThreshold:number; amountThreshold:number};
  frost:{enabled:boolean; temperatureThreshold:number};
  wind:{enabled:boolean; speedThreshold:number};
}

export const ALERT_LIMITS = {
  probability:[10,100] as const,
  amount:[0.1,100] as const,
  temperature:[-30,10] as const,
  speed:[5,200] as const,
};
const DEFAULT_SETTINGS:AlertSettings={
  horizonHours:24,
  precipitation:{enabled:true,probabilityThreshold:70,amountThreshold:5},
  frost:{enabled:true,temperatureThreshold:0},
  wind:{enabled:true,speedThreshold:50},
};
const STORE_KEY='atmosphere_weather_alerts_v1';
const MAX_RULE_LOCATIONS=100;
const KEY_RE=/^-?\d{1,2}\.\d{6},-?\d{1,3}\.\d{6}$/;

type ObjectRecord=Record<string,unknown>;
function object(v:unknown):ObjectRecord {return v!==null&&typeof v==='object'&&!Array.isArray(v)?v as ObjectRecord:{};}
function number(v:unknown,min:number,max:number):number|null {return typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max?v:null;}
function enabled(v:unknown,base:boolean):boolean {return typeof v==='boolean'?v:base;}

export function normalizeAlertSettings(input?:unknown):AlertSettings {
  const root=object(input), precip=object(root.precipitation), frost=object(root.frost), wind=object(root.wind);
  const horizon=root.horizonHours===48||root.horizonHours===72?root.horizonHours:24;
  return {horizonHours:horizon,
    precipitation:{enabled:enabled(precip.enabled,true),
      probabilityThreshold:number(precip.probabilityThreshold,...ALERT_LIMITS.probability)??DEFAULT_SETTINGS.precipitation.probabilityThreshold,
      amountThreshold:number(precip.amountThreshold,...ALERT_LIMITS.amount)??DEFAULT_SETTINGS.precipitation.amountThreshold},
    frost:{enabled:enabled(frost.enabled,true),
      temperatureThreshold:number(frost.temperatureThreshold,...ALERT_LIMITS.temperature)??DEFAULT_SETTINGS.frost.temperatureThreshold},
    wind:{enabled:enabled(wind.enabled,true),
      speedThreshold:number(wind.speedThreshold,...ALERT_LIMITS.speed)??DEFAULT_SETTINGS.wind.speedThreshold}};
}
export function favoriteAlertKey(favorite:Pick<Location,'latitude'|'longitude'>):string {
  return `${favorite.latitude.toFixed(6)},${favorite.longitude.toFixed(6)}`;
}

type AlertStorage=Pick<Storage,'getItem'|'setItem'>;
function readRules(storage:AlertStorage):Map<string,AlertSettings> {
  const result=new Map<string,AlertSettings>();
  try {
    const raw=storage.getItem(STORE_KEY);
    if (!raw || raw.length>250_000) return result;
    for (const [k,v] of Object.entries(object(JSON.parse(raw))).slice(-MAX_RULE_LOCATIONS)) {
      if (KEY_RE.test(k)) result.set(k,normalizeAlertSettings(v));
    }
  } catch {/* corrupted/unavailable storage: defaults, no fabricated rules */}
  return result;
}
export function loadAlertSettings(storage:AlertStorage|undefined,key:string):AlertSettings {
  return storage ? readRules(storage).get(key)??normalizeAlertSettings() : normalizeAlertSettings();
}
export function saveAlertSettings(storage:AlertStorage|undefined,key:string,settings:AlertSettings):boolean {
  if (!storage || !KEY_RE.test(key)) return false;
  try {
    const items=readRules(storage);
    items.delete(key);items.set(key,normalizeAlertSettings(settings));
    while (items.size>MAX_RULE_LOCATIONS) items.delete(items.keys().next().value!);
    storage.setItem(STORE_KEY,JSON.stringify(Object.fromEntries(items)));
    return true;
  } catch {return false;}
}

export interface ForecastAlert {
  kind:AlertKind;
  startAt:string; // precipitation period start, otherwise forecast instant
  endAt:string; // end of precipitation sum interval, otherwise last predicted instant
  hours:number; // number of consecutive forecast samples, not necessarily duration for instant variables
  value:number|null; // max probability, minimum air temp, or max mean wind
  amount:number|null; // maximum hourly precipitation among these samples
  modelCountMin:number; // min number of models supplying the triggering metric(s)
}
export interface AlertCoverage {
  kind:AlertKind;
  status:'disabled'|'unavailable'|'partial'|'complete';
  checkedHours:number;
  expectedHours:number;
  alerts:ForecastAlert[];
}
export interface ForecastAlertResult {
  stale:boolean;
  fetchedAt:string|null;
  horizonHours:Horizon;
  coverage:AlertCoverage[];
}
const HOUR_MS=3600_000;
export const MAX_FORECAST_AGE_MS=3*HOUR_MS; // app data retrieval age, not model initialization time
const KINDS:AlertKind[]=['precipitation','frost','wind'];

function timestamp(value:unknown):number|null {
  if (typeof value !== 'string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) return null;
  const ms=Date.parse(value);
  // Reject JavaScript rollover for impossible calendar days.
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0,19)!==value.slice(0,19)) return null;
  return ms;
}
/** An already-rendered response must stop claiming county validity at the
 * snapshot expiration, even without another network request. Missing or
 * malformed metadata is not evidence that the jurisdiction stays current. */
export function warningBoundaryState(data: Pick<ImgwWarningsResult,'countyBoundary'>, now=Date.now()):'current'|'expired'|'unknown' {
  const expiry=timestamp(data.countyBoundary?.expiresAt);
  if (expiry===null || !Number.isFinite(now)) return 'unknown';
  return now>=expiry?'expired':'current';
}
function metric(value:unknown,count:unknown,min:number,max:number) {
  const n=number(count,1,100), v=number(value,min,max);
  return n!==null&&Number.isInteger(n)&&v!==null?{value:v,count:n}:null;
}
type AlertSample = {at:number;value:number|null;amount:number|null;models:number};
function group(kind:AlertKind,samples:AlertSample[]):ForecastAlert[] {
  const groups:ForecastAlert[]=[];
  let current:ForecastAlert|null=null,last=0;
  for (const sample of samples) {
    if (!current || sample.at-last!==HOUR_MS) {
      current={kind,startAt:new Date(sample.at-(kind==='precipitation'?HOUR_MS:0)).toISOString(),
        endAt:new Date(sample.at).toISOString(),hours:1,value:sample.value,amount:sample.amount,modelCountMin:sample.models};
      groups.push(current);
    } else {
      current.endAt=new Date(sample.at).toISOString();current.hours++;
      if (sample.value!==null) current.value=current.value===null?sample.value:
        kind==='frost'?Math.min(current.value,sample.value):Math.max(current.value,sample.value);
      if (sample.amount!==null) current.amount=current.amount===null?sample.amount:Math.max(current.amount,sample.amount);
      current.modelCountMin=Math.min(current.modelCountMin,sample.models);
    }
    last=sample.at;
  }
  return groups;
}

/** Forecast alerts are personal thresholds on multi-model averages, not
 * official severe-weather warnings or probabilities of model agreement.
 * Open-Meteo precipitation fields describe the PRECEDING hour:
 * https://open-meteo.com/en/docs?hourly=temperature_2m%2Cprecipitation%2Crain%2Cprecipitation_probability
 */
export function evaluateForecastAlerts(hourly:readonly HourlyPoint[],fetchedAt:unknown,settingsInput:AlertSettings,
  now=Date.now()):ForecastAlertResult {
  const settings=normalizeAlertSettings(settingsInput);
  const fetched=timestamp(fetchedAt);
  const stale=fetched===null||fetched>now||now-fetched>MAX_FORECAST_AGE_MS;
  const rows=new Map<number,HourlyPoint>();
  if (!stale && Array.isArray(hourly)) for (const row of hourly) {
    const t=timestamp(row?.time);
    if (t!==null && t>now && t<=now+settings.horizonHours*HOUR_MS && !rows.has(t)) rows.set(t,row);
  }
  const sorted=[...rows.entries()].sort((a,b)=>a[0]-b[0]);
  const coverage=KINDS.map((kind):AlertCoverage=>{
    const active=settings[kind].enabled;
    const base={kind,expectedHours:settings.horizonHours};
    if (!active) return {...base,status:'disabled',checkedHours:0,alerts:[]};
    let checkedHours=0,completeHours=0;
    const samples:AlertSample[]=[];
    for (const [at,row] of sorted) {
      if (kind==='precipitation') {
        const prob=metric(row.averageRainProb,row.modelCounts?.rainProb,0,100);
        const amount=metric(row.averageRainAmount,row.modelCounts?.rainAmount,0,2500);
        if (!prob&&!amount) continue;
        checkedHours++;
        if (prob&&amount) completeHours++;
        const triggers=[prob&&prob.value>=settings.precipitation.probabilityThreshold?prob:null,
          amount&&amount.value>=settings.precipitation.amountThreshold?amount:null].filter(v=>v!==null);
        if (triggers.length) samples.push({at,value:prob?.value??null,amount:amount?.value??null,
          models:Math.min(...triggers.map(v=>v!.count))});
      } else {
        const metricValue=kind==='frost'?metric(row.averageTemp,row.modelCounts?.temperature,-100,70):
          metric(row.averageWindSpeed,row.modelCounts?.wind,0,500);
        if (!metricValue) continue;
        checkedHours++;completeHours++;
        const exceeded=kind==='frost'?metricValue.value<=settings.frost.temperatureThreshold:
          metricValue.value>=settings.wind.speedThreshold;
        if (exceeded) samples.push({at,value:metricValue.value,amount:null,models:metricValue.count});
      }
    }
    const status=checkedHours===0?'unavailable':completeHours<settings.horizonHours?'partial':'complete';
    return {...base,status,checkedHours,alerts:group(kind,samples)};
  });
  return {stale,fetchedAt:fetched===null?null:new Date(fetched).toISOString(),horizonHours:settings.horizonHours,coverage};
}
