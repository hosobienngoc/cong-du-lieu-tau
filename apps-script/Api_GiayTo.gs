/**
 * API CHỈ ĐỌC cho HỆ THỐNG QUẢN LÝ GIẤY TỜ TÀU
 * ------------------------------------------------------------
 * Dán file này vào dự án Apps Script đang có của hệ thống giấy tờ
 * (Extensions > Apps Script > nút "+" > Script, đặt tên "Api_GiayTo").
 *
 * Nếu dự án cũ ĐÃ CÓ hàm doGet (để hiện giao diện web), đừng tạo doGet thứ hai.
 * Hãy làm theo mục "Trường hợp đã có doGet" trong README.md.
 *
 * Việc cần sửa: chỉ phần CẤU HÌNH bên dưới (tên sheet và tên cột).
 */

// ======================= CẤU HÌNH =======================
var API_GIAYTO_CONFIG = {
  // ID file Google Sheet. Để trống '' nếu script gắn sẵn với file Sheet đó.
  spreadsheetId: '',

  // Thời gian lưu tạm (giây) để API trả nhanh hơn. 300 = 5 phút.
  cacheSeconds: 300,

  // Sheet danh sách tàu. Bên trái: tên trường API (KHÔNG sửa). Bên phải: tiêu đề cột trong Sheet (SỬA cho đúng).
  ships: {
    sheetName: 'DanhSachTau',
    headerRow: 1,
    columns: {
      shipCode: 'Mã tàu',
      shipName: 'Tên tàu',
      imo: 'Số IMO',
      flag: 'Quốc tịch',
      type: 'Loại tàu',
      status: 'Trạng thái'
    }
  },

  // Sheet danh sách giấy tờ / chứng chỉ của tàu.
  documents: {
    sheetName: 'GiayTo',
    headerRow: 1,
    columns: {
      shipCode: 'Mã tàu',
      docName: 'Tên giấy tờ',
      docNumber: 'Số hiệu',
      issuer: 'Nơi cấp',
      issueDate: 'Ngày cấp',
      expiryDate: 'Ngày hết hạn',
      status: 'Trạng thái',
      link: 'Link file'
    }
  }
};
// ===================== HẾT CẤU HÌNH =====================


/** Điểm vào của Web App. Nếu dự án đã có doGet, xem README. */
function doGet(e) {
  return apiGiayTo_handle(e);
}

/** Xử lý yêu cầu API: kiểm tra token rồi trả JSON. */
function apiGiayTo_handle(e) {
  try {
    var token = (e && e.parameter && e.parameter.token) || '';
    var expected = PropertiesService.getScriptProperties().getProperty('API_TOKEN');
    if (!expected) {
      return apiGiayTo_json_({ ok: false, error: 'Chưa đặt API_TOKEN trong Script Properties.' });
    }
    if (token !== expected) {
      return apiGiayTo_json_({ ok: false, error: 'Sai token.' });
    }

    var cache = CacheService.getScriptCache();
    var cached = cache.get('api_giayto_v1');
    if (cached && !(e.parameter && e.parameter.nocache)) {
      return ContentService.createTextOutput(cached).setMimeType(ContentService.MimeType.JSON);
    }

    var cfg = API_GIAYTO_CONFIG;
    var ss = cfg.spreadsheetId ? SpreadsheetApp.openById(cfg.spreadsheetId) : SpreadsheetApp.getActiveSpreadsheet();
    var payload = {
      ok: true,
      system: 'giayto',
      updatedAt: new Date().toISOString(),
      data: {
        ships: apiGiayTo_readTable_(ss, cfg.ships),
        documents: apiGiayTo_readTable_(ss, cfg.documents)
      }
    };
    var text = JSON.stringify(payload);
    if (text.length < 95000) cache.put('api_giayto_v1', text, cfg.cacheSeconds);
    return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return apiGiayTo_json_({ ok: false, error: String(err && err.message || err) });
  }
}

/** Đọc một sheet thành mảng object theo bảng ánh xạ cột. */
function apiGiayTo_readTable_(ss, tableCfg) {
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
    if (row.join('').trim() === '') continue; // bỏ dòng trống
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

function apiGiayTo_json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Chạy hàm này 1 lần trong trình soạn thảo để kiểm tra cấu hình (xem kết quả ở Execution log). */
function apiGiayTo_test() {
  var token = PropertiesService.getScriptProperties().getProperty('API_TOKEN');
  var out = apiGiayTo_handle({ parameter: { token: token, nocache: '1' } }).getContent();
  Logger.log(out.slice(0, 2000));
}
