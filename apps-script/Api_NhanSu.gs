/**
 * API CHỈ ĐỌC cho HỆ THỐNG QUẢN LÝ NHÂN SỰ (THUYỀN VIÊN) TÀU
 * ------------------------------------------------------------
 * Dán file này vào dự án Apps Script đang có của hệ thống nhân sự
 * (Extensions > Apps Script > nút "+" > Script, đặt tên "Api_NhanSu").
 *
 * Nếu dự án cũ ĐÃ CÓ hàm doGet (để hiện giao diện web), đừng tạo doGet thứ hai.
 * Hãy làm theo mục "Trường hợp đã có doGet" trong README.md.
 *
 * Việc cần sửa: chỉ phần CẤU HÌNH bên dưới (tên sheet và tên cột).
 */

// ======================= CẤU HÌNH =======================
var API_NHANSU_CONFIG = {
  // ID file Google Sheet. Để trống '' nếu script gắn sẵn với file Sheet đó.
  spreadsheetId: '',

  cacheSeconds: 300,

  // Sheet danh sách thuyền viên. Bên trái: tên trường API (KHÔNG sửa). Bên phải: tiêu đề cột trong Sheet (SỬA).
  // "shipCode" phải dùng CÙNG mã tàu với hệ thống giấy tờ thì cổng mới ghép được dữ liệu.
  crew: {
    sheetName: 'ThuyenVien',
    headerRow: 1,
    columns: {
      crewId: 'Mã thuyền viên',
      fullName: 'Họ tên',
      position: 'Chức danh',
      shipCode: 'Mã tàu',
      phone: 'Điện thoại',
      signOnDate: 'Ngày xuống tàu',
      signOffDate: 'Ngày rời tàu',
      certExpiry: 'Hạn chứng chỉ',
      status: 'Trạng thái'
    }
  },

  // Thông tin nhạy cảm KHÔNG gửi ra ngoài (để [] nếu không cần ẩn gì).
  // Ví dụ: ['phone'] để ẩn số điện thoại khỏi cổng chung.
  hiddenFields: []
};
// ===================== HẾT CẤU HÌNH =====================


/** Điểm vào của Web App. Nếu dự án đã có doGet, xem README. */
function doGet(e) {
  return apiNhanSu_handle(e);
}

function apiNhanSu_handle(e) {
  try {
    var token = (e && e.parameter && e.parameter.token) || '';
    var expected = PropertiesService.getScriptProperties().getProperty('API_TOKEN');
    if (!expected) {
      return apiNhanSu_json_({ ok: false, error: 'Chưa đặt API_TOKEN trong Script Properties.' });
    }
    if (token !== expected) {
      return apiNhanSu_json_({ ok: false, error: 'Sai token.' });
    }

    var cache = CacheService.getScriptCache();
    var cached = cache.get('api_nhansu_v1');
    if (cached && !(e.parameter && e.parameter.nocache)) {
      return ContentService.createTextOutput(cached).setMimeType(ContentService.MimeType.JSON);
    }

    var cfg = API_NHANSU_CONFIG;
    var ss = cfg.spreadsheetId ? SpreadsheetApp.openById(cfg.spreadsheetId) : SpreadsheetApp.getActiveSpreadsheet();
    var crew = apiNhanSu_readTable_(ss, cfg.crew);
    (cfg.hiddenFields || []).forEach(function (f) {
      crew.forEach(function (c) { delete c[f]; });
    });

    var payload = {
      ok: true,
      system: 'nhansu',
      updatedAt: new Date().toISOString(),
      data: { crew: crew }
    };
    var text = JSON.stringify(payload);
    if (text.length < 95000) cache.put('api_nhansu_v1', text, cfg.cacheSeconds);
    return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return apiNhanSu_json_({ ok: false, error: String(err && err.message || err) });
  }
}

function apiNhanSu_readTable_(ss, tableCfg) {
  var sh = ss.getSheetByName(tableCfg.sheetName);
  if (!sh) throw new Error('Không tìm thấy sheet "' + tableCfg.sheetName + '"');
  var values = sh.getDataRange().getValues();
  var headerIdx = (tableCfg.headerRow || 1) - 1;
  if (values.length <= headerIdx) return [];
  var headers = values[headerIdx].map(function (h) { return String(h).trim(); });

  var colIndex = {};
  Object.keys(tableCfg.columns).forEach(function (key) {
    colIndex[key] = headers.indexOf(String(tableCfg.columns[key]).trim());
  });

  var tz = Session.getScriptTimeZone();
  var rows = [];
  for (var r = headerIdx + 1; r < values.length; r++) {
    var row = values[r];
    if (row.join('').trim() === '') continue;
    var obj = {};
    Object.keys(colIndex).forEach(function (key) {
      var i = colIndex[key];
      var v = i >= 0 ? row[i] : '';
      if (v instanceof Date) v = Utilities.formatDate(v, tz, 'yyyy-MM-dd');
      obj[key] = v === null || v === undefined ? '' : v;
    });
    rows.push(obj);
  }
  return rows;
}

function apiNhanSu_json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Chạy hàm này 1 lần trong trình soạn thảo để kiểm tra cấu hình. */
function apiNhanSu_test() {
  var token = PropertiesService.getScriptProperties().getProperty('API_TOKEN');
  var out = apiNhanSu_handle({ parameter: { token: token, nocache: '1' } }).getContent();
  Logger.log(out.slice(0, 2000));
}
