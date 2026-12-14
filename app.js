(function () {
  'use strict';

  var STORAGE_KEY = 'congDuLieuTau.settings.v2';
  var cfg = window.PORTAL_CONFIG || {};
  var state = {
    view: 'overview',
    ships: [], shipMap: {},
    documents: [], docTypes: [],
    crew: [], crewMap: {},
    todayTrip: null, leaveMap: {},
    errors: [], today: '',
    filters: { expiringShip: '', expiringType: 'all', crewShip: '', crewActive: 'active', search: '' }
  };

  // ---------- Cài đặt ----------
  function loadSettings() {
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); } catch (e) { saved = {}; }
    return {
      apiUrl: saved.apiUrl || cfg.apiUrl || '',
      apiToken: saved.apiToken || '',
      expiryWarningDays: Number(saved.expiryWarningDays || cfg.expiryWarningDays || 60),
      // Chỉ xem dữ liệu mẫu khi chưa có link API, hoặc người dùng chủ động bật.
      // (Khóa "useDemo" thay cho "demo" cũ: bản trước mặc định bật sẵn nên dễ bị kẹt ở dữ liệu mẫu.)
      useDemo: !!saved.useDemo,
      demo: !!saved.useDemo || !(saved.apiUrl || cfg.apiUrl)
    };
  }
  var settings = loadSettings();
  function saveSettings(s) { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); settings = loadSettings(); }

  // ---------- Tiện ích ----------
  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function normCode(v) { return String(v || '').trim().toUpperCase(); }
  function normText(v) {
    return String(v === null || v === undefined ? '' : v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
  }
  function parseDate(v) {
    if (!v) return null;
    var s = String(v).trim(), m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
    return null;
  }
  function fmtDate(v) {
    var d = parseDate(v);
    if (!d) return esc(v || '');
    return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear();
  }
  function daysLeft(v) {
    var d = parseDate(v);
    if (!d) return null;
    var t = new Date(); t.setHours(0, 0, 0, 0);
    return Math.round((d - t) / 86400000);
  }
  function expiryBadge(v) {
    var n = daysLeft(v);
    if (n === null) return '<span class="badge muted">Không thời hạn</span>';
    if (n < 0) return '<span class="badge danger">Quá hạn ' + (-n) + ' ngày</span>';
    if (n <= settings.expiryWarningDays) return '<span class="badge warn">Còn ' + n + ' ngày</span>';
    return '<span class="badge ok">Còn hạn</span>';
  }
  function fileLinks(files) {
    return (files || []).filter(function (f) { return /^https:\/\//i.test(f.url || ''); }).map(function (f, i) {
      return '<a href="' + esc(f.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(f.name) + '">File ' + (i + 1) + '</a>';
    }).join(' ');
  }
  function shipName(code) { var s = state.shipMap[normCode(code)]; return s ? s.shipName : ''; }
  function shipLabel(code) {
    if (!code) return '<span class="muted">Chưa gán tàu</span>';
    var n = shipName(code);
    return esc(code) + (n ? ' · ' + esc(n) : '');
  }
  var STATUS_VI = { working: 'Đang làm việc', resigned: 'Đã nghỉ việc', terminated: 'Đã nghỉ việc', quit: 'Đã nghỉ việc', suspended: 'Tạm nghỉ', leave: 'Nghỉ phép' };
  function statusVi(s) { return STATUS_VI[String(s || '').toLowerCase()] || s || ''; }
  function isActive(c) { var s = String(c.employmentStatus || '').toLowerCase(); return !s || s === 'working'; }
  function crewName(id) { var c = state.crewMap[id]; return c ? c.fullName : id; }

  // ---------- Tải dữ liệu ----------
  function fetchData() {
    if (settings.demo) return Promise.resolve(window.DEMO_DATA);
    if (!settings.apiUrl) return Promise.reject(new Error('Chưa nhập link Web App trong Cài đặt.'));
    var url = settings.apiUrl + (settings.apiUrl.indexOf('?') >= 0 ? '&' : '?') + 'token=' + encodeURIComponent(settings.apiToken || '');
    return fetch(url, { redirect: 'follow' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
      .then(function (t) {
        var j;
        try { j = JSON.parse(t); } catch (e) { throw new Error('Không nhận được JSON. Kiểm tra Web App đã triển khai với quyền "Anyone" chưa.'); }
        if (!j.ok) throw new Error(j.error || 'Lỗi không rõ');
        return j;
      });
  }

  function loadAll() {
    setStatus('Đang tải…');
    return fetchData().then(function (data) {
      merge(data);
      state.errors = (data.errors || []).slice();
      setStatus((settings.demo ? 'Dữ liệu mẫu · ' : '') + 'Cập nhật ' + new Date().toLocaleTimeString('vi-VN'));
    }).catch(function (e) {
      merge({});
      state.errors = [e.message];
      setStatus('Lỗi tải dữ liệu');
    }).then(render);
  }

  function merge(data) {
    var gt = data.giayto || {}, ns = data.nhansu || {};
    var map = {};
    (gt.ships || []).forEach(function (s) {
      var code = normCode(s.shipCode); if (!code) return;
      map[code] = Object.assign({}, s, { shipCode: code, inGiayTo: true, inNhanSu: false });
    });
    (ns.ships || []).forEach(function (s) {
      var code = normCode(s.shipCode); if (!code) return;
      if (map[code]) {
        map[code].inNhanSu = true;
        if (!map[code].shipName) map[code].shipName = s.shipName;
      } else {
        map[code] = Object.assign({}, s, { shipCode: code, inGiayTo: false, inNhanSu: true });
      }
    });
    state.shipMap = map;
    state.ships = Object.keys(map).sort().map(function (k) { return map[k]; });
    state.docTypes = gt.docTypes || [];
    state.documents = (gt.documents || []).map(function (d) { return Object.assign({}, d, { shipCode: normCode(d.shipCode) }); });
    state.crew = (ns.crew || []).map(function (c) { return Object.assign({}, c, { shipCode: normCode(c.shipCode) }); });
    state.crewMap = {};
    state.crew.forEach(function (c) { state.crewMap[c.crewId] = c; });
    state.todayTrip = ns.todayTrip || null;
    state.leaveMap = {};
    (ns.onLeave || []).forEach(function (l) { state.leaveMap[l.crewId] = l; });
    state.today = data.today || '';
  }

  // ---------- Hạn giấy tờ / chứng chỉ ----------
  // Gộp chứng chỉ chính (certificate/expiry) với danh sách certificates[], bỏ trùng theo số hiệu + ngày hết hạn.
  function crewCerts(c) {
    var list = [], seen = {};
    function add(name, number, expiry) {
      if (!expiry) return;
      var k = normText(number || name) + '|' + expiry;
      if (seen[k]) return;
      seen[k] = 1;
      list.push({ name: name || 'Chứng chỉ', number: number || '', expiry: expiry });
    }
    (c.certificates || []).forEach(function (x) { add(x.type, x.number, x.expiry); });
    add('Chứng chỉ chính', c.certificate, c.certExpiry);
    return list;
  }

  function expiringItems() {
    var limit = settings.expiryWarningDays, items = [];
    state.documents.forEach(function (d) {
      var n = daysLeft(d.expiryDate);
      if (n !== null && n <= limit) items.push({ kind: 'doc', days: n, shipCode: d.shipCode, name: d.docName, ref: d.docNumber, date: d.expiryDate, files: d.files });
    });
    state.crew.filter(isActive).forEach(function (c) {
      var nc = daysLeft(c.contractEnd);
      if (nc !== null && nc <= limit) items.push({ kind: 'crew', days: nc, shipCode: c.shipCode, name: 'Hợp đồng lao động · ' + c.fullName, ref: c.contractNumber || c.crewId, date: c.contractEnd });
      crewCerts(c).forEach(function (x) {
        var n = daysLeft(x.expiry);
        if (n !== null && n <= limit) items.push({ kind: 'crew', days: n, shipCode: c.shipCode, name: x.name + ' · ' + c.fullName, ref: x.number || c.crewId, date: x.expiry });
      });
    });
    return items.sort(function (a, b) { return a.days - b.days; });
  }

  // Loại giấy tờ bắt buộc mà tàu chưa có hồ sơ hiện hành.
  function missingRequired(shipCode) {
    var have = {};
    state.documents.forEach(function (d) { if (d.shipCode === shipCode) have[d.typeCode] = 1; });
    return state.docTypes.filter(function (t) { return t.required && !have[t.code]; });
  }

  // ---------- Giao diện ----------
  var $view = document.getElementById('view');
  function setStatus(t) { document.getElementById('status').textContent = t; }
  function showBanner() {
    var b = document.getElementById('banner'), msgs = [];
    if (settings.demo) msgs.push(settings.useDemo ? 'Đang xem <b>dữ liệu mẫu</b> vì ô "Dùng dữ liệu mẫu" đang được chọn trong <b>Cài đặt</b>. Bỏ chọn rồi bấm Lưu để xem dữ liệu thật.' : 'Đang xem <b>dữ liệu mẫu</b>. Vào <b>Cài đặt</b> để nhập link và token của API.');
    state.errors.forEach(function (e) { msgs.push('<span class="err">' + esc(e) + '</span>'); });
    b.innerHTML = msgs.join('<br>');
    b.hidden = !msgs.length;
  }
  function shipOptions(selected, includeNone) {
    var h = '<option value="">Tất cả tàu</option>';
    state.ships.forEach(function (s) {
      h += '<option value="' + esc(s.shipCode) + '"' + (s.shipCode === selected ? ' selected' : '') + '>' + esc(s.shipCode) + (s.shipName ? ' · ' + esc(s.shipName) : '') + '</option>';
    });
    if (includeNone) h += '<option value="__none"' + (selected === '__none' ? ' selected' : '') + '>Chưa gán tàu</option>';
    return h;
  }
  function opt(v, label, sel) { return '<option value="' + v + '"' + (v === sel ? ' selected' : '') + '>' + label + '</option>'; }
  function table(headers, rows, empty) {
    if (!rows.length) return '<p class="empty">' + (empty || 'Không có dữ liệu.') + '</p>';
    return '<div class="table-wrap"><table><thead><tr>' + headers.map(function (h) { return '<th>' + h + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }
  function card(label, value, tone) {
    return '<div class="card ' + (tone || '') + '"><div class="card-value">' + value + '</div><div class="card-label">' + label + '</div></div>';
  }
  function leaveBadge(id) {
    var l = state.leaveMap[id];
    return l ? ' <span class="badge warn" title="' + fmtDate(l.from) + ' – ' + fmtDate(l.to) + '">Đang nghỉ</span>' : '';
  }
  function contractInfo(c) {
    var parts = [];
    if (c.contractNumber || c.contractType) parts.push('<b>' + esc(c.contractNumber || '') + '</b>' + (c.contractType ? ' · ' + esc(c.contractType) : ''));
    if (c.contractSigned) parts.push('Ký: ' + fmtDate(c.contractSigned));
    if (c.contractStart || c.contractEnd) parts.push(fmtDate(c.contractStart) + ' – ' + (c.contractEnd ? fmtDate(c.contractEnd) + ' ' + expiryBadge(c.contractEnd) : 'không thời hạn'));
    return parts.join('<br>');
  }
  function docRow(d, withShip) {
    return '<tr><td>' + esc(d.docName) + '</td><td>' + esc(d.docNumber) + '</td>' + (withShip ? '<td>' + shipLabel(d.shipCode) + '</td>' : '') +
      '<td>' + esc(d.issuer) + '</td><td>' + fmtDate(d.issueDate) + '</td><td>' + fmtDate(d.expiryDate) + '</td><td>' + expiryBadge(d.expiryDate) + '</td><td>' + fileLinks(d.files) + '</td></tr>';
  }

  var views = {
    overview: function () {
      var exp = expiringItems(), overdue = exp.filter(function (x) { return x.days < 0; }).length;
      var active = state.crew.filter(isActive);
      var onTrip = 0;
      if (state.todayTrip) Object.keys(state.todayTrip.boats || {}).forEach(function (k) { onTrip += (state.todayTrip.boats[k].crew || []).length; });
      var html = '<div class="cards">' +
        card('Số tàu', state.ships.length) +
        card('Hồ sơ hiện hành', state.documents.length) +
        card('Thuyền viên đang làm', active.length) +
        card('Đi chuyến hôm nay', onTrip) +
        card('Sắp hết hạn', exp.length - overdue, 'warn') +
        card('Đã quá hạn', overdue, 'danger') + '</div>';
      var rows = state.ships.map(function (s) {
        var docs = state.documents.filter(function (d) { return d.shipCode === s.shipCode; }).length;
        var crew = active.filter(function (c) { return c.shipCode === s.shipCode; }).length;
        var e = exp.filter(function (x) { return x.shipCode === s.shipCode; });
        var bad = e.filter(function (x) { return x.days < 0; }).length;
        var miss = s.inGiayTo ? missingRequired(s.shipCode).length : 0;
        var trip = state.todayTrip && state.todayTrip.boats && state.todayTrip.boats[s.shipCode];
        return '<tr><td><b>' + esc(s.shipCode) + '</b></td><td>' + (esc(s.shipName) || '<span class="muted">(không tên)</span>') + '</td>' +
          '<td>' + esc(s.regNo || '') + '</td><td>' + esc(s.status || '') + '</td>' +
          '<td class="num">' + docs + '</td><td class="num"><a href="#" data-go-crew="' + esc(s.shipCode) + '">' + crew + '</a></td>' +
          '<td>' + (trip ? '<span class="badge ok">' + (trip.crew || []).length + ' người</span>' : '') + '</td>' +
          '<td>' + (bad ? '<span class="badge danger">' + bad + ' quá hạn</span> ' : '') +
          (e.length - bad ? '<span class="badge warn">' + (e.length - bad) + ' sắp hết</span> ' : '') +
          (miss ? '<span class="badge danger">Thiếu ' + miss + ' giấy tờ bắt buộc</span> ' : '') +
          (!s.inGiayTo ? '<span class="badge muted">Chưa có bên giấy tờ</span> ' : '') +
          (!s.inNhanSu ? '<span class="badge muted">Chưa có bên nhân sự</span> ' : '') +
          (!e.length && !miss && s.inGiayTo && s.inNhanSu ? '<span class="badge ok">Ổn</span>' : '') + '</td></tr>';
      });
      return html + table(['Mã tàu', 'Tên tàu', 'Số đăng ký', 'Trạng thái', 'Hồ sơ', 'Thuyền viên', 'Hôm nay', 'Cảnh báo'], rows);
    },

    expiring: function () {
      var f = state.filters;
      var items = expiringItems().filter(function (x) {
        return (!f.expiringShip || x.shipCode === f.expiringShip) && (f.expiringType === 'all' || x.kind === f.expiringType);
      });
      var controls = '<div class="controls"><select data-filter="expiringShip">' + shipOptions(f.expiringShip) + '</select>' +
        '<select data-filter="expiringType">' + opt('all', 'Tất cả', f.expiringType) + opt('doc', 'Giấy tờ tàu', f.expiringType) + opt('crew', 'Thuyền viên (chứng chỉ, hợp đồng)', f.expiringType) + '</select>' +
        '<span class="muted">Mục đã quá hạn hoặc còn ≤ ' + settings.expiryWarningDays + ' ngày (chỉ thuyền viên đang làm việc)</span></div>';
      var rows = items.map(function (x) {
        return '<tr><td>' + expiryBadge(x.date) + '</td><td>' + fmtDate(x.date) + '</td><td>' + (x.kind === 'doc' ? 'Giấy tờ tàu' : 'Thuyền viên') + '</td>' +
          '<td>' + esc(x.name) + '</td><td>' + esc(x.ref || '') + '</td><td>' + shipLabel(x.shipCode) + '</td><td>' + fileLinks(x.files) + '</td></tr>';
      });
      return controls + table(['Tình trạng', 'Hết hạn', 'Loại', 'Tên', 'Số hiệu / Mã', 'Tàu', 'File'], rows, 'Không có mục nào sắp hết hạn.');
    },

    crew: function () {
      var f = state.filters;
      var list = state.crew.filter(function (c) {
        if (f.crewActive === 'active' && !isActive(c)) return false;
        if (f.crewShip === '__none') return !c.shipCode;
        return !f.crewShip || c.shipCode === f.crewShip;
      });
      var controls = '<div class="controls"><select data-filter="crewShip">' + shipOptions(f.crewShip, true) + '</select>' +
        '<select data-filter="crewActive">' + opt('active', 'Đang làm việc', f.crewActive) + opt('all', 'Tất cả (kể cả đã nghỉ)', f.crewActive) + '</select>' +
        '<span class="muted">' + list.length + ' thuyền viên</span></div>';
      var rows = list.map(function (c) {
        var certs = crewCerts(c).map(function (x) { return esc(x.name) + (x.number ? ' (' + esc(x.number) + ')' : '') + ': ' + fmtDate(x.expiry) + ' ' + expiryBadge(x.expiry); }).join('<br>');
        return '<tr><td>' + esc(c.crewId) + '</td><td><b>' + esc(c.fullName) + '</b>' + leaveBadge(c.crewId) + '</td><td>' + esc(c.position) +
          (c.concurrentRoles && c.concurrentRoles.length ? '<br><span class="muted">Kiêm: ' + esc(c.concurrentRoles.join(', ')) + '</span>' : '') + '</td>' +
          '<td>' + esc(c.department) + '</td><td>' + shipLabel(c.shipCode) + '</td><td>' + esc(statusVi(c.employmentStatus)) + '</td>' +
          '<td class="nowrap">' + esc(c.phone || '') + '</td><td class="nowrap">' + esc(c.doc || '') + '</td><td class="nowrap">' + fmtDate(c.dob) + '</td>' +
          '<td>' + contractInfo(c) + '</td><td>' + certs + '</td></tr>';
      });
      var html = controls + '<h3>Thuyền viên</h3>' + table(['Mã', 'Họ tên', 'Chức danh', 'Bộ phận', 'Tàu', 'Tình trạng', 'Điện thoại', 'CCCD', 'Ngày sinh', 'Hợp đồng', 'Chứng chỉ'], rows);
      if (f.crewShip && f.crewShip !== '__none') {
        var docs = state.documents.filter(function (d) { return d.shipCode === f.crewShip; });
        var miss = missingRequired(f.crewShip);
        html += '<h3>Giấy tờ của tàu ' + esc(f.crewShip) + '</h3>' +
          (miss.length ? '<p><span class="badge danger">Thiếu giấy tờ bắt buộc</span> ' + miss.map(function (t) { return esc(t.name); }).join(', ') + '</p>' : '') +
          table(['Tên giấy tờ', 'Số hiệu', 'Cơ quan cấp', 'Ngày cấp', 'Hết hạn', 'Tình trạng', 'File'], docs.map(function (d) { return docRow(d, false); }), 'Tàu này chưa có hồ sơ hiện hành.');
      }
      return html;
    },

    today: function () {
      var t = state.todayTrip;
      if (!t) return '<p class="empty">Chưa có phân công chuyến cho hôm nay' + (state.today ? ' (' + fmtDate(state.today) + ')' : '') + '.</p>';
      var html = '<p>Ngày <b>' + fmtDate(t.date) + '</b>' + (t.locked ? ' · <span class="badge ok">Đã chốt</span>' : ' · <span class="badge warn">Chưa chốt</span>') + '</p>';
      Object.keys(t.boats || {}).sort().forEach(function (code) {
        var b = t.boats[code];
        var rows = (b.crew || []).map(function (x) {
          var c = state.crewMap[x.crewId];
          var from = c && c.shipCode && c.shipCode !== code ? ' <span class="badge muted">Tàu gốc ' + esc(c.shipCode) + '</span>' : '';
          return '<tr><td>' + esc(x.crewId) + '</td><td>' + esc(crewName(x.crewId)) + from + leaveBadge(x.crewId) + '</td><td>' + esc(x.role || (c && c.position) || '') + '</td></tr>';
        });
        html += '<h3>' + shipLabel(code) + (b.route ? ' · ' + esc(b.route) : '') + (b.guests ? ' · ' + esc(b.guests) + ' khách' : '') + '</h3>' +
          table(['Mã', 'Họ tên', 'Vị trí trên chuyến'], rows, 'Chưa phân công thuyền viên.');
      });
      return html;
    },

    search: function () {
      var q = normText(state.filters.search).trim();
      var controls = '<div class="controls"><input id="search-box" type="search" placeholder="Tìm tàu, giấy tờ, thuyền viên, số hiệu… (gõ không dấu được)" value="' + esc(state.filters.search) + '"></div>';
      if (q.length < 2) return controls + '<p class="empty">Nhập ít nhất 2 ký tự.</p>';
      function hit(o) {
        return Object.keys(o).some(function (k) {
          var v = o[k];
          if (v && typeof v === 'object') return normText(JSON.stringify(v)).indexOf(q) >= 0;
          return normText(v).indexOf(q) >= 0;
        });
      }
      var ships = state.ships.filter(hit);
      var docs = state.documents.filter(function (d) { return hit(d) || normText(shipName(d.shipCode)).indexOf(q) >= 0; });
      var crew = state.crew.filter(function (c) { return hit(c) || normText(shipName(c.shipCode)).indexOf(q) >= 0; });
      return controls +
        '<h3>Tàu (' + ships.length + ')</h3>' + table(['Mã tàu', 'Tên tàu', 'Số đăng ký', 'Trạng thái'], ships.map(function (s) {
          return '<tr><td><a href="#" data-go-crew="' + esc(s.shipCode) + '">' + esc(s.shipCode) + '</a></td><td>' + esc(s.shipName) + '</td><td>' + esc(s.regNo || '') + '</td><td>' + esc(s.status || '') + '</td></tr>';
        }), 'Không thấy tàu nào.') +
        '<h3>Giấy tờ (' + docs.length + ')</h3>' + table(['Tên giấy tờ', 'Số hiệu', 'Tàu', 'Cơ quan cấp', 'Ngày cấp', 'Hết hạn', 'Tình trạng', 'File'], docs.map(function (d) { return docRow(d, true); }), 'Không thấy giấy tờ nào.') +
        '<h3>Thuyền viên (' + crew.length + ')</h3>' + table(['Mã', 'Họ tên', 'Chức danh', 'Tàu', 'Tình trạng', 'Điện thoại', 'CCCD'], crew.map(function (c) {
          return '<tr><td>' + esc(c.crewId) + '</td><td>' + esc(c.fullName) + leaveBadge(c.crewId) + '</td><td>' + esc(c.position) + '</td><td>' + shipLabel(c.shipCode) + '</td><td>' + esc(statusVi(c.employmentStatus)) + '</td></tr>';
        }), 'Không thấy thuyền viên nào.');
    },

    check: function () {
      var onlyNS = state.ships.filter(function (s) { return !s.inGiayTo; });
      var onlyGT = state.ships.filter(function (s) { return !s.inNhanSu; });
      var docsUnknown = state.documents.filter(function (d) { return !state.shipMap[d.shipCode] || !state.shipMap[d.shipCode].inGiayTo; });
      var active = state.crew.filter(isActive);
      var crewNoShip = active.filter(function (c) { return !c.shipCode; });
      var crewUnknownShip = active.filter(function (c) { return c.shipCode && !state.shipMap[c.shipCode]; });
      var missing = [];
      state.ships.forEach(function (s) {
        if (!s.inGiayTo) return;
        var m = missingRequired(s.shipCode);
        if (m.length) missing.push({ s: s, m: m });
      });
      var badDates = [];
      state.documents.forEach(function (d) { if (d.expiryDate && !parseDate(d.expiryDate)) badDates.push(d.docName + ' (' + d.shipCode + '): "' + d.expiryDate + '"'); });
      active.forEach(function (c) { crewCerts(c).forEach(function (x) { if (!parseDate(x.expiry)) badDates.push(c.fullName + ' · ' + x.name + ': "' + x.expiry + '"'); }); });

      function list(title, arr, fmt, okMsg) {
        return '<section class="check"><h3>' + title + ' <span class="badge ' + (arr.length ? 'warn' : 'ok') + '">' + arr.length + '</span></h3>' +
          (arr.length ? '<ul>' + arr.map(function (x) { return '<li>' + fmt(x) + '</li>'; }).join('') + '</ul>' : '<p class="muted">' + okMsg + '</p>') + '</section>';
      }
      return '<p>Trang này kiểm tra <b>mã tàu</b> có thống nhất giữa 2 hệ thống và hồ sơ có đủ chưa. Mã tàu được so không phân biệt hoa thường.</p>' +
        list('Tàu có bên nhân sự nhưng chưa có bên giấy tờ', onlyNS, function (s) { return esc(s.shipCode) + (s.shipName ? ' · ' + esc(s.shipName) : ''); }, 'Không có.') +
        list('Tàu có bên giấy tờ nhưng chưa có bên nhân sự', onlyGT, function (s) { return esc(s.shipCode) + (s.shipName ? ' · ' + esc(s.shipName) : ''); }, 'Không có.') +
        list('Tàu thiếu giấy tờ bắt buộc', missing, function (x) { return '<b>' + esc(x.s.shipCode) + '</b>: ' + x.m.map(function (t) { return esc(t.name); }).join(', '); }, 'Tàu nào cũng đủ.') +
        list('Hồ sơ có mã tàu không có trong danh sách tàu', docsUnknown, function (d) { return esc(d.docName) + ' (mã tàu "' + esc(d.shipCode) + '")'; }, 'Không có.') +
        list('Thuyền viên đang làm có mã tàu lạ', crewUnknownShip, function (c) { return esc(c.crewId) + ' · ' + esc(c.fullName) + ' (mã tàu "' + esc(c.shipCode) + '")'; }, 'Không có.') +
        list('Thuyền viên đang làm chưa gán tàu', crewNoShip, function (c) { return esc(c.crewId) + ' · ' + esc(c.fullName); }, 'Không có.') +
        list('Ngày hết hạn không đọc được', badDates, esc, 'Mọi ngày đều đọc được.');
    }
  };

  function render() {
    document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('active', t.dataset.view === state.view); });
    showBanner();
    $view.innerHTML = views[state.view]();
    var box = document.getElementById('search-box');
    if (box) { box.focus(); box.setSelectionRange(box.value.length, box.value.length); }
  }

  // ---------- Sự kiện ----------
  document.querySelector('.tabs').addEventListener('click', function (e) {
    var t = e.target.closest('.tab'); if (!t) return;
    state.view = t.dataset.view; render();
  });
  $view.addEventListener('change', function (e) {
    var k = e.target.dataset.filter; if (k) { state.filters[k] = e.target.value; render(); }
  });
  var timer;
  $view.addEventListener('input', function (e) {
    if (e.target.id !== 'search-box') return;
    state.filters.search = e.target.value;
    clearTimeout(timer); timer = setTimeout(render, 200);
  });
  $view.addEventListener('click', function (e) {
    var a = e.target.closest('[data-go-crew]'); if (!a) return;
    e.preventDefault();
    state.filters.crewShip = a.dataset.goCrew; state.view = 'crew'; render();
  });
  document.getElementById('btn-reload').addEventListener('click', loadAll);

  var dlg = document.getElementById('settings'), form = document.getElementById('settings-form');
  document.getElementById('btn-settings').addEventListener('click', function () {
    ['apiUrl', 'apiToken', 'expiryWarningDays'].forEach(function (k) { form.elements[k].value = settings[k]; });
    form.elements.demo.checked = settings.useDemo;
    dlg.showModal();
  });
  dlg.addEventListener('close', function () {
    if (dlg.returnValue !== 'save') return;
    saveSettings({
      apiUrl: form.elements.apiUrl.value.trim(),
      apiToken: form.elements.apiToken.value.trim(),
      expiryWarningDays: Number(form.elements.expiryWarningDays.value) || 60,
      useDemo: form.elements.demo.checked
    });
    loadAll();
  });
  // Nhập link API thì tự bỏ chọn "Dùng dữ liệu mẫu".
  form.elements.apiUrl.addEventListener('input', function () { if (form.elements.apiUrl.value.trim()) form.elements.demo.checked = false; });
  document.getElementById('btn-clear').addEventListener('click', function () {
    localStorage.removeItem(STORAGE_KEY); settings = loadSettings(); dlg.close('cleared'); loadAll();
  });

  document.getElementById('app-title').textContent = cfg.title || 'Cổng dữ liệu tàu';
  document.title = cfg.title || 'Cổng dữ liệu tàu';
  loadAll();
})();
