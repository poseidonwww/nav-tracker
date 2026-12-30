// ===================== CẤU HÌNH & MENU =====================
// Script gắn với Google Sheet (Tiện ích mở rộng → Apps Script), nên không cần khai báo id Sheet.
// Cấu hình riêng của từng người nằm trong "Thuộc tính tập lệnh" (Cài đặt dự án → Thuộc tính tập lệnh), KHÔNG nằm trong mã:
//   OWNER_KEY     khoá của link riêng (hiện cả số tiền). Tự tạo khi chạy "Cài đặt lần đầu". Đổi khoá = xoá thuộc tính này rồi chạy lại.
//   PUBLIC_MONEY  'true' nếu muốn link chia sẻ cũng hiện số tiền (mặc định: chỉ hiện %).
//   SHEET_ID      (tuỳ chọn) id Google Sheet, chỉ cần khi chạy script dạng độc lập, không gắn với Sheet.

const SHEET = 'Bảng giá';

function props_() { return PropertiesService.getScriptProperties(); }

function ss_() {
  const id = props_().getProperty('SHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

function ownerKey_() {
  let k = props_().getProperty('OWNER_KEY');
  if (!k) { k = Utilities.getUuid().replace(/-/g, '').slice(0, 24); props_().setProperty('OWNER_KEY', k); }
  return k;
}

function publicMoney_() { return props_().getProperty('PUBLIC_MONEY') === 'true'; }

function onOpen() {
  SpreadsheetApp.getUi().createMenu('📈 NAV')
    .addItem('⚙ Cài đặt lần đầu', 'caiDat')
    .addSeparator()
    .addItem('Cập nhật giá ngay', 'capNhatGia')
    .addItem('Tính lại giá vốn', 'tinhGiaVon')
    .addItem('Cập nhật cổ tức', 'capNhatCoTucChoVe')
    .addItem('Chạy cập nhật cuối ngày', 'cuoiNgay')
    .addItem('Cập nhật lịch cổ tức', 'capNhatLichCoTuc')
    .addItem('Cập nhật kết quả kinh doanh', 'capNhatKQKD')
    .addSeparator()
    .addItem('📥 Nhập sao kê từ file (Excel/CSV)', 'moNhapSaoKe')
    .addSeparator()
    .addItem('Xem link web', 'xemLink')
    .addToUi();
}

// Chạy 1 lần sau khi tạo bản sao Sheet: tạo lịch chạy tự động, khoá link riêng, cập nhật dữ liệu lần đầu.
function caiDat() {
  taoTrigger();
  ownerKey_();
  const loi = [];
  [capNhatGia, capNhatIndex, tinhGiaVon].forEach(f => { try { f(); } catch (e) { loi.push(f.name + ': ' + e.message); } });
  const ui = SpreadsheetApp.getUi();
  ui.alert('Đã cài đặt',
    'Đã tạo lịch chạy tự động: giá cổ phiếu 5 phút/lần trong giờ giao dịch, cập nhật cuối ngày lúc ~15:30.\n' +
    (loi.length ? '\nMột số bước chưa chạy được (thường do sheet chưa có dữ liệu):\n' + loi.join('\n') + '\n' : '') +
    '\nĐể có trang web: Tiện ích mở rộng → Apps Script → Triển khai → Tùy chọn triển khai mới → loại "Ứng dụng web",' +
    ' Thực thi với tư cách "Tôi", Người có quyền truy cập "Bất kỳ ai" → Triển khai.\nSau đó chọn menu 📈 NAV → Xem link web.',
    ui.ButtonSet.OK);
}

function xemLink() {
  const ui = SpreadsheetApp.getUi();
  const url = ScriptApp.getService().getUrl();
  if (!url) {
    ui.alert('Chưa triển khai web', 'Hãy triển khai Ứng dụng web trước (xem hướng dẫn trong "Cài đặt lần đầu").', ui.ButtonSet.OK);
    return;
  }
  ui.alert('Link web',
    'Link chia sẻ (chỉ hiện %):\n' + url +
    '\n\nLink riêng (hiện cả số tiền — KHÔNG chia sẻ):\n' + url + '?k=' + ownerKey_(),
    ui.ButtonSet.OK);
}
