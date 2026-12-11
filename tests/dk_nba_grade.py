"""NBA DK grading through the CBB scripts' sport switch (2026-12-11, batch 2 item 2.4): python3 tests/dk_nba_grade.py

Made-up files in a temp dir (no real build, standings or swap log; no network). Checks: without DK_SPORT every path and
the slates file are CBB's, and an unknown sport stops; with DK_SPORT=nba the paths are analysis/nba/dk and the slates
dk_nba_latest.json; an NBA standings Lineup cell (PG SG SF PF C G F UTIL) reads as 8 names, a CBB cell as before; swaps
--sync grades every nba/<group>/swaplog.json with a night record and no cbb/ log; fill_shadow_rows grades entered, the
value-order replay and the projection-order shadow arm; results (dk_results.build) gives NBA's money, finishes, fill
shadow, late swap and chalk band, and scorecard.md renders from it; a graded night missing a hand step (bank, own, fit,
fill shadow) is a RED line with its reason."""
import csv, json, os, subprocess, sys, tempfile, types

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.join(HERE, "..", "scripts")
ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


def py(code, sport=None):
    env = dict(os.environ)
    env.pop("DK_SPORT", None)
    if sport is not None:
        env["DK_SPORT"] = sport
    return subprocess.run([sys.executable, "-c", "import sys; sys.path.insert(0, %r)\n" % SCRIPTS + code], capture_output=True, text=True, env=env)


# CBB unchanged without the switch
r = py("import dk_eval as E, os\nprint(os.path.basename(os.path.dirname(os.path.normpath(E.DK))), E.SLATES, E.NBA, "
       "E.lineup_names('F Ann Bee G Cid Dee UTIL Eve Fox'))")
check("no DK_SPORT: CBB paths and slates, CBB lineup cells", r.stdout.strip() == "cbb dk_cbb_morning.json False ['Ann Bee', 'Cid Dee', 'Eve Fox']", r.stdout + r.stderr)
r = py("import dk_eval", "golf")
check("an unknown DK_SPORT stops", r.returncode != 0 and "cbb or nba" in r.stderr, r.stderr[-200:])

os.environ["DK_SPORT"] = "nba"
sys.path.insert(0, SCRIPTS)
import dk_eval as E  # noqa: E402
import dk_results as R  # noqa: E402
import dk_scorecard as S  # noqa: E402

check("DK_SPORT=nba: analysis/nba/dk, dk_nba_latest.json", os.path.normpath(E.DK).endswith(os.path.join("analysis", "nba", "dk")) and E.SLATES == "dk_nba_latest.json" and E.NBA)
cell = "C Al Bo F Cy Di G Ed Fa PF Gus Ho PG C.J. Iv SF Jo Ka SG Lu Mo UTIL Ned Ox"
check("an NBA Lineup cell reads as its 8 names", E.lineup_names(cell) == ["Al Bo", "Cy Di", "Ed Fa", "Gus Ho", "C.J. Iv", "Jo Ka", "Lu Mo", "Ned Ox"], E.lineup_names(cell))

T = tempfile.mkdtemp(prefix="dknbagrade-")
DK = os.path.join(T, "analysis", "nba", "dk")
os.makedirs(os.path.join(DK, "standings"))
for k, v in {"DK": DK, "STANDINGS": os.path.join(DK, "standings"), "BUILDS": os.path.join(DK, "builds"), "EVAL": os.path.join(DK, "eval.csv"),
             "OWN_EVAL": os.path.join(DK, "own_eval.csv"), "SWAP_GRADES": os.path.join(DK, "swap_grades.csv"),
             "FILL_SHADOW": os.path.join(DK, "fill_shadow"), "FILL_SHADOW_EVAL": os.path.join(DK, "fill_shadow_eval.csv"),
             "FILL_EVAL": os.path.join(DK, "fill_eval.csv")}.items():
    setattr(E, k, v)
S.SCORECARD, R.RESULTS = os.path.join(DK, "scorecard.md"), os.path.join(DK, "results.json")

# the night record: 10 players, ids 1..10, actual = 10 x id
names = ["P%d Q" % i for i in range(1, 11)]
with open(os.path.join(DK, "2026-12-10_900001.csv"), "w", newline="") as f:
    w = csv.DictWriter(f, ["date", "draft_group", "dk_id", "name", "team", "own", "actual_dk"])
    w.writeheader()
    for i in range(1, 11):
        w.writerow({"date": "2026-12-10", "draft_group": "900001", "dk_id": str(i), "name": names[i - 1], "team": "T%d" % (i % 2), "own": 20, "actual_dk": 10 * i})

# swaps --sync: the NBA log graded, the CBB folder's log of the same group not
log = {"kind": "dk-swap-log", "slate": 900001, "day": "2026-12-10", "log": [{"exported": "2026-12-11T01:00:00Z", "entries": [
    {"contest": "700001", "accepted": True, "cur": {"ev": 1.0}, "steps": [{"out": "2", "in": "9", "ev": 1.5}, {"out": "3", "in": "1", "ev": 1.6}]},
    {"contest": "700001", "accepted": False, "cur": {"ev": 1.0}, "steps": [{"out": "4", "in": "5", "ev": 1.1}]}]}]}
sync = os.path.join(T, "dk-sync")
for sp, d in (("nba", log), ("cbb", dict(log, log=[dict(log["log"][0], exported="2026-12-11T02:00:00Z")]))):
    os.makedirs(os.path.join(sync, sp, "900001"))
    json.dump(d, open(os.path.join(sync, sp, "900001", "swaplog.json"), "w"))
os.makedirs(os.path.join(sync, "nba", "900002"))
json.dump(dict(log, slate=900002), open(os.path.join(sync, "nba", "900002", "swaplog.json"), "w"))   # no night record: skipped
E.swaps(types.SimpleNamespace(group=None, log=None, sync=sync, sync_repo="x/y"))
g = E.read(E.SWAP_GRADES)
check("swaps --sync: the nba/ log only (3 steps, one export)", len(g) == 3 and {x["exported"] for x in g} == {"2026-12-11T01:00:00Z"}, g)
check("swaps: gains on the record (in - out)", [x["gain_actual"] for x in g] == ["70.0", "-20.0", "10.0"] and [x["accepted"] for x in g] == ["1", "1", "0"], g)

# fill shadow: a build (pool of 4 lineups, entered 2 in contest 700001), its shadow file with both NBA arms, standings
L = [["1", "2", "3", "4", "5", "6", "7", "8"], ["3", "4", "5", "6", "7", "8", "9", "10"], ["1", "2", "3", "4", "5", "6", "7", "9"], ["2", "3", "4", "5", "6", "7", "8", "10"]]
os.makedirs(E.BUILDS)
json.dump({"kind": "build", "day": "2026-12-10", "draft_group": 900001, "pool": L, "portfolios": {"700001": [0, 1]}},
          open(os.path.join(E.BUILDS, "dk_bank_2026-12-10_900001.json"), "w"))
os.makedirs(E.FILL_SHADOW)
json.dump({"date": "2026-12-10", "draft_group": "900001", "sport": "nba", "ids": {"fill_shadow_valorder": {"700001": [L[0], L[1]]}, "fill_shadow_projorder": {"700001": [L[1], L[3]]}},
           "contests": {"700001": {"name": "NBA $1K And-One", "size": 6, "fee": 1, "payouts": [[1, 1, 3], [2, 2, 2]]}}},
          open(os.path.join(E.FILL_SHADOW, "2026-12-10_900001.json"), "w"))
lineup = lambda ids: " ".join("%s %s" % (sl, names[int(i) - 1]) for sl, i in zip(["PG", "SG", "SF", "PF", "C", "G", "F", "UTIL"], ids))
pts = lambda ids: sum(10 * int(i) for i in ids)
field = [L[0], L[1], ["1", "2", "3", "4", "5", "6", "7", "8"], ["1", "2", "3", "4", "5", "6", "8", "9"], ["4", "5", "6", "7", "8", "9", "10", "1"], ["2", "3", "4", "5", "6", "7", "8", "9"]]
rows = sorted(field, key=lambda x: -pts(x))
with open(os.path.join(E.STANDINGS, "contest-standings-700001.csv"), "w", newline="") as f:
    f.write("Rank,EntryId,EntryName,TimeRemaining,Points,Lineup,,Player,Roster Position,%Drafted,FPTS\n")
    for k, ids in enumerate(rows):
        f.write('%d,%d,%s (1/1),0,%d,"%s"\n' % (k + 1, 80000001 + k, "someone%d" % k, pts(ids), lineup(ids)))
fr = E.fill_shadow_rows()
who = {x["who"]: x for x in fr}
check("fillshadow: entered, the value-order replay and the projection-order arm graded", set(who) == {"entered", "fill_shadow_valorder", "fill_shadow_projorder"}, sorted(who))
check("fillshadow: the replay of the entered lineups grades as entered", who["entered"]["dollars"] == who["fill_shadow_valorder"]["dollars"] and who["entered"]["finish_pct"] == who["fill_shadow_valorder"]["finish_pct"], who)
check("fillshadow: projection order on the real field (L[1] 1st, $3; L[3] 3rd of 6)", who["fill_shadow_projorder"]["dollars"] == 3 and who["fill_shadow_projorder"]["finish_pct"] == 0.2, who["fill_shadow_projorder"])
with open(E.FILL_SHADOW_EVAL, "w", newline="") as f:
    w = csv.DictWriter(f, E.FILL_SHADOW_COLS)
    w.writeheader()
    w.writerows(fr)

# results: eval.csv who=mine, own_eval.csv; the NBA document and its md
with open(E.EVAL, "w", newline="") as f:
    w = csv.DictWriter(f, E.EVAL_COLS)
    w.writeheader()
    w.writerow({"date": "2026-12-10", "draft_group": "900001", "contest_id": "700001", "contest": "NBA $1K And-One", "entries": 6, "fee": 1,
                "who": "mine", "lineups": 2, "dollars_back": 2.0, "fees": 2, "field_cash": 300})
with open(E.OWN_EVAL, "w", newline="") as f:
    w = csv.DictWriter(f, E.OWN_COLS)
    w.writeheader()
    for p, a in ((20, 30), (10, 16), (5, 1), (40, 35)):
        w.writerow({"date": "2026-12-10", "draft_group": "900001", "contest_id": "700001", "own_proj": p, "own_actual": a})
doc = R.build()
check("results: an NBA document", doc["meta"]["sport"] == "nba" and doc["meta"]["nights"] == 1 and "scorecard" not in doc, doc["meta"])
check("results: money (fees 2, won 2, net 0)", doc["money"]["totals"]["fees"] == 2 and doc["money"]["totals"]["won"] == 2 and doc["money"]["totals"]["net"] == 0, doc["money"]["totals"])
fs = doc["fill_shadow"]
check("results: projection order minus entered per night", fs["projorder"]["nights"] == 1 and fs["nights"][0]["fill_shadow_projorder"]["arm_minus_entered"] == round(3 - who["entered"]["dollars"], 2), fs)
check("results: late swap, accepted 2 (in won 1), not taken 1", doc["swaps"]["season"]["accepted"]["swaps"] == 2 and doc["swaps"]["season"]["accepted"]["in_won"] == 1 and doc["swaps"]["season"]["not_taken"]["swaps"] == 1, doc["swaps"]["season"])
check("results: the chalk band (15%+ either way: 3 players, MAE 7, bias +3.67)", doc["ownership"]["season"] == {"n": 3, "mae": 7.0, "off": 0.3333, "bias": 3.67}, doc["ownership"]["season"])
check("hand steps: the graded night without own / fit is RED, with the bank and the shadow in",
      sorted(r["step"] for r in doc["hand_steps"]) == ["fit", "own"] and all(r["slate"] == "2026-12-10_900001" for r in doc["hand_steps"]), doc["hand_steps"])
cl = os.path.join(T, "analysis", "nba", "dk_classic")
os.makedirs(cl)
for f in ("own_grade.csv", "noise_fit.csv"):
    open(os.path.join(cl, f), "w").write("date,draft_group\n2026-12-10,900001\n")
check("hand steps: all in, no RED", R.nba_hand_red(["2026-12-10_900001"]) == [])
red = R.nba_hand_red(["2026-12-10_900009"])
check("hand steps: a night with nothing on file: bank, own, fit and the shadow RED, the shadow's reason no build",
      [r["step"] for r in red] == ["bank", "own", "fit", "fill_shadow"] and "no banked build" in red[3]["why"], red)
R.write(doc)
md = open(S.SCORECARD).read()
check("scorecard.md rendered from it, the RED lines in it", md.startswith("# DraftKings NBA scorecard") and "- **RED** 2026-12-10_900001 own:" in md and "## Fill: projection order" in md and "## Late swap" in md and os.path.exists(R.RESULTS), md[:200])
check("results: no entry ID or account in the document", "8000000" not in json.dumps(doc) and E.USER not in json.dumps(doc).lower())

print("\n%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
