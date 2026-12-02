# Hướng dẫn triển khai NAV Tracker (dùng kèm Claude Code)

Tài liệu này dành cho người muốn tự dựng hệ thống theo dõi danh mục chứng khoán của riêng mình từ repo này, có Claude Code hỗ trợ. Bạn **không cần biết lập trình**: phần lớn việc Claude Code làm giúp, bạn chỉ cần đăng nhập và bấm cấp quyền ở vài bước.

**Thời gian:** ~20 phút để chạy được, thêm ~20 phút nếu muốn chỉnh theo sao kê công ty chứng khoán của bạn và có trang web tên miền riêng.

---

## 0. Chuẩn bị

| Cần có | Ghi chú |
|---|---|
| Tài khoản Google | Dùng Google Sheets + Apps Script (miễn phí) |
| Claude Code | Đã cài và đăng nhập |
| Sao kê tiền từ app/web công ty chứng khoán | Xuất Excel/CSV hoặc copy bảng: cần **ngày**, **số tiền phát sinh**, **nội dung/ghi chú** |
| Node.js 18+ *(tuỳ chọn)* | Chỉ cần nếu muốn Claude Code đẩy mã tự động (clasp) hoặc dựng Cloudflare Worker (wrangler) |
| Tài khoản Cloudflare *(tuỳ chọn)* | Chỉ cần nếu muốn trang web ở địa chỉ gọn kiểu `ten-ban.workers.dev` |

Lấy mã nguồn về máy rồi mở Claude Code trong thư mục đó:

```bash
git clone https://github.com/poseidonwww/nav-tracker.git
cd nav-tracker
claude
```

Claude Code sẽ tự đọc `CLAUDE.md` trong repo để hiểu cấu trúc hệ thống.

---

## 1. Tạo Google Sheet của bạn (bắt buộc, tự làm — 2 phút)

1. Mở link: **https://docs.google.com/spreadsheets/d/1kDik4CSwchRCxCwXNOWdJyblwYcdhPxNkAr8ooQf6Ek/copy** → **Tạo một bản sao**. Script đi kèm bản sao.
2. Đổi tên file tuỳ ý. Mở bản sao, đợi ~10 giây sẽ thấy menu **📈 NAV** trên thanh menu (nếu không thấy: F5).
3. **📈 NAV → ⚙ Cài đặt lần đầu** → *Tiếp tục* → chọn tài khoản →
   màn hình *"Google chưa xác minh ứng dụng này"* là bình thường với script tự viết: bấm **Nâng cao → Đi tới NAV Tracker (không an toàn) → Cho phép**.
4. Chọn lại **📈 NAV → ⚙ Cài đặt lần đầu** lần nữa → hộp *"Đã cài đặt"* hiện ra là xong.

> Claude Code **không** bấm cấp quyền thay bạn được — các bước đăng nhập và cấp quyền luôn là của bạn.

---

## 2. Nạp dữ liệu (nhờ Claude Code)

### 2a. Chỉnh quy tắc đọc sao kê theo công ty chứng khoán của bạn

Sheet mẫu có sẵn 3 sheet sao kê: **VPS**, **DNSE**, **MBS**. Nếu bạn dùng công ty khác, hoặc nội dung sao kê khác mẫu, nhờ Claude Code chỉnh. Dán cho Claude Code ~20 dòng sao kê thật (có thể che số tiền) cùng câu lệnh:

```
Mình dùng công ty chứng khoán <TÊN>. Đây là 20 dòng sao kê mẫu (cột: ngày | phát sinh | nội dung):
<dán sao kê>
Hãy viết công thức cho ô D2:G2 của sheet sao kê mới theo đúng quy ước trong CLAUDE.md
(phân loại, mã CP, KL, giá), và chỉ mình cách thêm sheet đó vào công thức gộp ở "Tổng hợp sao kê"!A1.
Số tài khoản ngân hàng của mình là <...>, tên chủ tài khoản <...> (để nhận dạng dòng nạp/rút).
```

Claude Code sẽ trả lại công thức để bạn dán vào Sheet (hoặc tự ghi vào Sheet nếu bạn đã kết nối Google Sheets cho Claude).

**Bắt buộc dù dùng công ty nào:** trong ô **D2** của mỗi sheet sao kê, thay `<SO_TK_NGAN_HANG>` và `<TEN CHU TK>` bằng thông tin thật của bạn.

### 2b. Dán sao kê và nhập số liệu tay

| Ở đâu | Nhập gì |
|---|---|
| Sheet công ty chứng khoán (VPS/DNSE/MBS/…) | Dán sao kê vào cột **B (Ngày)**, **C (Phát sinh: + vào, − ra)**, **H (Ghi chú)** từ dòng 2. Các cột còn lại tự tính |
| **Bảng giá** cột A, B | Mã cổ phiếu và ngành của các mã bạn đang/đã giữ |
| **Báo cáo!E7** | Dư nợ margin hiện tại (số âm), 0 nếu không vay |
| **Tiền mặt** dòng 6 | Tiền bán chờ về T+2 (khi có) |

Sau đó: **📈 NAV → Tính lại giá vốn**, rồi **📈 NAV → Cập nhật giá ngay**.

### 2c. Kiểm tra

Mở sheet **Báo cáo**, khung **KIỂM TRA DỮ LIỆU** (cột H–I): mọi dòng nên bằng **0**. Nếu không, hỏi Claude Code:

```
Ô "<tên ô kiểm tra>" trong sheet Báo cáo đang báo <số>. Theo CLAUDE.md, nguyên nhân thường gặp là gì và mình cần sửa gì?
```

Đối chiếu **Tiền mặt → Tiền cuối kỳ** với số dư tiền trên app: lệch nghĩa là sao kê dán thiếu/thừa dòng.

---

## 3. Bật trang web (tuỳ chọn — 5 phút, tự làm)

1. Trong Sheet: **Tiện ích mở rộng → Apps Script**.
2. **Triển khai → Tùy chọn triển khai mới** → biểu tượng bánh răng → **Ứng dụng web**.
   - *Thực thi với tư cách*: **Tôi**
   - *Người có quyền truy cập*: **Bất kỳ ai**
   → **Triển khai** → cấp quyền nếu được hỏi.
3. Quay lại Sheet: **📈 NAV → Xem link web**:
   - **Link chia sẻ**: chỉ hiện %, gửi ai cũng được.
   - **Link riêng** (có `?k=...`): hiện cả số tiền — **giữ cho riêng bạn**.

> Mỗi lần sửa mã sau này, phải **Triển khai → Quản lý tùy chọn triển khai → ✏️ → Phiên bản: Phiên bản mới → Triển khai** thì web mới đổi theo (lịch chạy tự động thì dùng mã mới ngay).

---

## 4. Tên miền gọn bằng Cloudflare (tuỳ chọn — nhờ Claude Code)

Link Apps Script rất dài và có thanh thông báo của Google. Cloudflare Worker miễn phí cho bạn địa chỉ kiểu `https://nav.<ten-ban>.workers.dev`.

```
Giúp mình triển khai cloudflare/worker.js lên Cloudflare bằng wrangler (cấu hình có sẵn ở cloudflare/wrangler.toml).
URL Ứng dụng web Apps Script của mình là: https://script.google.com/macros/s/<...>/exec
```

Claude Code sẽ thay URL vào `worker.js`, chạy `npx wrangler login` (bạn đăng nhập Cloudflare trong trình duyệt) rồi `npx wrangler deploy`. Link riêng vẫn là `https://<worker>/?k=<khoá>`. Worker còn cho phép **cài web như ứng dụng**: mở link trên điện thoại → *Thêm vào màn hình chính* (iPhone: Safari → nút Chia sẻ). Link chung `https://<worker>/` luôn chỉ hiện %. Mở link riêng `?k=<khoá>` một lần thì máy đó nhớ khoá và chuyển sang trang riêng `https://<worker>/rieng` (có số tiền); từ đó trên máy này chỉ cần mở `/rieng`, biểu tượng app cũng mở thẳng `/rieng`. Muốn quên khoá thì mở `https://<worker>/?logout`.

---

## 5. Sửa đổi, nâng cấp mã với Claude Code (tuỳ chọn, nâng cao)

Muốn Claude Code sửa mã trên máy rồi tự đẩy lên Apps Script, dùng **clasp**:

1. Bật Apps Script API (tự làm, 1 lần): https://script.google.com/home/usersettings → **Google Apps Script API: Bật**.
2. Nhờ Claude Code:

```
Mình muốn dùng clasp để đẩy mã từ thư mục apps-script/ lên dự án Apps Script gắn với Sheet của mình.
Script ID là <lấy ở Apps Script → Cài đặt dự án → ID tập lệnh>. Làm theo mục "clasp" trong CLAUDE.md.
```

Claude Code sẽ chạy `npx @google/clasp login` (bạn đăng nhập Google trong trình duyệt), tạo `.clasp.json`, **xoá tệp `Code.gs` gộp sẵn trong bản sao** (để không trùng hàm với `Config.gs`, `Ma.gs`, `Web.gs`, `Import.gs`) rồi `clasp push`.

Ví dụ yêu cầu nâng cấp:

```
Thêm cột "Tỷ suất cổ tức" vào bảng cổ phiếu đang nắm giữ trên web, rồi đẩy lên Apps Script và hướng dẫn mình triển khai phiên bản mới.
```

---

## 6. Vận hành hằng ngày

- **Tự động:** giá 5 phút/lần trong giờ giao dịch; ~15:30 mỗi ngày: VN-Index, ghi NAV, cổ tức (tiền mặt chờ về + cổ phiếu thưởng theo ngày GDKHQ), giá cuối tháng; giá vốn 5 phút/lần.
- **Bạn làm:** dán sao kê sau mỗi giao dịch (hoặc hằng tuần), cập nhật dư nợ margin, thêm mã mới vào Bảng giá.
- **Thỉnh thoảng:** xem khung *Kiểm tra dữ liệu*.

## 7. Sự cố thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| Không thấy menu 📈 NAV | F5, đợi 10 giây. Vẫn không có: Tiện ích mở rộng → Apps Script, kiểm tra có tệp `Code.gs` |
| "Đã cài đặt" nhưng báo vài bước chưa chạy | Bình thường khi chưa có dữ liệu; nạp sao kê rồi chạy lại |
| Mã giữ đang thiếu giá | Thêm mã vào Bảng giá cột A |
| Lệch khối lượng giữ | Sao kê thiếu/trùng dòng, hoặc thiếu dòng cổ phiếu thưởng ở sheet *Cổ tức CP* |
| Web không đổi sau khi sửa mã | Chưa triển khai *Phiên bản mới* (mục 3) |
| Lịch chạy tự động dừng | Apps Script → Kích hoạt: phải có `chayTuDong` và `cuoiNgay`. Thiếu thì chạy lại *Cài đặt lần đầu* |

## 8. An toàn & quyền riêng tư

- Dữ liệu nằm trong Google Drive của bạn; script chỉ gọi thêm API giá công khai của VNDirect.
- **Không** chia sẻ link riêng (`?k=...`) hay Sheet có dữ liệu thật. Lộ link riêng: Apps Script → Cài đặt dự án → Thuộc tính tập lệnh → xoá `OWNER_KEY` → chạy lại *Cài đặt lần đầu* để có khoá mới.
- Thu hồi quyền script bất cứ lúc nào: myaccount.google.com → Bảo mật → Ứng dụng của bên thứ ba.
- Không phải lời khuyên đầu tư.
