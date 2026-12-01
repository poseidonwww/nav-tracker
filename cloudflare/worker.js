// Cloudflare Worker: phục vụ web theo dõi NAV ở tên miền riêng (*.workers.dev hoặc tên miền của bạn).
// Dữ liệu và giao diện do Apps Script tạo (?format=page); Worker chỉ lấy về, lưu đệm 5 phút và trả về.
// Link chia sẻ: https://<worker>/        Link riêng (có số tiền): https://<worker>/?k=<khoá ở menu 📈 NAV → Xem link web>
//
// Cài như ứng dụng (PWA): mở link trên điện thoại → "Thêm vào màn hình chính" (iPhone: Safari → Chia sẻ).
// Mở link riêng một lần thì trình duyệt đó nhớ khoá (cookie), nên biểu tượng app trên màn hình chính mở thẳng bản riêng.
// Quên khoá trên máy này: mở https://<worker>/?logout

import { ICONS } from './icons.js';

const GAS = 'https://script.google.com/macros/s/<ID_TRIEN_KHAI>/exec'; // ← thay bằng URL Ứng dụng web của bạn
const CACHE_SECONDS = 300;
const COOKIE = 'navk';
const APP_NAME = 'NAV — Hành trình chứng khoán';

const MANIFEST = {
  name: APP_NAME, short_name: 'NAV', lang: 'vi', start_url: '/?source=pwa', scope: '/', display: 'standalone',
  background_color: '#f4f6fa', theme_color: '#2563eb',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
  ]
};

// Service worker: luôn lấy bản mới khi có mạng, mất mạng thì hiện bản đã xem gần nhất.
const SW = `const C = 'nav-v1';
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(C).then(x => x.put('/', c)); } return r; })
      .catch(() => caches.match('/').then(r => r || new Response('Mất kết nối mạng.', { headers: { 'content-type': 'text/plain; charset=utf-8' } }))));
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
    if (path !== '/') return Response.redirect(url.origin + '/', 302);

    // Quên khoá trên thiết bị này
    if (url.searchParams.has('logout')) {
      return new Response(null, { status: 302, headers: { location: '/', 'set-cookie': COOKIE + '=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax' } });
    }
    const kParam = url.searchParams.get('k') || '';
    const k = kParam || cookieKey(request);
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

    const owner = /"owner":true/.test(html);
    const headers = {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': k ? 'private, no-store' : 'public, max-age=' + CACHE_SECONDS,
      'x-robots-tag': 'noindex',
      'referrer-policy': 'no-referrer',
      'vary': 'cookie'
    };
    // Khoá đúng -> nhớ trong cookie 1 năm (chỉ gửi về chính trang này, JavaScript không đọc được)
    if (kParam && owner) headers['set-cookie'] = COOKIE + '=' + encodeURIComponent(kParam) + '; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax';
    const res = new Response(html, { headers });
    if (!k) ctx.waitUntil(cache.put(cacheKey, res.clone()));
    return res;
  }
};
