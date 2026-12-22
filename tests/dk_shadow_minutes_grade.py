"""scripts/dk_shadow_minutes_grade.py on a graded slate (12-17, 158431): with no save its ours / GJ sums equal the minutes
card's for every team; with a hand-made save (into a temp folder, never the repo's), Jon's sums, the changed rows, the
late rows and the ranges come out as built.
  python3 tests/dk_shadow_minutes_grade.py <battle-royale-research> <br-adp-mirror>"""
import csv, json, os, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "scripts"))
import dk_shadow_minutes_grade as G  # noqa: E402

BRR, MIR, SL = sys.argv[1], sys.argv[2], "2026-12-17_158431"
ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


def run(extra=()):
    sys.argv = ["x", "--brr", BRR, "--mirror", MIR, "--slate", SL] + list(extra)
    rc = G.main()
    return rc, json.load(open(os.path.join(G.SH, "grade_%s.json" % SL)))


G.SH = tempfile.mkdtemp()
rc, d = run()
card = next(s for s in json.load(open(os.path.join(G.C.DK, "minutes_card.json")))["slates"] if s["slate"] == SL)
mine = {t: (v["all"]["ours"]["sum"], v["all"]["gj"]["sum"]) for t, v in d["teams"].items()}
theirs = {t["team"]: (t["sum_ours"], t["sum_gj"]) for t in card["teams"]}
check("no save: graded, Jon's counts 0, no snapshot", rc == 0 and not d["save"] and d["overall"]["all"]["jon"]["n"] == 0 and d["overall"]["all"]["snap"]["n"] == 0 and d["overall"]["all"]["n"] > 50, d["overall"]["all"])
check("no save: per team, ours and GJ |miss| sums equal the minutes card's (%d teams)" % len(theirs), mine == theirs, [mine, theirs])

rows = list(csv.DictReader(open(os.path.join(G.C.DK, SL + ".csv"), encoding="utf-8")))
t0 = sorted({r["team"] for r in rows})[0]
t1 = sorted({r["team"] for r in rows})[1]
q1 = sorted([r for r in rows if r["team"] == t1 and (G.C.f(r["min"]) or 0) >= 10], key=lambda r: r["dk_id"])[0]
ps = sorted([r for r in rows if r["team"] == t0 and (G.C.f(r["min"]) or 0) >= 10], key=lambda r: r["dk_id"])[:4]
act = {r["dk_id"]: G.C.f(r["min"]) for r in ps}
sync = tempfile.mkdtemp()
os.makedirs(os.path.join(sync, "shadow_minutes"))
with open(os.path.join(sync, "shadow_minutes", SL + ".csv"), "w", newline="") as fh:
    w = csv.writer(fh)
    w.writerow("slate,player,dk_id,team,ours,gj,jon,changed,out_by,late,saved_at,jon_lo,jon_hi".split(","))
    a, b, c, e = ps
    w.writerow([SL, a["name"], a["dk_id"], t0, 20, "", act[a["dk_id"]], 1, "none", 0, "2026-12-17T23:00:00Z", act[a["dk_id"]] - 2, act[a["dk_id"]] + 2])  # exact, range holds it
    w.writerow([SL, b["name"], b["dk_id"], t0, 20, "", act[b["dk_id"]] + 5, 1, "none", 0, "2026-12-17T23:00:00Z", act[b["dk_id"]] + 1, act[b["dk_id"]] + 9])  # 5 off, range misses
    w.writerow([SL, c["name"], c["dk_id"], t0, 20, "", act[c["dk_id"]] - 3, 0, "none", 0, "2026-12-17T23:00:00Z", "", ""])  # unchanged, 3 off, no range
    w.writerow([SL, e["name"], e["dk_id"], t0, 20, "", 0, 1, "none", 1, "2026-12-17T23:00:00Z", "", ""])  # late: not graded
    w.writerow([SL, q1["name"], q1["dk_id"], t1, 20, "", 20, 0, "none", 0, "2026-12-17T23:00:00Z", "", ""])  # another team, untouched: saved as ours
rc, d = run(["--sync", sync])
o = d["overall"]
check("save: copied in, late row counted not graded (4 graded, 1 late)", os.path.exists(os.path.join(G.SH, SL + ".csv")) and d["save"] and d["late_rows"] == 1 and o["all"]["n"] == 4, [d["late_rows"], o["all"]["n"]])
q1m = abs(G.C.f(q1["min"]) - 20)
check("save: Jon's |miss| 0 + 5 + 3 = 8 on the touched team's rows (%s), + %.1f on all with the untouched team's row; 5 on the 2 changed" % (t0, q1m),
      d["touched_teams"] == [t0] and o["touched"]["n"] == 3 and o["touched"]["jon"]["sum"] == 8 and o["all"]["jon"]["sum"] == round(8 + q1m, 1) and o["changed"]["n"] == 2 and o["changed"]["n"] == 2 and o["changed"]["jon"]["sum"] == 5, o)
check("save: the snapshot graded from the save's ours (20 each)", o["touched"]["snap"]["sum"] == round(sum(abs(act[r["dk_id"]] - 20) for r in (a, b, c)), 1), o["all"]["snap"])
check("save: ranges 1 inside of 2, width 6.0 avg, 1 row without on the touched team", o["touched"]["range"] == {"n": 2, "no_range": 1, "inside": 1, "share": 50.0, "width": 6.0}, o["all"]["range"])
check("save before jon_blind: the blind side reads none", o["all"]["blind"]["n"] == 0, o["all"]["blind"])
# jon_blind (Jon via the hub, 2026-12-21): the same save with his blind minutes; a 4 off where he later went exact
with open(os.path.join(sync, "shadow_minutes", SL + ".csv"), "w", newline="") as fh:
    w = csv.writer(fh)
    w.writerow("slate,player,dk_id,team,ours,gj,jon,changed,out_by,late,saved_at,jon_lo,jon_hi,jon_blind".split(","))
    at = "2026-12-17T23:00:00Z"
    w.writerow([SL, a["name"], a["dk_id"], t0, 20, "", act[a["dk_id"]], 1, "none", 0, at, "", "", act[a["dk_id"]] + 4])
    w.writerow([SL, b["name"], b["dk_id"], t0, 20, "", act[b["dk_id"]] + 5, 1, "none", 0, at, "", "", act[b["dk_id"]] + 5])
    w.writerow([SL, c["name"], c["dk_id"], t0, 20, "", act[c["dk_id"]] - 3, 0, "none", 0, at, "", "", act[c["dk_id"]] - 3])
    w.writerow([SL, e["name"], e["dk_id"], t0, 20, "", 0, 1, "none", 1, at, "", "", 0])
    w.writerow([SL, q1["name"], q1["dk_id"], t1, 20, "", 20, 0, "none", 0, at, "", "", 20])
rc, d = run(["--sync", sync])
o = d["overall"]
check("jon_blind: blind |miss| 4 + 5 + 3 = 12 on the touched team, 9 on the 2 changed, + %.1f on all; jon still 8 touched" % q1m,
      o["touched"]["blind"]["sum"] == 12 and o["touched"]["blind"]["n"] == 3 and o["changed"]["blind"]["sum"] == 9 and o["all"]["blind"]["sum"] == round(12 + q1m, 1) and o["touched"]["jon"]["sum"] == 8, o)
check("jon_blind: per team too", d["teams"][t0]["all"]["blind"]["sum"] == 12, d["teams"][t0]["all"]["blind"])
check("blind_basis: an ordinary slate reads jon_blind", d["blind_basis"] == "jon_blind", d["blind_basis"])
G.SELF_BLIND = {SL: "self-reported (test)"}   # a self-reported slate: the blind side grades jon, and says so
rc, d = run(["--sync", sync])
o = d["overall"]
check("SELF_BLIND: blind grades jon (8 touched, same as jon on all), blind_basis written",
      o["touched"]["blind"]["sum"] == 8 and o["all"]["blind"] == o["all"]["jon"] and d["blind_basis"] == "self-reported (test)", o["all"])
print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
