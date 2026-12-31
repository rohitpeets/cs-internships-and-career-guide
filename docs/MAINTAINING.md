# Maintaining the board

For maintainers. You need write access to the repo and Python 3.12+.

## Setup

```
git clone https://github.com/rohitpeets/cs-internships-and-career-guide
cd cs-internships-and-career-guide
pip install --require-hashes -r requirements.txt
python -m pytest -q
```

## Everyday tasks

**Add a posting by hand.** Students report a missing posting or a broken link by opening a GitHub issue. Add it to `data/manual.yaml` (the format is at the top of `scripts/load_manual.py`) and push. The `notes` field is never shown on the board or tagged, but this repo is public, so anything in it is readable on GitHub: don't put private details there. A quick run publishes it within a few minutes. Hand-added links are checked daily and drop off once they've been closed on two checks.

**Renew hand-added postings.** Each one has an `expires` date and leaves the board after it. About once a month, on the laptop, run `python scripts/recheck_manual.py`, then commit `data/manual.yaml`. Postings still live get 30 more days, dead ones are removed, and any it can't read are left as they are (`--dry-run` only reports).

**Update research programs.** Every December, open each link in `data/research.yaml`, copy the new `deadline`, `pay` and `who`, and set `checked` to that day. Programs move to "Closed for this year" by themselves after the deadline.

**Change the plan.** The tasks on the plan and Today pages are in `_data/plan.json`. `at` lists the terms a task belongs to (`y1f` is first-year fall, `u` is summer), `p` is its priority (1 comes first), `core` tasks are kept for late starters, and a task has either `hours` or `weekly` hours. The rules that fit tasks to a student's time are in `assets/js/plan.js`. Keep each `id`: students' saved progress uses it.

**What students save.** Plans and applications stay in the student's own browser (`tiwik.plan` and `tiwik.apps`). Nothing reaches us, so we can't recover a lost one.

**Turn on the visitor counter.** Create a free site at goatcounter.com and put its code in `goatcounter:` in `_config.yml`. It sends only the page path, with no cookies, and skips visitors who have Do Not Track or Global Privacy Control on.

**Add a company.** Find its job board link and add one line to `data/companies.yaml`:

| Job system | How to recognise the link | `ats` | `board` |
|---|---|---|---|
| Greenhouse | `job-boards.greenhouse.io/acme` | `greenhouse` | `acme` |
| Lever | `jobs.lever.co/acme` | `lever` | `acme` |
| Ashby | `jobs.ashbyhq.com/acme` | `ashby` | `acme` |
| SmartRecruiters | `jobs.smartrecruiters.com/Acme` | `smartrecruiters` | `Acme` |
| Workday | `acme.wd5.myworkdayjobs.com/AcmeCareers` | `workday` | `acme.wd5/AcmeCareers` |
| Oracle | `xxxx.fa.us2.oraclecloud.com/.../sites/CX_1` | `oracle` | `xxxx.fa.us2/CX_1` |

To check a guess before adding it, put it in `GUESSES` in `scripts/probe_sources.py` and run `python scripts/probe_sources.py`.

**Fix a board the run log calls GONE.** The company renamed or moved its board. Its jobs show ⚠ and leave after 7 days. Find the new link and update the line in `companies.yaml`.

**The laptop was off for a week or more.** Its postings age out after 7 days, which can trip the "refusing to publish" check below. Run `scripts/local/nightly.ps1` first, then re-run the daily Action.

**The daily run failed with "refusing to publish".** Open postings fell below half of the recent high. Check the log first: a broken source should be fixed, not published. If the drop is intended (for example a stricter filter), commit with `[reset-baseline]` in the message.

**Update a dependency.** Edit `requirements.in`, then regenerate the hashed lock file: `uv pip compile --python-version 3.12 --generate-hashes --universal requirements.in -o requirements.txt`. Dependabot alerts are on for the repo and will flag vulnerable versions.

**Change what counts as a CS job or a tag.** The rules are in `scripts/classify.py`. Add a test for the case in `tests/test_classify.py` first, then change the rule, then run the tests.

**Tracks and terms.** Each job's track (software, embedded, hardware, security, IT, data) and term (co-op, fall, spring, part-time) is read from its title at build time by `track()` and `terms()` in `classify.py`; government/defense is a second flag (`is_gov()`). `build_readme.py` writes `track-*.md` from them. The OA, minimum GPA and clearance-level tags come from the posting text at fetch time, so older rows only get them after the next fetch. To fix a wrong track, add the title to `test_track_from_title` first.

**Changing colors.** Every track has one color, set once at the top of `assets/css/site.css` (`--t-software` and so on). The map, tiles, filters, badges and page titles all read it. White text has to stay readable on it. A new track also needs a line on both maps and a tile in `index.html`, and a drawing in `assets/art.svg`; a test checks that.

## How it runs

- **GitHub Action, daily** (`.github/workflows/daily.yml`): tests first, then Greenhouse, Lever, Ashby, SmartRecruiters, Amazon and Eightfold (Netflix is currently blocked by its robots.txt, see `data/blocked.json`), then merge, classify, validate, and build the pages. Failures email the repo owner. The log is in the Actions tab. Its last step fails the run, and so emails you, when the laptop's data is more than 36 hours old.
- **Tests on every pull request** (`.github/workflows/tests.yml`), read-only.
- **Laptop, nightly** (`scripts/local/nightly.ps1`, Windows Task Scheduler): Workday and Oracle, written to `data/local.json`. About two-thirds of the board's rows come from here, so keep it running. If it stops, those rows show ⚠ after 3 days and leave after 7.
- **A board that fails** (timeout, server error, changed format) has its rows marked ⚠ for that day. If it keeps failing, they leave after 7 days instead of staying on the board unverified.

## Laptop job setup

1. Make a separate, non-admin Windows account for the job. The script runs whatever is on `main`, so anyone with write access can change what it runs; keep it away from your own files and logins.
2. In that account, clone the repo and sign git in with a **fine-grained personal access token** limited to this repository, with only *Contents: read and write*. Not your personal GitHub login.
3. The script creates `.venv` and installs `requirements.txt` with hash checking on its first run.
4. Task Scheduler → Create Task: run whether the user is logged on or not; trigger daily around 2 a.m.; action `powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\path\to\repo\scripts\local\nightly.ps1`; under Settings, "Run task as soon as possible after a scheduled start is missed".
5. Check `logs\nightly-YYYY-MM-DD.log` after the first run. The script exits non-zero on any failure (pull, install, fetch or push), so Task Scheduler's "Last Run Result" shows it.

## Fetching politely

- The board reads only public pages and APIs, without logging in, and identifies itself in its user-agent with a link to this repo.
- Workday, Oracle, Amazon and Eightfold (Netflix) don't document their JSON endpoints for outside use, so for those the fetcher follows each site's robots.txt. Greenhouse, Lever, Ashby and SmartRecruiters publish their job-board APIs for this purpose.
- A robots.txt-checked site that answers 401 or 403, or whose robots.txt disallows the path, is recorded in `data/blocked.json` (cloud) or under `blocked` in `data/local.json` (laptop) and skipped for 30 days, then asked again (robots.txt is re-read first). Its rows show ⚠ and leave after 7 days. Never work around a block: no proxies, no fake browser headers, no logins.
- A published API (Greenhouse, Lever, Ashby, SmartRecruiters) answering 401/403 is treated as a failed fetch for that day, not a block, since it's usually a firewall hiccup.
- If robots.txt itself can't be reached or returns a server error, the board isn't fetched that day (RFC 9309: assume disallowed). A `Crawl-delay` in robots.txt is honored.
- To see what robots.txt allows for every board: `python scripts/check_robots.py`.
- Only after a site has changed its rules to allow it, retry its blocked boards: `python scripts/fetch_ats.py --local --retry-blocked` for Workday and Oracle (laptop), or `python scripts/fetch_ats.py --cloud --retry-blocked` for Amazon and Eightfold (cloud).
- The laptop job runs 7 boards in parallel and waits about a second between requests to the same host. Each Workday/Oracle company is its own host, so more workers doesn't hit any one company harder, but they all sit on the same vendor's servers: raise it slowly and watch the log for new blocks.
