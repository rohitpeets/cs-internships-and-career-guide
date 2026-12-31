/* Small progressive enhancements. Every page works without this file. */
(function () {
  'use strict';

  /* ---------- 0. Theme toggle (dark / light, remembered) ---------- */
  function setupTheme() {
    var btn = document.querySelector('.theme-toggle');
    var root = document.documentElement;
    function current() { return root.getAttribute('data-theme') || 'dark'; }
    function paint() {
      if (!btn) return;
      var dark = current() === 'dark';
      btn.textContent = dark ? '☀' : '☾';           // ☀ when dark (tap for light), ☾ when light
      btn.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
      btn.setAttribute('title', dark ? 'Light theme' : 'Dark theme');
    }
    paint();
    if (!btn) return;
    btn.addEventListener('click', function () {
      var next = current() === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('theme', next); } catch (e) { /* private mode */ }
      paint();
    });
  }

  /* ---------- 0b. The application tracker's storage. It stays in this browser and is never sent anywhere. ---------- */
  var APPS_KEY = 'tiwik.apps';
  window.tiwikApps = {
    all: function () {
      try { var a = JSON.parse(localStorage.getItem(APPS_KEY) || '[]'); return Array.isArray(a) ? a.filter(function (x) { return x && typeof x === 'object' && x.id; }) : []; }
      catch (e) { return []; }
    },
    save: function (list) { try { localStorage.setItem(APPS_KEY, JSON.stringify(list)); return true; } catch (e) { return false; } },
    today: function () { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); },
    id: function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  };

  /* ---------- 1. Job list: filter by tag, search, paginate ---------- */
  var RESTRICTED = /citizen|clearance|secret|ts\/sci|public trust|itar|🏛|\bgov\b/;
  // The four classes still in school. A school year is over by July. A job stays unless its posting limits it to other years.
  var SENIORS = new Date().getFullYear() + (new Date().getMonth() >= 6 ? 1 : 0);
  var GRAD_CHIPS = [0, 1, 2, 3].map(function (n) {
    var y = String(SENIORS + n);
    return ['g' + y, y, '--accent', function (t) { var m = /📅 grads ([\d\/]+)/.exec(t); return !m || m[1].split('/').indexOf(y) !== -1; }];
  });
  function kind(word) { return function (t) { return t.indexOf('🧭 ' + word) !== -1; }; }
  var TAG_GROUPS = [
    ['You graduate in', GRAD_CHIPS],
    ['Kind of work', [
      ['software',   'Software',          '--t-software',  kind('software')],
      ['data',       'Data and ML',       '--t-data',  kind('data')],
      ['security',   'Security',          '--t-security',  kind('security')],
      ['it',         'IT',                '--t-it',  kind('it')],
      ['embedded',   'Embedded',          '--t-embedded',  kind('embedded')],
      ['hardware',   'Hardware',          '--t-hardware',  kind('hardware')]
    ]],
    ['Visa & eligibility', [
      ['sponsors',   'Sponsors',          '--green', function (t) { return t.indexOf('🛂✅') !== -1 || (t.indexOf('sponsors') !== -1 && t.indexOf('no sponsor') === -1); }],
      ['no-sponsor', 'No sponsor',        '--rose',  function (t) { return t.indexOf('no sponsor') !== -1; }],
      ['no-cpt',     'No CPT/OPT',        '--rose',  function (t) { return t.indexOf('cpt/opt') !== -1; }],
      ['citizens',   'Citizens only',     '--amber', function (t) { return t.indexOf('citizen') !== -1; }],
      ['itar',       'ITAR',              '--amber', function (t) { return t.indexOf('itar') !== -1; }],
      ['clearance',  'Clearance',         '--amber', function (t) { return /clearance|secret|ts\/sci|public trust/.test(t); }],
      ['gov',        'Gov',               '--amber', function (t) { return t.indexOf('🏛') !== -1 || /\bgov\b/.test(t); }],
      ['not-stated', 'Not stated',        '--grey',  function (t) { return !/sponsor|cpt\/opt/.test(t) && !RESTRICTED.test(t); }]
    ]],
    ['Hide', [
      ['open',       'Hide citizens-only, clearance, ITAR and gov', '--accent', function (t) { return !RESTRICTED.test(t); }]
    ]],
    ['Schedule', [
      ['remote',     'Remote',            '--sky',   function (t) { return t.indexOf('remote') !== -1; }],
      ['co-op',      'Co-op',             '--lav',   function (t) { return t.indexOf('co-op') !== -1; }],
      ['fall',       'Fall',              '--lav',   function (t) { return t.indexOf('fall') !== -1; }],
      ['spring',     'Spring',            '--lav',   function (t) { return t.indexOf('spring') !== -1; }],
      ['part-time',  'Part-time',         '--lav',   function (t) { return t.indexOf('part-time') !== -1; }]
    ]],
    ['Process', [
      ['oa',         'Online assessment', '--peach', function (t) { return /(^|[^a-z])oa([^a-z]|$)/.test(t) || t.indexOf('assessment') !== -1; }],
      ['gpa',        'GPA floor',         '--peach', function (t) { return t.indexOf('gpa') !== -1; }]
    ]],
    ['Status', [
      ['old',        '60+ days old',      '--grey',  function (t) { return t.indexOf('60+') !== -1; }],
      ['unverified', 'Unverified',        '--grey',  function (t) { return t.indexOf('unverified') !== -1; }]
    ]]
  ];
  var TAG_BY_ID = {};
  TAG_GROUPS.forEach(function (g) { g[1].forEach(function (d) { TAG_BY_ID[d[0]] = { group: g[0], label: d[1], color: d[2], test: d[3] }; }); });

  /* A Save button on every job row puts it in the tracker. */
  function addSaveButtons(tables) {
    var store = window.tiwikApps, saved = {};
    store.all().forEach(function (a) { if (a.url) saved[a.url] = true; });
    tables.forEach(function (t) {
      Array.prototype.forEach.call(t.querySelectorAll('tbody tr'), function (tr) {
        var link = tr.children[1] && tr.children[1].querySelector('a[href^="http"]');
        if (!link) return;
        var job = { company: tr.children[0].lastChild.textContent.trim(), role: link.textContent.trim(), location: tr.children[2] ? tr.children[2].textContent.trim() : '', url: link.href };
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'save-job';
        function paint(on) {
          b.textContent = on ? 'Saved' : 'Save'; b.setAttribute('aria-pressed', on ? 'true' : 'false');
          b.setAttribute('aria-label', 'Save ' + job.role + ' at ' + job.company + ' to your tracker');
        }
        paint(!!saved[job.url]);
        b.addEventListener('click', function () {
          var list = store.all(), mine = list.filter(function (a) { return a.url === job.url; })[0];
          if (mine && mine.stage !== 'saved') { location.href = 'tracker.html'; return; }  // already applied: don't delete that history
          if (mine) list = list.filter(function (a) { return a !== mine; });
          else list.push({ id: store.id(), company: job.company, role: job.role, url: job.url, location: job.location, stage: 'saved', added: store.today(), updated: store.today() });
          if (store.save(list)) paint(!mine);
          else b.textContent = 'Can\u2019t save in this browser';
        });
        link.parentNode.insertBefore(b, link.nextSibling);
      });
    });
  }

  function setupFilter() {
    var main = document.getElementById('main');
    if (!main || !main.classList.contains('wide')) return;
    var tables = Array.prototype.slice.call(main.querySelectorAll('table')).filter(function (t) {
      var head = t.querySelector('thead');
      return head && /company/i.test(head.textContent) && /role/i.test(head.textContent);
    });
    if (!tables.length) return;

    // Every external job link opens in a new tab.
    tables.forEach(function (t) {
      Array.prototype.forEach.call(t.querySelectorAll('tbody a[href^="http"]'), function (a) {
        a.target = '_blank'; a.rel = 'noopener noreferrer';
      });
    });

    var rows = null, total = 0;
    tables.forEach(function (t) { total += t.querySelectorAll('tbody tr').length; });

    function index() {
      if (rows) return;
      rows = [];
      var oneKind = /\/track-(?!gov)/.test(location.pathname);  // on a track's own page the badge would repeat the title
      tables.forEach(function (t) {
        var heads = Array.prototype.map.call(t.querySelectorAll('thead th'), function (th) { return th.textContent.trim().toLowerCase(); });
        var tagCol = heads.indexOf('tags');
        Array.prototype.forEach.call(t.querySelectorAll('tbody tr'), function (tr) {
          var cells = tr.children;
          var tags = tagCol >= 0 && cells[tagCol] ? cells[tagCol].textContent.toLowerCase() : '';
          var text = '';
          for (var i = 0; i < cells.length; i++) if (i !== tagCol) text += ' ' + cells[i].textContent;
          // a small coloured dot before the company name for the make-or-break flags
          if (cells[0]) {
            var dotClass = TAG_BY_ID['no-sponsor'].test(tags) ? 'nosponsor' : (TAG_BY_ID.unverified.test(tags) ? 'unverified' : '');
            if (dotClass && !cells[0].querySelector('.flag-dot')) {
              var dot = document.createElement('span');
              dot.className = 'flag-dot ' + dotClass;
              dot.title = dotClass === 'nosponsor' ? 'No visa sponsorship' : 'Unverified, may have closed';
              var said = document.createElement('span');  // color alone isn't enough: say it for screen readers
              said.className = 'visually-hidden'; said.textContent = dot.title + ': ';
              dot.appendChild(said);
              cells[0].insertBefore(dot, cells[0].firstChild);
            }
          }
          var work = /🧭 (\w+)/.exec(tags);  // the kind of work, as a badge in its track's color
          if (work && !oneKind && cells[1] && !cells[1].querySelector('.kind')) {
            var badge = document.createElement('span');
            badge.className = 'kind'; badge.dataset.k = work[1];
            badge.textContent = work[1] === 'it' ? 'IT' : work[1].charAt(0).toUpperCase() + work[1].slice(1);
            cells[1].insertBefore(badge, cells[1].firstChild);
          }
          rows.push({ el: tr, text: text.toLowerCase(), tags: tags, show: true });
        });
      });
    }
    index(); // needed up front for the live tag counts
    addSaveButtons(tables); // after the index, so the button's own label isn't searchable

    // count how many rows on this page carry each tag
    var counts = {};
    Object.keys(TAG_BY_ID).forEach(function (id) {
      counts[id] = 0;
      for (var i = 0; i < rows.length; i++) if (TAG_BY_ID[id].test(rows[i].tags)) counts[id]++;
    });

    // ---- build the panel ----
    var bar = document.createElement('form');
    bar.className = 'filter-bar';
    bar.setAttribute('role', 'search');
    bar.setAttribute('aria-label', 'Filter jobs');

    var srch = document.createElement('div');
    srch.className = 'srch';
    srch.innerHTML =
      '<label class="visually-hidden" for="job-q">Filter jobs</label>' +
      '<input id="job-q" type="search" autocomplete="off" spellcheck="false" placeholder="Filter by company, role or city — e.g. Texas, embedded, Google">' +
      '<button class="filter-toggle" type="button" aria-expanded="true" aria-controls="filter-body">' +
        'Filters <span class="fcount" hidden>0</span><span class="chev" aria-hidden="true">▾</span></button>' +
      '<span class="filter-hint" id="job-hint"></span>';
    bar.appendChild(srch);

    var body = document.createElement('div');
    body.className = 'filter-body';
    body.id = 'filter-body';
    var onTrackPage = /\/track-/.test(location.pathname);  // already one kind of work
    TAG_GROUPS.forEach(function (g) {
      if (onTrackPage && g[0] === 'Kind of work') return;
      var fg = document.createElement('div'); fg.className = 'fg';
      var lab = document.createElement('span'); lab.className = 'fgl'; lab.textContent = g[0];
      var row = document.createElement('div'); row.className = 'chiprow';
      g[1].forEach(function (d) {
        var id = d[0], c = counts[id];
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'tagchip' + (c ? '' : ' off');
        chip.setAttribute('aria-pressed', 'false');
        chip.dataset.id = id;
        if (g[0] === 'Kind of work') chip.dataset.k = id;
        chip.style.setProperty('--c', 'var(' + d[2] + ')');
        chip.innerHTML = '<span class="dot" aria-hidden="true"></span>' + d[1] +
          (c && id !== 'open' && g[1] !== GRAD_CHIPS ? ' <span class="ct">' + c + '</span>' : '');
        row.appendChild(chip);
      });
      fg.appendChild(lab); fg.appendChild(row); body.appendChild(fg);
      if (g[1] === GRAD_CHIPS) {
        var note = document.createElement('span'); note.className = 'fg-note';
        note.textContent = 'Hides jobs limited to other years. Most postings don\u2019t say, so those stay.';
        row.appendChild(note);
      }
    });
    var key = document.createElement('p');
    key.className = 'dot-key';
    key.innerHTML = '<span class="flag-dot nosponsor" aria-hidden="true"></span>No sponsorship ' +
      '<span class="flag-dot unverified" aria-hidden="true"></span>Unverified, may have closed';
    body.appendChild(key);
    bar.appendChild(body);

    var slot = document.getElementById('job-filter');
    if (slot) slot.appendChild(bar); else tables[0].parentNode.insertBefore(bar, tables[0]);

    var q = bar.querySelector('#job-q'),
        hint = bar.querySelector('#job-hint'),
        toggle = bar.querySelector('.filter-toggle'),
        fcount = bar.querySelector('.fcount'),
        chips = Array.prototype.slice.call(bar.querySelectorAll('.tagchip'));

    var status = document.createElement('p');
    status.className = 'filter-status';
    status.id = 'job-count';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    bar.parentNode.insertBefore(status, bar.nextSibling);

    var crossBox = document.createElement('div');
    crossBox.className = 'cross-page-results'; crossBox.hidden = true;
    status.parentNode.insertBefore(crossBox, status.nextSibling);
    var emptyBox = document.createElement('div');
    emptyBox.className = 'filter-empty'; emptyBox.hidden = true;
    emptyBox.innerHTML = 'No jobs match on this page. ';
    var clearBtn = document.createElement('button'); clearBtn.type = 'button'; clearBtn.textContent = 'Clear filters';
    emptyBox.appendChild(clearBtn);
    crossBox.parentNode.insertBefore(emptyBox, crossBox.nextSibling);

    var active = {};  // id -> true
    var UNAVAILABLE = 'Search across other pages is unavailable.';

    // ---- restore state from the URL (shareable) ----
    var params = new URLSearchParams(location.search);
    q.value = params.get('q') || '';
    // links shared before the redesign used ?open=1 and ?remote=1
    if (params.get('open') === '1') active.open = true;
    if (params.get('remote') === '1') active.remote = true;
    (params.get('tags') || '').split(',').forEach(function (id) { if (TAG_BY_ID[id]) active[id] = true; });
    chips.forEach(function (ch) { if (active[ch.dataset.id]) ch.setAttribute('aria-pressed', 'true'); });

    // collapse: open on wide screens, closed on phones, unless the visitor chose
    var stored = null; try { stored = localStorage.getItem('filtersOpen'); } catch (e) { /* */ }
    var startClosed = stored === '0' || (stored === null && window.matchMedia('(max-width: 680px)').matches);
    if (startClosed) { bar.classList.add('closed'); toggle.setAttribute('aria-expanded', 'false'); }

    /* ----- cross-page index (lazy) ----- */
    var allJobs = null, indexPromise = null, indexFailed = false;
    function loadIndex() {
      if (indexPromise) return indexPromise;
      var base = document.querySelector('link[rel="canonical"]');
      var root = base ? base.href.replace(/[^/]*$/, '') : location.href.replace(/[^/]*$/, '');
      indexPromise = fetch(root + 'assets/search-index.json').then(function (r) {
        if (!r.ok) throw new Error(r.status); return r.json();
      }).then(function (data) {
        if (!Array.isArray(data)) throw new Error('bad index'); allJobs = data; later();
      }).catch(function () { indexFailed = true; later(); });
      return indexPromise;
    }
    var currentPageFile = location.pathname.split('/').pop() || 'index.html';
    if (currentPageFile.indexOf('.') === -1) currentPageFile += '.html';

    /* ----- faceted match: AND across groups, OR within a group ----- */
    function tagsMatch(tagText) {
      var byGroup = {};
      for (var id in active) {
        if (!active[id]) continue;
        var d = TAG_BY_ID[id];
        (byGroup[d.group] = byGroup[d.group] || []).push(d);
      }
      for (var grp in byGroup) {
        var ok = false, defs = byGroup[grp];
        for (var i = 0; i < defs.length && !ok; i++) if (defs[i].test(tagText)) ok = true;
        if (!ok) return false;
      }
      return true;
    }

    var STATE_ALIASES = {
      'alabama':'al','alaska':'ak','arizona':'az','arkansas':'ar','california':'ca','colorado':'co','connecticut':'ct',
      'delaware':'de','florida':'fl','georgia':'ga','hawaii':'hi','idaho':'id','illinois':'il','indiana':'in','iowa':'ia',
      'kansas':'ks','kentucky':'ky','louisiana':'la','maine':'me','maryland':'md','massachusetts':'ma','michigan':'mi',
      'minnesota':'mn','mississippi':'ms','missouri':'mo','montana':'mt','nebraska':'ne','nevada':'nv','new hampshire':'nh',
      'new jersey':'nj','new mexico':'nm','new york':'ny','north carolina':'nc','north dakota':'nd','ohio':'oh',
      'oklahoma':'ok','oregon':'or','pennsylvania':'pa','rhode island':'ri','south carolina':'sc','south dakota':'sd',
      'tennessee':'tn','texas':'tx','utah':'ut','vermont':'vt','virginia':'va','washington':'wa','west virginia':'wv',
      'wisconsin':'wi','wyoming':'wy','district of columbia':'dc','d.c.':'dc'
    };
    var ABBREV_TO_STATE = {}; Object.keys(STATE_ALIASES).forEach(function (n) { ABBREV_TO_STATE[STATE_ALIASES[n]] = n; });
    var CITY_ALIASES = { 'nyc':'new york','sf':'san francisco','la':'los angeles','dc':'washington','philly':'philadelphia','atl':'atlanta','chi':'chicago','dfw':'dallas','stl':'st. louis','slc':'salt lake city' };
    function expandWord(w) { var o = [w]; if (STATE_ALIASES[w]) o.push(STATE_ALIASES[w]); if (ABBREV_TO_STATE[w]) o.push(ABBREV_TO_STATE[w]); if (CITY_ALIASES[w]) o.push(CITY_ALIASES[w]); return o; }
    function textMatch(hay, words) {
      for (var w = 0; w < words.length; w++) {
        var variants = expandWord(words[w]), found = false;
        for (var v = 0; !found && v < variants.length; v++) if (hay.indexOf(variants[v]) !== -1) found = true;
        if (!found) return false;
      }
      return true;
    }

    var PAGE_FILE = /^[A-Za-z0-9_-]+\.html$/;
    function searchCrossPage(words) {
      if (!allJobs) { crossBox.hidden = true; return 0; }
      var pageCounts = {}, totalOther = 0;
      for (var i = 0; i < allJobs.length; i++) {
        var j = allJobs[i];
        if (j[5] === currentPageFile || !PAGE_FILE.test(j[5])) continue;
        var hay = (j[0] + ' ' + j[1] + ' ' + j[2] + ' ' + j[3]).toLowerCase();
        if (words.length && !textMatch(hay, words)) continue;
        if (!tagsMatch(j[3].toLowerCase())) continue;
        pageCounts[j[5]] = (pageCounts[j[5]] || 0) + 1; totalOther++;
      }
      if (!totalOther) { crossBox.hidden = true; return 0; }
      var base = location.pathname.replace(/[^/]*$/, ''), links = [];
      var lead = document.createElement('strong');
      lead.textContent = totalOther + ' more match' + (totalOther > 1 ? 'es' : '') + ' on other pages:';
      var SECTION_NAMES = { 'INTERNSHIPS':'Internships','NEW_GRAD':'New grad','EARLY':'Early programs','NEW_THIS_WEEK':'New this week' };
      Object.keys(pageCounts).sort().forEach(function (pf) {
        var stem = pf.replace('.html', ''), section = stem.replace(/-\d+$/, ''), num = stem.match(/-(\d+)$/);
        var friendly = SECTION_NAMES[section] || section.replace(/^track-/, '').replace(/_/g, ' ');
        var a = document.createElement('a');
        a.href = base + pf + location.search;
        a.textContent = (num ? friendly + ' p.' + num[1] : friendly) + ' (' + pageCounts[pf] + ')';
        links.push(a);
      });
      crossBox.textContent = ''; crossBox.appendChild(lead); crossBox.appendChild(document.createTextNode(' '));
      links.forEach(function (a, k) { if (k) crossBox.appendChild(document.createTextNode(', ')); crossBox.appendChild(a); });
      crossBox.hidden = false;
      return totalOther;
    }

    var timer = null;
    function apply() {
      var words = q.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
      var nActive = Object.keys(active).filter(function (k) { return active[k]; }).length;
      var shown = 0;
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i], ok = textMatch(r.text + ' ' + r.tags, words) && tagsMatch(r.tags);
        r.next = ok; if (ok) shown++;
      }
      for (var k = 0; k < rows.length; k++) if (rows[k].next !== rows[k].show) { rows[k].show = rows[k].next; rows[k].el.hidden = !rows[k].show; }

      var filtered = words.length || nActive;
      fcount.hidden = !nActive; fcount.textContent = nActive;
      hint.textContent = filtered ? (shown + (shown === 1 ? ' match' : ' matches') + ' on this page') : total + ' on this page';

      var txt = filtered ? 'Showing ' + shown + ' of ' + total + ' on this page' : total + ' jobs';
      emptyBox.hidden = !(filtered && shown === 0);
      if (filtered && allJobs) {
        var other = searchCrossPage(words);
        if (other) txt += ', and ' + other + ' more on other pages';
      } else if (filtered && indexFailed) { crossBox.textContent = UNAVAILABLE; crossBox.hidden = false; }
      else crossBox.hidden = true;
      if (filtered) {
        txt += '. ';
        status.textContent = txt;
        var cl = document.createElement('button'); cl.type = 'button'; cl.className = 'clear'; cl.textContent = 'Clear filters';
        cl.addEventListener('click', clearAll); status.appendChild(cl);
      } else { status.textContent = total + ' jobs — tap a tag or search to narrow the list.'; }

      var p = new URLSearchParams();
      if (q.value.trim()) p.set('q', q.value.trim());
      var ids = chips.filter(function (c) { return active[c.dataset.id]; }).map(function (c) { return c.dataset.id; });
      if (ids.length) p.set('tags', ids.join(','));
      var qs = p.toString();
      try { history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash); } catch (e) { /* */ }
    }
    function later() { clearTimeout(timer); timer = setTimeout(apply, 150); }

    function clearAll() {
      q.value = ''; for (var id in active) active[id] = false;
      chips.forEach(function (c) { c.setAttribute('aria-pressed', 'false'); });
      apply(); q.focus();
    }

    q.addEventListener('input', function () { loadIndex(); later(); });
    chips.forEach(function (ch) {
      ch.addEventListener('click', function () {
        var id = ch.dataset.id, on = ch.getAttribute('aria-pressed') === 'true';
        active[id] = !on; ch.setAttribute('aria-pressed', on ? 'false' : 'true');
        loadIndex(); apply();
      });
    });
    clearBtn.addEventListener('click', clearAll);
    toggle.addEventListener('click', function () {
      var closed = bar.classList.toggle('closed');
      toggle.setAttribute('aria-expanded', closed ? 'false' : 'true');
      try { localStorage.setItem('filtersOpen', closed ? '0' : '1'); } catch (e) { /* */ }
    });
    bar.addEventListener('submit', function (e) { e.preventDefault(); apply(); });
    q.addEventListener('keydown', function (e) { if (e.key === 'Escape' && q.value) { q.value = ''; apply(); } });

    // initial paint
    if (q.value || Object.keys(active).some(function (k) { return active[k]; })) { apply(); loadIndex(); }
    else { status.textContent = total + ' jobs — tap a tag or search to narrow the list.'; hint.textContent = total + ' on this page'; }
    q.addEventListener('focus', function () { loadIndex(); }, { once: true });
  }

  /* ---------- 2. Pagination: add a Jump-to-page box to each pager ---------- */
  function setupPager() {
    Array.prototype.forEach.call(document.querySelectorAll('.pager-bar'), function (bar, nth) {
      var stem = bar.dataset.stem, total = parseInt(bar.dataset.total, 10) || 1;
      if (!/^[A-Za-z0-9_-]+$/.test(stem || '')) return;
      bar.setAttribute('role', 'navigation'); bar.setAttribute('aria-label', nth ? 'Pages, bottom of list' : 'Pages');
      var cur = bar.querySelector('strong'); if (cur) cur.setAttribute('aria-current', 'page');
      var jump = document.createElement('span'); jump.className = 'jump'; jump.textContent = 'Jump to ';
      var input = document.createElement('input');
      input.type = 'number'; input.min = 1; input.max = total; input.value = bar.dataset.page || 1;
      input.setAttribute('aria-label', 'Page number');
      var go = document.createElement('button'); go.type = 'button'; go.className = 'go'; go.textContent = 'Go';
      jump.appendChild(input); jump.appendChild(go); bar.appendChild(jump);
      // keep the reader's filters when they change page
      Array.prototype.forEach.call(bar.querySelectorAll('a'), function (a) {
        a.addEventListener('click', function () { a.search = location.search; });
      });
      function navigate() {
        var n = parseInt(input.value, 10);
        n = Math.min(Math.max(n || 1, 1), total);
        var file = n === 1 ? stem + '.html' : stem + '-' + n + '.html';
        location.href = file.replace(/^/, location.pathname.replace(/[^/]*$/, '')) + location.search;
      }
      go.addEventListener('click', navigate);
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); navigate(); } });
    });
  }

  /* ---------- 2b. Say so when the listings are old ---------- */
  function setupStaleNotice() {
    var box = document.getElementById('stale-notice');
    if (!box) return;
    function age(iso) {  // whole days since a YYYY-MM-DD date; -1 when there's no date
      var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
      return m ? Math.floor((Date.now() - new Date(+m[1], m[2] - 1, +m[3]).getTime()) / 864e5) : -1;
    }
    function nice(iso) {
      var p = iso.split('-');
      return new Date(+p[0], p[1] - 1, +p[2]).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    }
    var all = box.dataset.updated, part = box.dataset.laptop;
    if (age(all) > 2) {
      box.textContent = 'These listings were last updated on ' + nice(all) + ', so some jobs may have closed. Check the company\u2019s page before you spend time on an application.';
    } else if (age(part) > 3) {
      box.textContent = 'Part of the board hasn\u2019t been re-checked since ' + nice(part) + '. Jobs marked unverified may have closed.';
    } else return;
    box.hidden = false;
  }

  /* ---------- 2c. Anonymous page counts (off unless goatcounter is set in _config.yml) ---------- */
  function setupCounter() {
    var m = document.querySelector('meta[name="visit-counter"]');
    if (!m || !/^[a-z0-9-]+$/.test(m.content) || location.hostname === 'localhost') return;
    if (navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;
    // Only the page's path is sent: no cookies, and never what someone typed in the search box.
    new Image().src = 'https://' + m.content + '.goatcounter.com/count?p=' + encodeURIComponent(location.pathname) + '&rnd=' + Math.random().toString(36).slice(2);
  }

  /* ---------- 3. Copy buttons on message templates in the guides ---------- */
  function setupCopy() {
    if (!navigator.clipboard || location.pathname.indexOf('/guides/') === -1) return;
    var quotes = document.querySelectorAll('#main blockquote');
    Array.prototype.forEach.call(quotes, function (bq) {
      var text = bq.innerText.trim();
      if (text.length < 60 || !/\[[^\]]+\]/.test(text)) return;
      var wrap = document.createElement('div'); wrap.className = 'copy-row';
      var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'copy-btn'; btn.textContent = 'Copy template';
      var stat = document.createElement('span'); stat.className = 'copy-status'; stat.setAttribute('role', 'status');
      btn.addEventListener('click', function () {
        navigator.clipboard.writeText(text).then(function () { stat.textContent = 'Copied. Replace the [brackets] before you send it.'; },
          function () { stat.textContent = 'Copy failed. Select the text and copy it instead.'; });
      });
      wrap.appendChild(btn); wrap.appendChild(stat); bq.parentNode.insertBefore(wrap, bq.nextSibling);
    });
  }

  /* ---------- 4. Wide guide tables: reachable by keyboard when they scroll ---------- */
  function setupScrollTables() {
    if (location.pathname.indexOf('/guides/') === -1) return;
    var tables = document.querySelectorAll('#main table');
    var wide = Array.prototype.filter.call(tables, function (t) { return t.scrollWidth > t.clientWidth + 1; });
    wide.forEach(function (t) {
      if (t.querySelector('a, button, input')) return;
      var h = t.previousElementSibling;
      while (h && !/^H[2-4]$/.test(h.tagName)) h = h.previousElementSibling;
      t.setAttribute('tabindex', '0'); t.setAttribute('role', 'region');
      t.setAttribute('aria-label', (h ? h.textContent.trim() + ' ' : '') + 'table (scrolls sideways)');
    });
  }

  /* ---------- 5. Back-to-top button on long pages ---------- */
  function setupBackToTop() {
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'back-to-top'; btn.setAttribute('aria-label', 'Back to top'); btn.textContent = '↑ Top'; btn.hidden = true;
    document.body.appendChild(btn);
    var visible = false;
    function tog() { var show = window.scrollY > 600; if (show !== visible) { visible = show; btn.hidden = !show; } }
    window.addEventListener('scroll', tog, { passive: true });
    btn.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });
  }

  function init() { setupTheme(); setupStaleNotice(); setupFilter(); setupPager(); setupCopy(); setupScrollTables(); setupBackToTop(); setupCounter(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
