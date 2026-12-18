"""scripts/dk_team_odds.py's side of ESPN's line and scripts/dk_team_lines.py's ESPN fallback (Jon via the hub,
2026-12-18), on hand-built files in a temp folder. No network.
  python3 tests/dk_team_lines.py"""
import json, os, sys, tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import dk_team_lines as L  # noqa: E402
import dk_team_odds as O  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


def summ(home, away, picks):
    return {"header": {"competitions": [{"competitors": [{"homeAway": "home", "team": {"abbreviation": home}},
                                                         {"homeAway": "away", "team": {"abbreviation": away}}]}]}, "pickcenter": picks}


dk = lambda sp, ou, det: {"provider": {"name": "DraftKings"}, "spread": sp, "overUnder": ou, "details": det}
check("odds: ESPN's spread is the home side's (NEB -4.5 at home)", O.home_line(summ("NEB", "MIZ", [dk(-4.5, 147.5, "NEB -4.5")]))[2:4] == (-4.5, 147.5))
check("odds: details naming the away favourite set the home side (+3 for the home dog)", O.home_line(summ("A", "B", [dk(-3, 140, "B -3")]))[2] == 3.0)
check("odds: EVEN is a pick'em", O.home_line(summ("A", "B", [dk(0, 140, "EVEN")]))[2] == 0.0)
check("odds: no DraftKings entry -> no line", O.home_line(summ("A", "B", [{"provider": {"name": "ESPN BET"}, "spread": -2, "overUnder": 1}]))[2:4] == (None, None))
check("odds: no pickcenter -> no line", O.home_line(summ("A", "B", None))[2] is None)

tmp = tempfile.mkdtemp()
dkdir, brr = os.path.join(tmp, "dk"), os.path.join(tmp, "brr")
os.makedirs(os.path.join(dkdir, "team_stints")); os.makedirs(os.path.join(brr, "data", "cbb", "odds", "2026-27"))
with open(os.path.join(dkdir, "2026-12-10_1.csv"), "w") as fh:          # a night file: T1 home vs T2, T1 -2.5
    fh.write("team,game,spread,ou\nT1,T2@T1,-2.5,150.5\nT2,T2@T1,2.5,150.5\n")
games = {"T1": [{"date": "2026-12-10", "event": "e1", "opp": "T2", "home": True},      # on a slate: the night file wins
                {"date": "2026-12-05", "event": "e2", "opp": "X", "home": False},       # away: ESPN's home -6 -> T1 +6
                {"date": "2026-12-01", "event": "e3", "opp": "Y", "home": True},        # ESPN lists no line
                {"date": "2026-11-28", "event": "e4", "opp": "Z", "home": True}]}       # not in the odds cache
json.dump({"teams": {k: {"games": v} for k, v in games.items()}}, open(os.path.join(dkdir, "team_stints", "s.json"), "w"))
for e, hs, ou in (("e1", -9.0, 151.5), ("e2", -6.0, 140.5), ("e3", None, None)):
    json.dump({"id": e, "home_spread": hs, "ou": ou}, open(os.path.join(brr, "data", "cbb", "odds", "2026-27", e + ".json"), "w"))
L.DK, L.OUT = dkdir, os.path.join(tmp, "team_lines.json")
sys.argv = ["x"]
L.main()
t0 = json.load(open(L.OUT))["teams"]
check("lines: without --brr, the night files only, each tagged dk", t0 == {"T1": [["2026-12-10", "T2@T1", -2.5, 150.5, "dk"]], "T2": [["2026-12-10", "T2@T1", 2.5, 150.5, "dk"]]}, t0)
sys.argv = ["x", "--brr", brr]
L.main()
t1 = json.load(open(L.OUT))["teams"]
check("lines: with --brr, the night file's line kept over ESPN's on the same date (-2.5, not -9)", t1["T1"][0] == ["2026-12-10", "T2@T1", -2.5, 150.5, "dk"], t1["T1"])
check("lines: an away game takes ESPN's line from its side (home -6 -> +6), tagged espn", t1["T1"][1] == ["2026-12-05", "T1@X", 6.0, 140.5, "espn"], t1["T1"])
check("lines: no ESPN line and no cached game leave no row; newest first", len(t1["T1"]) == 2 and t1["T2"] == t0["T2"], t1)
print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
