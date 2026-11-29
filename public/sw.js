/**
 * Service Worker —— 手写，不引入 workbox
 *
 * 策略按资源性质分开，而不是一律无脑缓存：
 *   导航请求   → 网络优先，离线回退到缓存的 index.html（SPA 壳）
 *   /assets/*  → 缓存优先（文件名带内容哈希，天然不可变）
 *   /icons/*   → 缓存优先
 *   /data/*    → 网络优先，离线回退到上次成功的响应
 *
 * 之所以给数据用网络优先：政策数据每年更新，用户看到旧数据比看不到数据更糟。
 * 之所以给 assets 用缓存优先：文件名带哈希，内容变了文件名必然变。
 */

const VERSION = 'v1';
const CACHE = `pension-${VERSION}`;

/**
 * 构建产物清单：由 scripts/inject-sw-assets.mjs 在构建后注入。
 * 开发态为空数组（SW 不注册，不影响）。
 *
 * 为什么需要它：路由是懒加载的，index.html 只引用入口 JS，
 * 其余 chunk（Input / Result / Policy / About）不会被 HTML 引用，
 * 只靠解析 index.html 抓不到，离线切到结果页就会失败。
 */
const BUILD_ASSETS = __BUILD_ASSETS__;

/** 路径固定、可预知的资源 */
const CORE = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/data/cities.json',
  '/data/policy.json',
  '/data/official.json',
  '/data/manifest.json',
];

/**
 * 预缓存
 *
 * 只缓存 CORE 是不够的：构建产物文件名带哈希，SW 装好之前页面已经加载过了，
 * 那些 assets 从未经过 fetch 事件，因此不会被缓存。首次访问看似离线可用，
 * 实际靠的是浏览器 HTTP 缓存——一旦 HTTP 缓存被清或过期，离线就崩了。
 *
 * 所以安装时读一次 index.html，把里面引用的 /assets/* 全部抓下来。
 */
async function precache() {
  const cache = await caches.open(CACHE);
  await Promise.all([...CORE, ...BUILD_ASSETS].map((u) => cache.add(u).catch(() => {})));

  try {
    const res = await fetch('/index.html', { cache: 'reload' });
    if (!res.ok) return;
    const html = await res.clone().text();
    await cache.put('/index.html', res);

    const urls = [...html.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+)"/g)].map((m) => m[1]);
    await Promise.all(urls.map((u) => cache.add(u).catch(() => {})));
  } catch {
    /* 预取失败不影响安装，运行时缓存仍然有效 */
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 1. 导航请求
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('/index.html', copy)).catch(() => {});
          return res;
        })
        .catch(async () => {
          const cached = (await caches.match('/index.html')) || (await caches.match('/'));
          return (
            cached ||
            new Response('离线，且没有可用的缓存页面。', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            })
          );
        }),
    );
    return;
  }

  // 2. 构建产物与图标：缓存优先
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
            }
            return res;
          }),
      ),
    );
    return;
  }

  // 3. 政策数据：网络优先，离线回退
  if (url.pathname.startsWith('/data/')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          return (
            cached ||
            new Response('{"error":"offline"}', {
              status: 503,
              headers: { 'Content-Type': 'application/json' },
            })
          );
        }),
    );
  }
});
