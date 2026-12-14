// Cấu hình mặc định của cổng.
// KHÔNG ghi token vào file này: token nhập trong mục "Cài đặt" của cổng và chỉ lưu trên trình duyệt của người dùng.
window.PORTAL_CONFIG = {
  title: 'Cổng dữ liệu tàu',

  // Link Web App (kết thúc bằng /exec) của 2 hệ thống. Có thể để trống và nhập trong mục "Cài đặt".
  giayToApiUrl: '',
  nhanSuApiUrl: '',

  // Giấy tờ / chứng chỉ còn hạn dưới bao nhiêu ngày thì coi là "sắp hết hạn".
  expiryWarningDays: 60
};
