"""The e2 projection shadow (scripts/dk_e2_shadow.py, dk_eval.py e2shadow): python3 tests/dk_e2_shadow.py

A made-up slate: the walk-forward tier weights (1 / earlier slates' minutes MAE, 1.0 for a source with no past error),
the blended minutes, the median points per minute, the players who keep the lock value (Out, no minutes of ours); the
grading on made-up builds and And-One standings (top 10, top 1%, within 1 / 2, each with its n); the skip log written
once; the scorecard's RED line and the DIRECTIONAL label."""
import json, os, sys, tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import dk_e2_shadow as X  # noqa: E402
import dk_eval as E  # noqa: E402
import dk_scorecard as SC  # noqa: E402

ok = bad = 0
nan = float("nan")


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


near = lambda a, b: abs(a - b) < 1e-9

# 1. the projection
check("tiers: under 12 / 12-22 / 22-30 / 30+, left-closed", [X.tier(m) for m in (0, 11.9, 12, 22, 29.9, 30, 98)] ==
      ["under 12", "under 12", "12-22", "22-30", "22-30", "30+", "30+"])
past = [dict(tier="30+", ours=30.0, gaj=33.0, rw=nan, actual=34.0), dict(tier="30+", ours=31.0, gaj=36.0, rw=nan, actual=35.0)]
wt = X.weights(past)
check("weights: 1 / MAE over earlier slates (ours 4, Gajewski 1), 1.0 for RotoWire with no past rows",
      near(wt["30+"]["ours"], 0.25) and near(wt["30+"]["gaj"], 1.0) and near(wt["30+"]["rw"], 1.0), wt["30+"])
check("weights: a tier with no past rows weighs every source 1.0", wt["12-22"] == {"ours": 1.0, "gaj": 1.0, "rw": 1.0})
players = {"A": {"fp_dk": 32.0, "min": 32.0}, "B": {"fp_dk": 25.0, "min": 30.0, "status": "Out"}, "C": {"fp_dk": 8.0, "min": 10.0},
           "D": {"fp_dk": 3.0, "min": 0}, "E": {"fp_dk": 20.0, "min": 20.0}, "F": {"fp_dk": None, "min": 20.0},
           "Q": {"fp_dk": 20.0, "min": 25.0, "status": "Questionable"}}
gaj = {"A": {"min": 36.0, "fp": 40.0}, "B": {"min": 30.0, "fp": 30.0}, "E": {"min": 24.0, "fp": 30.0}}
rw = {"A": {"min": 30.0, "fp": 33.0}, "Q": {"min": 25.0, "fp": 25.0}}
rows = X.slate_rows(players, gaj, rw, {"A": 33.0}, 0.5)
e2, info = X.project(rows, wt)
check("rows: a player with no projection (fp_dk None) is left out", sorted(e2) == ["A", "B", "C", "D", "E", "Q"])
check("blend: weighted over the sources the player has ((32 x .25 + 36 + 30) / 2.25)", near(info["A"][0], 74 / 2.25), info["A"])
check("points per minute: the median of lock/ours 1.0, Gajewski 40/36, RotoWire 1.1", near(info["A"][1], 1.1), info["A"])
check("e2 = blended minutes x median points per minute", near(e2["A"], 74 / 2.25 * 1.1), e2["A"])
check("e2: two sources, the median is their mean ((20 + 24) / 2 x (1.0 + 1.25) / 2)", near(e2["E"], 22 * 1.125), e2["E"])
check("e2: Out keeps the lock value; no minutes of ours keeps it; ours alone gives the lock value back",
      e2["B"] == 25.0 and e2["D"] == 3.0 and near(e2["C"], 8.0))
check("lock: Questionable x the gate's factor (0.5) feeds the rate (ours and RotoWire 25 min: 10/25 and 1.0, median 0.7)",
      near(e2["Q"], 25 * 0.7), e2["Q"])

# 2. the grading
P = lambda *xs: ["p%d" % x for x in xs]
pool = [P(1, 2, 3, 4, 5, 6, 7, 8), P(1, 2, 3, 4, 5, 6, 9, 10), P(11, 12, 13, 14, 15, 16, 17, 18)]
field = []
for k in range(1, 301):
    L = P(1, 2, 3, 4, 5, 6, 7, 8) if k == 1 else P(1, 2, 3, 4, 5, 6, 7, 19) if k == 2 else P(1, 2, 3, 4, 5, 6, 20, 21) if k <= 10 else P(*range(30, 38))
    field.append({"date": "2026-12-20", "draft_group": "9", "contest_id": "77", "contest": "CBB $1K And-One", "size": "300", "rank": str(k), "lineup": " ".join(L)})
field.append({"date": "2026-12-20", "draft_group": "9", "contest_id": "77", "contest": "CBB $1K And-One", "size": "300", "rank": "301", "lineup": "p1 ? p3"})
field.append({"date": "2026-12-20", "draft_group": "9", "contest_id": "78", "contest": "CBB $50 And-One", "size": "50", "rank": "1", "lineup": " ".join(P(*range(1, 9)))})
pos = ["F", "F", "F", "G", "G", "G", "UTIL", "UTIL"]
names = {"Player %s" % x: x for k in range(1, 40) for x in ["p%d" % k]}
check("contest: the night's largest And-One", X.main_contest("2026-12-20", 9, field) == ("77", 300))
with tempfile.TemporaryDirectory() as td:
    bd, sd = os.path.join(td, "b"), os.path.join(td, "s")
    os.makedirs(bd), os.makedirs(sd)
    stf = os.path.join(td, "st")
    os.makedirs(stf)
    with open(os.path.join(stf, "contest-standings-77.csv"), "w", encoding="utf-8-sig", newline="") as fh:
        fh.write("Rank,EntryId,EntryName,TimeRemaining,Points,Lineup,,Player,Roster Position,%Drafted,FPTS\n")
        for r in field:
            if r["contest_id"] == "77":
                L = r["lineup"].split()
                fh.write("%s,1,u,0,1,%s,,,,,\n" % (r["rank"], " ".join("%s Player %s" % (p_, x) for p_, x in zip(pos, L))))
    with open(os.path.join(td, "2026-12-20_9.csv"), "w") as fh:
        fh.write("name,dk_id\n" + "".join("%s,%s\n" % kv for kv in names.items()))
    n, t10, t1 = E.e2_targets("77", names, stf)
    check("targets: from the standings, every lineup with 8 placed players; top 10 by rank; top 1% = round(1% of 300) = 3",
          n == 300 and len(t10) == 10 and len(t1) == 3, (n, len(t10), len(t1)))
    check("targets: no standings file, no targets", E.e2_targets("99", names, stf) == (0, [], []))
    json.dump({"day": "2026-12-20", "draft_group": 9, "pool": pool}, open(os.path.join(bd, "dk_bank_2026-12-20_9.json"), "w"))
    json.dump({"day": "2026-12-21", "draft_group": 10, "pool": pool}, open(os.path.join(bd, "dk_bank_2026-12-21_10.json"), "w"))
    json.dump({"date": "2026-12-20", "draft_group": "9", "contest_id": "77", "arms": {"live": {"keep": [2]}, "e2": {"keep": [0, 2]}},
               "src_after_lock": "0", "src_reason": "every source table committed before lock"},
              open(os.path.join(sd, "2026-12-20_9.json"), "w"))
    R = E.e2_shadow_rows(sd, bd, stf)
    r = {x["arm"]: x for x in R}
    check("rows: one per arm, with n behind each share", [x["arm"] for x in R] == ["live", "e2"] and r["e2"]["top10_n"] == 10 and r["e2"]["top1pct_n"] == 3
          and r["live"]["kept"] == 1 and r["e2"]["kept"] == 2 and r["e2"]["entries"] == 300, r)
    check("coverage: live covers nothing; e2 has rank 1 exact and rank 2 within 1 (2 of 10, 2 of 3) and ranks 3-10 within 2 (10 of 10)",
          (r["live"]["top10_w1"], r["live"]["top10_w2"]) == (0.0, 0.0) and (r["e2"]["top10_w1"], r["e2"]["top10_w2"], r["e2"]["top1pct_w1"], r["e2"]["top1pct_w2"]) == (20.0, 100.0, 66.7, 100.0), r)
    check("columns: the eval CSV's, no per-player value", all(set(x) == set(E.E2_SHADOW_COLS) for x in R))
    sm = E.e2_summary(R)
    check("summary: 1 slate, e2 ahead on within 2", sm["slates"] == 1 and sm["top10_w2"] == (0.0, 100.0, 1, 0), sm)
    lines = SC.e2_shadow_lines(R, missing=[("2026-12-21_10", "88", "skipped: private sources")])
    check("scorecard: a graded slate with no e2 row is RED", any("**RED**" in x and "2026-12-21_10" in x for x in lines), lines)
    check("scorecard: DIRECTIONAL until 10 slates", any("DIRECTIONAL" in x and "n = 1 slate" in x for x in lines), lines)
    check("rows: the shadow file's src_after_lock and reason carried", r["e2"]["src_after_lock"] == "0" and "before lock" in r["e2"]["src_reason"])
    check("scorecard: nothing missing, no RED", not any("RED" in x for x in SC.e2_shadow_lines(R, missing=[])))
    old = (X.E2_START, E.BUILDS)
    X.E2_START = "2026-12-01"
    field.append({"date": "2026-12-21", "draft_group": "10", "contest_id": "88", "contest": "CBB $1K And-One", "size": "100", "rank": "1", "lineup": " ".join(P(*range(1, 9)))})
    miss = E.e2_shadow_missing(bd, sd, field)
    check("missing: the graded build without an e2 file, not the one with it", [m[:2] for m in miss] == [("2026-12-21_10", "88")], miss)
    lp = os.path.join(td, "log.csv")
    k1, k2 = X.log_skips(bd, sd, lp), X.log_skips(bd, sd, lp)
    check("skip log: each build without an e2 file logged 'skipped' once", k1 == k2 == ["2026-12-21_10"] and len(E.read(lp)) == 1
          and E.read(lp)[0]["status"] == "skipped" and "private sources" in E.read(lp)[0]["why"], E.read(lp))
    X.E2_START = old[0]

# 3. src_after_lock (2026-12-12, the hub): the source tables' last commit as of the run against the slate's lock
import datetime as dt, subprocess  # noqa: E402
lock = dt.datetime(2026, 12, 20, 23, 0, tzinfo=dt.timezone.utc)
with tempfile.TemporaryDirectory() as td:
    g = lambda *a, **k: subprocess.run(["git", "-C", td] + list(a), check=True, capture_output=True, env=dict(os.environ, **k))
    g("init", "-q")
    for f in ("gajewski_table.csv", "rotowire_table.csv"):
        open(os.path.join(td, f), "w").write("slate,dk_id\n")
    g("add", ".")
    t = "2026-12-20T22:30:00+00:00"
    g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "a", GIT_AUTHOR_DATE=t, GIT_COMMITTER_DATE=t)
    c0 = X.table_commits(td)
    check("commits: each table's last commit time from git", all(v and E.iso(v) == E.iso(t) for v in c0.values()), c0)
    f0 = X.src_after_lock(c0, lock)
    check("flag: both tables committed before lock -> 0", f0[0] == "0", f0)
    open(os.path.join(td, "rotowire_table.csv"), "a").write("2026-12-20_9,1\n")
    t = "2026-12-20T23:33:00+00:00"
    g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-am", "b", GIT_AUTHOR_DATE=t, GIT_COMMITTER_DATE=t)
    f1 = X.src_after_lock(X.table_commits(td), lock)
    check("flag: a table committed after lock -> 1, the reason names it", f1[0] == "1" and "rotowire_table.csv" in f1[1] and "gajewski" not in f1[1], f1)
    os.remove(os.path.join(td, "gajewski_table.csv")); g("rm", "-q", "--cached", "gajewski_table.csv")
    g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "c", GIT_AUTHOR_DATE="2026-12-20T20:00:00+00:00", GIT_COMMITTER_DATE="2026-12-20T20:00:00+00:00")
    open(os.path.join(td, "gajewski_table.csv"), "w").write("x\n")      # untracked now
with tempfile.TemporaryDirectory() as nd:
    cu = X.table_commits(nd)
    check("commits: not a git checkout -> None for each table", cu == {"gajewski": None, "rotowire": None}, cu)
    check("flag: git can't tell -> unknown", X.src_after_lock(cu, lock)[0] == "unknown")
check("flag: no lock time -> unknown", X.src_after_lock(c0, None)[0] == "unknown")
check("flag: untracked table -> unknown", X.src_after_lock({"gajewski": None, "rotowire": c0["rotowire"]}, lock)[0] == "unknown")
base = {"draft_group": "9", "contest_id": "77", "entries": 300, "kept": 1, "top10_n": 10, "top10_w1": 10.0, "top10_w2": 50.0,
        "top1pct_n": 3, "top1pct_w1": 0.0, "top1pct_w2": 33.3}
RR = []
for d, fl, why in (("2026-12-20", "0", "every source table committed before lock"), ("2026-12-21", "1", "rotowire_table.csv committed after lock"),
                   ("2026-12-22", "unknown", "git can't tell"), ("2026-12-01", "1", "backfill")):
    for arm, w2 in (("live", 50.0), ("e2", 60.0)):
        RR.append(dict(base, date=d, arm=arm, top10_w2=w2, src_after_lock=fl, src_reason=why))
sm = E.e2_summary(RR, E.E2_FROM, None, clean=True)
check("count: only the src_after_lock 0 slate counts toward the read", sm["slates"] == 1, sm)
L = SC.e2_shadow_lines(RR, missing=[])
check("scorecard: the 1 and unknown slates are AMBER with their reason, the 0 slate is not",
      any("**AMBER**" in x and "2026-12-21_9" in x and "after lock" in x for x in L) and any("**AMBER**" in x and "2026-12-22_9" in x and "can't tell" in x for x in L)
      and not any("AMBER" in x and "2026-12-20_9" in x for x in L), L)
check("scorecard: 1 of 10, DIRECTIONAL", any("n = 1 slate (DIRECTIONAL, 1 of 10" in x for x in L), L)
check("backfill: context only, its flags counted, never AMBER", any("backfill" in x and "0 / 1 / unknown: 0 / 1 / 0" in x for x in L)
      and not any("AMBER" in x and "2026-12-01" in x for x in L), L)

print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
