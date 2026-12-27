import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregateForecast, currentForecast, fetchForecastResponse } from '../lib/weather.js';
import type { Location } from '../src/types.js';

test('summary reuses the full forecast and returns only current conditions', async()=>{
  const epoch=Math.floor(Date.now()/3600000)*3600;
  const forecast=aggregateForecast({timezone:'Europe/Warsaw',hourly:{time:[epoch,epoch+3600],temperature_2m_ecmwf_ifs025:[3,4],weather_code_best_match:[2,2]}});
  const location:Location={id:'test',name:'Wrocław',region:'Dolnośląskie',country:'Polska',countryCode:'PL',latitude:51,longitude:17,timezone:'Europe/Warsaw'};
  const data={location,current:currentForecast(forecast.hourly),hourly:forecast.hourly,daily:forecast.daily,fetchedAt:forecast.fetchedAt};
  let calls=0;
  const loader=async () => { calls++; return data; };
  const full=await fetchForecastResponse({},loader);
  assert.equal(full,data);
  const summary=await fetchForecastResponse({summary:'1'},loader);
  assert.deepEqual(summary,{location,current:data.current,fetchedAt:data.fetchedAt});
  assert.equal(calls,2);
  await assert.rejects(fetchForecastResponse({summary:['1','1']},loader),/Invalid summary/);
  await assert.rejects(fetchForecastResponse({summary:'x'},loader),/Invalid summary/);
  assert.equal(calls,2);
});
