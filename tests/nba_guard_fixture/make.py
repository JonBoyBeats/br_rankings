"""The NBA guard's slate (tests/dk_nba_guard.js): one DraftKings NBA Classic slate as the mirror's dk_nba_latest.json
carried it (public: players, salaries, contests and payouts), with four of its contests kept. Written once, 2026-12-11,
from br-adp-mirror fe8faa9 (draft group 158098, 2026-12-10's night slate, 4 games). No ETR number is in it: the guard
makes up its own projections.
  python3 tests/nba_guard_fixture/make.py ../br-adp-mirror/dk_nba_latest.json"""
import json
import os
import sys

KEEP = [198648299, 198648296, 198648304, 198648298]     # And-One, Fadeaway, High Five, Four Point Play
d = json.load(open(sys.argv[1]))
s = next(x for x in d["slates"] if x["draft_group_id"] == 158098)
s = dict(s, contests=[c for k in KEEP for c in s["contests"] if c["id"] == k])
out = {"generated_at": d["generated_at"], "slates": [s]}
json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "dk_nba_slate.json"), "w"), separators=(",", ":"))
