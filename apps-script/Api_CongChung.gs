/**
 * API CHỈ ĐỌC CHO CỔNG DỮ LIỆU TÀU
 * ------------------------------------------------------------------
 * Một dự án Apps Script ĐỘC LẬP (không sửa gì 2 hệ thống cũ) đọc thẳng 2 file:
 *   - HoSoTau_DB      : hệ thống giấy tờ tàu  (tab Tau, LoaiGiayTo, HoSo)
 *   - BienNgoc_DuLieu : hệ thống nhân sự tàu  (tab Tau, ThuyenVien, ChuyenNgay, BaoNghi)
 * và trả về một gói JSON đã chuẩn hóa. Hai hệ thống được ghép bằng MÃ TÀU
 * (HoSoTau_DB.Tau.ma_tau  ==  BienNgoc_DuLieu.Tau.id  ==  ThuyenVien.json.boatId).
 *
 * Cài đặt: xem README.md, mục "Bước 1".
 * Không đọc các tab tài khoản / phiên đăng nhập / mật khẩu của 2 hệ thống.
 */

// ============================ CẤU HÌNH ============================
var CONG_CONFIG = {
  giayToSpreadsheetId: '1h9fAtMHw-ozSu6WuiqWM6BaicEHVLXfn5-21Wl_6As8', // HoSoTau_DB
  nhanSuSpreadsheetId: '105kgw2oouvVduzW4RqHov7uobus9wz4l0JZFUnxgHVs', // BienNgoc_DuLieu

  // Lưu tạm kết quả (giây) để cổng mở nhanh. 300 = 5 phút.
  cacheSeconds: 300,

  // Thông tin cá nhân của thuyền viên gửi ra cổng. Muốn ẩn trường nào thì đổi true thành false.
  crewSensitive: {
    phone: true,   // số điện thoại
    doc: true,     // số CCCD
    dob: true,     // ngày sinh
    contract: true // thông tin hợp đồng
  }
};
// ========================== HẾT CẤU HÌNH ==========================


function doGet(e) {
  var p = (e && e.parameter) || {};
  try {
    var expected = PropertiesService.getScriptProperties().getProperty('API_TOKEN');
    if (!expected) return cong_json_({ ok: false, error: 'Chưa đặt API_TOKEN trong Script Properties.' });
    if (p.token !== expected) return cong_json_({ ok: false, error: 'Sai token.' });

    var cache = CacheService.getScriptCache();
    if (!p.nocache) {
      var cached = cong_cacheGet_(cache);
      if (cached) return ContentService.createTextOutput(cached).setMimeType(ContentService.MimeType.JSON);
    }

    var text = JSON.stringify(cong_build_());
    cong_cachePut_(cache, text);
    return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return cong_json_({ ok: false, error: String((err && err.message) || err) });
  }
}

/** Gom dữ liệu 2 hệ thống thành một gói. */
function cong_build_() {
  var tz = Session.getScriptTimeZone();
  var todayIso = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var today = cong_date_(todayIso, tz); // dd/MM/yyyy
  var gt = SpreadsheetApp.openById(CONG_CONFIG.giayToSpreadsheetId);
  var ns = SpreadsheetApp.openById(CONG_CONFIG.nhanSuSpreadsheetId);
  var errors = [];

  // ---------- HỆ THỐNG GIẤY TỜ (cột thường) ----------
  var shipsGT = cong_safe_(errors, 'Giấy tờ / Tau', function () {
    return cong_readTable_(gt, 'Tau').map(function (r) {
      return {
        shipCode: cong_code_(r.ma_tau),
        shipName: r.ten_tau,
        regNo: r.so_dang_ky,
        type: r.loai_tau,
        status: r.trang_thai,
        manager: r.nguoi_phu_trach,
        note: r.ghi_chu
        // Cố ý KHÔNG gửi public_token, folder_id.
      };
    }).filter(function (s) { return s.shipCode; });
  }, []);

  var docTypes = cong_safe_(errors, 'Giấy tờ / LoaiGiayTo', function () {
    return cong_readTable_(gt, 'LoaiGiayTo').map(function (r) {
      return {
        code: String(r.ma_loai || '').trim(),
        name: r.ten_loai,
        hasExpiry: cong_bool_(r.co_thoi_han),
        months: r.thoi_han_thang,
        required: cong_bool_(r.bat_buoc),
        order: Number(r.thu_tu) || 999,
        active: r.trang_thai
      };
    }).filter(function (t) { return t.code; });
  }, []);
  var typeName = {};
  docTypes.forEach(function (t) { typeName[t.code] = t.name; });

  var documents = cong_safe_(errors, 'Giấy tờ / HoSo', function () {
    return cong_readTable_(gt, 'HoSo').filter(function (r) {
      return String(r.hieu_luc || '').trim() === 'Hiện hành';
    }).map(function (r) {
      var files = cong_parseJson_(r.files, []);
      return {
        id: r.id,
        shipCode: cong_code_(r.ma_tau),
        typeCode: r.ma_loai,
        docName: typeName[r.ma_loai] || r.ma_loai,
        docNumber: r.so_hieu,
        issuer: r.co_quan_cap,
        issueDate: cong_date_(r.ngay_cap, tz),
        expiryDate: cong_date_(r.ngay_het_han, tz),
        note: r.ghi_chu,
        files: (Array.isArray(files) ? files : []).map(function (f) {
          return { name: f.name, url: f.id ? 'https://drive.google.com/file/d/' + f.id + '/view' : '' };
        })
      };
    });
  }, []);

  // ---------- HỆ THỐNG NHÂN SỰ (cột json) ----------
  var shipsNS = cong_safe_(errors, 'Nhân sự / Tau', function () {
    return cong_readJsonTable_(ns, 'Tau').map(function (r) {
      return { shipCode: cong_code_(r.id), shipName: r.j.name || r.label, regNo: r.j.reg, capacity: r.j.capacity, shipClass: r.j['class'], order: r.j.order };
    }).filter(function (s) { return s.shipCode; });
  }, []);

  var S = CONG_CONFIG.crewSensitive;
  var crew = cong_safe_(errors, 'Nhân sự / ThuyenVien', function () {
    return cong_readJsonTable_(ns, 'ThuyenVien').map(function (r) {
      var j = r.j;
      var c = {
        crewId: r.id,
        fullName: j.name || r.label,
        shipCode: cong_code_(j.boatId),
        position: j.primaryRole,
        concurrentRoles: Array.isArray(j.concurrentRoles) ? j.concurrentRoles : [],
        department: j.department,
        employmentStatus: j.employmentStatus,
        hireDate: cong_date_(j.hireDate, tz),
        terminationDate: cong_date_(j.terminationDate, tz),
        gender: j.gender,
        nationality: j.nationality,
        certificate: j.certificate,
        certExpiry: cong_date_(j.expiry, tz),
        certificates: (Array.isArray(j.certificates) ? j.certificates : []).map(function (x) {
          return { type: x.type, number: x.number, issuer: x.issuer, issued: cong_date_(x.issued, tz), expiry: cong_date_(x.expiry, tz) };
        })
      };
      if (S.phone) c.phone = j.phone;
      if (S.doc) c.doc = j.doc;
      if (S.dob) c.dob = cong_date_(j.dob, tz);
      if (S.contract) {
        c.contractType = j.contractType; c.contractNumber = j.contractNumber;
        c.contractSigned = cong_date_(j.contractSigned, tz);
        c.contractStart = cong_date_(j.contractStart, tz); c.contractEnd = cong_date_(j.contractEnd, tz);
      }
      return c;
    });
  }, []);

  // Phân công chuyến hôm nay (tab ChuyenNgay, id = yyyy-MM-dd).
  var todayTrip = cong_safe_(errors, 'Nhân sự / ChuyenNgay', function () {
    var rows = cong_readJsonTable_(ns, 'ChuyenNgay').filter(function (r) {
      return cong_iso_(r.id, tz) === todayIso || cong_iso_(r.j.date, tz) === todayIso;
    });
    if (!rows.length) return null;
    var j = rows[rows.length - 1].j, boats = {};
    Object.keys(j.boats || {}).forEach(function (code) {
      var b = j.boats[code] || {};
      boats[cong_code_(code)] = {
        route: b.route, departure: b.departure, arrival: b.arrival, guests: b.guests,
        crew: (b.crew || []).map(function (x) { return { crewId: x.id, role: x.role }; })
      };
    });
    return { date: today, locked: !!j.locked, selected: (j.selected || []).map(cong_code_), boats: boats };
  }, null);

  // Ai đang nghỉ hôm nay (tab BaoNghi, đã duyệt). Không gửi lý do nghỉ.
  var onLeave = cong_safe_(errors, 'Nhân sự / BaoNghi', function () {
    return cong_readJsonTable_(ns, 'BaoNghi').map(function (r) { return r.j; }).filter(function (j) {
      var from = cong_iso_(j.from, tz), to = cong_iso_(j.to, tz) || from;
      return String(j.status || '').toLowerCase() === 'approved' && from && from <= todayIso && todayIso <= to;
    }).map(function (j) {
      return { crewId: j.personId, from: cong_date_(j.from, tz), to: cong_date_(j.to, tz), type: j.type };
    });
  }, []);

  return {
    ok: true,
    version: 2,
    updatedAt: new Date().toISOString(),
    today: today,
    errors: errors,
    giayto: { ships: shipsGT, docTypes: docTypes, documents: documents },
    nhansu: { ships: shipsNS, crew: crew, todayTrip: todayTrip, onLeave: onLeave }
  };
}

// ---------------------------- Tiện ích ----------------------------

/** Đọc tab có dòng 1 là tiêu đề cột → mảng object theo tên cột. */
function cong_readTable_(ss, sheetName) {
  var sh = ss.getSheetByName(sheetName);
  if (!sh) throw new Error('Không có tab "' + sheetName + '"');
  var v = sh.getDataRange().getValues();
  if (v.length < 2) return [];
  var h = v[0].map(function (x) { return String(x).trim(); });
  var out = [];
  for (var i = 1; i < v.length; i++) {
    if (v[i].join('').trim() === '') continue;
    var o = {};
    for (var c = 0; c < h.length; c++) if (h[c]) o[h[c]] = v[i][c];
    out.push(o);
  }
  return out;
}

/** Đọc tab dạng id | label | json | version | deleted | ... , bỏ dòng đã xóa, giải mã cột json. */
function cong_readJsonTable_(ss, sheetName) {
  return cong_readTable_(ss, sheetName).filter(function (r) {
    var d = String(r.deleted).trim().toLowerCase();
    return d !== '1' && d !== 'true';
  }).map(function (r) {
    return { id: String(r.id || '').trim(), label: r.label, j: cong_parseJson_(r.json, {}) || {} };
  });
}

function cong_parseJson_(s, fallback) {
  if (s === '' || s === null || s === undefined) return fallback;
  if (typeof s === 'object') return s;
  try { return JSON.parse(s); } catch (e) { return fallback; }
}

function cong_code_(v) { return String(v || '').trim().toUpperCase(); }

function cong_bool_(v) {
  var s = String(v).trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'x' || s === 'có' || s === 'co' || s === 'yes';
}

/**
 * Ngày theo chuẩn ISO yyyy-MM-dd (chỉ dùng nội bộ để so sánh). Nhận: ô kiểu Date,
 * "2029-03-14", "2029-03-14T...", "14/03/2029", "4/1/2029" (luôn hiểu là ngày/tháng/năm).
 * Không hiểu được thì trả nguyên văn.
 */
function cong_iso_(v, tz) {
  if (v === '' || v === null || v === undefined) return '';
  if (v instanceof Date) return isNaN(v) ? '' : Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  var s = String(v).trim(), m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  if ((m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/))) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return s;
}

/** CHUẨN NGÀY CỦA API: dd/MM/yyyy. Không hiểu được thì trả nguyên văn. */
function cong_date_(v, tz) {
  var iso = cong_iso_(v, tz), m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? m[3] + '/' + m[2] + '/' + m[1] : iso;
}

function cong_safe_(errors, label, fn, fallback) {
  try { return fn(); } catch (e) { errors.push(label + ': ' + ((e && e.message) || e)); return fallback; }
}

function cong_json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// Bộ nhớ tạm giới hạn 100KB mỗi khóa, nên chia nhỏ gói dữ liệu.
function cong_cachePut_(cache, text) {
  var size = 90000, n = Math.ceil(text.length / size), obj = { cong_n: String(n) };
  if (n > 50) return;
  for (var i = 0; i < n; i++) obj['cong_' + i] = text.substr(i * size, size);
  cache.putAll(obj, CONG_CONFIG.cacheSeconds);
}
function cong_cacheGet_(cache) {
  var n = Number(cache.get('cong_n') || 0);
  if (!n) return null;
  var keys = [];
  for (var i = 0; i < n; i++) keys.push('cong_' + i);
  var got = cache.getAll(keys), parts = [];
  for (var k = 0; k < n; k++) { if (got['cong_' + k] == null) return null; parts.push(got['cong_' + k]); }
  return parts.join('');
}

/** Chạy 1 lần trong trình soạn thảo để kiểm tra (xem kết quả ở Execution log). */
function cong_test() {
  var d = cong_build_();
  Logger.log('Lỗi: ' + JSON.stringify(d.errors));
  Logger.log('Tàu (giấy tờ): ' + d.giayto.ships.length + ', loại giấy tờ: ' + d.giayto.docTypes.length + ', hồ sơ hiện hành: ' + d.giayto.documents.length);
  Logger.log('Tàu (nhân sự): ' + d.nhansu.ships.length + ', thuyền viên: ' + d.nhansu.crew.length + ', đang nghỉ hôm nay: ' + d.nhansu.onLeave.length);
  Logger.log('Chuyến hôm nay: ' + JSON.stringify(d.nhansu.todayTrip).slice(0, 500));
  Logger.log('Mẫu 1 hồ sơ: ' + JSON.stringify(d.giayto.documents[0]));
  Logger.log('Mẫu 1 thuyền viên: ' + JSON.stringify(d.nhansu.crew[0]));
}
