(function () {
  'use strict';

  var STORAGE_KEY = 'congDuLieuTau.settings.v1';
  var cfg = window.PORTAL_CONFIG || {};
  var state = {
    view: 'overview',
    ships: [],      // danh sách tàu đã gộp
    documents: [],
    crew: [],
    errors: [],
    loadedAt: null,
    filters: { expiringShip: '', expiringType: 'all', crewShip: '', search: '' }
  };

  // ---------- Cài đặt ----------
  function loadSettings() {
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); } catch (e) { saved = {}; }
    return {
      giayToApiUrl: saved.giayToApiUrl || cfg.giayToApiUrl || '',
      nhanSuApiUrl: saved.nhanSuApiUrl || cfg.nhanSuApiUrl || '',
      giayToToken: saved.giayToToken || '',
      nhanSuToken: saved.nhanSuToken || '',
      expiryWarningDays: Number(saved.expiryWarningDays || cfg.expiryWarningDays || 60),
      demo: saved.demo === undefined ? !(cfg.giayToApiUrl || cfg.nhanSuApiUrl) : !!saved.demo
    };
  }
  var settings = loadSettings();

  function saveSettings(s) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    settings = loadSettings();
  }

  // ---------- Tiện ích ----------
  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function normCode(v) { return String(v || '').trim().toUpperCase(); }
  function normText(v) {
    return String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
  }

  // Nhận yyyy-MM-dd, dd/MM/yyyy, dd-MM-yyyy hoặc chuỗi ngày ISO.
  function parseDate(v) {
    if (!v) return null;
    var s = String(v).trim();
    var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
    var d = new Date(s);
    return isNaN(d) ? null : d;
  }
  function fmtDate(v) {
    var d = parseDate(v);
    if (!d) return esc(v || '');
    return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear();
  }
  function daysLeft(v) {
    var d = parseDate(v);
    if (!d) return null;
    var today = new Date(); today.setHours(0, 0, 0, 0);
    return Math.round((d - today) / 86400000);
  }
  function expiryBadge(v) {
    var n = daysLeft(v);
    if (n === null) return '<span class="badge muted">Không rõ</span>';
    if (n < 0) return '<span class="badge danger">Quá hạn ' + (-n) + ' ngày</span>';
    if (n <= settings.expiryWarningDays) return '<span class="badge warn">Còn ' + n + ' ngày</span>';
    return '<span class="badge ok">Còn hạn</span>';
  }
  function safeLink(url) {
    return /^https:\/\//i.test(String(url || '')) ? '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Mở</a>' : '';
  }
  function shipName(code) {
    var s = state.shipMap[normCode(code)];
    return s ? s.shipName : '';
  }
  function shipLabel(code) {
    if (!code) return '<span class="muted">Chưa gán tàu</span>';
    var n = shipName(code);
    return esc(code) + (n ? ' · ' + esc(n) : '');
  }

  // ---------- Tải dữ liệu ----------
  function fetchSystem(name, url, token) {
    if (settings.demo) return Promise.resolve(window.DEMO_DATA[name]);
    if (!url) return Promise.reject(new Error('Chưa nhập link Web App.'));
    var full = url + (url.indexOf('?') >= 0 ? '&' : '?') + 'token=' + encodeURIComponent(token || '');
    return fetch(full, { redirect: 'follow' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      })
      .then(function (text) {
        var json;
        try { json = JSON.parse(text); } catch (e) {
          throw new Error('Không nhận được JSON. Kiểm tra Web App đã triển khai với quyền "Anyone" chưa.');
        }
        if (!json.ok) throw new Error(json.error || 'Lỗi không rõ');
        return json;
      });
  }

  function loadAll() {
    setStatus('Đang tải…');
    state.errors = [];
    var p1 = fetchSystem('giayto', settings.giayToApiUrl, settings.giayToToken)
      .catch(function (e) { state.errors.push('Giấy tờ: ' + e.message); return null; });
    var p2 = fetchSystem('nhansu', settings.nhanSuApiUrl, settings.nhanSuToken)
      .catch(function (e) { state.errors.push('Nhân sự: ' + e.message); return null; });
    return Promise.all([p1, p2]).then(function (res) {
      merge(res[0], res[1]);
      state.loadedAt = new Date();
      setStatus((settings.demo ? 'Dữ liệu mẫu · ' : '') + 'Cập nhật ' + state.loadedAt.toLocaleTimeString('vi-VN'));
      render();
    });
  }

  function merge(gt, ns) {
    var ships = (gt && gt.data && gt.data.ships) || [];
    var docs = (gt && gt.data && gt.data.documents) || [];
    var crew = (ns && ns.data && ns.data.crew) || [];

    var map = {};
    ships.forEach(function (s) {
      var code = normCode(s.shipCode);
      if (!code) return;
      map[code] = Object.assign({}, s, { shipCode: code, fromGiayTo: true });
    });
    // Tàu chỉ có trong hệ thống nhân sự vẫn được hiển thị, đánh dấu để kiểm tra.
    crew.forEach(function (c) {
      var code = normCode(c.shipCode);
      if (code && !map[code]) map[code] = { shipCode: code, shipName: '', fromGiayTo: false };
    });

    state.shipMap = map;
    state.ships = Object.keys(map).sort().map(function (k) { return map[k]; });
    state.documents = docs.map(function (d) { return Object.assign({}, d, { shipCode: normCode(d.shipCode) }); });
    state.crew = crew.map(function (c) { return Object.assign({}, c, { shipCode: normCode(c.shipCode) }); });
  }

  // ---------- Giao diện ----------
  var $view = document.getElementById('view');

  function setStatus(t) { document.getElementById('status').textContent = t; }

  function showBanner() {
    var b = document.getElementById('banner');
    var msgs = [];
    if (settings.demo) msgs.push('Đang xem <b>dữ liệu mẫu</b>. Vào <b>Cài đặt</b> để nhập link và token của 2 hệ thống.');
    state.errors.forEach(function (e) { msgs.push('<span class="err">' + esc(e) + '</span>'); });
    b.innerHTML = msgs.join('<br>');
    b.hidden = msgs.length === 0;
  }

  function shipOptions(selected, includeNone) {
    var html = '<option value="">Tất cả tàu</option>';
    state.ships.forEach(function (s) {
      html += '<option value="' + esc(s.shipCode) + '"' + (s.shipCode === selected ? ' selected' : '') + '>' +
        esc(s.shipCode) + (s.shipName ? ' · ' + esc(s.shipName) : '') + '</option>';
    });
    if (includeNone) html += '<option value="__none"' + (selected === '__none' ? ' selected' : '') + '>Chưa gán tàu</option>';
    return html;
  }

  function table(headers, rows, empty) {
    if (!rows.length) return '<p class="empty">' + (empty || 'Không có dữ liệu.') + '</p>';
    return '<div class="table-wrap"><table><thead><tr>' +
      headers.map(function (h) { return '<th>' + h + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }

  function expiringItems() {
    var limit = settings.expiryWarningDays;
    var items = [];
    state.documents.forEach(function (d) {
      var n = daysLeft(d.expiryDate);
      if (n !== null && n <= limit) items.push({ kind: 'doc', days: n, shipCode: d.shipCode, name: d.docName, ref: d.docNumber, date: d.expiryDate, link: d.link });
    });
    state.crew.forEach(function (c) {
      var n = daysLeft(c.certExpiry);
      if (n !== null && n <= limit) items.push({ kind: 'crew', days: n, shipCode: c.shipCode, name: 'Chứng chỉ của ' + c.fullName, ref: c.crewId, date: c.certExpiry });
    });
    return items.sort(function (a, b) { return a.days - b.days; });
  }

  var views = {
    overview: function () {
      var exp = expiringItems();
      var overdue = exp.filter(function (x) { return x.days < 0; }).length;
      var cards =
        '<div class="cards">' +
        card('Số tàu', state.ships.length) +
        card('Giấy tờ', state.documents.length) +
        card('Thuyền viên', state.crew.length) +
        card('Sắp hết hạn', exp.length - overdue, 'warn') +
        card('Đã quá hạn', overdue, 'danger') +
        '</div>';
      var rows = state.ships.map(function (s) {
        var docs = state.documents.filter(function (d) { return d.shipCode === s.shipCode; });
        var crew = state.crew.filter(function (c) { return c.shipCode === s.shipCode; });
        var shipExp = exp.filter(function (x) { return x.shipCode === s.shipCode; });
        var bad = shipExp.filter(function (x) { return x.days < 0; }).length;
        return '<tr>' +
          '<td><b>' + esc(s.shipCode) + '</b></td>' +
          '<td>' + (esc(s.shipName) || '<span class="muted">Không có trong hệ thống giấy tờ</span>') + '</td>' +
          '<td>' + esc(s.type || '') + '</td>' +
          '<td>' + esc(s.status || '') + '</td>' +
          '<td class="num">' + docs.length + '</td>' +
          '<td class="num"><a href="#" data-go-crew="' + esc(s.shipCode) + '">' + crew.length + '</a></td>' +
          '<td>' + (bad ? '<span class="badge danger">' + bad + ' quá hạn</span> ' : '') +
          (shipExp.length - bad ? '<span class="badge warn">' + (shipExp.length - bad) + ' sắp hết</span>' : '') +
          (!shipExp.length ? '<span class="badge ok">Ổn</span>' : '') + '</td>' +
          '</tr>';
      });
      return cards + table(['Mã tàu', 'Tên tàu', 'Loại', 'Trạng thái', 'Giấy tờ', 'Thuyền viên', 'Cảnh báo'], rows);
    },

    expiring: function () {
      var f = state.filters;
      var items = expiringItems().filter(function (x) {
        if (f.expiringShip && x.shipCode !== f.expiringShip) return false;
        if (f.expiringType !== 'all' && x.kind !== f.expiringType) return false;
        return true;
      });
      var controls = '<div class="controls">' +
        '<select data-filter="expiringShip">' + shipOptions(f.expiringShip) + '</select>' +
        '<select data-filter="expiringType">' +
        opt('all', 'Tất cả', f.expiringType) + opt('doc', 'Giấy tờ tàu', f.expiringType) + opt('crew', 'Chứng chỉ thuyền viên', f.expiringType) +
        '</select>' +
        '<span class="muted">Hiển thị mục đã quá hạn hoặc còn ≤ ' + settings.expiryWarningDays + ' ngày</span></div>';
      var rows = items.map(function (x) {
        return '<tr><td>' + expiryBadge(x.date) + '</td><td>' + fmtDate(x.date) + '</td>' +
          '<td>' + (x.kind === 'doc' ? 'Giấy tờ' : 'Thuyền viên') + '</td>' +
          '<td>' + esc(x.name) + '</td><td>' + esc(x.ref || '') + '</td>' +
          '<td>' + shipLabel(x.shipCode) + '</td><td>' + safeLink(x.link) + '</td></tr>';
      });
      return controls + table(['Tình trạng', 'Hết hạn', 'Loại', 'Tên', 'Số hiệu / Mã', 'Tàu', 'File'], rows, 'Không có mục nào sắp hết hạn.');
    },

    crew: function () {
      var f = state.filters;
      var list = state.crew.filter(function (c) {
        if (f.crewShip === '__none') return !c.shipCode;
        return !f.crewShip || c.shipCode === f.crewShip;
      });
      var controls = '<div class="controls"><select data-filter="crewShip">' + shipOptions(f.crewShip, true) + '</select>' +
        '<span class="muted">' + list.length + ' thuyền viên</span></div>';
      var docsBlock = '';
      if (f.crewShip && f.crewShip !== '__none') {
        var docs = state.documents.filter(function (d) { return d.shipCode === f.crewShip; });
        docsBlock = '<h3>Giấy tờ của tàu ' + esc(f.crewShip) + '</h3>' + table(['Tên giấy tờ', 'Số hiệu', 'Nơi cấp', 'Hết hạn', 'Tình trạng', 'File'],
          docs.map(function (d) {
            return '<tr><td>' + esc(d.docName) + '</td><td>' + esc(d.docNumber) + '</td><td>' + esc(d.issuer) + '</td>' +
              '<td>' + fmtDate(d.expiryDate) + '</td><td>' + expiryBadge(d.expiryDate) + '</td><td>' + safeLink(d.link) + '</td></tr>';
          }), 'Tàu này chưa có giấy tờ trong hệ thống.');
      }
      var rows = list.map(function (c) {
        return '<tr><td>' + esc(c.crewId) + '</td><td><b>' + esc(c.fullName) + '</b></td><td>' + esc(c.position) + '</td>' +
          '<td>' + shipLabel(c.shipCode) + '</td><td>' + fmtDate(c.signOnDate) + '</td><td>' + esc(c.status) + '</td>' +
          '<td>' + (c.certExpiry ? fmtDate(c.certExpiry) + ' ' + expiryBadge(c.certExpiry) : '') + '</td></tr>';
      });
      return controls + '<h3>Thuyền viên</h3>' + table(['Mã', 'Họ tên', 'Chức danh', 'Tàu', 'Xuống tàu', 'Trạng thái', 'Hạn chứng chỉ'], rows) + docsBlock;
    },

    search: function () {
      var q = normText(state.filters.search).trim();
      var controls = '<div class="controls"><input id="search-box" type="search" placeholder="Tìm tàu, giấy tờ, thuyền viên, số hiệu…" value="' +
        esc(state.filters.search) + '" autofocus></div>';
      if (q.length < 2) return controls + '<p class="empty">Nhập ít nhất 2 ký tự.</p>';
      function hit(obj) {
        return Object.keys(obj).some(function (k) { return normText(obj[k]).indexOf(q) >= 0; });
      }
      var ships = state.ships.filter(hit);
      var docs = state.documents.filter(function (d) { return hit(d) || normText(shipName(d.shipCode)).indexOf(q) >= 0; });
      var crew = state.crew.filter(function (c) { return hit(c) || normText(shipName(c.shipCode)).indexOf(q) >= 0; });
      return controls +
        '<h3>Tàu (' + ships.length + ')</h3>' + table(['Mã tàu', 'Tên tàu', 'IMO', 'Loại'], ships.map(function (s) {
          return '<tr><td><a href="#" data-go-crew="' + esc(s.shipCode) + '">' + esc(s.shipCode) + '</a></td><td>' + esc(s.shipName) + '</td><td>' + esc(s.imo || '') + '</td><td>' + esc(s.type || '') + '</td></tr>';
        }), 'Không thấy tàu nào.') +
        '<h3>Giấy tờ (' + docs.length + ')</h3>' + table(['Tên giấy tờ', 'Số hiệu', 'Tàu', 'Hết hạn', 'Tình trạng'], docs.map(function (d) {
          return '<tr><td>' + esc(d.docName) + '</td><td>' + esc(d.docNumber) + '</td><td>' + shipLabel(d.shipCode) + '</td><td>' + fmtDate(d.expiryDate) + '</td><td>' + expiryBadge(d.expiryDate) + '</td></tr>';
        }), 'Không thấy giấy tờ nào.') +
        '<h3>Thuyền viên (' + crew.length + ')</h3>' + table(['Mã', 'Họ tên', 'Chức danh', 'Tàu', 'Trạng thái'], crew.map(function (c) {
          return '<tr><td>' + esc(c.crewId) + '</td><td>' + esc(c.fullName) + '</td><td>' + esc(c.position) + '</td><td>' + shipLabel(c.shipCode) + '</td><td>' + esc(c.status) + '</td></tr>';
        }), 'Không thấy thuyền viên nào.');
    },

    // Kiểm tra mã tàu giữa 2 hệ thống: chỗ nào không khớp thì cổng không ghép được.
    check: function () {
      var onlyCrew = state.ships.filter(function (s) { return !s.fromGiayTo; });
      var shipsNoCrew = state.ships.filter(function (s) {
        return s.fromGiayTo && !state.crew.some(function (c) { return c.shipCode === s.shipCode; });
      });
      var docsUnknown = state.documents.filter(function (d) { return !d.shipCode || !(state.shipMap[d.shipCode] && state.shipMap[d.shipCode].fromGiayTo); });
      var crewNoShip = state.crew.filter(function (c) { return !c.shipCode; });
      var dupIds = {};
      state.crew.forEach(function (c) { var k = normCode(c.crewId); if (k) dupIds[k] = (dupIds[k] || 0) + 1; });
      var dups = Object.keys(dupIds).filter(function (k) { return dupIds[k] > 1; });

      function list(title, arr, fmt, okMsg) {
        return '<section class="check"><h3>' + title + ' <span class="badge ' + (arr.length ? 'warn' : 'ok') + '">' + arr.length + '</span></h3>' +
          (arr.length ? '<ul>' + arr.map(function (x) { return '<li>' + fmt(x) + '</li>'; }).join('') + '</ul>' : '<p class="muted">' + okMsg + '</p>') + '</section>';
      }
      return '<p>Trang này giúp anh kiểm tra <b>mã tàu</b> có thống nhất giữa 2 hệ thống không. Mã được so sánh không phân biệt hoa thường và khoảng trắng.</p>' +
        list('Mã tàu có trong nhân sự nhưng không có trong hệ thống giấy tờ', onlyCrew, function (s) { return esc(s.shipCode); }, 'Không có. Tốt.') +
        list('Giấy tờ có mã tàu không có trong danh sách tàu', docsUnknown, function (d) { return esc(d.docName) + ' (mã tàu: "' + esc(d.shipCode) + '")'; }, 'Không có. Tốt.') +
        list('Tàu chưa có thuyền viên nào trong hệ thống nhân sự', shipsNoCrew, function (s) { return esc(s.shipCode) + ' · ' + esc(s.shipName); }, 'Tàu nào cũng có thuyền viên.') +
        list('Thuyền viên chưa gán mã tàu', crewNoShip, function (c) { return esc(c.crewId) + ' · ' + esc(c.fullName); }, 'Không có.') +
        list('Mã thuyền viên bị trùng', dups, function (k) { return esc(k) + ' (' + dupIds[k] + ' dòng)'; }, 'Không có.');
    }
  };

  function card(label, value, tone) {
    return '<div class="card ' + (tone || '') + '"><div class="card-value">' + value + '</div><div class="card-label">' + label + '</div></div>';
  }
  function opt(v, label, sel) {
    return '<option value="' + v + '"' + (v === sel ? ' selected' : '') + '>' + label + '</option>';
  }

  function render() {
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('active', t.dataset.view === state.view);
    });
    showBanner();
    $view.innerHTML = views[state.view]();
    var box = document.getElementById('search-box');
    if (box) {
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    }
  }

  // ---------- Sự kiện ----------
  document.querySelector('.tabs').addEventListener('click', function (e) {
    var t = e.target.closest('.tab');
    if (!t) return;
    state.view = t.dataset.view;
    render();
  });

  $view.addEventListener('change', function (e) {
    var key = e.target.dataset.filter;
    if (key) { state.filters[key] = e.target.value; render(); }
  });
  var searchTimer;
  $view.addEventListener('input', function (e) {
    if (e.target.id !== 'search-box') return;
    state.filters.search = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(render, 200);
  });
  $view.addEventListener('click', function (e) {
    var a = e.target.closest('[data-go-crew]');
    if (!a) return;
    e.preventDefault();
    state.filters.crewShip = a.dataset.goCrew;
    state.view = 'crew';
    render();
  });

  document.getElementById('btn-reload').addEventListener('click', loadAll);

  var dlg = document.getElementById('settings');
  var form = document.getElementById('settings-form');
  document.getElementById('btn-settings').addEventListener('click', function () {
    ['giayToApiUrl', 'nhanSuApiUrl', 'giayToToken', 'nhanSuToken', 'expiryWarningDays'].forEach(function (k) {
      form.elements[k].value = settings[k];
    });
    form.elements.demo.checked = settings.demo;
    dlg.showModal();
  });
  dlg.addEventListener('close', function () {
    if (dlg.returnValue !== 'save') return;
    saveSettings({
      giayToApiUrl: form.elements.giayToApiUrl.value.trim(),
      nhanSuApiUrl: form.elements.nhanSuApiUrl.value.trim(),
      giayToToken: form.elements.giayToToken.value.trim(),
      nhanSuToken: form.elements.nhanSuToken.value.trim(),
      expiryWarningDays: Number(form.elements.expiryWarningDays.value) || 60,
      demo: form.elements.demo.checked
    });
    loadAll();
  });
  document.getElementById('btn-clear').addEventListener('click', function () {
    localStorage.removeItem(STORAGE_KEY);
    settings = loadSettings();
    dlg.close('cleared');
    loadAll();
  });

  document.getElementById('app-title').textContent = cfg.title || 'Cổng dữ liệu tàu';
  document.title = cfg.title || 'Cổng dữ liệu tàu';
  state.shipMap = {};
  loadAll();
})();
