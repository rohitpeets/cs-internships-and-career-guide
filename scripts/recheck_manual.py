"""Re-check hand-added postings in data/manual.yaml and renew the ones that are still live.
    python scripts/recheck_manual.py [--days 30] [--soon 7] [--limit N] [--workers 6] [--dry-run]

Looks at rows that have expired, expire within --soon days, or are marked unverified. Run it on the laptop,
then commit data/manual.yaml. It uses the same polite fetcher and page check as import_leads.py:
    verified    the page still shows the job       -> expires = today + --days, and the warning is removed
    dead        404/410 or past its validThrough   -> removed from the file
    unverified  blocked, redirected or unclear     -> left exactly as it was, so an expired row stays off the board
"""
import argparse
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).parent))
from common import MANUAL, Http, load_yaml, today_date  # noqa: E402
from import_leads import merge, page_state, render  # noqa: E402


def due(m: dict, today: date, soon: int) -> bool:
    exp = str(m.get("expires") or "")[:10]
    return bool(m.get("unverified")) or bool(exp and exp <= (today + timedelta(days=soon)).isoformat())


def still_same_job(url: str, final: str) -> bool:
    """A closed job often redirects to a search page or the home page: its id is then gone from the address."""
    ids = re.findall(r"\d{4,}", urlsplit(url).path + "?" + urlsplit(url).query)
    return not ids or any(i in final for i in ids)


def state_of(status: int, final: str, text: str, m: dict, today: date) -> str:
    state = page_state(status, text, m["title"], today)
    return "unverified" if state == "verified" and not still_same_job(m["url"], final) else state


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=30, help="how long a confirmed row stays before it needs another check")
    ap.add_argument("--soon", type=int, default=7, help="also check rows that expire within this many days")
    ap.add_argument("--limit", type=int)
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--dry-run", action="store_true", help="check and report, but don't change the file")
    a = ap.parse_args()
    sys.stdout.reconfigure(errors="replace")
    today = today_date()
    items = load_yaml(MANUAL, {"postings": []}).get("postings") or []
    todo = [m for m in items if due(m, today, a.soon)][: a.limit]
    http = Http(gap=2.0, timeout=20, retries=1, check_robots=True)

    def check(m):
        try:
            r = http.get(m["url"], allow_redirects=True)
            return state_of(r.status_code, r.url, r.text, m, today)
        except Exception:  # blocked, robots.txt, timeouts: we couldn't look, so nothing changes
            return "unverified"

    checked = []
    with ThreadPoolExecutor(max_workers=a.workers) as pool:
        for i, (m, state) in enumerate(zip(todo, pool.map(check, todo)), 1):
            checked.append({**m, "state": state})
            print(f"[{i}/{len(todo)}] {state:10} {m['company'][:28]:28} {m['title'][:60]}", flush=True)
    counts = {s: sum(1 for m in checked if m["state"] == s) for s in ("verified", "unverified", "dead")}
    if not a.dry_run:
        header = MANUAL.read_text(encoding="utf-8").split("postings:")[0]
        MANUAL.write_text(render(header, merge(items, [m for m in checked if m["state"] != "unverified"], today, a.days)), encoding="utf-8")
    print(f"done: {counts}; " + ("nothing written (dry run)" if a.dry_run else "data/manual.yaml updated. Run the tests, then commit it."))


if __name__ == "__main__":
    main()
