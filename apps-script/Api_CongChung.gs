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

  // NGHỈ THỰC TẾ = mã trên bảng công thuộc nhóm nghỉ (giống hệ thống nhân sự: LEAVE_ATT_CODES).
  // Mã công được tính như bảng công: Sửa công (SuaCong) > Báo nghỉ đã duyệt (BaoNghi) > chuyến đã chốt (ChuyenNgay).
  actualLeaveCodes: ['P', 'PN', 'Ô', 'RO', 'RC', 'TS', 'BU', 'KP'],

  // NGHỈ DỰ KIẾN = "Lịch nghỉ dự kiến" tàu đăng ký theo tháng. Tab NghiDuKien; để trống thì tự tìm tab có dữ liệu dạng {boatId, month, days}.
  planSheet: 'NghiDuKien',
  // Trạng thái lịch dự kiến được hiện: submitted = chờ duyệt, approved = đã duyệt.
  planStatuses: ['submitted', 'approved'],

  // Tên mã công, theo đúng bảng mã của hệ thống nhân sự.
  // Thứ tự mã trên bảng công (giống hệ thống nhân sự).
  codeOrder: ['HD', 'X', 'Sc', 'NĐ', 'TV', 'TN', 'LĐ', 'BA', 'H', 'BU', 'RC', 'RO', 'KP', 'Ô', 'TS', 'P', 'PN'],

  codeNames: {
    P: 'Ngày nghỉ theo quy định', PN: 'Nghỉ phép năm', 'Ô': 'Nghỉ ốm', RO: 'Việc riêng không lương', RC: 'Việc riêng có lương',
    TS: 'Thai sản', BU: 'Nghỉ bù', KP: 'Nghỉ không phép', X: 'Tàu đỗ nghỉ không khách', Sc: 'Tàu đỗ sửa chữa', 'NĐ': 'Đi ngủ đêm',
    HD: 'Đi làm hướng dẫn viên', TV: 'Thăm vịnh trong ngày', TN: 'Đi tàu ngoài', 'LĐ': 'Tàu lên đà', BA: 'Tàu tránh bão', H: 'Đi học, đi họp'
  },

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
    if (a === 'roleStats') {
      if (user.mustChange) return cong_json_({ ok: false, code: 'MUST_CHANGE', error: 'Bạn cần đổi mật khẩu trước khi sử dụng.' });
      return cong_json_(cong_roleStats_(user, req));
    }
    if (a === 'personSheet') {
      if (user.mustChange) return cong_json_({ ok: false, code: 'MUST_CHANGE', error: 'Bạn cần đổi mật khẩu trước khi sử dụng.' });
      return cong_json_(cong_personSheet_(user, req));
    }
    if (a === 'timesheet') {
      if (user.mustChange) return cong_json_({ ok: false, code: 'MUST_CHANGE', error: 'Bạn cần đổi mật khẩu trước khi sử dụng.' });
      return cong_json_(cong_timesheet_(user, req));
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
      c._raw = { employmentStatus: j.employmentStatus, terminationDate: j.terminationDate };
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
    // Chỉ các tàu được chọn chạy (selected). "boats" còn giữ danh sách của cả tàu không chạy.
    var sel = (j.selected || []).map(cong_code_);
    Object.keys(j.boats || {}).forEach(function (code) {
      if (sel.indexOf(cong_code_(code)) < 0) return;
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

  // ---- NGHỈ THỰC TẾ: tính mã công từng ngày y như bảng công của hệ thống nhân sự ----
  var attendance = cong_safe_(errors, 'Nhân sự / bảng công (SuaCong, BaoNghi, ChuyenNgay)', function () {
    var idx = cong_attIndex_(ns, tz), leaveCodes = CONG_CONFIG.actualLeaveCodes, out = [];
    var days = []; for (var d = winFrom; d <= winTo; d = cong_shiftIso_(d, 1, tz)) days.push(d);
    crew.forEach(function (p) {
      days.forEach(function (iso) {
        var r = cong_attCode_(idx, iso, p, tz);
        if (r && leaveCodes.indexOf(r.code) >= 0) out.push({ date: cong_date_(iso, tz), crewId: p.crewId, code: r.code, codeName: names[r.code] || r.code, source: r.src });
      });
    });
    return out;
  }, []);

  // Ai đang nghỉ hôm nay: theo đúng mã công hôm nay.
  var todayDate = cong_date_(todayIso, tz);
  var onLeave = attendance.filter(function (a) { return a.date === todayDate; })
    .map(function (a) { return { crewId: a.crewId, from: a.date, to: a.date, type: a.code }; });

  // ---- NGHỈ DỰ KIẾN: "Lịch nghỉ dự kiến" theo tháng của từng tàu ----
  var planned = cong_safe_(errors, 'Nhân sự / Lịch nghỉ dự kiến', function () {
    var sheet = cong_findPlanSheet_(ns);
    if (!sheet) return [];
    var ok = CONG_CONFIG.planStatuses, out = [];
    cong_readJsonTable_(ns, sheet).forEach(function (r) {
      var j = r.j, month = String(j.month || '').slice(0, 7), status = String(j.status || 'draft');
      if (!/^\d{4}-\d{2}$/.test(month) || ok.indexOf(status) < 0) return;
      Object.keys(j.days || {}).forEach(function (pid) {
        (j.days[pid] || []).forEach(function (n) {
          var iso = month + '-' + ('0' + Number(n)).slice(-2);
          if (iso >= winFrom && iso <= winTo) out.push({ date: cong_date_(iso, tz), crewId: pid, shipCode: cong_code_(j.boatId), status: status === 'approved' ? 'approved' : 'pending' });
        });
      });
    });
    return out;
  }, []);
  crew.forEach(function (p) { delete p._raw; });

  return {
    ok: true,
    version: 3,
    updatedAt: new Date().toISOString(),
    today: today,
    errors: errors,
    giayto: { ships: shipsGT, docTypes: docTypes, documents: documents },
    nhansu: { ships: shipsNS, crew: crew, todayTrip: todayTrip, onLeave: onLeave, planned: planned, attendance: attendance }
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
  // Một id chỉ lấy bản mới nhất (version lớn nhất, hoặc dòng nằm dưới cùng); bản mới nhất đã xóa thì bỏ hẳn.
  var latest = {}, order = [];
  cong_readTable_(ss, sheetName).forEach(function (r) {
    var id = String(r.id || '').trim(); if (!id) return;
    var v = Number(r.version) || 0;
    if (!(id in latest)) order.push(id);
    if (!(id in latest) || v >= (Number(latest[id].version) || 0)) latest[id] = r;
  });
  return order.map(function (id) { return latest[id]; }).filter(function (r) {
    return !cong_isDeleted_(r.deleted);
  }).map(function (r) {
    return { id: String(r.id || '').trim(), label: r.label, j: cong_parseJson_(r.json, {}) || {} };
  });
}

/**
 * BẢNG CÔNG — chỉ số tra cứu (giống attendanceIndex của hệ thống nhân sự).
 * adjust: SuaCong; leaves: BaoNghi đã duyệt; trips: ChuyenNgay (người trên các tàu được chọn chạy).
 */
function cong_attIndex_(ns, tz) {
  var adjust = {};
  cong_readJsonTable_(ns, 'SuaCong').forEach(function (r) {
    var parts = r.id.split('|'), j = r.j;
    var iso = cong_iso_(j.date || parts[0], tz), pid = String(j.personId || parts[1] || '').trim();
    if (iso && pid && j.code) adjust[iso + '|' + pid] = String(j.code).trim();
  });
  var leaves = {};
  cong_readJsonTable_(ns, 'BaoNghi').forEach(function (r) {
    var j = r.j;
    if (String(j.status || '').toLowerCase() !== 'approved' || !j.personId) return;
    var from = cong_iso_(j.from, tz), to = cong_iso_(j.to, tz) || from;
    if (!from) return;
    (leaves[j.personId] = leaves[j.personId] || []).push({ from: from, to: to, type: String(j.type || '').trim() });
  });
  var trips = {};
  cong_readJsonTable_(ns, 'ChuyenNgay').forEach(function (r) {
    var iso = cong_iso_(r.j.date || r.id, tz); if (!iso) return;
    var assigned = {}, selected = r.j.selected || [];
    selected.forEach(function (b) { ((r.j.boats || {})[b] || { crew: [] }).crew.forEach(function (c) { assigned[c.id] = cong_code_(b); }); });
    trips[iso] = { locked: !!r.j.locked, selected: selected.map(cong_code_), assigned: assigned };
  });
  return { adjust: adjust, leaves: leaves, trips: trips };
}

/** Mã công 1 người 1 ngày. Thứ tự: sửa tay > nghỉ đã duyệt > ngày đã chốt (NĐ / X / P). p cần crewId, shipCode, _raw. */
function cong_attCode_(idx, iso, p, tz) {
  if (!cong_employedOn_(p._raw || {}, iso, tz)) return null;
  var adj = idx.adjust[iso + '|' + p.crewId];
  if (adj) return { code: adj, src: 'sua' };
  var l = (idx.leaves[p.crewId] || []).filter(function (x) { return x.from <= iso && iso <= x.to; })[0];
  if (l) return { code: l.type, src: 'don' };
  var t = idx.trips[iso];
  if (!t || !t.locked) return null;
  if (t.assigned[p.crewId]) return { code: 'NĐ', src: 'chuyen', boat: t.assigned[p.crewId] };
  return { code: p.shipCode && t.selected.indexOf(p.shipCode) < 0 ? 'X' : 'P', src: 'chuyen' };
}

/** Bảng công 1 tháng (yyyy-MM) cho người dùng, đã lọc theo phạm vi tàu. Không gửi lý do sửa công / nghỉ. */
function cong_timesheet_(user, req) {
  var role = ROLES[user.role];
  if (!role || !role.leave) return { ok: false, error: 'Bạn không có quyền xem bảng công.' };
  if (/^\d{4}$/.test(String(req.year || '')) && !req.month) return cong_timesheetYear_(user, String(req.year));
  var month = String(req.month || '');
  if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, error: 'Tháng không hợp lệ.' };
  var tz = Session.getScriptTimeZone();
  var todayIso = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
  var n = new Date(Date.UTC(y, m, 0)).getUTCDate(), days = [];
  for (var i = 1; i <= n; i++) days.push(month + '-' + ('0' + i).slice(-2));
  var ns = SpreadsheetApp.openById(CONG_CONFIG.nhanSuSpreadsheetId);
  var idx = cong_attIndex_(ns, tz);
  var scope = cong_shipsList_(user.ships);
  if (role.needShips && !scope.length) scope = ['__NONE__'];
  var shipOrder = {};
  cong_readJsonTable_(ns, 'Tau').forEach(function (r, k) { shipOrder[cong_code_(r.id)] = Number(r.j.order) || (100 + k); });
  var RANK = ['thuyền trưởng', 'thuyền phó', 'máy trưởng', 'máy phó', 'thợ máy', 'thủy thủ', 'phục vụ'];
  var rows = [];
  cong_readJsonTable_(ns, 'ThuyenVien').forEach(function (r) {
    var j = r.j, p = { crewId: r.id, shipCode: cong_code_(j.boatId), _raw: { employmentStatus: j.employmentStatus, terminationDate: j.terminationDate } };
    if (scope.length && scope.indexOf(p.shipCode) < 0) return;
    var codes = [], moved = {}, edited = [], any = false;
    days.forEach(function (iso, k) {
      var c = cong_attCode_(idx, iso, p, tz);
      codes.push(c ? c.code : '');
      if (c) any = true;
      if (c && c.src === 'sua') edited.push(k + 1);
      if (c && c.boat && c.boat !== p.shipCode) moved[k + 1] = c.boat;
    });
    var working = (j.employmentStatus || 'working') === 'working';
    if (!working && !any) return;
    rows.push({ crewId: r.id, fullName: j.name || r.label, shipCode: p.shipCode, position: j.primaryRole || '', order: Number(j.order) || 999,
      codes: codes, moved: moved, edited: edited });
  });
  rows.sort(function (a, b) {
    var sa = shipOrder[a.shipCode] || 999, sb = shipOrder[b.shipCode] || 999;
    if (sa !== sb) return sa - sb;
    var ra = RANK.indexOf(String(a.position).toLowerCase()), rb = RANK.indexOf(String(b.position).toLowerCase());
    ra = ra < 0 ? 99 : ra; rb = rb < 0 ? 99 : rb;
    return ra - rb || a.order - b.order || String(a.fullName).localeCompare(String(b.fullName), 'vi');
  });
  rows.forEach(function (r) { delete r.order; });
  var drafts = days.filter(function (iso) { return iso <= todayIso && !(idx.trips[iso] && idx.trips[iso].locked); }).map(function (iso) { return Number(iso.slice(8)); });
  cong_log_(user.username, 'timesheet', month);
  return { ok: true, month: month, days: n, today: todayIso, drafts: drafts, rows: rows, codeNames: CONG_CONFIG.codeNames, codeOrder: CONG_CONFIG.codeOrder };
}

/**
 * Bảng công cả năm (year = yyyy): mỗi người có số ngày theo từng ký hiệu của từng tháng (months[0..11]).
 * Cùng quy tắc và phạm vi tàu như bảng công tháng. Không gửi lý do.
 */
function cong_timesheetYear_(user, year) {
  var role = ROLES[user.role];
  var tz = Session.getScriptTimeZone();
  var todayIso = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var days = [];
  for (var d = year + '-01-01'; d <= year + '-12-31'; d = cong_shiftIso_(d, 1, tz)) days.push(d);
  var ns = SpreadsheetApp.openById(CONG_CONFIG.nhanSuSpreadsheetId);
  var idx = cong_attIndex_(ns, tz);
  var scope = cong_shipsList_(user.ships);
  if (role.needShips && !scope.length) scope = ['__NONE__'];
  var shipOrder = {};
  cong_readJsonTable_(ns, 'Tau').forEach(function (r, k) { shipOrder[cong_code_(r.id)] = Number(r.j.order) || (100 + k); });
  var RANK = ['thuyền trưởng', 'thuyền phó', 'máy trưởng', 'máy phó', 'thợ máy', 'thủy thủ', 'phục vụ'];
  var rows = [];
  cong_readJsonTable_(ns, 'ThuyenVien').forEach(function (r) {
    var j = r.j, p = { crewId: r.id, shipCode: cong_code_(j.boatId), _raw: { employmentStatus: j.employmentStatus, terminationDate: j.terminationDate } };
    if (scope.length && scope.indexOf(p.shipCode) < 0) return;
    var months = [], moved = 0, edited = 0, any = false;
    for (var k = 0; k < 12; k++) months.push({});
    days.forEach(function (iso) {
      var c = cong_attCode_(idx, iso, p, tz);
      if (!c) return;
      any = true;
      var mo = months[Number(iso.slice(5, 7)) - 1];
      mo[c.code] = (mo[c.code] || 0) + 1;
      if (c.src === 'sua') edited++;
      if (c.boat && c.boat !== p.shipCode) moved++;
    });
    var working = (j.employmentStatus || 'working') === 'working';
    if (!working && !any) return;
    rows.push({ crewId: r.id, fullName: j.name || r.label, shipCode: p.shipCode, position: j.primaryRole || '', order: Number(j.order) || 999,
      months: months, movedDays: moved, editedDays: edited });
  });
  rows.sort(function (a, b) {
    var sa = shipOrder[a.shipCode] || 999, sb = shipOrder[b.shipCode] || 999;
    if (sa !== sb) return sa - sb;
    var ra = RANK.indexOf(String(a.position).toLowerCase()), rb = RANK.indexOf(String(b.position).toLowerCase());
    ra = ra < 0 ? 99 : ra; rb = rb < 0 ? 99 : rb;
    return ra - rb || a.order - b.order || String(a.fullName).localeCompare(String(b.fullName), 'vi');
  });
  rows.forEach(function (r) { delete r.order; });
  var drafts = days.filter(function (iso) { return iso <= todayIso && !(idx.trips[iso] && idx.trips[iso].locked); }).length;
  cong_log_(user.username, 'timesheet', year);
  return { ok: true, year: year, today: todayIso, drafts: drafts, rows: rows, codeNames: CONG_CONFIG.codeNames, codeOrder: CONG_CONFIG.codeOrder };
}

/**
 * Bảng công + lịch nghỉ dự kiến của 1 thuyền viên trong 1 tháng (month = yyyy-MM) hoặc cả năm (year = yyyy).
 * Kiểm tra phạm vi tàu như cong_timesheet_. Không gửi lý do.
 */
function cong_personSheet_(user, req) {
  var role = ROLES[user.role];
  if (!role || !role.leave) return { ok: false, error: 'Bạn không có quyền xem bảng công.' };
  var crewId = String(req.crewId || '').trim();
  var month = String(req.month || ''), year = String(req.year || '');
  var from, to;
  if (/^\d{4}-\d{2}$/.test(month)) {
    var n = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
    from = month + '-01'; to = month + '-' + ('0' + n).slice(-2);
  } else if (/^\d{4}$/.test(year)) { from = year + '-01-01'; to = year + '-12-31'; month = ''; }
  else return { ok: false, error: 'Khoảng thời gian không hợp lệ.' };
  var tz = Session.getScriptTimeZone();
  var todayIso = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var ns = SpreadsheetApp.openById(CONG_CONFIG.nhanSuSpreadsheetId);
  var rec = cong_readJsonTable_(ns, 'ThuyenVien').filter(function (r) { return r.id === crewId; })[0];
  if (!rec) return { ok: false, error: 'Không tìm thấy thuyền viên.' };
  var j = rec.j, p = { crewId: rec.id, shipCode: cong_code_(j.boatId), _raw: { employmentStatus: j.employmentStatus, terminationDate: j.terminationDate } };
  var scope = cong_shipsList_(user.ships);
  if (role.needShips && !scope.length) scope = ['__NONE__'];
  if (scope.length && scope.indexOf(p.shipCode) < 0) return { ok: false, error: 'Thuyền viên này không thuộc tàu bạn được xem.' };
  var idx = cong_attIndex_(ns, tz), codes = {}, edited = [], moved = {}, drafts = [];
  for (var d = from; d <= to; d = cong_shiftIso_(d, 1, tz)) {
    var c = cong_attCode_(idx, d, p, tz);
    if (c) {
      codes[d] = c.code;
      if (c.src === 'sua') edited.push(d);
      if (c.boat && c.boat !== p.shipCode) moved[d] = c.boat;
    } else if (d <= todayIso && !(idx.trips[d] && idx.trips[d].locked)) drafts.push(d);
  }
  var planned = [];
  var sheet = cong_findPlanSheet_(ns);
  if (sheet) cong_readJsonTable_(ns, sheet).forEach(function (r) {
    var pj = r.j, m = String(pj.month || '').slice(0, 7), days = (pj.days || {})[crewId];
    if (!/^\d{4}-\d{2}$/.test(m) || !days || !days.length) return;
    days.forEach(function (x) {
      var iso = m + '-' + ('0' + Number(x)).slice(-2);
      if (iso >= from && iso <= to) planned.push({ date: iso, status: String(pj.status || 'draft'), shipCode: cong_code_(pj.boatId) });
    });
  });
  planned.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  return { ok: true, crewId: crewId, fullName: j.name || rec.label, shipCode: p.shipCode, position: j.primaryRole || '', employmentStatus: j.employmentStatus || 'working',
    from: from, to: to, month: month, year: from.slice(0, 4), today: todayIso, codes: codes, edited: edited, moved: moved, drafts: drafts, planned: planned,
    codeNames: CONG_CONFIG.codeNames, codeOrder: CONG_CONFIG.codeOrder };
}

/**
 * VỊ TRÍ CHỨC VỤ: chức danh thực tế từng ngày, lấy từ danh sách chạy tàu ĐÃ CHỐT (ChuyenNgay, chỉ các tàu được chọn chạy).
 * req: month (yyyy-MM) hoặc year (yyyy); crewId (tùy chọn) để lấy 1 người.
 * Trả: rows [{crewId, fullName, shipCode, primaryRole, concurrentRoles, employmentStatus, days: {iso: [chức danh, tàu]}}], drafts (ngày chưa chốt).
 */
function cong_roleStats_(user, req) {
  var role = ROLES[user.role];
  if (!role || !role.trips) return { ok: false, error: 'Bạn không có quyền xem vị trí chức vụ.' };
  var month = String(req.month || ''), year = String(req.year || ''), from, to;
  if (/^\d{4}-\d{2}$/.test(month)) {
    var n = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
    from = month + '-01'; to = month + '-' + ('0' + n).slice(-2);
  } else if (/^\d{4}$/.test(year)) { from = year + '-01-01'; to = year + '-12-31'; month = ''; }
  else return { ok: false, error: 'Khoảng thời gian không hợp lệ.' };
  var tz = Session.getScriptTimeZone();
  var todayIso = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var ns = SpreadsheetApp.openById(CONG_CONFIG.nhanSuSpreadsheetId);
  var scope = cong_shipsList_(user.ships);
  if (role.needShips && !scope.length) scope = ['__NONE__'];
  var only = String(req.crewId || '').trim();
  var people = {}, order = [];
  cong_readJsonTable_(ns, 'ThuyenVien').forEach(function (r) {
    var j = r.j, sc = cong_code_(j.boatId);
    if (only && r.id !== only) return;
    people[r.id] = { crewId: r.id, fullName: j.name || r.label, shipCode: sc, primaryRole: j.primaryRole || '',
      concurrentRoles: Array.isArray(j.concurrentRoles) ? j.concurrentRoles : [], employmentStatus: j.employmentStatus || 'working', days: {}, _in: !scope.length || scope.indexOf(sc) >= 0 };
    order.push(r.id);
  });
  var locked = {};
  cong_readJsonTable_(ns, 'ChuyenNgay').forEach(function (r) {
    var iso = cong_iso_(r.j.date || r.id, tz);
    if (!iso || iso < from || iso > to || !r.j.locked) return;
    locked[iso] = 1;
    (r.j.selected || []).forEach(function (b) {
      var boat = cong_code_(b);
      ((r.j.boats || {})[b] || { crew: [] }).crew.forEach(function (c) {
        var p = people[c.id]; if (!p) return;
        // Tài khoản giới hạn tàu: thấy người của tàu mình, và người tàu khác khi được điều động sang tàu mình.
        if (scope.length && scope.indexOf(boat) < 0 && !p._in) return;
        p.days[iso] = [String(c.role || p.primaryRole || ''), boat];
      });
    });
  });
  var drafts = [];
  for (var d = from; d <= to && d <= todayIso; d = cong_shiftIso_(d, 1, tz)) if (!locked[d]) drafts.push(d);
  var rows = order.map(function (id) { return people[id]; }).filter(function (p) {
    var has = Object.keys(p.days).length > 0;
    if (scope.length && !p._in && !has) return false;
    return has || (p.employmentStatus === 'working' && p._in);
  });
  rows.forEach(function (p) { delete p._in; });
  if (only && !rows.length) return { ok: false, error: 'Không tìm thấy thuyền viên hoặc bạn không có quyền xem người này.' };
  return { ok: true, from: from, to: to, month: month, year: from.slice(0, 4), today: todayIso, drafts: drafts.length, rows: rows };
}

/** Cột deleted: trống / 0 / false / không = còn; còn lại (TRUE, 1, ngày giờ xóa...) = đã xóa. */
function cong_isDeleted_(v) {
  if (v === true) return true;
  if (v === false || v === null || v === undefined) return false;
  if (v instanceof Date) return true;
  var d = String(v).trim().toLowerCase();
  return !(d === '' || d === '0' || d === 'false' || d === 'không' || d === 'no');
}

/** Có được tính công ngày iso không (giống employedOn của hệ thống nhân sự). */
function cong_employedOn_(raw, iso, tz) {
  var st = raw.employmentStatus || 'working';
  if (st === 'working') return true;
  if (st !== 'left') return false;
  var end = cong_iso_(raw.terminationDate, tz);
  return !!end && /^\d{4}-\d{2}-\d{2}$/.test(end) && iso < end;
}

/** Tìm tab "Lịch nghỉ dự kiến": theo cấu hình, hoặc tab có json dạng {boatId, month, days}. Không đọc tab tài khoản. */
function cong_findPlanSheet_(ss) {
  if (CONG_CONFIG.planSheet) return CONG_CONFIG.planSheet;
  var cache = CacheService.getScriptCache(), hit = cache.get('cong_plan_sheet');
  if (hit !== null) return hit;
  var skip = ['Tau', 'ThuyenVien', 'ChuyenNgay', 'BaoNghi', 'SuaCong', 'TaiKhoan', 'PhienDangNhap'], found = '';
  ss.getSheets().some(function (sh) {
    var name = sh.getName();
    if (skip.indexOf(name) >= 0 || sh.getLastRow() < 2) return false;
    var v = sh.getRange(1, 1, 2, Math.max(1, sh.getLastColumn())).getValues();
    var c = v[0].map(function (x) { return String(x).trim(); }).indexOf('json');
    if (c < 0) return false;
    var j = cong_parseJson_(v[1][c], null);
    if (j && j.days && typeof j.days === 'object' && j.month && j.boatId) { found = name; return true; }
    return false;
  });
  cache.put('cong_plan_sheet', found, 3600);
  return found;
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
  Logger.log('Ngày nghỉ dự kiến: ' + d.nhansu.planned.length + ', ngày nghỉ thực tế (theo bảng công): ' + d.nhansu.attendance.length);
  Logger.log('Mẫu 1 ngày nghỉ dự kiến: ' + JSON.stringify(d.nhansu.planned[0]));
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
    nhansu: { ships: (ns.ships || []).filter(function (s) { return inScope(s.shipCode); }), crew: [], todayTrip: null, onLeave: [], planned: [], attendance: [] }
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
    out.nhansu.planned = (ns.planned || []).filter(function (l) { return crewIds[l.crewId]; });
    out.nhansu.attendance = (ns.attendance || []).filter(function (l) { return crewIds[l.crewId]; });
  }
  return out;
}
