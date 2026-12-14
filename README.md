# Cổng dữ liệu tàu

Trang web **chỉ đọc** gom dữ liệu của 2 hệ thống đang có, **không sửa gì** ở 2 hệ thống đó:

| Hệ thống | File Google Sheet | Tab được đọc |
|---|---|---|
| Giấy tờ tàu | `HoSoTau_DB` | `Tau`, `LoaiGiayTo`, `HoSo` |
| Nhân sự tàu | `BienNgoc_DuLieu` | `Tau`, `ThuyenVien`, `ChuyenNgay`, `BaoNghi` |

Các tab tài khoản, phiên đăng nhập, nhật ký, cài đặt **không** được đọc.

```
 HoSoTau_DB ───────┐
                   ├──► Apps Script độc lập "Api_CongChung" ──(JSON + token)──► Cổng (trang web này)
 BienNgoc_DuLieu ──┘
```

## Chuẩn dữ liệu

**Khóa ghép 2 hệ thống: mã tàu.**
`HoSoTau_DB › Tau.ma_tau` = `HoSoTau_DB › HoSo.ma_tau` = `BienNgoc_DuLieu › Tau.id` = `ThuyenVien.json.boatId` (ví dụ `T18`, `T20`, `FE`, `SC1`). So khớp không phân biệt hoa thường, bỏ khoảng trắng thừa.

**Hệ thống giấy tờ** (mỗi cột là một trường):
- `Tau`: lấy `ma_tau, ten_tau, so_dang_ky, loai_tau, trang_thai, nguoi_phu_trach, ghi_chu`. **Không** gửi `public_token`, `folder_id`.
- `LoaiGiayTo`: tên loại, có thời hạn không, có **bắt buộc** không (để báo tàu thiếu giấy tờ).
- `HoSo`: chỉ lấy dòng `hieu_luc = "Hiện hành"`. Tên giấy tờ lấy từ `LoaiGiayTo.ten_loai`. Cột `files` (JSON) đổi thành link Google Drive.

**Hệ thống nhân sự** (mỗi tab có dạng `id | label | json | version | deleted | updatedAt | updatedBy`, dữ liệu thật nằm trong cột `json`; bỏ dòng `deleted = 1`):
- `Tau`: tên tàu, số đăng ký, sức chở, cấp tàu.
- `ThuyenVien`: họ tên, điện thoại, CCCD, ngày sinh, hợp đồng, tàu (`boatId`), chức danh chính và kiêm nhiệm, bộ phận, tình trạng làm việc, chứng chỉ chính (`certificate`, `expiry`) và danh sách `certificates[]`.
- `ChuyenNgay`: chỉ lấy phân công **hôm nay** (ai đi tàu nào, tuyến, số khách).
- `BaoNghi`: chỉ lấy người **đang nghỉ hôm nay** và đã được duyệt. Không gửi lý do nghỉ.

**Thông tin cá nhân thuyền viên được hiển thị:** số điện thoại, CCCD, ngày sinh, hợp đồng (hợp đồng sắp hết hạn cũng được cảnh báo). Muốn ẩn mục nào thì đổi `true` thành `false` trong `crewSensitive` của `Api_CongChung.gs`. Vì cổng chứa thông tin cá nhân, chỉ đưa token cho người có trách nhiệm.

**Ngày tháng: chuẩn chung là `dd/mm/yyyy`** cho cả API và giao diện (ví dụ `04/01/2029`). Ngày gốc trong Sheet dù là ô kiểu ngày, `2029-01-04` hay `4/1/2029` đều được đổi về chuẩn này; dạng có dấu `/` luôn hiểu là **ngày/tháng/năm**. Tab *Kiểm tra dữ liệu* liệt kê các ngày không đọc được.

## Các màn hình

Giao diện theo nhận diện Bien Ngoc Cruises (logo trong `assets/`, màu đỏ rượu vang `#8B1E2E`), menu bên trái kiểu CRM, chạy tốt trên điện thoại.

| Menu | Nội dung |
|---|---|
| Bảng điều khiển | Thẻ số liệu, danh sách cần xử lý, chuyến hôm nay, tình trạng thời hạn, thuyền viên theo tàu |
| Đội tàu → chi tiết tàu | Thẻ từng tàu; trang tàu có thông tin, hồ sơ giấy tờ, thuyền viên, chuyến hôm nay |
| Thuyền viên → hồ sơ thuyền viên | Lọc theo tàu, bộ phận, tình trạng; hồ sơ cá nhân, công việc, hợp đồng, chứng chỉ |
| Hồ sơ giấy tờ | Bảng phủ loại giấy tờ × tàu (thiếu / quá hạn / sắp hết) và danh sách hồ sơ có lọc |
| Chuyến hôm nay | Phân công thuyền viên từng tàu |
| Hạn & cảnh báo | Giấy tờ, chứng chỉ, hợp đồng quá hạn hoặc sắp hết hạn |
| Chất lượng dữ liệu | Mã tàu lệch giữa 2 hệ thống, thiếu giấy tờ bắt buộc, thiếu CCCD/điện thoại, ngày sai định dạng |
| Ô tìm kiếm trên cùng | Tìm một lần trên cả 2 hệ thống (gõ không dấu cũng được) |

Bấm tiêu đề cột để sắp xếp bảng. Bấm dòng để mở chi tiết.

Mở `index.html` khi chưa cài đặt sẽ thấy **dữ liệu mẫu** để xem thử.

---

## Bước 1. Tạo API (khoảng 10 phút)

Dùng **tài khoản Google có quyền xem cả 2 file Sheet**.

1. Vào <https://script.google.com> → **Dự án mới (New project)**. Đặt tên, ví dụ `Api_CongChung`.
2. Xóa nội dung mặc định, dán toàn bộ file [`apps-script/Api_CongChung.gs`](apps-script/Api_CongChung.gs). Hai ID file Sheet đã điền sẵn.
3. **Project Settings (bánh răng) → Script Properties → Add script property**
   - Property: `API_TOKEN`
   - Value: một chuỗi ngẫu nhiên dài (ví dụ 32 ký tự). Giữ bí mật.
4. Quay lại trình soạn thảo, chọn hàm `cong_test` → **Run** → cấp quyền đọc Google Sheets.
   Xem **Execution log**: phải thấy số tàu, số hồ sơ, số thuyền viên và `Lỗi: []`.
5. **Deploy → New deployment → loại Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Bấm Deploy, chép **Web app URL** (kết thúc bằng `/exec`).

> "Anyone" nghĩa là ai có link cũng gọi được, nhưng không có token đúng thì chỉ nhận "Sai token". Dữ liệu chỉ ra ngoài khi có token.

Sau này sửa code script thì phải **Deploy → Manage deployments → Edit → Version: New version → Deploy**, link giữ nguyên.

## Bước 2. Mở cổng và nhập kết nối

1. Mở trang cổng → **Cài đặt**.
2. Dán link `/exec` và token, bỏ chọn **Dùng dữ liệu mẫu** → **Lưu**.
3. Link và token chỉ lưu trên trình duyệt đó, **không** nằm trong repo. Mỗi máy nhập một lần.

Có thể ghi sẵn link (không ghi token) vào `config.js` để người dùng chỉ phải nhập token.

## Bước 3. Đưa cổng lên mạng

Repo chỉ gồm file tĩnh, không cần build.

- **GitHub Pages**: Settings → Pages → Source: *Deploy from a branch* → `main` / `(root)`. Repo riêng tư cần gói GitHub trả phí mới bật được Pages. Repo không chứa token hay dữ liệu thật nên có thể để public.
- Cách khác: Netlify / Cloudflare Pages (kéo thả thư mục), hoặc mở thẳng `index.html` trên máy.

## Câu hỏi thường gặp

- **Dữ liệu chậm cập nhật?** API lưu tạm 5 phút (`cacheSeconds`). Bấm *Tải lại* sau 5 phút, hoặc giảm số này.
- **Báo "Không nhận được JSON"?** Web App chưa để quyền *Anyone*, hoặc chưa tạo *New version* sau khi sửa code.
- **Báo "Không có tab ..."?** Tên tab trong Sheet đã bị đổi; sửa tên tương ứng trong `Api_CongChung.gs`.
- **Thêm cột mới vào Sheet?** Không ảnh hưởng. API đọc theo tên cột nên đổi thứ tự cột cũng không sao, chỉ đổi **tên** cột mới cần sửa script.
