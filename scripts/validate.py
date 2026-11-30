"""Schema check, plus a guard against a source change wiping the board.

Fails if open postings dropped below 50% of the largest count in the last 7 commits,
so a slow slide (49% one day, 49% the next) can't get past it either.
An intended shrink (a stricter filter) is committed with "[reset-baseline]" in the message.
Skipped when there is no previous commit of postings.json (first run).
"""
import json
import os
import subprocess
import sys
from pathlib import Path

import jsonschema

sys.path.insert(0, str(Path(__file__).parent))
from common import DATA, POSTINGS, ROOT, load_json  # noqa: E402


def git(*args):
    return subprocess.run(["git", *args], capture_output=True, text=True, encoding="utf-8", check=True, cwd=ROOT).stdout


def previous_count(n=7):
    try:
        # the marker may sit on any recent commit, whatever files it changed, so scan every message (%B), not just postings.json commits
        base = None
        for entry in git("log", f"-{n}", "--format=%H%x00%B%x01").split("\x01"):
            sha, _, body = entry.strip().partition("\x00")
            if sha and "[reset-baseline]" in body:  # an intended shrink: look no further back than this commit
                base = sha
                break
        if base:
            shas = [base] + git("log", f"-{n}", "--format=%H", f"{base}..HEAD", "--", "data/postings.json").split()
        else:
            shas = git("log", f"-{n}", "--format=%H", "--", "data/postings.json").split()
        counts = []
        for sha in shas:
            try:
                out = git("show", f"{sha}:data/postings.json")
            except subprocess.CalledProcessError:  # a baseline commit that has no postings.json yet
                if sha == base:
                    continue
                raise
            counts.append(len(json.loads(out)))
        return max(counts) if counts else None
    except FileNotFoundError:  # git isn't installed: can't check, said loudly below
        return None


def main():
    rows = load_json(POSTINGS, [])
    schema = json.loads((DATA / "schema.json").read_text(encoding="utf-8"))
    # FormatChecker makes "format": "date" a real check (a bad date fails), not just a label
    jsonschema.validate(rows, schema, format_checker=jsonschema.FormatChecker())
    prev = previous_count()
    if prev and len(rows) < prev * 0.5:
        sys.exit(f"open postings (including uncertain) fell from {prev} (7-commit high) to {len(rows)}; refusing to publish")
    if prev is None and os.environ.get("GITHUB_ACTIONS"):
        sys.exit("no postings.json in git history; the Action checks out full history, so this means something is wrong")
    if prev is None:
        print("WARNING: no previous postings.json found in git history; the shrink guard was skipped")
    print(f"valid: {len(rows)} postings (open and uncertain)" + (f" (7-commit high {prev})" if prev is not None else ""))


if __name__ == "__main__":
    main()
