/**
 * API CHO CỔNG DỮ LIỆU TÀU (có đăng nhập & phân quyền)
 * ------------------------------------------------------------------
 * Một dự án Apps Script ĐỘC LẬP (không sửa gì 2 hệ thống cũ) đọc thẳng 2 file:
 *   - HoSoTau_DB      : hệ thống giấy tờ tàu  (tab Tau, LoaiGiayTo, HoSo)
 *   - BienNgoc_DuLieu : hệ thống nhân sự tàu  (tab Tau, ThuyenVien, ChuyenNgay, BaoNghi, SuaCong)
 * Hai hệ thống được ghép bằng MÃ TÀU.
 *
 * Tài khoản của cổng được lưu trong một file Google Sheet RIÊNG ("CongDuLieuTau_TaiKhoan"),
 * do hàm cong_setup() tự tạo. Mật khẩu chỉ lưu dạng băm (SHA-256 + muối), không lưu mật khẩu gốc.
 * Dữ liệu được LỌC THEO QUYỀN Ở MÁY CHỦ: người không có quyền sẽ không nhận được dữ liệu đó.
 *
 * Cài đặt: xem README.md.
 * Không đọc các tab tài khoản / phiên đăng nhập của 2 hệ thống cũ.
 */

// ============================ CẤU HÌNH ============================
var CONG_CONFIG = {
  giayToSpreadsheetId: '1h9fAtMHw-ozSu6WuiqWM6BaicEHVLXfn5-21Wl_6As8', // HoSoTau_DB
  nhanSuSpreadsheetId: '105kgw2oouvVduzW4RqHov7uobus9wz4l0JZFUnxgHVs', // BienNgoc_DuLieu

  // Lưu tạm dữ liệu gộp (giây) để cổng mở nhanh. 300 = 5 phút.
  cacheSeconds: 300,

  // Phiên đăng nhập hết hạn sau (giây). Tối đa 21600 = 6 giờ (giới hạn của Google).
  sessionSeconds: 21600,

  // Mã chấm công trong tab SuaCong được tính là NGHỈ THỰC TẾ trên lịch.
  actualLeaveCodes: ['RO', 'X'],

  // Tên hiển thị của các mã loại nghỉ / mã công.
  codeNames: { P: 'Nghỉ phép', PN: 'Nghỉ phép năm', RO: 'Nghỉ (RO)', X: 'Nghỉ việc riêng', 'NĐ': 'Đi làm (điều chỉnh)', HD: 'Đi làm hướng dẫn', TN: 'Công tác' },

  // Lịch lấy dữ liệu nghỉ trong khoảng: lùi lại / tới trước bao nhiêu ngày so với hôm nay.
  calendarDaysBack: 120,
  calendarDaysAhead: 400
};

/**
 * VAI TRÒ. Mỗi tài khoản có 1 vai trò, và có thể giới hạn thêm theo danh sách mã tàu.
 *   docs     : xem giấy tờ tàu
 *   crew     : xem thuyền viên
 *   personal : 'full' = đủ CCCD, ngày sinh, hợp đồng, điện thoại; 'basic' = chỉ điện thoại
 *   trips    : xem phân công chuyến
 *   leave    : xem lịch nghỉ
 *   users    : quản trị tài khoản
 *   needShips: bắt buộc gán tàu (chỉ thấy dữ liệu tàu được gán)
 */
var ROLES = {
  admin:  { label: 'Quản trị hệ thống', docs: true, crew: true, personal: 'full', trips: true, leave: true, users: true },
  quanly: { label: 'Ban quản lý', docs: true, crew: true, personal: 'full', trips: true, leave: true },
  giayto: { label: 'Phụ trách giấy tờ', docs: true },
  nhansu: { label: 'Phụ trách nhân sự', crew: true, personal: 'full', trips: true, leave: true },
  tau:    { label: 'Thuyền trưởng / Tàu', docs: true, crew: true, personal: 'basic', trips: true, leave: true, needShips: true }
};
// ========================== HẾT CẤU HÌNH ==========================


/** Kiểm tra nhanh: mở link /exec trên trình duyệt sẽ thấy dòng này. */
function doGet() {
  return cong_json_({ ok: true, service: 'cong-du-lieu-tau', version: 3, message: 'API đang chạy. Cần đăng nhập trên cổng để xem dữ liệu.' });
}

/** Mọi yêu cầu của cổng gửi bằng POST (nội dung JSON). */
function doPost(e) {
  var req = {};
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (x) { return cong_json_({ ok: false, error: 'Yêu cầu không hợp lệ.' }); }
  try {
    var a = String(req.action || '');
    if (a === 'login') return cong_json_(cong_login_(req));
    var sess = cong_session_(req.token);
    if (!sess) return cong_json_({ ok: false, code: 'AUTH', error: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' });
    var user = sess.user;
    if (a === 'logout') { CacheService.getScriptCache().remove('sess_' + req.token); return cong_json_({ ok: true }); }
    if (a === 'me') return cong_json_({ ok: true, user: cong_publicUser_(user) });
    if (a === 'changePassword') return cong_json_(cong_changePassword_(user, req));
    if (a === 'data') {
      if (user.mustChange) return cong_json_({ ok: false, code: 'MUST_CHANGE', error: 'Bạn cần đổi mật khẩu trước khi sử dụng.' });
      return cong_json_(cong_filterFor_(cong_getFull_(!!req.nocache && ROLES[user.role].users), user));
    }
    if (a.indexOf('users.') === 0) {
      if (!ROLES[user.role] || !ROLES[user.role].users) return cong_json_({ ok: false, error: 'Bạn không có quyền quản trị tài khoản.' });
      return cong_json_(cong_usersAction_(a, req, user));
    }
    return cong_json_({ ok: false, error: 'Thao tác không hỗ trợ: ' + a });
  } catch (err) {
    return cong_json_({ ok: false, error: String((err && err.message) || err) });
  }
}

/** Dữ liệu gộp đầy đủ (có lưu tạm). Chỉ dùng nội bộ, luôn đi qua cong_filterFor_ trước khi gửi ra. */
function cong_getFull_(nocache) {
  var cache = CacheService.getScriptCache();
  if (!nocache) {
    var cached = cong_cacheGet_(cache);
    if (cached) return JSON.parse(cached);
  }
  var full = cong_build_();
  cong_cachePut_(cache, JSON.stringify(full));
  return full;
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
      // Thông tin cá nhân: luôn đọc, nhưng chỉ gửi ra theo quyền (xem cong_filterFor_).
      c.phone = j.phone;
      c.doc = j.doc;
      c.dob = cong_date_(j.dob, tz);
      c.contractType = j.contractType; c.contractNumber = j.contractNumber;
      c.contractSigned = cong_date_(j.contractSigned, tz);
      c.contractStart = cong_date_(j.contractStart, tz); c.contractEnd = cong_date_(j.contractEnd, tz);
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

  // Lịch nghỉ trong khoảng thời gian của lịch.
  var winFrom = cong_shiftIso_(todayIso, -CONG_CONFIG.calendarDaysBack, tz), winTo = cong_shiftIso_(todayIso, CONG_CONFIG.calendarDaysAhead, tz);
  var names = CONG_CONFIG.codeNames;

  // DỰ KIẾN: đơn báo nghỉ (tab BaoNghi). Không gửi lý do nghỉ.
  var leaves = cong_safe_(errors, 'Nhân sự / BaoNghi', function () {
    return cong_readJsonTable_(ns, 'BaoNghi').map(function (r) {
      var j = r.j, from = cong_iso_(j.from, tz), to = cong_iso_(j.to, tz) || from;
      return { id: r.id, crewId: j.personId, fromIso: from, toIso: to, type: j.type, typeName: names[j.type] || j.type, status: String(j.status || '').toLowerCase() };
    }).filter(function (l) {
      return l.crewId && l.fromIso && l.toIso >= winFrom && l.fromIso <= winTo && l.status !== 'rejected';
    }).map(function (l) {
      return { id: l.id, crewId: l.crewId, from: cong_date_(l.fromIso, tz), to: cong_date_(l.toIso, tz), type: l.type, typeName: l.typeName, status: l.status, _f: l.fromIso, _t: l.toIso };
    });
  }, []);
  var onLeave = leaves.filter(function (l) { return l.status === 'approved' && l._f <= todayIso && todayIso <= l._t; })
    .map(function (l) { return { crewId: l.crewId, from: l.from, to: l.to, type: l.type }; });
  leaves.forEach(function (l) { delete l._f; delete l._t; });

  // THỰC TẾ: ngày công điều chỉnh (tab SuaCong) có mã nghỉ. Không gửi lý do.
  var attendance = cong_safe_(errors, 'Nhân sự / SuaCong', function () {
    var codes = CONG_CONFIG.actualLeaveCodes;
    return cong_readJsonTable_(ns, 'SuaCong').map(function (r) {
      var parts = r.id.split('|'), j = r.j;
      return { iso: cong_iso_(j.date || parts[0], tz), crewId: j.personId || parts[1], code: String(j.code || '').trim() };
    }).filter(function (a) {
      return a.crewId && a.iso >= winFrom && a.iso <= winTo && codes.indexOf(a.code) >= 0;
    }).map(function (a) { return { date: cong_date_(a.iso, tz), crewId: a.crewId, code: a.code, codeName: names[a.code] || a.code }; });
  }, []);

  return {
    ok: true,
    version: 3,
    updatedAt: new Date().toISOString(),
    today: today,
    errors: errors,
    giayto: { ships: shipsGT, docTypes: docTypes, documents: documents },
    nhansu: { ships: shipsNS, crew: crew, todayTrip: todayTrip, onLeave: onLeave, leaves: leaves, attendance: attendance }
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

function cong_shiftIso_(iso, days, tz) {
  var p = iso.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2] + days, 12);
  return Utilities.formatDate(d, tz, 'yyyy-MM-dd');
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

/** Chạy 1 lần trong trình soạn thảo để kiểm tra đọc dữ liệu (xem kết quả ở Execution log). */
function cong_test() {
  var d = cong_build_();
  Logger.log('Lỗi: ' + JSON.stringify(d.errors));
  Logger.log('Tàu (giấy tờ): ' + d.giayto.ships.length + ', loại giấy tờ: ' + d.giayto.docTypes.length + ', hồ sơ hiện hành: ' + d.giayto.documents.length);
  Logger.log('Tàu (nhân sự): ' + d.nhansu.ships.length + ', thuyền viên: ' + d.nhansu.crew.length + ', đang nghỉ hôm nay: ' + d.nhansu.onLeave.length);
  Logger.log('Lịch nghỉ dự kiến (đơn): ' + d.nhansu.leaves.length + ', ngày nghỉ thực tế: ' + d.nhansu.attendance.length);
  Logger.log('Mẫu 1 đơn nghỉ: ' + JSON.stringify(d.nhansu.leaves[0]));
  Logger.log('Mẫu 1 ngày nghỉ thực tế: ' + JSON.stringify(d.nhansu.attendance[0]));
}


// =====================================================================
//  ĐĂNG NHẬP, PHIÊN LÀM VIỆC, PHÂN QUYỀN
// =====================================================================

var USER_HEADERS = ['username', 'name', 'role', 'ships', 'active', 'mustChange', 'salt', 'hash', 'createdAt', 'lastLogin'];

/**
 * CHẠY 1 LẦN khi cài đặt: tạo file tài khoản và tài khoản quản trị "admin".
 * Mật khẩu tạm của admin hiện trong Execution log; lần đăng nhập đầu sẽ phải đổi.
 * Chạy lại hàm này khi lỡ quên mật khẩu admin: mật khẩu admin sẽ được đặt lại.
 */
function cong_setup() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('USERS_SHEET_ID');
  var ss;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create('CongDuLieuTau_TaiKhoan');
    props.setProperty('USERS_SHEET_ID', ss.getId());
  }
  cong_usersSheet_();
  cong_logSheet_();
  var temp = cong_randomPassword_();
  var u = cong_findUser_('admin');
  var rec = u ? u.rec : { username: 'admin', name: 'Quản trị viên', role: 'admin', ships: '', active: true, createdAt: new Date() };
  rec.role = 'admin'; rec.active = true; rec.mustChange = true;
  cong_setPassword_(rec, temp);
  cong_writeUser_(rec, u ? u.row : 0);
  Logger.log('File tài khoản: ' + ss.getUrl());
  Logger.log('Tài khoản quản trị: admin');
  Logger.log('Mật khẩu tạm (đổi ngay khi đăng nhập lần đầu): ' + temp);
}

function cong_usersBook_() {
  var id = PropertiesService.getScriptProperties().getProperty('USERS_SHEET_ID');
  if (!id) throw new Error('Chưa cài đặt tài khoản. Hãy chạy hàm cong_setup trong trình soạn thảo Apps Script.');
  return SpreadsheetApp.openById(id);
}
function cong_usersSheet_() {
  var ss = cong_usersBook_(), sh = ss.getSheetByName('TaiKhoan');
  if (!sh) {
    var first = ss.getSheets()[0];
    if (ss.getSheets().length === 1 && first.getLastRow() === 0) { sh = first; sh.setName('TaiKhoan'); }
    else sh = ss.insertSheet('TaiKhoan');
  }
  if (sh.getLastRow() === 0) { sh.appendRow(USER_HEADERS); sh.setFrozenRows(1); }
  return sh;
}
function cong_logSheet_() {
  var ss = cong_usersBook_(), sh = ss.getSheetByName('NhatKy');
  if (!sh) { sh = ss.insertSheet('NhatKy'); sh.appendRow(['thoiGian', 'taiKhoan', 'thaoTac', 'chiTiet']); sh.setFrozenRows(1); }
  return sh;
}
function cong_log_(username, action, detail) {
  try { cong_logSheet_().appendRow([new Date(), username, action, detail || '']); } catch (e) { /* bỏ qua lỗi ghi nhật ký */ }
}

function cong_allUsers_() {
  var v = cong_usersSheet_().getDataRange().getValues(), out = [];
  for (var i = 1; i < v.length; i++) {
    if (!v[i][0]) continue;
    var r = {};
    USER_HEADERS.forEach(function (h, k) { r[h] = v[i][k]; });
    r.username = String(r.username).trim().toLowerCase();
    r.active = r.active === true || String(r.active).toUpperCase() === 'TRUE';
    r.mustChange = r.mustChange === true || String(r.mustChange).toUpperCase() === 'TRUE';
    out.push({ row: i + 1, rec: r });
  }
  return out;
}
function cong_findUser_(username) {
  username = String(username || '').trim().toLowerCase();
  var all = cong_allUsers_();
  for (var i = 0; i < all.length; i++) if (all[i].rec.username === username) return all[i];
  return null;
}
function cong_writeUser_(rec, row) {
  var sh = cong_usersSheet_();
  var values = [USER_HEADERS.map(function (h) { return rec[h] === undefined ? '' : rec[h]; })];
  if (row) sh.getRange(row, 1, 1, USER_HEADERS.length).setValues(values);
  else sh.appendRow(values[0]);
}

function cong_hash_(password, salt) {
  var h = salt + '|' + password;
  for (var i = 0; i < 500; i++) {
    h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + '|' + salt, Utilities.Charset.UTF_8));
  }
  return h;
}
function cong_setPassword_(rec, password) {
  rec.salt = Utilities.getUuid();
  rec.hash = cong_hash_(password, rec.salt);
}
function cong_randomPassword_() {
  var chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789', out = '';
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Date.now());
  for (var i = 0; i < 10; i++) out += chars.charAt((bytes[i] + 256) % chars.length);
  return out;
}
function cong_shipsList_(v) {
  return String(v || '').split(/[,;\s]+/).map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean);
}
function cong_publicUser_(r) {
  var role = ROLES[r.role] || {};
  return { username: r.username, name: r.name, role: r.role, roleLabel: role.label || r.role, ships: cong_shipsList_(r.ships), mustChange: !!r.mustChange,
    perms: { docs: !!role.docs, crew: !!role.crew, personal: role.personal || '', trips: !!role.trips, leave: !!role.leave, users: !!role.users } };
}

function cong_login_(req) {
  var username = String(req.username || '').trim().toLowerCase(), password = String(req.password || '');
  if (!username || !password) return { ok: false, error: 'Nhập tên đăng nhập và mật khẩu.' };
  var cache = CacheService.getScriptCache(), failKey = 'fail_' + username;
  var fails = Number(cache.get(failKey) || 0);
  if (fails >= 5) return { ok: false, error: 'Đăng nhập sai quá 5 lần. Tài khoản tạm khóa 15 phút.' };
  var u = cong_findUser_(username);
  if (!u || !u.rec.active || cong_hash_(password, String(u.rec.salt)) !== String(u.rec.hash)) {
    cache.put(failKey, String(fails + 1), 900);
    cong_log_(username, 'login_fail', u && !u.rec.active ? 'tài khoản bị khóa' : '');
    Utilities.sleep(400);
    return { ok: false, error: u && !u.rec.active ? 'Tài khoản đã bị khóa. Liên hệ quản trị viên.' : 'Sai tên đăng nhập hoặc mật khẩu.' };
  }
  cache.remove(failKey);
  var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  cache.put('sess_' + token, JSON.stringify({ username: username }), CONG_CONFIG.sessionSeconds);
  u.rec.lastLogin = new Date();
  cong_writeUser_(u.rec, u.row);
  cong_log_(username, 'login', '');
  return { ok: true, token: token, expiresIn: CONG_CONFIG.sessionSeconds, user: cong_publicUser_(u.rec) };
}

/** Phiên hợp lệ → đọc lại tài khoản mỗi lần, nên khóa / đổi quyền có hiệu lực ngay. */
function cong_session_(token) {
  if (!token || !/^[a-f0-9]{64}$/.test(String(token))) return null;
  var raw = CacheService.getScriptCache().get('sess_' + token);
  if (!raw) return null;
  var u = cong_findUser_(JSON.parse(raw).username);
  if (!u || !u.rec.active || !ROLES[u.rec.role]) return null;
  return { user: u.rec };
}

function cong_changePassword_(user, req) {
  var u = cong_findUser_(user.username);
  if (cong_hash_(String(req.oldPassword || ''), String(u.rec.salt)) !== String(u.rec.hash)) return { ok: false, error: 'Mật khẩu hiện tại không đúng.' };
  var np = String(req.newPassword || '');
  if (np.length < 8) return { ok: false, error: 'Mật khẩu mới cần ít nhất 8 ký tự.' };
  if (np === String(req.oldPassword)) return { ok: false, error: 'Mật khẩu mới phải khác mật khẩu cũ.' };
  cong_setPassword_(u.rec, np);
  u.rec.mustChange = false;
  cong_writeUser_(u.rec, u.row);
  cong_log_(user.username, 'change_password', '');
  return { ok: true, user: cong_publicUser_(u.rec) };
}

function cong_usersAction_(a, req, admin) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (a === 'users.list') {
      return { ok: true, roles: Object.keys(ROLES).map(function (k) { return { key: k, label: ROLES[k].label, needShips: !!ROLES[k].needShips }; }),
        users: cong_allUsers_().map(function (x) {
          var r = x.rec;
          return { username: r.username, name: r.name, role: r.role, ships: cong_shipsList_(r.ships), active: r.active, mustChange: r.mustChange,
            lastLogin: r.lastLogin instanceof Date ? Utilities.formatDate(r.lastLogin, Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm') : '' };
        }) };
    }
    var username = String(req.username || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) return { ok: false, error: 'Tên đăng nhập 3–32 ký tự, chỉ gồm chữ thường không dấu, số, dấu chấm, gạch.' };
    var u = cong_findUser_(username);

    if (a === 'users.save') {
      if (!ROLES[req.role]) return { ok: false, error: 'Vai trò không hợp lệ.' };
      var ships = cong_shipsList_(Array.isArray(req.ships) ? req.ships.join(',') : req.ships);
      if (ROLES[req.role].needShips && !ships.length) return { ok: false, error: 'Vai trò "' + ROLES[req.role].label + '" cần chọn ít nhất 1 tàu.' };
      if (u && username === admin.username && (req.role !== 'admin' || req.active === false)) return { ok: false, error: 'Không thể tự bỏ quyền quản trị hoặc tự khóa tài khoản của mình.' };
      var rec = u ? u.rec : { username: username, createdAt: new Date(), mustChange: true };
      rec.name = String(req.name || '').trim() || username;
      rec.role = req.role;
      rec.ships = ships.join(',');
      rec.active = req.active !== false;
      var temp = '';
      if (!u) { temp = cong_randomPassword_(); cong_setPassword_(rec, temp); }
      cong_writeUser_(rec, u ? u.row : 0);
      cong_log_(admin.username, u ? 'user_update' : 'user_create', username + ' · ' + rec.role + ' · ' + rec.ships + (rec.active ? '' : ' · khóa'));
      return { ok: true, tempPassword: temp };
    }
    if (!u) return { ok: false, error: 'Không có tài khoản "' + username + '".' };
    if (a === 'users.resetPassword') {
      var t = cong_randomPassword_();
      cong_setPassword_(u.rec, t);
      u.rec.mustChange = true;
      cong_writeUser_(u.rec, u.row);
      cong_log_(admin.username, 'user_reset_password', username);
      return { ok: true, tempPassword: t };
    }
    if (a === 'users.delete') {
      if (username === admin.username) return { ok: false, error: 'Không thể xóa tài khoản đang đăng nhập.' };
      cong_usersSheet_().deleteRow(u.row);
      cong_log_(admin.username, 'user_delete', username);
      return { ok: true };
    }
    return { ok: false, error: 'Thao tác không hỗ trợ.' };
  } finally {
    lock.releaseLock();
  }
}

/** Cắt dữ liệu theo vai trò và danh sách tàu của tài khoản. */
function cong_filterFor_(full, user) {
  var role = ROLES[user.role], scope = cong_shipsList_(user.ships);
  if (role.needShips && !scope.length) scope = ['__NONE__'];
  function inScope(code) { return !scope.length || scope.indexOf(String(code || '').toUpperCase()) >= 0; }
  var gt = full.giayto || {}, ns = full.nhansu || {};
  var out = {
    ok: true, version: full.version, updatedAt: full.updatedAt, today: full.today,
    errors: role.users ? full.errors : [],
    user: cong_publicUser_(user),
    giayto: { ships: (gt.ships || []).filter(function (s) { return inScope(s.shipCode); }), docTypes: [], documents: [] },
    nhansu: { ships: (ns.ships || []).filter(function (s) { return inScope(s.shipCode); }), crew: [], todayTrip: null, onLeave: [], leaves: [], attendance: [] }
  };
  if (role.docs) {
    out.giayto.docTypes = gt.docTypes || [];
    out.giayto.documents = (gt.documents || []).filter(function (d) { return inScope(d.shipCode); });
  }
  var crewIds = {};
  if (role.crew || role.leave || role.trips) {
    var crew = (ns.crew || []).filter(function (c) { return scope.length ? inScope(c.shipCode) : true; });
    crew.forEach(function (c) { crewIds[c.crewId] = 1; });
    if (role.crew) {
      out.nhansu.crew = crew.map(function (c) {
        var o = JSON.parse(JSON.stringify(c));
        if (role.personal !== 'full') {
          ['doc', 'dob', 'contractType', 'contractNumber', 'contractSigned', 'contractStart', 'contractEnd'].forEach(function (k) { delete o[k]; });
          if (role.personal !== 'basic') delete o.phone;
        }
        return o;
      });
    } else {
      out.nhansu.crew = crew.map(function (c) { return { crewId: c.crewId, fullName: c.fullName, shipCode: c.shipCode, position: c.position, employmentStatus: c.employmentStatus }; });
    }
  }
  if (role.trips && ns.todayTrip) {
    var t = JSON.parse(JSON.stringify(ns.todayTrip));
    Object.keys(t.boats || {}).forEach(function (k) { if (!inScope(k)) delete t.boats[k]; });
    t.selected = (t.selected || []).filter(inScope);
    out.nhansu.todayTrip = t;
  }
  if (role.leave) {
    out.nhansu.onLeave = (ns.onLeave || []).filter(function (l) { return crewIds[l.crewId]; });
    out.nhansu.leaves = (ns.leaves || []).filter(function (l) { return crewIds[l.crewId]; });
    out.nhansu.attendance = (ns.attendance || []).filter(function (l) { return crewIds[l.crewId]; });
  }
  return out;
}
