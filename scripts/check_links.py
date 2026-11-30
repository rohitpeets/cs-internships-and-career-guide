"""Link checks for rows that no company feed vouches for (v1: manual.yaml rows).

Feed rows close when they drop out of their feed, so they aren't checked here.
    open      -> misses reset
    closed    -> one strike; two in a row moves the row to removed.json
    uncertain -> 403/429/timeouts: status "uncertain" (shown with ⚠); removed after 7 days
"""
import argparse
import re
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from common import POSTINGS, REMOVED, Http, load_json, save_json, today, today_date  # noqa: E402

CLOSED_TEXT = re.compile(r"no longer (accepting applications|available|open)|position has been filled|job (posting )?(is |has )?(closed|expired)|page (you are|you're) looking for (doesn't|does not) exist", re.I)


def visible(text: str) -> str:
    """Page text without scripts, styles and comments. Closed-job wording inside a page's own code
    (angular templates, error-message strings) says nothing about this job."""
    return re.sub(r"(?is)<(script|style|noscript|template)\b.*?</\1\s*>|<!--.*?-->", " ", text)


def check(http, url):
    try:
        r = http.get(url, allow_redirects=True)
    except Exception:
        return "uncertain"
    if r.status_code in (404, 410):
        return "closed"
    if r.status_code in (401, 403, 429) or r.status_code >= 500:
        return "uncertain"
    # Closed-job wording is only a hint: some career sites keep it in hidden markup on live jobs. Only a 404/410 closes a row.
    return "uncertain" if CLOSED_TEXT.search(visible(r.text[:400000])) else "open"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--stale-only", action="store_true", help="only rows not covered by a company feed")
    a = ap.parse_args()
    rows, removed, http = load_json(POSTINGS, []), load_json(REMOVED, []), Http(gap=1.0)
    keep, removed_ids = [], {x["id"] for x in removed}
    for r in rows:
        since = r.get("uncertain_since")
        if r.get("status") == "uncertain" and since and (today_date() - date.fromisoformat(since)).days >= 7:
            if r["id"] not in removed_ids:  # a stale laptop row comes back from local.json every day: record it once
                removed.append({**r, "removed_on": today(), "reason": "unverifiable for 7 days"})  # any source, not just manual
                removed_ids.add(r["id"])
            continue
        if a.stale_only and r.get("source") != "manual":
            keep.append(r)
            continue
        state = check(http, r["url"])
        if state == "open":
            r.update(status="uncertain" if r.get("unverified") else "open", misses=0, uncertain_since=None)
        elif state == "closed":
            if r.get("last_checked") != today():  # two strikes must fall on two different days, so a second run the same day adds none
                r["misses"] = r.get("misses", 0) + 1
            if r.get("misses", 0) >= 2:
                removed.append({**r, "removed_on": today(), "reason": "link closed twice"})
                continue
        else:
            r["status"] = "uncertain"
            r["misses"] = 0  # an unclear answer breaks the run of closed answers
            if not r.get("unverified"):  # unverified rows have an expiry date instead of a 7-day clock
                r["uncertain_since"] = r.get("uncertain_since") or today()  # the 7-day expiry at the top of the loop handles it
        r["last_checked"] = today()
        keep.append(r)
    save_json(REMOVED, removed)  # first, like merge_local: a crash never loses a closed row
    save_json(POSTINGS, keep)
    print(f"checked; open rows now {len(keep)}")


if __name__ == "__main__":
    main()
