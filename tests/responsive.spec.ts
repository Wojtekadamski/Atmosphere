import { test, expect } from '@playwright/test';
// Keep mocked API/third-party requests deterministic across Chromium/WebKit.
// Real service-worker installation and offline behavior have a dedicated PWA spec.
test.use({serviceWorkers: 'block'});
import { aggregateForecast, currentForecast } from '../lib/weather';
import { TRANSLATIONS } from '../src/constants/translations';
import type { Location } from '../src/types';

const location:Location = { id:'test-wroclaw',name:'Wrocław',region:'Dolnośląskie',country:'Polska',countryCode:'PL',latitude:51.11,longitude:17.03,timezone:'Europe/Warsaw' };
const start = Math.floor(Date.now()/86400000)*86400;
const time = Array.from({length:168},(_,i)=>start+i*3600);
const forecast = aggregateForecast({timezone:location.timezone,hourly:{
  time,temperature_2m_ecmwf_ifs025:time.map((_,i)=>10+Math.sin(i/4)*4),
  temperature_2m_gfs_seamless:time.map((_,i)=>11+Math.sin(i/4)*4),
  precipitation_probability_ecmwf_ifs025:time.map((_,i)=>i%20),
  precipitation_ecmwf_ifs025:time.map((_,i)=>i%3/10),
  wind_speed_10m_ecmwf_ifs025:time.map(()=>10),wind_direction_10m_ecmwf_ifs025:time.map(()=>359),
  weather_code_best_match:time.map(()=>2),
  pressure_msl_ecmwf_ifs025:time.map(()=>1020),dew_point_2m_ecmwf_ifs025:time.map(()=>6.3),uv_index_gfs_seamless:time.map(()=>1.2),visibility_ukmo_seamless:time.map(()=>8000),wind_gusts_10m_ecmwf_ifs025:time.map(()=>19),
}});
const body={location,current:currentForecast(forecast.hourly),hourly:forecast.hourly,daily:forecast.daily,fetchedAt:forecast.fetchedAt};

for (const [width,height] of [[320,568],[375,812],[430,932],[768,1024],[1024,768],[1440,900]]) {
  test(`responsive ${width}×${height}`,async({page},testInfo)=>{
    await page.setViewportSize({width,height});
    await page.addInitScript(loc=>{localStorage.setItem('atmosphere_selected_location', JSON.stringify(loc));localStorage.setItem('atmosphere_lang','pl');},location);
    await page.route('**/api/weather?**',route=>route.fulfill({json:body}));
    // Never use live official warning, radar or basemap services in UI tests.
    let warningsRequests=0;
    await page.route('**/api/warnings?**',route=>{
      warningsRequests++;
      return route.fulfill({json:{status:'available',countyCode:'0264',checkedAt:new Date().toISOString(),
        warnings:[{id:'fixture',event:'Testowe oblodzenie',degree:1,text:'Dane testowe, nie prawdziwe ostrzeżenie.',comment:'',office:'Test',probability:80,
        validFrom:new Date(Date.now()-3600000).toISOString(),validUntil:new Date(Date.now()+3600000).toISOString(),publishedAt:new Date().toISOString()}],
        sourceUrl:'https://danepubliczne.imgw.pl/apiinfo',warningMap:'https://meteo.imgw.pl/',attribution:'IMGW-PIB (fixture)',
        countyBoundary:{source:'PRG fixture',sourceUrl:'https://www.geoportal.gov.pl/',documentationUrl:'https://www.geoportal.gov.pl/',layerDate:'fixture',retrievedDate:'fixture',reviewDate:'fixture',expiresAt:new Date(Date.now()+3600000).toISOString(),method:'fixture',verifiedCounties:380}}});
    });
    await page.route('https://tile.openstreetmap.org/**',route=>route.fulfill({
      contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a36QAAAAASUVORK5CYII=','base64')
    }));
    await page.route('**/api/observations?**',route=>route.fulfill({json:{
      observations:[{source:'IMGW',station:'WROCŁAW-STRACHOWICE',latitude:51.10,longitude:16.90,distanceKm:9.1,observedAt:new Date().toISOString(),temperature:10,humidity:82,windSpeed:14,windDirection:270,precipitation:0,precipitationPeriod:'10 min',fieldObservedAt:{temperature:new Date().toISOString()}},{source:'NOAA METAR',station:'EPWR',latitude:51.10,longitude:16.90,distanceKm:9.1,observedAt:new Date().toISOString(),temperature:11,humidity:80,humidityDerived:true,windSpeed:18,windDirection:270}],
      imgw:{status:'available',attribution:'Źródłem pochodzenia danych jest Instytut Meteorologii i Gospodarki Wodnej – Państwowy Instytut Badawczy. Dane Instytutu Meteorologii i Gospodarki Wodnej – Państwowego Instytutu Badawczego zostały przetworzone.',warningMap:'https://meteo.imgw.pl/',sourceUrl:'https://danepubliczne.imgw.pl/apiinfo'},
      metar:{status:'available',sourceUrl:'https://aviationweather.gov/data/api/'},metNorway:{status:'disabled',forecast:null}
    }}));

    const errors:string[]=[];page.on('pageerror',err=>errors.push(err.message));
    await page.goto('/');
    await expect(page.getByRole('heading',{name:'Wrocław'})).toBeVisible();
    await expect(page.getByRole('heading',{name:'Prognoza a rzeczywistość'})).toHaveCount(0);
    await page.getByRole('button',{name:'Analiza',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Prognoza a rzeczywistość'})).toBeVisible();
    await expect(page.getByText('WROCŁAW-STRACHOWICE',{exact:false})).toBeVisible();
    if(width === 375) {
      const advanced=page.getByTestId('advanced-weather');
      await advanced.locator('summary').click();
      await expect(advanced.locator('[data-metric="pressureMsl"]')).toContainText('hPa');
      await expect(advanced.locator('[data-metric="pressureMsl"]')).not.toHaveText('—');
      await expect(page.getByRole('heading',{name:'Trafność modeli w czasie'})).toBeVisible();
    }
    await page.getByRole('button',{name:'Prognoza',exact:true}).click();
    await expect(page.getByTestId('hourly-chart-scroll')).toBeVisible();
    await expect(page.locator('.recharts-wrapper').first()).toBeVisible();
    // The main page must fit the viewport; only the forecast strip and long-range graph may scroll internally.
    const overflow = async()=>page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
    if (await overflow()>2) console.log(await page.evaluate(()=>Array.from(document.querySelectorAll('body *')).flatMap(el=>{
      const r=el.getBoundingClientRect();
      if(r.right<=innerWidth+2||r.width<5) return [];
      let clipped=false;for(let parent=el.parentElement;parent;parent=parent.parentElement){if(['hidden','auto','scroll','clip'].includes(getComputedStyle(parent).overflowX)){clipped=true;break;}}
      return clipped?[]:[{tag:el.tagName,cls:String(el.className).slice(0,100),right:Math.round(r.right),width:Math.round(r.width),text:el.textContent?.slice(0,60)}];
    }).slice(0,20)));
    expect(await overflow()).toBeLessThanOrEqual(2);
    if(width === 375) {
      await page.getByRole('button',{name:'Ustawienia',exact:true}).click();
      await expect(page.getByRole('heading',{name:'Ustawienia aplikacji'})).toBeVisible();
      await page.getByLabel('Motyw',{exact:true}).selectOption('dark');
      await expect(page.locator('html')).toHaveClass(/dark/);
      await page.getByLabel('Obserwacje stacji',{exact:true}).check();
      await page.getByRole('button',{name:'Prognoza',exact:true}).click();
      await expect(page.getByRole('heading',{name:'Prognoza a rzeczywistość'})).toBeVisible();
      await page.reload();
      await expect(page.locator('html')).toHaveClass(/dark/);
      await expect(page.getByRole('heading',{name:'Prognoza a rzeczywistość'})).toBeVisible();
      await page.getByRole('button',{name:'Ustawienia',exact:true}).click();
      await page.getByLabel('Motyw',{exact:true}).selectOption('system');
      await page.getByLabel('Obserwacje stacji',{exact:true}).uncheck();
      await page.getByRole('button',{name:'Prognoza',exact:true}).click();
      expect(warningsRequests).toBe(0);
      await page.getByRole('button',{name:'Alerty',exact:true}).click();
      await expect(page.getByRole('heading',{name:'Alerty pogodowe'})).toBeVisible();
      await expect(page.getByText('Testowe oblodzenie',{exact:false})).toBeVisible();
      if(await page.getByRole('button',{name:'Dodaj do ulubionych',exact:true}).count()) await page.getByRole('button',{name:'Dodaj do ulubionych',exact:true}).click();
      await page.getByText('Ustawienia alertów',{exact:true}).click();
      const threshold=page.getByLabel('Średnia prędkość wiatru ≥ (km/h)');
      await threshold.fill('5');
      await threshold.blur();
      await page.getByRole('button',{name:'Prognoza',exact:true}).click();
      await expect(page.getByRole('button',{name:/Moje alerty z prognozy.*Silny wiatr/})).toBeVisible();
      await page.getByRole('button',{name:'Mapa',exact:true}).click();
      await expect(page.getByRole('heading',{name:'Mapa pogody'})).toBeVisible();
      await expect(page.locator('.leaflet-container')).toBeVisible();
      expect(await overflow()).toBeLessThanOrEqual(2);
      await page.getByRole('button',{name:'Prognoza',exact:true}).click();
    }
    if(width < 768) {
      const touchPanel=page.getByTestId('hourly-touch-details');
      await expect(touchPanel).toBeVisible();
      const selected=page.getByTestId('hourly-selected-time');
      const initial=await selected.textContent();
      await page.getByRole('button',{name:'Następna godzina'}).click();
      await expect(selected).not.toHaveText(initial!);
      const chart=page.getByTestId('hourly-chart-scroll');
      const grid=chart.locator('.recharts-cartesian-grid').first();
      await grid.scrollIntoViewIfNeeded();
      const box=await grid.boundingBox();
      expect(box).not.toBeNull();
      const previous=await selected.textContent();
      const x=box!.x + box!.width * .80, y=box!.y+box!.height*.5;
      if(await page.evaluate(()=>navigator.maxTouchPoints>0)) await page.touchscreen.tap(x,y);
      else await page.mouse.click(x,y);
      await expect(selected).not.toHaveText(previous!);
      const chosen=await selected.textContent();
      const slider=touchPanel.getByRole('slider');
      await slider.focus();
      await slider.press('ArrowLeft');
      await expect(selected).not.toHaveText(chosen!);
      await expect(chart.locator('.recharts-tooltip-wrapper')).not.toBeVisible();
      const ticks=await chart.locator('.recharts-yAxis .recharts-cartesian-axis-tick-value').allTextContents();
      expect(ticks.every(tick=>tick.length<=8)).toBe(true);
      await touchPanel.locator('summary').click();
      await expect(touchPanel.getByTestId('hourly-provider-details')).toBeVisible();
      expect(await overflow()).toBeLessThanOrEqual(2);
      await touchPanel.locator('summary').click();
    }
    await page.getByRole('button',{name:TRANSLATIONS.pl.viewAllProviders,exact:true}).click();
    await expect(page.locator('.recharts-wrapper').first()).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(2);
    await page.getByRole('button',{name:TRANSLATIONS.pl.range72h,exact:true}).click();
    const plot=page.getByTestId('hourly-chart-scroll');
    await expect(plot).toBeVisible();
    if(width<600) expect(await plot.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(true);
    expect(await overflow()).toBeLessThanOrEqual(2);
    await page.getByRole('button',{name:TRANSLATIONS.pl.viewCombined,exact:true}).click();
    expect(errors).toEqual([]);
    await page.screenshot({path:testInfo.outputPath(`atmosphere-${width}.png`),fullPage:true});
  });
}

test('responsive 375: open warnings expire without another request',async({page})=>{
  const now=Date.now(),expiry=now+120_000;
  await page.setViewportSize({width:375,height:812});
  await page.clock.install({time:new Date(now)});
  await page.addInitScript(loc=>{localStorage.setItem('atmosphere_selected_location', JSON.stringify(loc));localStorage.setItem('atmosphere_lang','pl');},location);
  await page.route('**/api/weather?**',route=>route.fulfill({json:body}));
  let requests=0;
  await page.route('**/api/warnings?**',route=>{
    requests++;
    return route.fulfill({json:{status:'available',countyCode:'0264',checkedAt:new Date(now).toISOString(),
      warnings:[],sourceUrl:'https://danepubliczne.imgw.pl/apiinfo',warningMap:'https://meteo.imgw.pl/',attribution:'IMGW-PIB (fixture)',
      countyBoundary:{source:'PRG fixture',sourceUrl:'https://www.geoportal.gov.pl/',documentationUrl:'https://www.geoportal.gov.pl/',layerDate:'fixture',retrievedDate:'fixture',reviewDate:'fixture',expiresAt:new Date(expiry).toISOString(),method:'fixture',verifiedCounties:380}}});
  });
  await page.goto('/');
  await page.getByRole('button',{name:'Alerty',exact:true}).click();
  const old=page.getByText('W pobranej liście nie ma aktywnych lub przyszłych ostrzeżeń',{exact:false});
  await expect(old).toBeVisible();
  expect(requests).toBe(1);
  await page.clock.fastForward(121_000);
  await expect(page.getByText('Migawka granic powiatów wymaga aktualizacji',{exact:false})).toBeVisible();
  await expect(old).toHaveCount(0);
  expect(requests).toBe(1);
  await expect(page.getByRole('link',{name:'Zobacz aktualną mapę IMGW-PIB'})).toBeVisible();
});
