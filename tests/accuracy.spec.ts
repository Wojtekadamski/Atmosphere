import { test, expect } from '@playwright/test';
// Keep mocked API/third-party requests deterministic across Chromium/WebKit.
// Real service-worker installation and offline behavior have a dedicated PWA spec.
test.use({serviceWorkers: 'block'});
import { readFile } from 'node:fs/promises';
import { aggregateForecast, currentForecast } from '../lib/weather';
import type { IndependentSources, Location } from '../src/types';
import { ACCURACY_KEY, type AccuracyStore } from '../src/utils/accuracy';

test.use({serviceWorkers:'block',viewport:{width:320,height:700}});
test('opt-in, future forecast capture, later station match, CSV, persistence and delete',async({page})=>{
  const t0=Date.parse('2026-03-20T10:00:00Z'), hour=3_600_000, target=t0+2*hour;
  let now=t0;
  let weatherCalls=0, observationCalls=0;
  const location:Location={id:'wro',name:'Wrocław',country:'Polska',region:'Dolnośląskie',countryCode:'PL',latitude:51.11,longitude:17.03,timezone:'Europe/Warsaw'};
  const time=Array.from({length:96},(_,i)=>(t0+i*hour)/1000);
  const aggregated=aggregateForecast({timezone:location.timezone,hourly:{time,
    temperature_2m_ecmwf_ifs025:time.map(()=>10), temperature_2m_gfs_seamless:time.map(()=>12),
    relative_humidity_2m_ecmwf_ifs025:time.map(()=>80), wind_speed_10m_ecmwf_ifs025:time.map(()=>10),
    weather_code_best_match:time.map(()=>0)
  }},undefined,new Date(t0).toISOString());
  await page.clock.setFixedTime(new Date(t0));
  await page.addInitScript(loc=>{localStorage.setItem('atmosphere_selected_location',JSON.stringify(loc));localStorage.setItem('atmosphere_lang','pl');},location);
  await page.route('**/api/weather?**',route=>{
    weatherCalls++;return route.fulfill({json:{location,...aggregated,current:currentForecast(aggregated.hourly,now)}});
  });
  await page.route('**/api/observations?**',route=>{
    observationCalls++;
    const time=new Date(now).toISOString();
    const data:IndependentSources={observations:[{source:'IMGW',station:'WRO TEST',latitude:51.11,longitude:17.03,distanceKm:0,
      observedAt:time,temperature:8,humidity:null,windSpeed:null,windDirection:null,fieldObservedAt:{temperature:time}}],
      imgw:{status:'available',attribution:'IMGW',warningMap:'https://meteo.imgw.pl/',sourceUrl:'https://danepubliczne.imgw.pl/apiinfo'},
      metar:{status:'unavailable',sourceUrl:'https://aviationweather.gov/data/api/'},metNorway:{status:'disabled',forecast:null}};
    return route.fulfill({json:data});
  });
  // Every relevant data request is mocked; no live weather or MET calls.
  await page.route('**/api/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/api/weather'||path==='/api/observations')return route.fallback();
    return route.fulfill({status:404,json:{error:'No external request in accuracy smoke test'}});
  });
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  const history=()=>page.evaluate(key=>{const s=localStorage.getItem(key);return s?JSON.parse(s) as AccuracyStore:null;},ACCURACY_KEY);
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Wrocław'})).toBeVisible();
  await page.getByRole('button',{name:'Analiza',exact:true}).click();
  const card=page.getByRole('region',{name:'Trafność modeli w czasie'});
  await expect(card).toBeVisible();
  await expect(page.getByText('WRO TEST',{exact:false})).toBeVisible();
  expect(await history()).toBeNull();
  const previousObservationCalls=observationCalls;
  await card.getByRole('button',{name:'Włącz zapis dla tej lokalizacji'}).click();
  await expect.poll(async()=>(await history())?.locations[0]?.cases.length??0).toBeGreaterThan(0);
  expect(weatherCalls).toBeGreaterThanOrEqual(2);
  expect(observationCalls).toBe(previousObservationCalls); // enabling records forecast, no new observation request
  const callCount=weatherCalls;
  await card.getByRole('button',{name:'Odśwież prognozę do historii'}).click();
  await expect.poll(()=>weatherCalls).toBeGreaterThan(callCount);
  expect(observationCalls).toBe(previousObservationCalls);
  const captured=(await history())!.locations[0];
  const saved=captured.cases.find(c=>c.validAt===target&&c.band==='1-<6h')!;
  expect(saved).toBeDefined();
  expect(saved.matches).toHaveLength(0);
  expect(saved.forecast.ecmwf?.temperature).toBe(10);

  now=target;await page.clock.setFixedTime(new Date(now));
  await page.getByRole('button',{name:'Odśwież obserwacje'}).click();
  await expect.poll(async()=>(await history())?.locations[0]?.cases.find(c=>c.validAt===target)?.matches.length??0).toBe(1);
  await expect(card.getByText('ECMWF IFS',{exact:true})).toBeVisible();
  await expect(card.getByText('NOAA GFS',{exact:true})).toBeVisible();
  await expect(card.getByText('Liczba par: 1 · Wstępne').first()).toBeVisible();
  const download=page.waitForEvent('download');
  await card.getByRole('button',{name:'Eksportuj pary do CSV'}).click();
  const file=await download;
  expect(file.suggestedFilename()).toBe('atmosphere-accuracy.csv');
  const csv=await readFile(await file.path(),'utf8');
  expect(csv).toContain('"ecmwf",10,8,2');
  expect(csv).toContain('"gfs",12,8,4');
  expect(csv).toContain('"2026-03-20T12:00:00.000Z"');
  expect(csv).not.toContain('location_lat');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(2);

  await page.getByRole('button',{name:'Odśwież obserwacje'}).click();
  await expect.poll(async()=>(await history())?.locations[0]?.cases.find(c=>c.validAt===target)?.matches.length??0).toBe(1);
  await card.getByRole('button',{name:'Wstrzymaj zapis'}).click();
  expect((await history())?.locations[0].enabled).toBe(false);
  await page.reload();
  await page.getByRole('button',{name:'Analiza',exact:true}).click();
  await expect(card.getByText('ECMWF IFS',{exact:true})).toBeVisible();
  expect((await history())?.locations[0].enabled).toBe(false);
  page.once('dialog',dialog=>dialog.accept());
  await card.getByRole('button',{name:'Usuń tę historię'}).click();
  await expect.poll(history).toBeNull();
  expect(errors).toEqual([]);
});
