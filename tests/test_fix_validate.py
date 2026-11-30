import json
import subprocess

import pytest

import validate


def make_repo(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(validate, "ROOT", tmp_path)
    (tmp_path / "data").mkdir()
    g = lambda *a: subprocess.run(["git", *a], cwd=tmp_path, check=True, capture_output=True)
    g("init", "-q")
    g("config", "user.email", "t@t")
    g("config", "user.name", "t")

    def commit(n, msg):
        (tmp_path / "data/postings.json").write_text(json.dumps([{}] * n))
        g("add", ".")
        g("commit", "-qm", msg)
    return g, commit


def run_main(tmp_path, monkeypatch, n):
    monkeypatch.setattr(validate, "load_json", lambda *a: [{}] * n)
    monkeypatch.setattr(validate.jsonschema, "validate", lambda *a, **k: None)
    monkeypatch.setattr(validate, "DATA", tmp_path)
    (tmp_path / "schema.json").write_text("{}")
    validate.main()


def test_shrink_guard_boundary(tmp_path, monkeypatch, capsys):
    g, commit = make_repo(tmp_path, monkeypatch)
    commit(100, "a")
    run_main(tmp_path, monkeypatch, 50)  # exactly half passes
    assert "valid: 50 postings" in capsys.readouterr().out
    with pytest.raises(SystemExit) as e:
        run_main(tmp_path, monkeypatch, 49)  # below half fails
    assert "fell from 100" in str(e.value)


def test_reset_baseline_in_any_commit_message(tmp_path, monkeypatch):
    g, commit = make_repo(tmp_path, monkeypatch)
    commit(100, "a")
    commit(40, "stricter filter [reset-baseline]")
    assert validate.previous_count() == 40
    g("commit", "-q", "--allow-empty", "-m", "unrelated\n\nbody [reset-baseline]")  # marker on a commit that touches nothing
    assert validate.previous_count() == 40
    run_main(tmp_path, monkeypatch, 30)  # 30 >= half of 40


def test_marker_on_non_postings_commit_resets(tmp_path, monkeypatch):
    g, commit = make_repo(tmp_path, monkeypatch)
    commit(100, "a")
    commit(40, "b")
    g("commit", "-q", "--allow-empty", "-m", "filter change\n\n[reset-baseline]")
    assert validate.previous_count() == 40


def test_runs_from_other_directory(tmp_path, monkeypatch):
    g, commit = make_repo(tmp_path, monkeypatch)
    commit(100, "a")
    other = tmp_path / "elsewhere"
    other.mkdir()
    monkeypatch.chdir(other)
    assert validate.previous_count() == 100
