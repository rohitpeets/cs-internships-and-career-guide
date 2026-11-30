"""check_links: strikes fall on different days, "uncertain" resets misses, REMOVED is written before POSTINGS."""
import json
import sys
from datetime import date

import pytest

import check_links


@pytest.fixture
def world(tmp_path, monkeypatch):
    p, rm = tmp_path / "p.json", tmp_path / "r.json"
    state = {"day": "2026-11-01", "answer": "closed"}
    monkeypatch.setattr(check_links, "POSTINGS", p)
    monkeypatch.setattr(check_links, "REMOVED", rm)
    monkeypatch.setattr(check_links, "today", lambda: state["day"])
    monkeypatch.setattr(check_links, "today_date", lambda: date.fromisoformat(state["day"]))  # the 7-day expiry follows the fake day too
    monkeypatch.setattr(check_links, "check", lambda http, url: state["answer"])
    monkeypatch.setattr(sys, "argv", ["check_links.py"])
    p.write_text(json.dumps([{"id": "a", "url": "https://a", "source": "manual", "status": "open", "misses": 0}]))

    def run():
        check_links.main()
        return json.loads(p.read_text()), (json.loads(rm.read_text()) if rm.exists() else [])
    return state, run


def test_two_runs_on_one_day_are_one_strike(world):
    state, run = world
    kept, removed = run()
    kept, removed = run()  # same day again: still one strike
    assert [r["id"] for r in kept] == ["a"] and kept[0]["misses"] == 1 and removed == []
    state["day"] = "2026-11-02"
    kept, removed = run()  # a different day: second strike
    assert kept == [] and [r["reason"] for r in removed] == ["link closed twice"]


def test_uncertain_resets_misses(world):
    state, run = world
    run()
    state["day"], state["answer"] = "2026-11-02", "uncertain"
    kept, removed = run()
    assert kept[0]["misses"] == 0 and kept[0]["status"] == "uncertain" and removed == []
    state["day"], state["answer"] = "2026-11-03", "closed"
    kept, removed = run()  # the earlier miss no longer counts
    assert kept[0]["misses"] == 1 and removed == []


def test_removed_is_written_before_postings(world, monkeypatch):
    state, run = world
    order = []
    real = check_links.save_json
    monkeypatch.setattr(check_links, "save_json", lambda path, obj: (order.append(path), real(path, obj))[1])
    run()
    assert order == [check_links.REMOVED, check_links.POSTINGS]
