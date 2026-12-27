import { test, expect } from '@playwright/test';
import { aggregateForecast, currentForecast } from '../lib/weather.js';
import type { Location } from '../src/types.js';

// Route-based feature tests must not be controlled by the app's PWA service worker.
// Actual service worker installation and offline behavior are tested separately in pwa.spec.ts.
test.use({ serviceWorkers: 'block' });

// External tiles and metadata are intercepted before navigation: never automate scans of real services.
const location:Location={id:'map-wroclaw',name:'Wrocław',region:'Dolnośląskie',country:'Polska',countryCode:'PL',latitude:51.11,longitude:17.03,timezone:'Europe/Warsaw'};
const h=Math.floor(Date.now()/3600000)*3600;
const times=Array.from({length:168},(_,i)=>h+i*3600);
const forecast=aggregateForecast({timezone:location.timezone,hourly:{time:times,temperature_2m_ecmwf_ifs025:times.map(()=>10),wind_speed_10m_ecmwf_ifs025:times.map(()=>14),wind_direction_10m_ecmwf_ifs025:times.map(()=>270)}});
const body={location,current:currentForecast(forecast.hourly),hourly:forecast.hourly,daily:forecast.daily,fetchedAt:forecast.fetchedAt};
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a36QAAAAASUVORK5CYII=','base64');

test('mobile map is lazy, model and radar timeline use real returned frames, no overflow',async({page})=>{
  const errors:string[]=[];page.on('pageerror',err=>errors.push(err.message));
  await page.setViewportSize({width:320,height:800});
  await page.addInitScript(loc=>{localStorage.setItem('atmosphere_selected_location',JSON.stringify(loc));localStorage.setItem('atmosphere_lang','pl');},location);
  let baseCalls=0,gridCalls=0,radarCalls=0,metadataCalls=0;
  const baseZooms=new Set<string>();
  await page.route('https://tile.openstreetmap.org/**',r=>{baseCalls++;baseZooms.add(new URL(r.request().url()).pathname.split('/')[1]);return r.fulfill({contentType:'image/png',body:pixel});});
  await page.route('https://tilecache.rainviewer.com/**',r=>{radarCalls++;return r.fulfill({contentType:'image/png',body:pixel});});
  await page.route('https://api.rainviewer.com/**',r=>{metadataCalls++;const t=Math.floor(Date.now()/1000)-60;return r.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{host:'https://tilecache.rainviewer.com',generated:t+10,radar:{past:[{time:t-600,path:'/v2/radar/first'},{time:t,path:'/v2/radar/latest'}]}}});});
  // Block all other API routes to avoid any real backend weather calls from optional cards.
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'fixture unavailable'}}));
  await page.route('**/api/weather?**',r=>r.fulfill({json:body}));
  await page.route('**/api/map-weather?**',r=>{gridCalls++;const q=new URL(r.request().url()).searchParams;expect(q.get('lat')?.split(',').length).toBeLessThanOrEqual(9);expect(q.get('lat')).toMatch(/^-?\d+\.\d(?:,-?\d+\.\d)*$/);return r.fulfill({json:{model:'DWD ICON',fetchedAt:new Date().toISOString(),times:[h,h+3600],points:[{latitude:51.12,longitude:17.03,hourly:[{time:h,cloudCover:100,windSpeed:10,windDirection:270},{time:h+3600,cloudCover:20,windSpeed:0,windDirection:null}]}]}});});
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Wrocław'})).toBeVisible();
  expect(baseCalls).toBe(0);expect(gridCalls).toBe(0);expect(metadataCalls).toBe(0);
  await page.getByRole('button',{name:'Mapa',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Mapa pogody'})).toBeVisible();
  await expect.poll(()=>baseCalls).toBeGreaterThan(0);
  expect(gridCalls).toBe(0);expect(metadataCalls).toBe(0);
  await page.getByRole('button',{name:'Powiększ',exact:true}).click();
  await expect.poll(()=>baseZooms.has('7')).toBe(true);
  await page.getByRole('button',{name:'Wycentruj',exact:true}).click();
  await page.getByRole('button',{name:'Zachmurzenie',exact:true}).click();
  await page.getByRole('button',{name:'Pobierz punkty prognozy dla widoku'}).click();
  await expect(page.locator('.atmosphere-model-marker')).toHaveText('100%');
  expect(gridCalls).toBe(1);
  await page.getByRole('button',{name:'Następna klatka'}).click();
  await expect(page.locator('.atmosphere-model-marker')).toHaveText('20%');
  await page.getByRole('button',{name:'Wiatr',exact:true}).click();
  await expect(page.locator('.atmosphere-model-marker')).toHaveText('0 km/h');
  await page.getByRole('button',{name:'Radar opadów',exact:true}).click();
  expect(metadataCalls).toBe(0);expect(radarCalls).toBe(0);
  await page.getByRole('button',{name:'Włącz radar RainViewer'}).click();
  await expect(page.getByRole('link',{name:'Weather data by RainViewer'})).toBeVisible();
  await expect.poll(()=>radarCalls).toBeGreaterThan(0);expect(metadataCalls).toBe(1);
  const slider=page.getByRole('slider',{name:'Wybierz czas'});
  await expect(slider).toHaveValue('1');
  await page.getByRole('button',{name:'Poprzednia klatka'}).click();await expect(slider).toHaveValue('0');
  await expect(page.getByRole('button',{name:'Odtwórz'})).toBeEnabled();
  await page.getByRole('button',{name:'Odtwórz'}).click();await expect(slider).toHaveValue('1',{timeout:6000});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(2);
  await page.getByRole('button',{name:'Prognoza',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Mapa pogody'})).toHaveCount(0);
  expect(errors).toEqual([]);
});
