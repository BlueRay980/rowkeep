(function () {
  'use strict';
  if (window.ROWKEEP_FRAMED) return; // inside another site's frame: theme.js hid the page, so don't start
  var KEY = 'rowkeep:v1';
  var UNDO_KEY = 'rowkeep:v1:undo';  // the tables as they were before the last restore, kept an hour
  var UNDO_MS = 60 * 60 * 1000;
  var MAX_BACKUP_BYTES = 10 * 1024 * 1024;
  var BACKUP_NUDGE_MS = 30 * 24 * 60 * 60 * 1000;
  // The text reader is served from this site, pinned to one checked version (see vendor/README.md).
  // Nothing is loaded from any other site, and the page's security policy blocks it if something tries.
  var OCR_BASE = new URL('vendor/tesseract-5.1.1/', location.href).href;
  var FILLS = [
    ['none', "Don't fill"], ['merchant', 'Merchant'], ['date', 'Date'], ['total', 'Total'],
    ['subtotal', 'Subtotal'], ['tax', 'Tax'], ['tip', 'Tip'], ['payment', 'Payment method']
  ];
  var TYPES = [['text', 'Text'], ['date', 'Date'], ['money', 'Money']];
  var FILL_TYPE = { date: 'date', total: 'money', subtotal: 'money', tax: 'money', tip: 'money' };

  function $(s) { return document.querySelector(s); }
  function uid() { return Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4); }
  function el(tag, props, kids) {
    var e = document.createElement(tag);
    if (props) for (var k in props) {
      if (k === 'text') e.textContent = props[k];
      else if (k === 'class') e.className = props[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), props[k]);
      else if (k in e && k !== 'list') e[k] = props[k];
      else e.setAttribute(k, props[k]);
    }
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }

  // ---------- state ----------
  function defaultTable(name) {
    return {
      id: uid(), name: name || 'Expenses', rows: [],
      columns: [
        { id: uid(), name: 'Date', type: 'date', fill: 'date' },
        { id: uid(), name: 'Merchant', type: 'text', fill: 'merchant' },
        { id: uid(), name: 'Category', type: 'text', fill: 'none' },
        { id: uid(), name: 'Total', type: 'money', fill: 'total' }
      ]
    };
  }
  function fresh() {
    var t = defaultTable();
    return { version: 1, activeId: t.id, tables: [t], settings: { includeHeader: true, clearAfterCopy: false } };
  }
  // Rebuild saved or restored data into exactly the shape the app expects. A damaged or hostile
  // backup then can't crash the app on every launch (locking the user out of their tables) or
  // smuggle in anything beyond tables, columns, rows and settings.
  var TYPE_IDS = TYPES.map(function (x) { return x[0]; });
  var FILL_IDS = FILLS.map(function (x) { return x[0]; });
  var ID_RE = /^[a-z0-9]{1,40}$/i;
  function str(v, max) {
    if (typeof v === 'number' && isFinite(v)) v = String(v);
    return typeof v === 'string' ? v.slice(0, max) : '';
  }
  function obj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
  function clean(s) {
    if (!obj(s) || !Array.isArray(s.tables)) return null;
    function ids() {
      var seen = Object.create(null);
      return function (v) {
        v = typeof v === 'string' && ID_RE.test(v) && !seen[v] ? v : uid();
        seen[v] = true; return v;
      };
    }
    var tableId = ids();
    var tables = s.tables.filter(obj).map(function (t) {
      var colId = ids(), rowId = ids();
      var columns = (Array.isArray(t.columns) ? t.columns : []).filter(obj).map(function (c) {
        return {
          id: colId(c.id), name: str(c.name, 30) || 'Column',
          type: TYPE_IDS.indexOf(c.type) >= 0 ? c.type : 'text',
          fill: FILL_IDS.indexOf(c.fill) >= 0 ? c.fill : 'none'
        };
      });
      if (!columns.length) columns = defaultTable().columns;
      var rows = (Array.isArray(t.rows) ? t.rows : []).filter(obj).map(function (r) {
        var values = {}, src = obj(r.values) ? r.values : {};
        columns.forEach(function (c) {
          if (Object.prototype.hasOwnProperty.call(src, c.id)) values[c.id] = str(src[c.id], 500);
        });
        var created = typeof r.created === 'number' && isFinite(r.created) ? r.created : Date.now();
        return { id: rowId(r.id), created: created, values: values };
      });
      return { id: tableId(t.id), name: str(t.name, 40) || 'Untitled', columns: columns, rows: rows };
    });
    if (!tables.length) return null;
    var set = obj(s.settings) ? s.settings : {};
    var settings = {
      includeHeader: typeof set.includeHeader === 'boolean' ? set.includeHeader : true,
      clearAfterCopy: set.clearAfterCopy === true
    };
    if (['auto', 'light', 'dark'].indexOf(set.theme) >= 0) settings.theme = set.theme;
    if (typeof set.lastBackup === 'number' && isFinite(set.lastBackup)) settings.lastBackup = set.lastBackup;
    if (set.copyNoticeSeen === true) settings.copyNoticeSeen = true;
    var active = tables.some(function (t) { return t.id === s.activeId; }) ? s.activeId : tables[0].id;
    return { version: 1, activeId: active, tables: tables, settings: settings };
  }
  function load() {
    try {
      var s = clean(JSON.parse(localStorage.getItem(KEY)));
      if (s) return s;
    } catch (e) {}
    return fresh();
  }
  var state = load();
  var selected = new Set();

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { toast("Couldn't save. Storage may be full; export a backup."); }
  }
  function table() {
    var t = state.tables.find(function (x) { return x.id === state.activeId; });
    if (!t) { t = state.tables[0]; state.activeId = t.id; }
    return t;
  }

  // ---------- formatting ----------
  function normMoney(v) {
    var s = String(v == null ? '' : v).replace(/[$,\s]/g, '');
    if (s === '') return '';
    var n = parseFloat(s);
    return isNaN(n) ? String(v).trim() : n.toFixed(2);
  }
  function showMoney(v) {
    if (v === '' || v == null) return '';
    var n = parseFloat(v);
    if (isNaN(n)) return v;
    return (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function showDate(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || '');
    return m ? (+m[2]) + '/' + (+m[3]) + '/' + m[1].slice(2) : (v || '');
  }

  // ---------- render ----------
  function render() {
    var t = table();
    var pick = $('#tablePick');
    pick.innerHTML = '';
    state.tables.forEach(function (x) { pick.appendChild(el('option', { value: x.id, text: x.name })); });
    pick.appendChild(el('option', { value: '__new', text: '+ New table…' }));
    pick.value = t.id;

    selected.forEach(function (id) { if (!t.rows.some(function (r) { return r.id === id; })) selected.delete(id); });

    var has = t.rows.length > 0;
    $('#gridWrap').classList.toggle('hidden', !has);
    $('#empty').classList.toggle('hidden', has);

    var moneyCols = t.columns.filter(function (c) { return c.type === 'money'; });
    var sumCol = moneyCols.find(function (c) { return c.fill === 'total'; }) || moneyCols[moneyCols.length - 1];
    var summary = $('#summary');
    summary.innerHTML = '';
    if (has) {
      summary.appendChild(el('span', null, [el('b', { text: String(t.rows.length) }), t.rows.length === 1 ? ' row' : ' rows']));
      if (sumCol) {
        var tot = t.rows.reduce(function (a, r) { var n = parseFloat(r.values[sumCol.id]); return a + (isNaN(n) ? 0 : n); }, 0);
        summary.appendChild(el('span', null, [sumCol.name + ' ', el('b', { text: showMoney(tot.toFixed(2)) })]));
      }
    }

    var thead = $('#grid thead'), tbody = $('#grid tbody'), tfoot = $('#grid tfoot');
    thead.innerHTML = ''; tbody.innerHTML = ''; tfoot.innerHTML = '';
    var allBox = el('input', { type: 'checkbox', 'aria-label': 'Select all rows' });
    allBox.checked = has && selected.size === t.rows.length;
    allBox.indeterminate = selected.size > 0 && selected.size < t.rows.length;
    allBox.addEventListener('change', function () {
      if (allBox.checked) t.rows.forEach(function (r) { selected.add(r.id); }); else selected.clear();
      render();
    });
    var hr = el('tr', null, [el('th', { class: 'sel' }, [allBox])]);
    t.columns.forEach(function (c) { hr.appendChild(el('th', { class: c.type === 'money' ? 'money' : '', text: c.name })); });
    thead.appendChild(hr);

    t.rows.forEach(function (r) {
      var box = el('input', { type: 'checkbox', 'aria-label': 'Select row' });
      box.checked = selected.has(r.id);
      box.addEventListener('click', function (e) { e.stopPropagation(); });
      box.addEventListener('change', function () { box.checked ? selected.add(r.id) : selected.delete(r.id); render(); });
      var tr = el('tr', { class: selected.has(r.id) ? 'picked' : '', onclick: function () { openRow(r); } },
        [el('td', { class: 'sel', onclick: function (e) { e.stopPropagation(); box.click(); } }, [box])]);
      t.columns.forEach(function (c) {
        var v = r.values[c.id];
        var shown = c.type === 'money' ? showMoney(v) : c.type === 'date' ? showDate(v) : (v || '');
        tr.appendChild(el('td', { class: (c.type === 'money' ? 'money' : '') + (shown ? '' : ' empty-cell'), text: shown || '–' }));
      });
      tbody.appendChild(tr);
    });

    if (has && moneyCols.length) {
      var fr = el('tr', null, [el('td', { class: 'sel', text: 'Σ' })]);
      t.columns.forEach(function (c) {
        if (c.type !== 'money') return fr.appendChild(el('td'));
        var s = t.rows.reduce(function (a, r) { var n = parseFloat(r.values[c.id]); return a + (isNaN(n) ? 0 : n); }, 0);
        fr.appendChild(el('td', { class: 'money', text: showMoney(s.toFixed(2)) }));
      });
      tfoot.appendChild(fr);
    }

    $('#copyLabel').textContent = selected.size ? 'Copy ' + selected.size : 'Copy';
    $('#copyBtn').disabled = !has;
  }

  // ---------- copy ----------
  // A cell starting with = + - @ runs as a formula once pasted into or opened in a spreadsheet, and
  // formulas such as IMPORTXML or HYPERLINK can send the sheet's data to another site. Prefix those
  // with ' so they stay plain text. Plain numbers such as -12.50 are left alone.
  function noFormula(s) {
    return /^[=+\-@\t\r]/.test(s) && !/^[-+]?\d+(\.\d+)?$/.test(s) ? "'" + s : s;
  }
  function cell(v) { return noFormula(String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ')); }
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (res, rej) {
      var ta = el('textarea', { value: text });
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy') ? res() : rej(); } catch (e) { rej(e); }
      ta.remove();
    });
  }
  $('#copyBtn').addEventListener('click', function () {
    var t = table();
    var rows = selected.size ? t.rows.filter(function (r) { return selected.has(r.id); }) : t.rows;
    var lines = [];
    if (state.settings.includeHeader) lines.push(t.columns.map(function (c) { return cell(c.name); }).join('\t'));
    rows.forEach(function (r) { lines.push(t.columns.map(function (c) { return cell(r.values[c.id]); }).join('\t')); });
    copyText(lines.join('\n')).then(function () {
      var copied = 'Copied ' + rows.length + (rows.length === 1 ? ' row' : ' rows') + '.';
      // Universal Clipboard: on Apple devices the copy also reaches every device signed in to the same
      // Apple Account, and a web page can't keep it local. Say so the first time.
      if (apple && !state.settings.copyNoticeSeen) {
        state.settings.copyNoticeSeen = true; save();
        toast(copied + ' Your other Apple devices can paste it too. For a copy that stays here, use Export CSV.', { ms: 8000 });
      } else {
        toast(copied + ' Paste into Excel, Sheets or Notes.');
      }
      if (state.settings.clearAfterCopy) { selected.clear(); render(); }
    }, function () { toast("Couldn't copy. Try again."); });
  });

  // ---------- row editor ----------
  var editing = null;      // row being edited, or null for new
  var dirty = {};          // fields the user typed in, so OCR doesn't overwrite them
  var scanToken = 0;
  var rowDlg = $('#rowDlg');

  function buildFields(values) {
    var t = table(), box = $('#rowFields');
    box.innerHTML = '';
    dirty = {};
    t.columns.forEach(function (c) {
      var input = el('input', {
        type: c.type === 'date' ? 'date' : 'text',
        name: c.id, value: values[c.id] || '',
        inputmode: c.type === 'money' ? 'decimal' : 'text',
        placeholder: c.type === 'money' ? '0.00' : ''
      });
      input.addEventListener('input', function () { dirty[c.id] = true; input.parentNode.classList.remove('filled'); });
      box.appendChild(el('label', { class: 'field' }, [el('span', { text: c.name }), input]));
    });
  }

  function openRow(row) {
    editing = row || null;
    scanToken++;
    $('#rowTitle').textContent = row ? 'Edit row' : 'New row';
    $('#rowDelete').classList.toggle('hidden', !row);
    $('#rowSaveNext').classList.add('hidden');
    $('#scanBox').classList.add('hidden');
    $('#rawBox').classList.add('hidden');
    var vals = {};
    if (row) vals = row.values;
    else table().columns.forEach(function (c) { if (c.fill === 'date') vals[c.id] = new Date().toLocaleDateString('en-CA'); });
    buildFields(vals);
    rowDlg.showModal();
  }

  function saveRow() {
    var t = table(), values = {};
    t.columns.forEach(function (c) {
      var v = rowDlg.querySelector('[name="' + c.id + '"]').value.trim();
      values[c.id] = c.type === 'money' ? normMoney(v) : v;
    });
    if (editing) editing.values = values;
    else t.rows.push({ id: uid(), created: Date.now(), values: values });
    save(); render();
    toast(editing ? 'Row updated' : 'Row saved');
  }

  $('#rowForm').addEventListener('submit', function (e) { e.preventDefault(); saveRow(); rowDlg.close(); });
  $('#rowSaveNext').addEventListener('click', function () { saveRow(); rowDlg.close(); $('#fileInput').click(); });
  $('#rowDelete').addEventListener('click', function () {
    if (!editing || !confirm('Delete this row?')) return;
    var t = table();
    t.rows = t.rows.filter(function (r) { return r !== editing; });
    selected.delete(editing.id);
    save(); render(); rowDlg.close(); toast('Row deleted');
  });
  $('#addBtn').addEventListener('click', function () { openRow(null); });

  // ---------- scanning ----------
  var workerPromise = null;
  var progressHook = null;
  var photoUrl = null;     // object URL of the photo on screen, released when the editor closes

  // Subresource integrity from pins.js: the browser refuses the script if its bytes differ from the
  // checked copy, and a file with no pin is not loaded at all.
  function sri(path) {
    var h = window.ROWKEEP_PINS && window.ROWKEEP_PINS[path];
    if (!/^[0-9a-f]{64}$/.test(h || '')) return null;
    var bin = '';
    for (var i = 0; i < 64; i += 2) bin += String.fromCharCode(parseInt(h.slice(i, i + 2), 16));
    return 'sha256-' + btoa(bin);
  }
  function loadScript(src, pin) {
    return new Promise(function (res, rej) {
      var integrity = sri(pin);
      if (!integrity) { rej(new Error('unpinned')); return; }
      var s = el('script', { src: src, integrity: integrity }); s.onload = res; s.onerror = function () { rej(new Error('load')); };
      document.head.appendChild(s);
    });
  }
  function getWorker() {
    if (!workerPromise) {
      workerPromise = (window.Tesseract ? Promise.resolve() : loadScript(OCR_BASE + 'tesseract.min.js', 'vendor/tesseract-5.1.1/tesseract.min.js')).then(function () {
        // Every path is set, so the reader never falls back to its default download sites.
        return Tesseract.createWorker('eng', 1, {
          workerPath: OCR_BASE + 'worker.min.js',
          corePath: OCR_BASE,
          langPath: OCR_BASE + 'lang',
          logger: function (m) { if (progressHook) progressHook(m); }
        });
      }).catch(function (e) { workerPromise = null; throw e; });
    }
    return workerPromise;
  }

  // Downscale, grayscale and stretch contrast: faster and more accurate OCR on phone photos.
  function prepImage(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var max = 2000, scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        var w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
        var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        var ctx = cv.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, w, h);
        var d = ctx.getImageData(0, 0, w, h), p = d.data, lo = 255, hi = 0, i, g;
        var hist = new Uint32Array(256);
        for (i = 0; i < p.length; i += 4) { g = (p[i] * 299 + p[i + 1] * 587 + p[i + 2] * 114) / 1000 | 0; p[i] = g; hist[g]++; }
        var n = p.length / 4, acc = 0;
        for (i = 0; i < 256; i++) { acc += hist[i]; if (acc > n * 0.02) { lo = i; break; } }
        acc = 0;
        for (i = 255; i >= 0; i--) { acc += hist[i]; if (acc > n * 0.02) { hi = i; break; } }
        var span = Math.max(1, hi - lo);
        for (i = 0; i < p.length; i += 4) {
          g = Math.max(0, Math.min(255, ((p[i] - lo) * 255 / span) | 0));
          p[i] = p[i + 1] = p[i + 2] = g;
        }
        ctx.putImageData(d, 0, 0);
        res({ canvas: cv, url: url });
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('image')); };
      img.src = url;
    });
  }

  function setScan(head, sub, pct) {
    if (head != null) $('#scanHead').textContent = head;
    if (sub != null) $('#scanSub').textContent = sub;
    if (pct != null) $('#scanBar').style.width = Math.round(pct * 100) + '%';
  }

  function applyParsed(parsed) {
    var filled = 0;
    table().columns.forEach(function (c) {
      if (c.fill === 'none' || dirty[c.id]) return;
      var v = parsed[c.fill];
      if (!v) return;
      var input = rowDlg.querySelector('[name="' + c.id + '"]');
      if (!input) return;
      input.value = c.type === 'money' ? normMoney(v) : v;
      input.parentNode.classList.add('filled');
      filled++;
    });
    return filled;
  }

  $('#scanBtn').addEventListener('click', function () { $('#fileInput').click(); });
  $('#fileInput').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    openRow(null);
    var token = scanToken;
    $('#rowTitle').textContent = 'New row from receipt';
    $('#scanBox').classList.remove('hidden');
    $('#rowSaveNext').classList.remove('hidden');
    setScan('Reading receipt…', 'Preparing photo', 0.03);

    prepImage(file).then(function (prep) {
      if (token !== scanToken) { URL.revokeObjectURL(prep.url); return; }
      photoUrl = prep.url;
      $('#scanImg').src = prep.url;
      var first = !window.Tesseract;
      setScan(null, first ? 'Loading the text reader (first time only)' : 'Starting the text reader', 0.08);
      progressHook = function (m) {
        if (token !== scanToken) return;
        if (m.status === 'recognizing text') setScan(null, 'Reading text', 0.25 + m.progress * 0.75);
        else if (/loading/.test(m.status)) setScan(null, 'Loading the text reader (first time only)', 0.08 + (m.progress || 0) * 0.15);
      };
      return getWorker().then(function (w) { return w.recognize(prep.canvas); });
    }).then(function (res) {
      if (!res || token !== scanToken) return;
      var text = res.data.text || '';
      var n = applyParsed(RowkeepParse.parseReceipt(text));
      $('#rawText').textContent = text.trim() || '(no text found)';
      $('#rawBox').classList.remove('hidden');
      setScan(n ? 'Check the highlighted fields' : "Couldn't find much",
              n ? 'Fix anything it misread, then save.' : 'Try a flatter, brighter photo, or fill it in by hand.', 1);
    }).catch(function (err) {
      if (token !== scanToken) return;
      var offline = !navigator.onLine;
      setScan("Couldn't read this receipt",
        offline ? 'The text reader needs internet the first time. Fill it in by hand for now.' : 'Fill it in by hand, or try another photo.', 0);
      console.warn(err);
    });
  });

  // ---------- table picker ----------
  $('#tablePick').addEventListener('change', function (e) {
    if (e.target.value === '__new') { newTable(); return; }
    state.activeId = e.target.value; selected.clear(); save(); render();
  });
  function newTable(copyFrom) {
    var name = prompt('Name for the new table', copyFrom ? copyFrom.name + ' copy' : 'Table ' + (state.tables.length + 1));
    if (name === null) { render(); return false; }
    var t = defaultTable(name.trim() || 'Untitled');
    if (copyFrom) t.columns = copyFrom.columns.map(function (c) { return { id: uid(), name: c.name, type: c.type, fill: c.fill }; });
    state.tables.push(t); state.activeId = t.id; selected.clear();
    save(); render(); return true;
  }

  // ---------- settings ----------
  var setDlg = $('#setDlg');
  function renderCols() {
    var t = table(), box = $('#setCols');
    box.innerHTML = '';
    t.columns.forEach(function (c, i) {
      var name = el('input', { class: 'input', value: c.name, 'aria-label': 'Column name', maxlength: 30 });
      name.addEventListener('input', function () { c.name = name.value; save(); });
      var type = el('select', { class: 'input', 'aria-label': 'Column type' },
        TYPES.map(function (o) { return el('option', { value: o[0], text: o[1] }); }));
      type.value = c.type;
      type.addEventListener('change', function () { c.type = type.value; save(); });
      var fill = el('select', { class: 'input', 'aria-label': 'Fill from receipt' },
        FILLS.map(function (o) { return el('option', { value: o[0], text: o[0] === 'none' ? 'No autofill' : 'Fill: ' + o[1] }); }));
      fill.value = c.fill || 'none';
      fill.addEventListener('change', function () {
        c.fill = fill.value;
        if (FILL_TYPE[c.fill]) { c.type = FILL_TYPE[c.fill]; type.value = c.type; }
        save();
      });
      function move(d) {
        var j = i + d; if (j < 0 || j >= t.columns.length) return;
        t.columns.splice(j, 0, t.columns.splice(i, 1)[0]); save(); renderCols();
      }
      var up = el('button', { type: 'button', class: 'mini', 'aria-label': 'Move up', text: '↑', onclick: function () { move(-1); } });
      var down = el('button', { type: 'button', class: 'mini', 'aria-label': 'Move down', text: '↓', onclick: function () { move(1); } });
      var del = el('button', { type: 'button', class: 'mini del', 'aria-label': 'Delete column', text: '✕', onclick: function () {
        if (t.columns.length === 1) { toast('A table needs at least one column'); return; }
        if (!confirm('Delete the "' + c.name + '" column and its values?')) return;
        t.columns.splice(i, 1);
        t.rows.forEach(function (r) { delete r.values[c.id]; });
        save(); renderCols();
      } });
      up.disabled = i === 0; down.disabled = i === t.columns.length - 1;
      box.appendChild(el('div', { class: 'col-card' }, [
        el('div', { class: 'col-row' }, [name, up, down, del]),
        el('div', { class: 'col-row' }, [type, fill])
      ]));
    });
  }
  function openSettings() {
    var t = table();
    $('#setName').value = t.name;
    $('#setHeader').checked = !!state.settings.includeHeader;
    $('#setClearSel').checked = !!state.settings.clearAfterCopy;
    renderCols(); applyTheme();
    $('#csvBtn').textContent = selected.size ? 'Export CSV (' + selected.size + ' ticked)' : 'Export CSV';
    $('#lastBackup').textContent = 'Last backup: ' + ago(state.settings.lastBackup);
    $('#undoRestore').classList.toggle('hidden', !readUndo());
    setDlg.showModal();
  }
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#setName').addEventListener('input', function (e) { table().name = e.target.value || 'Untitled'; save(); });
  $('#setHeader').addEventListener('change', function (e) { state.settings.includeHeader = e.target.checked; save(); });
  $('#setClearSel').addEventListener('change', function (e) { state.settings.clearAfterCopy = e.target.checked; save(); });
  $('#addCol').addEventListener('click', function () {
    table().columns.push({ id: uid(), name: 'Column ' + (table().columns.length + 1), type: 'text', fill: 'none' });
    save(); renderCols();
    var inputs = $('#setCols').querySelectorAll('.col-card input');
    var last = inputs[inputs.length - 1]; last.focus(); last.select();
  });
  setDlg.addEventListener('close', render);
  $('#newTable').addEventListener('click', function () { if (newTable()) setDlg.close(); });
  $('#dupTable').addEventListener('click', function () { if (newTable(table())) setDlg.close(); });
  $('#clearRows').addEventListener('click', function () {
    var t = table();
    if (!t.rows.length) { toast('This table is already empty'); return; }
    if (!confirm('Delete all ' + t.rows.length + ' rows in "' + t.name + '"? Columns stay.')) return;
    t.rows = []; selected.clear(); save(); setDlg.close(); toast('Rows deleted');
  });
  $('#delTable').addEventListener('click', function () {
    var t = table();
    if (!confirm('Delete "' + t.name + '" and all ' + t.rows.length + ' rows? This can\'t be undone.')) return;
    state.tables = state.tables.filter(function (x) { return x !== t; });
    if (!state.tables.length) state.tables.push(defaultTable());
    state.activeId = state.tables[0].id; selected.clear();
    save(); setDlg.close(); toast('Table deleted');
  });

  // ---------- CSV export ----------
  function csvCell(v, c) {
    // Stop spreadsheets treating text as a formula, in every column (plain numbers stay as they are).
    var s = noFormula(String(v == null ? '' : v).replace(/\r\n|\r|\n/g, ' '));
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function buildCsv(t, rows) {
    var lines = [t.columns.map(function (c) { return csvCell(c.name, { type: 'text' }); }).join(',')];
    rows.forEach(function (r) { lines.push(t.columns.map(function (c) { return csvCell(r.values[c.id], c); }).join(',')); });
    return '\ufeff' + lines.join('\r\n') + '\r\n';
  }
  function saveFile(blob, name, title) {
    var file;
    try { file = new File([blob], name, { type: blob.type }); } catch (e) {}
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      return navigator.share({ files: [file], title: title }).then(function () { return 'shared'; }, function (e) {
        if (e && e.name === 'AbortError') return 'cancelled';
        return download();
      });
    }
    return Promise.resolve(download());
    function download() {
      var url = URL.createObjectURL(blob);
      var a = el('a', { href: url, download: name });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
      return 'downloaded';
    }
  }
  $('#csvBtn').addEventListener('click', function () {
    var t = table();
    var rows = selected.size ? t.rows.filter(function (r) { return selected.has(r.id); }) : t.rows;
    if (!rows.length) { toast('Nothing to export yet'); return; }
    var safe = (t.name || 'rowkeep').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'rowkeep';
    var name = safe + '-' + new Date().toLocaleDateString('en-CA') + '.csv';
    saveFile(new Blob([buildCsv(t, rows)], { type: 'text/csv;charset=utf-8' }), name, t.name).then(function (r) {
      if (r !== 'cancelled') toast('Exported ' + rows.length + (rows.length === 1 ? ' row' : ' rows') + ' as CSV');
    });
  });

  // ---------- theme ----------
  var darkQuery = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  function applyTheme() {
    var pref = state.settings.theme || 'auto';
    var dark = pref === 'dark' || (pref === 'auto' && darkQuery && darkQuery.matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', dark ? '#0E1613' : '#1E5B4A');
    document.querySelectorAll('#themeSeg button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-theme') === pref));
    });
  }
  document.querySelectorAll('#themeSeg button').forEach(function (b) {
    b.addEventListener('click', function () { state.settings.theme = b.getAttribute('data-theme'); save(); applyTheme(); });
  });
  if (darkQuery) (darkQuery.addEventListener ? darkQuery.addEventListener('change', applyTheme) : darkQuery.addListener(applyTheme));

  // ---------- backup ----------
  function ago(t) {
    if (!t) return 'never';
    var days = Math.floor((Date.now() - t) / 86400000);
    return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago';
  }
  function backedUp() { state.settings.lastBackup = Date.now(); save(); updateBanner(); }
  $('#exportBtn').addEventListener('click', function () {
    var name = 'rowkeep-backup-' + new Date().toLocaleDateString('en-CA') + '.json';
    var json = JSON.stringify(state, null, 1);
    saveFile(new Blob([json], { type: 'application/json' }), name, 'Rowkeep backup').then(function (r) {
      if (r === 'cancelled') return;
      backedUp();
      if (r === 'downloaded') toast('Backup downloaded');
    });
  });

  // ---------- passphrase dialog (protected backups) ----------
  // opts: title, note, confirm (ask twice), button, busy, submit(passphrase) -> Promise.
  // A rejected submit shows its message and lets the user try again.
  var passDlg = $('#passDlg'), passMode = null;
  function passDialog(opts) {
    passMode = { kind: 'ask', opts: opts };
    $('#passTitle').textContent = opts.title;
    $('#passNote').textContent = opts.note;
    $('#passErr').textContent = '';
    $('#pass1').value = ''; $('#pass2').value = '';
    $('#pass1').setAttribute('autocomplete', opts.confirm ? 'new-password' : 'current-password');
    $('#passFields').classList.remove('hidden');
    $('#pass2Row').classList.toggle('hidden', !opts.confirm);
    $('#passOk').textContent = opts.button; $('#passOk').disabled = false;
    passDlg.showModal();
    $('#pass1').focus();
  }
  // The second step gets its own tap, because the share sheet only opens straight from one.
  function passReady(note, button, run) {
    passMode = { kind: 'ready', run: run };
    $('#passFields').classList.add('hidden');
    $('#pass1').value = ''; $('#pass2').value = '';
    $('#passNote').textContent = note; $('#passErr').textContent = '';
    $('#passOk').textContent = button; $('#passOk').disabled = false;
  }
  $('#passForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var m = passMode;
    if (!m) return;
    if (m.kind === 'ready') { passDlg.close(); m.run(); return; }
    var p = $('#pass1').value, o = m.opts;
    if (!p) { $('#passErr').textContent = 'Enter the passphrase.'; return; }
    if (o.confirm && p.length < 8) { $('#passErr').textContent = 'Use at least 8 characters.'; return; }
    if (o.confirm && p !== $('#pass2').value) { $('#passErr').textContent = "The two passphrases don't match."; return; }
    $('#passErr').textContent = '';
    $('#passOk').disabled = true; $('#passOk').textContent = o.busy;
    o.submit(p).catch(function (err) {
      if (passMode !== m) return;
      $('#passOk').disabled = false; $('#passOk').textContent = o.button;
      $('#passErr').textContent = err.message;
    });
  });
  passDlg.addEventListener('close', function () { passMode = null; $('#pass1').value = ''; $('#pass2').value = ''; });

  $('#exportSafeBtn').addEventListener('click', function () {
    var json = JSON.stringify(state);
    passDialog({
      title: 'Protected backup', confirm: true, button: 'Encrypt', busy: 'Encrypting…',
      note: "The backup is encrypted on this device with your passphrase. Without it the file can't be opened, by anyone, including Rowkeep.",
      submit: function (pass) {
        return RowkeepBackup.encrypt(json, pass).then(function (envelope) {
          if (!passMode) return;
          json = null;
          passReady('Encrypted. Save it somewhere safe, and keep the passphrase too: it can’t be recovered.', 'Save backup', function () {
            var name = 'rowkeep-backup-' + new Date().toLocaleDateString('en-CA') + '-protected.json';
            saveFile(new Blob([envelope], { type: 'application/json' }), name, 'Rowkeep backup (protected)').then(function (r) {
              if (r === 'cancelled') return;
              backedUp();
              if (r === 'downloaded') toast('Protected backup downloaded');
            });
          });
        }, function () { throw new Error("Couldn't encrypt the backup in this browser."); });
      }
    });
  });

  // Restore keeps the tables it replaces for an hour, so a wrong file can be undone.
  function dropUndo() { try { localStorage.removeItem(UNDO_KEY); } catch (e) {} }
  function readUndo() {
    try {
      var u = JSON.parse(localStorage.getItem(UNDO_KEY));
      if (obj(u) && typeof u.at === 'number' && Date.now() - u.at < UNDO_MS && Date.now() >= u.at) {
        var s = clean(u.state);
        if (s) return s;
      }
    } catch (e) {}
    dropUndo();
    return null;
  }
  function undoRestore() {
    var s = readUndo();
    if (!s) { toast('Nothing to undo'); return; }
    if (state.settings.theme) s.settings.theme = state.settings.theme;
    state = s; selected.clear(); save(); dropUndo();
    applyTheme(); render(); updateBanner(); setDlg.close();
    toast('Restore undone');
  }
  $('#undoRestore').addEventListener('click', undoRestore);
  function restore(s) {
    var rowCount = s.tables.reduce(function (a, t) { return a + t.rows.length; }, 0);
    if (!confirm('Replace everything on this device with this backup (' + s.tables.length +
      (s.tables.length === 1 ? ' table, ' : ' tables, ') + rowCount + (rowCount === 1 ? ' row' : ' rows') + ')?')) return;
    var kept = true;
    try { localStorage.setItem(UNDO_KEY, JSON.stringify({ at: Date.now(), state: state })); } catch (e) { kept = false; }
    if (!kept && !confirm("There isn't room on this device to keep a copy for undo. Restore anyway? Your current tables will be gone for good.")) return;
    if (!s.settings.theme && state.settings.theme) s.settings.theme = state.settings.theme;
    // The date of the last backup belongs to this device, not to the file.
    if (state.settings.lastBackup) s.settings.lastBackup = state.settings.lastBackup; else delete s.settings.lastBackup;
    state = s; selected.clear(); save(); applyTheme(); render(); updateBanner(); setDlg.close();
    toast('Backup restored', kept ? { action: 'Undo', run: undoRestore, ms: 10000 } : null);
  }
  $('#importBtn').addEventListener('click', function () { $('#importInput').click(); });
  $('#importInput').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0]; e.target.value = '';
    if (!f) return;
    // Checked before reading, so a huge file can't stall the app or fill memory.
    if (f.size > MAX_BACKUP_BYTES) { toast('That file is over 10 MB, too big to be a Rowkeep backup'); return; }
    f.text().then(function (txt) {
      var data = JSON.parse(txt);
      if (RowkeepBackup.isEnvelope(data)) {
        passDialog({
          title: 'Open protected backup', confirm: false, button: 'Open', busy: 'Opening…',
          note: 'Enter the passphrase this backup was saved with.',
          submit: function (pass) {
            return RowkeepBackup.decrypt(data, pass).then(function (plain) {
              var s = clean(JSON.parse(plain));
              if (!s) throw new Error('format');
              passDlg.close();
              restore(s);
            }).catch(function (err) {
              throw new Error(err && err.message === 'passphrase'
                ? "Wrong passphrase, or the file was changed."
                : "That file isn't a Rowkeep backup.");
            });
          }
        });
        return;
      }
      var s = clean(data);
      if (!s) throw new Error('bad');
      restore(s);
    }).catch(function () { toast("That file isn't a Rowkeep backup"); });
  });

  // ---------- misc ----------
  document.querySelectorAll('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { b.closest('dialog').close(); });
  });
  [rowDlg, setDlg, passDlg].forEach(function (d) {
    d.addEventListener('click', function (e) { if (e.target === d) d.close(); });
  });
  // Closing the editor drops the receipt photo and the text read from it, so neither lingers.
  rowDlg.addEventListener('close', function () {
    scanToken++;
    if (photoUrl) { URL.revokeObjectURL(photoUrl); photoUrl = null; }
    $('#scanImg').removeAttribute('src');
    $('#rawText').textContent = '';
  });

  var toastTimer;
  // opts: { action: button label, run: what it does, ms: how long the toast stays }
  function toast(msg, opts) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.toggle('has-action', !!(opts && opts.action));
    if (opts && opts.action) {
      t.appendChild(el('button', { type: 'button', text: opts.action, onclick: function () {
        t.classList.remove('show'); opts.run();
      } }));
    }
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, (opts && opts.ms) || 2600);
  }

  // ---------- banner: install to the Home Screen, and back up ----------
  // Safari erases a site's storage after 7 days of Safari use without a visit. A Home Screen app
  // is exempt, so on iPhone and iPad in the browser the banner says so and doesn't go away.
  var ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var apple = ios || /Macintosh/.test(navigator.userAgent);
  var installed = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  function updateBanner() {
    var b = $('#banner'), btn = $('#bannerBtn');
    var rows = state.tables.reduce(function (a, t) { return a.concat(t.rows); }, []);
    var since = state.settings.lastBackup || rows.reduce(function (a, r) { return Math.min(a, r.created); }, Date.now());
    var text = null, action = false;
    if (ios && !installed) {
      text = 'Add Rowkeep to your Home Screen (Share, then Add to Home Screen), or Safari may erase your tables after a week without use.';
    } else if (rows.length && Date.now() - since > BACKUP_NUDGE_MS) {
      text = state.settings.lastBackup ? 'Last backup ' + ago(state.settings.lastBackup) + '.' : 'Your tables have never been backed up.';
      action = true;
    }
    b.classList.toggle('hidden', !text);
    $('#bannerText').textContent = text || '';
    btn.classList.toggle('hidden', !action);
  }
  $('#bannerBtn').addEventListener('click', function () { $('#exportBtn').click(); });

  // ---------- app-switcher snapshot ----------
  // The phone saves a picture of the screen when the app goes to the background. Blur the tables
  // first, as far as a web page can; the picture may be taken before the blur is painted.
  function veil(on) { document.body.classList.toggle('veiled', on); }
  document.addEventListener('visibilitychange', function () { veil(document.visibilityState === 'hidden'); });
  window.addEventListener('pagehide', function () { veil(true); });
  window.addEventListener('pageshow', function () { veil(false); });

  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
  window.addEventListener('storage', function (e) { if (e.key === KEY) { state = load(); applyTheme(); render(); updateBanner(); } });

  readUndo(); // drops an undo copy older than an hour
  applyTheme();
  render();
  updateBanner();
})();
