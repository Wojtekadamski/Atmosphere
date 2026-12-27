import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateForecast, circularMean, currentForecast, dailyForecast, mean, median, MODELS } from '../lib/weather';
import { coordinates, TtlCache, ApiError } from '../lib/http';
import { gpsLocation } from '../lib/geocoding';
import { handle } from '../lib/handlers';
import { formatTemp, formatTempNumber, formatWind, formatMetric } from '../src/utils/formatters';

const timestamp = (s:string) => Date.parse(s)/1000;
const t = timestamp('2026-12-27T11:00:00Z');
const fixture = () => ({
  timezone: 'Europe/Warsaw',
  hourly: {
    time:[t,t+3600],
    temperature_2m_ecmwf_ifs025:[10,null],
    temperature_2m_gfs_seamless:[12,14],
    temperature_2m_best_match:[88,88],
    temperature_2m:[99,99],
    apparent_temperature_ecmwf_ifs025:[8,null],
    precipitation_probability_ecmwf_ifs025:[80,null],
    precipitation_probability_gfs_seamless:[null,0],
    precipitation_ecmwf_ifs025:[0.1,0],
    precipitation_gfs_seamless:[0.3,null],
    relative_humidity_2m_ecmwf_ifs025:[60,65],
    wind_speed_10m_ecmwf_ifs025:[10,0],
    wind_speed_10m_gfs_seamless:[10,0],
    wind_direction_10m_ecmwf_ifs025:[359,90],
    wind_direction_10m_gfs_seamless:[1,270],
    weather_code_best_match:[0,61],
    temperature_2m_jma_seamless:[null, null],
  },
});

test('missing models and null fields never receive synthetic or best-match forecasts',()=>{
  const {hourly} = aggregateForecast(fixture());
  const h=hourly[0];
  assert.equal(h.providers.metno.temp,null);
  assert.equal(h.providers.jma.temp,null);
  assert.equal(h.providers.icon.temp,null);
  assert.equal(h.averageTemp,11);
  assert.equal(h.medianTemp,11);
  assert.equal(h.modelCounts.temperature,2);
  assert.equal(hourly[1].averageTemp,14);
  assert.equal(hourly[1].modelCounts.temperature,1);
});

test('precipitation amounts use real mm, probabilities stay independent, genuine zero is valid',()=>{
  const {hourly}=aggregateForecast(fixture());
  assert.equal(hourly[0].providers.ecmwf.rainAmount,0.1);
  assert.equal(hourly[0].averageRainAmount,0.2);
  assert.equal(hourly[0].averageRainProb,80);
  assert.equal(hourly[0].modelCounts.rainProb,1);
  assert.equal(hourly[1].averageRainAmount,0);
  assert.equal(hourly[1].averageRainProb,0);
  assert.equal(hourly[1].modelCounts.rainProb,1);
});

test('median and circular mean respect missing values, 359/1 and opposing directions',()=>{
  assert.equal(median([0,2,4,6,8,10,12,14]),7);
  assert.equal(median([0,null,2]),1);
  assert.equal(mean([0,null]),0);
  assert.equal(mean([null]),null);
  assert.equal(circularMean([359,1]),0);
  assert.equal(circularMean([90,270]),null);
  const a=aggregateForecast(fixture()).hourly;
  assert.equal(a[0].averageWindDirection,0);
  assert.equal(a[1].averageWindDirection,null);
});

test('current conditions use actual valid hour and real apparent temperature; no false agreement with one model',()=>{
  const {hourly}=aggregateForecast(fixture());
  assert.equal(currentForecast(hourly,t*1000+1800000).temp,11);
  assert.equal(currentForecast(hourly,t*1000+1800000).feelsLike,8);
  assert.equal(currentForecast(hourly,(t+3600)*1000+1).spreadDeg,null);
  assert.throws(()=>currentForecast(hourly,(t+7200)*1000),ApiError);
});

test('absolute time and local date grouping handle different timezones and DST repeated hour',()=>{
  const e=timestamp('2026-10-25T00:00:00Z');
  const raw={timezone:'Europe/Warsaw',hourly:{time:[e,e+3600,e+7200],temperature_2m_ecmwf_ifs025:[11,12,13]}};
  const {hourly,daily}=aggregateForecast(raw);
  assert.equal(hourly[0].displayTime,'02:00');
  assert.equal(hourly[1].displayTime,'02:00');
  assert.notEqual(hourly[0].time,hourly[1].time);
  assert.equal(hourly[2].displayTime,'03:00');
  assert.equal(daily.length,1);
  const j=timestamp('2026-12-27T14:00:00Z');
  const tokyo=aggregateForecast({timezone:'Asia/Tokyo',hourly:{time:[j,j+3600],temperature_2m_ecmwf_ifs025:[3,4]}});
  assert.equal(tokyo.hourly[0].localDate,'2026-12-27');
  assert.equal(tokyo.hourly[1].localDate,'2026-12-28');
  assert.equal(dailyForecast(tokyo.hourly).length,2);
});

test('regional model aligns by absolute timestamp, not array offset',()=>{
  const region={timezone:'Europe/Oslo',hourly:{time:[t+3600],temperature_2m:[4],precipitation:[0.4]}};
  const {hourly}=aggregateForecast(fixture(),region);
  assert.equal(hourly[0].providers.metno.temp,null);
  assert.equal(hourly[1].providers.metno.temp,4);
  assert.equal(hourly[1].averageTemp,9);
});
test('empty temperature forecast rejects response rather than publishing defaults',()=>{
  assert.throws(()=>aggregateForecast({timezone:'UTC',hourly:{time:[t],temperature_2m_best_match:[10]}}),ApiError);
});
test('coordinates reject malformed, repeated and out-of-range values; GPS honest fallback',async()=>{
  for (const q of [{lat:'51x',lon:'17'},{lat:'91',lon:'0'},{lat:['0','1'],lon:'0'},{lat:'',lon:'1'},{lat:'0',lon:'181'}]) assert.throws(()=>coordinates(q),ApiError);
  const gps=await gpsLocation({lat:'51.1',lon:'17.0',lang:'pl'});
  assert.match(gps.location.name,/GPS/);
  assert.equal(gps.location.timezone,'');
});
test('cache coalesces concurrent fetches, retries failures and does not synthesize values',async()=>{
  const c=new TtlCache<number>(10_000,2); let loads=0;
  const load=async()=>++loads;
  assert.deepEqual(await Promise.all([c.get('same',load),c.get('same',load)]),[1,1]);
  await assert.rejects(c.get('bad',async()=>{throw new Error('offline')}));
  assert.equal(await c.get('bad',async()=>2),2);
});
test('shared adapter returns 405 and bad inputs are not cached',async()=>{
  let status=0, body:unknown;
  const headers:Record<string,string>={};
  const res={status(code:number){status=code;return this;},setHeader(k:string,v:string){headers[k]=v;},json(x:unknown){body=x;}};
  await handle('POST',{},res,gpsLocation);
  assert.equal(status,405); assert.equal(headers.Allow,'GET');
  await handle('GET',{lat:'q'},res,gpsLocation,true);
  assert.equal(status,400); assert.equal(headers['Cache-Control'],'private, no-store'); assert.ok(body);
});
test('missing metric display is distinct from zero',()=>{
  assert.equal(formatTemp(null,'C'),'—');
  assert.equal(formatTempNumber(null,'F'),null);
  assert.equal(formatWind(null,'kmh'),'—');
  assert.equal(formatMetric(null,'%'),'—');
  assert.equal(formatMetric(0,'%'),'0%');
});
