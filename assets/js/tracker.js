/* The application tracker (tracker.html). Everything stays in this browser; see tiwikApps in site.js. */
(function () {
  'use strict';
  var STAGES = [['saved', 'Saved'], ['applied', 'Applied'], ['test', 'Online test'], ['interview', 'Interview'], ['offer', 'Offer'],
    ['accepted', 'Accepted'], ['rejected', 'Rejected'], ['withdrawn', 'Withdrawn'], ['silent', 'No response']];
  var NAME = {}; STAGES.forEach(function (s) { NAME[s[0]] = s[1]; });
  var CLOSED = ['accepted', 'rejected', 'withdrawn', 'silent'];
  var FIELDS = [['company', 'Company'], ['role', 'Role'], ['url', 'Link'], ['location', 'Location'], ['stage', 'Stage'], ['applied', 'Date applied'],
    ['next', 'Next step'], ['nextDate', 'Next step due'], ['resume', 'Resume version'], ['contact', 'Contact'], ['notes', 'Notes'], ['updated', 'Last updated']];
  var DATE = /^\d{4}-\d{2}-\d{2}$/;
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  var store = window.tiwikApps, today = store.today(), show = '', editing = null;
  var form = $('app-form'), dlg = $('dlg'), said = $('tracker-status');
  $('tracker').hidden = false;

  function safeLink(u) { return /^https?:\/\/[^\s]+$/i.test(u || '') ? u : ''; }
  function days(d) { return Math.round((new Date(today + 'T12:00') - new Date(d + 'T12:00')) / 864e5); }
  function nice(d) { return new Date(d + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
  function tell(text, undoList) {
    said.textContent = text;
    if (!undoList) return;
    var b = el('button', 'link-btn', 'Undo'); b.type = 'button';
    b.addEventListener('click', function () { keep(undoList, 'Undone.'); $('add').focus(); });
    said.appendChild(document.createTextNode(' ')); said.appendChild(b);
  }
  function keep(list, text, undoList) {
    var ok = store.save(list);
    render();
    tell(ok ? text : 'This browser won\u2019t save changes. Export a CSV so you don\u2019t lose them.', ok && undoList);
  }
  function setStage(a, stage) {
    a.stage = stage; a.updated = today;
    if (!a.applied && stage !== 'saved' && stage !== 'withdrawn') a.applied = today;
  }

  function render() {
    var list = store.all(), counts = {};
    list.forEach(function (a) { if (!NAME[a.stage]) a.stage = 'saved'; counts[a.stage] = (counts[a.stage] || 0) + 1; });
    if (show && !counts[show]) show = '';
    var bar = $('stages'); bar.textContent = ''; bar.hidden = list.length < 2;
    [['', 'All']].concat(STAGES).forEach(function (s) {
      var n = s[0] ? counts[s[0]] : list.length;
      if (!n) return;
      var b = el('button', 'tagchip', s[1] + ' '); b.type = 'button'; b.dataset.stage = s[0];
      b.appendChild(el('span', 'ct', n)); b.setAttribute('aria-pressed', show === s[0] ? 'true' : 'false');
      b.addEventListener('click', function () { show = s[0]; render(); bar.querySelector('[data-stage="' + show + '"]').focus(); });
      bar.appendChild(b);
    });

    var ul = $('apps'); ul.textContent = '';
    var rows = list.filter(function (a) { return !show || a.stage === show; });
    // open ones first, the nearest next step at the top, then the most recently changed
    rows.sort(function (x, y) {
      var cx = CLOSED.indexOf(x.stage) !== -1, cy = CLOSED.indexOf(y.stage) !== -1;
      if (cx !== cy) return cx ? 1 : -1;
      var nx = !cx && x.nextDate || '9999', ny = !cy && y.nextDate || '9999';
      return nx < ny ? -1 : nx > ny ? 1 : (x.updated || '') > (y.updated || '') ? -1 : 1;
    });
    rows.forEach(function (a) { ul.appendChild(row(a)); });

    var empty = $('empty'); empty.hidden = !!list.length; empty.textContent = '';
    if (!list.length) {
      var jobs = el('a', '', 'internships list'); jobs.href = ($('tracker-root').dataset.base || '/') + 'INTERNSHIPS.html';
      empty.appendChild(document.createTextNode('Nothing here yet. Press Save next to a job on the ')); empty.appendChild(jobs);
      empty.appendChild(document.createTextNode(', add one yourself, or import a CSV.'));
    }
    $('export').disabled = !list.length;
    $('funnel-hint').hidden = list.filter(function (a) { return a.stage !== 'saved' && a.stage !== 'withdrawn'; }).length < 40;
  }

  function row(a) {
    var li = el('li', 'app stage-' + a.stage), what = el('div', 'app-what'), role;
    if (safeLink(a.url)) { role = el('a', '', a.role || 'Untitled role'); role.href = a.url; role.target = '_blank'; role.rel = 'noopener noreferrer'; }
    else role = el('span', '', a.role || 'Untitled role');
    var h = el('h2', '', a.company || 'Unknown company');
    what.appendChild(h); var p = el('p', 'app-role'); p.appendChild(role);
    if (a.location) p.appendChild(el('span', '', a.location));
    what.appendChild(p);
    var facts = [];
    if (a.applied) facts.push('Applied ' + nice(a.applied));
    if (CLOSED.indexOf(a.stage) === -1 && (a.next || a.nextDate)) facts.push((a.next || 'Next step') + (a.nextDate ? (days(a.nextDate) > 0 ? ', was due ' : ', due ') + nice(a.nextDate) : ''));
    else if (['applied', 'test', 'interview'].indexOf(a.stage) !== -1 && a.updated && days(a.updated) >= 14) facts.push('No change in ' + days(a.updated) + ' days. Time to follow up?');
    facts.forEach(function (f) { what.appendChild(el('p', 'app-fact', f)); });
    if (a.notes) what.appendChild(el('p', 'app-notes', a.notes));

    var side = el('div', 'app-side'), lab = el('label', 'visually-hidden', 'Stage for ' + (a.role || 'role') + ' at ' + a.company), sel = el('select');
    sel.id = 'stage-' + a.id; lab.htmlFor = sel.id;
    STAGES.forEach(function (s) { var o = el('option', '', s[1]); o.value = s[0]; sel.appendChild(o); });
    sel.value = a.stage;
    sel.addEventListener('change', function () {
      var before = store.all(), list = store.all();
      list.forEach(function (x) { if (x.id === a.id) setStage(x, sel.value); });
      keep(list, a.company + ' moved to ' + NAME[sel.value] + '.', before);
      var again = $('stage-' + a.id); if (again) again.focus();
    });
    var edit = el('button', 'link-btn', 'Edit'); edit.type = 'button'; edit.appendChild(el('span', 'visually-hidden', ' ' + a.company));
    edit.addEventListener('click', function () { open(a); });
    var del = el('button', 'link-btn', 'Delete'); del.type = 'button'; del.appendChild(el('span', 'visually-hidden', ' ' + a.company));
    del.addEventListener('click', function () {
      var before = store.all();
      keep(before.filter(function (x) { return x.id !== a.id; }), a.company + ' deleted.', before);
      var u = said.querySelector('button'); if (u) u.focus();
    });
    [lab, sel, edit, del].forEach(function (n) { side.appendChild(n); });
    li.appendChild(what); li.appendChild(side);
    return li;
  }

  /* ---------- add and edit ---------- */
  STAGES.forEach(function (s) { var o = el('option', '', s[1]); o.value = s[0]; form.elements.stage.appendChild(o); });
  function field(n) { return form.elements[n]; }
  function open(a) {
    editing = a ? a.id : null;
    form.reset(); fail('');
    $('dlg-title').textContent = a ? 'Edit application' : 'Add application';
    if (a) FIELDS.forEach(function (f) { if (field(f[0])) field(f[0]).value = a[f[0]] || ''; });
    else field('stage').value = 'applied';
    dlg.showModal(); field('company').focus();
  }
  function fail(text, name) {
    $('app-error').textContent = text;
    ['company', 'role', 'url'].forEach(function (n) { if (n === name) field(n).setAttribute('aria-invalid', 'true'); else field(n).removeAttribute('aria-invalid'); });
    if (name) field(name).focus();
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = {};
    FIELDS.forEach(function (f) { if (field(f[0])) v[f[0]] = field(f[0]).value.trim(); });
    if (!v.company) return fail('Enter the company name.', 'company');
    if (!v.role) return fail('Enter the role.', 'role');
    if (v.url && !safeLink(v.url)) return fail('The link has to start with https:// or http://.', 'url');
    var list = store.all(), a = list.filter(function (x) { return x.id === editing; })[0];
    if (!a) { a = { id: store.id(), added: today }; list.push(a); }
    FIELDS.forEach(function (f) { if (f[0] in v) a[f[0]] = v[f[0]]; });
    setStage(a, v.stage);
    dlg.close();
    keep(list, a.company + ' saved.');
  });
  $('cancel').addEventListener('click', function () { dlg.close(); });
  $('add').addEventListener('click', function () { open(null); });
  dlg.addEventListener('close', function () { var s = editing && $('stage-' + editing); (s || $('add')).focus(); });

  /* ---------- CSV ---------- */
  // A cell that starts with = + - or @ can run as a formula in a spreadsheet, so it gets a leading apostrophe. Import takes it off.
  function cell(s) {
    s = String(s == null ? '' : s);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCSV(list) {
    return [FIELDS.map(function (f) { return f[1]; }).join(',')].concat(list.map(function (a) {
      return FIELDS.map(function (f) { return cell(f[0] === 'stage' ? NAME[a.stage] : a[f[0]]); }).join(',');
    })).join('\r\n') + '\r\n';
  }
  function parseCSV(text) {
    var rows = [], r = [], c = '', q = false;
    text = text.replace(/^\ufeff/, '');
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { r.push(c); c = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; r.push(c); rows.push(r); r = []; c = ''; }
      else c += ch;
    }
    if (c || r.length) { r.push(c); rows.push(r); }
    return rows.filter(function (x) { return x.some(function (y) { return y.trim(); }); });
  }
  var ALIAS = { position: 'role', title: 'role', 'job title': 'role', url: 'url', 'job link': 'url', 'posting link': 'url', status: 'stage', 'applied': 'applied', 'applied on': 'applied', 'date': 'applied', employer: 'company' };
  FIELDS.forEach(function (f) { ALIAS[f[1].toLowerCase()] = f[0]; ALIAS[f[0].toLowerCase()] = f[0]; });
  var STAGE_ALIAS = { oa: 'test', 'online assessment': 'test', assessment: 'test', interviewing: 'interview', offered: 'offer', declined: 'withdrawn', ghosted: 'silent' };
  STAGES.forEach(function (s) { STAGE_ALIAS[s[0]] = s[0]; STAGE_ALIAS[s[1].toLowerCase()] = s[0]; });
  function toDate(s) {
    if (DATE.test(s)) return s;
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/.exec(s);  // 12/31/2026, the U.S. order spreadsheets use
    if (!m || +m[1] > 12 || +m[2] > 31) return '';
    return (m[3].length === 2 ? '20' : '') + m[3] + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2);
  }
  function fromCSV(text) {
    var rows = parseCSV(text), heads = (rows.shift() || []).map(function (h) { return ALIAS[h.trim().toLowerCase()]; });
    if (heads.indexOf('company') === -1) return null;
    return rows.map(function (r) {
      var a = { id: store.id(), added: today };
      heads.forEach(function (h, i) { if (h) a[h] = (r[i] || '').trim().replace(/^'(?=[=+\-@])/, '').slice(0, 4000); });
      a.stage = STAGE_ALIAS[(a.stage || '').toLowerCase()] || (a.applied ? 'applied' : 'saved');
      ['applied', 'nextDate', 'updated'].forEach(function (d) { a[d] = toDate(a[d] || ''); });
      a.updated = a.updated || a.applied || today; a.url = safeLink(a.url); a.role = a.role || '';
      return a;
    }).filter(function (a) { return a.company; });
  }
  function same(x, y) { return x.url && x.url === y.url || (x.company + '|' + x.role).toLowerCase() === (y.company + '|' + y.role).toLowerCase(); }

  $('export').addEventListener('click', function () {
    var url = URL.createObjectURL(new Blob(['\ufeff' + toCSV(store.all())], { type: 'text/csv' })), a = el('a');
    a.href = url; a.download = 'applications-' + today + '.csv'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    tell('Exported ' + store.all().length + ' applications.');
  });
  $('import').addEventListener('click', function () { $('file').click(); });
  $('file').addEventListener('change', function () {
    var f = this.files[0]; this.value = '';
    if (!f) return;
    if (f.size > 2e6) return tell('That file is over 2 MB, which is too big for a tracker CSV.');
    f.text().then(function (text) {
      var got = fromCSV(text), before = store.all(), list = store.all(), fresh = 0;
      if (!got) return tell('That file has no Company column. The first row needs column names, such as Company, Role and Stage.');
      got.forEach(function (a) { if (!list.some(function (b) { return same(a, b); })) { list.push(a); fresh++; } });
      var skipped = got.length - fresh;
      keep(list, 'Imported ' + fresh + ' application' + (fresh === 1 ? '' : 's') + (skipped ? '. Skipped ' + skipped + ' already in your tracker.' : '.'), fresh ? before : null);
    }, function () { tell('That file couldn\u2019t be read. Export it as CSV and try again.'); });
  });

  window.tiwikTracker = { toCSV: toCSV, fromCSV: fromCSV };  // for the tests
  render();
})();
