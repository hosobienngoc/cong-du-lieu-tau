# Cổng dữ liệu tàu

Một trang web **chỉ đọc** gom dữ liệu từ 2 hệ thống đang có:

- **Hệ thống quản lý giấy tờ tàu** (Google Sheet + Apps Script)
- **Hệ thống quản lý nhân sự tàu** (Google Sheet + Apps Script)

Cổng không sửa dữ liệu và không đụng tới cấu trúc Sheet cũ. Mỗi hệ thống chỉ cần thêm 1 file script nhỏ để trả dữ liệu dạng JSON, có khóa bí mật (token) bảo vệ.

```
 Sheet giấy tờ ── Apps Script (Api_GiayTo.gs) ──┐
                                                 ├──► Cổng (trang web này) ──► người dùng
 Sheet nhân sự ── Apps Script (Api_NhanSu.gs) ──┘
```

Hai hệ thống được ghép với nhau qua **mã tàu**. Mã tàu phải giống nhau ở cả 2 Sheet (cổng tự bỏ qua khác biệt chữ hoa/thường và khoảng trắng thừa). Tab **Kiểm tra dữ liệu** liệt kê chỗ nào chưa khớp.

## Các màn hình

| Tab | Nội dung |
|---|---|
| Tổng quan tàu | Số tàu, giấy tờ, thuyền viên; mỗi tàu có bao nhiêu giấy tờ, thuyền viên, cảnh báo |
| Sắp hết hạn | Giấy tờ tàu và chứng chỉ thuyền viên đã quá hạn hoặc sắp hết hạn, lọc theo tàu |
| Thuyền viên theo tàu | Danh sách thuyền viên và giấy tờ của từng tàu |
| Tìm kiếm chung | Tìm một lần trên cả 2 hệ thống (gõ không dấu cũng được) |
| Kiểm tra dữ liệu | Mã tàu không khớp, thuyền viên chưa gán tàu, mã thuyền viên trùng |

Mở `index.html` khi chưa cài đặt gì sẽ thấy **dữ liệu mẫu** để xem thử.

---

## Bước 1. Thêm API vào hệ thống giấy tờ

1. Mở file Google Sheet giấy tờ → **Tiện ích mở rộng (Extensions) → Apps Script**.
   (Nếu script của anh nằm riêng, mở đúng dự án Apps Script đó.)
2. Bấm **+ → Script**, đặt tên `Api_GiayTo`, dán toàn bộ nội dung file [`apps-script/Api_GiayTo.gs`](apps-script/Api_GiayTo.gs).
3. Sửa phần **CẤU HÌNH** ở đầu file:
   - `sheetName`: tên tab trong Sheet (ví dụ `DanhSachTau`, `GiayTo`).
   - Cột bên phải dấu `:` là **tiêu đề cột đúng như trong Sheet**. Cột nào không có thì cứ để, API sẽ trả rỗng.
   - Nếu script không gắn với file Sheet, điền `spreadsheetId` (đoạn mã giữa `/d/` và `/edit` trong link Sheet).
4. Đặt token: **Project Settings (biểu tượng bánh răng) → Script Properties → Add script property**
   - Property: `API_TOKEN`
   - Value: một chuỗi ngẫu nhiên dài, ví dụ 32 ký tự (có thể tạo bằng trình quản lý mật khẩu).
5. Chọn hàm `apiGiayTo_test` → **Run** → cấp quyền. Xem **Execution log**: phải thấy `"ok":true` và dữ liệu.
6. Xem mục "Trường hợp đã có doGet" bên dưới trước khi triển khai.
7. **Deploy → New deployment → Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Bấm Deploy, chép **Web app URL** (kết thúc bằng `/exec`).

> "Anyone" nghĩa là ai có link cũng gọi được, nhưng không có token đúng thì chỉ nhận thông báo "Sai token". Không chia sẻ token.

## Bước 2. Thêm API vào hệ thống nhân sự

Làm y như Bước 1 với file [`apps-script/Api_NhanSu.gs`](apps-script/Api_NhanSu.gs), hàm kiểm tra là `apiNhanSu_test`.

- Cột **Mã tàu** trong Sheet nhân sự phải dùng **cùng mã** với Sheet giấy tờ.
- Muốn ẩn thông tin nhạy cảm (ví dụ số điện thoại) khỏi cổng: thêm tên trường vào `hiddenFields`, ví dụ `hiddenFields: ['phone']`.
- Nên dùng token **khác** với hệ thống giấy tờ.

### Trường hợp đã có doGet

Một dự án Apps Script chỉ có được **một** hàm `doGet`. Nếu hệ thống cũ đã dùng `doGet` để hiện giao diện web:

1. Trong file vừa dán, **xóa** đoạn:
   ```js
   function doGet(e) {
     return apiGiayTo_handle(e);
   }
   ```
2. Trong `doGet` cũ, thêm dòng đầu tiên:
   ```js
   function doGet(e) {
     if (e && e.parameter && e.parameter.api === '1') return apiGiayTo_handle(e); // dòng thêm mới
     // ... code cũ giữ nguyên ...
   }
   ```
   (Với hệ thống nhân sự thì dùng `apiNhanSu_handle`.)
3. Link API khi đó là link Web App cũ thêm `?api=1`, ví dụ `https://script.google.com/macros/s/XXXX/exec?api=1`.
4. Sau khi sửa phải **Deploy → Manage deployments → Edit (bút chì) → Version: New version → Deploy** để bản mới có hiệu lực, link giữ nguyên.

> Lưu ý: nếu Web App cũ đang để quyền truy cập là "Only myself" hoặc "Anyone with Google account", trình duyệt sẽ không gọi được API. Khi đó nên làm theo cách tạo **deployment riêng** cho API hoặc chuyển API sang một dự án Apps Script độc lập (điền `spreadsheetId`).

## Bước 3. Mở cổng và nhập kết nối

1. Mở trang cổng → **Cài đặt**.
2. Dán link `/exec` và token của từng hệ thống, bỏ chọn **Dùng dữ liệu mẫu** → **Lưu**.
3. Link và token chỉ lưu trên trình duyệt đó (localStorage), **không** nằm trong repo. Mỗi máy/người dùng nhập một lần.

Có thể ghi sẵn 2 link (không ghi token) vào `config.js` để người dùng chỉ phải nhập token.

## Bước 4. Đưa cổng lên mạng

Repo này chỉ gồm file tĩnh (`index.html`, `app.js`, `style.css`, `config.js`), không cần build.

- **GitHub Pages**: Settings → Pages → Source: *Deploy from a branch* → `main` / `(root)`. Repo riêng tư (private) cần gói GitHub trả phí mới bật được Pages. Repo này không chứa token hay dữ liệu thật nên có thể để public nếu anh muốn.
- Cách khác: Netlify / Cloudflare Pages / Vercel (kéo thả thư mục), hoặc mở trực tiếp file `index.html` trên máy.

## Câu hỏi thường gặp

- **Dữ liệu chậm cập nhật?** API lưu tạm 5 phút (`cacheSeconds`). Giảm số này nếu cần mới hơn.
- **Báo "Không nhận được JSON"?** Thường do Web App chưa để quyền *Anyone*, hoặc chưa tạo New version sau khi sửa code.
- **Báo "Không tìm thấy sheet"?** Sửa `sheetName` cho đúng tên tab.
- **Ngày hiển thị sai?** API tự đổi ô kiểu ngày sang `yyyy-MM-dd`. Nếu ô là chữ, cổng hiểu được dạng `dd/MM/yyyy`.
- **Sheet rất lớn (hàng nghìn dòng)?** Bộ nhớ tạm của Apps Script giới hạn 100KB, khi vượt quá API vẫn chạy nhưng không lưu tạm nên chậm hơn.
