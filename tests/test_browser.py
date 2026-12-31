"""Opens the board in headless Chrome. The Python tests can't see a crash in site.js, and one broke the search across
pages for weeks. Skipped when Chrome isn't installed; the daily refresh leaves these out (-m "not browser")."""
import functools
import html
import http.server
import json
import re
import shutil
import subprocess
import threading
from datetime import date
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
CHROME = next((p for p in map(shutil.which, ("google-chrome-stable", "google-chrome", "chromium", "chromium-browser")) if p), None)
pytestmark = [pytest.mark.browser, pytest.mark.skipif(not CHROME, reason="Chrome is not installed")]

ROWS = [("Acme", "SWE Intern", "Austin, TX", "🛂❌ no sponsor<br>📅 grads 2010"), ("Beta", "Data Intern", "Remote", "🧭 data<br>🌐 remote"),
        ("Gamma", "Cyber Intern", "Reston, VA", "🗽 citizens"), ("Delta", "ML Intern", "Dallas, TX", "🛂✅ sponsors<br>⚠ unverified")]
OTHER_PAGE = ["Echo", "Firmware Intern", "Houston, TX", "", "https://x.com/9", "INTERNSHIPS-2.html"]


@pytest.fixture(scope="module")
def site(tmp_path_factory):
    d = tmp_path_factory.mktemp("site")
    shutil.copytree(ROOT / "assets", d / "assets")
    index = [[c, r, loc, t.replace("<br>", " "), "https://x.com/1", "INTERNSHIPS.html"] for c, r, loc, t in ROWS] + [OTHER_PAGE]
    (d / "assets" / "search-index.json").write_text(json.dumps(index), encoding="utf-8")
    body = "".join(f'<tr><td>{c}</td><td><a href="https://x.com/1">{r}</a></td><td>{loc}</td><td>{t}</td></tr>' for c, r, loc, t in ROWS)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(_Quiet, directory=str(d)))
    base = f"http://127.0.0.1:{server.server_port}"
    (d / "INTERNSHIPS.html").write_text(f"""<!doctype html><html class="js"><meta charset="utf-8">
<link rel="canonical" href="{base}/INTERNSHIPS.html"><link rel="stylesheet" href="assets/css/site.css">
<script>window.onerror = function (m) {{ document.documentElement.setAttribute('data-error', m); }};</script>
<script src="assets/js/site.js" defer></script>
<p id="stale-notice" data-updated="2020-01-01" data-laptop="2020-01-01" hidden></p>
<main id="main" class="page prose wide board"><div class="job-filter" id="job-filter"></div>
<div class="pager-bar" data-stem="INTERNSHIPS" data-page="1" data-total="2"><p><strong>1</strong> <a href="INTERNSHIPS-2.html">2</a></p></div>
<table><thead><tr><th>Company</th><th>Role</th><th>Location</th><th>Tags</th></tr></thead><tbody>{body}</tbody></table></main></html>""", encoding="utf-8")
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield base
    server.shutdown()


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def _open(url):
    out = subprocess.run([CHROME, "--headless", "--no-sandbox", "--disable-gpu", "--virtual-time-budget=5000", "--dump-dom", url],
                         capture_output=True, text=True, encoding="utf-8", timeout=90).stdout
    err = re.search(r'data-error="([^"]*)"', out)
    assert not err, f"site.js crashed: {html.unescape(err.group(1))}"
    return out


def _shown(page):
    return [re.sub("<[^>]+>", "", cell).split(": ")[-1] for attrs, cell in re.findall(r"<tr([^>]*)><td>(.*?)</td>", page) if "hidden" not in attrs]


def test_page_loads_and_warns_about_old_listings(site):
    page = _open(f"{site}/INTERNSHIPS.html")
    assert _shown(page) == ["Acme", "Beta", "Gamma", "Delta"]
    assert "last updated on January 1, 2020" in page and "Jump to" in page
    assert page.count('target="_blank"') == len(ROWS)


def test_search_finds_jobs_on_other_pages(site):
    page = _open(f"{site}/INTERNSHIPS.html?q=texas")
    assert _shown(page) == ["Acme", "Delta"]
    assert page.count('class="save-job"') == len(ROWS)
    assert "1 more match on other pages" in page and "INTERNSHIPS-2.html?q=texas" in page


@pytest.mark.parametrize("query, companies", [
    ("tags=sponsors", ["Delta"]), ("tags=not-stated", ["Beta"]), ("tags=open", ["Acme", "Beta", "Delta"]),
    ("tags=no-sponsor,not-stated", ["Acme", "Beta"]), ("tags=open,unverified", ["Delta"]),
    ("tags=data", ["Beta"]), ("tags=software,data", ["Beta"]),
    ("open=1", ["Acme", "Beta", "Delta"])])  # a link shared before the redesign
def test_filters(site, query, companies):
    assert _shown(_open(f"{site}/INTERNSHIPS.html?{query}")) == companies


def test_graduation_filter(site):
    """A job limited to other classes is hidden; one that states no year stays."""
    year = date.today().year + (date.today().month >= 7)  # site.js works out this year's seniors the same way
    page = _open(f"{site}/INTERNSHIPS.html?tags=g{year}")
    assert _shown(page) == ["Beta", "Gamma", "Delta"] and f'data-id="g{year + 3}"' in page
