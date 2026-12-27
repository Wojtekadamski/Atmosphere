import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCURACY_MAX_CASES, ACCURACY_MAX_STORAGE_CHARS, ACCURACY_RETENTION_MS,
  accuracyCsv, accuracyGroups, accuracyLocationKey, boundAccuracyStore, captureForecast,
  compareObservations, decodeAccuracyStore, deleteAccuracyLocation, emptyAccuracyStore,
  leadBand, setAccuracyEnabled, type AccuracyStore
} from '../src/utils/accuracy';
import type { Location, ProviderHourData, StationObservation, WeatherAggregatedData } from '../src/types';
import { aggregateForecast, currentForecast } from '../lib/weather';

const H=3_600_000;
const t0=Date.parse('2026-03-20T10:00:00.000Z');
const iso=(t:number)=>new Date(t).toISOString();
const location:Location={id:'wro',name:'Wrocław',country:'Polska',region:'Dolnośląskie',countryCode:'PL',latitude:51.11,longitude:17.03,timezone:'Europe/Warsaw'};
function input(issued=t0, values:Array<[number,number|null,number|null]>=[[t0,5,6],[t0+2*H,10,12],[t0+8*H,13,14]]):WeatherAggregatedData{
  const time=values.map(([at])=>at/1000);
  const aggregated=aggregateForecast({timezone:location.timezone,hourly:{time,
    temperature_2m_ecmwf_ifs025:values.map(([,a])=>a),temperature_2m_gfs_seamless:values.map(([, ,b])=>b),
    relative_humidity_2m_ecmwf_ifs025:values.map(()=>80),wind_speed_10m_ecmwf_ifs025:values.map(()=>10)}},undefined,iso(issued));
  return {location,...aggregated,current:currentForecast(aggregated.hourly,t0)};
}
function enabled(l:Location=location):AccuracyStore{return setAccuracyEnabled(emptyAccuracyStore(),l,true)!;}
function sample(at:number,overrides:Partial<StationObservation>={}):StationObservation{
  return {source:'IMGW',station:'Wrocław',latitude:51.11,longitude:17.03,distanceKm:0,observedAt:iso(at),
    temperature:8,humidity:77,windSpeed:9,windDirection:270,
    fieldObservedAt:{temperature:iso(at),humidity:iso(at),windSpeed:iso(at)},...overrides};
}
function recorded(data=input()):AccuracyStore{return captureForecast(enabled(),location,data,t0);}

test('no history without explicit per-location opt-in; pause and delete respected',()=>{
  const empty=emptyAccuracyStore();
  assert.equal(captureForecast(empty,location,input(),t0),empty);
  assert.equal(compareObservations(empty,location,[sample(t0)],t0),empty);
  const store=recorded();
  const moved={...location,latitude:location.latitude+0.00001};
  assert.notEqual(accuracyLocationKey(location),accuracyLocationKey(moved));
  assert.equal(captureForecast(store,moved,{...input(),location:moved},t0),store);
  const paused=setAccuracyEnabled(store,location,false)!;
  assert.equal(captureForecast(paused,location,input(),t0),paused);
  assert.equal(compareObservations(paused,location,[sample(t0+2*H)],t0+2*H),paused);
  assert.deepEqual(deleteAccuracyLocation(paused,location),empty);
});

test('only future targets, actual capture lead band, actual model values and no averages/filling',()=>{
  const source=input();
  assert.equal(leadBand(t0+H,t0),'1-<6h');
  assert.equal(leadBand(t0+6*H,t0),'6-<24h');
  assert.equal(leadBand(t0+24*H,t0),'24-72h');
  assert.equal(leadBand(t0+72*H,t0),'24-72h');
  assert.equal(leadBand(t0+72*H+1,t0),null);
  assert.equal(leadBand(t0+H-1,t0),null);
  source.hourly[1].providers.gfs.temp=null;
  source.hourly[1].averageTemp=99;
  source.hourly[1].providers.ecmwf.temp=0;
  const store=recorded(source),cases=store.locations[0].cases;
  assert.equal(cases.length,2);
  assert.deepEqual(cases.map(c=>c.validAt),[t0+2*H,t0+8*H]);
  assert.equal(cases[0].forecast.ecmwf?.temperature,0);
  assert.equal(cases[0].forecast.gfs,undefined);
  assert.equal(cases[0].forecastFetchedAt,t0);
  assert.equal(cases[0].capturedAt,t0);
  assert.equal(cases[0].band,'1-<6h');
  assert.equal(cases[1].band,'6-<24h');
  assert.equal(captureForecast(enabled(),location,input(t0+1),t0).locations[0].cases.length,0);
  assert.equal(captureForecast(enabled(),location,{...input(),location:{...location,longitude:18}},t0).locations[0].cases.length,0);
});

test('first capture per target and band immutable even when model value improves',()=>{
  let store=recorded();
  const second=input(t0+60_000,[[t0,5,6],[t0+2*H,8,7],[t0+8*H,99,99]]);
  assert.equal(captureForecast(store,location,second,t0+60_000),store);
  // Same valid target can be captured in a different lead band, based on receipt time,
  // but remains a separate evaluation group and not a replacement.
  store=captureForecast(store,location,second,t0+3*H);
  const target=store.locations[0].cases.filter(c=>c.validAt===t0+8*H);
  assert.deepEqual(target.map(c=>c.forecast.ecmwf?.temperature),[13,99]);
  assert.deepEqual(target.map(c=>c.band),['6-<24h','1-<6h']);
  assert.equal(store.locations[0].cases.find(c=>c.validAt===t0+2*H)?.forecast.ecmwf?.temperature,10);
});

test('IMGW requires actual field timestamps and rejects future, old, distant and missing fields',()=>{
  const store=recorded(),target=t0+2*H;
  const atTarget=sample(target,{fieldObservedAt:{temperature:iso(target-30*60_000),humidity:iso(target),windSpeed:iso(target+60_000)}});
  let result=compareObservations(store,location,[atTarget],target);
  assert.deepEqual(result.locations[0].cases[0].matches.map(m=>m.field),['humidity']);
  result=compareObservations(result,location,[sample(target,{fieldObservedAt:{}})],target);
  assert.equal(result.locations[0].cases[0].matches.length,1);
  assert.equal(compareObservations(store,location,[sample(t0)],target),store);
  assert.equal(compareObservations(store,location,[sample(target)],target-1),store);
  assert.equal(compareObservations(store,location,[sample(target,{distanceKm:26})],target),store);
  // Provider reported a tiny distance, but coordinates are objectively far away.
  assert.equal(compareObservations(store,location,[sample(target,{latitude:54,distanceKm:0})],target),store);
  assert.equal(compareObservations(store,location,[sample(target,{temperature:null,humidity:null,windSpeed:null})],target),store);
  assert.equal(compareObservations(store,location,[sample(target)],target+3*H),store);
});

test('repeated observations deduplicate; choose nearest timestamp then distance, not error',()=>{
  const target=t0+2*H;
  let store=recorded();
  const near=sample(target-8*60_000,{temperature:10,humidity:null,windSpeed:null});
  store=compareObservations(store,location,[near],target);
  assert.equal(store.locations[0].cases[0].matches[0].value,10);
  assert.equal(compareObservations(store,location,[near],target+60_000),store);
  const exact=sample(target,{station:'Farther',latitude:51.12,distanceKm:1.2,temperature:100,humidity:null,windSpeed:null});
  store=compareObservations(store,location,[exact],target);
  assert.equal(store.locations[0].cases[0].matches.length,1);
  assert.equal(store.locations[0].cases[0].matches[0].value,100);
  const close=sample(target,{temperature:80,humidity:null,windSpeed:null});
  store=compareObservations(store,location,[close],target);
  assert.equal(store.locations[0].cases[0].matches[0].value,80);
});

test('METAR uses report observation time, labels derived humidity, sources stay separate',()=>{
  const target=t0+2*H;
  const metar=sample(target,{source:'NOAA METAR',station:'EPWR',fieldObservedAt:undefined,humidityDerived:true});
  const result=compareObservations(recorded(),location,[sample(target),metar],target);
  const groups=accuracyGroups(result.locations[0]);
  assert.equal(groups.length,6);
  assert.equal(groups.find(g=>g.source==='NOAA METAR'&&g.field==='humidity')?.humidityDerived,true);
  const imgw=groups.find(g=>g.source==='IMGW'&&g.field==='temperature')!;
  assert.equal(imgw.matchCount,1);
  assert.deepEqual(imgw.models.map(m=>({model:m.model,n:m.n,mae:m.mae,bias:m.bias,rmse:m.rmse})),[
    {model:'ecmwf',n:1,mae:2,bias:2,rmse:2},{model:'gfs',n:1,mae:4,bias:4,rmse:4}]);
  assert.equal(groups.find(g=>g.source==='IMGW'&&g.field==='humidity')?.models.length,1);
});

test('MAE, signed bias, RMSE and field-specific counts from distinct matched targets',()=>{
  let store=recorded(input(t0,[[t0,0,0],[t0+2*H,10,9],[t0+3*H,7,null]]));
  store=compareObservations(store,location,[sample(t0+2*H,{temperature:8})],t0+2*H);
  store=compareObservations(store,location,[sample(t0+3*H,{temperature:10})],t0+3*H);
  const scores=accuracyGroups(store.locations[0]).find(g=>g.field==='temperature')!.models;
  assert.deepEqual(scores.find(m=>m.model==='ecmwf'),{model:'ecmwf',n:2,mae:2.5,bias:-.5,rmse:Math.sqrt(6.5)});
  assert.equal(scores.find(m=>m.model==='gfs')?.n,1);
});

test('store validates round-trip; rejects corrupt and invalid/leaked persisted data',()=>{
  const store=compareObservations(recorded(),location,[sample(t0+2*H)],t0+2*H);
  assert.deepEqual(decodeAccuracyStore(JSON.stringify(store)),store);
  assert.equal(decodeAccuracyStore('{bad'),null);
  assert.equal(decodeAccuracyStore('{"version":2,"locations":[]}'),null);
  const altered=structuredClone(store);
  altered.locations[0].cases[0].capturedAt=t0+2*H;
  assert.equal(decodeAccuracyStore(JSON.stringify(altered)),null);
  const leaked=structuredClone(store);
  leaked.locations[0].cases[0].matches[0].observedAt=t0-5;
  assert.equal(decodeAccuracyStore(JSON.stringify(leaked)),null);
});

test('caps locations, cases, retention and serialized size without selecting by error',()=>{
  let store=enabled();
  store=setAccuracyEnabled(store,{...location,latitude:50},true)!;
  store=setAccuracyEnabled(store,{...location,latitude:49},true)!;
  assert.equal(setAccuracyEnabled(store,{...location,latitude:48},true),null);
  const expired=recorded();
  const pruned=boundAccuracyStore(expired,t0+ACCURACY_RETENTION_MS+10*H);
  assert.equal(pruned.locations[0].cases.length,0);
  const template=recorded().locations[0].cases[0];
  const many=enabled();
  many.locations[0].cases=Array.from({length:ACCURACY_MAX_CASES+8},(_,i)=>({...template,
    capturedAt:t0+i*60_000,forecastFetchedAt:t0,validAt:t0+i*60_000+2*H}));
  const bounded=boundAccuracyStore(many,t0+24*H);
  assert.ok(bounded.locations[0].cases.length<=ACCURACY_MAX_CASES);
  assert.ok(JSON.stringify(bounded).length<=ACCURACY_MAX_STORAGE_CHARS);
  assert.ok(bounded.locations[0].cases[0].validAt>many.locations[0].cases[0].validAt);
});

test('CSV exports only matched genuine pairs with signed error and safe spreadsheet text',()=>{
  const target=t0+2*H;
  const store=recorded();
  store.locations[0].name='=bad';
  const result=compareObservations(store,location,[sample(target,{station:'@bad',temperature:14,humidity:null,windSpeed:null})],target);
  const csv=accuracyCsv(result.locations[0]);
  assert.match(csv, /"'=bad"/);
  assert.match(csv, /"'@bad"/);
  assert.match(csv, /"ecmwf",10,14,-4/);
  assert.match(csv, /"gfs",12,14,-2/);
  assert.equal(csv.trim().split('\r\n').length,3);
  assert.ok(!csv.includes('location_lat'));
});
