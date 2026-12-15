# Cổng dữ liệu tàu

Trang web **chỉ đọc** gom dữ liệu của 2 hệ thống đang có, **không sửa gì** ở 2 hệ thống đó:

| Hệ thống | File Google Sheet | Tab được đọc |
|---|---|---|
| Giấy tờ tàu | `HoSoTau_DB` | `Tau`, `LoaiGiayTo`, `HoSo` |
| Nhân sự tàu | `BienNgoc_DuLieu` | `Tau`, `ThuyenVien`, `ChuyenNgay`, `BaoNghi`, `SuaCong`, `NghiDuKien` |

Các tab tài khoản, phiên đăng nhập, nhật ký, cài đặt **không** được đọc.

```
 HoSoTau_DB ───────┐
                   ├──► Apps Script độc lập "Api_CongChung" ──(JSON, cần đăng nhập)──► Cổng (trang web này)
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
- `BaoNghi`, `SuaCong`, `ChuyenNgay`: dùng để tính mã công từng ngày giống bảng công. Không gửi lý do nghỉ.
- `NghiDuKien`: lịch nghỉ dự kiến tàu đăng ký theo tháng.

**Thông tin cá nhân thuyền viên** (số điện thoại, CCCD, ngày sinh, hợp đồng) chỉ gửi cho vai trò được phép, xem mục Vai trò bên dưới.

**Ngày tháng: chuẩn chung là `dd/mm/yyyy`** cho cả API và giao diện (ví dụ `04/01/2029`). Ngày gốc trong Sheet dù là ô kiểu ngày, `2029-01-04` hay `4/1/2029` đều được đổi về chuẩn này; dạng có dấu `/` luôn hiểu là **ngày/tháng/năm**. Tab *Kiểm tra dữ liệu* liệt kê các ngày không đọc được.

## Các màn hình

Giao diện theo nhận diện Bien Ngoc Cruises (logo trong `assets/`, màu đỏ rượu vang `#8B1E2E`), menu bên trái kiểu CRM, tự co giãn theo màn hình lớn, laptop, máy tính bảng và điện thoại. Có đăng nhập và phân quyền.

| Menu | Nội dung |
|---|---|
| Bảng điều khiển | Lời chào, thẻ số liệu, lịch tháng, danh sách cần xử lý, chuyến hôm nay, tình trạng thời hạn, thuyền viên theo tàu |
| Đội tàu → chi tiết tàu | Thẻ từng tàu; trang tàu có thông tin, hồ sơ giấy tờ, thuyền viên, chuyến hôm nay |
| Thuyền viên → hồ sơ thuyền viên | Lọc theo tàu, bộ phận, tình trạng; hồ sơ cá nhân, công việc, hợp đồng, chứng chỉ |
| Hồ sơ giấy tờ | Bảng phủ loại giấy tờ × tàu (thiếu / quá hạn / sắp hết) và danh sách hồ sơ có lọc |
| Lịch tháng | Giấy tờ hết hạn, lịch nghỉ dự kiến và thực tế, bật/tắt theo nhu cầu |
| Bảng công | Bảng công theo tháng hoặc năm (năm: tổng từng ký hiệu cả năm và chi tiết 12 tháng), đọc từ hệ thống nhân sự (mã NĐ, X, P, PN, RO…), tổng theo mã, lọc theo tàu, xuất Excel (.xlsx: Tổng hợp, từng tàu, Ký hiệu). Bấm tên một người để xem chi tiết theo tháng hoặc năm: tổng công theo nhóm, bảng công chi tiết, lịch nghỉ dự kiến (so với công thực tế), xuất Excel riêng |
| Bảng công → thẻ Vị trí chức vụ | Chức vụ thực tế từng ngày của mỗi người, lấy từ danh sách chuyến đã chốt (chỉ tàu được chọn chạy). Xem theo tháng hoặc năm, lọc theo tàu, tìm tên; đếm số ngày theo từng chức vụ, ngày làm khác chức danh chính, ngày ở tàu khác. Bấm tên để xem các giai đoạn giữ chức vụ (từ ngày – đến ngày), lịch theo ngày, xuất Excel |
| Chuyến hôm nay | Phân công thuyền viên từng tàu |
| Tài khoản & phân quyền | (Quản trị) thêm, sửa vai trò, khóa, đặt lại mật khẩu |
| Hạn & cảnh báo | Giấy tờ, chứng chỉ, hợp đồng quá hạn hoặc sắp hết hạn |
| Chất lượng dữ liệu | Mã tàu lệch giữa 2 hệ thống, thiếu giấy tờ bắt buộc, thiếu CCCD/điện thoại, ngày sai định dạng |
| Ô tìm kiếm trên cùng | Tìm một lần trên cả 2 hệ thống (gõ không dấu cũng được) |

Bấm tiêu đề cột để sắp xếp bảng. Bấm dòng để mở chi tiết.

Mở `index.html` khi chưa cài đặt sẽ thấy **dữ liệu mẫu** để xem thử.

---

## Bước 1. Cài API (Apps Script)

Dùng **tài khoản Google có quyền xem cả 2 file Sheet**.

1. Vào <https://script.google.com> → mở dự án `Api_CongChung` (hoặc tạo dự án mới).
2. Xóa nội dung cũ, dán toàn bộ file [`apps-script/Api_CongChung.gs`](apps-script/Api_CongChung.gs).
3. Chọn hàm **`cong_setup`** → **Run** → cấp quyền (đọc Sheet, tạo file tài khoản).
   Execution log hiện: link file `CongDuLieuTau_TaiKhoan`, tài khoản `admin` và **mật khẩu tạm**. Ghi lại mật khẩu tạm.
4. (Tùy chọn) Chọn hàm `cong_test` → **Run** để kiểm tra đọc dữ liệu, kể cả lịch nghỉ.
5. **Deploy → Manage deployments → Edit (bút chì) → Version: New version → Deploy** (lần đầu thì *New deployment → Web app*, Execute as **Me**, Who has access **Anyone**).
   Link `/exec` giữ nguyên nếu sửa deployment cũ.
6. Script Property `API_TOKEN` của bản cũ không còn dùng, có thể xóa.

> Quên mật khẩu admin: chạy lại `cong_setup`, admin sẽ nhận mật khẩu tạm mới.

## Bước 2. Đăng nhập và tạo tài khoản

1. Mở cổng. Lần đầu bấm **Cài đặt máy chủ** ở màn hình đăng nhập, dán link `/exec`.
   (Hoặc ghi link vào `apiUrl` trong `config.js` để mọi người không phải nhập.)
2. Đăng nhập `admin` bằng mật khẩu tạm → đặt mật khẩu mới (ít nhất 8 ký tự).
3. Vào **Tài khoản & phân quyền** → **Thêm tài khoản**, chọn vai trò và phạm vi tàu. Cổng hiện mật khẩu tạm một lần để gửi cho người dùng.

### Vai trò

| Vai trò | Được xem |
|---|---|
| Quản trị hệ thống | Mọi dữ liệu, thông tin cá nhân đầy đủ, quản trị tài khoản |
| Ban quản lý | Mọi dữ liệu, thông tin cá nhân đầy đủ |
| Phụ trách giấy tờ | Đội tàu, hồ sơ giấy tờ (không thấy thuyền viên) |
| Phụ trách nhân sự | Thuyền viên, chuyến, lịch nghỉ, thông tin cá nhân (không thấy giấy tờ tàu) |
| Thuyền trưởng / Tàu | Chỉ tàu được gán: giấy tờ, thuyền viên (chỉ số điện thoại), chuyến, lịch nghỉ |

Bất kỳ vai trò nào cũng có thể giới hạn thêm theo danh sách tàu. Đổi vai trò hay khóa tài khoản có hiệu lực ngay ở lần tải dữ liệu tiếp theo. Sửa bảng `ROLES` trong script để đổi quyền.

### Bảo mật

- Quyền được kiểm tra **ở máy chủ** (Apps Script): dữ liệu ngoài quyền không được gửi về trình duyệt.
- Mật khẩu lưu dạng băm SHA-256 có muối; sai 5 lần khóa 15 phút; phiên đăng nhập hết hạn sau 6 giờ.
- Nhật ký đăng nhập và thay đổi tài khoản ở tab `NhatKy` của file `CongDuLieuTau_TaiKhoan`.

### Lịch tháng

- **Giấy tờ hết hạn**: giấy tờ tàu, chứng chỉ và hợp đồng thuyền viên theo ngày hết hạn.
- **Nghỉ dự kiến**: tab `NghiDuKien` (Lịch nghỉ dự kiến theo tháng của từng tàu), chỉ lấy lịch đã gửi (chờ duyệt, viền đứt) hoặc đã duyệt; bản nháp không hiện.
- **Nghỉ thực tế**: mã công từng ngày, tính đúng như bảng công: `SuaCong` (sửa tay) > `BaoNghi` đã duyệt > chuyến đã chốt trong `ChuyenNgay` (đi tàu = NĐ, tàu không chạy = X, tàu chạy mà không đi = P). Chỉ hiện các mã nghỉ `P, PN, Ô, RO, RC, TS, BU, KP` (sửa `actualLeaveCodes` nếu cần). `X` (tàu đỗ nghỉ không khách) không phải ngày nghỉ của người nên không hiện.
- Bật/tắt từng loại bằng các nút màu và lọc theo tàu; lựa chọn được nhớ trên trình duyệt.

## Bước 3. Đưa cổng lên mạng

Repo chỉ gồm file tĩnh, không cần build.

- **GitHub Pages**: Settings → Pages → Source: *Deploy from a branch* → `main` / `(root)`. Repo riêng tư cần gói GitHub trả phí mới bật được Pages. Repo không chứa mật khẩu hay dữ liệu thật nên có thể để public.
- Cách khác: Netlify / Cloudflare Pages (kéo thả thư mục), hoặc mở thẳng `index.html` trên máy.

## Câu hỏi thường gặp

- **Dữ liệu chậm cập nhật?** API lưu tạm 5 phút (`cacheSeconds`). Bấm *Tải lại* sau 5 phút, hoặc giảm số này.
- **Báo "Không nhận được JSON"?** Web App chưa để quyền *Anyone*, hoặc chưa tạo *New version* sau khi sửa code.
- **Báo "Không có tab ..."?** Tên tab trong Sheet đã bị đổi; sửa tên tương ứng trong `Api_CongChung.gs`.
- **Thêm cột mới vào Sheet?** Không ảnh hưởng. API đọc theo tên cột nên đổi thứ tự cột cũng không sao, chỉ đổi **tên** cột mới cần sửa script.
