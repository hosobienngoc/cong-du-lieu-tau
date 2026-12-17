(function () {
  'use strict';

  // =====================================================================
  //  CÀI ĐẶT, PHIÊN ĐĂNG NHẬP, GỌI API
  // =====================================================================
  var cfg = window.PORTAL_CONFIG || {};
  var KEY_SERVER = 'congDuLieuTau.server', KEY_SESSION = 'congDuLieuTau.session', KEY_PREFS = 'congDuLieuTau.prefs', KEY_OLD = 'congDuLieuTau.settings.v2';

  function readJson(k, d) { try { return JSON.parse(localStorage.getItem(k) || '') || d; } catch (e) { return d; } }
  // Chuyển link API đã lưu ở bản cũ sang khóa mới.
  (function migrate() {
    var old = readJson(KEY_OLD, null);
    if (old && old.apiUrl && !localStorage.getItem(KEY_SERVER)) localStorage.setItem(KEY_SERVER, old.apiUrl);
    if (old) localStorage.removeItem(KEY_OLD);
  })();
  function apiUrl() { return localStorage.getItem(KEY_SERVER) || cfg.apiUrl || ''; }
  var prefs = Object.assign({ warnDays: cfg.expiryWarningDays || 60, cal: { doc: true, plan: true, actual: true }, calShip: '' }, readJson(KEY_PREFS, {}));
  function savePrefs() { localStorage.setItem(KEY_PREFS, JSON.stringify(prefs)); }
  var settings = { get expiryWarningDays() { return Number(prefs.warnDays) || 60; } };

  var session = readJson(KEY_SESSION, null); // { token, user, demo }
  function saveSession(s) { session = s; if (s) localStorage.setItem(KEY_SESSION, JSON.stringify(s)); else localStorage.removeItem(KEY_SESSION); }
  function perms() { return (session && session.user && session.user.perms) || {}; }
  function can(p) { return !!perms()[p]; }
  function fullInfo() { return perms().personal === 'full'; }

  var API_TIMEOUT = 45000;
  function api(action, payload) {
    var url = apiUrl();
    if (!url) return Promise.reject(new Error('Chưa cài đặt địa chỉ máy chủ (link /exec của Apps Script).'));
    var body = Object.assign({ action: action, token: session && session.token }, payload || {});
    // Gửi dạng text/plain để trình duyệt không cần hỏi trước (CORS) khi gọi Apps Script.
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, API_TIMEOUT) : null;
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow', signal: ctrl ? ctrl.signal : undefined })
      .catch(function (e) {
        if (e && e.name === 'AbortError') throw new Error('Máy chủ phản hồi quá lâu (quá ' + (API_TIMEOUT / 1000) + ' giây). Vui lòng thử lại.');
        throw new Error('Không kết nối được máy chủ. Kiểm tra mạng Internet rồi thử lại.');
      })
      .then(function (r) { if (timer) clearTimeout(timer); if (!r.ok) throw new Error('Máy chủ trả lỗi HTTP ' + r.status); return r.text(); })
      .then(function (t) {
        var j;
        try { j = JSON.parse(t); } catch (e) { throw new Error('Máy chủ không trả JSON. Kiểm tra Web App đã triển khai bản mới với quyền "Anyone".'); }
        if (!j.ok) { var err = new Error(j.error || 'Lỗi không rõ'); err.code = j.code; throw err; }
        return j;
      });
  }

  var state = {
    ships: [], shipMap: {},
    documents: [], docTypes: [],
    crew: [], crewMap: {},
    todayTrip: null, leaveMap: {}, planned: [], attendance: [],
    errors: [], today: '', loadedAt: null, loading: true,
    f: { shipView: 'cards', crewShip: '', crewStatus: 'active', crewDept: '', crewQ: '', docShip: '', docType: '', docState: '', docQ: '', alertShip: '', alertKind: '', alertRange: 'all', search: '' },
    tab: {},
    cal: { y: new Date().getFullYear(), m: new Date().getMonth(), sel: '' },
    users: null, roles: []
  };

  function loadAll(nocache) {
    state.loading = true;
    setStatus('Đang tải…', 'loading');
    var p = session.demo ? Promise.resolve(window.DEMO_DATA) : api('data', { nocache: !!nocache });
    return p.then(function (data) {
      if (data.user) { session.user = data.user; saveSession(session); }
      merge(data);
      state.errors = (data.errors || []).slice();
      state.loadedAt = new Date();
      setStatus((session.demo ? 'Dữ liệu mẫu · ' : 'Đã đồng bộ ') + state.loadedAt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }), session.demo ? 'demo' : '');
    }).catch(function (e) {
      if (e.code === 'AUTH') { logout(e.message); throw e; }
      if (e.code === 'MUST_CHANGE') { if (session.user) session.user.mustChange = true; throw e; }
      state.errors = [e.message];
      state.loadedAt = state.loadedAt || new Date();
      setStatus('Lỗi tải dữ liệu', 'err');
    }).then(function () { state.loading = false; render(); }, function (e) {
      if (e && e.code === 'MUST_CHANGE' && !dlg.open) showChangePassword(true);
    });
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
        ['shipName', 'regNo', 'capacity', 'shipClass'].forEach(function (k) { if (!map[code][k] && s[k]) map[code][k] = s[k]; });
      } else map[code] = Object.assign({}, s, { shipCode: code, inGiayTo: false, inNhanSu: true });
    });
    state.shipMap = map;
    state.ships = Object.keys(map).sort().map(function (k) { return map[k]; });
    state.docTypes = (gt.docTypes || []).slice().sort(function (a, b) { return (a.order || 999) - (b.order || 999); });
    state.documents = (gt.documents || []).map(function (d) { return Object.assign({}, d, { shipCode: normCode(d.shipCode) }); });
    state.crew = (ns.crew || []).map(function (c) { return Object.assign({}, c, { shipCode: normCode(c.shipCode) }); });
    state.crewMap = {};
    state.crew.forEach(function (c) { state.crewMap[c.crewId] = c; });
    state.todayTrip = ns.todayTrip || null;
    if (state.todayTrip && Array.isArray(state.todayTrip.selected)) {
      // Chỉ giữ các tàu thực sự chạy hôm nay (selected).
      var tb = {}, selc = state.todayTrip.selected.map(normCode);
      Object.keys(state.todayTrip.boats || {}).forEach(function (k) { if (selc.indexOf(normCode(k)) >= 0) tb[k] = state.todayTrip.boats[k]; });
      state.todayTrip = Object.assign({}, state.todayTrip, { boats: tb });
    }
    state.leaveMap = {};
    (ns.onLeave || []).forEach(function (l) { state.leaveMap[l.crewId] = l; });
    state.planned = ns.planned || [];
    state.attendance = ns.attendance || [];
    state.today = data.today || '';
  }

  // =====================================================================
  //  TIỆN ÍCH
  // =====================================================================
  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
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
  function todayStr() { var d = new Date(); return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear(); }
  function sortKeyDate(v) { var d = parseDate(v); return d ? d.getTime() : ''; }
  function daysLeft(v) {
    var d = parseDate(v);
    if (!d) return null;
    var t = new Date(); t.setHours(0, 0, 0, 0);
    return Math.round((d - t) / 86400000);
  }
  function expiryState(v) {
    var n = daysLeft(v);
    if (n === null) return 'none';
    if (n < 0) return 'overdue';
    if (n <= 30) return 'd30';
    if (n <= settings.expiryWarningDays) return 'soon';
    return 'ok';
  }
  function expiryBadge(v) {
    var n = daysLeft(v);
    if (n === null) return '<span class="badge muted">Không thời hạn</span>';
    if (n < 0) return '<span class="badge danger">Quá hạn ' + (-n) + ' ngày</span>';
    if (n <= settings.expiryWarningDays) return '<span class="badge warn">Còn ' + n + ' ngày</span>';
    return '<span class="badge ok">Còn hạn</span>';
  }
  function fileLinks(files) {
    return (files || []).filter(function (f) { return /^https:\/\//i.test(f.url || ''); }).map(function (f) {
      return '<a href="' + esc(f.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(f.name) + '">' + icon('file') + '</a>';
    }).join(' ');
  }
  function shipName(code) { var s = state.shipMap[normCode(code)]; return s ? s.shipName : ''; }
  function shipLink(code) {
    if (!code) return '<span class="muted">Chưa gán tàu</span>';
    var n = shipName(code);
    return '<a href="#/tau/' + encodeURIComponent(code) + '">' + esc(code) + '</a>' + (n && n !== code ? ' <span class="sub">' + esc(n) + '</span>' : '');
  }
  function crewLink(id, name) {
    return '<a href="#/thuyen-vien/' + encodeURIComponent(id) + '">' + esc(name || (state.crewMap[id] && state.crewMap[id].fullName) || id) + '</a>';
  }
  function initials(name) {
    var p = String(name || '?').trim().split(/\s+/);
    return esc(((p.length > 1 ? p[p.length - 2][0] : '') + p[p.length - 1][0]).toUpperCase());
  }
  var STATUS_VI = { working: 'Đang làm việc', resigned: 'Đã nghỉ việc', terminated: 'Đã nghỉ việc', quit: 'Đã nghỉ việc', suspended: 'Tạm nghỉ', leave: 'Nghỉ phép' };
  function statusVi(s) { return STATUS_VI[String(s || '').toLowerCase()] || s || ''; }
  function isActive(c) { var s = String(c.employmentStatus || '').toLowerCase(); return !s || s === 'working'; }
  function statusBadge(c) {
    var l = state.leaveMap[c.crewId];
    if (l) return '<span class="badge warn">Nghỉ hôm nay · ' + esc(l.type) + '</span>';
    if (isActive(c)) return '<span class="badge ok">' + esc(statusVi(c.employmentStatus) || 'Đang làm việc') + '</span>';
    return '<span class="badge muted">' + esc(statusVi(c.employmentStatus)) + '</span>';
  }
  function onTripToday(id) {
    var t = state.todayTrip; if (!t) return null;
    var found = null;
    Object.keys(t.boats || {}).forEach(function (code) {
      (t.boats[code].crew || []).forEach(function (x) { if (x.crewId === id) found = { shipCode: code, role: x.role }; });
    });
    return found;
  }

  // Gộp chứng chỉ chính với danh sách certificates[], bỏ trùng theo số hiệu + ngày hết hạn.
  function crewCerts(c) {
    var list = [], seen = {};
    function add(name, number, expiry, issuer, issued) {
      if (!expiry && !number) return;
      var k = normText(number || name) + '|' + expiry;
      if (seen[k]) return;
      seen[k] = 1;
      list.push({ name: name || 'Chứng chỉ', number: number || '', expiry: expiry || '', issuer: issuer || '', issued: issued || '' });
    }
    (c.certificates || []).forEach(function (x) { add(x.type, x.number, x.expiry, x.issuer, x.issued); });
    add('Chứng chỉ chính', c.certificate, c.certExpiry);
    return list;
  }
  function nearestCert(c) {
    return crewCerts(c).filter(function (x) { return parseDate(x.expiry); }).sort(function (a, b) { return daysLeft(a.expiry) - daysLeft(b.expiry); })[0];
  }

  // Tất cả mục có hạn: giấy tờ tàu, chứng chỉ & hợp đồng của thuyền viên đang làm.
  var deadlinesCache = null;
  function allDeadlines() {
    if (deadlinesCache) return deadlinesCache;
    var items = [];
    state.documents.forEach(function (d) {
      if (d.expiryDate) items.push({ kind: 'doc', shipCode: d.shipCode, name: d.docName, ref: d.docNumber, date: d.expiryDate, files: d.files, href: '#/tau/' + encodeURIComponent(d.shipCode) });
    });
    state.crew.filter(isActive).forEach(function (c) {
      if (c.contractEnd) items.push({ kind: 'contract', shipCode: c.shipCode, name: 'Hợp đồng lao động', person: c, ref: c.contractNumber, date: c.contractEnd, href: '#/thuyen-vien/' + encodeURIComponent(c.crewId) });
      crewCerts(c).forEach(function (x) {
        if (x.expiry) items.push({ kind: 'cert', shipCode: c.shipCode, name: x.name, person: c, ref: x.number, date: x.expiry, href: '#/thuyen-vien/' + encodeURIComponent(c.crewId) });
      });
    });
    items.forEach(function (x) { x.days = daysLeft(x.date); x.state = expiryState(x.date); });
    deadlinesCache = items.sort(function (a, b) { return (a.days === null ? 1e9 : a.days) - (b.days === null ? 1e9 : b.days); });
    return deadlinesCache;
  }
  function missingRequired(shipCode) {
    var have = {};
    state.documents.forEach(function (d) { if (d.shipCode === shipCode) have[d.typeCode] = 1; });
    return state.docTypes.filter(function (t) { return t.required && !have[t.code]; });
  }
  var KIND_VI = { doc: 'Giấy tờ tàu', cert: 'Chứng chỉ', contract: 'Hợp đồng' };

  // =====================================================================
  //  BIỂU TƯỢNG (SVG nét mảnh)
  // =====================================================================
  var ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
    ship: '<path d="M3 17c2 2 4 2 6 0 2 2 4 2 6 0 2 2 4 2 6 0"/><path d="M5 14 4 10h16l-1 4"/><path d="M12 3v7"/><path d="M12 4l5 4h-5"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-3.5 3.2-5.5 6.5-5.5s6 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M18 14.7c2 .7 3.3 2.6 3.5 5.3"/>',
    file: '<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5"/><path d="M8.5 13h7M8.5 17h5"/>',
    bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    shield: '<path d="M12 3 4.5 6v5.5c0 4.5 3.2 8.2 7.5 9.5 4.3-1.3 7.5-5 7.5-9.5V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    alert: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4.5M12 17.5v.01"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    leave: '<path d="M4 19h16"/><path d="M6 19c0-4 2.7-7 6-7s6 3 6 7"/><path d="M12 3v3M5 6l2 2M19 6l-2 2"/>',
    anchor: '<circle cx="12" cy="5" r="2"/><path d="M12 7v14M8 10h8"/><path d="M4 13c0 4.4 3.6 8 8 8s8-3.6 8-8"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M14.5 8.5l2.5 2.5"/>',
    logout: '<path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H15"/><path d="M10 16l-4-4 4-4M6 12h10"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    left: '<path d="m15 5-7 7 7 7"/>',
    right: '<path d="m9 5 7 7-7 7"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m14 6 4 4"/>',
    trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>',
    table: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M3.5 14.5h17M9 4.5v15"/>',
    download: '<path d="M12 4v11"/><path d="m7 10.5 5 5 5-5"/><path d="M5 19.5h14"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'
  };
  function icon(name) {
    return '<span class="ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg></span>';
  }
  function hydrateIcons(root) {
    (root || document).querySelectorAll('[data-ico]').forEach(function (el) { el.outerHTML = icon(el.getAttribute('data-ico')); });
  }

  // =====================================================================
  //  THÀNH PHẦN GIAO DIỆN
  // =====================================================================
  function pageHead(title, sub, crumbs, actions) {
    return '<div class="page-head"><div>' +
      (crumbs ? '<div class="crumbs">' + crumbs + '</div>' : '') +
      '<h1 class="page-title">' + title + '</h1>' + (sub ? '<div class="page-sub">' + sub + '</div>' : '') +
      '</div>' + (actions ? '<div>' + actions + '</div>' : '') + '</div>';
  }
  function kpi(label, value, ico, tone, foot, href) {
    var open = href ? '<a href="' + href + '"' : '<div';
    return open + ' class="kpi ' + (tone || '') + '"><div class="kpi-top"><span>' + label + '</span><span class="kpi-ico">' + icon(ico) + '</span></div>' +
      '<div class="kpi-value">' + value + '</div>' + (foot ? '<div class="kpi-foot">' + foot + '</div>' : '') + (href ? '</a>' : '</div>');
  }
  function panel(title, body, opts) {
    opts = opts || {};
    return '<section class="panel ' + (opts.cls || '') + '">' +
      (title ? '<div class="panel-head"><div class="panel-title">' + title + '</div>' + (opts.link ? '<a class="link" href="' + opts.link[0] + '">' + opts.link[1] + ' →</a>' : '') + (opts.right || '') + '</div>' : '') +
      (opts.toolbar ? '<div class="toolbar">' + opts.toolbar + '</div>' : '') +
      '<div class="panel-body ' + (opts.flush ? 'flush' : '') + '">' + body + '</div></section>';
  }
  // cols: ['Tên' | {label, cls}] ; rows: [{cells:[html | {html, v, cls}], href}]
  function table(cols, rows, empty, opts) {
    if (!rows.length) return '<div class="empty">' + (empty || 'Không có dữ liệu.') + '</div>';
    // Trên điện thoại mỗi dòng thành 1 thẻ; data-label là nhãn hiện bên trái từng ô. keep = giữ dạng bảng.
    var labels = cols.map(function (c) { c = typeof c === 'string' ? { label: c } : c; return String(c.label || '').replace(/<[^>]*>/g, ''); });
    return '<div class="table-wrap' + (opts && opts.keep ? ' keep' : ' cardable') + '"><table><thead><tr>' +
      cols.map(function (c) { c = typeof c === 'string' ? { label: c } : c; return '<th class="' + (c.cls || '') + '">' + c.label + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.map(function (r) {
        return '<tr' + (r.href ? ' class="clickable" data-href="' + esc(r.href) + '"' : '') + '>' + r.cells.map(function (c, i) {
          c = c !== null && typeof c === 'object' ? c : { html: c };
          var html = c.html === undefined || c.html === null ? '' : String(c.html);
          var blank = html === '' || html === '—' || html === '<span class="sub">—</span>';
          return '<td class="' + (c.cls || '') + (blank ? ' blank' : '') + '" data-label="' + esc(labels[i] || '') + '"' + (c.v !== undefined ? ' data-v="' + esc(c.v) + '"' : '') + '>' + (blank ? html : '<span class="cv">' + html + '</span>') + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }
  function select(key, options, value) {
    return '<select data-f="' + key + '">' + options.map(function (o) {
      return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(value) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('') + '</select>';
  }
  function shipOptions(allLabel, withNone) {
    var o = [['', allLabel || 'Tất cả tàu']];
    state.ships.forEach(function (s) { o.push([s.shipCode, s.shipCode + (s.shipName && s.shipName !== s.shipCode ? ' · ' + s.shipName : '')]); });
    if (withNone) o.push(['__none', 'Chưa gán tàu']);
    return o;
  }
  function textFilter(key, ph) {
    return '<input class="input" data-f="' + key + '" type="search" placeholder="' + esc(ph) + '" value="' + esc(state.f[key]) + '">';
  }
  function dl(pairs) {
    return '<dl class="dl">' + pairs.map(function (p) {
      return '<dt>' + p[0] + '</dt><dd>' + (p[1] === '' || p[1] === undefined || p[1] === null ? '<span class="muted">—</span>' : p[1]) + '</dd>';
    }).join('') + '</dl>';
  }
  function hit(obj, q) {
    return Object.keys(obj).some(function (k) {
      var v = obj[k];
      return normText(v && typeof v === 'object' ? JSON.stringify(v) : v).indexOf(q) >= 0;
    });
  }
  function personCell(c, id) {
    var name = (c && c.fullName) || id;
    return { html: '<div class="person"><span class="avatar">' + initials(name) + '</span><div><b>' + esc(name) + '</b><div class="sub">' + esc((c && c.crewId) || id) + '</div></div></div>', v: name };
  }

  // =====================================================================
  //  CÁC TRANG
  // =====================================================================
  var pages = {};

  // ---------- Bảng điều khiển ----------
  pages.dashboard = function () {
    var W = settings.expiryWarningDays;
    var active = state.crew.filter(isActive);
    var all = allDeadlines();
    var overdue = all.filter(function (x) { return x.state === 'overdue'; });
    var soon = all.filter(function (x) { return x.days !== null && x.days >= 0 && x.days <= W; });
    var leaveCount = Object.keys(state.leaveMap).length;
    var trip = state.todayTrip, tripShips = trip ? Object.keys(trip.boats || {}).sort() : [];
    var onTrip = 0; tripShips.forEach(function (k) { onTrip += (trip.boats[k].crew || []).length; });
    var missingTotal = 0; state.ships.forEach(function (s) { if (s.inGiayTo) missingTotal += missingRequired(s.shipCode).length; });

    var u = session.user || {}, hour = new Date().getHours();
    var greet = hour < 11 ? 'Chào buổi sáng' : hour < 14 ? 'Chào buổi trưa' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
    var h = '<section class="hero"><div style="position:relative;z-index:1"><h1>' + greet + ', ' + esc(u.name || u.username || '') + '</h1><p>Hôm nay ' + (state.today ? fmtDate(state.today) : todayStr()) +
      ' · ' + esc(u.roleLabel || '') + (u.ships && u.ships.length ? ' · Tàu ' + esc(u.ships.join(', ')) : '') + '</p></div><div class="hero-stats">' +
      (can('trips') ? '<a class="hero-stat" href="#/chuyen-hom-nay"><b>' + tripShips.length + '</b><span>tàu chạy hôm nay</span></a><a class="hero-stat" href="#/chuyen-hom-nay"><b>' + onTrip + '</b><span>người đi chuyến</span></a>' : '') +
      ((can('docs') || can('crew')) ? '<a class="hero-stat" href="#/canh-bao"><b>' + overdue.length + '</b><span>mục quá hạn</span></a>' : '') + '</div></section>';
    h += '<div class="kpis">' +
      kpi('Đội tàu', state.ships.length, 'ship', '', can('trips') ? tripShips.length + ' tàu chạy hôm nay' : 'trong phạm vi của bạn', '#/tau') +
      (can('crew') ? kpi('Thuyền viên đang làm', active.length, 'users', '', can('trips') ? onTrip + ' người đi chuyến hôm nay' : '', '#/thuyen-vien') : '') +
      (can('leave') ? kpi('Nghỉ hôm nay', leaveCount, 'leave', leaveCount ? 'warn' : '', 'theo bảng công (P, PN, RO…)', '#/lich') : '') +
      (can('docs') ? kpi('Hồ sơ tàu hiện hành', state.documents.length, 'file', missingTotal ? 'danger' : '', missingTotal ? missingTotal + ' giấy tờ bắt buộc còn thiếu' : 'đủ giấy tờ bắt buộc', '#/giay-to') : '') +
      ((can('docs') || can('crew')) ? kpi('Sắp hết hạn', soon.length, 'bell', soon.length ? 'warn' : 'ok', 'trong ' + W + ' ngày tới', '#/canh-bao') +
        kpi('Đã quá hạn', overdue.length, 'alert', overdue.length ? 'danger' : 'ok', 'giấy tờ, chứng chỉ, hợp đồng', '#/canh-bao') : '') +
      '</div>';
    if (can('docs') || can('leave')) h += '<section class="panel mb" id="cal-panel">' + calendarHtml(true) + '</section>';

    // Cần xử lý: quá hạn và sắp hết hạn, gần nhất trước
    var todo = all.filter(function (x) { return x.days !== null && x.days <= W; }).slice(0, 8);
    var todoHtml = todo.length ? '<ul class="list">' + todo.map(function (x) {
      var who = x.kind === 'doc' ? x.name : x.person.fullName;
      var what = x.kind === 'doc' ? 'Giấy tờ tàu ' + x.shipCode : x.name + (x.shipCode ? ' · Tàu ' + x.shipCode : '');
      return '<li><span class="avatar">' + (x.kind === 'doc' ? icon('file') : initials(x.person.fullName)) + '</span><div class="grow"><div class="title"><a href="' + x.href + '">' +
        esc(who) + '</a></div><div class="sub">' + esc(what) + ' · hết hạn ' + fmtDate(x.date) + '</div></div>' + expiryBadge(x.date) + '</li>';
    }).join('') + '</ul>' : '<div class="empty">Không có mục nào cần xử lý.</div>';

    // Phân bố thời hạn (thanh xếp chồng, màu trạng thái + nhãn)
    var b = { overdue: 0, d30: 0, soon: 0, ok: 0 };
    all.forEach(function (x) { if (b[x.state] !== undefined) b[x.state]++; });
    var segs = [['overdue', 'Quá hạn', 'c-danger'], ['d30', '≤ 30 ngày', 'c-warn']];
    if (W > 30) segs.push(['soon', '31–' + W + ' ngày', 'c-none']);
    segs.push(['ok', 'Còn hạn', 'c-ok']);
    var total = segs.reduce(function (s, x) { return s + b[x[0]]; }, 0) || 1;
    var stack = '<div class="stack" role="img" aria-label="Phân bố thời hạn">' + segs.map(function (s) {
      return b[s[0]] ? '<span class="' + s[2] + '" style="width:' + (b[s[0]] / total * 100) + '%" title="' + s[1] + ': ' + b[s[0]] + '"></span>' : '';
    }).join('') + '</div><div class="legend">' + segs.map(function (s) { return '<span><i class="' + s[2] + '"></i>' + s[1] + ': <b>' + b[s[0]] + '</b></span>'; }).join('') + '</div>';
    var byKind = ['doc', 'cert', 'contract'].map(function (k) {
      var arr = all.filter(function (x) { return x.kind === k; });
      var bad = arr.filter(function (x) { return x.state === 'overdue'; }).length;
      var warn = arr.filter(function (x) { return x.days !== null && x.days >= 0 && x.days <= W; }).length;
      return { href: '#/canh-bao', cells: [KIND_VI[k], { html: arr.length, cls: 'num' }, { html: warn ? '<span class="badge warn plain">' + warn + '</span>' : '0', cls: 'num', v: warn }, { html: bad ? '<span class="badge danger plain">' + bad + '</span>' : '0', cls: 'num', v: bad }] };
    });

    // Thuyền viên đang làm theo tàu (thanh ngang, một màu)
    var counts = state.ships.map(function (s) { return { s: s, n: active.filter(function (c) { return c.shipCode === s.shipCode; }).length }; });
    var max = Math.max.apply(null, counts.map(function (x) { return x.n; }).concat([1]));
    var bars = '<div class="bars">' + counts.map(function (x) {
      return '<a class="bar-row" href="#/tau/' + encodeURIComponent(x.s.shipCode) + '" title="' + esc(x.s.shipCode) + ': ' + x.n + ' thuyền viên"><span class="label">' + esc(x.s.shipCode) + (x.s.shipName && x.s.shipName !== x.s.shipCode ? ' · ' + esc(x.s.shipName) : '') +
        '</span><span class="bar-track"><span class="bar-fill" style="display:block;width:' + (x.n / max * 100) + '%"></span></span><span class="val">' + x.n + '</span></a>';
    }).join('') + '</div>';

    // Chuyến hôm nay
    var tripHtml = tripShips.length ? '<ul class="list">' + tripShips.map(function (code) {
      var bt = trip.boats[code];
      return '<li><span class="ship-code" style="min-width:40px;height:40px;font-size:12px">' + esc(code) + '</span><div class="grow"><div class="title"><a href="#/tau/' + encodeURIComponent(code) + '">' + esc(bt.route || 'Chưa có tuyến') + '</a></div><div class="sub">' +
        [bt.departure ? 'Khởi hành ' + esc(bt.departure) : '', bt.arrival ? 'Về ' + esc(bt.arrival) : ''].filter(Boolean).join(' · ') + '</div></div><span class="badge brand plain">' + (bt.crew || []).length + ' TV</span>' +
        (bt.guests ? ' <span class="badge info plain">' + esc(bt.guests) + ' khách</span>' : '') + '</li>';
    }).join('') + '</ul>' : '<div class="empty">Chưa có phân công chuyến hôm nay.</div>';

    var row1 = [];
    if (can('docs') || can('crew')) row1.push(panel('Cần xử lý', todoHtml, { flush: true, link: ['#/canh-bao', 'Xem tất cả'] }));
    if (can('trips')) row1.push(panel('Chuyến hôm nay ' + (trip ? (trip.locked ? '<span class="badge ok">Đã chốt</span>' : '<span class="badge warn">Chưa chốt</span>') : ''), tripHtml, { flush: true, link: ['#/chuyen-hom-nay', 'Chi tiết'] }));
    if (row1.length) h += '<div class="grid ' + (row1.length > 1 ? 'cols-3-2' : '') + ' mb">' + row1.join('') + '</div>';
    var row2 = [];
    if (can('docs') || can('crew')) row2.push(panel('Tình trạng thời hạn', stack + '<div style="margin:16px -20px -18px">' + table(['Loại', { label: 'Tổng', cls: 'num' }, { label: 'Sắp hết hạn', cls: 'num' }, { label: 'Quá hạn', cls: 'num' }], byKind.filter(function (r, i) { return i === 0 ? can('docs') : can('crew'); }), '', { keep: true }) + '</div>'));
    if (can('crew')) row2.push(panel('Thuyền viên đang làm theo tàu', bars, { link: ['#/tau', 'Đội tàu'] }));
    if (row2.length) h += '<div class="grid ' + (row2.length > 1 ? 'cols-2' : '') + '">' + row2.join('') + '</div>';
    return h;
  };

  // ---------- Đội tàu ----------
  function shipSummary(s) {
    var dls = allDeadlines().filter(function (x) { return x.shipCode === s.shipCode; });
    return {
      crew: state.crew.filter(function (c) { return isActive(c) && c.shipCode === s.shipCode; }).length,
      docs: state.documents.filter(function (d) { return d.shipCode === s.shipCode; }).length,
      overdue: dls.filter(function (x) { return x.state === 'overdue'; }).length,
      soon: dls.filter(function (x) { return x.days !== null && x.days >= 0 && x.days <= settings.expiryWarningDays; }).length,
      missing: s.inGiayTo ? missingRequired(s.shipCode) : [],
      trip: state.todayTrip && state.todayTrip.boats && state.todayTrip.boats[s.shipCode]
    };
  }
  function shipFlags(s, m) {
    var f = [];
    if (m.overdue) f.push('<span class="badge danger">' + m.overdue + ' quá hạn</span>');
    if (m.soon) f.push('<span class="badge warn">' + m.soon + ' sắp hết hạn</span>');
    if (m.missing.length) f.push('<span class="badge danger">Thiếu ' + m.missing.length + ' giấy tờ bắt buộc</span>');
    if (!s.inGiayTo) f.push('<span class="badge muted">Chưa có bên giấy tờ</span>');
    if (!s.inNhanSu) f.push('<span class="badge muted">Chưa có bên nhân sự</span>');
    if (!f.length) f.push('<span class="badge ok">Đầy đủ, còn hạn</span>');
    return f.join(' ');
  }
  pages.ships = function () {
    var view = state.f.shipView;
    var h = pageHead('Đội tàu', state.ships.length + ' tàu · bấm vào tàu để xem hồ sơ, thuyền viên và chuyến', null,
      '<div style="display:flex;gap:6px">' + [['cards', 'Dạng thẻ'], ['table', 'Dạng bảng']].map(function (v) {
        return '<button type="button" class="btn sm' + (view === v[0] ? ' primary' : '') + '" data-set="shipView" data-val="' + v[0] + '">' + v[1] + '</button>';
      }).join('') + '</div>');
    if (view === 'cards') {
      h += '<div class="ship-cards">' + state.ships.map(function (s) {
        var m = shipSummary(s);
        return '<a class="ship-card" href="#/tau/' + encodeURIComponent(s.shipCode) + '"><div class="ship-card-head"><span class="ship-code">' + esc(s.shipCode) + '</span><div><div class="ship-name">' + esc(s.shipName || s.shipCode) + '</div><div class="sub">' +
          esc([s.regNo, s.type, s.status].filter(Boolean).join(' · ')) + '</div></div></div>' +
          '<div class="ship-stats"><div><b>' + m.crew + '</b><span>Thuyền viên</span></div><div><b>' + m.docs + '</b><span>Hồ sơ</span></div><div><b>' + (m.trip ? (m.trip.crew || []).length : '–') + '</b><span>Đi chuyến hôm nay</span></div></div>' +
          '<div class="ship-flags">' + shipFlags(s, m) + '</div></a>';
      }).join('') + '</div>';
    } else {
      h += panel('', table(['Mã tàu', 'Tên tàu', 'Số đăng ký', 'Loại', 'Trạng thái', { label: 'Thuyền viên', cls: 'num' }, { label: 'Hồ sơ', cls: 'num' }, 'Cảnh báo'], state.ships.map(function (s) {
        var m = shipSummary(s);
        return { href: '#/tau/' + encodeURIComponent(s.shipCode), cells: ['<b>' + esc(s.shipCode) + '</b>', esc(s.shipName), esc(s.regNo), esc(s.type), esc(s.status), { html: m.crew, cls: 'num' }, { html: m.docs, cls: 'num' }, shipFlags(s, m)] };
      })), { flush: true });
    }
    return h;
  };

  // ---------- Chi tiết tàu ----------
  pages.ship = function (code) {
    code = normCode(code);
    var s = state.shipMap[code];
    if (!s) return pageHead('Không tìm thấy tàu', '', '<a href="#/tau">Đội tàu</a>') + '<div class="panel"><div class="empty">Không có tàu mã "' + esc(code) + '".</div></div>';
    var m = shipSummary(s);
    var tab = state.tab.ship || (can('docs') ? 'docs' : 'crew');
    var docs = state.documents.filter(function (d) { return d.shipCode === code; });
    var crew = state.crew.filter(function (c) { return c.shipCode === code && isActive(c); });

    var h = '<div class="crumbs"><a href="#/tau">Đội tàu</a> / ' + esc(code) + '</div>';
    h += '<section class="panel mb"><div class="profile-head"><span class="ship-code">' + esc(code) + '</span><div style="flex:1;min-width:200px"><h1 class="page-title">' + esc(s.shipName || code) + '</h1><div class="page-sub">' +
      esc([s.regNo, s.type, s.status].filter(Boolean).join(' · ')) + '</div><div class="ship-flags" style="margin-top:8px">' + shipFlags(s, m) + '</div></div></div></section>';
    h += '<div class="kpis">' + kpi('Thuyền viên đang làm', m.crew, 'users') + kpi('Hồ sơ hiện hành', m.docs, 'file') +
      kpi('Sắp hết hạn', m.soon, 'bell', m.soon ? 'warn' : 'ok') + kpi('Quá hạn', m.overdue, 'alert', m.overdue ? 'danger' : 'ok') + '</div>';

    var info = dl([['Mã tàu', esc(code)], ['Tên tàu', esc(s.shipName)], ['Số đăng ký', esc(s.regNo)], ['Loại tàu', esc(s.type)], ['Trạng thái', esc(s.status)],
      ['Người phụ trách', esc(s.manager)], ['Sức chở', esc(s.capacity)], ['Cấp tàu', esc(s.shipClass)], ['Ghi chú', esc(s.note)]]);

    var body;
    if (tab === 'docs') {
      body = (m.missing.length ? '<div style="padding:14px 18px;border-bottom:1px solid var(--line-2)"><span class="badge danger">Thiếu giấy tờ bắt buộc</span> ' + m.missing.map(function (t) { return esc(t.name); }).join(', ') + '</div>' : '') +
        table(['Tên giấy tờ', 'Số hiệu', 'Cơ quan cấp', 'Ngày cấp', 'Hết hạn', 'Tình trạng', 'File'], docs.map(function (d) {
          var n = daysLeft(d.expiryDate);
          return { cells: ['<b>' + esc(d.docName) + '</b>', esc(d.docNumber), esc(d.issuer), { html: fmtDate(d.issueDate), v: sortKeyDate(d.issueDate), cls: 'nowrap' }, { html: fmtDate(d.expiryDate), v: sortKeyDate(d.expiryDate), cls: 'nowrap' }, { html: expiryBadge(d.expiryDate), v: n === null ? 1e9 : n }, fileLinks(d.files)] };
        }), 'Tàu này chưa có hồ sơ hiện hành.');
    } else if (tab === 'crew') {
      body = table(['Họ tên', 'Chức danh', 'Điện thoại', 'Tình trạng', 'Chứng chỉ gần hết hạn'], crew.map(function (c) {
        var nc = nearestCert(c);
        return { href: '#/thuyen-vien/' + encodeURIComponent(c.crewId), cells: [personCell(c), esc(c.position), { html: esc(c.phone), cls: 'nowrap' }, statusBadge(c), nc ? esc(nc.name) + '<br>' + expiryBadge(nc.expiry) : '<span class="muted">—</span>'] };
      }), 'Tàu chưa có thuyền viên đang làm.');
    } else {
      var bt = m.trip;
      body = bt ? '<div style="padding:14px 18px;border-bottom:1px solid var(--line-2)">' + [bt.route, bt.departure ? 'Khởi hành ' + bt.departure : '', bt.arrival ? 'Về ' + bt.arrival : '', bt.guests ? bt.guests + ' khách' : ''].filter(Boolean).map(esc).join(' · ') + '</div>' +
        table(['Họ tên', 'Vị trí trên chuyến', 'Tàu gốc'], (bt.crew || []).map(function (x) {
          var c = state.crewMap[x.crewId];
          return { href: '#/thuyen-vien/' + encodeURIComponent(x.crewId), cells: [personCell(c, x.crewId), esc(x.role || (c && c.position)), c && c.shipCode && c.shipCode !== code ? shipLink(c.shipCode) : '<span class="muted">Cùng tàu</span>'] };
        })) : '<div class="empty">Tàu không chạy chuyến hôm nay.</div>';
    }
    var tabs = '<div class="tabs">' + [['docs', '<span class="t-long">Hồ sơ giấy tờ</span><span class="t-short">Giấy tờ</span> <span class="t-n">' + docs.length + '</span>', can('docs')], ['crew', 'Thuyền viên <span class="t-n">' + crew.length + '</span>', can('crew')], ['trip', '<span class="t-long">Chuyến hôm nay</span><span class="t-short">Chuyến</span>', can('trips')]].filter(function (t) { return t[2]; }).map(function (t) {
      return '<button type="button" class="tab' + (tab === t[0] ? ' active' : '') + '" data-tab="ship" data-val="' + t[0] + '">' + t[1] + '</button>';
    }).join('') + '</div>';
    h += '<div class="grid cols-1-2">' + panel('Thông tin tàu', info) + '<section class="panel">' + tabs + body + '</section></div>';
    return h;
  };

  // ---------- Thuyền viên ----------
  pages.crew = function () {
    var f = state.f, q = normText(f.crewQ).trim();
    var depts = {}; state.crew.forEach(function (c) { if (c.department) depts[c.department] = 1; });
    var list = state.crew.filter(function (c) {
      if (f.crewStatus === 'active' && !isActive(c)) return false;
      if (f.crewStatus === 'leave' && !state.leaveMap[c.crewId]) return false;
      if (f.crewStatus === 'inactive' && isActive(c)) return false;
      if (f.crewShip === '__none' ? c.shipCode : (f.crewShip && c.shipCode !== f.crewShip)) return false;
      if (f.crewDept && c.department !== f.crewDept) return false;
      if (q && !hit(c, q)) return false;
      return true;
    });
    var toolbar = textFilter('crewQ', 'Lọc theo tên, CCCD, điện thoại…') + select('crewShip', shipOptions('Tất cả tàu', true), f.crewShip) +
      select('crewDept', [['', 'Tất cả bộ phận']].concat(Object.keys(depts).sort().map(function (d) { return [d, d]; })), f.crewDept) +
      select('crewStatus', [['active', 'Đang làm việc'], ['leave', 'Nghỉ hôm nay'], ['inactive', 'Đã nghỉ việc'], ['all', 'Tất cả']], f.crewStatus) +
      '<span class="count-label">' + list.length + ' người</span>';
    var rows = list.map(function (c) {
      var nc = nearestCert(c);
      return { href: '#/thuyen-vien/' + encodeURIComponent(c.crewId), cells: [
        personCell(c),
        esc(c.position) + (c.concurrentRoles && c.concurrentRoles.length ? '<div class="sub">Kiêm: ' + esc(c.concurrentRoles.join(', ')) + '</div>' : ''),
        shipLink(c.shipCode), { html: esc(c.phone), cls: 'nowrap' }].concat(fullInfo() ? [{ html: esc(c.doc), cls: 'nowrap' }, { html: fmtDate(c.dob), v: sortKeyDate(c.dob), cls: 'nowrap' }] : []).concat([
        statusBadge(c), { html: nc ? '<div>' + esc(nc.name) + '</div>' + expiryBadge(nc.expiry) : '<span class="muted">—</span>', v: nc ? daysLeft(nc.expiry) : 1e9 }]) };
    });
    return pageHead('Thuyền viên', state.crew.filter(isActive).length + ' người đang làm việc · ' + Object.keys(state.leaveMap).length + ' người nghỉ hôm nay') +
      panel('', table(['Họ tên', 'Chức danh', 'Tàu', 'Điện thoại'].concat(fullInfo() ? ['CCCD', 'Ngày sinh'] : []).concat(['Tình trạng', 'Chứng chỉ gần hết hạn']), rows, 'Không có thuyền viên phù hợp.'), { flush: true, toolbar: toolbar });
  };

  // ---------- Hồ sơ thuyền viên ----------
  pages.person = function (id) {
    var c = state.crewMap[id];
    if (!c) return pageHead('Không tìm thấy thuyền viên', '', '<a href="#/thuyen-vien">Thuyền viên</a>') + '<div class="panel"><div class="empty">Không có mã "' + esc(id) + '".</div></div>';
    var trip = onTripToday(c.crewId), leave = state.leaveMap[c.crewId];
    var h = '<div class="crumbs"><a href="#/thuyen-vien">Thuyền viên</a> / ' + esc(c.fullName) + '</div>';
    h += '<section class="panel mb"><div class="profile-head"><span class="avatar lg">' + initials(c.fullName) + '</span><div style="flex:1;min-width:200px"><h1 class="page-title">' + esc(c.fullName) + '</h1><div class="page-sub">' +
      esc([c.position, c.department].filter(Boolean).join(' · ')) + ' · ' + shipLink(c.shipCode) + '</div><div class="ship-flags" style="margin-top:8px">' + statusBadge(c) +
      (trip ? ' <span class="badge info">Hôm nay đi tàu ' + esc(trip.shipCode) + (trip.role ? ' · ' + esc(trip.role) : '') + '</span>' : '') +
      '</div></div></div></section>';

    var personal = dl([['Mã thuyền viên', esc(c.crewId)], ['Họ tên', esc(c.fullName)], ['Giới tính', esc(c.gender)]].concat(fullInfo() ? [['Ngày sinh', fmtDate(c.dob)], ['Số CCCD', esc(c.doc)]] : []).concat([
      ['Quốc tịch', esc(c.nationality)], ['Điện thoại', c.phone ? '<a href="tel:' + esc(String(c.phone).replace(/\s/g, '')) + '">' + esc(c.phone) + '</a>' : '']]));
    var work = dl([['Tàu', shipLink(c.shipCode)], ['Chức danh', esc(c.position)], ['Kiêm nhiệm', esc((c.concurrentRoles || []).join(', '))], ['Bộ phận', esc(c.department)],
      ['Tình trạng', esc(statusVi(c.employmentStatus))], ['Ngày vào làm', fmtDate(c.hireDate)], ['Ngày nghỉ việc', fmtDate(c.terminationDate)]]);
    var contract = dl([['Số hợp đồng', esc(c.contractNumber)], ['Loại hợp đồng', esc(c.contractType)], ['Ngày ký', fmtDate(c.contractSigned)], ['Bắt đầu', fmtDate(c.contractStart)],
      ['Kết thúc', c.contractEnd ? fmtDate(c.contractEnd) + ' ' + expiryBadge(c.contractEnd) : (c.contractStart ? 'Không thời hạn' : '')]]);
    var certTable = table(['Chứng chỉ', 'Số hiệu', 'Nơi cấp', 'Ngày cấp', 'Hết hạn', 'Tình trạng'], crewCerts(c).map(function (x) {
      return { cells: ['<b>' + esc(x.name) + '</b>', esc(x.number), esc(x.issuer), fmtDate(x.issued), { html: fmtDate(x.expiry), v: sortKeyDate(x.expiry), cls: 'nowrap' }, expiryBadge(x.expiry)] };
    }), 'Chưa có chứng chỉ.');
    h += '<div class="grid cols-2 mb">' + panel('Thông tin cá nhân', personal) + panel('Công việc', work) + '</div>';
    h += fullInfo() ? '<div class="grid cols-1-2">' + panel('Hợp đồng lao động', contract) + panel('Bằng cấp & chứng chỉ', certTable, { flush: true }) + '</div>' : panel('Bằng cấp & chứng chỉ', certTable, { flush: true });
    return h;
  };

  // ---------- Hồ sơ giấy tờ ----------
  pages.docs = function () {
    var f = state.f, q = normText(f.docQ).trim(), W = settings.expiryWarningDays;
    var list = state.documents.filter(function (d) {
      if (f.docShip && d.shipCode !== f.docShip) return false;
      if (f.docType && d.typeCode !== f.docType) return false;
      if (f.docState) {
        var st = expiryState(d.expiryDate);
        if (f.docState === 'overdue' && st !== 'overdue') return false;
        if (f.docState === 'soon' && !(st === 'd30' || st === 'soon')) return false;
        if (f.docState === 'ok' && !(st === 'ok' || st === 'none')) return false;
      }
      if (q && !hit(d, q)) return false;
      return true;
    });
    var toolbar = textFilter('docQ', 'Lọc theo số hiệu, cơ quan cấp…') + select('docShip', shipOptions(), f.docShip) +
      select('docType', [['', 'Tất cả loại giấy tờ']].concat(state.docTypes.map(function (t) { return [t.code, t.name]; })), f.docType) +
      select('docState', [['', 'Mọi tình trạng'], ['overdue', 'Quá hạn'], ['soon', 'Sắp hết hạn'], ['ok', 'Còn hạn / không thời hạn']], f.docState) +
      '<span class="count-label">' + list.length + ' hồ sơ</span>';
    var rows = list.map(function (d) {
      var n = daysLeft(d.expiryDate);
      return { href: '#/tau/' + encodeURIComponent(d.shipCode), cells: [shipLink(d.shipCode), '<b>' + esc(d.docName) + '</b>', esc(d.docNumber), esc(d.issuer), { html: fmtDate(d.issueDate), v: sortKeyDate(d.issueDate), cls: 'nowrap' }, { html: fmtDate(d.expiryDate), v: sortKeyDate(d.expiryDate), cls: 'nowrap' }, { html: expiryBadge(d.expiryDate), v: n === null ? 1e9 : n }, fileLinks(d.files)] };
    });
    // Bảng phủ: loại giấy tờ × tàu
    var shipsGT = state.ships.filter(function (s) { return s.inGiayTo; });
    var matrix = table(['Loại giấy tờ'].concat(shipsGT.map(function (s) { return { label: esc(s.shipCode) }; })), state.docTypes.map(function (t) {
      return { cells: ['<b>' + esc(t.name) + '</b>' + (t.required ? ' <span class="badge brand plain">Bắt buộc</span>' : '')].concat(shipsGT.map(function (s) {
        var ds = state.documents.filter(function (d) { return d.shipCode === s.shipCode && d.typeCode === t.code; });
        if (!ds.length) return t.required ? '<span class="badge danger">Thiếu</span>' : '<span class="muted">—</span>';
        var worst = ds.map(function (d) { return daysLeft(d.expiryDate); }).filter(function (x) { return x !== null; }).sort(function (a, b) { return a - b; })[0];
        return worst === undefined ? '<span class="badge ok">Có</span>' : worst < 0 ? '<span class="badge danger">Quá hạn</span>' : worst <= W ? '<span class="badge warn">' + worst + ' ngày</span>' : '<span class="badge ok">Còn hạn</span>';
      })) };
    }), 'Chưa có danh mục loại giấy tờ.');
    return pageHead('Hồ sơ giấy tờ tàu', state.documents.length + ' hồ sơ hiện hành · ' + state.docTypes.length + ' loại giấy tờ') +
      panel('Bảng phủ giấy tờ theo tàu', matrix, { flush: true, cls: 'mb' }) +
      panel('Danh sách hồ sơ', table(['Tàu', 'Tên giấy tờ', 'Số hiệu', 'Cơ quan cấp', 'Ngày cấp', 'Hết hạn', 'Tình trạng', 'File'], rows, 'Không có hồ sơ phù hợp.'), { flush: true, toolbar: toolbar });
  };

  // ---------- Hạn & cảnh báo ----------
  pages.alerts = function () {
    var f = state.f, W = settings.expiryWarningDays;
    var all = allDeadlines().filter(function (x) { return x.days !== null; });
    var list = all.filter(function (x) {
      if (f.alertShip && x.shipCode !== f.alertShip) return false;
      if (f.alertKind && x.kind !== f.alertKind) return false;
      if (f.alertRange === 'overdue') return x.days < 0;
      if (f.alertRange === '30') return x.days >= 0 && x.days <= 30;
      if (f.alertRange === 'all') return x.days <= W;
      if (f.alertRange === '180') return x.days <= 180;
      return true;
    });
    var overdue = all.filter(function (x) { return x.days < 0; }).length;
    var d30 = all.filter(function (x) { return x.days >= 0 && x.days <= 30; }).length;
    var soon = all.filter(function (x) { return x.days > 30 && x.days <= W; }).length;
    var toolbar = select('alertRange', [['all', 'Quá hạn & ≤ ' + W + ' ngày'], ['overdue', 'Chỉ quá hạn'], ['30', 'Trong 30 ngày'], ['180', 'Trong 6 tháng'], ['any', 'Tất cả thời hạn']], f.alertRange) +
      select('alertKind', [['', 'Mọi loại'], ['doc', 'Giấy tờ tàu'], ['cert', 'Chứng chỉ thuyền viên'], ['contract', 'Hợp đồng lao động']], f.alertKind) +
      select('alertShip', shipOptions(), f.alertShip) + '<span class="count-label">' + list.length + ' mục</span>';
    var rows = list.map(function (x) {
      return { href: x.href, cells: [{ html: expiryBadge(x.date), v: x.days }, { html: fmtDate(x.date), v: sortKeyDate(x.date), cls: 'nowrap' }, '<span class="badge muted plain">' + KIND_VI[x.kind] + '</span>',
        '<b>' + esc(x.name) + '</b>', x.person ? crewLink(x.person.crewId, x.person.fullName) : '<span class="muted">—</span>', esc(x.ref), shipLink(x.shipCode), fileLinks(x.files)] };
    });
    var k3 = W > 30 ? kpi('Còn 31–' + W + ' ngày', soon, 'calendar', soon ? 'warn' : 'ok') : '';
    return pageHead('Hạn & cảnh báo', 'Giấy tờ tàu, chứng chỉ và hợp đồng của thuyền viên đang làm việc') +
      '<div class="kpis">' + kpi('Đã quá hạn', overdue, 'alert', overdue ? 'danger' : 'ok') + kpi('Hết hạn trong 30 ngày', d30, 'bell', d30 ? 'warn' : 'ok') + k3 + '</div>' +
      panel('', table(['Tình trạng', 'Hết hạn', 'Loại', 'Tên', 'Thuyền viên', 'Số hiệu', 'Tàu', 'File'], rows, 'Không có mục nào trong khoảng này.'), { flush: true, toolbar: toolbar });
  };

  // ---------- Chuyến hôm nay ----------
  pages.today = function () {
    var t = state.todayTrip;
    if (!t) return pageHead('Chuyến hôm nay') + '<div class="panel"><div class="empty">Chưa có phân công chuyến cho hôm nay' + (state.today ? ' (' + fmtDate(state.today) + ')' : '') + '.</div></div>';
    var codes = Object.keys(t.boats || {}).sort(), total = 0, guests = 0;
    codes.forEach(function (k) { total += (t.boats[k].crew || []).length; guests += Number(t.boats[k].guests) || 0; });
    var h = pageHead('Chuyến hôm nay', 'Ngày ' + fmtDate(t.date) + ' · ' + (t.locked ? '<span class="badge ok">Đã chốt</span>' : '<span class="badge warn">Chưa chốt</span>'));
    h += '<div class="kpis">' + kpi('Tàu chạy', codes.length, 'ship') + kpi('Thuyền viên đi chuyến', total, 'users') + kpi('Khách', guests, 'anchor') + '</div>';
    h += '<div class="grid cols-2">' + codes.map(function (code) {
      var b = t.boats[code];
      var rows = (b.crew || []).map(function (x) {
        var c = state.crewMap[x.crewId];
        var cell = personCell(c, x.crewId);
        if (c && c.shipCode && c.shipCode !== code) cell.html = cell.html.replace('</div></div></div>', ' · tàu gốc ' + esc(c.shipCode) + '</div></div></div>');
        return { href: '#/thuyen-vien/' + encodeURIComponent(x.crewId), cells: [cell, esc(x.role || (c && c.position)), state.leaveMap[x.crewId] ? '<span class="badge warn">Nghỉ hôm nay · ' + esc(state.leaveMap[x.crewId].type) + '</span>' : ''] };
      });
      var meta = [b.route, b.departure ? 'Khởi hành ' + b.departure : '', b.arrival ? 'Về ' + b.arrival : '', b.guests ? b.guests + ' khách' : ''].filter(Boolean).map(esc).join(' · ');
      return panel('<a href="#/tau/' + encodeURIComponent(code) + '">' + esc(code) + (shipName(code) && shipName(code) !== code ? ' · ' + esc(shipName(code)) : '') + '</a><div class="sub" style="font-weight:400">' + meta + '</div>',
        table(['Họ tên', 'Vị trí', ''], rows, 'Chưa phân công thuyền viên.'), { flush: true, right: '<span class="badge brand plain">' + (b.crew || []).length + ' người</span>' });
    }).join('') + '</div>';
    return h;
  };

  // ---------- Chất lượng dữ liệu ----------
  pages.quality = function () {
    var active = state.crew.filter(isActive);
    var badDates = [];
    state.documents.forEach(function (d) { if (d.expiryDate && !parseDate(d.expiryDate)) badDates.push(esc(d.docName) + ' (' + esc(d.shipCode) + '): "' + esc(d.expiryDate) + '"'); });
    active.forEach(function (c) { crewCerts(c).forEach(function (x) { if (x.expiry && !parseDate(x.expiry)) badDates.push(crewLink(c.crewId, c.fullName) + ' · ' + esc(x.name) + ': "' + esc(x.expiry) + '"'); }); });
    var missing = [];
    state.ships.forEach(function (s) { if (s.inGiayTo) { var m = missingRequired(s.shipCode); if (m.length) missing.push(shipLink(s.shipCode) + ': ' + m.map(function (t) { return esc(t.name); }).join(', ')); } });
    var ids = {}; state.crew.forEach(function (c) { var k = normCode(c.crewId); if (k) ids[k] = (ids[k] || 0) + 1; });
    var checks = [
      ['Tàu có bên nhân sự nhưng chưa có bên giấy tờ', state.ships.filter(function (s) { return !s.inGiayTo; }).map(function (s) { return shipLink(s.shipCode); })],
      ['Tàu có bên giấy tờ nhưng chưa có bên nhân sự', state.ships.filter(function (s) { return !s.inNhanSu; }).map(function (s) { return shipLink(s.shipCode); })],
      ['Tàu thiếu giấy tờ bắt buộc', missing],
      ['Hồ sơ có mã tàu không có trong danh sách tàu', state.documents.filter(function (d) { return !state.shipMap[d.shipCode] || !state.shipMap[d.shipCode].inGiayTo; }).map(function (d) { return esc(d.docName) + ' (mã tàu "' + esc(d.shipCode) + '")'; })],
      ['Thuyền viên đang làm có mã tàu lạ', active.filter(function (c) { return c.shipCode && !state.shipMap[c.shipCode]; }).map(function (c) { return crewLink(c.crewId, c.fullName) + ' (mã tàu "' + esc(c.shipCode) + '")'; })],
      ['Thuyền viên đang làm chưa gán tàu', active.filter(function (c) { return !c.shipCode; }).map(function (c) { return crewLink(c.crewId, c.fullName); })],
      ['Thuyền viên đang làm chưa có số CCCD', active.filter(function (c) { return !c.doc; }).map(function (c) { return crewLink(c.crewId, c.fullName); })],
      ['Thuyền viên đang làm chưa có số điện thoại', active.filter(function (c) { return !c.phone; }).map(function (c) { return crewLink(c.crewId, c.fullName); })],
      ['Mã thuyền viên bị trùng', Object.keys(ids).filter(function (k) { return ids[k] > 1; }).map(function (k) { return esc(k) + ' (' + ids[k] + ' dòng)'; })],
      ['Ngày hết hạn không đọc được', badDates]
    ];
    var okCount = checks.filter(function (c) { return !c[1].length; }).length;
    var body = checks.map(function (c) {
      var ok = !c[1].length;
      return '<div class="check-item"><span class="state ' + (ok ? 'ok' : 'warn') + '">' + icon(ok ? 'check' : 'alert') + '</span><div style="flex:1;min-width:0"><b>' + c[0] + '</b> ' +
        (ok ? '<span class="badge ok plain">Đạt</span>' : '<span class="badge warn plain">' + c[1].length + '</span>') +
        (ok ? '' : '<ul>' + c[1].slice(0, 30).map(function (x) { return '<li>' + x + '</li>'; }).join('') + (c[1].length > 30 ? '<li>… và ' + (c[1].length - 30) + ' mục khác</li>' : '') + '</ul>') + '</div></div>';
    }).join('');
    return pageHead('Chất lượng dữ liệu', okCount + '/' + checks.length + ' mục kiểm tra đạt · mã tàu được so khớp không phân biệt hoa thường') + panel('', body, { flush: true });
  };

  // ---------- Tìm kiếm ----------
  pages.search = function () {
    var raw = state.f.search, q = normText(raw).trim();
    if (q.length < 2) return pageHead('Tìm kiếm') + '<div class="panel"><div class="empty">Nhập ít nhất 2 ký tự vào ô tìm kiếm phía trên.</div></div>';
    var ships = state.ships.filter(function (s) { return hit(s, q); });
    var docs = state.documents.filter(function (d) { return hit(d, q) || normText(shipName(d.shipCode)).indexOf(q) >= 0; });
    var crew = state.crew.filter(function (c) { return hit(c, q) || normText(shipName(c.shipCode)).indexOf(q) >= 0; });
    return pageHead('Kết quả cho “' + esc(raw) + '”', (ships.length + docs.length + crew.length) + ' kết quả') +
      panel('Tàu (' + ships.length + ')', table(['Mã tàu', 'Tên tàu', 'Số đăng ký', 'Trạng thái'], ships.map(function (s) {
        return { href: '#/tau/' + encodeURIComponent(s.shipCode), cells: ['<b>' + esc(s.shipCode) + '</b>', esc(s.shipName), esc(s.regNo), esc(s.status)] };
      }), 'Không thấy tàu nào.'), { flush: true, cls: 'mb' }) +
      panel('Thuyền viên (' + crew.length + ')', table(['Họ tên', 'Chức danh', 'Tàu', 'Điện thoại'].concat(fullInfo() ? ['CCCD'] : []).concat(['Tình trạng']), crew.map(function (c) {
        return { href: '#/thuyen-vien/' + encodeURIComponent(c.crewId), cells: [personCell(c), esc(c.position), shipLink(c.shipCode), { html: esc(c.phone), cls: 'nowrap' }].concat(fullInfo() ? [{ html: esc(c.doc), cls: 'nowrap' }] : []).concat([statusBadge(c)]) };
      }), 'Không thấy thuyền viên nào.'), { flush: true, cls: 'mb' }) +
      panel('Giấy tờ (' + docs.length + ')', table(['Tàu', 'Tên giấy tờ', 'Số hiệu', 'Hết hạn', 'Tình trạng', 'File'], docs.map(function (d) {
        return { cells: [shipLink(d.shipCode), '<b>' + esc(d.docName) + '</b>', esc(d.docNumber), { html: fmtDate(d.expiryDate), cls: 'nowrap' }, expiryBadge(d.expiryDate), fileLinks(d.files)] };
      }), 'Không thấy giấy tờ nào.'), { flush: true });
  };

  // ---------- Lịch tháng ----------
  var DOW = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
  function isoOf(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function isoFromAny(v) { var d = parseDate(v); return d ? isoOf(d) : ''; }

  // Gom sự kiện theo ngày (iso) cho khoảng [fromIso, toIso].
  function calendarEvents(fromIso, toIso) {
    var ev = {}, ship = prefs.calShip;
    function add(iso, e) { if (iso < fromIso || iso > toIso) return; (ev[iso] = ev[iso] || []).push(e); }
    function shipOk(code) { return !ship || code === ship; }
    if (prefs.cal.doc && (can('docs') || can('crew'))) {
      allDeadlines().forEach(function (x) {
        if (!shipOk(x.shipCode)) return;
        if (x.kind === 'doc' && !can('docs')) return;
        var iso = isoFromAny(x.date); if (!iso) return;
        var who = x.kind === 'doc' ? 'Tàu ' + x.shipCode : x.person.fullName;
        add(iso, { k: 'doc', over: x.state === 'overdue', label: (x.kind === 'doc' ? x.shipCode + ' · ' : '') + x.name + (x.kind !== 'doc' ? ' · ' + x.person.fullName : ''), title: x.name, sub: KIND_VI[x.kind] + ' · ' + who + (x.ref ? ' · số ' + x.ref : ''), href: x.href, badge: expiryBadge(x.date) });
      });
    }
    if (can('leave')) {
      if (prefs.cal.plan) state.planned.forEach(function (l) {
        var c = state.crewMap[l.crewId] || {}, sc = c.shipCode || l.shipCode; if (!shipOk(sc)) return;
        var ok = l.status === 'approved';
        add(isoFromAny(l.date), { k: 'plan', pending: !ok, label: (c.fullName || l.crewId) + ' · dự kiến', title: c.fullName || l.crewId,
          sub: 'Lịch nghỉ dự kiến ' + (ok ? '(đã duyệt)' : '(chờ duyệt)') + (sc ? ' · Tàu ' + sc : ''),
          href: '#/thuyen-vien/' + encodeURIComponent(l.crewId), badge: ok ? '<span class="badge warn">Dự kiến</span>' : '<span class="badge muted">Chờ duyệt</span>' });
      });
      var SRC = { sua: 'theo Sửa công', don: 'theo Báo nghỉ', chuyen: 'theo chuyến đã chốt' };
      if (prefs.cal.actual) state.attendance.forEach(function (a) {
        var c = state.crewMap[a.crewId] || {}; if (!shipOk(c.shipCode)) return;
        add(isoFromAny(a.date), { k: 'actual', label: (c.fullName || a.crewId) + ' · ' + a.code, title: c.fullName || a.crewId,
          sub: a.code + ' – ' + (a.codeName || a.code) + (SRC[a.source] ? ' (' + SRC[a.source] + ')' : '') + (c.shipCode ? ' · Tàu ' + c.shipCode : ''),
          href: '#/thuyen-vien/' + encodeURIComponent(a.crewId), badge: '<span class="badge teal">Thực tế</span>' });
      });
    }
    var order = { doc: 0, actual: 1, plan: 2 };
    Object.keys(ev).forEach(function (k) { ev[k].sort(function (x, y) { return order[x.k] - order[y.k]; }); });
    return ev;
  }

  function calendarHtml(compact) {
    var y = state.cal.y, m = state.cal.m;
    var first = new Date(y, m, 1), start = new Date(y, m, 1 - ((first.getDay() + 6) % 7));
    var days = [];
    for (var i = 0; i < 42; i++) { var d = new Date(start); d.setDate(start.getDate() + i); days.push(d); }
    if (days[35].getMonth() !== m) days = days.slice(0, 35);
    var ev = calendarEvents(isoOf(days[0]), isoOf(days[days.length - 1]));
    var todayIso = isoOf(new Date());
    var sel = state.cal.sel && state.cal.sel.slice(0, 7) === isoOf(first).slice(0, 7) ? state.cal.sel : (todayIso.slice(0, 7) === isoOf(first).slice(0, 7) ? todayIso : isoOf(first));
    state.cal.sel = sel;

    var toggles = [];
    if (can('docs') || can('crew')) toggles.push(['doc', 'Giấy tờ hết hạn', 'var(--brand)']);
    if (can('leave')) { toggles.push(['plan', 'Nghỉ dự kiến', '#e3a23b']); toggles.push(['actual', 'Nghỉ thực tế', 'var(--teal)']); }
    var nowD = new Date(), isNow = nowD.getFullYear() === y && nowD.getMonth() === m;
    var bar = '<div class="cal-bar"><div class="seg period-nav"><button type="button" data-cal="prev" aria-label="Tháng trước">' + icon('left') + '</button><span class="period">Tháng ' + (m + 1) + '/' + y + '</span><button type="button" data-cal="next" aria-label="Tháng sau">' + icon('right') + '</button></div>' +
      '<div class="cal-month">' + (isNow ? '' : '<button type="button" class="btn sm" data-cal="today">Về tháng này</button>') + '</div>' +
      '<select data-calship>' + shipOptions().map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === prefs.calShip ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>' +
      '<div class="cal-toggles">' + toggles.map(function (t) {
        return '<button type="button" class="chip-toggle' + (prefs.cal[t[0]] ? ' on' : '') + '" data-caltoggle="' + t[0] + '" aria-pressed="' + !!prefs.cal[t[0]] + '"><i style="background:' + t[2] + '"></i>' + t[1] + '</button>';
      }).join('') + '</div></div>';

    var grid = '<div class="cal-grid">' + DOW.map(function (d) { return '<div class="cal-dow">' + d + '</div>'; }).join('') + days.map(function (d) {
      var iso = isoOf(d), list = ev[iso] || [], wd = d.getDay();
      var cls = 'cal-day' + (d.getMonth() !== m ? ' out' : '') + (wd === 0 || wd === 6 ? ' weekend' : '') + (iso === todayIso ? ' today' : '') + (iso === sel ? ' sel' : '');
      var shown = list.slice(0, 3).map(function (e) { return '<span class="ev ' + e.k + (e.over ? ' overdue' : '') + (e.pending ? ' pending' : '') + '" title="' + esc(e.label) + '">' + esc(e.label) + '</span>'; }).join('');
      var kinds = {}; list.forEach(function (e) { kinds[e.k] = 1; });
      return '<button type="button" class="' + cls + '" data-day="' + iso + '"><span class="num">' + d.getDate() + '</span>' + shown +
        (list.length > 3 ? '<span class="ev-more">+' + (list.length - 3) + ' mục</span>' : '') +
        '<span class="dots">' + Object.keys(kinds).map(function (k) { return '<i class="dot-' + k + '"></i>'; }).join('') + '</span></button>';
    }).join('') + '</div>';
    var legend = '<div class="cal-legend">' + toggles.map(function (t) { return '<span><i style="background:' + t[2] + '"></i>' + t[1] + '</span>'; }).join('') +
      (can('leave') ? '<span><i style="box-shadow:inset 0 0 0 1px #e3a23b"></i>Dự kiến chờ duyệt</span>' : '') + '</div>';

    var items = ev[sel] || [];
    var sd = parseDate(sel), wdName = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'][sd.getDay()];
    var colors = { doc: 'var(--brand)', plan: '#e3a23b', actual: 'var(--teal)' };
    var side = '<div class="day-head">' + wdName + ', ' + fmtDate(sel) + '</div><div class="sub">' + (items.length ? items.length + ' mục' : 'Không có mục nào') + '</div>' +
      (items.length ? '<ul class="day-list">' + items.map(function (e) {
        return '<li><span class="bar" style="background:' + colors[e.k] + '"></span><div style="flex:1;min-width:0"><a class="t" href="' + e.href + '">' + esc(e.title) + '</a><div class="sub">' + esc(e.sub) + '</div></div>' + e.badge + '</li>';
      }).join('') + '</ul>' : '');

    return '<div class="panel-head"><div class="panel-title">' + icon('calendar') + ' Lịch tháng</div>' + (compact ? '<a class="link" href="#/lich">Mở lịch lớn →</a>' : '') + '</div>' +
      '<div class="cal-wrap"><div class="cal-main">' + bar + grid + legend + '</div><aside class="cal-side">' + side + '</aside></div>';
  }
  function rerenderCalendar() {
    var el = document.getElementById('cal-panel');
    if (el) { el.innerHTML = calendarHtml(route().page === 'dashboard'); } else render();
  }

  // =====================================================================
  //  BẢNG CÔNG (đọc từ hệ thống nhân sự, tính như bảng công gốc)
  // =====================================================================
  var TS_GROUP = { 'NĐ': 'nd', HD: 'work', TV: 'work', TN: 'work', H: 'work', X: 'idle', 'LĐ': 'idle', BA: 'idle', Sc: 'idle', P: 'rest', PN: 'leave', BU: 'leave', RC: 'leave', TS: 'leave', 'Ô': 'sick', RO: 'bad', KP: 'bad' };
  var TS_ORDER = ['HD', 'X', 'Sc', 'NĐ', 'TV', 'TN', 'LĐ', 'BA', 'H', 'BU', 'RC', 'RO', 'KP', 'Ô', 'TS', 'P', 'PN'];
  var TS_NAMES = { P: 'Ngày nghỉ theo quy định', PN: 'Nghỉ phép năm', 'Ô': 'Nghỉ ốm', RO: 'Việc riêng không lương', RC: 'Việc riêng có lương', TS: 'Thai sản', BU: 'Nghỉ bù', KP: 'Nghỉ không phép', X: 'Tàu đỗ nghỉ không khách', Sc: 'Tàu đỗ sửa chữa', 'NĐ': 'Đi ngủ đêm', HD: 'Đi làm hướng dẫn viên', TV: 'Thăm vịnh trong ngày', TN: 'Đi tàu ngoài', 'LĐ': 'Tàu lên đà', BA: 'Tàu tránh bão', H: 'Đi học, đi họp' };
  var WD_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  function tsMonthNow() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); }
  state.ts = { mode: 'month', month: tsMonthNow(), year: tsMonthNow().slice(0, 4), data: null, loading: false, error: '', ship: '', q: '', open: {} };
  // Khóa kỳ đang xem (tháng yyyy-mm hoặc năm yyyy) và kỳ của dữ liệu đã tải.
  function tsKey() { var ts = state.ts; return ts.mode === 'year' ? 'y' + ts.year : ts.month; }
  function tsDataKey(d) { return d ? (d.month ? d.month : 'y' + d.year) : ''; }
  function tsShift(m, n) { var d = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); }
  function tsWeekday(month, day) { return new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, day).getDay(); }
  function tsDemo(month) {
    var n = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate(), todayIso = isoOf(new Date());
    var leave = {}; state.attendance.forEach(function (a) { leave[isoFromAny(a.date) + '|' + a.crewId] = a.code; });
    var rows = state.crew.filter(isActive).map(function (c, ci) {
      var codes = [];
      for (var d = 1; d <= n; d++) {
        var iso = month + '-' + ('0' + d).slice(-2);
        if (iso > todayIso) { codes.push(''); continue; }
        var k = (d * 7 + ci * 3) % 11;
        codes.push(leave[iso + '|' + c.crewId] || (k === 0 ? 'X' : k < 3 ? 'P' : k === 5 && ci === 1 ? 'HD' : 'NĐ'));
      }
      return { crewId: c.crewId, fullName: c.fullName, shipCode: c.shipCode, position: c.position, codes: codes, moved: {}, edited: [] };
    });
    return { ok: true, month: month, days: n, today: todayIso, drafts: [], rows: rows, codeNames: TS_NAMES, codeOrder: TS_ORDER };
  }
  function tsDemoYear(year) {
    var out = { ok: true, year: year, today: isoOf(new Date()), drafts: 0, rows: [], codeNames: TS_NAMES, codeOrder: TS_ORDER }, by = {};
    for (var k = 1; k <= 12; k++) tsDemo(year + '-' + ('0' + k).slice(-2)).rows.forEach(function (r) {
      var o = by[r.crewId];
      if (!o) { o = by[r.crewId] = { crewId: r.crewId, fullName: r.fullName, shipCode: r.shipCode, position: r.position, months: [], movedDays: 0, editedDays: 0 }; for (var i = 0; i < 12; i++) o.months.push({}); out.rows.push(o); }
      r.codes.forEach(function (c) { if (c) o.months[k - 1][c] = (o.months[k - 1][c] || 0) + 1; });
    });
    return out;
  }
  function loadTimesheet() {
    var ts = state.ts, key = tsKey();
    ts.loading = true; ts.error = '';
    var p = ts.mode === 'year' ? (session.demo ? Promise.resolve(tsDemoYear(ts.year)) : api('timesheet', { year: ts.year }))
      : (session.demo ? Promise.resolve(tsDemo(ts.month)) : api('timesheet', { month: ts.month }));
    p.then(function (r) { if (tsKey() !== key) return; ts.data = r; })
      .catch(function (e) { if (e.code === 'AUTH') { logout(e.message); return; } ts.error = e.message; ts.data = null; })
      .then(function () { ts.loading = false; if (route().page === 'timesheet') render(); });
  }
  function tsRows() {
    var ts = state.ts, d = ts.data, q = ts.q.trim().toLowerCase();
    return (d.rows || []).filter(function (r) {
      return (!ts.ship || r.shipCode === ts.ship) && (!q || String(r.fullName).toLowerCase().indexOf(q) >= 0 || String(r.crewId).toLowerCase().indexOf(q) >= 0);
    }).map(function (r) {
      var tally = {};
      if (r.months) r.months.forEach(function (mo) { Object.keys(mo).forEach(function (c) { tally[c] = (tally[c] || 0) + mo[c]; }); });
      else r.codes.forEach(function (c) { if (c) tally[c] = (tally[c] || 0) + 1; });
      return Object.assign({ tally: tally }, r);
    });
  }
  function tsCode(c) { return c ? '<b class="tc g-' + (TS_GROUP[c] || 'idle') + '">' + esc(c) + '</b>' : ''; }
  // Hai thẻ trong trang Bảng công: Chấm công và Vị trí chức vụ.
  function tsTabs(active) {
    var t = [['cong', 'Chấm công', '#/bang-cong', can('leave')], ['vi-tri', 'Vị trí chức vụ', '#/bang-cong/vi-tri', can('trips')]].filter(function (x) { return x[3]; });
    if (t.length < 2) return '';
    return '<nav class="tabs ts-tabs">' + t.map(function (x) { return '<a class="tab' + (x[0] === active ? ' active' : '') + '" href="' + x[2] + '">' + x[1] + '</a>'; }).join('') + '</nav>';
  }
  pages.timesheet = function () {
    var ts = state.ts, d = ts.data, key = tsKey();
    if (!ts.loading && tsDataKey(d) !== key && !ts.error) { loadTimesheet(); }
    var isYear = ts.mode === 'year', m = ts.month, label = isYear ? 'Năm ' + ts.year : 'Tháng ' + Number(m.slice(5, 7)) + '/' + m.slice(0, 4);
    var isNow = isYear ? ts.year === tsMonthNow().slice(0, 4) : m === tsMonthNow();
    var ships = state.ships.filter(function (s) { return s.inNhanSu; });
    var head = pageHead('Bảng công', 'Đọc trực tiếp từ hệ thống nhân sự, tính như bảng công gốc: Sửa công > Báo nghỉ đã duyệt > ngày đã chốt.',
      '', '<button type="button" class="btn primary" data-ts="export"' + (tsDataKey(d) === key && !ts.loading ? '' : ' disabled') + '>' + icon('download') + 'Xuất Excel</button>') + tsTabs('cong');
    var bar = '<div class="ts-bar"><div class="seg"><button type="button" data-ts="mode-month" class="' + (isYear ? '' : 'on') + '">Tháng</button><button type="button" data-ts="mode-year" class="' + (isYear ? 'on' : '') + '">Năm</button></div>' +
      '<div class="seg period-nav"><button type="button" data-ts="prev" aria-label="Trước">' + icon('left') + '</button>' +
      '<span class="period">' + label + '</span><button type="button" data-ts="next" aria-label="Sau">' + icon('right') + '</button></div>' +
      '<div class="ts-month">' + (isNow ? '' : '<button type="button" class="btn sm" data-ts="now">' + (isYear ? 'Về năm nay' : 'Về tháng này') + '</button>') + '</div>' +
      '<select data-ts-ship><option value="">Tất cả tàu</option>' + ships.map(function (s) { return '<option value="' + esc(s.shipCode) + '"' + (s.shipCode === ts.ship ? ' selected' : '') + '>' + esc(s.shipCode + (s.shipName && s.shipName !== s.shipCode ? ' · ' + s.shipName : '')) + '</option>'; }).join('') + '</select>' +
      '<input class="input" type="search" data-ts-q placeholder="Tìm tên thuyền viên…" value="' + esc(ts.q) + '"></div>';
    if (ts.loading || tsDataKey(d) !== key) {
      return head + '<section class="panel">' + bar + (ts.error ? '<div class="empty err-text">' + esc(ts.error) + '</div>' : '<div class="empty">Đang đọc bảng công ' + label.toLowerCase() + '…</div>') + '</section>';
    }
    if (isYear) return tsYearView(head, bar);
    var rows = tsRows(), n = d.days;
    var order = (d.codeOrder || TS_ORDER), names = Object.assign({}, TS_NAMES, d.codeNames || {});
    var used = order.filter(function (c) { return rows.some(function (r) { return r.tally[c]; }); });
    rows.forEach(function (r) { Object.keys(r.tally).forEach(function (c) { if (used.indexOf(c) < 0) used.push(c); }); });
    var notes = '';
    if (d.drafts && d.drafts.length) notes += '<div class="note warn">Ngày ' + d.drafts.join(', ') + ' chưa chốt danh sách chạy tàu nên chưa được tính công.</div>';
    var legend = used.length ? '<div class="ts-legend">' + used.map(function (c) { return '<span>' + tsCode(c) + esc(names[c] || c) + '</span>'; }).join('') + '</div>' : '';
    var totals = {}; rows.forEach(function (r) { Object.keys(r.tally).forEach(function (c) { totals[c] = (totals[c] || 0) + r.tally[c]; }); });
    var sum = '<div class="ts-sum">' + rows.length + ' người' + (used.length ? ' · ' + used.map(function (c) { return esc(c) + ': <b>' + totals[c] + '</b>'; }).join(' · ') : '') + '</div>';
    if (!rows.length) return head + '<section class="panel">' + bar + notes + '<div class="empty">Không có thuyền viên phù hợp.</div></section>';
    var days = []; for (var i = 1; i <= n; i++) days.push(i);
    var todayDay = d.today && d.today.slice(0, 7) === m ? Number(d.today.slice(8)) : 0;
    // Máy tính: bảng tháng
    var table = '<div class="ts-wrap"><table class="ts-table"><thead><tr><th class="ts-name">Thuyền viên</th>' + days.map(function (x) {
      var wd = tsWeekday(m, x);
      return '<th class="' + (wd === 0 ? 'sun' : '') + (x === todayDay ? ' today' : '') + '"><span>' + x + '</span><small>' + WD_SHORT[wd] + '</small></th>';
    }).join('') + used.map(function (c) { return '<th class="ts-total">' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.map(function (r) {
      return '<tr><th class="ts-name"><a href="#/bang-cong/' + encodeURIComponent(r.crewId) + '" data-ts-person title="Xem chi tiết công của người này">' + esc(r.fullName) + '</a><small>' + esc([r.position, r.shipCode].filter(Boolean).join(' · ')) + '</small></th>' +
        r.codes.map(function (c, k) {
          var day = k + 1, mv = r.moved && r.moved[day], ed = r.edited && r.edited.indexOf(day) >= 0, wd = tsWeekday(m, day);
          var t = [names[c] || '', mv ? 'Điều động sang tàu ' + mv : '', ed ? 'Đã sửa công' : ''].filter(Boolean).join(' · ');
          return '<td class="' + (wd === 0 ? 'sun' : '') + (ed ? ' ed' : '') + (mv ? ' mv' : '') + '"' + (t ? ' title="' + esc(day + '/' + Number(m.slice(5, 7)) + ': ' + t) + '"' : '') + '>' + tsCode(c) + '</td>';
        }).join('') + used.map(function (c) { return '<td class="ts-total">' + (r.tally[c] || '') + '</td>'; }).join('') + '</tr>';
    }).join('') + '</tbody></table></div>';
    // Điện thoại: thẻ từng người, bấm để xem lịch tháng
    var first = (tsWeekday(m, 1) + 6) % 7;
    var cards = '<div class="ts-cards">' + rows.map(function (r) {
      var open = !!ts.open[r.crewId];
      var chips = used.filter(function (c) { return r.tally[c]; }).map(function (c) { return '<span class="ts-chip">' + tsCode(c) + '<em>' + r.tally[c] + '</em></span>'; }).join('') || '<span class="sub">Chưa có công</span>';
      var grid = '';
      if (open) {
        grid = '<div class="ts-mini">' + ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(function (w) { return '<i>' + w + '</i>'; }).join('');
        for (var b = 0; b < first; b++) grid += '<span></span>';
        r.codes.forEach(function (c, k) { grid += '<span class="' + (k + 1 === todayDay ? 'today' : '') + '"><small>' + (k + 1) + '</small>' + tsCode(c) + '</span>'; });
        grid += '</div>';
      }
      return '<div class="ts-card"><button type="button" class="ts-card-head" data-ts-open="' + esc(r.crewId) + '"><div><b>' + esc(r.fullName) + '</b><small>' + esc([r.position, r.shipCode].filter(Boolean).join(' · ')) + '</small></div>' + icon(open ? 'left' : 'right') + '</button>' +
        '<div class="ts-chips">' + chips + '</div>' + grid + '<a class="ts-more" href="#/bang-cong/' + encodeURIComponent(r.crewId) + '" data-ts-person>Xem chi tiết công theo tháng / năm →</a></div>';
    }).join('') + '</div>';
    return head + '<section class="panel">' + bar + notes + sum + table + cards + legend + '</section>';
  };
  // Bảng công theo năm: tổng từng ký hiệu trong năm và chi tiết theo 12 tháng.
  function tsUsed(rows, d) {
    var order = d.codeOrder || TS_ORDER;
    var used = order.filter(function (c) { return rows.some(function (r) { return r.tally[c]; }); });
    rows.forEach(function (r) { Object.keys(r.tally).forEach(function (c) { if (used.indexOf(c) < 0) used.push(c); }); });
    return used;
  }
  function tsYearView(head, bar) {
    var ts = state.ts, d = ts.data, rows = tsRows(), used = tsUsed(rows, d), names = Object.assign({}, TS_NAMES, d.codeNames || {});
    var nowM = d.today && d.today.slice(0, 4) === d.year ? Number(d.today.slice(5, 7)) : 0;
    var notes = d.drafts ? '<div class="note warn">' + d.drafts + ' ngày trong năm chưa chốt danh sách chạy tàu nên chưa được tính công.</div>' : '';
    var legend = used.length ? '<div class="ts-legend">' + used.map(function (c) { return '<span>' + tsCode(c) + esc(names[c] || c) + '</span>'; }).join('') + '</div>' : '';
    var totals = {}; rows.forEach(function (r) { Object.keys(r.tally).forEach(function (c) { totals[c] = (totals[c] || 0) + r.tally[c]; }); });
    var sum = '<div class="ts-sum">' + rows.length + ' người · cả năm ' + esc(d.year) + (used.length ? ' · ' + used.map(function (c) { return esc(c) + ': <b>' + totals[c] + '</b>'; }).join(' · ') : '') + '</div>';
    if (!rows.length) return head + '<section class="panel">' + bar + notes + '<div class="empty">Không có thuyền viên phù hợp.</div></section>';
    function cell(mo) {
      var ks = used.filter(function (c) { return mo[c]; });
      return ks.length ? '<div class="tsy-cell">' + ks.map(function (c) { return '<span>' + tsCode(c) + '<em>' + mo[c] + '</em></span>'; }).join('') + '</div>' : '';
    }
    // Cột "Cả năm" đứng ngay sau tên để thấy tổng mà không phải cuộn ngang; 12 tháng ở sau, bấm tên tháng để mở bảng công tháng đó.
    var table = '<div class="ts-wrap"><table class="ts-table tsy-table"><thead><tr><th class="ts-name">Thuyền viên</th>' +
      used.map(function (c, i) { return '<th class="ts-total' + (i === used.length - 1 ? ' tsy-last' : '') + '" title="' + esc(names[c] || c) + ' · cả năm">' + tsCode(c) + '</th>'; }).join('') +
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (k) { return '<th class="tsy-m' + (k === nowM ? ' today' : '') + '"><button type="button" class="tsy-go" data-ts-month="' + k + '" title="Xem bảng công tháng ' + k + '">Tháng ' + k + '</button></th>'; }).join('') +
      '</tr></thead><tbody>' + rows.map(function (r) {
        return '<tr><th class="ts-name"><a href="#/bang-cong/' + encodeURIComponent(r.crewId) + '" data-ts-person title="Xem chi tiết công cả năm của người này">' + esc(r.fullName) + '</a><small>' + esc([r.position, r.shipCode].filter(Boolean).join(' · ')) + '</small></th>' +
          used.map(function (c, i) { return '<td class="ts-total' + (i === used.length - 1 ? ' tsy-last' : '') + '">' + (r.tally[c] || '') + '</td>'; }).join('') +
          r.months.map(function (mo, k) { return '<td class="tsy-m' + (k + 1 === nowM ? ' today' : '') + '">' + cell(mo) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
    var cards = '<div class="ts-cards">' + rows.map(function (r) {
      var open = !!ts.open[r.crewId];
      var chips = used.filter(function (c) { return r.tally[c]; }).map(function (c) { return '<span class="ts-chip">' + tsCode(c) + '<em>' + r.tally[c] + '</em></span>'; }).join('') || '<span class="sub">Chưa có công</span>';
      var grid = open ? '<div class="tsy-list">' + r.months.map(function (mo, k) { var c = cell(mo); return c ? '<div><b>Tháng ' + (k + 1) + '</b>' + c + '</div>' : ''; }).join('') + '</div>' : '';
      return '<div class="ts-card"><button type="button" class="ts-card-head" data-ts-open="' + esc(r.crewId) + '"><div><b>' + esc(r.fullName) + '</b><small>' + esc([r.position, r.shipCode].filter(Boolean).join(' · ')) + '</small></div>' + icon(open ? 'left' : 'right') + '</button>' +
        '<div class="ts-chips">' + chips + '</div>' + grid + '<a class="ts-more" href="#/bang-cong/' + encodeURIComponent(r.crewId) + '" data-ts-person>Xem chi tiết công cả năm →</a></div>';
    }).join('') + '</div>';
    return head + '<section class="panel">' + bar + notes + sum + table + cards + legend + '</section>';
  }
  function exportTimesheetYear() {
    var ts = state.ts, d = ts.data, rows = tsRows(), y = d.year, order = d.codeOrder || TS_ORDER, names = Object.assign({}, TS_NAMES, d.codeNames || {});
    var title = 'BẢNG CÔNG NĂM ' + y + (ts.ship ? ' · Tàu ' + ts.ship : '');
    var s1 = { name: 'Tổng hợp năm', rows: [[title], ['STT', 'Họ tên', 'Tàu', 'Chức vụ'].concat(order).concat(['Ngày ở tàu khác'])].concat(rows.map(function (r, k) {
        return [k + 1, r.fullName, r.shipCode, r.position || ''].concat(order.map(function (c) { return r.tally[c] || 0; })).concat([r.movedDays || 0]);
      })), widths: [5, 26, 8, 16].concat(order.map(function () { return 6; })).concat([12]), freeze: { rows: 2, cols: 2 }, autoFilterRow: 2,
      styles: function (r, c) { return r === 0 ? 0 : r === 1 ? 1 : c >= 4 ? 2 : 0; } };
    var det = [[title + ' · CHI TIẾT THEO THÁNG'], ['Họ tên', 'Tàu', 'Chức vụ', 'Tháng'].concat(order)];
    rows.forEach(function (r) { r.months.forEach(function (mo, k) { det.push([r.fullName, r.shipCode, r.position || '', (k + 1) + '/' + y].concat(order.map(function (c) { return mo[c] || 0; }))); }); });
    var s2 = { name: 'Theo tháng', rows: det, widths: [26, 8, 16, 9].concat(order.map(function () { return 6; })), freeze: { rows: 2, cols: 1 }, autoFilterRow: 2,
      styles: function (r, c) { return r === 0 ? 0 : r === 1 ? 1 : c >= 3 ? 2 : 0; } };
    var s3 = { name: 'Ký hiệu', rows: [['Ký hiệu', 'Ý nghĩa']].concat(order.map(function (c) { return [c, names[c] || c]; })), widths: [10, 40] };
    XLSX_LITE.download(XLSX_LITE.workbook([s1, s2, s3]), 'Bang_cong_nam_' + y + (ts.ship ? '_' + ts.ship : '') + '.xlsx');
  }
  function exportTimesheet() {
    var ts = state.ts, d = ts.data; if (!d) return;
    if (d.year && !d.month) return exportTimesheetYear();
    var rows = tsRows(), m = d.month, n = d.days, order = d.codeOrder || TS_ORDER, names = Object.assign({}, TS_NAMES, d.codeNames || {});
    var days = []; for (var i = 1; i <= n; i++) days.push(i);
    var title = 'BẢNG CÔNG THÁNG ' + Number(m.slice(5, 7)) + '/' + m.slice(0, 4);
    function sheet(name, list, sub) {
      var head = ['STT', 'Họ tên', 'Tàu', 'Chức vụ'].concat(days).concat(order.map(function (c) { return 'Tổng ' + c; })).concat(['Điều động (ngày: tàu)']);
      var wd = ['', '', '', ''].concat(days.map(function (x) { return WD_SHORT[tsWeekday(m, x)]; }));
      var body = list.map(function (r, k) {
        return [k + 1, r.fullName, r.shipCode, r.position || ''].concat(r.codes).concat(order.map(function (c) { return r.tally[c] || 0; }))
          .concat([Object.keys(r.moved || {}).map(function (x) { return x + ': ' + r.moved[x]; }).join('; ')]);
      });
      var sunCols = {}; days.forEach(function (x, k) { if (tsWeekday(m, x) === 0) sunCols[4 + k] = 1; });
      return {
        name: name, rows: [[title + (sub ? ' · ' + sub : '')], head, wd].concat(body),
        widths: [5, 26, 8, 16].concat(days.map(function () { return 4.6; })).concat(order.map(function () { return 7; })).concat([24]),
        freeze: { rows: 3, cols: 2 },
        styles: function (r, c) { if (r === 0) return 0; if (r <= 2) return sunCols[c] ? 3 : 1; return c >= 4 && c < 4 + n ? 2 : (c >= 4 + n && c < 4 + n + order.length ? 2 : 0); }
      };
    }
    var sheets = [sheet('Tổng hợp', rows, ts.ship ? 'Tàu ' + ts.ship : '')];
    var shipCodes = []; rows.forEach(function (r) { if (r.shipCode && shipCodes.indexOf(r.shipCode) < 0) shipCodes.push(r.shipCode); });
    if (shipCodes.length > 1) shipCodes.forEach(function (sc) { sheets.push(sheet('Tàu ' + sc, rows.filter(function (r) { return r.shipCode === sc; }), 'Tàu ' + sc)); });
    sheets.push({ name: 'Ký hiệu', rows: [['Ký hiệu', 'Ý nghĩa']].concat(order.map(function (c) { return [c, names[c] || c]; })), widths: [10, 40] });
    var blob = XLSX_LITE.workbook(sheets);
    XLSX_LITE.download(blob, 'Bang_cong_' + m.replace('-', '_') + (ts.ship ? '_' + ts.ship : '') + '.xlsx');
  }
  document.getElementById('view').addEventListener('click', function (e) {
    var b = e.target.closest('[data-ts]');
    if (b) {
      var a = b.getAttribute('data-ts'), ts = state.ts;
      if (a === 'export') { try { exportTimesheet(); } catch (err) { alertBox('Không xuất được file: ' + err.message); } return; }
      if (a === 'mode-month' || a === 'mode-year') {
        ts.mode = a.slice(5);
        if (ts.mode === 'year') ts.year = ts.month.slice(0, 4); else if (ts.month.slice(0, 4) !== ts.year) ts.month = ts.year === tsMonthNow().slice(0, 4) ? tsMonthNow() : ts.year + '-01';
      } else if (ts.mode === 'year') ts.year = a === 'now' ? tsMonthNow().slice(0, 4) : String(Number(ts.year) + (a === 'prev' ? -1 : 1));
      else ts.month = a === 'prev' ? tsShift(ts.month, -1) : a === 'next' ? tsShift(ts.month, 1) : tsMonthNow();
      ts.error = ''; ts.open = {}; render(); return;
    }
    var gm = e.target.closest('[data-ts-month]');
    if (gm) { var t0 = state.ts; t0.mode = 'month'; t0.month = t0.year + '-' + ('0' + gm.getAttribute('data-ts-month')).slice(-2); t0.error = ''; t0.open = {}; render(); return; }
    // Sang chi tiết một người: mở đúng kỳ đang xem (tháng hoặc năm).
    if (e.target.closest('[data-ts-person]')) { var t1 = state.ts; state.tsp.mode = t1.mode; state.tsp.year = t1.mode === 'year' ? t1.year : t1.month.slice(0, 4); state.tsp.month = t1.month; }
    var o = e.target.closest('[data-ts-open]');
    if (o) { var id = o.getAttribute('data-ts-open'); state.ts.open[id] = !state.ts.open[id]; render(); }
  });
  document.getElementById('view').addEventListener('change', function (e) {
    if (e.target.hasAttribute('data-ts-ship')) { state.ts.ship = e.target.value; render(); }
  });
  var tsTimer;
  document.getElementById('view').addEventListener('input', function (e) {
    if (!e.target.hasAttribute('data-ts-q')) return;
    state.ts.q = e.target.value; clearTimeout(tsTimer);
    tsTimer = setTimeout(function () { render(); var el = $view.querySelector('[data-ts-q]'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 250);
  });

  // ---------- Chi tiết công 1 thuyền viên (tháng / năm) ----------
  var TS_KIND = [
    ['work', 'Đi làm', ['NĐ', 'HD', 'TV', 'TN', 'H']],
    ['idle', 'Tàu đỗ / sửa chữa', ['X', 'Sc', 'LĐ', 'BA']],
    ['rest', 'Nghỉ theo quy định', ['P']],
    ['leave', 'Nghỉ phép, nghỉ bù, có lương', ['PN', 'BU', 'RC', 'TS']],
    ['sick', 'Nghỉ ốm', ['Ô']],
    ['bad', 'Không lương / không phép', ['RO', 'KP']]
  ];
  state.tsp = { crewId: '', mode: 'month', month: '', year: '', data: null, key: '', loading: false, error: '' };
  var PLAN_VI = { approved: 'Đã duyệt', submitted: 'Chờ duyệt', draft: 'Chưa gửi', returned: 'Trả lại' };
  function tspKey(t) { return t.crewId + '|' + (t.mode === 'year' ? t.year : t.month); }
  function tspDemo(t) {
    var from = t.mode === 'year' ? t.year + '-01-01' : t.month + '-01';
    var y = Number(from.slice(0, 4)), months = t.mode === 'year' ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [Number(t.month.slice(5, 7))];
    var codes = {}, edited = [], planned = [], c = state.crewMap[t.crewId] || {};
    months.forEach(function (mm) {
      var m = y + '-' + ('0' + mm).slice(-2), d = tsDemo(m), r = (d.rows || []).filter(function (x) { return x.crewId === t.crewId; })[0];
      if (r) r.codes.forEach(function (code, k) { if (code) codes[m + '-' + ('0' + (k + 1)).slice(-2)] = code; });
      [5, 6, 19].forEach(function (x, i) { planned.push({ date: m + '-' + ('0' + x).slice(-2), status: i === 2 ? 'submitted' : 'approved', shipCode: c.shipCode }); });
    });
    var to = t.mode === 'year' ? y + '-12-31' : t.month + '-' + ('0' + new Date(y, Number(t.month.slice(5, 7)), 0).getDate()).slice(-2);
    return { ok: true, crewId: t.crewId, fullName: c.fullName, shipCode: c.shipCode, position: c.position, from: from, to: to, month: t.mode === 'month' ? t.month : '', year: String(y),
      today: isoOf(new Date()), codes: codes, edited: edited, moved: {}, drafts: [], planned: planned, codeNames: TS_NAMES, codeOrder: TS_ORDER };
  }
  function loadPersonSheet() {
    var t = state.tsp, key = tspKey(t);
    t.loading = true; t.error = '';
    var p = session.demo ? Promise.resolve(tspDemo(t)) : api('personSheet', t.mode === 'year' ? { crewId: t.crewId, year: t.year } : { crewId: t.crewId, month: t.month });
    p.then(function (r) { if (tspKey(state.tsp) !== key) return; t.data = r; t.key = key; })
      .catch(function (e) { if (e.code === 'AUTH') { logout(e.message); return; } t.error = e.message; t.data = null; })
      .then(function () { t.loading = false; if (route().page === 'tsPerson') render(); });
  }
  function tspTally(codes, from, to) {
    var tally = {}; Object.keys(codes).forEach(function (iso) { if (iso >= from && iso <= to) tally[codes[iso]] = (tally[codes[iso]] || 0) + 1; });
    return tally;
  }
  function monthGrid(m, codes, extra) {
    var n = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate(), first = (tsWeekday(m, 1) + 6) % 7, today = isoOf(new Date());
    var h = '<div class="tsp-grid">' + ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(function (w, i) { return '<i' + (i === 6 ? ' class="sun"' : '') + '>' + w + '</i>'; }).join('');
    for (var b = 0; b < first; b++) h += '<span class="blank"></span>';
    for (var d = 1; d <= n; d++) {
      var iso = m + '-' + ('0' + d).slice(-2), x = extra(iso);
      h += '<span class="' + (iso === today ? 'today ' : '') + (tsWeekday(m, d) === 0 ? 'sun ' : '') + x.cls + '"' + (x.title ? ' title="' + esc(x.title) + '"' : '') + '><small>' + d + '</small>' + tsCode(codes[iso]) + (x.html || '') + '</span>';
    }
    return h + '</div>';
  }
  pages.tsPerson = function (crewId) {
    var t = state.tsp, c = state.crewMap[crewId] || {};
    if (t.crewId !== crewId) { t.crewId = crewId; t.data = null; t.key = ''; t.error = ''; }
    if (!t.month) t.month = state.ts.month || tsMonthNow();
    if (!t.year) t.year = t.month.slice(0, 4);
    if (!t.loading && t.key !== tspKey(t) && !t.error) loadPersonSheet();
    var d = t.key === tspKey(t) ? t.data : null;
    var name = (d && d.fullName) || c.fullName || crewId;
    var label = t.mode === 'year' ? 'Năm ' + t.year : 'Tháng ' + Number(t.month.slice(5, 7)) + '/' + t.month.slice(0, 4);
    var head = '<div class="crumbs"><a href="#/bang-cong">Bảng công</a> / ' + esc(name) + '</div>' +
      '<section class="panel mb"><div class="profile-head"><span class="avatar lg">' + initials(name) + '</span><div style="flex:1;min-width:200px"><h1 class="page-title">' + esc(name) + '</h1><div class="page-sub">' +
      esc([(d && d.position) || c.position, c.department].filter(Boolean).join(' · ')) + ' · ' + shipLink((d && d.shipCode) || c.shipCode) + '</div><div class="ship-flags" style="margin-top:8px">' + (c.crewId ? statusBadge(c) : '') +
      (c.phone ? ' <span class="badge muted">' + esc(c.phone) + '</span>' : '') + (c.hireDate ? ' <span class="badge muted">Vào làm ' + fmtDate(c.hireDate) + '</span>' : '') +
      '</div></div><div class="tsp-actions">' + (can('crew') && c.crewId ? '<a class="btn" href="#/thuyen-vien/' + encodeURIComponent(crewId) + '">Hồ sơ</a>' : '') + (can('trips') ? '<a class="btn" href="#/bang-cong/vi-tri/' + encodeURIComponent(crewId) + '">Vị trí chức vụ</a>' : '') +
      '<button type="button" class="btn primary" data-tsp="export"' + (d && !t.loading ? '' : ' disabled') + '>' + icon('download') + 'Xuất Excel</button></div></div></section>';
    var bar = '<div class="ts-bar"><div class="seg"><button type="button" data-tsp="mode-month" class="' + (t.mode === 'month' ? 'on' : '') + '">Tháng</button><button type="button" data-tsp="mode-year" class="' + (t.mode === 'year' ? 'on' : '') + '">Năm</button></div>' +
      '<div class="seg period-nav"><button type="button" data-tsp="prev" aria-label="Trước">' + icon('left') + '</button><span class="period">' + label + '</span><button type="button" data-tsp="next" aria-label="Sau">' + icon('right') + '</button></div>' +
      '<div class="ts-month">' + ((t.mode === 'year' ? t.year === tsMonthNow().slice(0, 4) : t.month === tsMonthNow()) ? '' : '<button type="button" class="btn sm" data-tsp="now">' + (t.mode === 'year' ? 'Về năm nay' : 'Về tháng này') + '</button>') + '</div></div>';
    if (!d) return head + '<section class="panel">' + bar + (t.error ? '<div class="empty err-text">' + esc(t.error) + '</div>' : '<div class="empty">Đang đọc công ' + label.toLowerCase() + '…</div>') + '</section>';
    var names = Object.assign({}, TS_NAMES, d.codeNames || {}), order = d.codeOrder || TS_ORDER;
    var tally = tspTally(d.codes, d.from, d.to), total = Object.keys(tally).reduce(function (a, k) { return a + tally[k]; }, 0);
    var planMap = {}; d.planned.forEach(function (x) { planMap[x.date] = x; });
    // 1. Tổng công
    var kinds = TS_KIND.map(function (k) { var v = k[2].reduce(function (a, c2) { return a + (tally[c2] || 0); }, 0); return { key: k[0], label: k[1], v: v, codes: k[2] }; });
    var sumHtml = '<div class="tsp-kpis">' + kinds.map(function (k) {
      return '<div class="tsp-kpi g-' + k.key + '"><b>' + k.v + '</b><span>' + k.label + '</span><small>' + k.codes.filter(function (c2) { return tally[c2]; }).map(function (c2) { return c2 + ': ' + tally[c2]; }).join(' · ') + '</small></div>';
    }).join('') + '</div>' +
      '<div class="tsp-codes">' + order.filter(function (c2) { return tally[c2]; }).concat(Object.keys(tally).filter(function (c2) { return order.indexOf(c2) < 0; })).map(function (c2) {
        return '<span class="ts-chip">' + tsCode(c2) + '<em>' + tally[c2] + '</em><i>' + esc(names[c2] || c2) + '</i></span>';
      }).join('') + '</div><div class="sub" style="margin-top:8px">' + total + ' ngày có mã công' + (d.drafts && d.drafts.length ? ' · ' + d.drafts.length + ' ngày chưa chốt chưa được tính' : '') + '</div>';
    // 2. Bảng công chi tiết
    var detail;
    var mark = function (iso) {
      var pl = planMap[iso], cls = '', title = [];
      if (d.codes[iso]) title.push(names[d.codes[iso]] || d.codes[iso]);
      if (pl) { cls += 'planned '; title.push('Dự kiến nghỉ (' + (PLAN_VI[pl.status] || pl.status) + ')'); }
      if (d.edited.indexOf(iso) >= 0) { cls += 'ed '; title.push('Đã sửa công'); }
      if (d.moved[iso]) title.push('Điều động sang tàu ' + d.moved[iso]);
      return { cls: cls, title: title.join(' · ') };
    };
    if (t.mode === 'month') {
      detail = monthGrid(t.month, d.codes, mark);
    } else {
      var used = order.filter(function (c2) { return tally[c2]; });
      var rowsH = [];
      for (var mm = 1; mm <= 12; mm++) {
        var m = t.year + '-' + ('0' + mm).slice(-2), n = new Date(Number(t.year), mm, 0).getDate();
        var mt = tspTally(d.codes, m + '-01', m + '-31'), cells = '';
        for (var dd = 1; dd <= 31; dd++) {
          var iso = m + '-' + ('0' + dd).slice(-2);
          if (dd > n) { cells += '<td class="na"></td>'; continue; }
          var x = mark(iso);
          cells += '<td class="' + (tsWeekday(m, dd) === 0 ? 'sun ' : '') + x.cls + '"' + (x.title ? ' title="' + esc(dd + '/' + mm + ': ' + x.title) + '"' : '') + '>' + tsCode(d.codes[iso]) + '</td>';
        }
        rowsH.push('<tr><th class="ts-name"><button type="button" class="link-btn" data-tsp-month="' + m + '">Tháng ' + mm + '</button></th>' + cells + used.map(function (c2) { return '<td class="ts-total">' + (mt[c2] || '') + '</td>'; }).join('') + '</tr>');
      }
      var days = []; for (var i2 = 1; i2 <= 31; i2++) days.push(i2);
      detail = '<div class="ts-wrap tsp-year"><table class="ts-table"><thead><tr><th class="ts-name">Tháng</th>' + days.map(function (x) { return '<th><span>' + x + '</span></th>'; }).join('') +
        used.map(function (c2) { return '<th class="ts-total">' + esc(c2) + '</th>'; }).join('') + '</tr></thead><tbody>' + rowsH.join('') + '</tbody></table></div>' +
        // Điện thoại: 12 thẻ tháng
        '<div class="tsp-months">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (mm2) {
          var m2 = t.year + '-' + ('0' + mm2).slice(-2), mt2 = tspTally(d.codes, m2 + '-01', m2 + '-31');
          var chips = order.filter(function (c2) { return mt2[c2]; }).map(function (c2) { return '<span class="ts-chip">' + tsCode(c2) + '<em>' + mt2[c2] + '</em></span>'; }).join('') || '<span class="sub">Chưa có công</span>';
          return '<button type="button" class="tsp-month" data-tsp-month="' + m2 + '"><b>Tháng ' + mm2 + '</b><div class="ts-chips">' + chips + '</div></button>';
        }).join('') + '</div>';
    }
    // 3. Lịch nghỉ dự kiến
    var plan;
    if (!d.planned.length) plan = '<div class="empty">Không có lịch nghỉ dự kiến trong ' + label.toLowerCase() + '.</div>';
    else {
      var byMonth = {}; d.planned.forEach(function (x) { (byMonth[x.date.slice(0, 7)] = byMonth[x.date.slice(0, 7)] || []).push(x); });
      plan = '<div class="tsp-plan">' + Object.keys(byMonth).sort().map(function (m3) {
        var list = byMonth[m3], st = list[0].status, actual = list.filter(function (x) { var c3 = d.codes[x.date]; return c3 && c3 !== 'NĐ' && c3 !== 'HD' && c3 !== 'TV' && c3 !== 'TN' && c3 !== 'H'; }).length;
        return '<div class="tsp-plan-row"><div><b>Tháng ' + Number(m3.slice(5, 7)) + '/' + m3.slice(0, 4) + '</b> <span class="badge ' + (st === 'approved' ? 'ok' : st === 'submitted' ? 'warn' : 'muted') + '">' + esc(PLAN_VI[st] || st) + '</span>' +
          '<div class="sub">' + list.length + ' ngày dự kiến · ' + actual + ' ngày thực tế không đi làm</div></div><div class="tsp-days">' + list.map(function (x) {
            var c3 = d.codes[x.date];
            return '<span class="tsp-day" title="' + esc(fmtDate(x.date) + (c3 ? ' · thực tế: ' + (names[c3] || c3) : ' · chưa có công')) + '"><b>' + Number(x.date.slice(8)) + '</b>' + (c3 ? tsCode(c3) : '<i>—</i>') + '</span>';
          }).join('') + '</div></div>';
      }).join('') + '</div>';
    }
    var cmp = tspCompare(d, t);
    var legend = '<div class="ts-legend"><span><i class="lg-plan"></i>Ngày có trong lịch nghỉ dự kiến</span><span><i class="lg-ed"></i>Đã sửa công</span></div>';
    return head + '<section class="panel mb">' + bar + '<div class="panel-body">' + sumHtml + '</div></section>' +
      panel('Bảng công chi tiết · ' + label, detail + legend, { flush: true, cls: 'mb' }) +
      panel('So sánh nghỉ thực tế và nghỉ đăng ký · ' + label, cmp.html, { flush: true, cls: 'mb' }) +
      panel('Lịch nghỉ dự kiến · ' + label, plan, { flush: true });
  };
  // Nghỉ thực tế = ngày có mã nghỉ trên bảng công; nghỉ đăng ký = ngày trong Lịch nghỉ dự kiến (trừ bản chưa gửi).
  var LEAVE_CODES = ['P', 'PN', 'Ô', 'RO', 'RC', 'TS', 'BU', 'KP'];
  function tspCompareData(d) {
    var plan = {}; d.planned.forEach(function (x) { if (x.status !== 'draft') plan[x.date] = x; });
    var actual = {}; Object.keys(d.codes).forEach(function (iso) { if (iso >= d.from && iso <= d.to && LEAVE_CODES.indexOf(d.codes[iso]) >= 0) actual[iso] = d.codes[iso]; });
    var match = [], planOnly = [], actualOnly = [];
    Object.keys(plan).forEach(function (iso) { if (actual[iso]) match.push(iso); else planOnly.push(iso); });
    Object.keys(actual).forEach(function (iso) { if (!plan[iso]) actualOnly.push(iso); });
    [match, planOnly, actualOnly].forEach(function (a) { a.sort(); });
    return { plan: plan, actual: actual, match: match, planOnly: planOnly, actualOnly: actualOnly };
  }
  function tspCompare(d, t) {
    var c = tspCompareData(d), names = Object.assign({}, TS_NAMES, d.codeNames || {}), today = d.today || isoOf(new Date());
    var nPlan = Object.keys(c.plan).length, nAct = Object.keys(c.actual).length, diff = c.planOnly.length + c.actualOnly.length;
    var future = c.planOnly.filter(function (iso) { return iso > today; }).length;
    var kpis = '<div class="tsp-kpis cmp">' +
      '<div class="tsp-kpi"><b>' + nPlan + '</b><span>Ngày nghỉ đăng ký</span><small>Lịch nghỉ dự kiến (đã gửi / đã duyệt)</small></div>' +
      '<div class="tsp-kpi"><b>' + nAct + '</b><span>Ngày nghỉ thực tế</span><small>Mã ' + LEAVE_CODES.join(', ') + '</small></div>' +
      '<div class="tsp-kpi g-leave"><b>' + c.match.length + '</b><span>Khớp nhau</span><small>Đăng ký và nghỉ thật</small></div>' +
      '<div class="tsp-kpi ' + (diff ? 'g-bad' : 'g-leave') + '"><b>' + diff + '</b><span>Ngày lệch nhau</span><small>' + c.planOnly.length + ' đăng ký nhưng không nghỉ · ' + c.actualOnly.length + ' nghỉ ngoài đăng ký</small></div></div>' +
      (future ? '<div class="sub" style="margin-top:8px">Trong ' + c.planOnly.length + ' ngày đăng ký nhưng không nghỉ có ' + future + ' ngày chưa tới.</div>' : '');
    function chips(list, withCode) {
      if (!list.length) return '<span class="sub">Không có</span>';
      return list.map(function (iso) {
        var code = d.codes[iso];
        return '<span class="tsp-day' + (iso > today ? ' future' : '') + '" title="' + esc(fmtDate(iso) + (code ? ' · thực tế: ' + (names[code] || code) : ' · chưa có công')) + '"><b>' + Number(iso.slice(8)) + '/' + Number(iso.slice(5, 7)) + '</b>' + (withCode !== false ? (code ? tsCode(code) : '<i>' + (iso > today ? 'chưa tới' : '—') + '</i>') : '') + '</span>';
      }).join('');
    }
    var lists = '<div class="cmp-lists">' +
      '<div class="cmp-row"><div class="cmp-h"><b>Đăng ký nghỉ nhưng thực tế không nghỉ</b><span class="badge ' + (c.planOnly.length ? 'warn' : 'muted') + '">' + c.planOnly.length + ' ngày</span></div><div class="tsp-days">' + chips(c.planOnly) + '</div></div>' +
      '<div class="cmp-row"><div class="cmp-h"><b>Nghỉ thực tế nhưng không đăng ký</b><span class="badge ' + (c.actualOnly.length ? 'danger' : 'muted') + '">' + c.actualOnly.length + ' ngày</span></div><div class="tsp-days">' + chips(c.actualOnly) + '</div></div>' +
      '<div class="cmp-row"><div class="cmp-h"><b>Khớp: đăng ký và nghỉ thật</b><span class="badge ' + (c.match.length ? 'ok' : 'muted') + '">' + c.match.length + ' ngày</span></div><div class="tsp-days">' + chips(c.match) + '</div></div></div>';
    var byMonth = '';
    if (t.mode === 'year') {
      var rows = [];
      for (var mm = 1; mm <= 12; mm++) {
        var m = d.from.slice(0, 4) + '-' + ('0' + mm).slice(-2), f = function (a) { return a.filter(function (iso) { return iso.slice(0, 7) === m; }).length; };
        var p = Object.keys(c.plan).filter(function (iso) { return iso.slice(0, 7) === m; }).length, a = Object.keys(c.actual).filter(function (iso) { return iso.slice(0, 7) === m; }).length;
        var po = f(c.planOnly), ao = f(c.actualOnly);
        rows.push({ cells: ['<button type="button" class="link-btn" data-tsp-month="' + m + '">Tháng ' + mm + '</button>', { html: p, cls: 'num' }, { html: a, cls: 'num' }, { html: f(c.match), cls: 'num' }, { html: po || '', cls: 'num' }, { html: ao || '', cls: 'num' },
          { html: po + ao ? '<span class="badge danger">' + (po + ao) + '</span>' : '<span class="badge ok">0</span>', cls: 'num' }] });
      }
      byMonth = '<div class="cmp-table">' + table(['Tháng', { label: 'Đăng ký', cls: 'num' }, { label: 'Thực tế', cls: 'num' }, { label: 'Khớp', cls: 'num' }, { label: 'ĐK không nghỉ', cls: 'num' }, { label: 'Nghỉ ngoài ĐK', cls: 'num' }, { label: 'Lệch', cls: 'num' }], rows) + '</div>';
    }
    return { data: c, html: '<div class="panel-body">' + kpis + '</div>' + byMonth + lists };
  }
  function exportPersonSheet() {
    var t = state.tsp, d = t.data; if (!d) return;
    var names = Object.assign({}, TS_NAMES, d.codeNames || {}), order = d.codeOrder || TS_ORDER;
    var y = d.from.slice(0, 4), months = t.mode === 'year' ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [Number(d.from.slice(5, 7))];
    var days = []; for (var i = 1; i <= 31; i++) days.push(i);
    var label = t.mode === 'year' ? 'NĂM ' + y : 'THÁNG ' + Number(d.from.slice(5, 7)) + '/' + y;
    var info = [['BẢNG CÔNG ' + label], ['Họ tên', d.fullName], ['Mã', d.crewId], ['Tàu', d.shipCode], ['Chức vụ', d.position || '']];
    var head = ['Tháng'].concat(days).concat(order.map(function (c) { return 'Tổng ' + c; }));
    var body = months.map(function (mm) {
      var m = y + '-' + ('0' + mm).slice(-2), n = new Date(Number(y), mm, 0).getDate(), mt = tspTally(d.codes, m + '-01', m + '-31');
      return ['Tháng ' + mm].concat(days.map(function (x) { return x > n ? '' : (d.codes[m + '-' + ('0' + x).slice(-2)] || ''); })).concat(order.map(function (c) { return mt[c] || 0; }));
    });
    var tally = tspTally(d.codes, d.from, d.to);
    var start = info.length + 1;
    var s1 = { name: 'Bảng công', rows: info.concat([[]], [head], body), widths: [14].concat(days.map(function () { return 4.6; })).concat(order.map(function () { return 7; })),
      freeze: { rows: start + 1, cols: 1 }, styles: function (r, c) { if (r === start) return 1; if (r > start && c > 0) return 2; return r >= 1 && r < start - 1 && c === 0 ? 1 : 0; } };
    var s2 = { name: 'Tổng công', rows: [['Mã', 'Ý nghĩa', 'Số ngày']].concat(order.filter(function (c) { return tally[c]; }).map(function (c) { return [c, names[c] || c, tally[c]]; }))
      .concat([[]]).concat(TS_KIND.map(function (k) { return [k[1], k[2].join(', '), k[2].reduce(function (a, c) { return a + (tally[c] || 0); }, 0)]; })), widths: [28, 34, 10] };
    var s3 = { name: 'Lịch nghỉ dự kiến', rows: [['Ngày', 'Thứ', 'Trạng thái lịch', 'Công thực tế']].concat(d.planned.map(function (x) {
      return [fmtDate(x.date), WD_SHORT[new Date(x.date + 'T00:00:00').getDay()], PLAN_VI[x.status] || x.status, d.codes[x.date] ? d.codes[x.date] + ' – ' + (names[d.codes[x.date]] || '') : ''];
    })), widths: [14, 8, 18, 34] };
    var fname = String(d.fullName || d.crewId).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^A-Za-z0-9]+/g, '_');
    var c = tspCompareData(d), allDays = Object.keys(c.plan).concat(Object.keys(c.actual).filter(function (iso) { return !c.plan[iso]; })).sort();
    var s4 = { name: 'So sánh nghỉ', rows: [['Ngày nghỉ đăng ký', Object.keys(c.plan).length], ['Ngày nghỉ thực tế', Object.keys(c.actual).length], ['Khớp', c.match.length],
      ['Đăng ký nhưng không nghỉ', c.planOnly.length], ['Nghỉ ngoài đăng ký', c.actualOnly.length], ['Tổng ngày lệch', c.planOnly.length + c.actualOnly.length], [],
      ['Ngày', 'Đăng ký', 'Công thực tế', 'Kết quả']].concat(allDays.map(function (iso) {
        var code = d.codes[iso], res = c.plan[iso] && c.actual[iso] ? 'Khớp' : c.plan[iso] ? 'Đăng ký nhưng không nghỉ' : 'Nghỉ ngoài đăng ký';
        return [fmtDate(iso), c.plan[iso] ? (PLAN_VI[c.plan[iso].status] || c.plan[iso].status) : '', code ? code + ' – ' + (names[code] || '') : '', res];
      })), widths: [26, 14, 34, 26], styles: function (r) { return r === 7 ? 1 : 0; } };
    XLSX_LITE.download(XLSX_LITE.workbook([s1, s2, s4, s3]), 'Bang_cong_' + fname + '_' + (t.mode === 'year' ? y : d.from.slice(0, 7).replace('-', '_')) + '.xlsx');
  }
  document.getElementById('view').addEventListener('click', function (e) {
    var mb = e.target.closest('[data-tsp-month]');
    if (mb) { state.tsp.mode = 'month'; state.tsp.month = mb.getAttribute('data-tsp-month'); state.tsp.error = ''; render(); window.scrollTo(0, 0); return; }
    var b = e.target.closest('[data-tsp]'); if (!b) return;
    var t = state.tsp, a = b.getAttribute('data-tsp');
    if (a === 'export') { try { exportPersonSheet(); } catch (err) { alertBox('Không xuất được file: ' + err.message); } return; }
    if (a === 'mode-month') { t.mode = 'month'; if (t.month.slice(0, 4) !== t.year) t.month = t.year + (t.year === tsMonthNow().slice(0, 4) ? tsMonthNow().slice(4) : '-01'); }
    else if (a === 'mode-year') { t.mode = 'year'; t.year = t.month.slice(0, 4); }
    else if (t.mode === 'year') t.year = a === 'now' ? tsMonthNow().slice(0, 4) : String(Number(t.year) + (a === 'prev' ? -1 : 1));
    else t.month = a === 'now' ? tsMonthNow() : tsShift(t.month, a === 'prev' ? -1 : 1);
    t.error = ''; render();
  });


  // =====================================================================
  //  VỊ TRÍ CHỨC VỤ (chức danh thực tế từng ngày trên danh sách chạy tàu đã chốt)
  // =====================================================================
  var ROLE_LIST = ['Thuyền trưởng', 'Thuyền phó', 'Máy trưởng', 'Máy phó', 'Thủy thủ', 'Thợ máy', 'Phục vụ'];
  var ROLE_SHORT = { 'thuyền trưởng': 'TT', 'thuyền phó': 'TP', 'máy trưởng': 'MT', 'máy phó': 'MP', 'thủy thủ': 'TTh', 'thuỷ thủ': 'TTh', 'thợ máy': 'TM', 'phục vụ': 'PV', 'bếp trưởng': 'BT', 'bếp phó': 'BP', 'bar trưởng': 'BaT', 'bar phó': 'BaP' };
  var ROLE_TONE = { TT: 'r1', TP: 'r2', MT: 'r3', MP: 'r4', TTh: 'r5', TM: 'r6', PV: 'r7' };
  function roleKey(r) { return String(r || '').trim().toLowerCase(); }
  function roleShort(r) { var k = roleKey(r); return ROLE_SHORT[k] || (r ? String(r).split(/\s+/).map(function (w) { return w.charAt(0).toUpperCase(); }).join('').slice(0, 3) : '?'); }
  function roleLabel(r) { var k = roleKey(r); for (var i = 0; i < ROLE_LIST.length; i++) if (roleKey(ROLE_LIST[i]) === k) return ROLE_LIST[i]; return r || 'Không ghi chức danh'; }
  function roleChip(r, boat, home) { var sh = roleShort(r); return '<b class="rc ' + (ROLE_TONE[sh] || 'r0') + '" title="' + esc(roleLabel(r) + (boat ? ' · tàu ' + boat : '')) + '">' + esc(sh) + (boat && home && boat !== home ? '<sup>' + esc(boat) + '</sup>' : '') + '</b>'; }
  function sameRole(a, b) { return roleKey(a) === roleKey(b); }
  state.rs = { mode: 'month', month: tsMonthNow(), year: tsMonthNow().slice(0, 4), ship: '', q: '', cache: {}, loading: {}, error: {} };
  function rsKey(crewId) { var t = state.rs; return (crewId || '*') + '|' + (t.mode === 'year' ? t.year : t.month); }
  function rsDemo(crewId) {
    var t = state.rs, y = t.mode === 'year' ? t.year : t.month.slice(0, 4), months = t.mode === 'year' ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [Number(t.month.slice(5, 7))];
    var rows = state.crew.filter(isActive).map(function (c, ci) { return [c, ci]; }).filter(function (x) { return !crewId || x[0].crewId === crewId; }).map(function (x) {
      var c = x[0], ci = x[1];
      var days = {};
      months.forEach(function (mm) {
        var m = y + '-' + ('0' + mm).slice(-2), d = tsDemo(m), r = (d.rows || []).filter(function (x) { return x.crewId === c.crewId; })[0];
        if (r) r.codes.forEach(function (code, k) {
          if (code !== 'NĐ' && code !== 'HD') return;
          var role = c.position, boat = c.shipCode;
          if (ci === 3 && (k % 9 === 0)) role = 'Thợ máy';
          if (ci === 1 && mm % 4 === 0 && k < 6) { role = 'Thuyền trưởng'; boat = 'TB'; }
          days[m + '-' + ('0' + (k + 1)).slice(-2)] = [role, boat];
        });
      });
      return { crewId: c.crewId, fullName: c.fullName, shipCode: c.shipCode, primaryRole: c.position, concurrentRoles: c.concurrentRoles || [], employmentStatus: 'working', days: days };
    });
    var from = t.mode === 'year' ? y + '-01-01' : t.month + '-01';
    return { ok: true, from: from, to: t.mode === 'year' ? y + '-12-31' : t.month + '-31', month: t.mode === 'month' ? t.month : '', year: y, today: isoOf(new Date()), drafts: 0, rows: rows };
  }
  function rsLoad(crewId) {
    var t = state.rs, key = rsKey(crewId);
    if (t.cache[key] || t.loading[key] || t.error[key]) return;
    t.loading[key] = true;
    var req = t.mode === 'year' ? { year: t.year } : { month: t.month }; if (crewId) req.crewId = crewId;
    (session.demo ? Promise.resolve(rsDemo(crewId)) : api('roleStats', req))
      .then(function (r) { t.cache[key] = r; })
      .catch(function (e) { if (e.code === 'AUTH') { logout(e.message); return; } t.error[key] = e.message; })
      .then(function () { delete t.loading[key]; var pg = route().page; if (pg === 'roles' || pg === 'rolePerson') render(); });
  }
  function rsSummary(r) {
    var by = {}, other = 0, moved = 0, total = 0;
    Object.keys(r.days).forEach(function (iso) {
      var x = r.days[iso], k = roleLabel(x[0]); by[k] = (by[k] || 0) + 1; total++;
      if (r.primaryRole && !sameRole(x[0], r.primaryRole)) other++;
      if (r.shipCode && x[1] && x[1] !== r.shipCode) moved++;
    });
    return { by: by, other: other, moved: moved, total: total };
  }
  // Giai đoạn: các ngày đi tàu liên tiếp cùng chức danh và cùng tàu (ngày nghỉ xen giữa không cắt giai đoạn).
  function rsRuns(r) {
    var runs = [], cur = null;
    Object.keys(r.days).sort().forEach(function (iso) {
      var x = r.days[iso];
      if (cur && sameRole(cur.role, x[0]) && cur.boat === x[1]) { cur.to = iso; cur.n++; }
      else { cur = { role: roleLabel(x[0]), boat: x[1], from: iso, to: iso, n: 1 }; runs.push(cur); }
    });
    return runs;
  }
  function rsBar(t, kind) {
    var label = t.mode === 'year' ? 'Năm ' + t.year : 'Tháng ' + Number(t.month.slice(5, 7)) + '/' + t.month.slice(0, 4);
    var isNow = t.mode === 'year' ? t.year === tsMonthNow().slice(0, 4) : t.month === tsMonthNow();
    return { label: label, html: '<div class="seg"><button type="button" data-rs="mode-month" class="' + (t.mode === 'month' ? 'on' : '') + '">Tháng</button><button type="button" data-rs="mode-year" class="' + (t.mode === 'year' ? 'on' : '') + '">Năm</button></div>' +
      '<div class="seg period-nav"><button type="button" data-rs="prev" aria-label="Trước">' + icon('left') + '</button><span class="period">' + label + '</span><button type="button" data-rs="next" aria-label="Sau">' + icon('right') + '</button></div>' +
      '<div class="ts-month">' + (isNow ? '' : '<button type="button" class="btn sm" data-rs="now">' + (t.mode === 'year' ? 'Về năm nay' : 'Về tháng này') + '</button>') + '</div>' };
  }
  pages.roles = function () {
    var t = state.rs, key = rsKey(''), d = t.cache[key];
    rsLoad('');
    var b = rsBar(t);
    var ships = state.ships.filter(function (x) { return x.inNhanSu; });
    var head = pageHead('Bảng công', 'Vị trí chức vụ: chức danh thực tế từng ngày, lấy từ danh sách chạy tàu đã chốt, so với chức danh chính trong danh bạ.', '',
      '<button type="button" class="btn primary" data-rs="export"' + (d ? '' : ' disabled') + '>' + icon('download') + 'Xuất Excel</button>') + tsTabs('vi-tri');
    var bar = '<div class="ts-bar">' + b.html +
      '<select data-rs-ship><option value="">Tất cả tàu</option>' + ships.map(function (x) { return '<option value="' + esc(x.shipCode) + '"' + (x.shipCode === t.ship ? ' selected' : '') + '>' + esc(x.shipCode + (x.shipName && x.shipName !== x.shipCode ? ' · ' + x.shipName : '')) + '</option>'; }).join('') + '</select>' +
      '<input class="input" type="search" data-rs-q placeholder="Tìm tên…" value="' + esc(t.q) + '"></div>';
    if (!d) return head + '<section class="panel">' + bar + (t.error[key] ? '<div class="empty err-text">' + esc(t.error[key]) + '</div>' : '<div class="empty">Đang đọc vị trí chức vụ ' + b.label.toLowerCase() + '…</div>') + '</section>';
    var rows = rsFilter(d.rows);
    var usedRoles = []; rows.forEach(function (r) { Object.keys(r.days).forEach(function (iso) { var k = roleLabel(r.days[iso][0]); if (usedRoles.indexOf(k) < 0) usedRoles.push(k); }); });
    usedRoles.sort(function (a, c) { var ia = ROLE_LIST.indexOf(a), ic = ROLE_LIST.indexOf(c); return (ia < 0 ? 99 : ia) - (ic < 0 ? 99 : ic); });
    var totals = { other: 0, moved: 0, people: 0 };
    var trows = rows.map(function (r) {
      var sm = rsSummary(r); if (sm.other) totals.people++; totals.other += sm.other; totals.moved += sm.moved;
      return { href: '#/bang-cong/vi-tri/' + encodeURIComponent(r.crewId), cells: ['<b>' + esc(r.fullName) + '</b><div class="sub">' + esc(r.primaryRole || 'Chưa ghi chức danh') + (r.concurrentRoles && r.concurrentRoles.length ? ' · kiêm ' + esc(r.concurrentRoles.join(', ')) : '') + '</div>', esc(r.shipCode || '—')]
        .concat(usedRoles.map(function (k) { var v = sm.by[k] || 0; return { html: v ? '<span class="rc-n">' + roleChip(k) + v + '</span>' : '', v: v, cls: 'num' }; }))
        .concat([{ html: '<b>' + sm.total + '</b>', v: sm.total, cls: 'num' }, { html: sm.other ? '<span class="badge warn">' + sm.other + '</span>' : '', v: sm.other, cls: 'num' }, { html: sm.moved ? '<span class="badge info">' + sm.moved + '</span>' : '', v: sm.moved, cls: 'num' }]) };
    });
    var sum = '<div class="ts-sum">' + rows.length + ' người · ' + totals.people + ' người có ngày làm khác chức danh chính (' + totals.other + ' ngày) · ' + totals.moved + ' ngày làm ở tàu khác' + (d.drafts ? ' · ' + d.drafts + ' ngày chưa chốt chưa được tính' : '') + '</div>';
    var legend = '<div class="ts-legend">' + ROLE_LIST.map(function (k) { return '<span>' + roleChip(k) + esc(k) + '</span>'; }).join('') + '</div>';
    return head + '<section class="panel">' + bar + sum + table(['Thuyền viên', 'Tàu'].concat(usedRoles.map(function (k) { return { label: k, cls: 'num' }; }))
      .concat([{ label: 'Tổng ngày', cls: 'num' }, { label: 'Khác chức danh chính', cls: 'num' }, { label: 'Ở tàu khác', cls: 'num' }]), trows, 'Không có thuyền viên phù hợp.') + legend + '</section>';
  };
  function rsFilter(list) {
    var t = state.rs, q = t.q.trim().toLowerCase();
    return (list || []).filter(function (r) { return (!t.ship || r.shipCode === t.ship) && (!q || String(r.fullName).toLowerCase().indexOf(q) >= 0); })
      .sort(function (a, b) { return String(a.shipCode).localeCompare(String(b.shipCode)) || ((ROLE_LIST.indexOf(a.primaryRole) + 100) % 100) - ((ROLE_LIST.indexOf(b.primaryRole) + 100) % 100) || String(a.fullName).localeCompare(String(b.fullName), 'vi'); });
  }
  pages.rolePerson = function (crewId) {
    var t = state.rs, key = rsKey(crewId), d = t.cache[key], c = state.crewMap[crewId] || {};
    rsLoad(crewId);
    var b = rsBar(t), r = d && d.rows[0], name = (r && r.fullName) || c.fullName || crewId;
    var head = '<div class="crumbs"><a href="#/bang-cong">Bảng công</a> / <a href="#/bang-cong/vi-tri">Vị trí chức vụ</a> / ' + esc(name) + '</div>' +
      '<section class="panel mb"><div class="profile-head"><span class="avatar lg">' + initials(name) + '</span><div style="flex:1;min-width:200px"><h1 class="page-title">' + esc(name) + '</h1><div class="page-sub">Chức danh chính: <b>' +
      esc((r && r.primaryRole) || c.position || 'Chưa ghi') + '</b>' + (r && r.concurrentRoles && r.concurrentRoles.length ? ' · Kiêm nhiệm: ' + esc(r.concurrentRoles.join(', ')) : '') + ' · ' + shipLink((r && r.shipCode) || c.shipCode) + '</div></div>' +
      '<div class="tsp-actions">' + (can('leave') ? '<a class="btn" href="#/bang-cong/' + encodeURIComponent(crewId) + '">Chấm công</a>' : '') +
      '<button type="button" class="btn primary" data-rs="export-person" data-id="' + esc(crewId) + '"' + (r ? '' : ' disabled') + '>' + icon('download') + 'Xuất Excel</button></div></div></section>';
    var bar = '<section class="panel mb"><div class="ts-bar">' + b.html + '</div>';
    if (!d) return head + bar + (t.error[key] ? '<div class="empty err-text">' + esc(t.error[key]) + '</div>' : '<div class="empty">Đang đọc…</div>') + '</section>';
    if (!r) return head + bar + '<div class="empty">Không có dữ liệu.</div></section>';
    var sm = rsSummary(r), runs = rsRuns(r);
    var kpis = '<div class="panel-body"><div class="tsp-kpis">' +
      '<div class="tsp-kpi"><b>' + sm.total + '</b><span>Ngày đi tàu</span><small>Theo danh sách đã chốt</small></div>' +
      Object.keys(sm.by).sort(function (a, x) { return sm.by[x] - sm.by[a]; }).map(function (k) { return '<div class="tsp-kpi"><b>' + sm.by[k] + '</b><span>' + roleChip(k) + ' ' + esc(k) + '</span><small>' + (sameRole(k, r.primaryRole) ? 'Chức danh chính' : 'Khác chức danh chính') + '</small></div>'; }).join('') +
      '<div class="tsp-kpi ' + (sm.other ? 'g-rest' : '') + '"><b>' + sm.other + '</b><span>Ngày làm khác chức danh chính</span><small></small></div>' +
      '<div class="tsp-kpi"><b>' + sm.moved + '</b><span>Ngày làm ở tàu khác</span><small></small></div></div>' + (d.drafts ? '<div class="sub" style="margin-top:8px">' + d.drafts + ' ngày chưa chốt danh sách nên chưa được tính.</div>' : '') + '</div></section>';
    var detail;
    var mark = function (iso) { var x = r.days[iso]; if (!x) return { cls: '', title: '', html: '' }; var off = r.primaryRole && !sameRole(x[0], r.primaryRole);
      return { cls: off ? 'off ' : '', title: roleLabel(x[0]) + ' · tàu ' + x[1] + (off ? ' · khác chức danh chính' : ''), html: roleChip(x[0], x[1], r.shipCode) }; };
    if (t.mode === 'month') detail = monthGrid(t.month, {}, mark);
    else {
      var days = []; for (var i = 1; i <= 31; i++) days.push(i);
      var rowsH = [];
      for (var mm = 1; mm <= 12; mm++) {
        var m = t.year + '-' + ('0' + mm).slice(-2), n = new Date(Number(t.year), mm, 0).getDate(), cnt = 0, cells = '';
        days.forEach(function (dd) {
          if (dd > n) { cells += '<td class="na"></td>'; return; }
          var iso = m + '-' + ('0' + dd).slice(-2), x = mark(iso); if (r.days[iso]) cnt++;
          cells += '<td class="' + x.cls + (tsWeekday(m, dd) === 0 ? 'sun' : '') + '"' + (x.title ? ' title="' + esc(dd + '/' + mm + ': ' + x.title) + '"' : '') + '>' + x.html + '</td>';
        });
        rowsH.push('<tr><th class="ts-name"><button type="button" class="link-btn" data-rs-month="' + m + '">Tháng ' + mm + '</button></th>' + cells + '<td class="ts-total">' + (cnt || '') + '</td></tr>');
      }
      detail = '<div class="ts-wrap tsp-year"><table class="ts-table"><thead><tr><th class="ts-name">Tháng</th>' + days.map(function (x) { return '<th><span>' + x + '</span></th>'; }).join('') + '<th class="ts-total">Ngày</th></tr></thead><tbody>' + rowsH.join('') + '</tbody></table></div>' +
        '<div class="tsp-months">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (mm2) {
          var m2 = t.year + '-' + ('0' + mm2).slice(-2), by = {};
          Object.keys(r.days).forEach(function (iso) { if (iso.slice(0, 7) === m2) { var k = roleLabel(r.days[iso][0]); by[k] = (by[k] || 0) + 1; } });
          var chips = Object.keys(by).map(function (k) { return '<span class="ts-chip">' + roleChip(k) + '<em>' + by[k] + '</em></span>'; }).join('') || '<span class="sub">Không đi tàu</span>';
          return '<button type="button" class="tsp-month" data-rs-month="' + m2 + '"><b>Tháng ' + mm2 + '</b><div class="ts-chips">' + chips + '</div></button>';
        }).join('') + '</div>';
    }
    var legend = '<div class="ts-legend"><span><i class="lg-off"></i>Ngày làm khác chức danh chính</span><span><b class="rc r0">TT<sup>T20</sup></b>Số nhỏ: tàu khác tàu gốc</span></div>';
    var runsH = runs.length ? table(['Chức danh', 'Tàu', 'Từ ngày', 'Đến ngày', { label: 'Số ngày', cls: 'num' }, 'Ghi chú'], runs.map(function (x) {
      return { cells: [roleChip(x.role) + ' ' + esc(x.role), esc(x.boat), fmtDate(x.from), fmtDate(x.to), { html: x.n, cls: 'num' },
        [!sameRole(x.role, r.primaryRole) ? '<span class="badge warn">Khác chức danh chính</span>' : '', x.boat !== r.shipCode ? '<span class="badge info">Tàu khác</span>' : ''].join(' ')] };
    })) : '<div class="empty">Không có ngày đi tàu trong ' + b.label.toLowerCase() + '.</div>';
    var offDays = Object.keys(r.days).sort().filter(function (iso) { return r.primaryRole && !sameRole(r.days[iso][0], r.primaryRole); });
    var offH = offDays.length ? '<div class="panel-body"><div class="tsp-days">' + offDays.map(function (iso) { var x = r.days[iso];
      return '<span class="tsp-day off" title="' + esc(fmtDate(iso) + ' · ' + roleLabel(x[0]) + ' · tàu ' + x[1]) + '"><b>' + Number(iso.slice(8)) + '/' + Number(iso.slice(5, 7)) + '</b>' + roleChip(x[0], x[1], r.shipCode) + '</span>'; }).join('') + '</div></div>'
      : '<div class="empty">Không có ngày nào làm khác chức danh chính.</div>';
    return head + bar + kpis +
      panel('Các giai đoạn giữ chức vụ · ' + b.label, runsH, { flush: true, cls: 'mb' }) +
      panel('Lịch chức vụ theo ngày · ' + b.label, detail + legend, { flush: true, cls: 'mb' }) +
      panel('Ngày làm khác chức danh chính (' + offDays.length + ')', offH, { flush: true });
  };
  function rsExport(crewId) {
    var t = state.rs, d = t.cache[rsKey(crewId || '')]; if (!d) return;
    var rows = crewId ? d.rows : rsFilter(d.rows), label = t.mode === 'year' ? 'NĂM ' + t.year : 'THÁNG ' + Number(t.month.slice(5, 7)) + '/' + t.month.slice(0, 4);
    var usedRoles = []; rows.forEach(function (r) { Object.keys(r.days).forEach(function (iso) { var k = roleLabel(r.days[iso][0]); if (usedRoles.indexOf(k) < 0) usedRoles.push(k); }); });
    usedRoles.sort(function (a, c) { var ia = ROLE_LIST.indexOf(a), ic = ROLE_LIST.indexOf(c); return (ia < 0 ? 99 : ia) - (ic < 0 ? 99 : ic); });
    var s1 = { name: 'Thống kê', rows: [['THỐNG KÊ VỊ TRÍ CHỨC VỤ ' + label], ['STT', 'Họ tên', 'Tàu', 'Chức danh chính', 'Kiêm nhiệm'].concat(usedRoles).concat(['Tổng ngày đi tàu', 'Ngày khác chức danh chính', 'Ngày ở tàu khác'])]
      .concat(rows.map(function (r, i) { var sm = rsSummary(r); return [i + 1, r.fullName, r.shipCode, r.primaryRole, (r.concurrentRoles || []).join(', ')].concat(usedRoles.map(function (k) { return sm.by[k] || 0; })).concat([sm.total, sm.other, sm.moved]); })),
      widths: [5, 26, 8, 16, 22].concat(usedRoles.map(function () { return 13; })).concat([12, 14, 12]), freeze: { rows: 2, cols: 2 }, styles: function (rr) { return rr === 1 ? 1 : 0; } };
    var s2rows = [['Họ tên', 'Tàu gốc', 'Chức danh', 'Tàu', 'Từ ngày', 'Đến ngày', 'Số ngày', 'Ghi chú']];
    rows.forEach(function (r) { rsRuns(r).forEach(function (x) { s2rows.push([r.fullName, r.shipCode, x.role, x.boat, fmtDate(x.from), fmtDate(x.to), x.n, [!sameRole(x.role, r.primaryRole) ? 'Khác chức danh chính' : '', x.boat !== r.shipCode ? 'Tàu khác' : ''].filter(Boolean).join('; ')]); }); });
    var s2 = { name: 'Giai đoạn', rows: s2rows, widths: [26, 9, 16, 8, 12, 12, 9, 26], freeze: { rows: 1, cols: 1 } };
    var s3rows = [['Ngày', 'Thứ', 'Họ tên', 'Tàu', 'Chức danh', 'Chức danh chính', 'Khác chức danh chính']];
    rows.forEach(function (r) { Object.keys(r.days).sort().forEach(function (iso) { var x = r.days[iso]; s3rows.push([fmtDate(iso), WD_SHORT[new Date(iso + 'T00:00:00').getDay()], r.fullName, x[1], roleLabel(x[0]), r.primaryRole, r.primaryRole && !sameRole(x[0], r.primaryRole) ? 'Có' : '']); }); });
    var s3 = { name: 'Chi tiết theo ngày', rows: s3rows, widths: [12, 6, 26, 8, 16, 16, 12], freeze: { rows: 1, cols: 0 } };
    var nm = crewId && rows[0] ? '_' + String(rows[0].fullName).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^A-Za-z0-9]+/g, '_') : (t.ship ? '_' + t.ship : '');
    XLSX_LITE.download(XLSX_LITE.workbook([s1, s2, s3]), 'Vi_tri_chuc_vu' + nm + '_' + (t.mode === 'year' ? t.year : t.month.replace('-', '_')) + '.xlsx');
  }
  document.getElementById('view').addEventListener('click', function (e) {
    var mb = e.target.closest('[data-rs-month]');
    if (mb) { state.rs.mode = 'month'; state.rs.month = mb.getAttribute('data-rs-month'); render(); window.scrollTo(0, 0); return; }
    var b = e.target.closest('[data-rs]'); if (!b) return;
    var t = state.rs, a = b.getAttribute('data-rs');
    if (a === 'export' || a === 'export-person') { try { rsExport(a === 'export-person' ? b.getAttribute('data-id') : ''); } catch (err) { alertBox('Không xuất được file: ' + err.message); } return; }
    if (a === 'mode-month') { t.mode = 'month'; if (t.month.slice(0, 4) !== t.year) t.month = t.year + (t.year === tsMonthNow().slice(0, 4) ? tsMonthNow().slice(4) : '-01'); }
    else if (a === 'mode-year') { t.mode = 'year'; t.year = t.month.slice(0, 4); }
    else if (t.mode === 'year') t.year = a === 'now' ? tsMonthNow().slice(0, 4) : String(Number(t.year) + (a === 'prev' ? -1 : 1));
    else t.month = a === 'now' ? tsMonthNow() : tsShift(t.month, a === 'prev' ? -1 : 1);
    t.error = {}; render();
  });
  document.getElementById('view').addEventListener('change', function (e) { if (e.target.hasAttribute('data-rs-ship')) { state.rs.ship = e.target.value; render(); } });
  var rsTimer;
  document.getElementById('view').addEventListener('input', function (e) {
    if (!e.target.hasAttribute('data-rs-q')) return;
    state.rs.q = e.target.value; clearTimeout(rsTimer);
    rsTimer = setTimeout(function () { render(); var el = $view.querySelector('[data-rs-q]'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 250);
  });

  function alertBox(msg) { openDialog('<h2>Thông báo</h2><p>' + esc(msg) + '</p><div class="dialog-actions"><button class="btn primary" value="cancel">Đóng</button></div>', function () {}); }

  pages.calendar = function () {
    return pageHead('Lịch tháng', 'Giấy tờ hết hạn và lịch nghỉ của thuyền viên. Bật/tắt từng loại bằng các nút màu.') + '<section class="panel" id="cal-panel">' + calendarHtml(false) + '</section>';
  };

  // ---------- Quản trị tài khoản ----------
  var ROLE_INFO = {
    admin: ['Toàn bộ dữ liệu', 'Thông tin cá nhân đầy đủ', 'Quản trị tài khoản'],
    quanly: ['Toàn bộ dữ liệu', 'Thông tin cá nhân đầy đủ'],
    giayto: ['Đội tàu và hồ sơ giấy tờ', 'Không xem thuyền viên'],
    nhansu: ['Thuyền viên, chuyến, lịch nghỉ', 'Thông tin cá nhân đầy đủ', 'Không xem giấy tờ tàu'],
    tau: ['Chỉ các tàu được gán', 'Giấy tờ, thuyền viên, chuyến, lịch nghỉ', 'Chỉ thấy số điện thoại, không thấy CCCD/hợp đồng']
  };
  // Danh sách vai trò dự phòng (giống ROLES trong Apps Script) để form luôn có vai trò, kể cả khi máy chủ chưa trả về.
  var ACC_ROLES = [{ key: 'admin', label: 'Quản trị hệ thống' }, { key: 'quanly', label: 'Ban quản lý' }, { key: 'giayto', label: 'Phụ trách giấy tờ' },
    { key: 'nhansu', label: 'Phụ trách nhân sự' }, { key: 'tau', label: 'Thuyền trưởng / Tàu', needShips: true }];
  function accRoles() { return state.roles && state.roles.length ? state.roles : ACC_ROLES; }
  function accRoleLabel(k) { var r = accRoles().filter(function (x) { return x.key === k; })[0]; return r ? r.label : k; }
  function loadUsers() {
    var p = session.demo ? Promise.resolve(JSON.parse(JSON.stringify(window.DEMO_USERS))) : api('users.list');
    return p.then(function (r) { state.users = r.users || []; state.roles = r.roles || []; state.usersError = ''; render(); }).catch(function (e) { if (e.code === 'AUTH') { logout(e.message); return; } state.users = null; state.usersError = e.message; render(); });
  }
  pages.users = function () {
    if (!can('users')) return pageHead('Không có quyền') + '<div class="panel"><div class="empty">Trang này chỉ dành cho quản trị viên.</div></div>';
    if (!state.users && state.usersError) return pageHead('Tài khoản & phân quyền') + '<div class="panel"><div class="empty err-text">Không tải được danh sách tài khoản: ' + esc(state.usersError) + '<div style="margin-top:12px"><button type="button" class="btn" data-users-retry>Thử lại</button></div></div></div>';
    if (!state.users) { loadUsers(); return pageHead('Tài khoản & phân quyền') + '<div class="panel"><div class="empty">Đang tải danh sách tài khoản…</div></div>'; }
    var rows = state.users.map(function (u) {
      return { cells: [
        { html: '<div class="person"><span class="avatar">' + initials(u.name || u.username) + '</span><div><b>' + esc(u.name) + '</b><div class="sub">' + esc(u.username) + '</div></div></div>', v: u.name },
        '<span class="badge brand plain">' + esc(accRoleLabel(u.role)) + '</span>',
        u.ships && u.ships.length ? esc(u.ships.join(', ')) : '<span class="muted">Tất cả tàu</span>',
        u.active ? (u.mustChange ? '<span class="badge warn">Chờ đổi mật khẩu</span>' : '<span class="badge ok">Hoạt động</span>') : '<span class="badge muted">Đã khóa</span>',
        { html: esc(u.lastLogin || '—'), cls: 'nowrap' },
        { html: '<div style="display:flex;gap:6px;justify-content:flex-end"><button type="button" class="icon-btn sm" title="Sửa" data-user-edit="' + esc(u.username) + '">' + icon('edit') + '</button>' +
          '<button type="button" class="icon-btn sm" title="Đặt lại mật khẩu" data-user-reset="' + esc(u.username) + '">' + icon('key') + '</button>' +
          (u.username !== session.user.username ? '<button type="button" class="icon-btn sm danger-text" title="Xóa" data-user-del="' + esc(u.username) + '">' + icon('trash') + '</button>' : '') + '</div>', cls: 'num' }
      ] };
    });
    var roles = '<div class="role-cards">' + accRoles().map(function (r) {
      return '<div class="role-card"><b>' + esc(r.label) + '</b><ul>' + (ROLE_INFO[r.key] || []).map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul></div>';
    }).join('') + '</div>';
    return pageHead('Tài khoản & phân quyền', state.users.length + ' tài khoản' + (session.demo ? ' · chế độ xem thử, thay đổi không được lưu' : ''), null,
      '<button type="button" class="btn primary" data-user-new>' + icon('plus') + 'Thêm tài khoản</button>') +
      panel('', table(['Người dùng', 'Vai trò', 'Phạm vi tàu', 'Trạng thái', 'Đăng nhập gần nhất', ''], rows), { flush: true, cls: 'mb' }) +
      panel('Quyền của từng vai trò', roles + '<p class="hint" style="margin-top:12px">Quyền được kiểm tra ở máy chủ: dữ liệu ngoài quyền sẽ không được gửi về trình duyệt.</p>');
  };

  // =====================================================================
  //  HỘP THOẠI
  // =====================================================================
  var dlg = document.getElementById('dlg');
  function openDialog(html, onSubmit) {
    dlg.innerHTML = '<form class="dlg" method="dialog" novalidate>' + html + '</form>';
    var form = dlg.querySelector('form');
    form.addEventListener('submit', function (e) {
      var btn = e.submitter;
      if (!btn || btn.value === 'cancel') return;
      e.preventDefault();
      if (btn.disabled) return;
      var errEl = form.querySelector('.form-error');
      if (errEl) { errEl.textContent = ''; errEl.hidden = true; }
      var label = btn.innerHTML;
      btn.disabled = true; btn.classList.add('busy'); btn.innerHTML = 'Đang xử lý…';
      // Bọc trong Promise để lỗi kiểm tra đầu vào (throw ngay lập tức) cũng được hiện ra, không làm treo nút.
      new Promise(function (res) { res(onSubmit(form)); })
        .then(function (keep) { if (!keep && dlg.open) dlg.close(); })
        .catch(function (err) {
          if (err && err.code === 'AUTH') { dlg.close(); logout(err.message); return; }
          if (errEl) { errEl.textContent = (err && err.message) || 'Có lỗi xảy ra, vui lòng thử lại.'; errEl.hidden = false; }
        })
        .then(function () { btn.disabled = false; btn.classList.remove('busy'); btn.innerHTML = label; });
    });
    form.addEventListener('input', function () { var el = form.querySelector('.form-error'); if (el && !el.hidden) { el.hidden = true; el.textContent = ''; } });
    if (!dlg.open) dlg.showModal();
    var first = form.querySelector('input:not([type=checkbox]),select'); if (first) first.focus();
  }
  function showSecret(title, username, pw) {
    openDialog('<h2>' + esc(title) + '</h2><p class="hint">Gửi thông tin này cho người dùng qua kênh riêng. Mật khẩu chỉ hiện một lần; lần đăng nhập đầu họ sẽ phải đổi mật khẩu.</p>' +
      '<div class="field">Tên đăng nhập<div class="secret">' + esc(username) + '</div></div><div class="field">Mật khẩu tạm<div class="secret">' + esc(pw) + '</div></div>' +
      '<div class="dialog-actions"><button class="btn primary" value="cancel">Đã ghi lại</button></div>', function () {});
  }
  function userForm(u) {
    var isNew = !u; u = u || { username: '', name: '', role: 'tau', ships: [], active: true };
    openDialog('<h2>' + (isNew ? 'Thêm tài khoản' : 'Sửa tài khoản') + '</h2>' +
      '<label class="field">Tên đăng nhập<input class="input" name="username" value="' + esc(u.username) + '"' + (isNew ? '' : ' readonly') + ' placeholder="vd: tau.t18" autocomplete="off"></label>' +
      '<label class="field">Họ tên / tên hiển thị<input class="input" name="name" value="' + esc(u.name) + '"></label>' +
      '<div class="field">Vai trò <span class="hint">Chọn một vai trò, quyền xem đi kèm hiện bên dưới mỗi vai trò.</span><div class="role-picks">' + accRoles().map(function (r) {
        return '<label class="role-pick"><input type="radio" name="role" value="' + esc(r.key) + '"' + (r.key === u.role ? ' checked' : '') + '><span><b>' + esc(r.label) + '</b><small>' + esc((ROLE_INFO[r.key] || []).join(' · ')) + '</small></span></label>';
      }).join('') + '</div></div>' +
      '<div class="field">Phạm vi tàu <span class="hint">Không chọn = tất cả tàu. Vai trò "Thuyền trưởng / Tàu" bắt buộc chọn.</span><div class="ship-picks">' +
        state.ships.map(function (s) { return '<label><input type="checkbox" name="ships" value="' + esc(s.shipCode) + '"' + (u.ships.indexOf(s.shipCode) >= 0 ? ' checked' : '') + '>' + esc(s.shipCode) + '</label>'; }).join('') + '</div></div>' +
      '<label class="check-row"><input type="checkbox" name="active"' + (u.active ? ' checked' : '') + '> Cho phép đăng nhập</label>' +
      '<div class="form-error"></div><div class="dialog-actions"><button class="btn" value="cancel" formnovalidate>Hủy</button><button class="btn primary" value="save">' + (isNew ? 'Tạo tài khoản' : 'Lưu') + '</button></div>',
      function (form) {
        var f = form.elements;
        var data = { username: f.namedItem('username').value.trim().toLowerCase(), name: f.namedItem('name').value.trim(), role: (form.querySelector('[name=role]:checked') || {}).value || '',
          ships: Array.prototype.slice.call(form.querySelectorAll('[name=ships]:checked')).map(function (x) { return x.value; }), active: f.namedItem('active').checked };
        if (!data.role) throw new Error('Vui lòng chọn vai trò cho tài khoản.');
        if (data.role === 'tau' && !data.ships.length) throw new Error('Vai trò "Thuyền trưởng / Tàu" cần chọn ít nhất một tàu.');
        if (!/^[a-z0-9._-]{3,32}$/.test(data.username)) throw new Error('Tên đăng nhập 3–32 ký tự, chỉ gồm chữ không dấu, số, dấu chấm, gạch dưới, gạch ngang.');
        if (session.demo) {
          var ex = state.users.filter(function (x) { return x.username === data.username; })[0];
          if (ex) Object.assign(ex, data); else state.users.push(Object.assign({ lastLogin: '', mustChange: true }, data));
          render(); if (isNew) setTimeout(function () { showSecret('Đã tạo tài khoản (xem thử)', data.username, 'VD-MatKhau1'); }, 0);
          return;
        }
        return api('users.save', data).then(function (r) {
          return loadUsers().then(function () { if (r.tempPassword) setTimeout(function () { showSecret('Đã tạo tài khoản', data.username, r.tempPassword); }, 0); });
        });
      });
  }
  function showChangePassword(forced) {
    openDialog('<h2>' + (forced ? 'Đặt mật khẩu mới' : 'Đổi mật khẩu') + '</h2>' + (forced ? '<p class="hint">Đây là lần đăng nhập đầu hoặc mật khẩu vừa được đặt lại. Hãy đặt mật khẩu của riêng bạn (ít nhất 8 ký tự).</p>' : '') +
      '<label class="field">Mật khẩu hiện tại<input class="input" type="password" name="old" autocomplete="current-password"></label>' +
      '<label class="field">Mật khẩu mới <span class="hint" id="pw-hint">Ít nhất 8 ký tự</span><input class="input" type="password" name="new1" autocomplete="new-password"></label>' +
      '<label class="field">Nhập lại mật khẩu mới<input class="input" type="password" name="new2" autocomplete="new-password"></label>' +
      '<div class="form-error"></div><div class="dialog-actions">' + (forced ? '<button class="btn" value="logout" type="button" data-act="logout">Đăng xuất</button>' : '<button class="btn" value="cancel" formnovalidate>Hủy</button>') +
      '<button class="btn primary" value="save">Lưu mật khẩu</button></div>',
      function (form) {
        var f = form.elements, oldPw = f.namedItem('old').value, n1 = f.namedItem('new1').value, n2 = f.namedItem('new2').value;
        if (!oldPw) throw new Error('Vui lòng nhập mật khẩu hiện tại.');
        if (n1.length < 8) throw new Error('Mật khẩu mới cần ít nhất 8 ký tự (bạn đang nhập ' + n1.length + ' ký tự).');
        if (n1 !== n2) throw new Error('Hai lần nhập mật khẩu mới không khớp.');
        if (n1 === oldPw) throw new Error('Mật khẩu mới phải khác mật khẩu hiện tại.');
        if (session.demo) { setTimeout(function () { notice('Đã đổi mật khẩu (chế độ xem thử, không lưu).'); }, 0); return; }
        return api('changePassword', { oldPassword: oldPw, newPassword: n1 }).then(function (r) {
          session.user = r.user; saveSession(session); renderUserChip();
          setTimeout(function () { notice('Đã đổi mật khẩu thành công. Lần đăng nhập sau hãy dùng mật khẩu mới.'); }, 0);
          if (forced) loadAll();
        });
      });
    var nf = dlg.querySelector('[name=new1]'), hint = dlg.querySelector('#pw-hint');
    nf.addEventListener('input', function () {
      var n = nf.value.length;
      hint.textContent = n === 0 ? 'Ít nhất 8 ký tự' : (n < 8 ? 'Còn thiếu ' + (8 - n) + ' ký tự' : 'Đủ độ dài ✓');
      hint.className = 'hint ' + (n === 0 ? '' : (n < 8 ? 'bad' : 'good'));
    });
    if (forced) {
      var block = function (e) { e.preventDefault(); };
      dlg.addEventListener('cancel', block);
      dlg.addEventListener('close', function () { dlg.removeEventListener('cancel', block); }, { once: true });
    }
  }
  function notice(msg) {
    openDialog('<h2>Thông báo</h2><p>' + esc(msg) + '</p><div class="dialog-actions"><button class="btn primary" value="cancel">Đóng</button></div>', function () {});
  }
  function showServerSettings() {
    openDialog('<h2>Cài đặt máy chủ</h2><p class="hint">Link Web App của dự án Apps Script "Api_CongChung" (kết thúc bằng /exec). Chỉ lưu trên trình duyệt này.</p>' +
      '<label class="field">Link máy chủ<input class="input" name="url" type="url" value="' + esc(apiUrl()) + '" placeholder="https://script.google.com/macros/s/.../exec"></label>' +
      '<label class="field">Cảnh báo trước khi hết hạn (ngày)<input class="input" name="warn" type="number" min="1" max="730" value="' + esc(prefs.warnDays) + '"></label>' +
      '<div class="form-error"></div><div class="dialog-actions"><button class="btn" value="cancel" formnovalidate>Hủy</button><button class="btn primary" value="save">Lưu</button></div>',
      function (form) {
        var url = form.elements.namedItem('url').value.trim();
        if (url && !/^https:\/\/script\.google(usercontent)?\.com\//.test(url)) throw new Error('Link phải là link Web App của Google Apps Script (https://script.google.com/...).');
        if (url) localStorage.setItem(KEY_SERVER, url); else localStorage.removeItem(KEY_SERVER);
        prefs.warnDays = Number(form.elements.namedItem('warn').value) || 60; savePrefs();
        if (session && !document.getElementById('app').hidden) render(); else showLogin();
      });
  }

  // =====================================================================
  //  ĐĂNG NHẬP
  // =====================================================================
  function showLogin(msg) {
    document.getElementById('app').hidden = true;
    var el = document.getElementById('auth');
    el.hidden = false;
    el.innerHTML = '<div class="auth-art"><img src="assets/logo-white.png" alt="Bien Ngoc Cruises"><div><h1>Cổng dữ liệu đội tàu</h1><p>Giấy tờ tàu, thuyền viên, lịch chạy và lịch nghỉ ở một nơi. Dữ liệu cập nhật trực tiếp từ hệ thống giấy tờ và hệ thống nhân sự.</p></div><p class="sub" style="color:rgba(255,255,255,.7)">© Bien Ngoc Cruises · Hạ Long</p></div>' +
      '<div class="auth-form"><form class="auth-card" id="login-form" novalidate><img class="auth-mobile-logo" src="assets/logo.png" alt="Bien Ngoc Cruises"><div><h2>Đăng nhập</h2><p class="hint">Dùng tài khoản do quản trị viên cấp.</p></div>' +
      '<label class="field">Tên đăng nhập<input class="input" name="username" autocomplete="username" autocapitalize="none" spellcheck="false"></label>' +
      '<label class="field">Mật khẩu<input class="input" type="password" name="password" autocomplete="current-password"></label>' +
      '<div class="form-error">' + esc(msg || '') + '</div>' +
      '<button class="btn primary block" type="submit">' + icon('lock') + 'Đăng nhập</button>' +
      '<div class="auth-links"><button type="button" data-act="server">Cài đặt máy chủ' + (apiUrl() ? '' : ' (chưa có)') + '</button><button type="button" data-act="demo">Xem thử với dữ liệu mẫu</button></div></form></div>';
    var f = document.getElementById('login-form');
    f.username.focus();
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = f.querySelector('button[type=submit]'), err = f.querySelector('.form-error');
      err.textContent = ''; btn.disabled = true;
      api('login', { username: f.username.value.trim(), password: f.password.value }).then(function (r) {
        saveSession({ token: r.token, user: r.user });
        startApp();
      }).catch(function (x) { err.textContent = x.message; btn.disabled = false; });
    });
  }
  function startDemo() {
    saveSession({ demo: true, token: '', user: { username: 'demo', name: 'Khách xem thử', role: 'admin', roleLabel: 'Quản trị hệ thống (xem thử)', ships: [], perms: { docs: true, crew: true, personal: 'full', trips: true, leave: true, users: true } } });
    startApp();
  }
  function logout(msg) {
    if (session && session.token && !session.demo) api('logout').catch(function () {});
    saveSession(null);
    state.loadedAt = null; state.users = null;
    if (dlg.open) dlg.close();
    location.hash = '#/dashboard';
    showLogin(msg);
  }
  function startApp() {
    document.getElementById('auth').hidden = true;
    document.getElementById('app').hidden = false;
    renderUserChip();
    render();
    loadAll().then(function () { if (session && session.user && session.user.mustChange && !dlg.open) showChangePassword(true); });
  }
  function renderUserChip() {
    var u = session.user || {};
    document.getElementById('user-chip').innerHTML = '<span class="avatar">' + initials(u.name || u.username) + '</span><span class="who"><b>' + esc(u.name || u.username) + '</b><span>' + esc(u.roleLabel || '') + '</span></span>';
  }

  // =====================================================================
  //  ĐIỀU HƯỚNG & MENU
  // =====================================================================
  var MENU = [
    { group: 'Tổng quan' },
    { path: 'dashboard', label: 'Bảng điều khiển', ico: 'home' },
    { path: 'lich', label: 'Lịch tháng', ico: 'calendar', show: function () { return can('docs') || can('leave'); } },
    { group: 'Quản lý' },
    { path: 'tau', label: 'Đội tàu', ico: 'ship' },
    { path: 'thuyen-vien', label: 'Thuyền viên', ico: 'users', show: function () { return can('crew'); } },
    { path: 'giay-to', label: 'Hồ sơ giấy tờ', ico: 'file', show: function () { return can('docs'); } },
    { path: 'chuyen-hom-nay', label: 'Chuyến hôm nay', ico: 'anchor', show: function () { return can('trips'); } },
    { path: 'bang-cong', label: 'Bảng công', ico: 'table', show: function () { return can('leave') || can('trips'); } },
    { group: 'Theo dõi' },
    { path: 'canh-bao', label: 'Hạn & cảnh báo', ico: 'bell', show: function () { return can('docs') || can('crew'); }, badge: function () { return allDeadlines().filter(function (x) { return x.state === 'overdue'; }).length; } },
    { path: 'kiem-tra', label: 'Chất lượng dữ liệu', ico: 'shield', show: function () { return can('docs') && can('crew') && fullInfo(); } },
    { group: 'Hệ thống', show: function () { return can('users'); } },
    { path: 'tai-khoan', label: 'Tài khoản & phân quyền', ico: 'key', show: function () { return can('users'); } }
  ];
  var ROUTES = { 'bang-cong': 'timesheet', dashboard: 'dashboard', lich: 'calendar', 'giay-to': 'docs', 'canh-bao': 'alerts', 'chuyen-hom-nay': 'today', 'kiem-tra': 'quality', 'tim-kiem': 'search', 'tai-khoan': 'users' };
  function route() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    var parts = h.split('/');
    var p = decodeURIComponent(parts[0] || 'dashboard'), arg = decodeURIComponent(parts.slice(1).join('/'));
    // Vị trí chức vụ nằm trong Bảng công: #/bang-cong/vi-tri[/id]; đường dẫn cũ #/vi-tri vẫn mở được.
    if (p === 'vi-tri') { p = 'bang-cong'; arg = 'vi-tri' + (arg ? '/' + arg : ''); }
    if (p === 'bang-cong' && !arg && !can('leave')) arg = 'vi-tri';
    var page = p === 'tau' ? (arg ? 'ship' : 'ships') : p === 'thuyen-vien' ? (arg ? 'person' : 'crew') : ROUTES[p];
    if (p === 'bang-cong') {
      if (arg === 'vi-tri' || arg.indexOf('vi-tri/') === 0) { page = arg === 'vi-tri' ? 'roles' : 'rolePerson'; arg = arg.slice(7); if (!can('trips')) page = ''; }
      else if (!can('leave')) page = '';
      else if (arg) page = 'tsPerson';
    }
    var item = MENU.filter(function (m) { return m.path === p; })[0];
    if (!page || (item && item.show && !item.show())) return { section: 'dashboard', page: 'dashboard', arg: '' };
    return { section: p, page: page, arg: arg };
  }
  function renderMenu(section) {
    document.getElementById('menu').innerHTML = MENU.filter(function (m) { return !m.show || m.show(); }).map(function (m) {
      if (m.group) return '<div class="menu-group">' + m.group + '</div>';
      var n = m.badge && state.loadedAt ? m.badge() : 0;
      return '<a class="menu-item' + (section === m.path ? ' active' : '') + '" href="#/' + m.path + '" title="' + esc(m.label) + '">' + icon(m.ico) + '<span>' + m.label + '</span>' + (n ? '<span class="count">' + n + '</span>' : '') + '</a>';
    }).join('');
    // Thanh điều hướng dưới cùng trên điện thoại: 4 mục hay dùng + nút Menu.
    var SHORT = { 'bang-cong': 'Bảng công', dashboard: 'Tổng quan', lich: 'Lịch', 'thuyen-vien': 'Thuyền viên', 'canh-bao': 'Cảnh báo', tau: 'Đội tàu', 'giay-to': 'Giấy tờ', 'chuyen-hom-nay': 'Chuyến' };
    var pick = ['dashboard', 'lich', 'thuyen-vien', 'canh-bao', 'tau', 'giay-to', 'chuyen-hom-nay'].map(function (k) { return MENU.filter(function (m) { return m.path === k; })[0]; })
      .filter(function (m) { return m && (!m.show || m.show()); }).slice(0, 4);
    var inBar = pick.some(function (m) { return m.path === section; });
    document.getElementById('bottom-nav').innerHTML = pick.map(function (m) {
      var n = m.badge && state.loadedAt ? m.badge() : 0;
      return '<a class="bn-item' + (section === m.path ? ' active' : '') + '" href="#/' + m.path + '">' + icon(m.ico) + (n ? '<span class="bn-count">' + n + '</span>' : '') + '<span>' + SHORT[m.path] + '</span></a>';
    }).join('') + '<button type="button" class="bn-item' + (inBar ? '' : ' active') + '" data-act="open-menu">' + icon('menu') + '<span>Thêm</span></button>';
    document.getElementById('sidebar-meta').textContent = session && session.demo ? 'Đang xem dữ liệu mẫu' : (state.loadedAt ? 'Cập nhật lúc ' + state.loadedAt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '');
  }
  function showBanner() {
    var b = document.getElementById('banner'), msgs = [];
    if (session && session.demo) msgs.push('Đang xem <b>dữ liệu mẫu</b>. <a href="#" data-act="logout">Đăng nhập</a> để xem dữ liệu thật.');
    state.errors.forEach(function (e) { msgs.push('<span class="err">' + esc(e) + '</span>'); });
    b.innerHTML = msgs.join('<br>');
    b.hidden = !msgs.length;
  }
  function setStatus(t, cls) { var el = document.getElementById('status'); el.textContent = t; el.className = 'sync ' + (cls || ''); }

  var $view = document.getElementById('view');
  function render(keepFocus) {
    if (!session || document.getElementById('app').hidden) return;
    deadlinesCache = null;
    var r = route();
    renderMenu(r.section);
    showBanner();
    if (!state.loadedAt) { $view.innerHTML = '<div class="empty">Đang tải dữ liệu…</div>'; return; }
    var focusKey = keepFocus && document.activeElement && document.activeElement.getAttribute('data-f');
    $view.innerHTML = pages[r.page](r.arg);
    if (focusKey) {
      var el = $view.querySelector('[data-f="' + focusKey + '"]');
      if (el) { el.focus(); if (el.setSelectionRange) el.setSelectionRange(el.value.length, el.value.length); }
    }
    document.body.classList.remove('menu-open');
  }

  // =====================================================================
  //  SỰ KIỆN
  // =====================================================================
  window.addEventListener('hashchange', function () {
    if (route().page !== 'search') document.getElementById('global-q').value = '';
    render(); window.scrollTo(0, 0);
  });
  $view.addEventListener('change', function (e) {
    var k = e.target.getAttribute('data-f');
    if (k && e.target.tagName === 'SELECT') { state.f[k] = e.target.value; render(); return; }
    if (e.target.hasAttribute('data-calship')) { prefs.calShip = e.target.value; savePrefs(); rerenderCalendar(); }
  });
  var timer;
  $view.addEventListener('input', function (e) {
    var k = e.target.getAttribute('data-f');
    if (!k || e.target.tagName !== 'INPUT') return;
    state.f[k] = e.target.value;
    clearTimeout(timer); timer = setTimeout(function () { render(true); }, 200);
  });
  $view.addEventListener('click', function (e) {
    var c = e.target.closest('[data-cal]');
    if (c) {
      var a = c.getAttribute('data-cal'), d = new Date(state.cal.y, state.cal.m + (a === 'prev' ? -1 : a === 'next' ? 1 : 0), 1);
      if (a === 'today') { d = new Date(); state.cal.sel = isoOf(d); } else state.cal.sel = '';
      state.cal.y = d.getFullYear(); state.cal.m = d.getMonth(); rerenderCalendar(); return;
    }
    var tg = e.target.closest('[data-caltoggle]');
    if (tg) { var k = tg.getAttribute('data-caltoggle'); prefs.cal[k] = !prefs.cal[k]; savePrefs(); rerenderCalendar(); return; }
    var day = e.target.closest('[data-day]');
    if (day) {
      var iso = day.getAttribute('data-day'), pd = parseDate(iso);
      state.cal.sel = iso;
      if (pd.getMonth() !== state.cal.m) { state.cal.y = pd.getFullYear(); state.cal.m = pd.getMonth(); }
      rerenderCalendar(); return;
    }
    if (e.target.closest('[data-users-retry]')) { state.usersError = ''; render(); return; }
    if (e.target.closest('[data-user-new]')) { userForm(null); return; }
    var ue = e.target.closest('[data-user-edit]');
    if (ue) { userForm(JSON.parse(JSON.stringify(state.users.filter(function (u) { return u.username === ue.getAttribute('data-user-edit'); })[0]))); return; }
    var ur = e.target.closest('[data-user-reset]');
    if (ur) {
      var un = ur.getAttribute('data-user-reset');
      openDialog('<h2>Đặt lại mật khẩu?</h2><p class="hint">Tài khoản <b>' + esc(un) + '</b> sẽ nhận mật khẩu tạm mới và phải đổi khi đăng nhập. Mật khẩu cũ hết hiệu lực ngay.</p><div class="form-error"></div><div class="dialog-actions"><button class="btn" value="cancel" formnovalidate>Hủy</button><button class="btn primary" value="ok">Đặt lại</button></div>',
        function () {
          if (session.demo) { setTimeout(function () { showSecret('Mật khẩu tạm mới (xem thử)', un, 'VD-MatKhau2'); }, 0); return; }
          return api('users.resetPassword', { username: un }).then(function (r) { loadUsers(); setTimeout(function () { showSecret('Mật khẩu tạm mới', un, r.tempPassword); }, 0); });
        });
      return;
    }
    var ud = e.target.closest('[data-user-del]');
    if (ud) {
      var dn = ud.getAttribute('data-user-del');
      openDialog('<h2>Xóa tài khoản?</h2><p class="hint">Tài khoản <b>' + esc(dn) + '</b> sẽ bị xóa vĩnh viễn và không đăng nhập được nữa. Muốn tạm dừng thì dùng "Sửa" → bỏ "Cho phép đăng nhập".</p><div class="form-error"></div><div class="dialog-actions"><button class="btn" value="cancel" formnovalidate>Hủy</button><button class="btn primary" value="ok">Xóa tài khoản</button></div>',
        function () {
          if (session.demo) { state.users = state.users.filter(function (u) { return u.username !== dn; }); render(); return; }
          return api('users.delete', { username: dn }).then(loadUsers);
        });
      return;
    }
    var b = e.target.closest('[data-set]');
    if (b) { state.f[b.getAttribute('data-set')] = b.getAttribute('data-val'); render(); return; }
    var t = e.target.closest('[data-tab]');
    if (t) { state.tab[t.getAttribute('data-tab')] = t.getAttribute('data-val'); render(); return; }
    var th = e.target.closest('th');
    if (th) { sortTable(th); return; }
    var tr = e.target.closest('tr[data-href]');
    if (tr && !e.target.closest('a,button')) location.hash = tr.getAttribute('data-href');
  });
  function sortTable(th) {
    var tableEl = th.closest('table'), idx = Array.prototype.indexOf.call(th.parentNode.children, th);
    var asc = !th.classList.contains('sorted-asc');
    th.parentNode.querySelectorAll('th').forEach(function (x) { x.classList.remove('sorted-asc', 'sorted-desc'); });
    th.classList.add(asc ? 'sorted-asc' : 'sorted-desc');
    var tbody = tableEl.tBodies[0], rows = Array.prototype.slice.call(tbody.rows);
    function key(row) {
      var td = row.cells[idx]; if (!td) return '';
      var v = td.hasAttribute('data-v') ? td.getAttribute('data-v') : td.textContent.trim();
      return v !== '' && !isNaN(v) ? Number(v) : normText(v);
    }
    rows.sort(function (a, b) {
      var x = key(a), y = key(b);
      if (typeof x === 'number' && typeof y === 'number') return asc ? x - y : y - x;
      return asc ? String(x).localeCompare(String(y), 'vi') : String(y).localeCompare(String(x), 'vi');
    });
    rows.forEach(function (r) { tbody.appendChild(r); });
  }

  // Tìm kiếm toàn hệ thống
  var gq = document.getElementById('global-q'), gtimer;
  document.getElementById('global-search').addEventListener('submit', function (e) { e.preventDefault(); goSearch(); });
  gq.addEventListener('input', function () { clearTimeout(gtimer); gtimer = setTimeout(goSearch, 250); });
  function goSearch() {
    state.f.search = gq.value;
    if (route().page !== 'search') location.hash = '#/tim-kiem'; else render();
  }

  document.getElementById('btn-reload').addEventListener('click', function () {
    state.rs.cache = {}; state.rs.error = {}; state.ts.data = null; state.ts.error = ''; state.tsp.key = ''; state.tsp.error = '';
    loadAll(true); if (route().page === 'users') loadUsers();
  });
  document.getElementById('btn-menu').addEventListener('click', function () { document.body.classList.toggle('menu-open'); });
  document.getElementById('backdrop').addEventListener('click', function () { document.body.classList.remove('menu-open'); });
  document.getElementById('btn-server').addEventListener('click', showServerSettings);
  var dd = document.getElementById('user-dropdown');
  document.getElementById('user-chip').addEventListener('click', function (e) { e.stopPropagation(); dd.hidden = !dd.hidden; });
  document.addEventListener('click', function (e) {
    if (!e.target.closest('.user-menu')) dd.hidden = true;
    var act = e.target.closest('[data-act]');
    if (!act) return;
    var a = act.getAttribute('data-act');
    if (a === 'logout') { e.preventDefault(); dd.hidden = true; logout(); }
    else if (a === 'change-password') { dd.hidden = true; showChangePassword(false); }
    else if (a === 'server') showServerSettings();
    else if (a === 'demo') startDemo();
    else if (a === 'open-menu') document.body.classList.add('menu-open');
  });

  hydrateIcons(document);
  if (window.matchMedia && matchMedia('(max-width: 640px)').matches) document.getElementById('global-q').placeholder = 'Tìm tàu, người, CCCD…';
  if (cfg.title) document.title = cfg.title;
  if (session && (session.token || session.demo)) startApp(); else showLogin();
})();
