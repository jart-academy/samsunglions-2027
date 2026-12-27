// 오프라인에서도 열리도록 앱 파일을 저장해 둡니다.
// 파일을 고친 뒤 배포할 때는 VERSION 숫자를 올려 주세요.
const VERSION = 'v9';
const CACHE = `lions2027-${VERSION}`;
const ASSETS = [
  './', './index.html', './styles.css', './app.js', './games.js', './recap.js', './schedule.js', './store.js', './config.js',
  './manifest.webmanifest', './icons/favicon-64.png', './icons/emblem.png', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png',
  ...['kia', 'lg', 'doosan', 'ssg', 'nc', 'lotte', 'hanwha', 'kt'].map(t => `./icons/teams/${t}.svg`), './icons/teams/kiwoom.png',
  ...['tuk', 'dong', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'sd1', 'sd2', 'sd3', 'sd4'].map(k => `./icons/mascot/${k}.webp`),
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('lions2027-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// 네트워크 우선(최신 경기 결과), 오프라인이면 저장본
// 저장할 때는 주소 뒤 ?t=... 를 떼서 파일마다 최신본 하나만 남긴다 (안 떼면 열 때마다 쌓이고 오프라인에서 가장 오래된 것이 나옴)
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(url.origin + url.pathname, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

// 알림 (GitHub Actions가 경기 전·경기 결과를 보내요)
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch { d = { title: '삼성 라이온즈', body: e.data?.text() || '' }; }
  e.waitUntil(self.registration.showNotification(d.title || '삼성 라이온즈', {
    body: d.body || '', tag: d.tag, icon: './icons/icon-192.png', badge: './icons/favicon-64.png', data: { url: d.url || './' },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => x.url.startsWith(self.registration.scope));
    return c ? c.focus().then(w => w?.navigate?.(url)) : self.clients.openWindow(url);
  }));
});
