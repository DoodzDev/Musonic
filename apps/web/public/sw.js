/**
 * @file sw.js
 * @description Musonic web service worker (AUD-021 A10, AUD-018 C10): the app opens without a
 *   network (its page and files are kept as they are fetched), and downloaded songs and their
 *   covers are served from this browser, with byte ranges so the player can seek (Safari needs
 *   them). Downloaded files are stored under addresses of their own (`offline-audio/<id>`,
 *   `offline-cover/<id>`), never with the account's credentials.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

const SHELL = 'musonic-shell-v1';
const OFFLINE = 'musonic-offline';
const scope = new URL(self.registration.scope);

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('musonic-shell-') && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** A stored file, cut to the asked range ("bytes=start-end"), as a 206 answer. */
async function ranged(request, response) {
  const range = request.headers.get('range');
  if (!range) return response;
  const blob = await response.blob();
  const match = /bytes=(\d*)-(\d*)/.exec(range);
  const size = blob.size;
  let start = match && match[1] ? Number(match[1]) : 0;
  let end = match && match[2] ? Number(match[2]) : size - 1;
  if (match && !match[1] && match[2]) {
    start = Math.max(0, size - Number(match[2]));
    end = size - 1;
  }
  if (start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  end = Math.min(end, size - 1);
  return new Response(blob.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': response.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
    },
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = url.pathname.slice(scope.pathname.length);

  // Downloaded songs and covers: only from this browser.
  if (path.startsWith('offline-audio/') || path.startsWith('offline-cover/')) {
    event.respondWith(
      caches.open(OFFLINE).then(async (cache) => {
        const hit = await cache.match(url.pathname);
        if (!hit) return new Response(null, { status: 404 });
        return path.startsWith('offline-audio/') ? ranged(request, hit) : hit;
      }),
    );
    return;
  }

  // Pages: the network first (always the latest version), the kept page without a network.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          // Copied before the page reads it: a read answer cannot be copied any more.
          if (res.ok) {
            const copy = res.clone();
            event.waitUntil(caches.open(SHELL).then((c) => c.put(scope.pathname, copy)));
          }
          return res;
        })
        .catch(() => caches.open(SHELL).then((c) => c.match(scope.pathname)).then((hit) => hit || Response.error())),
    );
    return;
  }

  // Built files (their names change with their content), icons, manifest: kept once fetched.
  if (path.startsWith('assets/') || /\.(png|svg|webmanifest|woff2?)$/.test(path)) {
    event.respondWith(
      caches.open(SHELL).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const res = await fetch(request);
        if (res.ok) await cache.put(request, res.clone());
        return res;
      }),
    );
  }
});
