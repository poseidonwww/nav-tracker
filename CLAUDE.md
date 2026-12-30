# CLAUDE.md — NAV Tracker

This file is guidance for Claude Code (or another AI assistant) helping a user deploy and customize this project. The user is usually Vietnamese and not a programmer: **answer in Vietnamese**, explain each step plainly, and do whatever you can yourself. Sign-ins, OAuth consent ("Cho phép"), and Google's "unverified app" screen must be done by the user, so say exactly where to click.

Human-facing guide: `docs/HUONG-DAN-TRIEN-KHAI.md`. Overview: `README.md`.

## What this is

A Google Sheets + Apps Script system that tracks a Vietnamese stock portfolio the way a fund does. It covers NAV, NAV per unit, TWR and MWR, moving-average cost, dividends, and a comparison with VN-Index, plus a web dashboard.

All prices come from public VNDirect APIs:
- `dchart-api.vndirect.com.vn/dchart/history`: daily or intraday bars, adjusted.
- `api-finfo.vndirect.com.vn/v4/stock_prices`: unadjusted `close`.
- `api-finfo.vndirect.com.vn/v4/events`: types `DIVIDEND`, `STOCKDIV` and `KINDDIV`. `effectiveDate` is the ex-date (GDKHQ).

## Code layout

| File | Contents |
|---|---|
| `apps-script/Config.gs` | Config helpers `ss_()`, `ownerKey_()`, `publicMoney_()`; `onOpen` menu "📈 NAV"; `caiDat()` (first-run setup); `xemLink()` |
| `apps-script/Ma.gs` | `capNhatGia` (prices), `tinhGiaVon` (moving-average cost), `chayTuDong` (5-minute trigger), `capNhatIndex`, `ghiNAV`, `dienGiaLichSu` (month-end prices), `capNhatCoTucChoVe` (dividends), `capNhatLichCoTuc` (dividend calendar), `capNhatKQKD` (quarterly results and valuation, VNDirect `financial_statements`, `company_forecast`, `ratios`), `cuoiNgay` (daily ~15:30), `taoTrigger` |
| `apps-script/Web.gs` | `doGet` (web app), `doPost` (owner-only JSON API used by the private page's "Cập nhật" tab: actions `import`, `margin`, `pending`; checks `k` = OWNER_KEY), `trangWeb` (page cached 4 min in CacheService, cleared by `xoaDemWeb_`), `layDuLieuWeb` (data contract for the page; includes `divCal` with `pctNav`/`pctCap` and `mwrSeries` = MWR/year over time for the portfolio vs. buying VN-Index with the same cash flows, from `mwrTheoThoiGian_`), `vnIndexNow`, `benchHistory_` (VN30/VNMID) |
| `apps-script/Import.gs` + `Import.html` | Menu 📥: import a broker statement from Excel/CSV (SheetJS in the dialog) into B/C/H of a broker sheet, skipping duplicates |
| `apps-script/index.html` | Dashboard UI (vanilla JS + SVG charts). Data is injected as `window.__NAV__` before `</head>` |
| `cloudflare/worker.js` + `icons.js` + `wrangler.toml` | Optional proxy that serves the page at `*.workers.dev`, with a 5-minute cache. Also serves the PWA (manifest, `sw.js`, icons) `/` is ALWAYS the share view (% only). `/?k=<key>` stores the key in an HttpOnly cookie and redirects to `/rieng`, the private view (amounts); `/rieng` without the cookie falls back to the share view. Clear with `/?logout`. `POST /api` forwards the private page's "Cập nhật" tab requests to `doPost`, adding the key from the cookie (same-origin only) |

In the **template copy of the Sheet**, the bound Apps Script project has `Config.gs`, `Ma.gs`, `Web.gs` and `Import.gs` concatenated into one `Code.gs`, plus `index.html`, `Import.html` and a legacy unused `giacophieu.gs`.

## Configuration: never hard-code it

- Values live in **Script Properties**: `OWNER_KEY` (private-link key, auto-generated), `PUBLIC_MONEY` (`'true'` lets the share link show amounts), `MARGIN_CALL_RATIO` (default `0.35`) and `SHEET_ID` (only for a standalone script).
- Never commit any of these:
  - keys, Sheet IDs or web app deployment URLs;
  - `.clasp.json`;
  - the user's statement data, account numbers or names.

## Spreadsheet conventions

- The Sheet locale is **vi**, so formulas use **`;`** as the argument separator (e.g. `=IF(A2="";"";B2)`). When writing formulas through an API, send `;`.
- Timezone `Asia/Ho_Chi_Minh`. Prices are in VND per share (VNDirect returns thousands; the code multiplies by 1000).
- Many columns are a single `ARRAYFORMULA` or `MAP` in row 2 or row 5. Do not write values into those columns.

### Key sheets

| Sheet | Role |
|---|---|
| `VPS`, `DNSE`, `MBS` (one per broker) | **User input**: cash statement rows. Columns: A account (formula), **B date**, **C amount** (+ in, − out), D type (formula), E ticker, F qty, G price (formulas), **H note**. The user pastes into B, C and H only |
| `Tổng hợp sao kê` | `A1` = `QUERY({VPS!A:H;DNSE!A2:H;MBS!A2:H};…)` merges all brokers. `I2` is an ARRAYFORMULA that infers the ticker from the note when E is empty |
| `Danh mục` | List of transaction types (see below) |
| `Bảng giá` | **User input**: A ticker, B sector, D recommended price, F target price. The script writes C price, K day %, L timestamp |
| `Cổ tức CP` | Stock dividends and bonus shares (B date = ex-date, E ticker, F qty). The script appends rows automatically |
| `Cổ tức chờ về` | Written by the script: cash dividends from the ex-date. H and I are formulas ("Đã về" once the statement shows the payment) |
| `Giá vốn` | Written by the script (`tinhGiaVon`): A ticker, B qty, C moving-average cost, D cost, E realized P&L, F holding-cycle start |
| `Lịch cổ tức` | Written by `capNhatLichCoTuc` (end of day, and right after a statement import via `lamMoiCoTuc_`): announced ("Đã công bố") and estimated ("Ước tính", last year's payment repeated) dividends for held tickers. Pending ("Chờ về") rows are NOT here: the only source is `Cổ tức chờ về` (H = status, I = amount), which the web reads live |
| `Kết quả kinh doanh` | Written by `capNhatKQKD` (end of day, fully automatic, no user input): A:F quarterly revenue / net profit / parent net profit per held ticker (billion VND, 12 quarters), H:K company full-year plan, M:R P/E, P/B, their 1-year averages and ROE (plus a `VNINDEX` row). A ticker whose download fails keeps its old rows. The web reads it into `fin` / `finIdx` for the "Danh mục" tab (one table, `dmMode` switches the column group; `#dmPane` is the per-ticker detail: side pane at ≥1000px, bottom sheet below; portfolio-wide charts live under "Toàn cảnh") |
| `Lãi lỗ theo mã` | Per-ticker P&L (row 3 totals, row 4 headers, data from row 5). E and H read `Giá vốn`; O = cash dividends incl. pending; R = dividends in the current holding cycle |
| `Tiền mặt` | Row 5 = cash from statements (equals the app balance); row 6 = **user input** for pending sale proceeds; row 7 = pending dividends (auto) |
| `Báo cáo` | B2 cash, B3 stocks, B4 NAV; **E7 margin debt = user input** (negative); data checks at **H12:I20** (all should be 0) |
| `NAV` | One row per session: A date, C NAV, F VN-Index (written by `ghiNAV`); other columns are formulas copied from the row above |
| `Index` | VN-Index closes, **newest first** (rows are inserted at the top, so reference it by whole column, e.g. `Index!A:A`) |
| `Hiệu suất`, `Phân tích`, `Giá lịch sử` | Formulas: period returns, risk, monthly breakdown, month-end prices |

### Transaction types (column D of each broker sheet)

`Nạp tiền`, `Rút tiền`, `Mua CP`, `Bán CP`, `Cổ tức`, `Phí GD`, `Thuế bán CP`, `Margin`, `Trả Margin`, `Lãi gửi`, `Phí lưu ký`, `Mua TP`, `Bán TP`, `Lãi trái phiếu`, `Gốc trái phiếu`, `Thưởng`, `Thu phí dịch vụ sức mua`, `Khác`.

### Adapting to a broker's statement format (the most common task)

1. Ask the user for ~20 real statement lines (date, amount, note).
2. Write `D2` as `=ARRAYFORMULA(IF(H2:H="";""; IFS(REGEXMATCH(H2:H;"^<prefix>");"<type>"; …)))`, ordering specific patterns before general ones. Look at the existing DNSE and MBS formulas as references.
3. Write `E2` (ticker), `F2` (signed qty: buy +, sell −) and `G2` (price `=-C/F`) with `REGEXEXTRACT` over the note.
4. Dividend tax lines (5% personal income tax) must be typed `Cổ tức`, not `Thuế bán CP`, so dividends are net.
5. Trade date versus settlement date: if the note contains `ngày dd/mm/yyyy` or `Ngày: dd/mm/yyyy`, `tinhGiaVon` and the dividend logic use it as the trade date.
6. To add a new broker sheet: duplicate an existing one, rename it, and add it to the `QUERY` array in `Tổng hợp sao kê!A1` and to `Tiền mặt`.
7. The placeholders `<SO_TK_NGAN_HANG>` and `<TEN CHU TK>` in D2 must be replaced with the user's bank account number and name. These patterns detect deposits and withdrawals.

## Deploying code changes

- **clasp**:
  1. The user enables the API at https://script.google.com/home/usersettings.
  2. Run `npx @google/clasp login`. The user completes the browser sign-in.
  3. In `apps-script/`, create `.clasp.json` with `{"scriptId":"<id>","rootDir":"."}`. The id is in Apps Script → Project settings.
  4. **Before the first push to a template copy, delete `Code.gs` in the online editor**, otherwise functions are defined twice. `giacophieu.gs` can also be deleted.
  5. Run `npx @google/clasp push`.
- **Web app**: after any change to `Web.gs` or `index.html`, the user (or you, via the editor UI) must create a **new deployment version**: Triển khai → Quản lý tùy chọn triển khai → ✏️ → Phiên bản mới → Triển khai. Triggers use the latest saved code without redeploying.
- **Cloudflare**:
  1. Set `GAS` in `cloudflare/worker.js` to the web app `/exec` URL.
  2. Run `npx wrangler login`, then `npx wrangler deploy` from `cloudflare/`.
  3. Do not commit the real URL to a public repo.

## Verifying changes

- After editing Sheet formulas, re-read the affected range and check `Báo cáo!H12:I20` (all zeros).
- After script changes, run the relevant menu item (📈 NAV → …) and check Apps Script → Thực thi (Executions) for errors.
- Web: open the share link and the private link. Check KPI tiles, the holdings table and console errors. Remember the Cloudflare cache lasts 5 minutes.
- Cross-check NAV against the broker app: stocks at market price + cash + pending − margin.

## Don'ts

- Don't overwrite formula columns with values, and don't insert columns into existing sheets. Ranges such as `A5:A104`, `H12:I20` and `B5:AT40` are referenced from code.
- Don't change sheet names. The code looks them up by name.
- Don't publish anything that contains the user's real data or private link.
- This is a record-keeping tool. Do not give investment advice.
