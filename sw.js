// NORTH Web v0.06 — scope-specific, explicit offline cache.
'use strict';
const ROOT = new URL('./', self.location.href).href;
const PREFIX = 'north-web:' + ROOT + ':';
const CACHE = PREFIX + 'v006';
const LEGACY = 'north-v005';
const FILES = ['./','./index.html','./manifest-v04.json','./north-v04-192.png','./north-v04-512.png'].map(path => new URL(path, ROOT).href);
const ALLOWED = new Set(FILES);
const PAGES = new Set(FILES.slice(0, 2));

function isExpected(response, url) {
  if (!response || response.status !== 200 || response.redirected || response.url !== url || response.type !== 'basic') return false;
  const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (PAGES.has(url)) return mime === 'text/html';
  if (url.endsWith('.json')) return mime === 'application/json' || mime === 'application/manifest+json';
  return mime === 'image/png';
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // A failed update leaves the previous worker in place.
    const responses = await Promise.all(FILES.map(async url => {
      const response = await fetch(url, {cache:'reload', redirect:'error', credentials:'same-origin'});
      if (!isExpected(response, url)) throw new Error('Invalid NORTH offline resource');
      return response;
    }));
    const cache = await caches.open(CACHE);
    await Promise.all(FILES.map((url, i) => cache.put(url, responses[i])));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(PREFIX) && name !== CACHE).map(name => caches.delete(name)));
    // The old cache name was shared by origin. Delete only this app's known entries.
    if (names.includes(LEGACY)) {
      const legacy = await caches.open(LEGACY);
      await Promise.all(FILES.map(url => legacy.delete(url)));
      // Leave any unrelated entries untouched.
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  // Only exact, same-origin app URLs (no tests, query variants, or arbitrary pages).
  if (request.method !== 'GET' || !ALLOWED.has(request.url)) return;
  if (request.mode === 'navigate' && !PAGES.has(request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (isExpected(response, request.url)) {
        // Cache each exact URL under its own key, never the root as a catch-all.
        try { await cache.put(request.url, response.clone()); } catch {}
      }
      return response;
    } catch (error) {
      const saved = await cache.match(request.url);
      if (saved) return saved;
      throw error;
    }
  })());
});
