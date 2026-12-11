"""The fill shadows (scripts/dk_fill_shadow.py, dk_eval.py fillshadow): python3 tests/dk_fill_shadow.py

Made-up builds: which builds the shadows apply to (a cut's board values and entries), the paid source files picked by
the row counts the build's blend recorded, and a build that blended sources skipped (logged, not failed) without them; the caps-off
backfill (2026-12-04) adding the arm to a stored file only when the rerun reproduces its fill_prev and fill_shadow_bf."""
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
          [(x["name"], x["rows_match"]) for x in got] == [("gajewski_2026-12-01_all.tsv", True), ("rotowire_2026-12-01_777.csv", True)], got)
    check("sources: none when the build blended nothing or no directory is given",
          F.source_files(td, dict(B, blend=None)) == [] and F.source_files(None, B) == [])

# the caps-off backfill: the node run faked; a stored file gains the arm only when fill_prev / fill_shadow_bf reproduce
class _R:
    returncode, stderr = 0, ""


with tempfile.TemporaryDirectory() as td:
    bd, od = os.path.join(td, "b"), os.path.join(td, "o")
    os.makedirs(bd)
    os.makedirs(od)
    for g in (1, 2):
        json.dump({"day": "2026-12-01", "draft_group": g, "cut_state": cut, "entries_n": {"9": 2}, "pool": [[1], [2]]}, open(os.path.join(bd, "dk_bank_2026-12-01_%d.json" % g), "w"))
    stored = {"date": "2026-12-01", "fill_prev": {"9": [0, 1]}, "fill_shadow_bf": {"9": [1, 0]}, "ids": {"fill_prev": {"9": [[1], [2]]}, "fill_shadow_bf": {"9": [[2], [1]]}}, "cut_shadow_board": None}
    for g in (1, 2):
        json.dump(dict(stored, draft_group=str(g)), open(os.path.join(od, "2026-12-01_%d.json" % g), "w"), indent=0)
    before = {g: open(os.path.join(od, "2026-12-01_%d.json" % g)).read() for g in (1, 2)}
    outs = {"1": dict(stored, fill_shadow_capsoff={"9": [1, 1]}, ids=dict(stored["ids"], fill_shadow_capsoff={"9": [[2], [2]]}), msgs={"fill_shadow_capsoff": "m"}),
            "2": dict(stored, fill_prev={"9": [1, 1]}, fill_shadow_capsoff={"9": [0]}, ids=dict(stored["ids"], fill_shadow_capsoff={"9": [[1]]}))}
    F.OUT, F.LOG = od, os.path.join(td, "log.csv")
    F.night_files = lambda m, B, src=None: ({"dg": str(B["draft_group"])}, None)
    F.subprocess.run = lambda a, **k: type("R", (_R,), {"stdout": json.dumps(outs[json.load(open(a[2]))["dg"]])})()
    done = F.run(None, builds=bd)
    a1, a2 = json.load(open(os.path.join(od, "2026-12-01_1.json"))), open(os.path.join(od, "2026-12-01_2.json")).read()
    check("caps-off backfill: arms reproduced -> the arm and its ids added, the stored arms untouched",
          done == ["2026-12-01_1"] and a1["fill_shadow_capsoff"] == {"9": [1, 1]} and a1["ids"]["fill_shadow_capsoff"] == {"9": [[2], [2]]}
          and all(a1[k] == stored[k] for k in ("fill_prev", "fill_shadow_bf", "cut_shadow_board")), a1)
    check("caps-off backfill: fill_prev not reproduced -> logged failed, the file byte-identical",
          a2 == before[2] and "failed" in open(F.LOG).read() and "differ from the stored" in open(F.LOG).read())
    check("caps-off backfill: a file that has the arm is not rerun", F.run(None, builds=bd) == [])

# a build that blended the paid sources, run without them (nba_daily's CBB morning step): skipped, logged "skipped", not failed
with tempfile.TemporaryDirectory() as td:
    import contextlib, io
    bd, od = os.path.join(td, "b"), os.path.join(td, "o")
    os.makedirs(bd)
    json.dump({"day": "2026-12-02", "draft_group": 5, "cut_state": cut, "entries_n": {"9": 2}, "pool": [[1]],
               "blend": {"loaded": True, "sources": [{"source": "gajewski", "rows": 3}]}}, open(os.path.join(bd, "dk_bank_2026-12-02_5.json"), "w"))
    F.OUT, F.LOG = od, os.path.join(td, "log.csv")
    F.night_files = lambda m, B, src=None: ({"dg": str(B["draft_group"]), "sources": []}, None)
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        done = F.run(None, builds=bd)
    lg, out = open(F.LOG).read(), buf.getvalue()
    check("blended build without the source files: skipped (logged 'skipped', an informational line, no failure wording)",
          done == [] and ",skipped," in lg and "failed" not in lg
          and "fill shadow: skipped 2026-12-02_5 (blended private sources; run by hand in the morning report)" in out
          and not any(w in out.lower() for w in ("error", "fail")), (lg, out))

print("\n%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
