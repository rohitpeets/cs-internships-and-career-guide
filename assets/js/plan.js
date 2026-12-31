/* The plan (where.html) and Today (today.html). Plain rules over _data/plan.json: no AI, no server.
   Answers and progress stay in this browser under 'tiwik.plan'. */
(function () {
  'use strict';
  var KEY = 'tiwik.plan';
  var DAY = 864e5;

  function readJSON(id) { var n = document.getElementById(id); try { return JSON.parse(n.textContent) || null; } catch (e) { return null; } }
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.a && /^\d{4}-(05|08|12)$/.test(s.a.grad)) return { a: s.a, done: s.done || {}, later: s.later || {}, no: s.no || {} };
    } catch (e) { /* private mode or damaged data: start again */ }
    return null;
  }
  function store(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch (e) { return false; } }

  /* ---------- dates and terms ---------- */
  function iso(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function parse(s) { var p = s.split('-'); return new Date(+p[0], p[1] - 1, +(p[2] || 1)); }
  function daysTo(s, now) { return Math.round((parse(s) - parse(iso(now))) / DAY); }
  function nice(s) { return parse(s).toLocaleDateString('en-US', { month: 'long', day: 'numeric' }); }
  // the spring in which a school year ends: September 2026 to August 2027 is 2027
  function schoolYear(y, m) { return m >= 9 ? y + 1 : y; }
  var SEASONS = { s: { name: 'Spring', from: 1, to: 5, weeks: 15 }, u: { name: 'Summer', from: 6, to: 8, weeks: 11 }, f: { name: 'Fall', from: 9, to: 12, weeks: 14 } };
  function seasonOf(m) { return m <= 5 ? 's' : m <= 8 ? 'u' : 'f'; }

  /* Every term from now to graduation. Its stage counts back from graduation, so transfer students, late starters and
     five-year degrees are placed by the time they have left, not by age or credits. */
  function termsFor(grad, now) {
    var g = grad.split('-'), gy = +g[0], gm = +g[1], last = schoolYear(gy, gm);
    var y = now.getFullYear(), m = now.getMonth() + 1, out = [];
    if (y > gy || (y === gy && m > gm)) return [{ stage: 'after', label: 'Your search', weeks: 12, year: y }];
    var s = seasonOf(m), first = true;
    while (y < gy || (y === gy && SEASONS[s].from <= gm)) {
      var info = SEASONS[s], left = last - schoolYear(y, info.from), weeks = info.weeks;
      if (first) weeks = Math.min(weeks, Math.max(1, Math.ceil((new Date(y, info.to, 0) - now) / DAY / 7)));
      // a term with under three weeks left is over in practice: start with the next one, unless it's the last
      var isLast = y === gy && info.to >= gm;
      if (!(first && weeks < 3 && !isLast)) out.push({ stage: ('y' + Math.max(1, 4 - left) + s).replace('y4u', 'y4s'),  // finishing in August: one more round of the last term
         label: info.name + ' ' + y, weeks: weeks, year: y, season: s });
      first = false;
      if (s === 's') s = 'u'; else if (s === 'u') s = 'f'; else { s = 's'; y++; }
    }
    return out;
  }

  /* ---------- the plan ---------- */
  function fits(t, a) {
    if (t.goals && t.goals.indexOf(a.goal) === -1) return false;
    if (t.skip && a.have.indexOf(t.skip) !== -1) return false;
    if (t.has && a.have.indexOf(t.has) === -1) return false;
    return !(t.visa && !a.visa);
  }

  /* Puts each task in the first term it belongs to and has room for. "core" tasks that a late starter missed are pulled
     into the first term; anything else from an earlier year is dropped. Weekly habits shrink to fit and share at most 70% of
     the time, so one-off tasks still get done. Hours never go over what the student entered, except that a term always
     keeps its two most important tasks. */
  function build(tasks, state, now) {
    var a = state.a, terms = termsFor(a.grad, now), used = {}, order = ['y1f', 'y1s', 'y1u', 'y2f', 'y2s', 'y2u', 'y3f', 'y3s', 'y3u', 'y4f', 'y4s', 'after'];
    var gotten = { resume: a.have.indexOf('resume') !== -1, project: a.have.indexOf('project') !== -1 };
    var carry = [];
    terms.forEach(function (term, i) {
      var budget = +a.hours * term.weeks, spent = 0, habits = 0, here = order.indexOf(term.stage);
      var current = term.year === now.getFullYear() && term.season === seasonOf(now.getMonth() + 1);
      var month = current ? now.getMonth() + 1 : term.season ? SEASONS[term.season].from : 1;
      var pool = tasks.filter(function (t) {
        if (state.no[t.id] || !fits(t, a) || (t.until && month > t.until)) return false;
        if (t.weekly) return t.at.indexOf(term.stage) !== -1;
        if (used[t.id]) return false;
        var late = i === 0 && t.core && order.indexOf(t.at[t.at.length - 1] === 'after' ? t.at[t.at.length - 2] || 'after' : t.at[t.at.length - 1]) < here;
        return t.at.indexOf(term.stage) !== -1 || late || (t.core && carry.indexOf(t.id) !== -1);
      });
      pool.sort(function (x, y) { return x.p - y.p || (y.core ? 1 : 0) - (x.core ? 1 : 0) || tasks.indexOf(x) - tasks.indexOf(y); });
      term.tasks = []; term.left = []; term.pace = {};
      function ready(t) { return !(t.need || []).some(function (n) { return !gotten[n] && !state.done[n] && !used[n]; }); }
      function pace(t) { return Math.min(t.weekly, Math.floor(Math.min(budget * 0.7 - habits, budget - spent) / term.weeks)); }  // whole hours a week
      function take(t) {
        var cost = t.hours;
        if (t.weekly) { term.pace[t.id] = Math.max(1, pace(t)); cost = term.pace[t.id] * term.weeks; habits += cost; }
        term.tasks.push(t); used[t.id] = true; spent += state.done[t.id] && !t.weekly ? 0 : cost;
      }
      var again = true;
      while (again) {  // repeat: placing the resume makes "apply every week" ready
        again = false;
        for (var k = 0; k < pool.length; k++) {
          var t = pool[k];
          if (term.tasks.indexOf(t) !== -1 || !ready(t)) continue;
          if ((t.weekly ? pace(t) >= 1 : spent + t.hours <= budget) || term.tasks.length < 2) { take(t); again = true; break; }
        }
      }
      pool.forEach(function (t) {
        if (term.tasks.indexOf(t) !== -1) return;
        var next = terms[i + 1];
        if (t.weekly || !next || !(t.core || t.at.indexOf(next.stage) !== -1)) term.left.push(t);
        else if (t.core) carry.push(t.id);
      });
      term.hours = Math.round(spent);
    });
    return terms;
  }

  /* ---------- small DOM helpers: text is always set as text, never as HTML ---------- */
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function add(p) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) p.appendChild(arguments[i]); return p; }
  var base = '/';
  function href(t, a) {
    if (/^https?:/.test(t.link)) return t.link;
    if (!t.jobs) return base + t.link;
    var tags = ['g' + a.grad.slice(0, 4)];
    if (a.goal === 'software' || a.goal === 'data') tags.push(a.goal);
    return base + t.link + '?tags=' + tags.join(',');
  }
  function linkTo(t, a, cls) { var n = el('a', cls, t.label); n.href = href(t, a); return n; }
  function timeText(t, pace) { return t.weekly ? pace + (pace === 1 ? ' hour' : ' hours') + ' a week' : t.hours ? 'About ' + t.hours + (t.hours === 1 ? ' hour' : ' hours') : 'Part of your class'; }
  function detail(t) {
    var box = el('div', 'task-detail'), ul = el('ul');
    t.steps.forEach(function (s) { ul.appendChild(el('li', '', s)); });
    add(box, ul);
    if (t.done) add(box, add(el('p'), el('strong', '', 'Finished when: '), document.createTextNode(t.done)));
    return box;
  }

  /* ---------- where.html ---------- */
  function setupPlanPage(root, tasks) {
    var form = document.getElementById('planner'), sel = document.getElementById('grad'), box = document.getElementById('setup');
    var section = document.getElementById('plan'), out = document.getElementById('terms'), ribbon = document.getElementById('ribbon'), said = document.getElementById('plan-status');
    var now = new Date(), state = load();

    function option(v, label) { var o = el('option', '', label); o.value = v; sel.appendChild(o); }
    option('', 'Choose a term');
    option((now.getFullYear() - 1) + '-05', 'I\u2019ve already graduated');
    for (var y = now.getFullYear(); y <= now.getFullYear() + 5; y++) {
      [['05', 'Spring '], ['08', 'Summer '], ['12', 'Fall ']].forEach(function (x) {
        if (y > now.getFullYear() || +x[0] >= now.getMonth() + 1) option(y + '-' + x[0], x[1] + y);
      });
    }

    function fill(a) {
      if (!Array.prototype.some.call(sel.options, function (o) { return o.value === a.grad; })) {
        sel.value = a.grad < iso(now).slice(0, 7) ? sel.options[1].value : '';
      } else sel.value = a.grad;
      ['goal', 'hours'].forEach(function (n) { var r = form.querySelector('input[name="' + n + '"][value="' + a[n] + '"]'); if (r) r.checked = true; });
      form.querySelector('input[name="visa"][value="' + (a.visa ? 'yes' : '') + '"]').checked = true;
      a.have.forEach(function (h) { var c = form.querySelector('input[name="have"][value="' + h + '"]'); if (c) c.checked = true; });
    }
    function val(n) { var c = form.querySelector('input[name="' + n + '"]:checked'); return c ? c.value : ''; }

    function render() {
      var terms = build(tasks, state, now), a = state.a;
      section.hidden = false;
      document.getElementById('setup-label').textContent = 'Change your answers';
      document.getElementById('build').textContent = 'Update my plan';
      document.getElementById('plan-title').textContent = terms[0].stage === 'after' ? 'Your search plan' : 'From now to graduation';
      document.getElementById('plan-summary').textContent = terms[0].stage === 'after'
        ? 'Sized to about ' + a.hours + ' hours a week.'
        : terms.length + (terms.length === 1 ? ' term' : ' terms') + ' left, sized to about ' + a.hours + ' hours a week. Tick things off as you finish them.';
      ribbon.textContent = ''; out.textContent = '';
      ribbon.hidden = terms.length < 2;
      terms.forEach(function (term, i) {
        var id = 'term-' + i, link = el('a', i === 0 ? 'now' : '');
        link.href = '#' + id;
        add(link, el('span', 'ribbon-term', term.label), i === 0 ? el('span', 'ribbon-now', 'Now') : null);
        ribbon.appendChild(link);
        if (i === terms.length - 1) ribbon.appendChild(el('span', 'ribbon-end', 'Graduate'));

        var sec = el('section', 'term'); sec.setAttribute('aria-labelledby', id);
        var h = el('h3', '', term.label); h.id = id; h.tabIndex = -1;
        add(sec, h, el('p', 'hint', 'About ' + term.hours + ' hours over ' + term.weeks + (term.weeks === 1 ? ' week.' : ' weeks.')));
        var ul = el('ul', 'tasks');
        term.tasks.forEach(function (t) {
          var li = el('li', state.done[t.id] && !t.weekly ? 'is-done' : '');
          var row = el('div', 'task-row'), name;
          if (t.weekly) name = el('span', 'task-name', t.title);
          else {
            name = el('label', 'task-name');
            var c = el('input'); c.type = 'checkbox'; c.checked = !!state.done[t.id];
            c.addEventListener('change', function () {
              if (c.checked) state.done[t.id] = iso(new Date()); else delete state.done[t.id];
              li.className = c.checked ? 'is-done' : '';
              said.textContent = store(state) ? (c.checked ? 'Marked done: ' : 'Marked not done: ') + t.title : 'This browser won\u2019t save changes.';
            });
            add(name, c, el('span', '', t.title));
          }
          add(row, name, el('span', 'task-time', timeText(t, term.pace[t.id])));
          var d = el('details'), sm = el('summary', '', 'How'); sm.appendChild(el('span', 'visually-hidden', ': ' + t.title));
          add(d, sm, el('p', '', t.why), detail(t), add(el('p'), linkTo(t, state.a)));
          ul.appendChild(add(li, row, d));
        });
        add(sec, ul);
        if (term.left.length) {
          var more = el('details', 'left-out'), list = el('ul');
          term.left.forEach(function (t) { list.appendChild(add(el('li'), linkTo(t, state.a), document.createTextNode(' ' + t.title))); });
          add(sec, add(more, el('summary', '', 'Left out to fit your hours (' + term.left.length + ')'), list));
        }
        out.appendChild(sec);
      });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var a = { grad: sel.value, goal: val('goal'), hours: +val('hours'), visa: val('visa') === 'yes',
        have: Array.prototype.map.call(form.querySelectorAll('input[name="have"]:checked'), function (c) { return c.value; }) };
      state = state || { done: {}, later: {}, no: {} };
      state.a = a;
      var ok = store(state);
      render();
      box.open = false;
      said.textContent = ok ? 'Plan ready.' : 'Plan ready, but this browser won\u2019t save it.';
      document.getElementById('plan-title').focus();
    });
    document.getElementById('forget').addEventListener('click', function () {
      if (this.dataset.sure !== '1') { this.dataset.sure = '1'; this.textContent = 'Delete it? This can\u2019t be undone. Press again to delete.'; return; }
      try { localStorage.removeItem(KEY); } catch (e) { /* */ }
      state = null; section.hidden = true; form.reset(); box.open = true;
      this.dataset.sure = ''; this.textContent = 'Delete my plan from this browser';
      document.getElementById('setup-label').textContent = 'Set up your plan';
      document.getElementById('build').textContent = 'Build my plan';
      said.textContent = 'Plan deleted.'; sel.focus();
    });
    if (state) { fill(state.a); render(); box.open = false; }
  }

  /* ---------- today.html ---------- */
  function setupToday(root, tasks, programs) {
    var state = load(), now = new Date(), today = iso(now);
    document.getElementById(state ? 'today' : 'today-empty').hidden = false;
    if (!state) return;
    var list = document.getElementById('next'), said = document.getElementById('today-status'), apps = window.tiwikApps.all();
    var student = termsFor(state.a.grad, now)[0].stage !== 'after';
    var mine = !student ? [] : (programs || []).filter(function (p) { var d = daysTo(p.deadline, now); return d >= 0 && d <= 45 && (p.open_to === 'any' || !state.a.visa); });

    var paces = {};
    /* This term's unfinished tasks, in order. A research deadline within three weeks jumps the queue. */
    function upNext() {
      var all = [];
      paces = {};
      build(tasks, state, now).forEach(function (term) { term.tasks.forEach(function (t) { if (all.indexOf(t) === -1) { all.push(t); paces[t.id] = term.pace[t.id]; } }); });
      all = all.filter(function (t) { return (t.weekly || !state.done[t.id]) && !(state.later[t.id] > today) && t.id !== 'work'; });
      var soon = mine.some(function (p) { return daysTo(p.deadline, now) <= 21; });
      var i = all.map(function (t) { return t.id; }).indexOf('research');
      if (soon && i > 0) all.unshift(all.splice(i, 1)[0]);
      return all.slice(0, 3);
    }
    function act(change, message) {
      var before = JSON.stringify(state);
      change();
      var ok = store(state);
      render();
      said.textContent = ok ? message + ' ' : 'This browser won\u2019t save changes. ';
      var undo = el('button', 'link-btn', 'Undo'); undo.type = 'button';
      undo.addEventListener('click', function () { state = JSON.parse(before); store(state); render(); said.textContent = 'Undone.'; document.getElementById('next-title').focus(); });
      said.appendChild(undo);
      document.getElementById('next-title').focus();
    }
    function inDays(n) { return iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n)); }

    function render() {
      list.textContent = '';
      var next = upNext();
      next.forEach(function (t) {
        var li = el('li', 'next-item');
        add(li, el('h3', '', t.title), el('p', '', t.why), detail(t));
        var go = add(el('p', 'next-go'), linkTo(t, state.a, 'btn primary'), el('span', 'hint', timeText(t, paces[t.id])));
        var row = el('div', 'next-actions');
        function button(label, change, message) {
          var b = el('button', 'btn small', label); b.type = 'button'; b.appendChild(el('span', 'visually-hidden', ': ' + t.title));
          b.addEventListener('click', function () { act(change, message); }); row.appendChild(b);
        }
        if (t.weekly) button('Done this week', function () { state.later[t.id] = inDays(7); }, 'Nice work. It comes back next week.');
        else button('Done', function () { state.done[t.id] = today; }, 'Marked done.');
        button('Not now', function () { state.later[t.id] = inDays(14); }, 'Moved. It comes back in two weeks.');
        button('Not for me', function () { state.no[t.id] = 1; }, 'Removed from your plan.');
        list.appendChild(add(li, go, row));
      });
      if (!next.length) list.appendChild(el('li', 'next-item', 'Nothing left for now. Rest, or look at your whole plan to pull something forward.'));
    }

    var dates = document.getElementById('dates'), items = [];
    mine.slice(0, 4).forEach(function (p) { items.push({ date: p.deadline, text: p.name, note: 'Research program closes', url: p.url }); });
    apps.forEach(function (a) { if (a.nextDate && daysTo(a.nextDate, now) <= 30 && ['rejected', 'withdrawn', 'accepted'].indexOf(a.stage) === -1) items.push({ date: a.nextDate, text: a.next || 'Next step', note: a.company, url: base + 'tracker.html' }); });
    items.sort(function (x, y) { return x.date < y.date ? -1 : x.date > y.date ? 1 : 0; });
    items.slice(0, 10).forEach(function (x) {
      var d = daysTo(x.date, now), link = el('a', '', x.text); link.href = x.url;
      dates.appendChild(add(el('li', d <= 7 ? 'soon' : ''), add(el('span', 'when'), el('strong', '', nice(x.date)), el('span', '', d < 0 ? 'Overdue' : d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : 'In ' + d + ' days')), add(el('span', 'what'), link, el('span', '', x.note))));
    });
    if (!items.length) dates.appendChild(el('li', 'none', 'No dates in the next few weeks. Next steps you add in the tracker show up here.'));
    else if (mine.length) { var all = el('a', '', 'All research programs'); all.href = base + 'RESEARCH.html'; dates.appendChild(add(el('li', 'none'), all)); }

    var quiet = apps.filter(function (a) { return (a.stage === 'applied' || a.stage === 'test' || a.stage === 'interview') && a.updated && daysTo(a.updated, now) <= -14; });
    quiet.slice(0, 5).forEach(function (a) {
      var link = el('a', '', a.company); link.href = base + 'tracker.html';
      document.getElementById('follow-list').appendChild(add(el('li'), add(el('span', 'what'), link, el('span', '', a.role + ', no change in ' + -daysTo(a.updated, now) + ' days'))));
    });
    document.getElementById('follow').hidden = !quiet.length;
    render();
  }

  window.tiwikPlan = { terms: termsFor, build: build };  // for the tests
  var data = readJSON('plan-data'), where = document.getElementById('planner-root'), todayRoot = document.getElementById('today-root');
  if (!data) return;
  base = (where || todayRoot).getAttribute('data-base') || '/';
  if (where) setupPlanPage(where, data.tasks); else setupToday(todayRoot, data.tasks, readJSON('program-data'));
})();
