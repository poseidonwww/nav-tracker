// Cloudflare Worker: phục vụ web theo dõi NAV ở tên miền riêng (*.workers.dev hoặc tên miền của bạn).
// Dữ liệu và giao diện do Apps Script tạo (?format=page); Worker chỉ lấy về, lưu đệm 5 phút và trả về.
// Link chia sẻ: https://<worker>/        Link riêng (có số tiền): https://<worker>/?k=<khoá ở menu 📈 NAV → Xem link web>

const GAS = 'https://script.google.com/macros/s/<ID_TRIEN_KHAI>/exec'; // ← thay bằng URL Ứng dụng web của bạn
const CACHE_SECONDS = 300;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/favicon.ico') return new Response(null, { status: 204 });
    if (url.pathname !== '/') return Response.redirect(url.origin + '/', 302);

    const k = url.searchParams.get('k') || '';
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

    const res = new Response(html, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': k ? 'private, no-store' : 'public, max-age=' + CACHE_SECONDS,
        'x-robots-tag': 'noindex',
        'referrer-policy': 'no-referrer'
      }
    });
    if (!k) ctx.waitUntil(cache.put(cacheKey, res.clone()));
    return res;
  }
};
