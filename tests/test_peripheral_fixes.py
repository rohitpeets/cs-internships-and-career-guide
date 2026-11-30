import compare_simplify
import audit_sample
import check_robots
import common


def test_non_us_filter_keeps_us_states_named_like_countries():
    assert not compare_simplify.is_non_us("Albuquerque, New Mexico")
    assert not compare_simplify.is_non_us("Indianapolis, Indiana")
    assert not compare_simplify.is_non_us("Los Alamos, NM, New Mexico")


def test_non_us_filter_drops_foreign():
    assert compare_simplify.is_non_us("London, United Kingdom, UK")
    assert compare_simplify.is_non_us("Toronto, Ontario, Canada")
    assert compare_simplify.is_non_us("Mexico City, Mexico")
    assert compare_simplify.is_non_us("Bangalore, India")


def test_audit_link_neutralizes_evil_title_and_url():
    r = {"company": "Ev*il", "title": "X](http://evil) |", "url": "javascript:alert(1)"}
    out = audit_sample.link(r)
    assert "](http://evil)" not in out
    assert "javascript:" not in out
    assert "|" not in out
    assert "\\]" in out


def test_audit_link_keeps_safe_url():
    r = {"company": "Acme", "title": "SWE Intern", "url": "https://acme.example/jobs/1"}
    assert audit_sample.link(r).endswith("(https://acme.example/jobs/1)")


def test_check_unavailable_is_tallied_not_raised(monkeypatch):
    def boom(self, url):
        raise common.Unavailable("robots 503")
    monkeypatch.setattr(common.Http, "robots_allow", boom)
    c = {"name": "X", "ats": "workday", "board": "x.wd1/Site"}
    assert check_robots.check(c) == (c, "unavailable")


def test_check_blocked_and_malformed(monkeypatch):
    def blocked(self, url):
        raise common.Blocked("no")
    monkeypatch.setattr(common.Http, "robots_allow", blocked)
    c = {"name": "X", "ats": "workday", "board": "x.wd1/Site"}
    assert check_robots.check(c) == (c, False)
    bad = {"name": "Y", "ats": "workday", "board": "nosplit"}
    assert check_robots.check(bad) == (bad, "skipped")
