// Cập nhật giá, VN-Index, giá lịch sử, NAV, cổ tức, giá vốn. Nguồn dữ liệu: API công khai của VNDirect.
// Cấu hình (sheet, khoá link riêng...) nằm ở Config.gs và Thuộc tính tập lệnh, không sửa ở đây.

function capNhatGia() {
  const sh = ss_().getSheetByName(SHEET);
  const last = sh.getLastRow();
  if (last < 2) return;
  const n = last - 1;
  const codes = sh.getRange(2, 1, n, 1).getValues().flat().map(c => String(c).trim().toUpperCase());
  const gia = sh.getRange(2, 3, n, 1).getValues();   // giữ giá cũ nếu mã nào lỗi
  const pct = sh.getRange(2, 11, n, 1).getValues();

  const now = Math.floor(Date.now() / 1000), from = now - 10 * 86400;
  const idx = [], reqs = [];
  codes.forEach((c, i) => {
    if (!c) return;
    idx.push(i);
    reqs.push({
      url: `https://dchart-api.vndirect.com.vn/dchart/history?resolution=D&symbol=${c}&from=${from}&to=${now}`,
      muteHttpExceptions: true,
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
  });

  UrlFetchApp.fetchAll(reqs).forEach((r, k) => {
    try {
      const d = JSON.parse(r.getContentText());
      const m = d.c.length;
      if (d.s !== 'ok' || m < 2) return;
      const p = Math.round(d.c[m - 1] * 1000);
      const tc = d.c[m - 2] * 1000;
      gia[idx[k]] = [p];
      pct[idx[k]] = [(p - tc) / tc];
    } catch (e) {}
  });

  sh.getRange(2, 3, n, 1).setValues(gia);
  sh.getRange(1, 11, 1, 2).setValues([['% phiên', 'Cập nhật']]);
  sh.getRange(2, 11, n, 1).setValues(pct).setNumberFormat('0.00%');
  sh.getRange(2, 12).setValue(new Date()).setNumberFormat('dd/MM HH:mm:ss');
  xoaDemWeb_(); // giá mới -> trang web dựng lại ở lần mở tiếp theo
}

// Giá vốn bình quân di động, gộp mọi tài khoản -> sheet "Giá vốn" (Lãi lỗ theo mã đọc giá vốn, lãi đã chốt từ đây).
// Mua thêm: giá vốn = (vốn cũ + tiền mua) / KL mới. Bán: giá vốn giữ nguyên, lãi đã chốt += tiền bán − giá vốn × KL bán.
// Bán hết: giá vốn về 0, lần mua sau bắt đầu lần giữ mới. CP cổ tức/thưởng (sheet Cổ tức CP) giá 0.
// Thứ tự theo ngày khớp lệnh (lấy từ ghi chú nếu có); cùng ngày: CP thưởng -> bán -> mua.
function tinhGiaVon() {
  const TZ = 'Asia/Ho_Chi_Minh';
  const ss = ss_();
  const key = d => Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
  const vn = s => { const m = String(s).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${('0' + m[2]).slice(-2)}-${('0' + m[1]).slice(-2)}` : null; };
  const ev = []; // [ngày, thứ tự, mã, KL (+mua/-bán), tiền]
  const sk = ss.getSheetByName('Tổng hợp sao kê');
  sk.getRange(2, 1, sk.getLastRow() - 1, 8).getValues().forEach(r => {
    if (!(r[1] instanceof Date) || !r[4] || (r[3] !== 'Mua CP' && r[3] !== 'Bán CP')) return;
    const q = Math.abs(Number(r[5]) || 0), amt = Math.abs(Number(r[2]) || 0), ban = r[3] === 'Bán CP';
    if (!q) return;
    const m = String(r[7]).match(/[Nn]gày:? ?(\d{1,2}\/\d{1,2}\/\d{4})/);
    ev.push([m ? vn(m[1]) : key(r[1]), ban ? 1 : 2, String(r[4]).trim(), ban ? -q : q, amt]);
  });
  ss.getSheetByName('Cổ tức CP').getRange('A2:F').getValues().forEach(r => {
    if (r[1] instanceof Date && r[4] && Number(r[5]) > 0) ev.push([key(r[1]), 0, String(r[4]).trim(), Number(r[5]), 0]);
  });
  ev.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]);

  const st = {};
  ev.forEach(([d, , c, q, amt]) => {
    const s = st[c] || (st[c] = { qty: 0, cost: 0, real: 0, start: '' });
    if (q > 0) {
      if (s.qty <= 0) { s.qty = 0; s.cost = 0; s.start = d; }
      s.qty += q; s.cost += amt;
    } else {
      const kl = -q, avg = s.qty > 0 ? s.cost / s.qty : 0;
      s.real += amt - avg * kl;
      s.qty -= kl;
      if (s.qty <= 0) { s.qty = 0; s.cost = 0; s.start = ''; } else s.cost -= avg * kl;
    }
  });
  const out = Object.keys(st).sort().map(c => {
    const s = st[c];
    return [c, s.qty, s.qty > 0 ? s.cost / s.qty : '', Math.round(s.cost), Math.round(s.real),
      s.start ? new Date(s.start + 'T00:00:00+07:00') : ''];
  });
  const sh = ss.getSheetByName('Giá vốn');
  sh.getRange(2, 1, Math.max(sh.getMaxRows() - 1, 1), 6).clearContent();
  if (out.length) sh.getRange(2, 1, out.length, 6).setValues(out);
}

// Trigger gọi hàm này mỗi 5 phút: giá vốn luôn tính lại; giá cổ phiếu chỉ trong giờ giao dịch, thứ 2–6
function chayTuDong() {
  try { tinhGiaVon(); } catch (e) { console.warn(e); }
  const [thu, hm] = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'u HHmm').split(' ').map(Number);
  if (thu > 5 || hm < 900 || hm > 1505) return;
  capNhatGia();
}

// Thêm giá đóng cửa VN-Index các phiên còn thiếu vào đầu sheet "Index" (mới nhất ở dòng 2)
function capNhatIndex() {
  const TZ = 'Asia/Ho_Chi_Minh';
  const sh = ss_().getSheetByName('Index');
  const top = sh.getRange(2, 1).getValue();
  const topKey = top instanceof Date ? Utilities.formatDate(top, TZ, 'yyyy-MM-dd') : '';

  const now = Math.floor(Date.now() / 1000);
  const r = UrlFetchApp.fetch(
    `https://dchart-api.vndirect.com.vn/dchart/history?resolution=D&symbol=VNINDEX&from=${now - 40 * 86400}&to=${now}`,
    { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
  const d = JSON.parse(r.getContentText());
  if (d.s !== 'ok') return;

  const today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  const hm = Number(Utilities.formatDate(new Date(), TZ, 'HHmm'));
  const rows = [];
  d.t.forEach((t, i) => {
    const key = Utilities.formatDate(new Date(t * 1000), TZ, 'yyyy-MM-dd');
    if (key <= topKey) return;                 // đã có trong sheet
    if (key === today && hm < 1500) return;    // phiên hôm nay chưa đóng cửa
    const [y, m, dd] = key.split('-').map(Number);
    rows.push([Date.UTC(y, m - 1, dd) / 86400000 + 25569, d.c[i]]); // số ngày kiểu Sheets
  });
  if (!rows.length) return;

  rows.reverse(); // mới nhất lên đầu
  sh.insertRowsBefore(2, rows.length);
  sh.getRange(rows.length + 2, 1, 1, 2).copyFormatToRange(sh, 1, 2, 2, rows.length + 1);
  sh.getRange(2, 1, rows.length, 2).setValues(rows);
}

// Ghi NAV cuối phiên vào sheet "NAV" (mỗi phiên 1 dòng, cũ ở trên, mới ở dưới).
// Script chỉ ghi Ngày (A), NAV (C), VN-Index (F); các cột còn lại là công thức chép từ dòng trên.
function ghiNAV() {
  const TZ = 'Asia/Ho_Chi_Minh';
  const ss = ss_();
  SpreadsheetApp.flush();
  const today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');

  const idx = ss.getSheetByName('Index');
  const idxDate = idx.getRange(2, 1).getValue();
  if (!(idxDate instanceof Date) || Utilities.formatDate(idxDate, TZ, 'yyyy-MM-dd') !== today) return; // không có phiên
  const vni = idx.getRange(2, 2).getValue();
  const nav = ss.getSheetByName('Báo cáo').getRange('B4').getValue(); // Tổng giá trị
  if (typeof nav !== 'number') return;

  const sh = ss.getSheetByName('NAV');
  const last = sh.getRange(1, 1, sh.getMaxRows(), 1).getValues().filter(r => r[0] !== '').length; // dòng cuối có dữ liệu
  const lastDate = sh.getRange(last, 1).getValue();
  let row = last + 1;
  if (lastDate instanceof Date && Utilities.formatDate(lastDate, TZ, 'yyyy-MM-dd') === today) row = last; // chạy lại trong ngày: ghi đè
  if (last < 2) row = 2; // sheet mới: dòng 2 đã có sẵn công thức, chỉ cần ghi số
  else if (row > last) sh.getRange(last, 1, 1, 10).copyTo(sh.getRange(row, 1, 1, 10)); // chép công thức + định dạng

  const [y, m, d] = today.split('-').map(Number);
  sh.getRange(row, 1).setValue(Date.UTC(y, m - 1, d) / 86400000 + 25569);
  sh.getRange(row, 3).setValue(nav);
  sh.getRange(row, 6).setValue(vni);
}

// Điền giá đóng cửa cuối tháng (giá thực, chưa điều chỉnh cổ tức) vào sheet "Giá lịch sử"
// cho các ô có khối lượng đang giữ (> 0). Tháng hiện tại bỏ qua vì Phân tích dùng Bảng giá.
// Ghi lại toàn bộ khối mỗi lần chạy nên nếu thêm mã mới làm lệch cột thì tự khớp lại.
function dienGiaLichSu() {
  const TZ = 'Asia/Ho_Chi_Minh';
  const OFF = 37; // dòng khối lượng = dòng giá + 37 (vd giá dòng 5 <-> khối lượng dòng 42)
  const sh = ss_().getSheetByName('Giá lịch sử');
  const nCol = sh.getLastColumn() - 1;
  const codes = sh.getRange(4, 2, 1, nCol).getValues()[0].map(c => String(c).trim().toUpperCase());
  const dates = sh.getRange(5, 1, OFF - 1, 1).getValues().flat().filter(d => d instanceof Date);
  const n = dates.length - 1; // bỏ tháng hiện tại
  if (n < 1) return;
  const keys = dates.slice(0, n).map(d => Utilities.formatDate(d, TZ, 'yyyy-MM-dd'));
  const qty = sh.getRange(5 + OFF, 2, n, nCol).getValues();

  const cols = codes.map((c, j) => j).filter(j => codes[j] && qty.some(r => Number(r[j]) > 0));
  const fromKey = Utilities.formatDate(new Date(dates[0].getTime() - 20 * 86400000), TZ, 'yyyy-MM-dd');
  const toKey = keys[n - 1];
  const resp = UrlFetchApp.fetchAll(cols.map(j => ({
    url: `https://api-finfo.vndirect.com.vn/v4/stock_prices?sort=date&size=1000&page=1&q=code:${codes[j]}~date:gte:${fromKey}~date:lte:${toKey}`,
    muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' }
  })));

  const out = qty.map(r => r.map(() => ''));
  cols.forEach((j, k) => {
    let bars;
    try { bars = JSON.parse(resp[k].getContentText()).data.map(b => [b.date, b.close]); } catch (e) { return; }
    bars.sort((a, b) => a[0] < b[0] ? -1 : 1);
    keys.forEach((key, i) => {
      if (!(Number(qty[i][j]) > 0)) return;
      let p = '';
      for (const [bk, c] of bars) { if (bk <= key) p = Math.round(c * 1000); else break; }
      out[i][j] = p;
    });
  });
  sh.getRange(5, 2, n, nCol).setValues(out);
}

// Cổ tức tự động (chạy cuối ngày, xét các sự kiện trong 200 ngày gần nhất, đã qua ngày GDKHQ):
// 1) Cổ tức bằng cổ phiếu / cổ phiếu thưởng (VNDirect STOCKDIV, KINDDIV): nếu sheet "Cổ tức CP" chưa có dòng
//    của mã đó quanh ngày GDKHQ (±10 ngày) thì tự thêm dòng, ngày = GDKHQ, KL = KL giữ × tỷ lệ (làm tròn xuống, từng TK).
// 2) Cổ tức tiền mặt (DIVIDEND): ghi vào "Cổ tức chờ về" từ ngày GDKHQ (như quỹ ghi "phải thu");
//    cột H/I của sheet đó là công thức: khi sao kê có dòng cổ tức tương ứng -> "Đã về", thôi tính chờ về.
// KL giữ = KL ở từng tài khoản trước ngày GDKHQ (theo ngày khớp lệnh trong ghi chú) + CP cổ tức/thưởng đã nhận.
function capNhatCoTucChoVe() {
  const TZ = 'Asia/Ho_Chi_Minh', NGAY = 200, THUE = 0.05;
  const ss = ss_();
  const key = d => Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
  const vn = s => { const m = String(s).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${('0' + m[2]).slice(-2)}-${('0' + m[1]).slice(-2)}` : null; };
  const toDate = k => k ? new Date(k.slice(0, 10) + 'T00:00:00+07:00') : '';
  const days = (a, b) => Math.abs(new Date(a) - new Date(b)) / 86400000;
  const today = key(new Date()), from = key(new Date(Date.now() - NGAY * 86400000));

  const sk = ss.getSheetByName('Tổng hợp sao kê');
  const trades = []; // [ngày khớp, tài khoản, mã, KL]
  sk.getRange(2, 1, sk.getLastRow() - 1, 8).getValues().forEach(r => {
    if (!(r[1] instanceof Date) || !r[4] || (r[3] !== 'Mua CP' && r[3] !== 'Bán CP')) return;
    let q = Number(r[5]) || 0;
    if (r[3] === 'Bán CP') q = -Math.abs(q);
    const m = String(r[7]).match(/[Nn]gày:? ?(\d{1,2}\/\d{1,2}\/\d{4})/);
    trades.push([m ? vn(m[1]) : key(r[1]), r[0], String(r[4]).trim(), q]);
  });
  const accts = [...new Set(trades.map(t => t[1]))];
  const hold = (a, c, d) => trades.reduce((s, t) => t[1] === a && t[2] === c && t[0] < d ? s + t[3] : s, 0);
  // CP cổ tức/thưởng đã ghi: tài khoản lấy từ cột A, hoặc "TK xxx" trong ghi chú, hoặc TK đang giữ nhiều nhất
  const ctSh = ss.getSheetByName('Cổ tức CP');
  const daGhi = []; // [ngày, mã]
  ctSh.getRange('A2:H').getValues()
    .filter(r => r[1] instanceof Date && r[4]).sort((x, y) => x[1] - y[1]).forEach(r => {
      const d = key(r[1]), c = String(r[4]).trim();
      let acct = r[0] || (String(r[7]).match(/TK (\w+)/) || [])[1], best = 0;
      if (!acct) accts.forEach(a => { const h = hold(a, c, d); if (h > best) { best = h; acct = a; } });
      if (acct) trades.push([d, acct, c, Number(r[5]) || 0]);
      daGhi.push([d, c]);
    });

  // Mã có giữ trong khoảng thời gian xét
  const codes = [...new Set(trades.map(t => t[2]))].filter(c =>
    accts.some(a => hold(a, c, from) > 0) || trades.some(t => t[2] === c && t[0] >= from));
  const resp = UrlFetchApp.fetchAll(codes.map(c => ({
    url: `https://api-finfo.vndirect.com.vn/v4/events?q=code:${c}~type:DIVIDEND,STOCKDIV,KINDDIV~locale:VN&sort=effectiveDate:desc&size=30`,
    muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' }
  })));
  const evs = [];
  codes.forEach((c, k) => {
    let ev;
    try { ev = JSON.parse(resp[k].getContentText()).data; } catch (e) { ev = null; }
    if (!ev) throw new Error('Không lấy được sự kiện cổ tức của ' + c + ' — giữ nguyên dữ liệu cũ');
    ev.forEach(e => {
      const ex = (e.effectiveDate || '').slice(0, 10);
      if (ex && ex >= from && ex <= today) evs.push({ c, ex, e });
    });
  });
  evs.sort((x, y) => x.ex < y.ex ? -1 : 1); // theo thời gian để CP thưởng trước được tính vào đợt sau

  // 1) Cổ tức bằng cổ phiếu / cổ phiếu thưởng
  const moi = [];
  evs.filter(v => v.e.type === 'STOCKDIV' || v.e.type === 'KINDDIV').forEach(({ c, ex, e }) => {
    const ratio = Number(e.ratio) || 0;
    if (ratio <= 0 || daGhi.some(([d, cc]) => cc === c && days(d, ex) <= 10)) return;
    accts.forEach(a => {
      const q = Math.floor(hold(a, c, ex) * ratio / 100 + 1e-9);
      if (q <= 0) return;
      const loai = e.type === 'KINDDIV' ? 'Cổ phiếu thưởng' : 'Trả cổ tức bằng cổ phiếu';
      moi.push(['', toDate(ex), '', 'Cổ tức', c, q, '', `${loai}, tỉ lệ 100:${ratio} (tự động theo GDKHQ, TK ${a})`]);
      trades.push([ex, a, c, q]);
    });
    daGhi.push([ex, c]);
  });
  if (moi.length) ctSh.getRange(ctSh.getLastRow() + 1, 1, moi.length, 8).setValues(moi);

  // 2) Cổ tức tiền mặt
  const out = [];
  evs.filter(v => v.e.type === 'DIVIDEND').forEach(({ c, ex, e }) => {
    const dps = Number(e.dividend) || 0;
    if (dps <= 0) return;
    accts.forEach(a => {
      const h = hold(a, c, ex);
      if (h > 0) out.push([a, c, toDate(ex), toDate(e.actualDate || e.expiredDate), h, dps, Math.round(h * dps * (1 - THUE))]);
    });
  });
  out.sort((x, y) => y[2] - x[2]);
  const sh = ss.getSheetByName('Cổ tức chờ về');
  sh.getRange(2, 1, Math.max(sh.getMaxRows() - 1, 1), 7).clearContent();
  if (out.length) sh.getRange(2, 1, out.length, 7).setValues(out);
  return { coPhieuMoi: moi.length, tienMat: out.length };
}

// Chạy cuối mỗi ngày: giá chốt phiên -> VN-Index -> giá lịch sử -> cổ tức chờ về -> ghi NAV
// Lịch cổ tức 12 tháng tới cho các mã đang giữ -> sheet "Lịch cổ tức" (tự tạo nếu chưa có).
//  - "Đã công bố": sự kiện VNDirect có ngày GDKHQ từ hôm nay trở đi (tiền mặt và cổ phiếu).
//  - Đợt đã qua GDKHQ mà chưa trả KHÔNG ghi ở đây: nguồn duy nhất là sheet "Cổ tức chờ về" (web đọc thẳng từ đó).
//  - "Ước tính": mã từng trả cổ tức tiền trong 12 tháng qua mà chưa công bố đợt tương ứng năm nay
//    -> giả định trả lại cùng mức, cùng thời điểm (+1 năm), tính trên KL đang giữ.
function capNhatLichCoTuc() {
  const TZ = 'Asia/Ho_Chi_Minh', THUE = 0.05, ss = ss_();
  const key = d => Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
  const toDate = k => k ? new Date(k.slice(0, 10) + 'T00:00:00+07:00') : '';
  const addYear = k => k ? (Number(k.slice(0, 4)) + 1) + k.slice(4, 10) : '';
  const today = key(new Date()), yearAgo = key(new Date(Date.now() - 365 * 86400000)), horizon = key(new Date(Date.now() + 365 * 86400000));
  const held = {};
  ss.getSheetByName('Giá vốn').getRange('A2:B').getValues().forEach(r => { if (r[0] && Number(r[1]) > 0) held[String(r[0]).trim()] = Number(r[1]); });
  const codes = Object.keys(held);
  const out = [];
  if (codes.length) {
    const resp = UrlFetchApp.fetchAll(codes.map(c => ({
      url: `https://api-finfo.vndirect.com.vn/v4/events?q=code:${c}~type:DIVIDEND,STOCKDIV,KINDDIV~locale:VN&sort=effectiveDate:desc&size=20`,
      muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } })));
    codes.forEach((c, k) => {
      let ev; try { ev = JSON.parse(resp[k].getContentText()).data || []; } catch (e) { return; }
      const seenEv = {};  // API đôi khi trả trùng một sự kiện
      ev = ev.filter(e => { const id = [e.type, (e.effectiveDate || '').slice(0, 10), e.dividend, e.ratio].join('|'); return seenEv[id] ? false : (seenEv[id] = true); });
      const q = held[c];
      const future = ev.filter(e => (e.effectiveDate || '').slice(0, 10) >= today);  // đúng ngày GDKHQ có thể trùng "Cổ tức chờ về": web tự bỏ trùng
      future.forEach(e => {
        const ex = e.effectiveDate.slice(0, 10), pay = (e.actualDate || e.expiredDate || '').slice(0, 10);
        if (e.type === 'DIVIDEND' && Number(e.dividend) > 0)
          out.push([c, 'Đã công bố', 'Tiền', toDate(ex), toDate(pay), Number(e.dividend), q, Math.round(q * e.dividend * (1 - THUE))]);
        else if ((e.type === 'STOCKDIV' || e.type === 'KINDDIV') && Number(e.ratio) > 0)
          out.push([c, 'Đã công bố', e.type === 'KINDDIV' ? 'CP thưởng' : 'Cổ phiếu', toDate(ex), toDate(pay), '100:' + e.ratio, q, Math.floor(q * e.ratio / 100)]);
      });
      ev.filter(e => e.type === 'DIVIDEND' && Number(e.dividend) > 0 && (e.effectiveDate || '').slice(0, 10) >= yearAgo && e.effectiveDate.slice(0, 10) < today).forEach(e => {
        const ex = addYear(e.effectiveDate.slice(0, 10)), pay = addYear((e.actualDate || e.expiredDate || '').slice(0, 10));
        if (ex > horizon) return;
        // đã có đợt thật gần ngày ước tính (kể cả đợt vừa qua GDKHQ, đang chờ về) → không ước tính trùng
        const srcEx = e.effectiveDate.slice(0, 10);
        const announced = ev.some(f => f.type === 'DIVIDEND' && (f.effectiveDate || '').slice(0, 10) > srcEx &&
          Math.abs(new Date(f.effectiveDate.slice(0, 10)) - new Date(ex)) < 75 * 86400000);
        if (!announced) out.push([c, 'Ước tính', 'Tiền', toDate(ex), toDate(pay || ex), Number(e.dividend), q, Math.round(q * e.dividend * (1 - THUE))]);
      });
    });
  }
  out.sort((a, b) => (a[4] || a[3]) - (b[4] || b[3]));
  let sh = ss.getSheetByName('Lịch cổ tức');
  if (!sh) {
    sh = ss.insertSheet('Lịch cổ tức');
    sh.getRange(1, 1, 1, 9).setValues([['Mã', 'Trạng thái', 'Loại', 'Ngày GDKHQ', 'Ngày trả', 'Cổ tức/CP (đ) hoặc tỷ lệ', 'KL đang giữ', 'Tiền sau thuế / CP nhận', 'Tự động (capNhatLichCoTuc, cuối ngày). "Ước tính" = giả định lặp lại đợt cùng kỳ năm trước.']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  sh.getRange(2, 1, Math.max(sh.getMaxRows() - 1, 1), 8).clearContent();
  if (out.length) {
    sh.getRange(2, 1, out.length, 8).setValues(out);
    sh.getRange(2, 4, out.length, 2).setNumberFormat('dd/mm/yyyy');
    sh.getRange(2, 7, out.length, 2).setNumberFormat('#,##0');
  }
}

// Làm mới cổ tức ngay sau khi nhập sao kê (không đợi cuối ngày): chờ về -> lịch cổ tức.
function lamMoiCoTuc_() {
  try { capNhatCoTucChoVe(); } catch (e) { console.warn(e); }
  SpreadsheetApp.flush();
  try { capNhatLichCoTuc(); } catch (e) { console.warn(e); }
}

// Kết quả kinh doanh từng quý (hợp nhất) + kế hoạch năm của các mã đang giữ -> sheet "Kết quả kinh doanh".
// A:F = số từng quý (tỷ đồng); H:K = kế hoạch năm (tỷ đồng); M:R = P/E, P/B, ROE. Mã nào tải lỗi thì giữ số cũ.
function capNhatKQKD() {
  const TZ = 'Asia/Ho_Chi_Minh', B = 'https://api-finfo.vndirect.com.vn/v4/', ss = ss_(), nowY = Number(Utilities.formatDate(new Date(), TZ, 'yyyy'));
  const codes = [];
  ss.getSheetByName('Giá vốn').getRange('A2:B').getValues().forEach(r => { if (r[0] && Number(r[1]) > 0) codes.push(String(r[0]).trim()); });
  if (!codes.length) return;
  let sh = ss.getSheetByName('Kết quả kinh doanh');
  if (!sh) {
    sh = ss.insertSheet('Kết quả kinh doanh');
    sh.getRange(1, 1, 1, 20).setValues([['Mã', 'Quý (ngày cuối quý)', 'Doanh thu thuần / Tổng thu nhập hoạt động (tỷ)', 'LN sau thuế (tỷ)', 'LN sau thuế của cổ đông công ty mẹ (tỷ)', 'Cập nhật lúc', '', 'Mã', 'Năm kế hoạch', 'KH doanh thu (tỷ)', 'KH LN sau thuế (tỷ)', '', 'Mã', 'P/E', 'P/E TB 1 năm', 'P/B', 'P/B TB 1 năm', 'ROE (4 quý)', '', 'Tự động (capNhatKQKD, cuối ngày). Nguồn: VNDirect.']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  const n = Math.max(sh.getLastRow() - 1, 0), old = n ? sh.getRange(2, 1, n, 18).getValues() : [];
  const req = u => ({ url: B + u, muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
  const urls = [];
  // 23000 = LNST công ty mẹ, 23003 = LNST, 21001 = doanh thu thuần, 421701 = tổng thu nhập hoạt động (ngân hàng)
  codes.forEach(c => urls.push(
    req(`financial_statements?q=code:${c}~reportType:QUARTER~itemCode:23000,23003,21001,421701&sort=fiscalDate:desc&size=60`),
    req(`company_forecast?q=code:${c}~fiscalYear:gte:${nowY - 1}&sort=fiscalYear:desc&size=2`),
    req(`ratios?q=code:${c}~ratioCode:PRICE_TO_EARNINGS,PRICE_TO_EARNINGS_AVG_CR_1Y,PRICE_TO_BOOK,PRICE_TO_BOOK_AVG_CR_1Y&sort=reportDate:desc&size=8`),
    req(`ratios?q=code:${c}~ratioCode:ROAE_TR_AVG5Q&sort=reportDate:desc&size=1`)));
  urls.push(req(`ratios?q=code:VNINDEX~ratioCode:PRICE_TO_EARNINGS,PRICE_TO_EARNINGS_AVG_CR_1Y,PRICE_TO_BOOK,PRICE_TO_BOOK_AVG_CR_1Y&sort=reportDate:desc&size=8`));  // mốc so sánh
  const resp = UrlFetchApp.fetchAll(urls);
  const data = i => { try { return JSON.parse(resp[i].getContentText()).data || []; } catch (e) { return []; } };
  const ty = v => v == null || !isFinite(v) ? '' : Math.round(Number(v) / 1e7) / 100, now = new Date();
  const rows = [], plans = [], vals = [];
  const v = x => x == null || !isFinite(x) ? '' : Math.round(x * 10000) / 10000;
  const addVal = (c, list) => {
    const R = {}, o = old.filter(r => r[12] === c)[0];
    list.forEach(x => { if (R[x.ratioCode] == null) R[x.ratioCode] = x.value; });  // mới nhất đứng trước
    vals.push([c].concat([R.PRICE_TO_EARNINGS, R.PRICE_TO_EARNINGS_AVG_CR_1Y, R.PRICE_TO_BOOK, R.PRICE_TO_BOOK_AVG_CR_1Y, R.ROAE_TR_AVG5Q].map(v).map((x, i) => x === '' && o ? o[13 + i] : x)));
  };
  codes.forEach((c, k) => {
    const Q = {};
    data(4 * k).forEach(x => { const d = x.fiscalDate, o = Q[d] = Q[d] || {}; if (o[x.itemCode] == null) o[x.itemCode] = x.numericValue; });
    const ds = Object.keys(Q).filter(d => Q[d][23000] != null || Q[d][23003] != null).sort().reverse().slice(0, 12);
    if (ds.length) ds.forEach(d => { const o = Q[d]; rows.push([c, new Date(d + 'T00:00:00+07:00'), ty(o[421701] != null ? o[421701] : o[21001]), ty(o[23003]), ty(o[23000] != null ? o[23000] : o[23003]), now]); });
    else old.filter(r => r[0] === c).forEach(r => rows.push(r.slice(0, 6)));
    const pl = data(4 * k + 1).filter(x => x.profitAftTaxEst != null || x.netRevenueEst != null);
    if (pl.length) pl.forEach(x => plans.push([c, x.fiscalYear, ty(x.netRevenueEst), ty(x.profitAftTaxEst)]));
    else old.filter(r => r[7] === c).forEach(r => plans.push(r.slice(7, 11)));
    addVal(c, data(4 * k + 2).concat(data(4 * k + 3)));
  });
  addVal('VNINDEX', data(4 * codes.length));
  if (!rows.length) return;
  sh.getRange(2, 1, Math.max(sh.getMaxRows() - 1, 1), 18).clearContent();
  sh.getRange(2, 1, rows.length, 6).setValues(rows);
  sh.getRange(2, 2, rows.length, 1).setNumberFormat('dd/mm/yyyy');
  sh.getRange(2, 3, rows.length, 3).setNumberFormat('#,##0.0');
  sh.getRange(2, 6, rows.length, 1).setNumberFormat('dd/mm/yyyy hh:mm');
  if (plans.length) { sh.getRange(2, 8, plans.length, 4).setValues(plans); sh.getRange(2, 10, plans.length, 2).setNumberFormat('#,##0.0'); }
  sh.getRange(2, 13, vals.length, 6).setValues(vals);
  sh.getRange(2, 14, vals.length, 4).setNumberFormat('0.00');
  sh.getRange(2, 18, vals.length, 1).setNumberFormat('0.0%');
  xoaDemWeb_();
}

function cuoiNgay() {
  capNhatGia();
  capNhatIndex();
  dienGiaLichSu();
  try { capNhatCoTucChoVe(); } catch (e) { console.warn(e); }
  SpreadsheetApp.flush();
  try { capNhatLichCoTuc(); } catch (e) { console.warn(e); }
  ghiNAV();
  try { capNhatKQKD(); } catch (e) { console.warn(e); }
  xoaDemWeb_();
}

// Chạy 1 lần để tạo lịch: giá cổ phiếu 5 phút/lần trong phiên, cuối ngày lúc ~15:30
function taoTrigger() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('chayTuDong').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('cuoiNgay').timeBased().everyDays(1).atHour(15).nearMinute(30)
    .inTimezone('Asia/Ho_Chi_Minh').create();
}
