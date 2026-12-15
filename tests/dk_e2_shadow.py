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
               "inputs": "pinned", "src_coverage": 100.0, "src_after_lock": "0", "src_reason": "pinned pre-lock tables (before lock)"},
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
    check("rows: the shadow file's src_after_lock, reason and coverage carried; a forward slate labelled forward",
          r["e2"]["src_after_lock"] == "0" and "before lock" in r["e2"]["src_reason"] and r["e2"]["src_coverage"] == 100.0 and r["e2"]["sample"] == "forward", r["e2"])
    old_ = json.load(open(os.path.join(sd, "2026-12-20_9.json")))
    json.dump(dict(old_, date="2026-12-01", inputs=None), open(os.path.join(sd, "2026-12-01_9.json"), "w"))
    json.dump({"day": "2026-12-01", "draft_group": 9, "pool": pool}, open(os.path.join(bd, "dk_bank_2026-12-01_9.json"), "w"))
    import shutil
    shutil.copy(os.path.join(td, "2026-12-20_9.csv"), os.path.join(td, "2026-12-01_9.csv"))
    R2 = [x for x in E.e2_shadow_rows(sd, bd, stf) if x["date"] == "2026-12-01"]
    check("rows: a file made before the point-in-time inputs reads unknown; a backfill slate is in-sample (spec window)",
          R2 and all(x["src_after_lock"] == "unknown" and x["sample"] == "in-sample (spec window)" for x in R2), R2)
    os.remove(os.path.join(sd, "2026-12-01_9.json")), os.remove(os.path.join(bd, "dk_bank_2026-12-01_9.json"))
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

# 3. point-in-time inputs (2026-12-12, the hub): each table at its last commit before the slate's lock, the bank's coverage
import datetime as dt, subprocess  # noqa: E402
lock = dt.datetime(2026, 12, 20, 23, 0, tzinfo=dt.timezone.utc)
HDR = "slate,dk_id,src_fp,src_min\n"
with tempfile.TemporaryDirectory() as td:
    def commit(t, files, msg):
        for f, txt in files.items():
            open(os.path.join(td, f), "w").write(txt)
        g = lambda *a: subprocess.run(["git", "-C", td] + list(a), check=True, capture_output=True,
                                      env=dict(os.environ, GIT_AUTHOR_DATE=t, GIT_COMMITTER_DATE=t))
        g("add", ".")
        g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", msg)
    subprocess.run(["git", "-C", td, "init", "-q"], check=True)
    check("no pre-lock version: a checkout with no commits -> (None, None)", X.pinned_version(td, "gajewski", lock) == (None, None))
    commit("2026-12-19T22:00:00+00:00", {"gajewski_table.csv": HDR + "2026-12-19_8,p1,20,30\n", "rotowire_table.csv": HDR}, "old slate")
    commit("2026-12-20T22:30:00+00:00", {"gajewski_table.csv": HDR + "2026-12-19_8,p1,20,30\n2026-12-20_9,p1,40,36\n2026-12-20_9,p2,10,10\n",
                                         "rotowire_table.csv": HDR + "2026-12-20_9,p3,9,9\n"}, "pre-lock")
    pre = subprocess.run(["git", "-C", td, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    commit("2026-12-20T23:33:00+00:00", {"gajewski_table.csv": HDR + "2026-12-19_8,p1,20,30\n2026-12-20_9,p1,99,99\n2026-12-20_9,p2,10,10\n2026-12-20_9,p4,5,5\n"}, "after lock")
    T, V = X.pinned_tables(td, lock)
    check("pinned: the last commit before lock, its sha and commit time recorded", V["gajewski"]["sha"] == pre and V["rotowire"]["sha"] == pre
          and E.iso(V["gajewski"]["committed"]) == E.iso("2026-12-20T22:30:00+00:00"), V)
    check("pinned: the pre-lock values are read, the commit after lock ignored (p1 36 min, not 99; no p4)",
          T["gajewski"]["2026-12-20_9"]["p1"] == {"min": 36.0, "fp": 40.0} and "p4" not in T["gajewski"]["2026-12-20_9"], T["gajewski"])
    check("current file differs (the after-lock upload) and is not what pinned_tables read", X.source_tables(td)["gajewski"]["2026-12-20_9"]["p1"]["min"] == 99.0)
    pool = [["p1", "p2", "p3", "p5"]]
    cov = X.coverage(pool, T, "2026-12-20_9")
    check("coverage: share of the bank's players with a Gajewski or RotoWire row (p1, p2, p3 of 4)", cov == 75.0, cov)
    f_low = X.src_flag(V, cov, lock)
    check("flag: coverage under 90% -> unknown, the reason gives the %", f_low[0] == "unknown" and "75.0%" in f_low[1], f_low)
    f_ok = X.src_flag(V, X.coverage([["p1", "p2", "p3"]], T, "2026-12-20_9"), lock)
    check("flag: pinned pre-lock tables and full coverage -> 0", f_ok[0] == "0" and "100.0%" in f_ok[1], f_ok)
    T0, V0 = X.pinned_tables(td, dt.datetime(2026, 12, 19, 12, 0, tzinfo=dt.timezone.utc))
    f_none = X.src_flag(V0, X.coverage(pool, T0, "2026-12-20_9"), dt.datetime(2026, 12, 19, 12, 0, tzinfo=dt.timezone.utc))
    check("flag: no table version before lock -> unknown", V0["gajewski"]["sha"] is None and f_none[0] == "unknown" and "no gajewski_table.csv" in f_none[1], f_none)
    T1, _ = X.pinned_tables(td, dt.datetime(2026, 12, 20, 12, 0, tzinfo=dt.timezone.utc))
    check("pinned: a version before the slate's rows were added gives coverage 0 -> unknown",
          X.coverage(pool, T1, "2026-12-20_9") == 0.0 and X.src_flag(_, 0.0, lock)[0] == "unknown")
with tempfile.TemporaryDirectory() as nd:
    T2, V2 = X.pinned_tables(nd, lock)
    check("not a git checkout: no version, unknown", V2["gajewski"]["sha"] is None and X.src_flag(V2, 0.0, lock)[0] == "unknown")
check("flag: no lock time -> unknown", X.src_flag(V, 100.0, None)[0] == "unknown")
base = {"draft_group": "9", "contest_id": "77", "entries": 300, "kept": 1, "top10_n": 10, "top10_w1": 10.0, "top10_w2": 50.0,
        "top1pct_n": 3, "top1pct_w1": 0.0, "top1pct_w2": 33.3}
RR = []
for d, fl, why in (("2026-12-20", "0", "every source table committed before lock"), ("2026-12-21", "1", "rotowire_table.csv committed after lock"),
                   ("2026-12-22", "unknown", "pre-lock tables cover 40.0% of the bank's players"), ("2026-12-01", "1", "backfill")):
    for arm, w2 in (("live", 50.0), ("e2", 60.0)):
        RR.append(dict(base, date=d, arm=arm, top10_w2=w2, src_after_lock=fl, src_reason=why, sample="", src_coverage=100.0))
sm = E.e2_summary(RR, E.E2_FROM, None, clean=True)
check("count: only the src_after_lock 0 slate counts toward the read", sm["slates"] == 1, sm)
L = SC.e2_shadow_lines(RR, missing=[])
check("scorecard: the 1 and unknown slates are AMBER with their reason, the 0 slate is not",
      any("**AMBER**" in x and "2026-12-21_9" in x and "after lock" in x for x in L) and any("**AMBER**" in x and "2026-12-22_9" in x and "40.0%" in x for x in L)
      and not any("AMBER" in x and "2026-12-20_9" in x for x in L), L)
check("scorecard: 1 of 10, DIRECTIONAL", any("n = 1 slate (DIRECTIONAL, 1 of 10" in x for x in L), L)
check("backfill: in-sample (spec window), context only, its flags counted, never AMBER", any("in-sample (spec window)" in x and "0 / 1 / unknown: 0 / 1 / 0" in x for x in L)
      and not any("AMBER" in x and "2026-12-01" in x for x in L), L)

# 4. the private repo's commit ids never reach this public repo (2026-12-12, the coordinator): no 40-hex string in the
# committed e2 files, and the run's record of a table version keeps only its commit time
import glob, re  # noqa: E402
hexes = [f for f in glob.glob(os.path.join(E.E2_SHADOW, "*.json")) + [E.E2_SHADOW_EVAL, X.LOG] if os.path.exists(f) and re.search(r"\b[0-9a-f]{40}\b", open(f).read())]
check("no private commit sha in the committed e2 files", not hexes, hexes)
src = open(os.path.join(os.path.dirname(os.path.abspath(X.__file__)), "dk_e2_shadow.py")).read()
check("the shadow file's src_versions keeps the commit time only", '"src_versions": {k: {"committed": v["committed"]} for k, v in V.items()}' in src)

# 5. the raw-file trigger (the hub, 2026-12-12): the pinned table lacks the slate but its raw files were committed before lock
with tempfile.TemporaryDirectory() as td:
    def commit2(t, path, txt):
        os.makedirs(os.path.dirname(os.path.join(td, path)) or td, exist_ok=True)
        open(os.path.join(td, path), "w").write(txt)
        g = lambda *a: subprocess.run(["git", "-C", td] + list(a), check=True, capture_output=True,
                                      env=dict(os.environ, GIT_AUTHOR_DATE=t, GIT_COMMITTER_DATE=t))
        g("add", "."), g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", path)
    subprocess.run(["git", "-C", td, "init", "-q"], check=True)
    commit2("2026-12-20T16:47:00+00:00", "gajewski/2026-12-20_all.csv", "x\n")
    commit2("2026-12-21T23:40:00+00:00", "rotowire/2026-12-21_10.csv", "x\n")
    check("raw files: a slate's raw file committed before lock -> True", X.raw_prelock(td, "2026-12-20_9", lock))
    check("raw files: committed after lock, or none for the slate -> False",
          not X.raw_prelock(td, "2026-12-21_10", dt.datetime(2026, 12, 21, 23, 0, tzinfo=dt.timezone.utc)) and not X.raw_prelock(td, "2026-12-22_11", lock))
with tempfile.TemporaryDirectory() as nd:
    check("raw files: not a git checkout -> False", not X.raw_prelock(nd, "2026-12-20_9", lock))
RAWR = lambda days_raw, days_ok: [dict(base, date=d, arm=arm, sample="forward", src_coverage=0.0 if d in days_raw else 100.0,
                                       src_after_lock="unknown" if d in days_raw else "0",
                                       src_reason=(X.RAW_PRELOCK + " (pre-lock tables cover 0.0%)") if d in days_raw else "pinned pre-lock tables")
                                  for d in sorted(days_raw + days_ok) for arm in ("live", "e2")]
one = E.e2_raw_trigger_lines(RAWR(["2026-12-13"], ["2026-12-12", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-18"]))
check("tally: 1 of the first 5 forward slates, not fired", one[0].startswith("Raw-file trigger: 1 of the first 5") and not any("FIRED" in x for x in one), one)
late = E.e2_raw_trigger_lines(RAWR(["2026-12-13", "2026-12-20"], ["2026-12-12", "2026-12-14", "2026-12-15", "2026-12-16"]))
check("tally: a slate after the first 5 is not counted", late[0].startswith("Raw-file trigger: 1 of the first 5") and len(late) == 1, late)
two = E.e2_raw_trigger_lines(RAWR(["2026-12-13", "2026-12-15"], ["2026-12-12"]))
check("tally: 2 of the first 5 -> the trigger has fired", two[0].startswith("Raw-file trigger: 2 of the first 5") and two[1].startswith("TRIGGER FIRED: build the raw-file path (b)"), two)
check("tally: in-sample slates never count", E.e2_raw_trigger_lines(RAWR(["2026-12-05", "2026-12-09"], []))[0].startswith("Raw-file trigger: 0 of the first 5"))
LS = SC.e2_shadow_lines(RAWR(["2026-12-13", "2026-12-15"], ["2026-12-12"]), missing=[])
check("scorecard: the tally line and a TRIGGER FIRED line", any("Raw-file trigger: 2 of the first 5" in x for x in LS) and any(x.startswith("- **TRIGGER FIRED**") and "raw-file path (b)" in x for x in LS), LS)

# 5. ppmcal and gjcheap (2026-12-12, the hub): two more arms in the same re-cut
P = {"c": {"fp_dk": 5.0, "min": 20, "salary": 4000}, "d": {"fp_dk": 20.0, "min": 25, "salary": 5000},
     "e": {"fp_dk": 30.0, "min": 30, "salary": 7000}, "f": {"fp_dk": 40.0, "min": 32, "salary": 9000},
     "o": {"fp_dk": 8.0, "min": 18, "salary": 4100, "status": "Out"}, "z": {"fp_dk": 5.0, "min": 0, "salary": 3500},
     "q": {"fp_dk": 5.0, "min": 20, "salary": 4200, "status": "Questionable"}, "n": {"fp_dk": None, "salary": 3000}}
pc = X.ppmcal(P, 0.5)
check("ppmcal: x 1.10 under $4.5K, 1.00 $4.5-6K, 1.05 $6-7.5K, 1.04 $7.5K+; Out / no minutes keep the lock; Q x the factor first; no projection left out",
      [round(pc[k], 6) for k in "cdefozq"] == [5.5, 20.0, 31.5, 41.6, 8.0, 5.0, 2.75] and "n" not in pc, pc)
check("ppmcal bands: the edges belong to the band above", [X.ppm_band(x) for x in (4499, 4500, 5999, 6000, 7499, 7500)] == [1.10, 1.00, 1.00, 1.05, 1.05, 1.04])
# m = median(GJ - ours over GJ > 15) = median(d 26-20, e 33-30, f 41-40) = 3 (the cheap ones' GJ is 14: not in m); c: 14 - 5 - 3 = 6 >= 3 ->
# 5 + .65 x 9; q the same edge, x its Q factor; o is Out; z: 9.5 - 5 - 3 = 1.5 < 3; d is $5K (not cheap)
GJ = {"c": {"fp": 14.0}, "d": {"fp": 26.0}, "e": {"fp": 33.0}, "f": {"fp": 41.0}, "o": {"fp": 14.0}, "z": {"fp": 9.5}, "q": {"fp": 14.0}}
gc, gm, mv = X.gjcheap(P, GJ, 0.5)
check("gjcheap: m 3; under $4.5K with GJ - ours - m >= 3: ours + 0.65 x (GJ - ours); Q x its factor; Out, under the edge, $4.5K+ keep the lock",
      gm == 3.0 and mv == 2 and near(gc["c"], 5 + 0.65 * 9) and near(gc["q"], (5 + 0.65 * 9) * 0.5) and gc["o"] == 8.0 and gc["z"] == 5.0 and gc["d"] == 20.0 and gc["e"] == 30.0, (gc, gm, mv))
check("gjcheap: no Gajewski rows -> everyone the lock value, m None", X.gjcheap(P, {}, 0.5) == ({k: X.lock_value(v, 0.5) for k, v in P.items() if v["fp_dk"] is not None}, None, 0))
# the source rules arm (2026-12-15): dk_blend.js rulesOne on the lock value; a rules-out player 0; GJ 6-15 -> GJ minutes x our rate,
# x the Questionable factor as the page; no GJ row -> the blend of ours and RW; GJ 15+ -> the median of three
PR = {"a": {"fp_dk": 20.0, "min": 20.0, "gp": 10, "status": ""}, "b": {"fp_dk": 10.0, "min": 10.0, "gp": 10, "status": "Questionable"},
      "c": {"fp_dk": 6.0, "min": 6.0, "gp": 10, "status": ""}, "d": {"fp_dk": 30.0, "min": 30.0, "gp": 10, "status": ""},
      "e": {"fp_dk": 30.0, "min": 30.0, "gp": 10, "status": ""}}
nan = float("nan")
ru, rn = X.rules_arm(PR, {"a": {"min": 12.0, "fp": 99.0}, "b": {"min": 12.0, "fp": 99.0}, "c": {"min": 0.0, "fp": 0.0}, "d": {"min": 30.0, "fp": 40.0}, "e": {"min": nan, "fp": nan}},
                     {"d": {"min": 28.0, "fp": 33.0}, "e": {"min": 30.0, "fp": 34.0}}, 0.5)
check("rules arm: GJ 6-15 -> GJ minutes x our rate (12); Questionable x 0.5 on it; ours 8 or under and GJ 0 -> 0; median of three; a blank GJ row -> the blend",
      near(ru["a"], 12.0) and near(ru["b"], 6.0) and ru["c"] == 0.0 and near(ru["d"], 33.0) and near(ru["e"], 32.0)
      and rn == {"gjmin": 2, "out": 1, "median": 1, "nogj": 1}, (ru, rn))
A4 = [dict(base, date="2026-12-%d" % d, arm=arm, sample="forward", src_coverage=100.0, src_after_lock="0", src_reason="pinned", top10_w2=w, top10_w1=0.0, top1pct_w1=0.0, top1pct_w2=0.0)
      for d, ws in ((12, (10.0, 20.0, 30.0, 40.0)), (13, (10.0, 20.0, 30.0, 5.0))) for arm, w in zip(E.E2_ARMS, ws)]
sm4 = E.e2_summary(A4, "2026-12-13", None, clean=True, arm="gjcheap")
check("summary per arm: gjcheap vs live from 12-13 (1 slate, behind there)", sm4["slates"] == 1 and sm4["top10_w2"] == (10.0, 5.0, 0, 1), sm4)
L4 = E.e2_summary_lines(A4)
check("lines: ppmcal and gjcheap forward 12-13 to 12-15, retired there (context, not read), and 12-12 apart as context; rules forward from 12-15; e2's lines unchanged in form",
      any(x.startswith("ppmcal vs live") and "forward 2026-12-13 to 2026-12-15, retired 2026-12-15 (not read)" in x and "n = 1 slate (retired, context only)" in x for x in L4)
      and any(x.startswith("rules vs live") and "forward from 2026-12-15" in x for x in L4)
      and any(x.startswith("gjcheap vs live") and "before 2026-12-13, never counted: n = 1 slate (context only)" in x for x in L4)
      and any(x.startswith("e2 vs live") and "n = 2 slates" in x for x in L4), L4)

print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
