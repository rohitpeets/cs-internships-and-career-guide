import sys
from datetime import datetime
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

FIXED_NOW = "2026-11-16T18:00:00+00:00"


@pytest.fixture(autouse=True)
def fixed_today(monkeypatch):
    """Every test sees the same "today". The rules care about the current year and month (which class years and terms
    are still open), so with the real clock the suite passes for a while and then fails on its own. The daily
    refresh runs the tests first, so that takes the board down: it happened from December 2 to 27, 2026."""
    import common

    class FixedDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls.fromisoformat(FIXED_NOW).astimezone(tz)

    monkeypatch.setattr(common, "datetime", FixedDatetime)
