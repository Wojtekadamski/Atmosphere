import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

// Cache only versioned application resources; API data (including precise GPS)
// is deliberately never retained in a service-worker cache.
export function atmospherePwa(): Plugin {
  return {
    name: 'atmosphere-pwa',
    apply: 'build',
    generateBundle(_options, bundle) {
      const assets = Object.keys(bundle).filter(name => /^assets\//.test(name)).sort();
      const precache = ['/', '/manifest.webmanifest', '/icons/atmosphere.svg',
        '/icons/atmosphere-180.png', '/icons/atmosphere-192.png', '/icons/atmosphere-512.png',
        ...assets.map(name => '/' + name)];
      const fingerprint = createHash('sha256').update(JSON.stringify(precache));
      for (const asset of precache.filter(url => url.startsWith('/icons/') || url === '/manifest.webmanifest')) {
        fingerprint.update(readFileSync('public' + asset));
      }
      fingerprint.update(readFileSync('index.html'));
      const hash = fingerprint.digest('hex').slice(0, 16);
      this.emitFile({ type:'asset', fileName:'sw.js', source: `
const CACHE = 'atmosphere-shell-${hash}';
const SHELL = ${JSON.stringify(precache)};
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL.map(url =>
    new Request(url, {cache:'reload'})))));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('atmosphere-shell-') && key !== CACHE)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () =>
      (await (await caches.open(CACHE)).match('/')) || Response.error()));
    return;
  }
  if (SHELL.includes(url.pathname) && !url.search) {
    event.respondWith(caches.open(CACHE).then(cache =>
      cache.match(request)).then(cached => cached || fetch(request)));
  }
});
` });
    }
  };
}
