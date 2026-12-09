/// <reference lib="webworker" />
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';
import { NetworkFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

declare let self: ServiceWorkerGlobalScope;

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// SPA navigation
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html'), { denylist: [/^\/api\//] }));

// Reference data the logging screens need offline: foods, saved meals, settings
registerRoute(
  ({ url, request }) =>
    request.method === 'GET' && /^\/api\/(foods|meals\/saved|settings)(\/|$|\?)/.test(url.pathname),
  new NetworkFirst({
    cacheName: 'api-reference',
    networkTimeoutSeconds: 5,
    plugins: [new ExpirationPlugin({ maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 * 30 }), new CacheableResponsePlugin({ statuses: [200] })],
  })
);

// Day summaries: show the last copy when offline
registerRoute(
  ({ url, request }) => request.method === 'GET' && url.pathname.startsWith('/api/summary'),
  new NetworkFirst({
    cacheName: 'api-summary',
    networkTimeoutSeconds: 5,
    plugins: [new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 7 }), new CacheableResponsePlugin({ statuses: [200] })],
  })
);

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});
