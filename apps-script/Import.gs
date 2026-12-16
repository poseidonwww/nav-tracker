// ===================== NHẬP SAO KÊ TỪ FILE =====================
// Menu 📈 NAV → 📥 Nhập sao kê từ file: chọn file Excel/CSV tải từ app/web công ty chứng khoán,
// chọn cột Ngày / Số tiền (hoặc Ghi có + Ghi nợ) / Nội dung, rồi ghi vào sheet công ty tương ứng.
// Chỉ ghi các cột B (Ngày), C (Phát sinh), H (Ghi chú) — các cột còn lại là công thức có sẵn.
// Dòng đã có (trùng ngày + số tiền + nội dung) được bỏ qua, nên nhập lại cùng một file không bị trùng.

function moNhapSaoKe() {
  const html = HtmlService.createHtmlOutputFromFile('Import').setWidth(820).setHeight(640);
  SpreadsheetApp.getUi().showModalDialog(html, 'Nhập sao kê từ file');
}

// Các sheet sao kê: hàng 1 có tiêu đề Tài khoản | Ngày | Phát sinh | Phân loại ... | Ghi chú (cột H)
function danhSachSheetSaoKe() {
  return ss_().getSheets().filter(sh => {
    if (sh.getLastColumn() < 8) return false;
    const h = sh.getRange(1, 1, 1, 8).getValues()[0].map(x => String(x).trim().toLowerCase());
    return h[1] === 'ngày' && h[2] === 'phát sinh' && h[7] === 'ghi chú';
  }).map(sh => sh.getName());
}

// rows: [[ 'yyyy-MM-dd', số tiền, ghi chú ], ...]
function nhapSaoKe(sheetName, rows) {
  const TZ = 'Asia/Ho_Chi_Minh';
  const sh = ss_().getSheetByName(sheetName);
  if (!sh || danhSachSheetSaoKe().indexOf(sheetName) < 0) throw new Error('Không phải sheet sao kê: ' + sheetName);
  const last = Math.max(sh.getLastRow(), 1);
  const cur = last > 1 ? sh.getRange(2, 1, last - 1, 8).getValues() : [];
  const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const keyOf = (d, amt, note) => d + '|' + Math.round(Number(amt) || 0) + '|' + norm(note);
  // Đếm số lần mỗi dòng đã có: sao kê có thể có 2 dòng giống hệt nhau trong cùng ngày (vd. 2 lần thu phí 489 đ),
  // nên chỉ thêm phần dư ra so với sheet chứ không bỏ hết các dòng trùng.
  const have = {};
  let lastRow = 1;
  cur.forEach((r, i) => {
    if (r[1] instanceof Date || r[2] !== '' || r[7] !== '') lastRow = i + 2;
    if (r[1] instanceof Date) { const k = keyOf(Utilities.formatDate(r[1], TZ, 'yyyy-MM-dd'), r[2], r[7]); have[k] = (have[k] || 0) + 1; }
  });
  const add = [];
  let dup = 0, bad = 0;
  rows.forEach(r => {
    const d = String(r[0] || ''), amt = Number(r[1]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !isFinite(amt) || amt === 0) { bad++; return; }
    const k = keyOf(d, amt, r[2]);
    if (have[k] > 0) { have[k]--; dup++; return; }
    add.push([new Date(d + 'T00:00:00+07:00'), Math.round(amt), norm(r[2])]);
  });
  add.sort((a, b) => a[0] - b[0]);
  if (add.length) {
    const start = lastRow + 1;
    if (sh.getMaxRows() < start + add.length) sh.insertRowsAfter(sh.getMaxRows(), start + add.length - sh.getMaxRows());
    sh.getRange(start, 2, add.length, 2).setValues(add.map(r => [r[0], r[1]]));
    sh.getRange(start, 2, add.length, 1).setNumberFormat('dd/mm/yyyy');
    sh.getRange(start, 8, add.length, 1).setValues(add.map(r => [r[2]]));
    // sheet không có công thức ở cột A (nhập tay): ghi tên tài khoản = tên sheet
    if (!sh.getRange(2, 1).getFormula()) sh.getRange(start, 1, add.length, 1).setValue(sheetName);
  }
  xoaDemWeb_();
  // Số dư tiền của sheet sau khi nhập, để đối chiếu với "Số dư cuối kỳ" trên sao kê
  SpreadsheetApp.flush();
  const n = Math.max(sh.getLastRow() - 1, 1);
  const balance = sh.getRange(2, 3, n, 1).getValues().reduce((s, r) => s + (Number(r[0]) || 0), 0);
  if (add.length) {  // giá vốn + cổ tức theo dữ liệu mới, để Sheet và web khớp ngay
    try { tinhGiaVon(); } catch (e) { console.warn(e); }
    lamMoiCoTuc_();
    xoaDemWeb_();
  }
  return { added: add.length, dup, bad, balance: Math.round(balance) };
}
