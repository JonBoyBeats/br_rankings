"""The flagship flags' grading (2026-12-12, Jon's decision; versions.csv fill-2026-12-12-flagship-rule):
python3 tests/dk_flag_arms.py

dk_eval.flag_arms splits a build's main-PUJ entries by pick.flagship_flags (aligned with portfolios[cid]): entered_flag_8k25,
entered_flag_mid, entered_flagged, entered_unflagged; hand builds out; nothing when the flags are missing or misaligned. And
fill_shadow_rows carries the new arm fill_shadow_pujsplit (the PUJ's previous fill)."""
import os, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import dk_eval as E  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


pool = [["a"], ["b"], ["c"], ["d"], ["e"]]
b = {"pool": pool, "portfolios": {"9": [0, 1, 2, 3, 4]}, "hand_entries": {"9": {"idx": [4]}},
     "pick": {"flagship_flags": {"9": [["8K<25"], [], ["<2 mid"], ["8K<25", "<2 mid"], ["8K<25"]]}}}
a = E.flag_arms("9", b)
check("8K<25: entries 0 and 3 (the hand build 4 out)", a.get("entered_flag_8k25") == [["a"], ["d"]], a)
check("<2 mid: entries 2 and 3", a.get("entered_flag_mid") == [["c"], ["d"]], a)
check("flagged: 0, 2, 3; unflagged: 1", a.get("entered_flagged") == [["a"], ["c"], ["d"]] and a.get("entered_unflagged") == [["b"]], a)
check("no flags recorded: no arms", E.flag_arms("9", {"pool": pool, "portfolios": {"9": [0]}, "pick": {}}) == {})
check("misaligned flags: no arms", E.flag_arms("9", dict(b, pick={"flagship_flags": {"9": [[]]}})) == {})
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "dk_eval.py")).read()
check("fill_shadow_rows reads the arm fill_shadow_pujsplit", '"fill_shadow_pujsplit": ((sd.get("ids") or {}).get("fill_shadow_pujsplit")' in src)
print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
