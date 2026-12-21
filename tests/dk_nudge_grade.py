"""scripts/dk_nudge_grade.py on a made-up slate: before / after |miss|, helped / hurt / even, a nudge undone counted not
graded, no actual yet = not graded.   python3 tests/dk_nudge_grade.py"""
import json, os, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = "2026-12-22_1"
fails, passes = [], []


def check(n, ok, d=""):
    (passes if ok else fails).append(n + ("" if ok else ": " + str(d)[:400]))


def run(d, *extra):
    return subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "dk_nudge_grade.py"), "--slate", S, "--dir", d] + list(extra), capture_output=True, text=True)


def e(i, b, a, k="edit"):
    return {"at": "2026-12-22T20:00:00Z", "kind": k, "player": "P" + i, "dk_id": i, "team": "T", "proj_before": b, "proj_after": a, "jon_min": 30, "ours_min": 28, "gj_min": 31}


with tempfile.TemporaryDirectory() as d:
    hist = [e("1", 20, 25), e("2", 20, 15), e("3", 10, 12), e("3", 12, 10, "clear"), e("4", 30, 31), e("5", 10, 11), e("1", 25, 26)]
    sync = os.path.join(d, "sync")
    os.makedirs(os.path.join(sync, "nudges"))
    json.dump({"slate": S, "latest": {}, "history": hist}, open(os.path.join(sync, "nudges", S + ".json"), "w"))
    rows = [("1", 30), ("2", 24), ("3", 20), ("4", 30.52), ("5", "")]
    with open(os.path.join(d, S + ".csv"), "w") as f:
        f.write("dk_id,name,actual_dk\n" + "".join("%s,P%s,%s\n" % (i, i, x) for i, x in rows[:0]))
    r = run(d, "--sync", sync)
    check("no actual_dk yet: not graded, nothing written", r.returncode == 1 and "not graded yet" in r.stdout and not os.path.exists(os.path.join(d, "nudges", "grade_%s.json" % S)), r.stdout + r.stderr)
    with open(os.path.join(d, S + ".csv"), "w") as f:
        f.write("dk_id,name,actual_dk\n" + "".join("%s,P%s,%s\n" % (i, i, x) for i, x in rows))
    r = run(d, "--sync", sync)
    check("runs", r.returncode == 0, r.stdout + r.stderr)
    g = json.load(open(os.path.join(d, "nudges", "grade_%s.json" % S)))
    by = {p["dk_id"]: p for p in g["players"]}
    check("net nudge per player, first before to last after: P1 20 -> 26 (+6)", by["1"]["before"] == 20 and by["1"]["after"] == 26 and by["1"]["nudge"] == 6, by.get("1"))
    check("P1 helped (|30-20| 10 -> |30-26| 4); P2 hurt (4 -> 9)", by["1"]["result"] == "helped" and by["2"]["result"] == "hurt" and by["2"]["miss_before"] == 4 and by["2"]["miss_after"] == 9, g["players"])
    check("P4 even (0.52 vs 0.48, within 0.05)", by["4"]["result"] == "even", by.get("4"))
    check("P3 undone (10 -> 12 -> 10): counted, not graded", "3" not in by and g["undone"] == 1, g)
    check("P5 no actual: counted, not graded", "5" not in by and g["no_actual"] == 1, g)
    check("totals: n 3, |miss| before 14.52, after 13.48, helped 1 hurt 1 even 1",
          (g["n"], g["sum_miss_before"], g["sum_miss_after"], g["helped"], g["hurt"], g["even"]) == (3, 14.52, 13.48, 1, 1, 1), g)
    check("the log copied from the sync checkout", os.path.exists(os.path.join(d, "nudges", S + ".json")))
for n in passes:
    print("PASS " + n)
for n in fails:
    print("FAIL " + n)
print("%d passed, %d failed" % (len(passes), len(fails)))
sys.exit(1 if fails else 0)
