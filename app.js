(function () {
  'use strict';

  // =====================================================================
  //  DỮ LIỆU & CÀI ĐẶT
  // =====================================================================
  var STORAGE_KEY = 'congDuLieuTau.settings.v2';
  var cfg = window.PORTAL_CONFIG || {};
  var state = {
    ships: [], shipMap: {},
    documents: [], docTypes: [],
    crew: [], crewMap: {},
    todayTrip: null, leaveMap: {},
    errors: [], today: '', loadedAt: null, loading: true,
    f: { shipView: 'cards', crewShip: '', crewStatus: 'active', crewDept: '', crewQ: '', docShip: '', docType: '', docState: '', docQ: '', alertShip: '', alertKind: '', alertRange: 'all', search: '' },
    tab: {}
  };

  function loadSettings() {
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); } catch (e) { saved = {}; }
    return {
      apiUrl: saved.apiUrl || cfg.apiUrl || '',
      apiToken: saved.apiToken || '',
      expiryWarningDays: Number(saved.expiryWarningDays || cfg.expiryWarningDays || 60),
      // Chỉ dùng dữ liệu mẫu khi chưa có link API, hoặc người dùng chủ động bật.
      useDemo: !!saved.useDemo,
      demo: !!saved.useDemo || !(saved.apiUrl || cfg.apiUrl)
    };
  }
  var settings = loadSettings();
  function saveSettings(s) { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); settings = loadSettings(); }

  function fetchData() {
    if (settings.demo) return Promise.resolve(window.DEMO_DATA);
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
    state.loading = true;
    setStatus('Đang tải…', 'loading');
    return fetchData().then(function (data) {
      merge(data);
      state.errors = (data.errors || []).slice();
      state.loadedAt = new Date();
      setStatus((settings.demo ? 'Dữ liệu mẫu · ' : 'Đã đồng bộ ') + state.loadedAt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }), settings.demo ? 'demo' : '');
    }).catch(function (e) {
      merge({});
      state.errors = [e.message];
      state.loadedAt = state.loadedAt || new Date();
      setStatus('Lỗi tải dữ liệu', 'err');
    }).then(function () { state.loading = false; render(); });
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
    state.leaveMap = {};
    (ns.onLeave || []).forEach(function (l) { state.leaveMap[l.crewId] = l; });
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
    if (l) return '<span class="badge warn" title="' + fmtDate(l.from) + ' – ' + fmtDate(l.to) + '">Đang nghỉ phép</span>';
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
    anchor: '<circle cx="12" cy="5" r="2"/><path d="M12 7v14M8 10h8"/><path d="M4 13c0 4.4 3.6 8 8 8s8-3.6 8-8"/>'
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
  function table(cols, rows, empty) {
    if (!rows.length) return '<div class="empty">' + (empty || 'Không có dữ liệu.') + '</div>';
    return '<div class="table-wrap"><table><thead><tr>' +
      cols.map(function (c) { c = typeof c === 'string' ? { label: c } : c; return '<th class="' + (c.cls || '') + '">' + c.label + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.map(function (r) {
        return '<tr' + (r.href ? ' class="clickable" data-href="' + esc(r.href) + '"' : '') + '>' + r.cells.map(function (c) {
          c = c !== null && typeof c === 'object' ? c : { html: c };
          return '<td class="' + (c.cls || '') + '"' + (c.v !== undefined ? ' data-v="' + esc(c.v) + '"' : '') + '>' + (c.html === undefined || c.html === null ? '' : c.html) + '</td>';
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

    var h = pageHead('Bảng điều khiển', 'Hôm nay ' + (state.today ? fmtDate(state.today) : todayStr()) + ' · dữ liệu gộp từ hệ thống giấy tờ và nhân sự');
    h += '<div class="kpis">' +
      kpi('Đội tàu', state.ships.length, 'ship', '', tripShips.length + ' tàu chạy hôm nay', '#/tau') +
      kpi('Thuyền viên đang làm', active.length, 'users', '', onTrip + ' người đi chuyến hôm nay', '#/thuyen-vien') +
      kpi('Nghỉ phép hôm nay', leaveCount, 'leave', leaveCount ? 'warn' : '', 'đơn đã được duyệt', '#/thuyen-vien') +
      kpi('Hồ sơ tàu hiện hành', state.documents.length, 'file', missingTotal ? 'danger' : '', missingTotal ? missingTotal + ' giấy tờ bắt buộc còn thiếu' : 'đủ giấy tờ bắt buộc', '#/giay-to') +
      kpi('Sắp hết hạn', soon.length, 'bell', soon.length ? 'warn' : 'ok', 'trong ' + W + ' ngày tới', '#/canh-bao') +
      kpi('Đã quá hạn', overdue.length, 'alert', overdue.length ? 'danger' : 'ok', 'giấy tờ, chứng chỉ, hợp đồng', '#/canh-bao') +
      '</div>';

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

    h += '<div class="grid cols-3-2 mb">' +
      panel('Cần xử lý', todoHtml, { flush: true, link: ['#/canh-bao', 'Xem tất cả'] }) +
      panel('Chuyến hôm nay ' + (trip ? (trip.locked ? '<span class="badge ok">Đã chốt</span>' : '<span class="badge warn">Chưa chốt</span>') : ''), tripHtml, { flush: true, link: ['#/chuyen-hom-nay', 'Chi tiết'] }) +
      '</div>';
    h += '<div class="grid cols-2">' +
      panel('Tình trạng thời hạn', stack + '<div style="margin:16px -18px -16px">' + table(['Loại', { label: 'Tổng', cls: 'num' }, { label: 'Sắp hết hạn', cls: 'num' }, { label: 'Quá hạn', cls: 'num' }], byKind) + '</div>') +
      panel('Thuyền viên đang làm theo tàu', bars, { link: ['#/tau', 'Đội tàu'] }) +
      '</div>';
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
    var tab = state.tab.ship || 'docs';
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
    var tabs = '<div class="tabs">' + [['docs', 'Hồ sơ giấy tờ (' + docs.length + ')'], ['crew', 'Thuyền viên (' + crew.length + ')'], ['trip', 'Chuyến hôm nay']].map(function (t) {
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
      select('crewStatus', [['active', 'Đang làm việc'], ['leave', 'Đang nghỉ phép'], ['inactive', 'Đã nghỉ việc'], ['all', 'Tất cả']], f.crewStatus) +
      '<span class="count-label">' + list.length + ' người</span>';
    var rows = list.map(function (c) {
      var nc = nearestCert(c);
      return { href: '#/thuyen-vien/' + encodeURIComponent(c.crewId), cells: [
        personCell(c),
        esc(c.position) + (c.concurrentRoles && c.concurrentRoles.length ? '<div class="sub">Kiêm: ' + esc(c.concurrentRoles.join(', ')) + '</div>' : ''),
        shipLink(c.shipCode), { html: esc(c.phone), cls: 'nowrap' }, { html: esc(c.doc), cls: 'nowrap' }, { html: fmtDate(c.dob), v: sortKeyDate(c.dob), cls: 'nowrap' },
        statusBadge(c), { html: nc ? '<div>' + esc(nc.name) + '</div>' + expiryBadge(nc.expiry) : '<span class="muted">—</span>', v: nc ? daysLeft(nc.expiry) : 1e9 }] };
    });
    return pageHead('Thuyền viên', state.crew.filter(isActive).length + ' người đang làm việc · ' + Object.keys(state.leaveMap).length + ' người nghỉ phép hôm nay') +
      panel('', table(['Họ tên', 'Chức danh', 'Tàu', 'Điện thoại', 'CCCD', 'Ngày sinh', 'Tình trạng', 'Chứng chỉ gần hết hạn'], rows, 'Không có thuyền viên phù hợp.'), { flush: true, toolbar: toolbar });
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
      (leave ? ' <span class="badge warn">Nghỉ ' + fmtDate(leave.from) + ' – ' + fmtDate(leave.to) + '</span>' : '') + '</div></div></div></section>';

    var personal = dl([['Mã thuyền viên', esc(c.crewId)], ['Họ tên', esc(c.fullName)], ['Giới tính', esc(c.gender)], ['Ngày sinh', fmtDate(c.dob)], ['Số CCCD', esc(c.doc)],
      ['Quốc tịch', esc(c.nationality)], ['Điện thoại', c.phone ? '<a href="tel:' + esc(String(c.phone).replace(/\s/g, '')) + '">' + esc(c.phone) + '</a>' : '']]);
    var work = dl([['Tàu', shipLink(c.shipCode)], ['Chức danh', esc(c.position)], ['Kiêm nhiệm', esc((c.concurrentRoles || []).join(', '))], ['Bộ phận', esc(c.department)],
      ['Tình trạng', esc(statusVi(c.employmentStatus))], ['Ngày vào làm', fmtDate(c.hireDate)], ['Ngày nghỉ việc', fmtDate(c.terminationDate)]]);
    var contract = dl([['Số hợp đồng', esc(c.contractNumber)], ['Loại hợp đồng', esc(c.contractType)], ['Ngày ký', fmtDate(c.contractSigned)], ['Bắt đầu', fmtDate(c.contractStart)],
      ['Kết thúc', c.contractEnd ? fmtDate(c.contractEnd) + ' ' + expiryBadge(c.contractEnd) : (c.contractStart ? 'Không thời hạn' : '')]]);
    var certTable = table(['Chứng chỉ', 'Số hiệu', 'Nơi cấp', 'Ngày cấp', 'Hết hạn', 'Tình trạng'], crewCerts(c).map(function (x) {
      return { cells: ['<b>' + esc(x.name) + '</b>', esc(x.number), esc(x.issuer), fmtDate(x.issued), { html: fmtDate(x.expiry), v: sortKeyDate(x.expiry), cls: 'nowrap' }, expiryBadge(x.expiry)] };
    }), 'Chưa có chứng chỉ.');
    h += '<div class="grid cols-2 mb">' + panel('Thông tin cá nhân', personal) + panel('Công việc', work) + '</div>';
    h += '<div class="grid cols-1-2">' + panel('Hợp đồng lao động', contract) + panel('Bằng cấp & chứng chỉ', certTable, { flush: true }) + '</div>';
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
        return { href: '#/thuyen-vien/' + encodeURIComponent(x.crewId), cells: [cell, esc(x.role || (c && c.position)), state.leaveMap[x.crewId] ? '<span class="badge warn">Đang nghỉ phép</span>' : ''] };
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
      panel('Thuyền viên (' + crew.length + ')', table(['Họ tên', 'Chức danh', 'Tàu', 'Điện thoại', 'CCCD', 'Tình trạng'], crew.map(function (c) {
        return { href: '#/thuyen-vien/' + encodeURIComponent(c.crewId), cells: [personCell(c), esc(c.position), shipLink(c.shipCode), { html: esc(c.phone), cls: 'nowrap' }, { html: esc(c.doc), cls: 'nowrap' }, statusBadge(c)] };
      }), 'Không thấy thuyền viên nào.'), { flush: true, cls: 'mb' }) +
      panel('Giấy tờ (' + docs.length + ')', table(['Tàu', 'Tên giấy tờ', 'Số hiệu', 'Hết hạn', 'Tình trạng', 'File'], docs.map(function (d) {
        return { cells: [shipLink(d.shipCode), '<b>' + esc(d.docName) + '</b>', esc(d.docNumber), { html: fmtDate(d.expiryDate), cls: 'nowrap' }, expiryBadge(d.expiryDate), fileLinks(d.files)] };
      }), 'Không thấy giấy tờ nào.'), { flush: true });
  };

  // =====================================================================
  //  ĐIỀU HƯỚNG & MENU
  // =====================================================================
  var MENU = [
    { group: 'Tổng quan' },
    { path: 'dashboard', label: 'Bảng điều khiển', ico: 'home' },
    { group: 'Quản lý' },
    { path: 'tau', label: 'Đội tàu', ico: 'ship' },
    { path: 'thuyen-vien', label: 'Thuyền viên', ico: 'users' },
    { path: 'giay-to', label: 'Hồ sơ giấy tờ', ico: 'file' },
    { path: 'chuyen-hom-nay', label: 'Chuyến hôm nay', ico: 'calendar' },
    { group: 'Theo dõi' },
    { path: 'canh-bao', label: 'Hạn & cảnh báo', ico: 'bell', badge: function () { return allDeadlines().filter(function (x) { return x.state === 'overdue'; }).length; } },
    { path: 'kiem-tra', label: 'Chất lượng dữ liệu', ico: 'shield' }
  ];
  function route() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    var parts = h.split('/');
    var p = decodeURIComponent(parts[0] || 'dashboard'), arg = decodeURIComponent(parts.slice(1).join('/'));
    var map = { dashboard: 'dashboard', tau: arg ? 'ship' : 'ships', 'thuyen-vien': arg ? 'person' : 'crew', 'giay-to': 'docs', 'canh-bao': 'alerts', 'chuyen-hom-nay': 'today', 'kiem-tra': 'quality', 'tim-kiem': 'search' };
    return { section: map[p] ? p : 'dashboard', page: map[p] || 'dashboard', arg: arg };
  }
  function renderMenu(section) {
    document.getElementById('menu').innerHTML = MENU.map(function (m) {
      if (m.group) return '<div class="menu-group">' + m.group + '</div>';
      var n = m.badge && state.loadedAt ? m.badge() : 0;
      return '<a class="menu-item' + (section === m.path ? ' active' : '') + '" href="#/' + m.path + '">' + icon(m.ico) + '<span>' + m.label + '</span>' + (n ? '<span class="count">' + n + '</span>' : '') + '</a>';
    }).join('');
    document.getElementById('sidebar-meta').textContent = settings.demo ? 'Đang xem dữ liệu mẫu' : (state.loadedAt ? 'Cập nhật lúc ' + state.loadedAt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '');
  }
  function showBanner() {
    var b = document.getElementById('banner'), msgs = [];
    if (settings.demo) msgs.push(settings.useDemo ? 'Đang xem <b>dữ liệu mẫu</b> vì ô "Dùng dữ liệu mẫu" đang được chọn trong <b>Cài đặt kết nối</b>.' : 'Đang xem <b>dữ liệu mẫu</b>. Mở <b>Cài đặt kết nối</b> (cuối menu bên trái) để nhập link và token của API.');
    state.errors.forEach(function (e) { msgs.push('<span class="err">' + esc(e) + '</span>'); });
    b.innerHTML = msgs.join('<br>');
    b.hidden = !msgs.length;
  }
  function setStatus(t, cls) { var el = document.getElementById('status'); el.textContent = t; el.className = 'sync ' + (cls || ''); }

  var $view = document.getElementById('view');
  function render(keepFocus) {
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
    if (k && e.target.tagName === 'SELECT') { state.f[k] = e.target.value; render(); }
  });
  var timer;
  $view.addEventListener('input', function (e) {
    var k = e.target.getAttribute('data-f');
    if (!k || e.target.tagName !== 'INPUT') return;
    state.f[k] = e.target.value;
    clearTimeout(timer); timer = setTimeout(function () { render(true); }, 200);
  });
  $view.addEventListener('click', function (e) {
    var b = e.target.closest('[data-set]');
    if (b) { state.f[b.getAttribute('data-set')] = b.getAttribute('data-val'); render(); return; }
    var t = e.target.closest('[data-tab]');
    if (t) { state.tab[t.getAttribute('data-tab')] = t.getAttribute('data-val'); render(); return; }
    var th = e.target.closest('th');
    if (th) { sortTable(th); return; }
    var tr = e.target.closest('tr[data-href]');
    if (tr && !e.target.closest('a')) location.hash = tr.getAttribute('data-href');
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

  document.getElementById('btn-reload').addEventListener('click', loadAll);
  document.getElementById('btn-menu').addEventListener('click', function () { document.body.classList.toggle('menu-open'); });
  document.getElementById('backdrop').addEventListener('click', function () { document.body.classList.remove('menu-open'); });

  var dlg = document.getElementById('settings'), form = document.getElementById('settings-form');
  document.getElementById('btn-settings').addEventListener('click', function () {
    ['apiUrl', 'apiToken', 'expiryWarningDays'].forEach(function (k) { form.elements[k].value = settings[k]; });
    form.elements.demo.checked = settings.useDemo;
    dlg.showModal();
  });
  form.elements.apiUrl.addEventListener('input', function () { if (form.elements.apiUrl.value.trim()) form.elements.demo.checked = false; });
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
  document.getElementById('btn-clear').addEventListener('click', function () {
    localStorage.removeItem(STORAGE_KEY); settings = loadSettings(); dlg.close('cleared'); loadAll();
  });

  hydrateIcons(document);
  if (cfg.title) document.title = cfg.title;
  render();
  loadAll();
})();
