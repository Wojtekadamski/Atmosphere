import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { aggregateForecast, currentForecast } from '../lib/weather';
import { AdvancedWeatherCard, formatAdvancedMetric, summarizeAdvancedForecast } from '../src/components/AdvancedWeatherCard';
import type { WeatherAggregatedData } from '../src/types';

const t=Date.parse('2026-12-27T11:00:00Z')/1000;
const fixture=()=>({
  timezone:'Europe/Warsaw',
  hourly:{
    time:[t,t+3600,t+7200],
    temperature_2m_ecmwf_ifs025:[10,11,12],
    temperature_2m_gfs_seamless:[12,13,14],
    dew_point_2m_ecmwf_ifs025:[0,null,5],
    dew_point_2m_gfs_seamless:[4,3,null],
    dew_point_2m_best_match:[88,88,88],
    pressure_msl_ecmwf_ifs025:[1000,1002,1004],
    pressure_msl_gfs_seamless:[1010,null,1008],
    uv_index_gfs_seamless:[0,1.5,2],
    uv_index_best_match:[9,9,9],
    visibility_gfs_seamless:[2000,400,0],
    visibility_ukmo_seamless:[3000,null,-1],
    wind_gusts_10m_gfs_seamless:[20,40,null],
    wind_gusts_10m_ecmwf_ifs025:[30,50,45],
    wind_gusts_10m_jma_seamless:[null,null,null],
  },
});

test('advanced metrics use real values only; independent contributors and valid zero retained',()=>{
  const {hourly}=aggregateForecast(fixture());
  const a=hourly[0].advanced!;
  assert.deepEqual(a.dewPoint,{mean:2,min:0,max:4,count:2,models:['ecmwf','gfs']});
  assert.equal(hourly[0].providers.ecmwf.advanced!.dewPoint,0);
  assert.deepEqual(a.pressureMsl,{mean:1005,min:1000,max:1010,count:2,models:['ecmwf','gfs']});
  assert.deepEqual(a.uvIndex,{mean:0,min:0,max:0,count:1,models:['gfs']});
  assert.equal(a.visibility.mean,2500);
  assert.equal(a.windGusts.mean,25);
  assert.equal(hourly[0].providers.jma.advanced!.windGusts,null);
  assert.equal(hourly[0].providers.metno.advanced!.dewPoint,null);
  assert.equal(hourly[2].advanced!.visibility.mean,0);
  assert.equal(hourly[2].advanced!.visibility.count,1);
});

test('missing, malformed and out-of-bounds inputs cannot become zero or best-match data',()=>{
  const {hourly}=aggregateForecast({timezone:'UTC',hourly:{
    time:[t],temperature_2m_gfs_seamless:[10],
    pressure_msl_gfs_seamless:[0],dew_point_2m_gfs_seamless:['4'],
    uv_index_ecmwf_ifs025:[-1],uv_index_best_match:[5],
    visibility_gfs_seamless:[Infinity],wind_gusts_10m_jma_seamless:[501],
  }});
  for (const metric of Object.values(hourly[0].advanced!)) {
    assert.deepEqual(metric,{mean:null,min:null,max:null,count:0,models:[]});
  }
});

test('regional real metrics are aligned by timestamp; current forecast carries current-hour details',()=>{
  const regional={timezone:'Europe/Oslo',hourly:{time:[t+3600],temperature_2m:[5],
    dew_point_2m:[1],pressure_msl:[1012],wind_gusts_10m:[60]}};
  const {hourly}=aggregateForecast(fixture(),regional);
  assert.equal(hourly[0].providers.metno.advanced!.windGusts,null);
  assert.equal(hourly[1].providers.metno.advanced!.windGusts,60);
  assert.deepEqual(hourly[1].advanced!.windGusts.models,['ecmwf','gfs','metno']);
  assert.equal(hourly[1].advanced!.windGusts.mean,50);
  assert.equal(currentForecast(hourly,(t+3600)*1000+1).advanced,hourly[1].advanced);
});

test('next 24-hour extremes only use available means and retain coverage counts',()=>{
  const {hourly}=aggregateForecast(fixture());
  const farther={...hourly[2],time:new Date((t+24*3600)*1000).toISOString()};
  const summary=summarizeAdvancedForecast([...hourly,farther],hourly[0].time);
  assert.deepEqual(summary.uvIndex,{value:2,hours:3});
  assert.deepEqual(summary.windGusts,{value:45,hours:3});
  assert.deepEqual(summary.visibility,{value:0,hours:3});
  assert.deepEqual(summarizeAdvancedForecast([{...hourly[0],advanced:undefined}],hourly[0].time).uvIndex,{value:null,hours:0});
  assert.deepEqual(summarizeAdvancedForecast(hourly,'invalid').windGusts,{value:null,hours:0});
});

test('details card and unit conversion are localized; zero is distinct from no data',()=>{
  const {hourly,daily,fetchedAt}=aggregateForecast(fixture());
  const current=currentForecast(hourly,t*1000+1);
  const data:WeatherAggregatedData={location:{id:'test',name:'Wrocław',region:'',country:'Polska',countryCode:'PL',latitude:51,longitude:17,timezone:'Europe/Warsaw'},
    current,hourly,daily,fetchedAt};
  const pl=renderToStaticMarkup(createElement(AdvancedWeatherCard,{data,tempUnit:'C',windUnit:'kmh',lang:'pl'}));
  assert.match(pl,/Szczegóły prognozy/);
  assert.match(pl,/Ciśnienie na poziomie morza \(MSL\)/);
  assert.match(pl,/1 model · GFS/);
  assert.match(pl,/3\/24 godz. z danymi/);
  assert.match(pl,/2,5 km/);
  const en=renderToStaticMarkup(createElement(AdvancedWeatherCard,{data:{...data,current:{...current,advanced:undefined}},tempUnit:'F',windUnit:'mph',lang:'en'}));
  assert.match(en,/Forecast details/);
  assert.match(en,/No model data/);
  assert.equal(formatAdvancedMetric('dewPoint',0,'F','mph','en'),'32°F');
  assert.equal(formatAdvancedMetric('windGusts',100,'C','mph','en'),'62 mph');
  assert.equal(formatAdvancedMetric('visibility',0,'C','kmh','en'),'0 m');
  assert.equal(formatAdvancedMetric('uvIndex',null,'C','kmh','pl'),'—');
});
