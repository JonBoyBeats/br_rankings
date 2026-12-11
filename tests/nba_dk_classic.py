"""The NBA DK Classic graders end to end (scripts/nba_dk_classic.py own and fit; prereg "The graders, exactly"):
python3 tests/nba_dk_classic.py

One made-up night in a temp dir (a lobby, salaries, ETR's file with a non-Default scenario row, the private field file,
standings with complete lineups; no network: the sync-repo build read is stubbed). own: one row per Default ETR player,
real ownership counted from the lineups, the night's MAE / rank correlation / field-vs-Own MAE in own_grade.md. fit
(n = 3 a arm, through scripts/nba_dk_noise_gen.js): one noise_fit.csv row per arm with CBB's tiers before the first fit,
no noise.json under FIRST_FIT nights, a rerun with the same tiers and n reuses the night (no node), and at FIRST_FIT the
best arm is written to noise.json, frozen."""
import csv, json, math, os, shutil, statistics as St, subprocess, sys, tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import nba_dk_classic as C  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


def write_csv(path, header, rows):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


POS = ["PG/G/UTIL", "SG/G/UTIL", "SF/F/UTIL", "PF/F/UTIL", "C/UTIL"]
# 15 players (names distinct in their letters, the graders' match key, and free of slot words: the lineup text is split on them): id 1001.., three of each position, salaries 4,000 to 7,500
NAMES = "Alfa Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett Kilo Lima Mike November Oscar".split()
P = [{"id": str(1001 + i), "name": NAMES[i] + " Test", "roster": POS[i % 5], "salary": 4000 + 250 * i,
      "fp": 20.0 + 2 * i, "own": [40, 5, 12, 0, 25, 8, 3, 30, 15, 1, 6, 22, 9, 2, 18][i], "ceil": 30.0 + 3 * i} for i in range(15)]
D, G, CID = "2026-12-10", "900001", "9000010"
SLOT = ["PG", "SG", "SF", "PF", "C", "G", "F", "UTIL"]


def lineup(idx):           # 8 players into the slots (the order is only for the text; the grader reads names)
    return " ".join("%s %s" % (s, P[i]["name"]) for s, i in zip(SLOT, idx))


LUS = [[0, 1, 2, 3, 4, 5, 7, 11], [0, 1, 2, 3, 4, 6, 8, 12], [0, 6, 7, 8, 9, 10, 11, 14], [5, 6, 7, 8, 9, 13, 14, 4], [0, 1, 7, 3, 4, 11, 12, 14]]
REAL_OUT, REAL_DIRS, REAL_BUILD, REAL_FF = C.OUT, C.STANDINGS_DIRS, C.build, C.FIRST_FIT
T = tempfile.mkdtemp()
try:
    brr, sdir, out = os.path.join(T, "brr"), os.path.join(T, "standings"), os.path.join(T, "out")
    nba = os.path.join(brr, "data", "dk", "nba")
    os.makedirs(nba)
    json.dump({"contests": [{"id": int(CID), "name": "NBA $5 Test", "size": 5}]}, open(os.path.join(nba, "%s_%s_lobby.json" % (D, G)), "w"))
    write_csv(os.path.join(nba, "%s_%s.csv" % (D, G)), ["ID", "Name", "Roster Position", "Salary"], [[p["id"], p["name"], p["roster"], p["salary"]] for p in P])
    etr_rows = [[p["id"], p["name"], p["name"], p["fp"], p["own"], p["ceil"], "Default"] for p in P]
    etr_rows.append([P[0]["id"], P[0]["name"], P[0]["name"], 99.0, 99.0, 120.0, "Out Player B"])       # another scenario: never read
    write_csv(os.path.join(nba, "sources", "etr", "%s_%s.csv" % (D, G)), ["DKSlateID", "DKName", "Player", "FPTS", "ProjOwn", "Ceiling", "Scenario"], etr_rows)
    field = {p["id"]: p["own"] + (5.0 if i % 2 else -5.0) for i, p in enumerate(P)}
    os.makedirs(os.path.join(nba, "field"))
    json.dump({"field_own": field}, open(os.path.join(nba, "field", "%s_%s.json" % (D, G)), "w"))
    actual = {p["name"]: p["fp"] + (6 if i % 3 == 0 else -3) for i, p in enumerate(P)}
    st_rows = []
    for r, idx in enumerate(LUS, 1):
        st_rows.append([r, 7000 + r, "u%d" % r, 0, round(sum(actual[P[i]["name"]] for i in idx), 2), lineup(idx), "", "", "", "", ""])
    for p in P:
        st_rows.append(["", "", "", "", "", "", "", p["name"], p["roster"].split("/")[0], "1.00%", actual[p["name"]]])
    write_csv(os.path.join(sdir, "contest-standings-%s.csv" % CID),
              ["Rank", "EntryId", "EntryName", "TimeRemaining", "Points", "Lineup", "", "Player", "Roster Position", "%Drafted", "FPTS"], st_rows)
    C.build = lambda date, g: None                       # no network: no sync-repo build for this night

    # 1. own
    C.main(["own", "--brr", brr, "--standings", sdir, "--out", out])
    rows = list(csv.DictReader(open(os.path.join(out, "own_grade.csv"))))
    check("own: one row per Default-scenario ETR player (the other scenario's row never read)",
          len(rows) == 15 and next(r for r in rows if r["dk_id"] == P[0]["id"])["etr_fp"] == str(P[0]["fp"]), len(rows))
    cnt = {i: sum(i in L for L in LUS) for i in range(15)}
    real = {P[i]["id"]: 100.0 * cnt[i] / len(LUS) for i in range(15)}
    check("own: real ownership counted from the complete lineups (not the %Drafted column)",
          all(abs(float(r["real_own"]) - round(real[r["dk_id"]], 2)) < 1e-9 for r in rows), [(r["name"], r["real_own"]) for r in rows[:4]])
    check("own: the field's shares come from the private field file", all(abs(float(r["field_own"]) - field[r["dk_id"]]) < 1e-9 for r in rows))
    md = open(os.path.join(out, "own_grade.md")).read()
    mae = St.mean(abs(p["own"] - real[p["id"]]) for p in P)
    rho = C.spearman([p["own"] for p in P], [round(real[p["id"]], 2) for p in P])
    check("own: the night's line carries entries, MAE, rank correlation and the field-vs-Own MAE (5.00)",
          "| %s | NBA $5 Test | 5 | %.2f | %.2f | 5.00 |" % (D, mae, rho) in md, md)
    check("own: chalk lists ETR 25%+ only, highest first", "Alfa Test 40->%d, Hotel Test 30->%d, Echo Test 25->%d" % (real["1001"], real["1008"], real["1005"]) in md, md)
    check("own: the bias table has a row per band with players and 1 of 1 nights", "| 0-5 | 1 |" in md and "| 30+ | 1 |" in md, md)
    check("own: the late-swap replay count reads no build", "NBA late-swap replay: 0 of 5 nights" in md)

    # 2. fit, one night (under FIRST_FIT): CBB's tiers, every arm, no noise.json
    C.main(["fit", "--brr", brr, "--standings", sdir, "--out", out, "--n", "3"])
    fr = list(csv.DictReader(open(os.path.join(out, "noise_fit.csv"))))
    check("fit: one row per arm (24), in ARMS order", [r["arm"] for r in fr] == [a["key"] for a in C.ARMS], len(fr))
    check("fit: CBB's tiers before the first fit, n recorded", all(r["tiers"] == json.dumps(C.CBB_TIERS, sort_keys=True) and r["n"] == "3" for r in fr))
    check("fit: each arm's bank 1 to 3 lineups, the real top 100 is the 5 complete lineups",
          all(1 <= int(r["bank"]) <= 3 and r["top_n"] == "5" for r in fr), [(r["arm"], r["bank"], r["top_n"]) for r in fr[:3]])
    check("fit: a distance and a cover for every arm, cover in [0, 1]", all(r["w1"] != "" and 0 <= float(r["cover1"]) <= 1 for r in fr))
    rel = [(p["ceil"] - p["fp"]) / p["fp"] for p in P]
    check("fit: ceil_k = 0.35 / the median ceiling spread", all(abs(float(r["ceil_k"]) - round(0.35 / St.median(rel), 4)) < 1e-9 for r in fr))
    check("fit: no noise.json under FIRST_FIT nights", not os.path.exists(os.path.join(out, "noise.json")))
    # a rerun with the same tiers and n: the night's rows are reused, node not run
    run0 = C.subprocess.run
    C.subprocess.run = lambda *a, **k: (_ for _ in ()).throw(AssertionError("node ran"))
    try:
        C.main(["fit", "--brr", brr, "--standings", sdir, "--out", out, "--n", "3"])
        reused = True
    except AssertionError:
        reused = False
    finally:
        C.subprocess.run = run0
    check("fit: a rerun (same tiers and n) reuses the night without running node", reused and
          list(csv.DictReader(open(os.path.join(out, "noise_fit.csv")))) == fr)
    # at FIRST_FIT nights: tiers from ETR vs actual, the best arm into noise.json, frozen
    C.FIRST_FIT = 1
    C.main(["fit", "--brr", brr, "--standings", sdir, "--out", out, "--n", "3"])
    nj = json.load(open(os.path.join(out, "noise.json")))
    fr2 = list(csv.DictReader(open(os.path.join(out, "noise_fit.csv"))))
    best = min(C.ARMS, key=lambda a: float(next(r["w1"] for r in fr2 if r["arm"] == a["key"])))
    check("fit at FIRST_FIT: noise.json holds the arm with the least distance, frozen, its tiers fitted from the night",
          nj["arm"] == best["key"] and nj["nightS"] == best["nightS"] and nj["projK"] == best["projK"] and nj["frozen"] is True
          and nj["nights"] == 1 and nj["fitted_at"] == D and nj["tiers"] != C.CBB_TIERS and set(nj["tiers"]) <= {"lt5", "5to7", "7p"}, nj)
    check("fit at FIRST_FIT: the night was rescored on the new tiers", all(r["tiers"] == json.dumps(nj["tiers"], sort_keys=True) for r in fr2))
finally:
    C.OUT, C.STANDINGS_DIRS, C.build, C.FIRST_FIT = REAL_OUT, REAL_DIRS, REAL_BUILD, REAL_FF
    shutil.rmtree(T)

print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
