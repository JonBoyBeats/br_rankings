"""The fill shadows (scripts/dk_fill_shadow.py, dk_eval.py fillshadow): python3 tests/dk_fill_shadow.py

Made-up builds: which builds the shadows apply to (a cut's board values and entries), the paid source files picked by
the row counts the build's blend recorded, and a build that blended sources failing loudly without them."""
import json, os, sys, tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import dk_fill_shadow as F  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


cut = {"board": {"values": [1.0, 2.0]}}
check("wanted: a cut with board values and entries", F.wanted({"cut_state": cut, "entries_n": {"1": 3}}))
check("wanted: no entries, no board values, or only zero entries: skipped",
      not F.wanted({"cut_state": cut, "entries_n": {}}) and not F.wanted({"cut_state": {}, "entries_n": {"1": 3}})
      and not F.wanted({"cut_state": cut, "entries_n": {"1": 0}}))
check("wanted: an older build's idea_board counts", F.wanted({"idea_board": {"values": [1]}, "entries_n": {"1": 2}}))

with tempfile.TemporaryDirectory() as td:
    for s, files in (("gajewski", {"2026-12-01_all.csv": 5, "2026-12-01_all.tsv": 3, "2026-12-02_all.csv": 9}),
                     ("rotowire", {"2026-12-01_777.csv": 2, "2026-12-01_all.csv": 4, "2026-12-01_888.csv": 3})):
        os.makedirs(os.path.join(td, s))
        for f, n in files.items():
            open(os.path.join(td, s, f), "w").write("h\n" + "".join("r%d\n" % i for i in range(n)))
    B = {"day": "2026-12-01", "draft_group": 777, "blend": {"loaded": True, "sources": [{"source": "gajewski", "rows": 3}, {"source": "rotowire", "rows": 2}]}}
    got = F.source_files(td, B)
    check("sources: per source, the day's file whose rows match the build's blend (another slate's own file never)",
          [(x["name"], x["rows_match"]) for x in got] == [("2026-12-01_all.tsv", True), ("2026-12-01_777.csv", True)], got)
    check("sources: none when the build blended nothing or no directory is given",
          F.source_files(td, dict(B, blend=None)) == [] and F.source_files(None, B) == [])

print("\n%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
