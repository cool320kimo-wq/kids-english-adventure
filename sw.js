// 單字探險島 Service Worker — 100% 離線優先快取引擎（v3：雙年級共 549 支三段速度音檔）
const CACHE_NAME = 'wia-cache-v3';
const MIN_AUDIO_CACHE_COUNT = 549;

const APP_SHELL_URLS = [
  './',
  './index.html',
  './css/styles.css',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './js/ui-templates.js',
  './js/storage.js',
  './js/audio.js',
  './js/srs.js',
  './js/games.js',
  './js/app.js',
  './data/curriculum.json',
  './data/audio-manifest.json',
];

const AUDIO_BATCH_SIZE = 20;

async function broadcastToClients(message) {
  try {
    const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
    for (const client of clients) {
      client.postMessage(message);
    }
  } catch {
    // 忽略廣播例外
  }
}

async function cacheUrlsSafely(cache, urls) {
  try {
    await cache.addAll(urls);
    return urls.length;
  } catch {
    let cached = 0;
    for (const url of urls) {
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (res && res.ok) {
          await cache.put(url, res);
          cached += 1;
        }
      } catch {
        // 單檔失敗不中斷其餘資源快取
      }
    }
    return cached;
  }
}

async function precacheAudioAssets(cache) {
  let audioFiles = [];
  try {
    const manifestResp =
      (await cache.match('./data/audio-manifest.json')) ||
      (await fetch('./data/audio-manifest.json'));
    if (manifestResp && manifestResp.ok) {
      const manifest = await manifestResp.clone().json();
      if (Array.isArray(manifest.files)) {
        audioFiles = manifest.files.map((p) => (p.startsWith('./') ? p : `./${p}`));
      }
    }
  } catch {
    return { cached: 0, total: 0 };
  }

  let cached = 0;
  const total = audioFiles.length;
  for (let i = 0; i < total; i += AUDIO_BATCH_SIZE) {
    const batch = audioFiles.slice(i, i + AUDIO_BATCH_SIZE);
    const count = await cacheUrlsSafely(cache, batch);
    cached += count;
    await broadcastToClients({
      type: 'SW_CACHE_PROGRESS',
      cached,
      total,
    });
  }
  return { cached, total };
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await cacheUrlsSafely(cache, APP_SHELL_URLS);
      const result = await precacheAudioAssets(cache);
      await self.skipWaiting();
      await broadcastToClients({
        type: 'SW_CACHE_READY',
        cached: result.cached,
        total: result.total,
      });
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith('wia-cache-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
      const cache = await caches.open(CACHE_NAME);
      const entries = await cache.keys();
      await broadcastToClients({
        type: 'SW_CACHE_READY',
        cachedCount: entries.length,
      });
    })()
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'CHECK_CACHE_STATUS') {
    event.waitUntil(
      (async () => {
        try {
          const cache = await caches.open(CACHE_NAME);
          const keys = await cache.keys();
          let expectedAudioCount = MIN_AUDIO_CACHE_COUNT;
          try {
            const manifestResp = await cache.match('./data/audio-manifest.json');
            if (manifestResp && manifestResp.ok) {
              const manifest = await manifestResp.clone().json();
              if (Number.isFinite(manifest.count) && manifest.count >= MIN_AUDIO_CACHE_COUNT) {
                expectedAudioCount = manifest.count;
              }
            }
          } catch {
            // 沿用預設門檻 549
          }
          const msg = {
            type: 'SW_CACHE_STATUS',
            ready: keys.length >= APP_SHELL_URLS.length,
            audioReady: keys.length >= expectedAudioCount,
            cachedCount: keys.length,
          };
          if (event.source && typeof event.source.postMessage === 'function') {
            event.source.postMessage(msg);
          } else {
            await broadcastToClients(msg);
          }
        } catch {
          // 忽略
        }
      })()
    );
  }
});

async function handleRangeRequest(request, cachedResponse) {
  const rangeHeader = request.headers.get('range');
  if (!rangeHeader || !cachedResponse) return cachedResponse;

  const buffer = await cachedResponse.arrayBuffer();
  const total = buffer.byteLength;
  const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
  if (!match) return cachedResponse;

  const start = match[1] ? parseInt(match[1], 10) : 0;
  const end = match[2] ? Math.min(parseInt(match[2], 10), total - 1) : total - 1;

  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
    return new Response(null, {
      status: 416,
      statusText: 'Range Not Satisfiable',
      headers: { 'Content-Range': `bytes */${total}` },
    });
  }

  const sliced = buffer.slice(start, end + 1);
  const headers = new Headers(cachedResponse.headers);
  headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
  headers.set('Content-Length', String(sliced.byteLength));
  headers.set('Accept-Ranges', 'bytes');
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'audio/mp4');
  }

  return new Response(sliced, {
    status: 206,
    statusText: 'Partial Content',
    headers,
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);

      // 支援 iPad Safari 離線播放 .m4a 的 Range 請求
      if (request.headers.has('range')) {
        const cachedForRange =
          (await cache.match(request.url, { ignoreSearch: true })) ||
          (await cache.match(request, { ignoreSearch: true }));
        if (cachedForRange) {
          return handleRangeRequest(request, cachedForRange);
        }
        try {
          return await fetch(request);
        } catch {
          return new Response('', { status: 503, statusText: 'Offline' });
        }
      }

      // Cache-First 策略
      const cached =
        (await cache.match(request)) ||
        (await cache.match(request, { ignoreSearch: true }));
      if (cached) {
        return cached;
      }

      // 網路保底並寫入快取
      try {
        const networkResponse = await fetch(request);
        if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
          cache.put(request, networkResponse.clone()).catch(() => {});
        }
        return networkResponse;
      } catch {
        // 導覽請求降級回首頁外殼
        if (request.mode === 'navigate') {
          const fallbackIndex =
            (await cache.match('./index.html')) || (await cache.match('./'));
          if (fallbackIndex) return fallbackIndex;
        }
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      }
    })()
  );
});
