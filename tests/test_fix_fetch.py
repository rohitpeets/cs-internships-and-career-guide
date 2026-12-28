"""fetch_ats: a fresh row on a capped board is open again; a raising posting flags its board."""
import json
import sys
from datetime import date

import pytest

import adapters
import check_links
import fetch_ats


def job(n):
    return {"title": f"Software Engineering Intern {n}", "url": f"https://x.com/jobs/{n}", "location": "Austin, TX", "text": ""}


@pytest.fixture
def board(tmp_path, monkeypatch):
    comp = tmp_path / "companies.yaml"
    comp.write_text("companies:\n  - {name: Acme, ats: greenhouse, board: acme}\n")
    for name, path in (("COMPANIES", comp), ("POSTINGS", tmp_path / "postings.json"), ("REMOVED", tmp_path / "removed.json"),
                       ("BLOCKED", tmp_path / "blocked.json")):
        monkeypatch.setattr(fetch_ats, name, path)
    state = {"jobs": [job(1), job(2)], "complete": True}

    def fake(b, http):
        jobs = adapters.Jobs(state["jobs"])
        jobs.complete = state["complete"]
        return jobs
    monkeypatch.setitem(adapters.CLOUD, "greenhouse", fake)
    monkeypatch.setattr(sys, "argv", ["fetch_ats.py", "--cloud"])

    def run(day):
        monkeypatch.setattr(fetch_ats, "today", lambda: day)
        fetch_ats.main()
        return {r["title"]: r for r in json.loads((tmp_path / "postings.json").read_text())}
    return state, run, tmp_path


def test_seen_row_on_capped_board_is_open_again_and_missing_one_ages_out(board, monkeypatch):
    state, run, tmp_path = board
    run("2026-11-01")
    state["complete"] = False  # capped: job 1 is still listed, job 2 fell off the cap
    state["jobs"] = [job(1)]
    rows = run("2026-11-02")
    assert rows["Software Engineering Intern 2"]["uncertain_since"] == "2026-11-02"  # missing: clock starts
    assert rows["Software Engineering Intern 1"]["status"] == "open"  # seen fresh, no prior clock: not marked
    assert "uncertain_since" not in rows["Software Engineering Intern 1"]
    # job 1 had an uncertain clock before the cap (e.g. an earlier failed run): the company lists it again, so it must
    # not be removed later as "unverifiable" (that took 145 live jobs off the board on 2026-12-27)
    p = tmp_path / "postings.json"
    data = json.loads(p.read_text())
    for r in data:
        if r["title"].endswith("1"):
            r.update(status="uncertain", uncertain_since="2026-11-02")
    p.write_text(json.dumps(data))
    for day in ("2026-11-05", "2026-11-08"):
        rows = run(day)
    one = rows["Software Engineering Intern 1"]
    assert one["status"] == "open" and "uncertain_since" not in one
    assert rows["Software Engineering Intern 2"]["uncertain_since"] == "2026-11-02"  # still missing: its clock keeps running
    monkeypatch.setattr(check_links, "POSTINGS", p)
    monkeypatch.setattr(check_links, "REMOVED", tmp_path / "removed.json")
    monkeypatch.setattr(check_links, "today_date", lambda: date(2026, 11, 9))  # 7 days after 11-02
    monkeypatch.setattr(sys, "argv", ["check_links.py", "--stale-only"])
    check_links.main()
    assert [r["title"] for r in json.loads(p.read_text())] == ["Software Engineering Intern 1"]  # only the missing one aged out


def test_healthy_run_clears_uncertain_on_seen_row(board):
    state, run, tmp_path = board
    run("2026-11-01")
    state["complete"] = False
    state["jobs"] = [job(1)]
    run("2026-11-02")
    state["complete"], state["jobs"] = True, [job(1), job(2)]
    rows = run("2026-11-03")
    assert all(r["status"] == "open" and "uncertain_since" not in r for r in rows.values())


def test_raising_posting_flags_board_and_does_not_strike_close(board, monkeypatch, capsys):
    state, run, tmp_path = board
    run("2026-11-01")
    real = fetch_ats.to_row

    def flaky(company, ats, b, j):
        if j["url"].endswith("/2"):
            raise ValueError("odd posting")
        return real(company, ats, b, j)
    monkeypatch.setattr(fetch_ats, "to_row", flaky)
    for day in ("2026-11-02", "2026-11-03", "2026-11-04"):
        rows = run(day)
    two = rows["Software Engineering Intern 2"]  # still there: no strikes, flagged instead
    assert two["status"] == "uncertain" and two["uncertain_since"] == "2026-11-02" and two.get("misses", 0) == 0
    assert not (tmp_path / "removed.json").read_text().strip("[]\n ")
    assert "unsure=1" in capsys.readouterr().out
