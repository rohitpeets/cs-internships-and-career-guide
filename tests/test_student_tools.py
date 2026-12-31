"""The plan's tasks, the research list, and the plan, Today and tracker pages in a real browser."""
import functools
import http.server
import json
import re
import shutil
import subprocess
import threading

import pytest

import build_readme
from test_browser import CHROME, ROOT

PLAN = json.loads((ROOT / "_data" / "plan.json").read_text(encoding="utf-8"))["tasks"]
IDS = {t["id"] for t in PLAN}


def slugs(page):
    """Heading anchors the way the site makes them, plus hand-written ids."""
    s = page.read_text(encoding="utf-8")
    heads = [re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", h) for h in re.findall(r"^#{1,4} (.+)$", s, re.M)]
    return {re.sub(r"[^\w\- ]", "", h.lower()).strip().replace(" ", "-") for h in heads} | set(re.findall(r'id="([^"]+)"', s))


@pytest.mark.browser  # not a browser test, but this keeps it out of the daily refresh: a renamed heading must not stop the board
def test_plan_tasks_are_complete_and_their_links_work():
    assert len(IDS) == len(PLAN)
    for t in PLAN:
        assert t["title"] and t["why"] and t["steps"] and t["label"] and ("hours" in t) != ("weekly" in t), t["id"]
        assert set(t.get("need", [])) <= IDS and all(re.fullmatch(r"y[1-4][fsu]|after", a) for a in t["at"]), t["id"]
        if t["link"].startswith("https://"):
            continue
        path, _, anchor = t["link"].partition("#")
        page = ROOT / path.replace("guides/index.html", "guides/README.md")
        page = page if page.exists() else page.with_suffix(".md")
        assert page.exists(), t["link"]
        assert not anchor or anchor in slugs(page), t["link"]


def program(name, deadline, **k):
    return {"name": name, "where": "Somewhere", "url": "https://x.edu/reu", "deadline": deadline, "pay": "$1", "who": "Anyone | <b>", "open_to": "us", "checked": "2026-11-01", **k}


def test_research_page_moves_closed_programs(tmp_path, monkeypatch):
    monkeypatch.setattr(build_readme, "ROOT", tmp_path)  # "today" is 2026-11-16 in every test
    n = build_readme.write_research([program("Late", "2027-03-01"), program("Soon", "2026-11-16"), program("Gone", "2026-11-15"), program("Quiet", "2027-01-06", today=False)])
    page = (tmp_path / "RESEARCH.md").read_text(encoding="utf-8")
    assert n == 3 and page.index("Soon") < page.index("Quiet") < page.index("Late") < page.index("## Closed for this year") < page.index("Gone")
    assert "<b>" not in page and "Anyone / " in page
    assert [p["name"] for p in json.loads((tmp_path / "_data" / "programs.json").read_text())] == ["Soon", "Late"]
    build_readme.write_research([program("Gone", "2026-01-01")])
    assert "has closed for the year" in (tmp_path / "RESEARCH.md").read_text(encoding="utf-8")


@pytest.mark.browser  # kept out of the daily refresh, as above
def test_research_data_is_complete():
    from common import DATA, load_yaml
    for p in load_yaml(DATA / "research.yaml", {})["programs"]:
        assert {"name", "where", "url", "deadline", "pay", "who", "open_to", "checked"} <= set(p) and p["open_to"] in ("us", "any"), p["name"]
        assert str(p["url"]).startswith("https://") and re.fullmatch(r"20\d\d-\d\d-\d\d", str(p["deadline"])), p["name"]


def test_grad_years_show_as_a_tag():
    row = {"title": "Data Intern", "first_seen": "2026-11-10", "tags": {"grad": [2026, 2027, 2028]}}
    assert "📅 grads 2027/2028" in build_readme.tag_str(row) and "🧭 data" in build_readme.tag_str(row)
    assert "📅" not in build_readme.tag_str({**row, "tags": {}})


# ---------- in the browser ----------
browser = [pytest.mark.browser, pytest.mark.skipif(not CHROME, reason="Chrome is not installed")]
TEST_JS = r"""
function check(ok, what) { if (!ok) throw new Error(what); }
function $(s) { return document.querySelector(s); }
"""


@pytest.fixture(scope="module")
def pages(tmp_path_factory):
    d = tmp_path_factory.mktemp("tools")
    shutil.copytree(ROOT / "assets", d / "assets")
    data = {"plan": json.dumps({"tasks": PLAN}), "programs": json.dumps([{"name": "Lab", "url": "https://x.edu", "deadline": "2099-01-01", "open_to": "us"}])}

    def write(name, script):
        src = (ROOT / name).read_text(encoding="utf-8").split("---", 2)
        js = re.search(r"script: (\S+)", src[1])[1]
        body = re.sub(r"\{\{ site\.data\.(\w+) \| jsonify \}\}", lambda m: data[m[1]], src[2])
        body = re.sub(r"\{\{ '([^']*)' \| relative_url \}\}", r"\1", re.sub(r"\{%.*?%\}", "", body))
        out = d / f"t{len(list(d.glob('t*.html')))}.html"
        out.write_text(f"""<!doctype html><html class="js"><meta charset="utf-8"><main id="main">
<script>window.onerror = function (m) {{ document.documentElement.setAttribute('data-error', m); }}; localStorage.clear(); {TEST_JS} {script[0]}</script>{body}</main>
<script src="assets/js/site.js" defer></script><script src="assets/js/{js}" defer></script>
<script>addEventListener('load', function () {{ setTimeout(function () {{ {script[1]}; document.documentElement.setAttribute('data-ok', '1'); }}, 50); }});</script></html>""", encoding="utf-8")
        return out.name

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(d)))
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def run(name, before, after):
        out = subprocess.run([CHROME, "--headless", "--no-sandbox", "--disable-gpu", "--no-proxy-server", "--virtual-time-budget=5000", "--dump-dom",
                              f"http://127.0.0.1:{server.server_port}/{write(name, (before, after))}"], capture_output=True, text=True, encoding="utf-8", timeout=90).stdout
        err = re.search(r'data-error="([^"]*)"', out)
        assert not err and 'data-ok="1"' in out, err and err[1]
    yield run
    server.shutdown()


class TestBrowser:
    pytestmark = browser

    def test_plans_respect_the_students_time(self, pages):
        """Every kind of student, in every month: no plan is empty, repeats a one-off task or runs over their hours."""
        pages("where.html", "", """
          var T = JSON.parse($('#plan-data').textContent).tasks, seen = 0;
          for (var m = 0; m < 14; m++) ['2027-05', '2027-12', '2028-08', '2030-05', '2025-05'].forEach(function (grad) {
            [3, 6, 10].forEach(function (h) { ['software', 'data', 'other', 'unsure'].forEach(function (goal) { [[], ['ds', 'resume', 'project', 'intern']].forEach(function (have) {
              var terms = tiwikPlan.build(T, { a: { grad: grad, goal: goal, hours: h, have: have }, done: {}, later: {}, no: {} }, new Date(2026, 11 + m, 15)), once = {}, who = [grad, h, goal, have.length, m].join(' ');
              check(terms.length && terms[0].tasks.length > 1 || terms.length === 1, 'empty plan: ' + who);
              terms.forEach(function (t) {
                function cost(x) { return x.weekly ? t.pace[x.id] * t.weeks : x.hours; }
                var sum = t.tasks.reduce(function (s, x) { return s + cost(x); }, 0), two = t.tasks.slice(0, 2).reduce(function (s, x) { return s + cost(x); }, 0);
                check(t.tasks.length, 'empty term: ' + who); check(sum <= Math.max(h * t.weeks, two), 'over time: ' + who);
                t.tasks.forEach(function (x) { if (!x.weekly) { check(!once[x.id], 'repeated ' + x.id + ': ' + who); once[x.id] = 1; } });
              }); seen++;
            }); }); });
          });
          check(seen === 1680, 'ran ' + seen);""")

    def test_setup_builds_and_saves_a_plan(self, pages):
        pages("where.html", "", """
          $('#grad').selectedIndex = $('#grad').options.length - 1; $('input[value=software]').click(); $('input[name=hours][value="6"]').click(); $('#build').click();
          check(!$('#plan').hidden && document.querySelectorAll('.term').length > 5, 'no plan'); check(!$('#setup').open, 'setup stays open');
          $('.tasks input').click();
          check(Object.keys(JSON.parse(localStorage.getItem('tiwik.plan')).done).length === 1, 'tick not saved');
          $('#forget').click(); check(localStorage.getItem('tiwik.plan'), 'deleted without asking twice'); $('#forget').click(); check(!localStorage.getItem('tiwik.plan'), 'not deleted');""")

    def test_today_shows_three_steps_and_undo(self, pages):
        plan = "localStorage.setItem('tiwik.plan', JSON.stringify({ a: { grad: (new Date().getFullYear() + 3) + '-05', goal: 'data', hours: 10, have: [] } }));"
        pages("today.html", plan, """
          var h = function () { return [].map.call(document.querySelectorAll('.next-item h3'), function (x) { return x.textContent; }); }, was = h();
          check(was.length === 3, 'steps: ' + was); $('.next-actions .btn:nth-child(3)').click(); check(h().indexOf(was[0]) === -1, 'still there');
          $('#today-status button').click(); check(h().join() === was.join(), 'undo');""")
        pages("today.html", "", "check(!$('#today-empty').hidden && $('#today').hidden, 'needs the empty state')")
        pages("today.html", "localStorage.setItem('tiwik.plan', '{broken');", "check(!$('#today-empty').hidden, 'damaged data')")

    def test_tracker_csv_round_trip_and_bad_links(self, pages):
        pages("tracker.html", """localStorage.setItem('tiwik.apps', JSON.stringify([{ id: 'a', company: '=HYPERLINK("x")', role: '<img src=x onerror=alert(1)>', url: 'javascript:alert(1)', stage: 'applied', notes: 'a,"b"\\nc', updated: '2020-01-01' }]));""", r"""
          check(!$('#apps img') && !$('#apps a'), 'unsafe content rendered');
          var csv = tiwikTracker.toCSV(tiwikApps.all()); check(csv.indexOf("'=HYPERLINK") !== -1, 'formula not neutralised');
          var back = tiwikTracker.fromCSV(csv)[0]; check(back.company === '=HYPERLINK("x")' && back.notes === 'a,"b"\nc' && back.url === '', JSON.stringify(back));
          var o = tiwikTracker.fromCSV('Employer,Position,Status,Applied on\nAcme,SWE,OA,1/5/2027\n')[0]; check(o.company === 'Acme' && o.stage === 'test' && o.applied === '2027-01-05', JSON.stringify(o));
          check(tiwikTracker.fromCSV('a,b\n1,2') === null, 'no company column');
          $('#stage-a').value = 'interview'; $('#stage-a').dispatchEvent(new Event('change')); check(tiwikApps.all()[0].stage === 'interview', 'stage');""")


@pytest.mark.browser
def test_every_track_has_a_color_a_map_line_a_tile_and_a_drawing():
    from build_readme import TRACKS
    css, home = (ROOT / "assets/css/site.css").read_text(encoding="utf-8"), (ROOT / "index.html").read_text(encoding="utf-8")
    for slug, _ in TRACKS:
        assert f"--t-{slug}:#" in css and f'[data-k="{slug}"]' in css, slug
        assert home.count(f'<path data-k="{slug}"') == 2, slug  # the wide map and the phone one
        assert home.count(f"/track-{slug}.html") == 3, slug     # both maps and the tile
    from xml.etree import ElementTree
    drawn = {e.get("id") for e in ElementTree.parse(ROOT / "assets/art.svg").iter() if e.tag.endswith("symbol")}  # a broken file hides every drawing
    assert {slug for slug, _ in TRACKS} | {"papers", "calendar", "books"} <= drawn
