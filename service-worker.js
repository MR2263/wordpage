const APP_VERSION = /* APP_VERSION */ null;
const APP_FILES = /* APP_FILES */ [];
const base = self.registration.scope;
const cachePrefix = 'wordpage:' + new URL(base).pathname + ':';
const APP_CACHE = cachePrefix + 'app-' + APP_VERSION;
const MODEL_CACHE = cachePrefix + 'models-ppocrv6-tiny-v2';
const modelFiles = new Set(['ocr/det.onnx', 'ocr/rec.onnx', 'ocr/dictionary.txt',
  'ocr/ort-wasm-simd-threaded.wasm.pack']);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(APP_CACHE).then(cache => cache.addAll(APP_FILES.map(file => new URL(file, base))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key =>
    key.startsWith(cachePrefix + 'app-') && key !== APP_CACHE).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.method !== 'GET' || !request.url.startsWith(base)) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(APP_CACHE);
      return cache.match(new URL('index.html', base));
    }));
    return;
  }
  const isModel = modelFiles.has(request.url.slice(base.length));
  const fetchAndCache = (async () => {
    const cache = await caches.open(isModel ? MODEL_CACHE : APP_CACHE);
    const existing = request.cache === 'reload' ? null : await cache.match(request.url, {ignoreVary: true});
    if (existing) return {response: existing};
    const response = await fetch(request);
    const stored = response.ok ? cache.put(request, response.clone()).catch(error =>
      console.warn('无法保存离线组件', error)) : undefined;
    return {response, stored};
  })();
  event.respondWith(fetchAndCache.then(result => result.response));
  event.waitUntil(fetchAndCache.then(result => result.stored, () => {}));
});
