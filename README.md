# NAV Tracker — theo dõi danh mục chứng khoán Việt Nam bằng Google Sheets

Theo dõi tài sản ròng (NAV), lãi/lỗ, cổ tức và hiệu suất so với VN-Index như một quỹ đầu tư, hoàn toàn trên Google Sheets + Apps Script (miễn phí). Có kèm trang web đẹp để xem trên điện thoại và chia sẻ cho người khác (chỉ hiện %, ẩn số tiền).

## Tính năng

- **Tự động cập nhật** giá cổ phiếu 5 phút/lần trong giờ giao dịch, VN-Index và ghi NAV cuối mỗi phiên (nguồn: API công khai của VNDirect).
- **NAV theo đơn vị quỹ** (bắt đầu 10.000): đo lợi nhuận TWR không bị ảnh hưởng bởi tiền nạp/rút, so sánh trực tiếp với VN-Index; kèm lãi kép MWR (XIRR).
- **Giá vốn bình quân di động** (cách các công ty chứng khoán dùng), tách lãi đã chốt / chưa chốt chính xác, gộp nhiều tài khoản.
- **Cổ tức tự động**: cổ tức tiền mặt ghi nhận từ ngày GDKHQ (chờ về), cổ tức bằng cổ phiếu / cổ phiếu thưởng tự thêm theo ngày GDKHQ.
- **Lịch cổ tức & thu nhập dự kiến 12 tháng**: cổ tức đã công bố (GDKHQ sắp tới), đang chờ về, và ước tính lặp lại đợt năm trước.
- Hiệu suất theo kỳ (từ đầu tháng, năm, 3/6/12 tháng), lợi nhuận từng tháng, rủi ro (biến động, sụt giảm tối đa, Sharpe, Beta).
- So sánh với **VN-Index, VN30, VN-Midcap và gửi tiết kiệm** (bật/tắt trên biểu đồ).
- **Rủi ro margin & kịch bản**: tỉ lệ tài sản thực, cổ phiếu cần giảm bao nhiêu thì bị gọi ký quỹ, NAV khi VN-Index giảm 5/10/20/30%.
- **Nhập sao kê từ file Excel/CSV** (menu 📈 NAV → 📥): chọn cột, xem trước, tự bỏ dòng trùng.
- **Cập nhật ngay trên web/app** (tab *Cập nhật* ở trang riêng, cần Cloudflare Worker): tải file sao kê, sửa dư nợ margin, tiền bán chờ về — ghi thẳng vào Google Sheet.
- **Cài như ứng dụng** trên điện thoại (PWA, khi dùng Cloudflare Worker), mở nhanh nhờ bộ đệm.
- **Trang web**: tổng quan, điểm nhanh tự rút ra, danh mục (sắp xếp được), biểu đồ, lịch sử giao dịch, giao diện sáng/tối, nút ẩn số tiền, hiển thị dạng thẻ trên điện thoại.
- Ô **kiểm tra dữ liệu** báo khi sao kê thiếu/sai.

> **Dùng Claude Code?** Xem [hướng dẫn triển khai từng bước kèm câu lệnh mẫu](docs/HUONG-DAN-TRIEN-KHAI.md). Claude Code tự đọc [CLAUDE.md](CLAUDE.md) để hiểu hệ thống và giúp bạn chỉnh theo sao kê công ty chứng khoán của bạn.

## Cài đặt (khoảng 10 phút)

1. **Tạo bản sao Sheet mẫu**: mở [Google Sheet mẫu](https://docs.google.com/spreadsheets/d/1kDik4CSwchRCxCwXNOWdJyblwYcdhPxNkAr8ooQf6Ek/copy) → *Tạo bản sao*. Script đi kèm theo bản sao (trong Apps Script của bản sao, 3 tệp `Config.gs`, `Ma.gs`, `Web.gs` của repo này được gộp trong tệp `Code.gs`).
2. Mở bản sao, đợi vài giây sẽ thấy menu **📈 NAV** → chọn **⚙ Cài đặt lần đầu** → cấp quyền khi Google hỏi. Google hiển thị quyền chung "xem, sửa bảng tính", nhưng script chỉ mở bảng tính chứa nó; ngoài ra script gọi API giá của VNDirect và chạy theo lịch.
   - Google sẽ cảnh báo *"Google chưa xác minh ứng dụng này"* vì script nằm trong bản sao của bạn, không phải ứng dụng đã đăng ký. Bấm **Nâng cao → Đi tới NAV Tracker (không an toàn) → Cho phép**. Mã nguồn đầy đủ nằm trong repo này để bạn tự kiểm tra trước.
   - Sau khi cấp quyền, chọn lại **⚙ Cài đặt lần đầu** một lần nữa.
3. **Nhập dữ liệu** (xem mục dưới), rồi chọn 📈 NAV → *Tính lại giá vốn* và *Cập nhật giá ngay*.
4. **Bật trang web** (tuỳ chọn): *Tiện ích mở rộng → Apps Script → Triển khai → Tùy chọn triển khai mới* → loại **Ứng dụng web**, *Thực thi với tư cách*: **Tôi**, *Người có quyền truy cập*: **Bất kỳ ai** → *Triển khai*. Xem link ở 📈 NAV → **Xem link web**:
   - Link chia sẻ: chỉ hiện %, an toàn để gửi người khác.
   - Link riêng (có `?k=...`): hiện cả số tiền — **không chia sẻ**.
5. **Tên miền gọn** (tuỳ chọn): dùng Cloudflare Worker miễn phí, xem [cloudflare/worker.js](cloudflare/worker.js) — dán mã vào Worker mới, thay `GAS` bằng URL Ứng dụng web của bạn.

## Dữ liệu bạn cần nhập

| Ở đâu | Nhập gì | Khi nào |
|---|---|---|
| Sheet **VPS / DNSE / MBS** (mỗi công ty chứng khoán một sheet) | Dán sao kê tiền: cột **Ngày**, **Phát sinh** (+ vào, − ra), **Ghi chú** (nội dung giao dịch). Các cột phân loại, mã, KL, giá tự tính từ ghi chú | Sau mỗi giao dịch hoặc hàng tuần |
| **Báo cáo!E7** | Dư nợ margin hiện tại (số âm), 0 nếu không vay | Khi thay đổi |
| **Tiền mặt** dòng 6 | Tiền bán chờ về (T+2) theo app | Khi có |
| **Bảng giá** cột A, B | Mã cổ phiếu và ngành của các mã bạn giữ (giá tự cập nhật). Cột D, F: giá khuyến nghị, mục tiêu (tuỳ chọn) | Khi mua mã mới |

Mọi thứ khác (giá, VN-Index, NAV, cổ tức, giá vốn, báo cáo, web) đều tự động.

### Công ty chứng khoán khác hoặc sao kê khác định dạng

Mỗi công ty có nội dung sao kê khác nhau. Quy tắc phân loại nằm ở **ô D2** của sheet công ty đó (công thức `IFS(REGEXMATCH(...))`): mỗi dòng là *mẫu đầu ghi chú → loại giao dịch*. Cột E, F (mã, KL) tách từ ghi chú bằng biểu thức chính quy.

- **Bắt buộc sửa**: thay `<SO_TK_NGAN_HANG>` và `<TEN CHU TK>` trong ô D2 bằng số tài khoản ngân hàng / tên của bạn (để nhận ra dòng nạp/rút tiền).
- Công ty khác: nhân bản một sheet công ty có sẵn, đổi tên, sửa công thức D2:G2 theo sao kê của bạn, rồi thêm sheet đó vào công thức gộp ở **Tổng hợp sao kê!A1**.
- Ô kiểm tra *"Dòng sao kê sai/thiếu phân loại"* (sheet Báo cáo) cho biết còn dòng nào chưa nhận ra.

Các loại giao dịch dùng chung: `Nạp tiền`, `Rút tiền`, `Mua CP`, `Bán CP`, `Cổ tức`, `Phí GD`, `Thuế bán CP`, `Margin`, `Trả Margin`, `Lãi gửi`, `Phí lưu ký`, `Mua TP`, `Bán TP`, `Lãi trái phiếu`, `Gốc trái phiếu`, `Thưởng`, `Khác` (xem sheet *Danh mục*).

## Cấu trúc mã

```
apps-script/
  Config.gs       cấu hình, menu 📈 NAV, cài đặt lần đầu
  Ma.gs           cập nhật giá, VN-Index, giá lịch sử, NAV, cổ tức, giá vốn, lịch chạy
  Web.gs          dữ liệu cho trang web (doGet)
  index.html      giao diện trang web
  Import.gs/.html nhập sao kê từ file Excel/CSV
  appsscript.json manifest (múi giờ, quyền web app)
cloudflare/worker.js   (tuỳ chọn) phục vụ web ở tên miền riêng, cài như app (PWA)
cloudflare/icons.js    biểu tượng app
```

Cấu hình riêng nằm trong *Thuộc tính tập lệnh* (Apps Script → Cài đặt dự án), không nằm trong mã:

| Thuộc tính | Ý nghĩa |
|---|---|
| `OWNER_KEY` | Khoá link riêng, tự tạo khi cài đặt. Xoá để tạo khoá mới (link riêng cũ hết hiệu lực) |
| `PUBLIC_MONEY` | `true` nếu muốn link chia sẻ cũng hiện số tiền |
| `SHEET_ID` | Chỉ cần nếu chạy script dạng độc lập (không gắn với Sheet) |
| `MARGIN_CALL_RATIO` | Ngưỡng gọi ký quỹ của công ty chứng khoán (mặc định `0.35`) cho thẻ rủi ro margin |

### Phát triển với clasp (tuỳ chọn)

```bash
npm i -g @google/clasp && clasp login
cd apps-script && clasp clone <scriptId>   # lấy scriptId ở Apps Script → Cài đặt dự án
clasp push                                  # đẩy mã từ máy lên Apps Script
```

## Cách tính

- **NAV** = cổ phiếu theo giá thị trường + tiền mặt + tiền chờ về − dư nợ margin.
- **TWR** theo NAV/đơn vị: nạp tiền = mua thêm đơn vị theo giá NAV/đơn vị hôm đó, nên lợi nhuận chỉ phản ánh hiệu quả đầu tư.
- **MWR** (XIRR): lãi kép mỗi năm có tính thời điểm nạp/rút.
- **Giá vốn** bình quân di động gộp mọi tài khoản; cổ phiếu thưởng/cổ tức cổ phiếu giá 0; thứ tự theo ngày khớp lệnh.
- **Cổ tức tiền mặt** ghi nhận từ ngày GDKHQ (sau thuế 5%); trên web, giá vốn danh mục đã trừ cổ tức tiền mặt của lần nắm giữ hiện tại.

## Lưu ý

- Dữ liệu giá lấy từ API công khai của VNDirect, có thể thay đổi/ngừng mà không báo trước.
- Đây là công cụ ghi chép cá nhân, **không phải lời khuyên đầu tư**.
- Không đưa link riêng (`?k=...`) hay Sheet có dữ liệu thật của bạn lên mạng.

## Giấy phép

[MIT](LICENSE)
