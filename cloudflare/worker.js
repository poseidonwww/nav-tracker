// Cloudflare Worker: phục vụ web theo dõi NAV ở tên miền riêng (*.workers.dev hoặc tên miền của bạn).
// Dữ liệu và giao diện do Apps Script tạo (?format=page); Worker chỉ lấy về, lưu đệm 5 phút và trả về.
// Link chia sẻ: https://<worker>/   → LUÔN chỉ hiện %, kể cả trên máy của bạn.
// Trang riêng (có số tiền): https://<worker>/rieng
//   Lần đầu mở bằng https://<worker>/?k=<khoá ở menu 📈 NAV → Xem link web>: trình duyệt nhớ khoá (cookie)
//   rồi chuyển sang /rieng, từ đó trên máy này chỉ cần mở /rieng. Quên khoá trên máy này: /?logout
//
// Cài như ứng dụng (PWA): mở /rieng (hoặc /) trên điện thoại → "Thêm vào màn hình chính" (iPhone: Safari → Chia sẻ).

import { ICONS } from './icons.js';

const GAS = 'https://script.google.com/macros/s/<ID_TRIEN_KHAI>/exec'; // ← thay bằng URL Ứng dụng web của bạn
const CACHE_SECONDS = 300;
const COOKIE = 'navk';
const APP_NAME = 'NAV — Hành trình chứng khoán';

const MANIFEST = {
  name: APP_NAME, short_name: 'NAV', lang: 'vi', start_url: '/rieng', scope: '/', display: 'standalone',
  background_color: '#f4f6fa', theme_color: '#2563eb',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
  ]
};

// Service worker: luôn lấy bản mới khi có mạng, mất mạng thì hiện bản đã xem gần nhất.
const SW = `const C = 'nav-v2'; self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k))))));
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(C).then(x => x.put(u.pathname, c)); } return r; })
      .catch(() => caches.match(u.pathname).then(r => r || new Response('Mất kết nối mạng.', { headers: { 'content-type': 'text/plain; charset=utf-8' } }))));
  } else if (/\\.(png|webmanifest)$/.test(u.pathname)) {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(n => { const c = n.clone(); caches.open(C).then(x => x.put(e.request, c)); return n; })));
  }
});`;

function b64(s) { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
function cookieKey(req) { const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([^;]+)')); return m ? decodeURIComponent(m[1]) : ''; }

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), path = url.pathname;
    if (path === '/manifest.webmanifest') return new Response(JSON.stringify(MANIFEST), { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'public, max-age=86400' } });
    if (path === '/sw.js') return new Response(SW, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' } });
    const icon = path === '/favicon.ico' ? 'icon-192.png' : path.slice(1);
    if (ICONS[icon]) return new Response(b64(ICONS[icon]), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=604800' } });
    // Tab "Cập nhật" ở trang riêng gửi POST /api; khoá lấy từ cookie (máy đã mở link riêng), không lộ ra trình duyệt
    if (path === '/api') {
      if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
      const og = request.headers.get('origin');
      if (og && og !== url.origin) return new Response('Forbidden', { status: 403 });
      const jh = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
      const ak = cookieKey(request);
      if (!ak) return new Response(JSON.stringify({ ok: false, error: 'Chưa mở link riêng trên máy này' }), { status: 401, headers: jh });
      let body;
      try { body = await request.json(); } catch (e) { return new Response(JSON.stringify({ ok: false, error: 'Dữ liệu không hợp lệ' }), { status: 400, headers: jh }); }
      body.k = ak;
      try {
        const r = await fetch(GAS, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' }, redirect: 'follow' });
        return new Response(await r.text(), { status: 200, headers: jh });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: 'Không gọi được Google: ' + e.message }), { status: 502, headers: jh });
      }
    }
    if (path !== '/' && path !== '/rieng') return Response.redirect(url.origin + '/', 302);

    // Quên khoá trên thiết bị này
    if (url.searchParams.has('logout')) {
      return new Response(null, { status: 302, headers: { location: '/', 'set-cookie': COOKIE + '=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax' } });
    }
    const kParam = url.searchParams.get('k') || ''; if (kParam) { return new Response(null, { status: 302, headers: { location: '/rieng', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'set-cookie': COOKIE + '=' + encodeURIComponent(kParam) + '; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax' } }); }
    const k = path === '/rieng' ? cookieKey(request) : '';
    const fresh = url.searchParams.has('refresh');
    const bucket = Math.floor(Date.now() / (CACHE_SECONDS * 1000)); // đổi mỗi 5 phút để tránh bộ đệm của Google
    const cache = caches.default;
    const cacheKey = new Request('https://nav-cache.internal/?b=' + bucket);

    // Link chia sẻ: dùng bộ đệm chung. Link riêng: luôn lấy mới và không lưu đệm.
    if (!k && !fresh) {
      const hit = await cache.match(cacheKey);
      if (hit) return hit;
    }

    let upstream = GAS + '?format=page&_=' + bucket + (fresh ? '-' + Date.now() : '');
    if (k) upstream += '&k=' + encodeURIComponent(k);
    let html;
    try {
      const r = await fetch(upstream, { redirect: 'follow' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      html = await r.text();
      if (!html.includes('window.__NAV__')) throw new Error('Thiếu dữ liệu');
    } catch (e) {
      return new Response('Không tải được dữ liệu từ Google Sheets, thử lại sau ít phút. (' + e.message + ')',
        { status: 502, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }

    const headers = {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': k ? 'private, no-store' : 'public, max-age=' + CACHE_SECONDS,
      'x-robots-tag': 'noindex',
      'referrer-policy': 'no-referrer',
      'vary': 'cookie'
    };
    const res = new Response(html, { headers });
    if (!k) ctx.waitUntil(cache.put(cacheKey, res.clone()));
    return res;
  }
};
