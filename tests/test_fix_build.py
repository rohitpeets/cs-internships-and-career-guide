"""build_readme: paginated track pages, one up-front unsafe-link filter, sanitized must_have / career_pages."""
import json
from datetime import date

import build_readme
from common import today_date


def _post(i, title="Software Engineer Intern", section="internship", url=None, company="Acme"):
    return {"id": str(i), "company": company, "title": f"{title} {i}", "section": section, "location": "Austin, TX",
            "url": url if url is not None else f"https://x.com/jobs/{i}", "tags": {}, "status": "open",
            "first_seen": today_date().isoformat(), "posted": today_date().isoformat()}


def _build(tmp_path, monkeypatch, rows, must=None, pages=None):
    (tmp_path / "assets").mkdir(exist_ok=True)
    data = tmp_path / "data"
    data.mkdir(exist_ok=True)
    (data / "postings.json").write_text(json.dumps(rows), encoding="utf-8")
    (data / "must_have.yaml").write_text(json.dumps({"companies": must or []}), encoding="utf-8")  # JSON is valid YAML
    (data / "career_pages.yaml").write_text(json.dumps({"pages": pages or {}}), encoding="utf-8")
    (data / "companies.yaml").write_text(json.dumps({"companies": []}), encoding="utf-8")
    monkeypatch.setattr(build_readme, "ROOT", tmp_path)
    monkeypatch.setattr(build_readme, "DATA", data)
    monkeypatch.setattr(build_readme, "POSTINGS", data / "postings.json")
    monkeypatch.setattr(build_readme, "COMPANIES", data / "companies.yaml")
    build_readme.main()
    return json.loads((tmp_path / "assets" / "search-index.json").read_text(encoding="utf-8"))


def _job_lines(path):
    return [ln for ln in path.read_text(encoding="utf-8").splitlines() if ln.startswith("| Acme |")]


def test_track_pages_are_paginated_like_internships(tmp_path, monkeypatch):
    n = build_readme.MAX_ROWS_PER_PAGE * 2 + 5
    rows = [_post(i) for i in range(n)] + [_post(1000 + i, "New Grad Software Engineer", "new_grad") for i in range(3)]
    (tmp_path / "track-software-9.md").write_text("stale", encoding="utf-8")  # left over from a bigger run
    _build(tmp_path, monkeypatch, rows)
    pages = [tmp_path / "track-software.md", tmp_path / "track-software-2.md", tmp_path / "track-software-3.md"]
    assert all(p.exists() for p in pages)
    assert not (tmp_path / "track-software-4.md").exists() and not (tmp_path / "track-software-9.md").exists()
    sizes = [len(_job_lines(p)) for p in pages]
    assert max(sizes) <= build_readme.MAX_ROWS_PER_PAGE and sum(sizes) == n + 3
    assert all(p.stat().st_size < build_readme.MAX_PAGE_BYTES for p in pages)
    first = pages[0].read_text(encoding="utf-8")
    assert "page 1 of 3" in first and "(track-software-2.md)" in first  # .md links work on GitHub, and the site build turns them into .html
    assert f"## Internships ({n})" in first
    assert "## New grad (3)" in pages[2].read_text(encoding="utf-8") and "## New grad" not in first
    assert f"{n + 3} open" in first  # the header counts the whole track, not one page
    assert (tmp_path / "track-data.md").exists() and "page 1 of" not in (tmp_path / "track-data.md").read_text(encoding="utf-8")
    assert "Nothing open in this track right now" in (tmp_path / "track-data.md").read_text(encoding="utf-8")


def test_unsafe_rows_are_dropped_up_front_so_counts_and_index_agree(tmp_path, monkeypatch):
    good = [_post(i) for i in range(130)]
    bad = [_post(500 + i, url="javascript:alert(1)") for i in range(10)] + [_post(600, url="https://x.com/a b")]
    # unsafe rows sort first (newest), so a late filter would shift every row's page number
    for r in bad:
        r["posted"] = r["first_seen"] = "2999-01-01"
    idx = _build(tmp_path, monkeypatch, bad + good)
    assert len(idx) == 130 and all(e[4].startswith("https://") for e in idx)
    main_page = (tmp_path / "INTERNSHIPS.md").read_text(encoding="utf-8")
    page2 = (tmp_path / "INTERNSHIPS-2.md").read_text(encoding="utf-8")
    assert "130 open" in main_page and not (tmp_path / "INTERNSHIPS-3.md").exists()
    assert len(_job_lines(tmp_path / "INTERNSHIPS.md")) == build_readme.MAX_ROWS_PER_PAGE and len(_job_lines(tmp_path / "INTERNSHIPS-2.md")) == 10
    for url, page_file in ((e[4], e[5]) for e in idx):  # every index entry points at the page that really lists it
        assert url in (main_page if page_file == "INTERNSHIPS.html" else page2)
    assert "130 open roles" in (tmp_path / "README.md").read_text(encoding="utf-8")
    assert "130 open" in (tmp_path / "track-software.md").read_text(encoding="utf-8")
    assert json.loads((tmp_path / "_data" / "stats.json").read_text(encoding="utf-8"))["total"] == 130
    assert "javascript" not in "".join(p.read_text(encoding="utf-8") for p in tmp_path.glob("*.md"))


def test_career_links_sanitize_names_and_urls():
    out = build_readme.career_links(["Evil <b>[x](javascript:alert(1))</b>", "Bad Link", "Ok & Co"],
                                    {"Evil <b>[x](javascript:alert(1))</b>": "javascript:alert(1)",
                                     "Bad Link": "https://a.com/x y", "Ok & Co": "https://ok.com/a(b)"})
    assert "<b>" not in out and "](javascript" not in out and "&lt;b&gt;" in out
    assert "[Bad Link]" not in out and "Bad Link" in out  # unsafe link: plain name, no link
    assert "[Ok &amp; Co](https://ok.com/a%28b%29)" in out


def test_must_have_and_career_pages_are_sanitized_in_built_pages(tmp_path, monkeypatch):
    evil = "Evil {{ site.x }} <script>alert(1)</script> [a](javascript:alert(1))"
    _build(tmp_path, monkeypatch, [_post(1)], must=[evil, "Fine Corp", 42],
           pages={evil: "javascript:alert(1)", "Fine Corp": "https://fine.example/careers", "Extra|Co": "https://e.com/\nx"})
    page = (tmp_path / "INTERNSHIPS.md").read_text(encoding="utf-8")
    line = next(ln for ln in page.splitlines() if ln.startswith("**Not on this board yet:**"))
    assert "<script>" not in line and "{{" not in line and "](javascript" not in line
    assert "&lt;script&gt;" in line and "[Fine Corp](https://fine.example/careers)" in line
    assert "Extra/Co" in line and "https://e.com" not in line and "42" in line
