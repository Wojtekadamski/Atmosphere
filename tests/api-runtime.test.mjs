import { test } from 'node:test';
import assert from 'node:assert/strict';

// Exercise the emitted files with the real Node ESM resolver (not tsx or
// esbuild), just as Vercel invokes compiled functions. Missing .js extensions
// cause module loading to fail before a handler can return any response.
import weather from '../api-runtime-dist/api/weather.js';
import search from '../api-runtime-dist/api/search.js';
import gps from '../api-runtime-dist/api/reverse-geocode.js';
import observations from '../api-runtime-dist/api/observations.js';
import mapWeather from '../api-runtime-dist/api/map-weather.js';
import warnings from '../api-runtime-dist/api/warnings.js';

const invoke=async(handler,method,query)=>{
  let status,body;
  const headers={};
  const res={status(n){status=n;return this;},setHeader(k,v){headers[k]=v;},json(v){body=v;}};
  await handler({method,query},res);
  return {status,body,headers};
};

test('all compiled Node ESM handlers load and reject invalid methods',async()=>{
  for(const handler of [weather,search,gps,observations,mapWeather,warnings]){
    const response=await invoke(handler,'POST',{});
    assert.equal(response.status,405);
    assert.equal(response.headers.Allow,'GET');
  }
});
test('compiled endpoints support successful and invalid requests without network',async()=>{
  assert.equal((await invoke(weather,'GET',{lat:'q',lon:'17'})).status,400);
  assert.equal((await invoke(weather,'GET',{lat:'51',lon:'17',summary:'x'})).status,400);
  assert.equal((await invoke(observations,'GET',{lat:'91',lon:'0'})).status,400);
  assert.equal((await invoke(mapWeather,'GET',{lat:'q',lon:'17'})).status,400);
  assert.equal((await invoke(warnings,'GET',{lat:'q',lon:'17'})).status,400);
  const outside=await invoke(warnings,'GET',{lat:'35.67',lon:'139.65',countryCode:'JP'});
  assert.equal(outside.status,200);assert.equal(outside.body.status,'outsidePoland');
  const city=await invoke(search,'GET',{q:'a'});
  assert.equal(city.status,200);assert.deepEqual(city.body.results,[]);
  const result=await invoke(gps,'GET',{lat:'51.11',lon:'17.03',lang:'pl'});
  assert.equal(result.status,200);
  assert.equal(result.body.location.latitude,51.11);
  assert.match(result.body.location.name,/GPS/);
});
