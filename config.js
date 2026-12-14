// Cấu hình mặc định của cổng.
// KHÔNG ghi token vào file này: token nhập trong mục "Cài đặt" và chỉ lưu trên trình duyệt người dùng.
window.PORTAL_CONFIG = {
  title: 'Bien Ngoc Cruises · Cổng dữ liệu tàu',

  // Link Web App (kết thúc bằng /exec) của dự án Apps Script "Api_CongChung".
  // Có thể để trống và nhập trong mục "Cài đặt".
  apiUrl: '',

  // Giấy tờ / chứng chỉ còn hạn dưới bao nhiêu ngày thì coi là "sắp hết hạn".
  expiryWarningDays: 60
};
