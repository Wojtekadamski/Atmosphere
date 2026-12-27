import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregateForecast, currentForecast, fetchForecastResponse } from '../lib/weather.js';
import type { Location } from '../src/types.js';

test('summary reuses the full forecast and returns only current conditions', async()=>{
  const epoch=Math.floor(Date.now()/3600000)*3600;
  const forecast=aggregateForecast({timezone:'Europe/Warsaw',hourly:{time:Array.from({length:10},(_,i)=>epoch+(i-1)*3600),temperature_2m_ecmwf_ifs025:[2,3,4,5,6,7,8,9,10,11],weather_code_best_match:Array(10).fill(2)}});
  const location:Location={id:'test',name:'Wrocław',region:'Dolnośląskie',country:'Polska',countryCode:'PL',latitude:51,longitude:17,timezone:'Europe/Warsaw'};
  const data={location,current:currentForecast(forecast.hourly),hourly:forecast.hourly,daily:forecast.daily,fetchedAt:forecast.fetchedAt};
  let calls=0;
  const loader=async () => { calls++; return data; };
  const full=await fetchForecastResponse({},loader);
  assert.equal(full,data);
  const summary=await fetchForecastResponse({summary:'1'},loader);
  assert.deepEqual(summary,{location,current:data.current,fetchedAt:data.fetchedAt,nextHours:data.hourly
    .filter(hour=>Date.parse(hour.time)>Date.parse(data.current.time)).slice(0,6)
    .map(({time,displayTime,averageTemp,weatherCode,averageRainProb,averageWindSpeed})=>({time,displayTime,averageTemp,weatherCode,averageRainProb,averageWindSpeed}))});
  assert.equal('nextHours' in summary && summary.nextHours.length,6);
  assert.equal('nextHours' in summary && summary.nextHours[0].averageTemp,4);
  assert.equal('nextHours' in summary && summary.nextHours[0].averageRainProb,null);
  assert.equal(calls,2);
  await assert.rejects(fetchForecastResponse({summary:['1','1']},loader),/Invalid summary/);
  await assert.rejects(fetchForecastResponse({summary:'x'},loader),/Invalid summary/);
  assert.equal(calls,2);
});
