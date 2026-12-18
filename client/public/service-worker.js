const CACHE_NAME = '__SW_CACHE_VERSION__';

// Hashed entry JS/CSS bundles that index.html directly references. These are
// REQUIRED for the login page to render offline; if any of them fail to
// cache, install rejects and the browser will retry on the next page load.
// Injected by `swVersionPlugin` in vite.config.ts (empty list in dev).
const CRITICAL_ASSETS = __SW_CRITICAL_ASSETS__;

// Other built JS/CSS/font assets (lazy-loaded chunks). Best-effort: a single
// failure does not abort install; missing items will be lazy-cached on first
// online use via the fetch handler.
const OPTIONAL_ASSETS = __SW_OPTIONAL_ASSETS__;

// HTML shell and static icons needed to open the login page offline.
// Other pages and API responses are cached only when requested.
const CRITICAL_SHELL = ['/', '/portal/login'];
const OPTIONAL_SHELL = [
  '/manifest.json',
  '/favicon.png',
  '/icon-192.png',
  '/icon-512.png',
];

self.addEventListener('install', (event) => {
  const required = CRITICAL_SHELL.concat(CRITICAL_ASSETS);
  const optional = OPTIONAL_SHELL.concat(OPTIONAL_ASSETS);

  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Strict: cache.addAll is atomic — if any required URL fails to fetch
      // or returns a non-2xx, the whole call rejects, install fails, and the
      // browser retries the SW install on the next page load. This guarantees
      // that an "installed" SW can actually render the login page offline.
      await cache.addAll(required);

      // Best-effort for everything else.
      await Promise.allSettled(
        optional.map(url => cache.add(url).catch(() => {}))
      );
    })
  );
  // Do NOT call skipWaiting() here — wait for the user to confirm the update.
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names.filter(n => n.startsWith('sowa-') && n !== CACHE_NAME && !n.startsWith(CACHE_NAME + '-private-')).map(n => caches.delete(n))
      )
    )
  );
  self.clients.claim();
});

// Listen for SKIP_WAITING message from the client (sent when user taps "Update now")
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

async function readCached(name, request) {
  if (!name) return null;
  let timer;
  try {
    return await Promise.race([
      caches.open(name).then(cache => cache.match(request)),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), self.navigator?.onLine === false ? 10000 : 1500); }),
    ]);
  } catch { return null; }
  finally { clearTimeout(timer); }
}
async function remember(name, request, response) {
  if (!name || !response.ok) return;
  try { await (await caches.open(name)).put(request, response.clone()); } catch { /* quota/private mode must not block network */ }
}
function rememberInBackground(event, name, request, response) {
  if (name && response.ok) event.waitUntil(remember(name,request,response.clone()));
}
function offlineResponse() {
  return new Response(JSON.stringify({error:'offline',offline:true,cached:false}), {status:503,headers:{'Content-Type':'application/json'}});
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (!url.protocol.startsWith('http') || url.origin !== self.location.origin) return;
  if (request.method !== 'GET') {
    event.respondWith(fetch(request).catch(offlineResponse));
    return;
  }
  // Health and report access must always reach the network, including after a release is revoked.
  if (url.pathname === '/api/health' || /^\/api\/student\/(available-reports|issued-report|report-status|assessments|behavioral-ratings|attendance|class-stats)\/?$/.test(url.pathname)) {
    event.respondWith(fetch(new Request(request, {cache:'no-store'})).catch(offlineResponse));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    let owner = null;
    try {
      const token = (request.headers.get('Authorization') || '').replace(/^Bearer /i,'');
      const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
      if (typeof payload.userId === 'string') owner = payload.userId;
    } catch { /* Public/cookie-only requests never use a private cached response. */ }
    const name = url.pathname === '/api/firebase-config' ? CACHE_NAME : owner ? `${CACHE_NAME}-private-${encodeURIComponent(owner)}` : null;
    event.respondWith((async () => {
      try {
        const response = await fetch(new Request(request, {cache:'no-store'}));
        rememberInBackground(event,name,request,response);
        return response;
      } catch {
        const cached = await readCached(name,request);
        if (!cached) return offlineResponse();
        // Cached data is useful offline but is not proof of server connectivity.
        const headers = new Headers(cached.headers);
        headers.set('X-SOWA-Cached', '1');
        return new Response(cached.body, {status:cached.status,statusText:cached.statusText,headers});
      }
    })());
    return;
  }
  const staticAsset = url.pathname.startsWith('/assets/') || /\.(js|css|woff2?|png|jpg|svg|ico)$/.test(url.pathname);
  if (staticAsset) {
    event.respondWith((async () => {
      const cached = await readCached(CACHE_NAME,request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (!response.headers.get('content-type')?.includes('text/html')) rememberInBackground(event,CACHE_NAME,request,response);
        return response;
      } catch { return new Response('Asset unavailable offline',{status:503}); }
    })());
    return;
  }
  const navigation = request.mode === 'navigate' || request.headers.get('accept')?.includes('text/html');
  event.respondWith((async () => {
    try {
      const response = await fetch(new Request(request,{cache:'no-store'}));
      rememberInBackground(event,CACHE_NAME,request,response);
      return response;
    } catch {
      return await readCached(CACHE_NAME,request) || (navigation ? await readCached(CACHE_NAME,'/') : null) || offlineResponse();
    }
  })());
});
