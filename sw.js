/* MADE — 서비스워커 (v21, 2026-12-20)
 * 목적: 배포한 새 app.html이 아이폰 홈 화면 앱(PWA)·Safari에서도 바로 열리게 한다.
 * - HTML/화면 문서: network-first + 캐시 무시(no-store + 캐시버스터 쿼리) → 온라인이면 항상 최신.
 *   오프라인일 때만 캐시된 app.html로 연다.
 * - 아이콘·매니페스트: 캐시를 먼저 주고 뒤에서 네트워크로 갱신(stale-while-revalidate).
 * - Apps Script·Firebase 등 다른 출처 요청과 version.json은 건드리지 않는다.
 * 배포할 때 app.html의 APP_VERSION·상단 배지·version.json과 함께 아래 CACHE 이름을 올린다. */
var CACHE = 'made-shell-v21.1';
var SCOPE = self.registration.scope;
var SCOPE_PATH = new URL(SCOPE).pathname;
var SHELL = [SCOPE + 'app.html', SCOPE + 'index.html', SCOPE + 'manifest.webmanifest', SCOPE + 'favicon.png', SCOPE + 'icon-192.png', SCOPE + 'apple-touch-icon.png'];

self.addEventListener('install', function(e){
  e.waitUntil(
    caches.open(CACHE).then(function(c){
      return Promise.all(SHELL.map(function(u){
        return fetch(new Request(u, { cache: 'no-store' })).then(function(r){ if (r && r.ok) return c.put(u, r); }).catch(function(){});
      }));
    }).then(function(){ return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function(e){
  e.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.map(function(k){ if (k !== CACHE) return caches.delete(k); }));
    }).then(function(){ return self.clients.claim(); })
  );
});

function freshUrl(req){
  try {
    var u = new URL(req.url);
    u.searchParams.set('_sw', Date.now().toString(36));
    return u.href;
  } catch (e) { return req.url; }
}

function cachePut(req, res){
  if (!res || !res.ok) return;
  try {
    var copy = res.clone();
    caches.open(CACHE).then(function(c){ c.put(req, copy); });
  } catch (e) {}
}

/* 쿼리(?v=21, _sw=...)가 붙어도 캐시에는 쿼리 없는 원래 경로 하나로만 저장한다 */
function cacheKey(req){
  try {
    var u = new URL(req.url);
    u.search = '';
    return new Request(u.href);
  } catch (e) { return req; }
}

function fallbackShell(){
  return caches.match(SCOPE + 'app.html');
}

function networkFirst(req, isNav){
  var key = cacheKey(req);
  return fetch(freshUrl(req), { cache: 'no-store', credentials: 'same-origin' }).then(function(res){
    if (res && res.ok) { cachePut(key, res); return res; }
    return caches.match(key).then(function(hit){
      if (hit) return hit;
      if (isNav) return fallbackShell().then(function(fb){ return fb || res; });
      return res;
    });
  }).catch(function(){
    return caches.match(key).then(function(hit){
      if (hit) return hit;
      return fallbackShell().then(function(fb){
        return fb || new Response('오프라인 상태입니다.', { status: 503, statusText: 'Offline', headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      });
    });
  });
}

function staleWhileRevalidate(req){
  return caches.match(req, { ignoreSearch: true }).then(function(hit){
    var net = fetch(req, { cache: 'no-store' }).then(function(res){
      if (res && res.ok) cachePut(req, res);
      return res;
    }).catch(function(){ return null; });
    if (hit) { net.catch(function(){}); return hit; }
    return net.then(function(res){ return res || new Response('', { status: 504 }); });
  });
}

self.addEventListener('fetch', function(e){
  var req = e.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;                       /* Apps Script·Firebase 등 외부 요청 무시 */
  if (url.pathname.indexOf(SCOPE_PATH) !== 0) return;                    /* /Peter/ 하위만 */
  if (url.pathname === SCOPE_PATH + 'version.json') return;              /* 버전 확인은 브라우저가 직접(no-store) */
  var isHtml = req.mode === 'navigate' || /\.html?$/i.test(url.pathname) || url.pathname === SCOPE_PATH;
  if (isHtml) { e.respondWith(networkFirst(req, true)); return; }
  e.respondWith(staleWhileRevalidate(req));
});
