import json

import pytest

import adapters
import merge_local


def test_short_page_is_not_eof_when_total_says_more_remain():
    pages = [[{"n": i} for i in range(10)], [{"n": i} for i in range(10, 20)]]
    rows, complete = adapters.paginate(lambda off: (pages[off // 20] if off == 0 else [], 50), 20)
    assert len(rows) == 10 and not complete


def test_short_page_is_eof_when_total_is_reached():
    rows, complete = adapters.paginate(lambda off: ([{"n": 1}] * 5, 5), 20)
    assert complete and len(rows) == 5


def test_each_raises_when_more_than_half_are_skipped():
    with pytest.raises(adapters.ShapeError):
        adapters.each([{"t": 1}, {"x": 1}, {"x": 2}], lambda j: {"title": j["t"]}, "src")


def test_each_raises_on_empty_output_from_nonempty_input():
    with pytest.raises(adapters.ShapeError):
        adapters.each([{"x": 1}], lambda j: {"title": j["t"]}, "src")


def test_each_flags_incomplete_but_returns_when_half_or_fewer_skipped():
    out = adapters.each([{"t": "A"}, {"x": 1}], lambda j: {"title": j["t"]}, "src")
    assert len(out) == 1 and not out.complete
    assert len(adapters.each([], lambda j: j, "src")) == 0


def test_merge_local_dedupes_cloud_rows_when_local_json_is_absent(tmp_path, monkeypatch):
    p, loc, rm = tmp_path / "p.json", tmp_path / "missing.json", tmp_path / "r.json"
    row = {"company": "X", "title": "Intern", "location": "NYC", "source": "greenhouse", "first_seen": "2026-02-01"}
    p.write_text(json.dumps([{**row, "id": "a"}, {**row, "id": "b", "first_seen": "2026-01-01"}]))
    for name, path in (("POSTINGS", p), ("LOCAL", loc), ("REMOVED", rm)):
        monkeypatch.setattr(merge_local, name, path)
    merge_local.main()
    out = json.loads(p.read_text())
    assert len(out) == 1 and out[0]["first_seen"] == "2026-01-01"
