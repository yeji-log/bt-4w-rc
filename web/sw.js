/*
  sw.js — 서비스워커: 교실 와이파이가 끊겨도 앱이 열리도록 하는 오프라인 캐시

  전략은 '네트워크 우선, 실패하면 캐시'(network first).
   · 인터넷이 되면 항상 서버의 최신 파일을 쓰므로, 수정해서 배포한 내용이
     바로 반영됩니다. (캐시 우선으로 하면 한 박자 늦게 반영되어 혼란스러움)
   · 인터넷이 안 되면 마지막으로 받아둔 파일로 그대로 동작합니다.
  블루투스 통신은 인터넷과 무관하므로, 오프라인에서도 조종은 똑같이 됩니다.
*/

const CACHE = 'rccar-shell-v2';

// 설치할 때 미리 받아두는 파일들 (처음부터 오프라인이어도 열리도록)
const ASSETS = [
  './',
  './index.html',
  './guide.html',
  './style.css',
  './ble.js',
  './storage.js',
  './car.js',
  './terminal.js',
  './gamepad.js',
  './app.js',
  './manifest.json',
  './qr-app.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-64.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // 파일 하나를 못 받아도 설치 자체는 되도록 개별로 처리
      .then((cache) => Promise.allSettled(ASSETS.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;

  // GET이 아니거나 다른 사이트 요청은 건드리지 않음
  if (request.method !== 'GET') return;
  if (new URL(request.url).origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        // 받아온 최신 파일을 다음 오프라인을 위해 저장
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(request).then((cached) => {
          if (cached) return cached;
          // 주소를 직접 입력해 들어온 경우 등 — 앱 화면으로 되돌려 줌
          if (request.mode === 'navigate') return caches.match('./index.html');
          return Response.error();
        })
      )
  );
});
