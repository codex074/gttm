import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function pwaServiceWorker(): Plugin {
  let base = '/';

  return {
    name: 'pwa-service-worker',
    apply: 'build',
    configResolved(config) {
      base = config.base.endsWith('/') ? config.base : `${config.base}/`;
    },
    generateBundle(_options, bundle) {
      const generatedFiles = Object.values(bundle)
        .map((item) => `${base}${item.fileName}`)
        .filter((fileName) => !fileName.endsWith('.map'));
      const appShell = [
        base,
        `${base}index.html`,
        `${base}manifest.webmanifest`,
        `${base}icons/pwa/app-icon-192.png`,
        `${base}icons/pwa/app-icon-512.png`,
        `${base}icons/pwa/apple-touch-icon.png`,
        ...generatedFiles,
      ];
      const uniqueAppShell = [...new Set(appShell)];
      const fingerprint = `${uniqueAppShell.join('|')}|${Date.now()}`
        .split('')
        .reduce((hash, character) => ((hash << 5) - hash + character.charCodeAt(0)) | 0, 0)
        .toString(36);

      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: `
const CACHE_PREFIX = 'dime-port-pwa-';
const CACHE_NAME = CACHE_PREFIX + '${fingerprint}';
const APP_SHELL = ${JSON.stringify(uniqueAppShell)};
const INDEX_URL = '${base}index.html';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(async () => (
          (await caches.match(request))
          || (await caches.match(INDEX_URL))
          || Response.error()
        )),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(async (cached) => {
      if (cached) return cached;

      const response = await fetch(request);
      if (response.ok) {
        const copy = response.clone();
        void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      }
      return response;
    }),
  );
});
`,
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), pwaServiceWorker()],
});
