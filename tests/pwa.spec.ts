import { test, expect, devices } from '@playwright/test';

test('iPhone installation guide, touch layout and manifest', async ({ browser, baseURL }) => {
  const {defaultBrowserType, ...iphone} = devices['iPhone 13'];
  const ctx = await browser.newContext({...iphone, baseURL, serviceWorkers:'block'});
  const page = await ctx.newPage();
  await page.addInitScript(()=>localStorage.setItem('atmosphere_lang','pl'));
  await page.route('**/api/**',route=>route.fulfill({status:503,json:{error:'fixture offline'}}));
  await page.goto('/');
  const button = page.getByRole('button',{name:'Zainstaluj aplikację'});
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.getByText('Otwórz tę stronę w Safari.',{exact:false})).toBeVisible();
  await expect(page.locator('input')).toHaveCSS('font-size','16px');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(2);
  const manifest = await (await ctx.request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.scope).toBe('/');
  for (const icon of manifest.icons) {
    const reply = await ctx.request.get(icon.src);
    expect(reply.ok()).toBe(true);
    expect(reply.headers()['content-type']).toContain('image/png');
  }
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href','/icons/atmosphere-180.png');
  await ctx.close();
});

test('already installed standalone app hides install guide', async ({page})=>{
  await page.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
  await page.route('**/api/**',route=>route.fulfill({status:503,json:{error:'fixture offline'}}));
  await page.goto('/');
  await expect(page.getByRole('button',{name:'Install app'})).toHaveCount(0);
});

test('Android shell hides install guide', async ({browser,baseURL})=>{
  const ctx=await browser.newContext({baseURL,userAgent:'Mozilla/5.0 (Linux; Android 15) AtmosphereAndroid'});
  const page=await ctx.newPage();
  await page.route('**/api/**',route=>route.fulfill({status:503,json:{error:'fixture offline'}}));
  await page.goto('/');
  await expect(page.getByRole('button',{name:'Install app'})).toHaveCount(0);
  await ctx.close();
});

test('offline shell reloads, never caches weather or GPS API', async ({page,context})=>{
  await page.route('**/api/**',route=>route.fulfill({status:503,json:{error:'fixture offline'}}));
  await page.goto('/');
  await page.waitForFunction(()=>navigator.serviceWorker.controller !== null);
  const paths = await page.evaluate(async () => {
    const keys=await caches.keys();
    const cache=await caches.open(keys.find(key=>key.startsWith('atmosphere-shell-'))!);
    return (await cache.keys()).map(request=>new URL(request.url).pathname);
  });
  expect(paths).toContain('/');
  expect(paths).toContain('/manifest.webmanifest');
  expect(paths.some(path=>path.startsWith('/api/'))).toBe(false);
  await page.unrouteAll();
  await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await expect(page.getByRole('status')).toContainText('Offline. Weather data is not being updated.');
  await expect(page.getByRole('button',{name:'Install app'})).toBeVisible();
  const apiCached = await page.evaluate(async()=> {
    const keys=await caches.keys();
    const paths=(await Promise.all(keys.map(async key=>(await (await caches.open(key)).keys()).map(q=>q.url)))).flat();
    return paths.some(path=>new URL(path).pathname.startsWith('/api/'));
  });
  expect(apiCached).toBe(false);
});
