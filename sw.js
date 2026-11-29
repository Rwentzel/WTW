/* ============================================================================
   WTW SERVICE WORKER
   ----------------------------------------------------------------------------
   Why this exists: Klinger Lake, Island Hills and Angels Crossing all have
   stretches with no usable signal. Without a service worker the app is a blank
   page the moment a phone drops off the network mid-round. With one, the round
   keeps scoring locally and the live queue drains when signal returns.

   Rules:
     - Same-origin only. Cross-origin requests (ntfy.sh live sync) are never
       touched: they must always hit the network and must never be cached.
     - index.html is network-first so a new build reaches phones, but falls
       back to cache instantly when offline.
     - Everything else is cache-first (immutable-ish assets, big JPEG diagrams).
   ========================================================================== */

var VERSION = 'wtw-v31-4';
var CORE = VERSION + '-core';
var RUNTIME = VERSION + '-runtime';

var REQUIRED = ['./index.html', './launch.js', './launch.css'];
var OPTIONAL = [
  './',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CORE).then(function (c) {
      // A partially cached shell must never activate and remove the previous version.
      var request = function (url) { return new Request(new URL(url, self.registration.scope), { cache: 'reload' }); };
      return c.addAll(REQUIRED.map(request)).then(function () {
        return Promise.all(OPTIONAL.map(function (url) {
          return c.add(request(url)).catch(function (err) {
            console.warn('[sw] optional precache skipped', url, err && err.message);
          });
        }));
      });
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (/^wtw-v\d[\w.-]*-(core|runtime)$/.test(k) && k !== CORE && k !== RUNTIME) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('message', function (e) {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

function isHtml(req) {
  return req.mode === 'navigate' ||
         (req.headers.get('accept') || '').indexOf('text/html') !== -1;
}

/* Code and config are network-first: they are small (single-digit KB) and a
   stale copy is far more costly than one revalidation round trip — a phone
   still running last week's launch.js would silently miss join fixes. Offline
   is unaffected: the fetch rejects and we serve the cached copy.
   Images/icons stay cache-first below; they are large and never change. */
function isCode(url) {
  return /\.(js|css|webmanifest|json)$/i.test(url.pathname);
}

self.addEventListener('fetch', function (e) {
  var req = e.request;

  if (req.method !== 'GET') return;                       // live POSTs pass through

  var url;
  try { url = new URL(req.url); } catch (err) { return; }

  // Cross-origin (ntfy.sh SSE + anything else): never intercept, never cache.
  if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;

  // App shell: network-first, cache fallback.
  if (isHtml(req)) {
    var shell = new URL(self.registration.scope);
    if (url.pathname !== shell.pathname && url.pathname !== shell.pathname + 'index.html') return;
    e.respondWith(
      fetch(req).then(function (res) {
        if (!res.ok || res.redirected || !/text\/html/i.test(res.headers.get('content-type') || '')) return res;
        var copy = res.clone();
        return caches.open(CORE).then(function (c) { return c.put('./index.html', copy); }).catch(function () {}).then(function () { return res; });
      }).catch(function () {
        return caches.match('./index.html').then(function (hit) {
          return hit || caches.match('./').then(function (fallback) { return fallback || Response.error(); });
        });
      })
    );
    return;
  }

  // Code/config: network-first so fixes always land, cache fallback offline.
  if (isCode(url)) {
    e.respondWith(
      fetch(req).then(function (res) {
        if (res && res.status === 200) {
          var copy = res.clone();
          return caches.open(CORE).then(function (c) { return c.put(req, copy); }).catch(function () {}).then(function () { return res; });
        }
        return res;
      }).catch(function () { return caches.match(req).then(function (hit) { return hit || Response.error(); }); })
    );
    return;
  }

  // Everything else: cache-first, fill runtime cache on miss.
  e.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') {
          var copy = res.clone();
          return caches.open(RUNTIME).then(function (c) { return c.put(req, copy); }).catch(function () {}).then(function () { return res; });
        }
        return res;
      }).catch(function () {
        return Response.error();                           // explicit network error
      });
    })
  );
});
