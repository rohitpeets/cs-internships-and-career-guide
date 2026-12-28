"""recheck_manual: only a page that clearly shows the job renews it, and an unclear answer changes nothing."""
from datetime import date

import build_readme
import recheck_manual as rm

TODAY = date(2026, 12, 27)
JOB = {"company": "Acme", "title": "Software Engineer Intern", "url": "https://acme.com/jobs/12345", "expires": "2026-11-30"}


def test_due_rows():
    assert rm.due(JOB, TODAY, 7) and rm.due({**JOB, "expires": "2027-01-02"}, TODAY, 7)
    assert not rm.due({**JOB, "expires": "2027-02-01"}, TODAY, 7) and not rm.due({"title": "x"}, TODAY, 7)
    assert rm.due({**JOB, "expires": "2027-02-01", "unverified": True}, TODAY, 7)


def test_states():
    page = "<h1>Software Engineer Intern</h1>"
    assert rm.state_of(200, JOB["url"], page, JOB, TODAY) == "verified"
    assert rm.state_of(200, "https://acme.com/search", page, JOB, TODAY) == "unverified"  # redirected away from the job
    assert rm.state_of(200, JOB["url"], page + "This position has been filled", JOB, TODAY) == "unverified"
    assert rm.state_of(404, JOB["url"], "", JOB, TODAY) == "dead"


def test_feed_dates_ignore_builds_without_a_fetch():
    rows = [{"source": "greenhouse", "last_seen": "2026-11-30"}, {"source": "workday", "last_seen": "2026-11-28"},
            {"source": "manual", "last_seen": "2026-12-27"}]
    assert build_readme.feed_dates(rows) == ("2026-11-30", "2026-11-28")


def test_pager_links_work_on_github():
    nav = build_readme.section_nav("INTERNSHIPS", 9, 17)
    assert "[8](INTERNSHIPS-8.md) **9** [10](INTERNSHIPS-10.md)" in nav and "[1](INTERNSHIPS.md) …" in nav
    assert ".html" not in nav and "Prev" not in build_readme.section_nav("INTERNSHIPS", 1, 17)
