// ===================== WEB THEO DÕI NAV =====================
// Ứng dụng web:  <URL triển khai>            -> link chia sẻ (chỉ hiện %)
//                <URL triển khai>?k=<khoá>   -> link riêng (hiện cả số tiền); khoá xem ở menu 📈 NAV → Xem link web
//                <URL triển khai>?format=page -> HTML dạng văn bản cho Cloudflare Worker (cloudflare/worker.js)

function doGet(e) {
  const p = (e && e.parameter) || {};
  const owner = p.k === ownerKey_();
  const html = trangWeb(owner);
  if (p.format === 'page') {
    // Cloudflare Worker lấy dạng văn bản rồi trả về text/html
    return ContentService.createTextOutput(html).setMimeType(ContentService.MimeType.TEXT);
  }
  return HtmlService.createHtmlOutput(html)
    .setTitle('Hành trình chứng khoán — NAV')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// ===================== CẬP NHẬT TỪ WEB/APP (chỉ chủ tài khoản) =====================
// Trang riêng (qua Cloudflare Worker /api) gửi POST JSON: { k, action, ... }. Khoá k phải đúng OWNER_KEY.
//   action 'import'  : { sheet, rows: [[yyyy-MM-dd, số tiền, ghi chú], ...] } -> thêm dòng sao kê còn thiếu (bỏ dòng đã có)
//   action 'margin'  : { value } -> Báo cáo!E7 = −|value| (dư nợ margin hiện tại)
//   action 'pending' : { values: { VPS: số, DNSE: số, ... } } -> Tiền mặt dòng 6 (tiền bán chờ về)
function doPost(e) {
  const out = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
  let req = {};
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (x) { return out({ ok: false, error: 'Dữ liệu gửi lên không đọc được' }); }
  if (!req.k || req.k !== ownerKey_()) return out({ ok: false, error: 'Không có quyền (cần mở bằng link riêng)' });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return out({ ok: false, error: 'Hệ thống đang bận, thử lại sau ít giây' });
  try {
    const ss = ss_();
    let res;
    if (req.action === 'import') {
      res = nhapSaoKe(String(req.sheet || ''), Array.isArray(req.rows) ? req.rows : []);
    } else if (req.action === 'margin') {
      const v = Number(req.value);
      if (!isFinite(v)) throw new Error('Số dư nợ không hợp lệ');
      ss.getSheetByName('Báo cáo').getRange('E7').setValue(-Math.abs(Math.round(v)));
      res = { margin: -Math.abs(Math.round(v)) };
    } else if (req.action === 'pending') {
      const sh = ss.getSheetByName('Tiền mặt'), head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
      const vals = req.values || {}, done = {};
      Object.keys(vals).forEach(name => {
        const c = head.indexOf(name), v = Number(vals[name]);
        if (c < 1 || name === 'Tổng' || !isFinite(v)) return;
        sh.getRange(6, c + 1).setValue(Math.round(v)); done[name] = Math.round(v);
      });
      res = { pending: done };
    } else {
      throw new Error('Không rõ thao tác: ' + req.action);
    }
    SpreadsheetApp.flush();
    if (req.action !== 'import') { try { tinhGiaVon(); } catch (x) {} }  // nhapSaoKe tự tính lại giá vốn + cổ tức
    xoaDemWeb_();
    return out({ ok: true, res });
  } catch (err) {
    return out({ ok: false, error: String((err && err.message) || err) });
  } finally {
    lock.releaseLock();
  }
}

// Trang dựng sẵn được lưu đệm (nén gzip) 4 phút cho mỗi chế độ để mở nhanh; xoá đệm khi giá/dữ liệu cập nhật.
const WEB_CACHE_SEC = 240;
function trangWeb(owner) {
  const key = 'page_' + (owner ? 'o' : 'p'), cache = CacheService.getScriptCache();
  try {
    const hit = cache.get(key);
    if (hit) return Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(hit), 'application/x-gzip')).getDataAsString('UTF-8');
  } catch (e) {}
  const data = layDuLieuWeb(owner || publicMoney_(), owner);
  const json = JSON.stringify(data).replace(/</g, '\\x3c'); // an toàn khi nằm trong <script>
  const tpl = HtmlService.createHtmlOutputFromFile('index').getContent();
  const html = tpl.replace('</head>', () => '<script>window.__NAV__ = ' + json + ';</script>\n</head>');
  try {
    const z = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(html, 'text/html', 'p.html')).getBytes());
    if (z.length < 95000) cache.put(key, z, WEB_CACHE_SEC);
  } catch (e) {}
  return html;
}
function xoaDemWeb_() { try { CacheService.getScriptCache().removeAll(['page_o', 'page_p']); } catch (e) {} }

// Chuỗi đóng cửa VN30 và VN-Midcap (VNMID) từ VNDirect, lưu đệm 6 giờ: { t: ['yyyy-MM-dd'...], VN30: [...], VNMID: [...] }
function benchHistory_() {
  const cache = CacheService.getScriptCache(), hit = cache.get('bench2');
  if (hit) return JSON.parse(hit);
  const now = Math.floor(Date.now() / 1000), from = now - 3 * 365 * 86400, out = {};
  const syms = ['VN30', 'VNMID'];
  const rs = UrlFetchApp.fetchAll(syms.map(s => ({ url: 'https://dchart-api.vndirect.com.vn/dchart/history?resolution=D&symbol=' + s + '&from=' + from + '&to=' + now, muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } })));
  rs.forEach((r, i) => {
    try {
      const j = JSON.parse(r.getContentText());
      out[syms[i]] = { t: j.t.map(x => Utilities.formatDate(new Date(x * 1000), 'UTC', 'yyyy-MM-dd')), c: j.c };
    } catch (e) {}
  });
  try { cache.put('bench2', JSON.stringify(out), 6 * 3600); } catch (e) {}
  return out;
}
// Giá trị chỉ số tại (hoặc ngay trước) từng ngày trong danh sách
function alignBench_(h, dates) {
  if (!h || !h.t || !h.t.length) return null;
  let j = 0;
  return dates.map(d => { while (j + 1 < h.t.length && h.t[j + 1] <= d) j++; return h.t[j] <= d ? h.c[j] : null; });
}

// VN-Index phiên gần nhất (kể cả đang giao dịch) từ VNDirect, lưu đệm 5 phút: { d: 'yyyy-MM-dd', c: điểm, prev: điểm phiên trước }
// Giá trần / sàn của phiên gần nhất cho các mã đang giữ (VNDirect, đúng biên độ từng sàn HOSE/HNX/UPCoM). Đơn vị: đồng.
function tranSan_(codes) {
  if (!codes.length) return {};
  const cache = CacheService.getScriptCache(), key = 'ceil_' + codes.slice().sort().join(',');
  const hit = cache.get(key); if (hit) return JSON.parse(hit);
  const out = {};
  try {
    const r = UrlFetchApp.fetch('https://api-finfo.vndirect.com.vn/v4/stock_prices?sort=date:desc&size=' + (codes.length * 3) + '&q=code:' + codes.join(','),
      { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
    (JSON.parse(r.getContentText()).data || []).forEach(x => {
      if (!out[x.code] && x.ceilingPrice) out[x.code] = { d: x.date, ceil: Math.round(x.ceilingPrice * 1000), floor: Math.round(x.floorPrice * 1000) };
    });
    cache.put(key, JSON.stringify(out), 600);
  } catch (e) {}
  return out;
}

function vnIndexNow() {
  const cache = CacheService.getScriptCache(), hit = cache.get('vni');
  if (hit) return JSON.parse(hit);
  try {
    const now = Math.floor(Date.now() / 1000);
    const r = UrlFetchApp.fetch('https://dchart-api.vndirect.com.vn/dchart/history?resolution=D&symbol=VNINDEX&from=' + (now - 15 * 86400) + '&to=' + now,
      { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
    const j = JSON.parse(r.getContentText());
    const n = (j.t || []).length;
    if (n < 2) return null;
    const out = { d: Utilities.formatDate(new Date(j.t[n - 1] * 1000), 'UTC', 'yyyy-MM-dd'), c: j.c[n - 1], prev: j.c[n - 2] };
    cache.put('vni', JSON.stringify(out), 300);
    return out;
  } catch (e) { return null; }
}

function layDuLieuWeb(showMoney, owner) {
  const TZ = 'Asia/Ho_Chi_Minh';
  const ss = ss_();
  const iso = d => (d instanceof Date) ? Utilities.formatDate(d, TZ, 'yyyy-MM-dd') : null;
  const num = v => (typeof v === 'number' && isFinite(v)) ? v : null;

  // Dòng tiền nạp/rút (để tính vốn ròng lũy kế)
  const flows = ss.getSheetByName('Nạp rút tiền').getRange('B2:C').getValues()
    .filter(r => r[0] instanceof Date && num(r[1]) !== null)
    .map(r => [iso(r[0]), r[1]]).sort((a, b) => a[0] < b[0] ? -1 : 1);
  const capAt = key => flows.reduce((s, f) => f[0] <= key ? s + f[1] : s, 0);

  // Chuỗi NAV/đơn vị, VN-Index, NAV, vốn ròng
  const navSh = ss.getSheetByName('NAV');
  const nv = navSh.getRange(2, 1, Math.max(navSh.getLastRow() - 1, 1), 6).getValues()
    .filter(r => r[0] instanceof Date && num(r[4]) !== null && num(r[5]) !== null);
  let out_mwr = null;
  const series = nv.map(r => {
    const o = { d: iso(r[0]), u: r[4], i: r[5] };
    if (showMoney) { o.nav = num(r[2]); o.cap = capAt(o.d); }
    return o;
  });

  // Lãi kép MWR/năm theo thời gian, so với "mua VN-Index cùng dòng tiền" (mỗi lần nạp mua chỉ số, rút thì bán).
  // Chỉ trả về % (cả hai link). Mảng song song với series; null khi chưa đủ 90 ngày kể từ lần nạp đầu.
  try { out_mwr = mwrTheoThoiGian_(ss, flows, nv, iso, num); } catch (e) { out_mwr = null; }

  // Hiệu suất: bảng theo kỳ, rủi ro, tập trung, lợi nhuận tháng
  const hs = ss.getSheetByName('Hiệu suất');
  const periods = hs.getRange('A6:E13').getValues().map(r => ({
    label: r[0], from: iso(r[1]), p: num(r[2]), b: num(r[3]), x: num(r[4])
  }));
  const rk = hs.getRange('H6:J15').getValues();
  const risk = {
    volP: num(rk[0][1]), volB: num(rk[0][2]), mddP: num(rk[1][1]), mddB: num(rk[1][2]),
    curDdP: num(rk[2][1]), curDdB: num(rk[2][2]), sharpeP: num(rk[3][1]), sharpeB: num(rk[3][2]),
    beta: num(rk[4][1]), corr: num(rk[5][1]), winRate: num(rk[6][1]), months: num(rk[7][1]), rf: num(rk[9][1])
  };
  const cc = hs.getRange('I19:J22').getValues();
  const conc = { marginPct: num(cc[0][1]), topCode: cc[1][0], topPct: num(cc[1][1]), top3Pct: num(cc[2][1]), topSector: cc[3][0], topSectorPct: num(cc[3][1]) };
  const monthly = hs.getRange(17, 1, 120, 6).getValues().filter(r => r[0] instanceof Date)
    .map(r => ({ d: iso(r[0]), p: num(r[2]), b: num(r[4]) }));

  // Báo cáo: tổng quan tài sản
  const bc = ss.getSheetByName('Báo cáo');
  const top = bc.getRange('A1:I10').getValues();
  const navNow = num(top[3][1]);

  // Danh mục hiện tại + lãi/lỗ theo mã + bảng giá
  const ll = {}, perf = [];
  ss.getSheetByName('Lãi lỗ theo mã').getRange(5, 1, 100, 18).getValues().forEach(r => {
    if (!r[0]) return;
    // cycDiv (cột R): cổ tức trong lần nắm giữ hiện tại -> dùng cho bảng danh mục
    ll[r[0]] = { cost: num(r[4]), unrl: num(r[11]), unrlPct: num(r[12]), realized: num(r[7]), div: num(r[14]), cycDiv: num(r[17]) };
    const buy = num(r[3]);
    const p = { code: r[0], sector: r[1] || '', held: (num(r[8]) || 0) > 0,
      pct: num(r[16]), divPct: buy ? (num(r[14]) || 0) / buy : null };
    // đóng góp vào tổng lãi/lỗ, tính theo % vốn ròng (link chia sẻ không lộ số tiền)
    const inv0 = num(top[3][4]);
    p.contrib = inv0 ? (num(r[15]) || 0) / inv0 : null;
    if (showMoney) Object.assign(p, { buy, realized: num(r[7]), unrl: num(r[11]), div: num(r[14]), total: num(r[15]) });
    perf.push(p);
  });
  const llTot = ss.getSheetByName('Lãi lỗ theo mã').getRange('H3:P3').getValues()[0];
  const bgSh = ss.getSheetByName('Bảng giá');
  const bg = {};
  bgSh.getRange(2, 1, Math.max(bgSh.getLastRow() - 1, 1), 11).getValues().forEach(r => {
    if (r[0]) bg[r[0]] = { sector: r[1], price: num(r[9]), target: num(r[5]), upside: num(r[6]), day: num(r[10]) };
  });
  const priceTime = bgSh.getRange('L2').getValue();

  let todayPL = 0, todayW = 0;
  const holdings = bc.getRange(15, 1, 60, 5).getValues().filter(r => r[0] !== '' && num(r[3])).map(r => {
    const code = r[0], b = bg[code] || {}, l = ll[code] || {};
    const day = b.day ?? null, value = num(r[3]), weight = num(r[4]);
    if (day !== null) { todayPL += value * day / (1 + day); todayW += weight * day / (1 + day); }
    // Giá vốn sau cổ tức: cổ tức tiền mặt của lần nắm giữ hiện tại (đã nhận + chờ về từ ngày GDKHQ)
    // được trừ vào vốn -> lãi/lỗ = giá trị hiện tại − vốn sau cổ tức
    const unrl = l.unrl ?? null, div = l.cycDiv || 0, qty = num(r[1]) || 0;
    const adjCost = unrl != null ? value - unrl - div : null;
    const tot = adjCost != null ? value - adjCost : null;
    const o = { code, sector: b.sector || '', weight, price: num(r[2]) || b.price || null, day,
      unrlPct: l.unrlPct ?? null, totPct: adjCost > 0 ? tot / adjCost : (l.unrlPct ?? null), hasDiv: div > 0,
      upside: b.upside ?? null, target: b.target ?? null };
    if (showMoney) {
      Object.assign(o, { qty, value, unrl, tot, div: l.cycDiv ?? null,
        cost: adjCost != null && qty ? adjCost / qty : (l.cost ?? null), costRaw: l.cost ?? null });
    }
    return o;
  }).sort((a, b) => (b.weight || 0) - (a.weight || 0));

  // giá trần/sàn phiên hôm nay -> tô màu tím khi mã chạm trần
  try { const ts = tranSan_(holdings.map(h => h.code)); holdings.forEach(h => { const t = ts[h.code]; if (t) { h.ceil = t.ceil; h.floorP = t.floor; } }); } catch (e) {}

  const sectors = ss.getSheetByName('Phân tích').getRange('H5:J20').getValues()
    .filter(r => r[0] !== '' && num(r[2]) !== null).map(r => ({ name: r[0], pct: r[2] }));

  const out = {
    full: !!showMoney, owner: !!owner,
    asOf: series.length ? series[series.length - 1].d : null,
    priceTime: priceTime instanceof Date ? Utilities.formatDate(priceTime, TZ, 'dd/MM HH:mm') : '',
    series, periods, risk, conc, monthly, holdings, sectors, perf,
    mwr: { p: num(top[3][8]), b: num(top[4][8]) },
    mwrSeries: out_mwr,
    abs: { p: num(top[5][8]), b: num(top[6][8]) },
    today: { pct: todayW },
    years: num(top[7][8]),
    idx: vnIndexNow(),
    marginCall: Number(props_().getProperty('MARGIN_CALL_RATIO')) || 0.35
  };

  // Lãi/lỗ tách theo nguồn, tính theo % vốn ròng đã nạp (cả hai link); "khác" = phí, thuế, lãi vay, lãi gửi...
  {
    const inv = num(top[3][4]), prof = num(top[2][8]), real = num(llTot[0]) || 0, unrl = num(llTot[4]) || 0, dv = num(llTot[7]) || 0;
    if (inv) out.brk = { unrl: unrl / inv, real: real / inv, div: dv / inv, other: (prof - real - unrl - dv) / inv, total: prof / inv };
  }

  // Cổ tức tiền mặt đã nhận (sao kê, loại "Cổ tức"), 24 tháng gần nhất. Link chia sẻ: chỉ % NAV.
  {
    const sk = ss.getSheetByName('Tổng hợp sao kê');
    const from = Utilities.formatDate(new Date(Date.now() - 730 * 86400000), TZ, 'yyyy-MM-dd');
    out.divRecv = sk.getRange(2, 1, Math.max(sk.getLastRow() - 1, 1), 9).getValues()
      .filter(r => r[1] instanceof Date && r[3] === 'Cổ tức' && iso(r[1]) >= from)
      .map(r => {
        const amt = num(r[2]) || 0, o = { d: iso(r[1]), code: r[4] || r[8] || '' };
        if (showMoney) o.amt = amt; else o.pct = navNow ? amt / navNow : null;
        return o;
      });
  }

  // Chỉ số so sánh thêm: VN30, VN-Midcap (cùng ngày với chuỗi NAV)
  try {
    const bh = benchHistory_(), dates = series.map(s => s.d);
    out.bench = { VN30: alignBench_(bh.VN30, dates), VNMID: alignBench_(bh.VNMID, dates) };
  } catch (e) { out.bench = {}; }

  // Lịch cổ tức. Link chia sẻ không có KL và số tiền (chỉ % NAV, % vốn).
  //  - "Chờ về": đọc THẲNG từ sheet "Cổ tức chờ về" (cột H là công thức, đổi ngay khi sao kê có tiền về) — nguồn duy nhất.
  //  - "Đã công bố" / "Ước tính": từ sheet "Lịch cổ tức" (capNhatLichCoTuc, cuối ngày hoặc ngay sau khi nhập sao kê).
  {
    const invNow = num(top[3][4]);
    const pctOf = (amt, base) => amt != null && base ? amt / base : null;
    const cal = [], waitKey = {};
    const cvs = ss.getSheetByName('Cổ tức chờ về');
    if (cvs && cvs.getLastRow() > 1) cvs.getRange(2, 1, cvs.getLastRow() - 1, 9).getValues().forEach(r => {
      if (!r[1] || r[7] !== 'Chờ về' || !(Number(r[8]) > 0)) return;
      const code = String(r[1]).trim(), amt = Number(r[8]);
      waitKey[code + '|' + iso(r[2])] = true;
      const o = { code, status: 'Chờ về', type: 'Tiền', ex: iso(r[2]), pay: iso(r[3]), dps: num(r[5]), pctNav: pctOf(amt, navNow), pctCap: pctOf(amt, invNow) };
      if (showMoney) Object.assign(o, { qty: num(r[4]), amt, acct: String(r[0] || '') });
      cal.push(o);
    });
    const lc = ss.getSheetByName('Lịch cổ tức');
    if (lc && lc.getLastRow() > 1) lc.getRange(2, 1, lc.getLastRow() - 1, 8).getValues()
      .filter(r => r[0] && r[1] !== 'Chờ về' && !waitKey[String(r[0]).trim() + '|' + iso(r[3])])  // bỏ dòng cũ / trùng với "Chờ về"
      .forEach(r => {
        const amt = num(r[7]);
        const o = { code: String(r[0]).trim(), status: r[1], type: r[2], ex: iso(r[3]), pay: iso(r[4]), dps: num(r[5]),
          pctNav: /tiền/i.test(r[2]) ? pctOf(amt, navNow) : null, pctCap: /tiền/i.test(r[2]) ? pctOf(amt, invNow) : null };
        if (showMoney) Object.assign(o, { qty: num(r[6]), amt });
        cal.push(o);
      });
    if (cal.length) out.divCal = cal;
  }

  // Kết quả kinh doanh từng quý của các mã đang giữ (tỷ đồng, số công khai của doanh nghiệp). Quý mới nhất đứng trước.
  try {
    const kq = ss.getSheetByName('Kết quả kinh doanh');
    if (kq && kq.getLastRow() > 1) {
      const held = {}, fin = {};
      out.holdings.forEach(h => held[h.code] = true);
      kq.getRange(2, 1, kq.getLastRow() - 1, 18).getValues().forEach(r => {
        const c = String(r[0]).trim(), p = String(r[7]).trim(), v = String(r[12]).trim();
        if (held[c] && r[1] instanceof Date) (fin[c] = fin[c] || { q: [], plan: [] }).q.push([iso(r[1]), num(r[2]), num(r[3]), num(r[4])]);
        if (held[p]) (fin[p] = fin[p] || { q: [], plan: [] }).plan.push([Number(r[8]), num(r[9]), num(r[10])]);
        if (v === 'VNINDEX') out.finIdx = { pe: num(r[13]), pe1: num(r[14]), pb: num(r[15]), pb1: num(r[16]) };
        if (held[v]) (fin[v] = fin[v] || { q: [], plan: [] }).val = { pe: num(r[13]), pe1: num(r[14]), pb: num(r[15]), pb1: num(r[16]), roe: num(r[17]) };
      });
      Object.keys(fin).forEach(c => fin[c].q.sort((a, b) => a[0] < b[0] ? 1 : -1));
      out.fin = fin;
    }
  } catch (e) {}

  if (showMoney) {
    out.today.pl = todayPL;
    out.money = {
      nav: navNow, stocks: num(top[2][1]), cashNet: num(top[1][1]),
      cash: num(top[5][4]), margin: num(top[6][4]), pending: num(top[7][4]),
      invested: num(top[3][4]), deposits: num(top[1][4]), withdrawals: num(top[2][4]),
      profit: num(top[2][8]),
      realized: num(llTot[0]), unrealized: num(llTot[4]), dividends: num(llTot[7])
    };
    // Lịch sử đầu tư: nạp/rút, mua/bán, cổ tức, trái phiếu
    const TYPES = { 'Nạp tiền': 'flow', 'Rút tiền': 'flow', 'Mua CP': 'buy', 'Bán CP': 'sell', 'Cổ tức': 'div',
      'Mua TP': 'bond', 'Bán TP': 'bond', 'Gốc trái phiếu': 'bond', 'Lãi trái phiếu': 'div' };
    const sk = ss.getSheetByName('Tổng hợp sao kê');
    const rows = sk.getRange(2, 1, Math.max(sk.getLastRow() - 1, 1), 9).getValues()
      .filter(r => r[1] instanceof Date && TYPES[r[3]])
      .map(r => ({ d: iso(r[1]), acct: r[0], type: r[3], g: TYPES[r[3]], code: r[4] || r[8] || '', qty: num(r[5]), price: num(r[6]), amt: num(r[2]) }));
    ss.getSheetByName('Cổ tức CP').getRange('A2:H').getValues()
      .filter(r => r[1] instanceof Date && r[4])
      .forEach(r => rows.push({ d: iso(r[1]), acct: r[0] || '', type: 'Cổ tức CP', g: 'div', code: r[4], qty: num(r[5]), price: null, amt: null }));
    out.history = rows.sort((a, b) => a.d < b.d ? 1 : a.d > b.d ? -1 : 0);
  }
  if (owner) {
    out.checks = bc.getRange('H13:I20').getValues().filter(r => r[0] !== '').map(r => ({ name: r[0], value: r[1] }));
    // cho tab "Cập nhật": các sheet sao kê, tiền chờ về theo công ty, số dư tiền theo công ty
    try {
      out.stmtSheets = danhSachSheetSaoKe();
      const tm = ss.getSheetByName('Tiền mặt'), h = tm.getRange(1, 1, 6, tm.getLastColumn()).getValues();
      out.pendingBy = {}; out.cashBy = {};
      h[0].forEach((name, c) => { if (c > 0 && name && name !== 'Tổng') { out.pendingBy[name] = num(h[5][c]) || 0; out.cashBy[name] = num(h[4][c]) || 0; } });
    } catch (e) {}
  }
  return out;
}

// IRR theo ngày thực (XIRR). cf: [[thời điểm ms, số tiền]] (âm = bỏ vào, dương = rút ra/giá trị cuối).
function xirr_(cf) {
  if (cf.length < 2) return null;
  const t0 = cf[0][0];
  const f = r => cf.reduce((s, c) => s + c[1] / Math.pow(1 + r, (c[0] - t0) / 864e5 / 365), 0);
  let lo = -0.99, hi = 10, flo = f(lo), fhi = f(hi);
  if (!isFinite(flo) || !isFinite(fhi) || flo * fhi > 0) return null;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2, fm = f(mid);
    if (Math.abs(fm) < 1e-6 || hi - lo < 1e-9) return mid;
    if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
  }
  return (lo + hi) / 2;
}

// MWR/năm tại từng điểm của chuỗi NAV: danh mục (NAV thật) và mua VN-Index với cùng dòng tiền nạp/rút.
function mwrTheoThoiGian_(ss, flows, nv, iso, num) {
  const ms = k => new Date(k + 'T00:00:00+07:00').getTime();
  // giá đóng cửa VN-Index theo ngày (sheet Index: A ngày, B điểm), để quy đổi tiền nạp ra "đơn vị chỉ số"
  const ix = ss.getSheetByName('Index').getRange('A2:B').getValues()
    .filter(r => r[0] instanceof Date && num(r[1]) !== null).map(r => [iso(r[0]), r[1]])
    .sort((a, b) => a[0] < b[0] ? -1 : 1);
  const idxAt = k => { let v = null; for (let j = 0; j < ix.length && ix[j][0] <= k; j++) v = ix[j][1]; return v != null ? v : (ix.length ? ix[0][1] : null); };
  const fl = flows.map(f => ({ d: f[0], t: ms(f[0]), a: Number(f[1]) || 0, u: 0 }));
  fl.forEach(f => { const i = idxAt(f.d); f.u = i ? f.a / i : 0; });
  if (!fl.length) return null;
  const first = fl[0].t, p = [], b = [];
  nv.forEach(r => {
    const d = iso(r[0]), t = ms(d), nav = num(r[2]), ind = num(r[5]);
    if (t - first < 90 * 864e5 || nav == null || ind == null) { p.push(null); b.push(null); return; }
    const used = fl.filter(f => f.d <= d);
    const cf = used.map(f => [f.t, -f.a]);
    const units = used.reduce((s, f) => s + f.u, 0);
    const rp = xirr_(cf.concat([[t, nav]])), rb = xirr_(cf.concat([[t, units * ind]]));
    p.push(rp == null ? null : Math.round(rp * 1e5) / 1e5); b.push(rb == null ? null : Math.round(rb * 1e5) / 1e5);
  });
  return { p, b };
}
