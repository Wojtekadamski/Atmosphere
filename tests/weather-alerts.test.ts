import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {HourlyPoint} from '../src/types';
import {evaluateForecastAlerts,normalizeAlertSettings,favoriteAlertKey,saveAlertSettings,loadAlertSettings,warningBoundaryState,MAX_FORECAST_AGE_MS} from '../src/utils/weatherAlerts.ts';
import {getImgwWarnings,parsePolishWarningTime,IMGW_WARNINGS_URL} from '../lib/imgw-warnings.ts';

const hour=3600_000;
const now=Date.parse('2026-12-27T09:30:00Z');
const iso=(ms:number)=>new Date(ms).toISOString();
const forecastAt=iso(now-1000);
function sample(time:string,overrides:Partial<HourlyPoint>={}):HourlyPoint {
  return {time,averageTemp:3,averageRainProb:20,averageRainAmount:0,averageWindSpeed:15,
    modelCounts:{temperature:3,rainProb:2,rainAmount:4,wind:4},...overrides} as HourlyPoint;
}
const defaultRules=normalizeAlertSettings();
const periods=(result:ReturnType<typeof evaluateForecastAlerts>,kind:string)=>result.coverage.find(c=>c.kind===kind)!;

test('forecast thresholds include exact equality, group consecutive future hours and keep precipitation intervals',()=>{
  const result=evaluateForecastAlerts([
    sample('2026-12-27T09:00:00Z',{averageTemp:-5,averageRainProb:90,averageWindSpeed:90}), // past
    sample('2026-12-27T10:00:00Z',{averageTemp:0,averageRainProb:70,averageWindSpeed:50}),
    sample('2026-12-27T11:00:00Z',{averageTemp:-2,averageRainAmount:5,averageWindSpeed:60}),
    sample('2026-12-27T13:00:00Z',{averageTemp:-4,averageRainProb:80,averageWindSpeed:30}),
    sample('2026-12-28T10:00:00Z',{averageTemp:-8,averageRainProb:100,averageWindSpeed:90}), // beyond horizon
  ],forecastAt,defaultRules,now);
  const frost=periods(result,'frost'),precip=periods(result,'precipitation'),wind=periods(result,'wind');
  assert.equal(frost.alerts.length,2);
  assert.equal(frost.alerts[0].startAt,'2026-12-27T10:00:00.000Z');
  assert.equal(frost.alerts[0].endAt,'2026-12-27T11:00:00.000Z');
  assert.equal(frost.alerts[0].value,-2);
  assert.equal(wind.alerts[0].value,60);
  assert.equal(precip.alerts.length,2);
  assert.equal(precip.alerts[0].startAt,'2026-12-27T09:00:00.000Z');
  assert.equal(precip.alerts[0].endAt,'2026-12-27T11:00:00.000Z');
  assert.equal(precip.alerts[0].value,70);
  assert.equal(precip.alerts[0].amount,5);
  assert.equal(precip.alerts[0].modelCountMin,2);
  assert.equal(precip.status,'partial');
});

test('missing/null/zero-model values never count as no threat or artificial thresholds',()=>{
  const result=evaluateForecastAlerts([
    sample('2026-12-27T10:00:00Z',{averageTemp:null,averageRainProb:null,averageRainAmount:null,averageWindSpeed:null}),
    sample('2026-12-27T11:00:00Z',{averageTemp:0,averageWindSpeed:100,averageRainProb:99,averageRainAmount:6,
      modelCounts:{temperature:0,rainProb:0,rainAmount:0,wind:0}}),
  ],forecastAt,defaultRules,now);
  for (const coverage of result.coverage) {
    assert.equal(coverage.status,'unavailable');
    assert.equal(coverage.alerts.length,0);
  }
  const realZero=evaluateForecastAlerts([sample('2026-12-27T10:00:00Z',{averageTemp:0,averageRainAmount:0})],forecastAt,defaultRules,now);
  assert.equal(periods(realZero,'frost').alerts[0].value,0);
  assert.equal(periods(realZero,'precipitation').alerts.length,0);
});

test('only fresh UTC forecast data within the horizon is evaluated; distinct slots count once',()=>{
  const row=sample('2026-12-27T10:00:00Z',{averageTemp:-1});
  assert.equal(evaluateForecastAlerts([row],iso(now-MAX_FORECAST_AGE_MS-1),defaultRules,now).stale,true);
  assert.equal(evaluateForecastAlerts([row],'2026-12-27T09:00:00',defaultRules,now).stale,true);
  assert.equal(evaluateForecastAlerts([row],iso(now+1),defaultRules,now).stale,true);
  const duplicates=evaluateForecastAlerts([row,row],forecastAt,defaultRules,now);
  assert.equal(periods(duplicates,'frost').checkedHours,1);
  assert.equal(periods(duplicates,'frost').alerts[0].hours,1);
  const complete=evaluateForecastAlerts(Array.from({length:24},(_,i)=>sample(iso(Date.parse('2026-12-27T10:00Z')+i*hour))),forecastAt,defaultRules,now);
  assert.equal(periods(complete,'frost').status,'complete');
});

test('favorite-specific rules persist independently with validated ranges and disabled types',()=>{
  const values=new Map<string,string>();
  const storage={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,v:string)=>{values.set(key,v);}};
  const wroclaw=favoriteAlertKey({latitude:51.11,longitude:17.03});
  const tokyo=favoriteAlertKey({latitude:35.68,longitude:139.76});
  const custom=normalizeAlertSettings({horizonHours:48,frost:{enabled:false,temperatureThreshold:-5},wind:{speedThreshold:80},precipitation:{amountThreshold:-100}});
  assert.equal(custom.precipitation.amountThreshold,5);
  assert.equal(saveAlertSettings(storage,wroclaw,custom),true);
  assert.deepEqual(loadAlertSettings(storage,wroclaw),custom);
  assert.deepEqual(loadAlertSettings(storage,tokyo),defaultRules);
  const result=evaluateForecastAlerts([sample('2026-12-27T10:00:00Z',{averageTemp:-20,averageWindSpeed:60})],forecastAt,custom,now);
  assert.equal(periods(result,'frost').status,'disabled');
  assert.equal(periods(result,'wind').alerts.length,0);
  storage.setItem('atmosphere_weather_alerts_v1','not valid json');
  assert.deepEqual(loadAlertSettings(storage,wroclaw),defaultRules);
});

test('IMGW civil time is Warsaw local, not server timezone, including DST and invalid timestamps',()=>{
  assert.equal(parsePolishWarningTime('2026-01-02 18:00:00'),'2026-01-02T17:00:00.000Z');
  assert.equal(parsePolishWarningTime('2026-07-02 18:00:00'),'2026-07-02T16:00:00.000Z');
  assert.equal(parsePolishWarningTime('2026-10-25 02:30:00'),null);
  assert.equal(parsePolishWarningTime('2026-03-29 02:30:00'),null);
  assert.equal(parsePolishWarningTime('2026-02-31 13:00:00'),null);
  assert.equal(parsePolishWarningTime('2026-07-02T18:00:00Z'),null);
});

const ring=[[16.9,51.0],[17.2,51.0],[17.2,51.2],[16.9,51.2],[16.9,51.0]];
const feature=(kod='0264')=>({type:'Feature',properties:{kod},geometry:{type:'Polygon',coordinates:[ring]}});
const collection=(features:unknown[]=[feature()])=>({type:'FeatureCollection',numberMatched:features.length,numberReturned:features.length,features});
function warning(overrides:Record<string,unknown>={}) {
  return {id:'IMGW1',nazwa_zdarzenia:'Oblodzenie',stopien:'1',prawdopodobienstwo:'80',
    obowiazuje_od:'2026-12-27 18:00:00',obowiazuje_do:'2026-12-28 10:00:00',
    opublikowano:'2026-12-27 09:00:00',tresc:'Oryginalny komunikat IMGW.\nDruga linia.',
    komentarz:'Brak.',biuro:'Biuro IMGW',teryt:['0264'],...overrides};
}
function source(rows:unknown,geometry:unknown=collection(),feedStatus=200) {
  const calls:string[]=[];
  const fetcher:typeof fetch=async input=>{
    const url=String(input);calls.push(url);
    return new Response(JSON.stringify(url===IMGW_WARNINGS_URL?rows:geometry),
      {status:url===IMGW_WARNINGS_URL?feedStatus:200,headers:{'Content-Type':'application/json'}});
  };
  return {calls,fetcher};
}

test('official warnings match exact verified TERYT, include upcoming, omit expired, retain original text and cache list',async t=>{
  t.mock.method(Date,'now',()=>now);
  const mocked=source([
    warning(),warning({id:'SURROUNDING',teryt:['0223']}),
    warning({id:'EXPIRED',obowiazuje_od:'2026-12-27 01:00:00',obowiazuje_do:'2026-12-27 03:00:00',opublikowano:'2026-12-26 20:00:00'}),
  ]);
  const result=await getImgwWarnings(51.11,17.03,'PL',mocked.fetcher);
  assert.equal(result.status,'available');
  assert.equal(result.countyCode,'0264');
  assert.equal(result.checkedAt!==null,true);
  assert.equal(result.warnings.length,1);
  assert.equal(result.warnings[0].event,'Oblodzenie');
  assert.equal(result.warnings[0].text,'Oryginalny komunikat IMGW.\nDruga linia.');
  assert.equal(result.warnings[0].validFrom,'2026-12-27T17:00:00.000Z');
  assert.equal(result.warnings[0].probability,80);
  const second=await getImgwWarnings(51.12,17.04,'PL',mocked.fetcher);
  assert.equal(second.warnings.length,1);
  assert.deepEqual(mocked.calls,[IMGW_WARNINGS_URL]);
  assert.equal(result.countyBoundary?.verifiedCounties,380);
  assert.equal(result.countyBoundary?.layerDate,'2026-12-03');
});

test('empty list is a checked result, unavailable/unknown/abroad never become an all-clear',async t=>{
  t.mock.method(Date,'now',()=>now);
  const empty=source([]);
  const result=await getImgwWarnings(51.11,17.03,'PL',empty.fetcher);
  assert.equal(result.status,'available');assert.deepEqual(result.warnings,[]);
  const failed=source([],collection(),503);
  assert.equal((await getImgwWarnings(51.11,17.03,'PL',failed.fetcher)).status,'unavailable');
  const malformed=source([warning({teryt:null})]);
  assert.equal((await getImgwWarnings(51.11,17.03,'PL',malformed.fetcher)).status,'unavailable');
  const badTime=source([warning({obowiazuje_od:'2026-10-25 02:30:00'})]);
  assert.equal((await getImgwWarnings(51.11,17.03,'PL',badTime.fetcher)).status,'unavailable');
  const ambiguous=source([warning()]);
  // Actual PRG 0264 boundary vertex. A border point is never assigned by the inward snapshot.
  assert.equal((await getImgwWarnings(51.07999474975793,17.114367989990797,'PL',ambiguous.fetcher)).status,'jurisdictionUnknown');
  assert.equal(ambiguous.calls.length,0);
  const abroad=source([]);
  assert.equal((await getImgwWarnings(50,14.4,'CZ',abroad.fetcher)).status,'outsidePoland');
  assert.equal(abroad.calls.length,0);
  const gps=source([warning()]);
  assert.equal((await getImgwWarnings(51.11,17.03,'',gps.fetcher)).status,'available');
});

test('annual boundary review expiry prevents an outdated county assignment and avoids upstream calls',async t=>{
  t.mock.method(Date,'now',()=>Date.parse('2026-12-31T23:00:00Z'));
  const mocked=source([warning()]);
  const expired=await getImgwWarnings(51.11,17.03,'PL',mocked.fetcher);
  assert.equal(expired.status,'jurisdictionUnknown');
  assert.equal(expired.jurisdictionReason,'snapshotExpired');
  assert.equal(expired.countyBoundary?.reviewDate,'2027-01-01');
  assert.equal(mocked.calls.length,0);
});

test('a request crossing the PRG expiry never returns a stale county or an all-clear',async t=>{
  const expiry=Date.parse('2026-12-31T23:00:00Z');
  let current=expiry-1;
  t.mock.method(Date,'now',()=>current);
  const fetcher:typeof fetch=async()=>{
    current=expiry;
    return new Response('[]',{status:200});
  };
  const result=await getImgwWarnings(51.11,17.03,'PL',fetcher);
  assert.equal(result.status,'jurisdictionUnknown');
  assert.equal(result.jurisdictionReason,'snapshotExpired');
  assert.equal(result.countyCode,null);
  assert.equal(result.checkedAt,null);
  assert.deepEqual(result.warnings,[]);
});

test('open clients independently invalidate already fetched lists exactly at expiry',async t=>{
  t.mock.method(Date,'now',()=>now);
  const result=await getImgwWarnings(51.11,17.03,'PL',source([]).fetcher);
  assert.equal(result.status,'available');
  const expiry=Date.parse(result.countyBoundary!.expiresAt);
  assert.equal(warningBoundaryState(result,expiry-1),'current');
  assert.equal(warningBoundaryState(result,expiry),'expired');
  assert.equal(warningBoundaryState(result,expiry+1),'expired');
  assert.equal(warningBoundaryState({},now),'unknown');
  assert.equal(warningBoundaryState({countyBoundary:{...result.countyBoundary!,expiresAt:'2026-02-31T00:00:00Z'}},now),'unknown');
  assert.equal(warningBoundaryState(result,NaN),'unknown');
});
