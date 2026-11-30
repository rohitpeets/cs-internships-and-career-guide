"""Fetch company boards from companies.yaml and merge them into a postings file.

    python scripts/fetch_ats.py --cloud     Greenhouse, Lever, Ashby, SmartRecruiters, Amazon, Eightfold -> data/postings.json   (GitHub Action)
    python scripts/fetch_ats.py --local     Workday, Oracle         -> data/local.json      (laptop, nightly)
    add --only workday --limit 5 for a quick test

A posting missing from its company's feed on two consecutive successful fetches is closed
and moved to removed.json. A board whose fetch failed has its rows marked uncertain (⚠), so a feed
that keeps failing ages out after 7 days instead of showing dead postings forever.
A block (robots.txt or 401/403) is retried automatically after BLOCK_RETRY_DAYS.
"""
import argparse
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import adapters  # noqa: E402
from classify import early_evidence, keep_title, section, tags, us_job  # noqa: E402
from datetime import date, timedelta  # noqa: E402
from common import COMPANIES, DATA, LOCAL, POSTINGS, REMOVED, Blocked, Http, load_json, load_yaml, now_iso, save_json, today, today_date, url_key  # noqa: E402

MAX_FAIL_SHARE = 0.3  # more failing boards than this means something is wrong on our side
BLOCKED = DATA / "blocked.json"  # boards that said no (robots.txt, 401, 403); skipped until --retry-blocked or BLOCK_RETRY_DAYS
BLOCK_RETRY_DAYS = 30  # robots.txt rules change; ask again (robots.txt is re-read first) after a month
# These sources' JSON endpoints aren't documented for third parties, so we follow each site's robots.txt.
# Greenhouse, Lever, Ashby and SmartRecruiters publish their job-board APIs for exactly this use.
ROBOTS_ATS = {"workday", "oracle", "amazon", "eightfold"}


def to_row(company, ats, board, j):
    t, ev = tags(j["text"], j["location"])
    sec = section(j["title"], j["text"])
    if sec == "early":
        why = early_evidence(j["title"], j["text"])
        if why:
            ev["early"] = why
    return {"id": url_key(j["url"]), "company": company, "board": board, "title": j["title"].strip(), "url": j["url"],
            "location": j["location"], "source": ats, "section": sec, "tags": t, "tag_evidence": ev, "posted": j.get("posted"),
            "status": "open", "misses": 0, "first_seen": today(), "last_seen": today()}


def fetch_one(c, fns):
    # pacing is shared per host across all Http objects
    return c, fns[c["ats"]](c["board"], Http(gap=1.0, check_robots=c["ats"] in ROBOTS_ATS))


def board_of(r, by_name):
    """Rows are matched to their board by (ats, board); rows from before the board field existed fall back to company name."""
    return (r["source"], r.get("board") or by_name.get((r["company"], r["source"])))


def longest_first(boards, rows):
    """Fetch the boards that had the most postings last time first. With several workers, that keeps a big
    board from being picked up last and run alone while the others sit idle, so the whole batch finishes
    sooner. Same requests and the same per-host pacing; only the order changes. New boards have no history
    (count 0) and go last; next run they have a size and sort into place."""
    size = {}
    for r in rows.values():
        size[r.get("board")] = size.get(r.get("board"), 0) + 1
    return sorted(boards, key=lambda c: size.get(c["board"], 0), reverse=True)


def rekey(*row_lists):
    """Rebuild any id that an older version of url_key would have written (it lowercased the whole URL).
    Runs on every load so a rule change can never make the whole board look new and close every job."""
    fixed = 0
    for rows in row_lists:
        for r in rows:
            if r.get("url"):
                k = url_key(r["url"])
                if r.get("id") != k:
                    r["id"], fixed = k, fixed + 1
    if fixed:
        print(f"  rebuilt {fixed} posting id(s) after a url_key change")
    return fixed


def main():
    ap = argparse.ArgumentParser()
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--cloud", action="store_true")
    mode.add_argument("--local", action="store_true")
    ap.add_argument("--only", help="one ats name")
    ap.add_argument("--limit", type=int, help="first N boards (testing)")
    ap.add_argument("--workers", type=int, default=4, help="boards fetched in parallel (local mode)")
    ap.add_argument("--retry-blocked", action="store_true", help="try boards that blocked us before (only after checking they allow it)")
    a = ap.parse_args()

    fns = adapters.LOCAL if a.local else adapters.CLOUD
    target = LOCAL if a.local else POSTINGS
    every = load_yaml(COMPANIES, {"companies": []})["companies"]
    skipped = sorted({c["ats"] for c in every} - set(adapters.CLOUD) - set(adapters.LOCAL))
    if skipped:
        print(f"no reader yet for: {', '.join(skipped)} ({sum(c['ats'] in skipped for c in every)} boards skipped)")
    boards = [c for c in every if c["ats"] in fns and (not a.only or c["ats"] == a.only)]
    if a.limit:
        boards = boards[: a.limit]

    state = load_json(target, {"rows": []} if a.local else [])
    blocked = state.get("blocked", {}) if a.local else load_json(BLOCKED, {})
    if a.retry_blocked:
        blocked = {k: v for k, v in blocked.items() if not any(f'{c["ats"]}|{c["board"]}' == k for c in boards)}
    cutoff = today_date() - timedelta(days=BLOCK_RETRY_DAYS)
    blocked = {k: v for k, v in blocked.items() if date.fromisoformat(v.get("since", today())) > cutoff}
    stored = state["rows"] if a.local else state
    # the laptop keeps its own closed list inside local.json, so it never edits a file the Action also writes
    removed = state.get("removed", []) if a.local else load_json(REMOVED, [])
    rekey(stored, removed)  # ids written by an older url_key are rebuilt, so nothing looks new or closed
    rows = {r["id"]: r for r in stored}
    removed_ids = {r["id"] for r in removed}
    failed, gone, unsure, seen = [], [], set(), {}
    prior = {rid: r.get("uncertain_since") for rid, r in rows.items() if r.get("status") == "uncertain"}  # a fresh row replaces the old one; remember its clock
    by_name = {(c["name"], c["ats"]): c["board"] for c in boards}
    for c in [c for c in boards if f'{c["ats"]}|{c["board"]}' in blocked]:  # it said no before: don't ask again
        unsure.add((c["ats"], c["board"]))  # its rows show ⚠ and leave after 7 days
        boards.remove(c)

    boards = longest_first(boards, rows)  # biggest boards first, so no worker idles waiting on a late giant
    with ThreadPoolExecutor(max_workers=a.workers if a.local else 1) as pool:
        futures = {pool.submit(fetch_one, c, fns): c for c in boards}
        for i, f in enumerate(as_completed(futures), 1):
            c = futures[f]
            key = (c["ats"], c["board"])
            try:
                _, jobs = f.result()
            except Blocked as e:  # robots.txt, 401 or 403: stop asking this site, never work around it
                blocked[f'{c["ats"]}|{c["board"]}'] = {"name": c["name"], "reason": str(e)[:150], "since": today()}
                unsure.add(key)
                continue
            except adapters.BoardGone as e:  # renamed/deleted board: flag its rows, never treat as "zero jobs"
                gone.append(f'{c["name"]} ({c["ats"]}/{c["board"]}): {e}')
                unsure.add(key)
                continue
            except Exception as e:  # network error, HTTP error, ShapeError, or Unavailable (robots.txt down, firewall 403)
                failed.append(f'{c["name"]} ({c["ats"]}/{c["board"]}): {str(e)[:150]}')
                unsure.add(key)  # its rows show ⚠ and leave after 7 days if the board keeps failing
                continue
            if not getattr(jobs, "complete", True) or (not jobs and any(board_of(r, by_name) == key for r in rows.values())):
                unsure.add(key)  # capped or suddenly empty: don't count its missing rows as closed
            ids = set()
            for j in jobs:
                try:  # one odd posting (missing field, null location) must not stop the run
                    j = {**j, "title": j.get("title") or "", "location": j.get("location") or "", "text": j.get("text") or ""}
                    if not keep_title(j["title"]) or not us_job(j["location"]):
                        continue
                    new = to_row(c["name"], c["ats"], c["board"], j)
                except Exception as e:
                    print(f"  skipped one posting from {c['name']}: {type(e).__name__} {str(e)[:80]}")
                    unsure.add(key)  # a skipped posting looks missing: flag the board so one bug can't strike-close an open row
                    continue
                if not new["section"]:
                    continue
                ids.add(new["id"])
                if new["id"] in rows:
                    new["first_seen"] = rows[new["id"]]["first_seen"]
                elif new["id"] in removed_ids:  # reopened
                    removed[:] = [r for r in removed if r["id"] != new["id"]]
                rows[new["id"]] = new
            seen[key] = ids
            if i % 25 == 0:
                print(f"  {i}/{len(boards)} boards", flush=True)

    if boards and len(failed) / len(boards) > MAX_FAIL_SHARE:  # checked before anything is written
        for f in failed[:20]:
            print("  FAILED", f)
        sys.exit(f"{len(failed)}/{len(boards)} boards failed; not trusting this run, nothing saved")

    closed = 0
    for rid, r in list(rows.items()):
        key = board_of(r, by_name)
        if key in unsure:
            if rid in seen.get(key, ()):  # seen fresh this run: keep its existing clock (so it can age out), never start or reset one
                if prior.get(rid):
                    r["status"], r["uncertain_since"] = "uncertain", prior[rid]
                continue
            r["status"] = "uncertain"
            r["uncertain_since"] = prior.get(rid) or r.get("uncertain_since") or today()
            continue
        if key in seen and rid not in seen[key]:
            if r.get("last_miss") == today():  # strikes count days, not runs: two runs on one day are one strike
                continue
            r["misses"], r["last_miss"] = r.get("misses", 0) + 1, today()
            if r["misses"] >= 2:
                removed.append({**r, "removed_on": today(), "reason": "no longer in company feed"})
                del rows[rid]
                closed += 1

    out = sorted(rows.values(), key=lambda r: (r["company"].lower(), r["title"].lower()))
    if a.local:
        save_json(target, {"fetched_at": now_iso(), "rows": out, "removed": removed[-2000:], "blocked": blocked})
    else:
        save_json(REMOVED, removed[-5000:])  # first: a crash before the next line leaves a closed row in both files, never in neither
        save_json(target, out)
        save_json(BLOCKED, blocked)
    print(f"{now_iso()} boards={len(boards)} failed={len(failed)} blocked={len(blocked)} gone={len(gone)} unsure={len(unsure)} open={len(rows)} closed_now={closed}")
    for f in failed[:20]:
        print("  FAILED", f)
    for g in gone[:40]:
        print("  GONE (fix the slug in companies.yaml)", g)


if __name__ == "__main__":
    main()
