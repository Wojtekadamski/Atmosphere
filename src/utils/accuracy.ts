import type { Location, ProviderId, StationObservation, WeatherAggregatedData } from '../types';

export const ACCURACY_KEY = 'atmosphere_accuracy_v1';
export const ACCURACY_MODELS: ProviderId[] = ['ecmwf', 'gfs', 'ukmo', 'icon', 'gem', 'jma', 'metno', 'meteofrance'];
export const ACCURACY_FIELDS = ['temperature', 'humidity', 'windSpeed'] as const;
export type AccuracyField = typeof ACCURACY_FIELDS[number];
export const ACCURACY_BANDS = ['1-<6h', '6-<24h', '24-72h'] as const;
export type AccuracyBand = typeof ACCURACY_BANDS[number];
export type AccuracySource = StationObservation['source'];
const HOUR = 3_600_000;
export const ACCURACY_DISTANCE_KM = 25;
export const ACCURACY_TOLERANCE_MS = 15 * 60_000;
export const ACCURACY_RETENTION_MS = 30 * 24 * HOUR;
export const ACCURACY_MAX_LOCATIONS = 3;
export const ACCURACY_MAX_CASES = 1200;
export const ACCURACY_MAX_STORAGE_CHARS = 1_000_000;
export const ACCURACY_MIN_N = 20;
type FieldValues = Partial<Record<AccuracyField, number>>;
type ForecastModels = Partial<Record<ProviderId, FieldValues>>;
export interface AccuracyMatch {
  source: AccuracySource;
  station: string;
  stationLat: number;
  stationLon: number;
  distanceKm: number;
  field: AccuracyField;
  observedAt: number;
  receivedAt: number;
  value: number;
  humidityDerived: boolean;
}
export interface AccuracyCase {
  validAt: number;
  capturedAt: number;
  forecastFetchedAt: number;
  band: AccuracyBand;
  forecast: ForecastModels;
  matches: AccuracyMatch[];
}
export interface AccuracyLocation {
  key: string;
  name: string;
  latitude: number;
  longitude: number;
  enabled: boolean;
  cases: AccuracyCase[];
}
export interface AccuracyStore { version: 1; locations: AccuracyLocation[] }
export const emptyAccuracyStore = (): AccuracyStore => ({version:1, locations:[]});
type Position = Pick<Location, 'latitude'|'longitude'>;
type SelectedLocation = Pick<Location, 'latitude'|'longitude'|'name'>;

function finite(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value); }
function range(value: unknown, min: number, max: number): value is number { return finite(value) && value >= min && value <= max; }
function validPosition(p: Position): boolean { return range(p.latitude,-90,90) && range(p.longitude,-180,180); }
/** Exact coordinates, not a city name or a drifting GPS grid. Persist only after location-specific consent. */
export function accuracyLocationKey(location: Position): string | null {
  return validPosition(location) ? location.latitude + ',' + location.longitude : null;
}
function exactLocation(a: Position, b: Position): boolean {
  const ka=accuracyLocationKey(a);
  return ka !== null && ka === accuracyLocationKey(b);
}
function epoch(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(value)) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return null;
  const canonical = value.replace(/(?:\.(\d{1,3}))?Z$/, (_, fraction?:string) => '.' + (fraction ?? '').padEnd(3,'0') + 'Z');
  return new Date(time).toISOString() === canonical ? time : null;
}
function validEpoch(value: unknown): value is number { return range(value, 0, 8.64e15) && Number.isSafeInteger(value); }
function valueFor(field: AccuracyField, value: unknown, observation = false): number | null {
  if (field==='temperature') return range(value,-100,100) ? value : null;
  if (field==='humidity') return range(value,0,100) ? value : null;
  return range(value,0,observation ? 1000 : 500) ? value : null;
}
export function leadBand(validAt: number, capturedAt: number): AccuracyBand | null {
  const lead = (validAt-capturedAt)/HOUR;
  return lead >= 1 && lead < 6 ? '1-<6h' : lead >= 6 && lead < 24 ? '6-<24h' : lead >= 24 && lead <= 72 ? '24-72h' : null;
}
function caseKey(c: Pick<AccuracyCase, 'validAt'|'band'>): string {return c.validAt + ':' + c.band;}
function matchKey(m: Pick<AccuracyMatch,'source'|'field'>): string {return m.source + ':' + m.field;}
function distanceKm(a: Position, b: Position): number {
  const radians = Math.PI/180;
  const dLat = (b.latitude-a.latitude)*radians;
  const dLon = (b.longitude-a.longitude)*radians;
  const q = Math.sin(dLat/2)**2 + Math.cos(a.latitude*radians)*Math.cos(b.latitude*radians)*Math.sin(dLon/2)**2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.max(0, Math.min(1,q))));
}
function stationIdentity(m: AccuracyMatch): string {
  return JSON.stringify([m.source, m.station, m.stationLat, m.stationLon]);
}

/** One bounded persisted store; remove expired/oldest valid targets, not selectively bad errors. */
export function boundAccuracyStore(store: AccuracyStore, now: number): AccuracyStore {
  let changed = false;
  let locations = store.locations.map(location => {
    const cases=location.cases.filter(c=>c.validAt >= now-ACCURACY_RETENTION_MS);
    if(cases.length===location.cases.length) return location;
    changed=true;
    return {...location,cases};
  });
  const all=locations.flatMap((loc,index)=>loc.cases.map(c=>({loc:index,c})));
  all.sort((a,b)=>a.c.validAt-b.c.validAt || a.c.capturedAt-b.c.capturedAt || a.loc-b.loc);
  let excess=Math.max(0,all.length-ACCURACY_MAX_CASES);
  const remove=new Map<number,Set<AccuracyCase>>();
  function mark() {
    const next=all.shift();
    if(!next)return;
    const set=remove.get(next.loc)||new Set<AccuracyCase>();set.add(next.c);remove.set(next.loc,set);
  }
  while(excess-- > 0)mark();
  if(remove.size){
    changed=true;
    locations=locations.map((loc,i)=>remove.has(i)?{...loc,cases:loc.cases.filter(c=>!remove.get(i)?.has(c))}:loc);
  }
  // Serialize at most a few times (batch trim) to stay safely below common
  // localStorage quotas, including browsers using two bytes per JS character.
  let candidate:AccuracyStore=changed?{version:1,locations}:store;
  while(JSON.stringify(candidate).length>ACCURACY_MAX_STORAGE_CHARS && all.length) {
    const batch=Math.min(all.length,Math.max(1,Math.ceil(all.length/10)));
    for(let i=0;i<batch;i++)mark();
    locations=locations.map((loc,i)=>remove.has(i)?{...loc,cases:loc.cases.filter(c=>!remove.get(i)?.has(c))}:loc);
    candidate={version:1,locations};
  }
  return candidate;
}

export function setAccuracyEnabled(store: AccuracyStore, location: SelectedLocation, enabled: boolean): AccuracyStore | null {
  const key=accuracyLocationKey(location);
  if(key===null)return null;
  const existing=store.locations.find(l=>l.key===key);
  if(existing) return existing.enabled===enabled?store:{...store, locations:store.locations.map(l=>l.key===key?{...l,enabled}:l)};
  if(!enabled)return store;
  // Do not silently evict other locations or infer consent for newly selected GPS locations.
  if(store.locations.length>=ACCURACY_MAX_LOCATIONS)return null;
  return {...store, locations:[...store.locations,{key,name:location.name.slice(0,160),latitude:location.latitude,longitude:location.longitude,enabled:true,cases:[]}]};
}
export function deleteAccuracyLocation(store: AccuracyStore, location: Position): AccuracyStore {
  const key=accuracyLocationKey(location);
  if(!store.locations.some(l=>l.key===key))return store;
  return {...store,locations:store.locations.filter(l=>l.key!==key)};
}

/** Capture exactly what the successful API response contained, at client receipt time.
 * First captured forecast per target and band wins, even if subsequent responses would improve it.
 * The API's fetchedAt is retained, but is not claimed to be a model initialization time.
 */
export function captureForecast(store: AccuracyStore, location: Position, data: WeatherAggregatedData, capturedAt: number): AccuracyStore {
  const key=accuracyLocationKey(location);
  const current=store.locations.find(l=>l.key===key && l.enabled);
  if(!current || !data?.location || !exactLocation(location,data.location) || !validEpoch(capturedAt))return store;
  const fetchedAt=epoch(data.fetchedAt);
  if(fetchedAt===null || fetchedAt>capturedAt || !Array.isArray(data.hourly) || data.hourly.length>200)return store;
  const cases=[...current.cases];
  const known=new Set(cases.map(caseKey));
  for (const row of data.hourly) {
    const validAt=epoch(row?.time);
    if(validAt===null || validAt<=fetchedAt)continue;
    const band=leadBand(validAt,capturedAt);
    if(band===null || known.has(caseKey({validAt,band})))continue;
    const forecast:ForecastModels={};
    for(const model of ACCURACY_MODELS){
      const entry=row?.providers?.[model];
      if(!entry)continue;
      const fields:FieldValues={};
      const values={temperature:entry.temp,humidity:entry.humidity,windSpeed:entry.windSpeed};
      for(const field of ACCURACY_FIELDS){
        const value=valueFor(field,values[field]);
        if(value!==null)fields[field]=value;
      }
      if(Object.keys(fields).length)forecast[model]=fields;
    }
    if(!Object.keys(forecast).length)continue;
    const next:AccuracyCase={validAt,capturedAt,forecastFetchedAt:fetchedAt,band,forecast,matches:[]};
    known.add(caseKey(next));cases.push(next);
  }
  if(cases.length===current.cases.length)return store;
  return boundAccuracyStore({...store,locations:store.locations.map(l=>l.key===key?{...l,cases}:l)},capturedAt);
}

function asMatch(location: Position, obs: StationObservation, field: AccuracyField, receivedAt: number): AccuracyMatch | null {
  if(!obs || (obs.source!=='IMGW'&&obs.source!=='NOAA METAR') || typeof obs.station!=='string' || !obs.station.trim() || obs.station.length>160 ||
    !validPosition(obs) || !range(obs.distanceKm,0,ACCURACY_DISTANCE_KM))return null;
  const distance=distanceKm(location,obs);
  if(distance>ACCURACY_DISTANCE_KM)return null;
  // IMGW observedAt describes the newest *other* field; it cannot substitute for this field's own timestamp.
  // METAR fields belong to the same report; use observation time, never report receipt time.
  const rawTime=obs.source==='IMGW'?obs.fieldObservedAt?.[field]:obs.fieldObservedAt?.[field] ?? obs.observedAt;
  const time=epoch(rawTime);
  const value=valueFor(field,obs[field],true);
  if(time===null || time>receivedAt || receivedAt-time>2*HOUR || value===null)return null;
  return {source:obs.source,station:obs.station.trim(),stationLat:obs.latitude,stationLon:obs.longitude,
    distanceKm:distance,field,observedAt:time,receivedAt,value,humidityDerived:field==='humidity'&&obs.source==='NOAA METAR'};
}
function eligible(c:AccuracyCase, match:AccuracyMatch):boolean{
  return match.observedAt>c.capturedAt && match.observedAt>c.forecastFetchedAt &&
    match.receivedAt>=match.observedAt && Math.abs(match.observedAt-c.validAt)<=ACCURACY_TOLERANCE_MS &&
    Object.values(c.forecast).some(f=>f?.[match.field]!==undefined);
}
function preferMatch(a:AccuracyMatch,b:AccuracyMatch,target:number):boolean{
  const aOffset=Math.abs(a.observedAt-target),bOffset=Math.abs(b.observedAt-target);
  return aOffset<bOffset || (aOffset===bOffset&&(a.distanceKm<b.distanceKm ||
    (a.distanceKm===b.distanceKm&&(a.observedAt<b.observedAt ||
      (a.observedAt===b.observedAt&&stationIdentity(a)<stationIdentity(b))))));
}

/** Match only subsequently received independent observations. Per band/field/source
 * choose nearest timestamp (then station distance), irrespective of forecast/model error.
 * Repeated reports cannot add another case or make error-dependent replacements.
 */
export function compareObservations(store:AccuracyStore,location:Position,observations:StationObservation[],receivedAt:number):AccuracyStore {
  const key=accuracyLocationKey(location);
  const current=store.locations.find(l=>l.key===key&&l.enabled);
  if(!current || !validEpoch(receivedAt) || !Array.isArray(observations) || observations.length>20)return store;
  const cases=[...current.cases];
  let changed=false;
  for(const obs of observations)for(const field of ACCURACY_FIELDS){
    const match=asMatch(location,obs,field,receivedAt);if(!match)continue;
    for(const band of ACCURACY_BANDS){
      // A report can be evaluated across different lead bands, but never against multiple
      // targets within the same band. A case contains one station per source and field.
      let selected=-1;
      for(let i=0;i<cases.length;i++){
        const c=cases[i];if(c.band!==band||!eligible(c,match))continue;
        if(selected<0||Math.abs(c.validAt-match.observedAt)<Math.abs(cases[selected].validAt-match.observedAt)||
          (Math.abs(c.validAt-match.observedAt)===Math.abs(cases[selected].validAt-match.observedAt)&&c.validAt<cases[selected].validAt))selected=i;
      }
      if(selected<0)continue;
      const c=cases[selected];const previous=c.matches.find(m=>matchKey(m)===matchKey(match));
      if(previous&&!preferMatch(match,previous,c.validAt))continue;
      cases[selected]={...c,matches:[...c.matches.filter(m=>matchKey(m)!==matchKey(match)),match]};
      changed=true;
    }
  }
  if(!changed)return store;
  return boundAccuracyStore({...store,locations:store.locations.map(l=>l.key===key?{...l,cases}:l)},receivedAt);
}

export interface ModelAccuracy { model:ProviderId; n:number; mae:number; bias:number; rmse:number }
export interface AccuracyGroup {
  key:string; source:AccuracySource; station:string; stationLat:number; stationLon:number;
  field:AccuracyField; humidityDerived:boolean; band:AccuracyBand; distanceKm:number; matchCount:number;
  firstValidAt:number; lastValidAt:number; models:ModelAccuracy[];
}
/** Never pool stations, variables or lead bands. Errors = model minus measured value. */
export function accuracyGroups(location:AccuracyLocation | undefined):AccuracyGroup[] {
  type Aggregate={group:Omit<AccuracyGroup,'models'>; stats:Map<ProviderId,{n:number,abs:number,sum:number,squares:number}>};
  const groups=new Map<string,Aggregate>();
  for(const c of location?.cases??[])for(const m of c.matches){
    const key=JSON.stringify([stationIdentity(m),m.field,c.band,m.humidityDerived]);
    let found=groups.get(key);
    if(!found){
      found={group:{key,source:m.source,station:m.station,stationLat:m.stationLat,stationLon:m.stationLon,field:m.field,
        humidityDerived:m.humidityDerived,band:c.band,distanceKm:m.distanceKm,matchCount:0,firstValidAt:c.validAt,lastValidAt:c.validAt},stats:new Map()};
      groups.set(key,found);
    }
    found.group.matchCount++;
    found.group.firstValidAt=Math.min(found.group.firstValidAt,c.validAt);
    found.group.lastValidAt=Math.max(found.group.lastValidAt,c.validAt);
    for(const model of ACCURACY_MODELS){
      const f=c.forecast[model]?.[m.field];if(f===undefined)continue;
      const error=f-m.value;
      const s=found.stats.get(model)??{n:0,abs:0,sum:0,squares:0};
      s.n++;s.abs+=Math.abs(error);s.sum+=error;s.squares+=error*error;found.stats.set(model,s);
    }
  }
  return Array.from(groups.values(),({group,stats})=>({...group,models:ACCURACY_MODELS.flatMap(model=>{
    const s=stats.get(model);return s&&s.n>0?[{model,n:s.n,mae:s.abs/s.n,bias:s.sum/s.n,rmse:Math.sqrt(s.squares/s.n)}]:[];
  })})).sort((a,b)=>a.source.localeCompare(b.source)||a.station.localeCompare(b.station)||ACCURACY_FIELDS.indexOf(a.field)-ACCURACY_FIELDS.indexOf(b.field)||ACCURACY_BANDS.indexOf(a.band)-ACCURACY_BANDS.indexOf(b.band));
}

function csvText(value:string|number):string{
  if(typeof value==='number')return String(value);
  // A station/location name is third-party text. Prevent spreadsheet formula injection.
  const escaped=/^[\s\uFEFF]*[=+\-@]/.test(value)||/^[\t\r\n]/.test(value)?"'"+value:value;
  return '"'+escaped.replace(/"/g,'""')+'"';
}
export function accuracyCsv(location:AccuracyLocation):string{
  const header=['location','source','station','station_lat','station_lon','distance_km','field','unit','humidity_derived','lead_band','lead_hours_at_capture',
    'forecast_fetched_at_utc','captured_at_utc','valid_at_utc','observed_at_utc','observation_received_at_utc','model','forecast','observation','error_forecast_minus_observation'];
  const rows:string[]=[header.join(',')];
  const iso=(n:number)=>new Date(n).toISOString();
  for(const c of [...location.cases].sort((a,b)=>a.validAt-b.validAt||a.capturedAt-b.capturedAt))for(const m of c.matches)for(const model of ACCURACY_MODELS){
    const f=c.forecast[model]?.[m.field];if(f===undefined)continue;
    const unit=m.field==='temperature'?'°C':m.field==='humidity'?'%':'km/h';
    rows.push([location.name,m.source,m.station,m.stationLat,m.stationLon,m.distanceKm,m.field,unit,String(m.humidityDerived),c.band,(c.validAt-c.capturedAt)/HOUR,
      iso(c.forecastFetchedAt),iso(c.capturedAt),iso(c.validAt),iso(m.observedAt),iso(m.receivedAt),model,f,m.value,f-m.value].map(csvText).join(','));
  }
  // Location label is explicit but the selected/GPS coordinates themselves are not exported.
  return '\uFEFF'+rows.join('\r\n')+'\r\n';
}

function object(value:unknown):value is Record<string,unknown>{return !!value&&typeof value==='object'&&!Array.isArray(value);}
function isField(v:unknown):v is AccuracyField{return ACCURACY_FIELDS.some(f=>f===v);}
function isBand(v:unknown):v is AccuracyBand{return ACCURACY_BANDS.some(b=>b===v);}
function validForecast(value:unknown):value is ForecastModels{
  if(!object(value)||!Object.keys(value).length)return false;
  return Object.entries(value).every(([model,fields])=>ACCURACY_MODELS.includes(model as ProviderId)&&object(fields)&&
    Object.keys(fields).length>0&&Object.entries(fields).every(([field,v])=>isField(field)&&valueFor(field,v)!==null));
}
function isMatch(m:unknown,c:AccuracyCase,location:Position):m is AccuracyMatch{
  if(!object(m)||!isField(m.field)||(m.source!=='IMGW'&&m.source!=='NOAA METAR')||typeof m.station!=='string'||!m.station.trim()||m.station.length>160||
    !range(m.stationLat,-90,90)||!range(m.stationLon,-180,180)||!range(m.distanceKm,0,ACCURACY_DISTANCE_KM)||
    !validEpoch(m.observedAt)||!validEpoch(m.receivedAt)||m.receivedAt-m.observedAt>2*HOUR||
    valueFor(m.field,m.value,true)===null||m.humidityDerived!==(m.field==='humidity'&&m.source==='NOAA METAR'))return false;
  const calculated=distanceKm(location,{latitude:m.stationLat,longitude:m.stationLon});
  return calculated<=ACCURACY_DISTANCE_KM&&Math.abs(calculated-m.distanceKm)<0.001&&eligible(c,m as unknown as AccuracyMatch);
}
function isCase(v:unknown,location:Position):v is AccuracyCase{
  if(!object(v)||!validEpoch(v.validAt)||!validEpoch(v.capturedAt)||!validEpoch(v.forecastFetchedAt)||
    v.forecastFetchedAt>v.capturedAt||!isBand(v.band)||leadBand(v.validAt,v.capturedAt)!==v.band||
    !validForecast(v.forecast)||!Array.isArray(v.matches)||v.matches.length>6)return false;
  const keys=new Set<string>();
  return v.matches.every(m=>{
    if(!isMatch(m,v as unknown as AccuracyCase,location))return false;
    const key=matchKey(m);if(keys.has(key))return false;keys.add(key);return true;
  });
}
function isLocation(v:unknown):v is AccuracyLocation{
  if(!object(v)||!range(v.latitude,-90,90)||!range(v.longitude,-180,180)||typeof v.name!=='string'||v.name.length>160||
    typeof v.enabled!=='boolean'||!Array.isArray(v.cases)||v.cases.length>ACCURACY_MAX_CASES)return false;
  const loc={latitude:v.latitude,longitude:v.longitude};
  if(v.key!==accuracyLocationKey(loc))return false;
  const keys=new Set<string>();
  // Validate persisted values/timestamps again before computing any metrics.
  return v.cases.every(c=>{
    if(!isCase(c,loc))return false;
    const k=caseKey(c);if(keys.has(k))return false;keys.add(k);return true;
  });
}

/** Reject corrupt/unknown storage rather than fabricate data or overwrite it silently. */
export function decodeAccuracyStore(raw:string|null):AccuracyStore | null{
  if(raw===null)return emptyAccuracyStore();
  if(raw.length>ACCURACY_MAX_STORAGE_CHARS)return null;
  try {
    const v:unknown=JSON.parse(raw);
    if(!object(v)||v.version!==1||!Array.isArray(v.locations)||v.locations.length>ACCURACY_MAX_LOCATIONS||!v.locations.every(isLocation))return null;
    const keys=new Set(v.locations.map(l=>l.key));
    if(keys.size!==v.locations.length||v.locations.reduce((n,l)=>n+l.cases.length,0)>ACCURACY_MAX_CASES)return null;
    return v as unknown as AccuracyStore;
  }catch{return null;}
}
