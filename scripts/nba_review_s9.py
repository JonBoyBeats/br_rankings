"""NBA review, section 9: lineup building, on section 13's cohort method (scripts/nba_review_s13.py's report), as
pre-registered in analysis/nba/review/review_2026-12-01/prereg_s9.md.

Rounds are a pick's place in his team's six by at-pick ADP (pick order isn't public); a pick's estimated overall pick
is his rank among his pod's picks by at-pick ADP.

  python3 scripts/nba_review_s9.py
"""
import csv, glob, math, os, statistics as st, sys
from collections import Counter, defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_contests as NC        # noqa: E402
import nba_review_s13 as S       # noqa: E402

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
GUARD, FWD = {"PG", "SG", "G"}, {"SF", "PF", "F"}
LINE_A, LINE_B = 0.25 + 0.75 * 1.045, 0.75 * 7.31      # index.html: PROJ_CEILING_WEIGHT 0.75 on NBA_CEIL [1.045, 7.31]


def night_players(date):
    out = {}
    for f in glob.glob(os.path.join(ROOT, "analysis", "nba", "daily", date + "_*_main.csv")):
        for r in csv.DictReader(open(f)):
            num = lambda k: float(r[k]) if r.get(k) not in (None, "") else None
            out[r["player_id"]] = {"team": r["team"], "opp": r.get("opp") or "", "pos": r.get("pos") or "", "adp": num("adp_close"),
                                   "etr": num("etr_last"), "med": num("etr_median"), "fp": num("actual")}
    return out


def features(t, info, share, est, top_team, top_game):
    pk = [(p, a) for p, a in zip(t["picks"], t["adps"]) if p]
    pk.sort(key=lambda x: (x[1] is None, x[1] or 0))                 # rounds by at-pick ADP
    rows = [info.get(p) for p, _ in pk]
    f = {}
    pos = [r["pos"] for r in rows if r]
    f["g"] = sum(x in GUARD for x in pos); f["f"] = sum(x in FWD for x in pos); f["c"] = sum(x == "C" for x in pos)
    teams = Counter(r["team"] for r in rows if r)
    f["team_stack"] = max(teams.values()) if teams else 0
    games = Counter(tuple(sorted((r["team"], r["opp"]))) for r in rows if r and r["opp"])
    f["game_stack"] = max(games.values()) if games else 0
    present = set(teams)
    opp_of = {r["team"]: r["opp"] for r in rows if r}
    stacked = [tm for tm, k in teams.items() if k >= 2]
    f["stack_bb"] = any(opp_of.get(tm) in present for tm in stacked)
    f["stack_nobb"] = bool(stacked) and not f["stack_bb"]
    known = [r for r in rows if r]
    f["opp_pairs"] = sum(1 for i in range(len(known)) for j in range(i + 1, len(known)) if known[i]["team"] == known[j]["opp"])
    r1 = rows[0] if rows else None
    late = [r for r in rows[4:6] if r]
    f["r1_mate_late"] = bool(r1) and any(r["team"] == r1["team"] for r in late)
    f["r1_opp_late"] = bool(r1) and any(r["team"] == r1["opp"] for r in late)
    sh = [share.get(p, 0) for p, _ in pk]
    chalk = [x >= 0.5 for x in sh]
    f["chalk_n"] = sum(chalk)
    f["chalk_early"] = len(chalk) == 6 and all(chalk[:3]) and sum(chalk[3:]) <= 1
    f["chalk_late"] = len(chalk) == 6 and sum(chalk[:3]) <= 1 and all(chalk[3:])
    f["late_contra"] = len(sh) == 6 and sh[4] < 0.25 and sh[5] < 0.25
    e = [r["etr"] for r in known if r["etr"] is not None]; m = [r["med"] for r in known if r["med"] is not None]
    f["tilt"] = sum(e) / sum(m) if len(e) == len(m) == len(pk) == 6 and sum(m) > 0 else None
    # post-hoc: ETR's board number above the straight ceiling line in its own median (the board's NBA_CEIL blend)
    full = [r for r in known if r["etr"] is not None and r["med"] is not None]
    f["resid"] = sum(r["etr"] - (LINE_A * r["med"] + LINE_B) for r in full) if len(full) == len(pk) == 6 else None
    f["shares"] = sh if len(sh) == 6 else None
    f["reach"], f["value"] = Counter(), Counter()
    for i, (p, a) in enumerate(pk):
        if a is None or (t["draft_id"], p) not in est:
            continue
        band = "1-2" if i < 2 else "3-4" if i < 4 else "5-6"
        d = a - est[(t["draft_id"], p)]
        if d >= 6:
            f["reach"][band] += 1
        elif d <= -6:
            f["value"][band] += 1
    f["top_team_stack"] = any(tm == top_team for tm in stacked)
    f["top_game_stack"] = f["game_stack"] >= 3 and games.most_common(1)[0][0] == top_game
    return f


FLAGS = [
    ("3+ guards", "STRUCTURAL", lambda f: f["g"] >= 3),
    ("1 or fewer guards", "STRUCTURAL", lambda f: f["g"] <= 1),
    ("3+ forwards", "STRUCTURAL", lambda f: f["f"] >= 3),
    ("2+ centers", "STRUCTURAL", lambda f: f["c"] >= 2),
    ("no center", "STRUCTURAL", lambda f: f["c"] == 0),
    ("team stack 2+", "STRUCTURAL", lambda f: f["team_stack"] >= 2),
    ("team stack 3+", "STRUCTURAL", lambda f: f["team_stack"] >= 3),
    ("game stack 3+", "STRUCTURAL", lambda f: f["game_stack"] >= 3),
    ("2+ team stack, no bring-back", "STRUCTURAL", lambda f: f["stack_nobb"]),
    ("2+ team stack with a bring-back", "STRUCTURAL", lambda f: f["stack_bb"]),
    ("1+ opposing pair (same game)", "STRUCTURAL", lambda f: f["opp_pairs"] >= 1),
    ("2+ opposing pairs", "STRUCTURAL", lambda f: f["opp_pairs"] >= 2),
    ("round-1 pick + a teammate in rounds 5-6", "STRUCTURAL", lambda f: f["r1_mate_late"]),
    ("round-1 pick + an opponent in rounds 5-6", "STRUCTURAL", lambda f: f["r1_opp_late"]),
    ("5+ of 6 chalk (drafted in half the pods+)", "STRUCTURAL", lambda f: f["chalk_n"] >= 5),
    ("2 or fewer chalk", "STRUCTURAL", lambda f: f["chalk_n"] <= 2),
    ("chalk early (R1-3 all), contrarian late (R4-6 <= 1)", "STRUCTURAL", lambda f: f["chalk_early"]),
    ("contrarian early (R1-3 <= 1), chalk late (R4-6 all)", "STRUCTURAL", lambda f: f["chalk_late"]),
    ("rounds 5-6 both under 25% drafted", "STRUCTURAL", lambda f: f["late_contra"]),
    ("ceiling-heavy (ETR tilt Q4)", "STRUCTURAL", ("q4", "tilt")),
    ("median-heavy (ETR tilt Q1)", "STRUCTURAL", ("q1", "tilt")),
    ("a reach in rounds 1-2 (estimated)", "STRUCTURAL", lambda f: f["reach"]["1-2"] >= 1),
    ("a reach in rounds 3-4 (estimated)", "STRUCTURAL", lambda f: f["reach"]["3-4"] >= 1),
    ("a reach in rounds 5-6 (estimated)", "STRUCTURAL", lambda f: f["reach"]["5-6"] >= 1),
    ("2+ reaches (estimated)", "STRUCTURAL", lambda f: sum(f["reach"].values()) >= 2),
    ("a value in rounds 1-2 (estimated)", "STRUCTURAL", lambda f: f["value"]["1-2"] >= 1),
    ("a value in rounds 3-4 (estimated)", "STRUCTURAL", lambda f: f["value"]["3-4"] >= 1),
    ("a value in rounds 5-6 (estimated)", "STRUCTURAL", lambda f: f["value"]["5-6"] >= 1),
    ("2+ values (estimated)", "STRUCTURAL", lambda f: sum(f["value"].values()) >= 2),
    ("stacked the night's top-scoring team", "OUTCOME", lambda f: f["top_team_stack"]),
    ("game stack 3+ from the night's top game", "OUTCOME", lambda f: f["top_game_stack"]),
]


POST_FLAGS = [   # post-hoc (after the pre-registered run showed the tilt is mostly mechanical): labelled as such
    ("ETR's ceiling above its own line, Q4 (post-hoc)", "STRUCTURAL", ("q4", "resid")),
    ("ETR's ceiling above its own line, Q1 (post-hoc)", "STRUCTURAL", ("q1", "resid")),
]


def count(Sx, flags, f, q, coh, mine):
    for name, kind, how in flags:
        if isinstance(how, tuple):
            lo, hi = q[how[1]]; v = f[how[1]]
            on = v is not None and hi is not None and (v >= hi if how[0] == "q4" else v <= lo)
        else:
            on = how(f)
        if on:
            Sx["flags"][name]["Field"] += 1
            for cn in coh:
                Sx["flags"][name][cn] += 1
            if mine:
                Sx["mine_flags"][name] += 1


def new_stats():
    return {"teams": 0, "flags": defaultdict(lambda: defaultdict(int)), "coh": defaultdict(int), "mine": 0, "mine_flags": defaultdict(int)}


def main():
    contests = [c for c in NC.load_contests() if int(c["entries"] or 0) >= S.MIN_ENTRIES]
    by_date = defaultdict(list)
    for c in contests:
        by_date[c["date"]].append(c)
    slate_stats, post_stats, round_share = {}, {}, {}
    for date in sorted(by_date):
        info = night_players(date)
        if not info:
            continue
        _, teams_by = NC.load_night(date)
        tt, gt = defaultdict(float), defaultdict(float)
        for r in info.values():
            if r["fp"] is not None and r["team"]:
                tt[r["team"]] += r["fp"]
                if r["opp"]:
                    gt[tuple(sorted((r["team"], r["opp"])))] += r["fp"]
        top_team = max(tt, key=tt.get) if tt else None
        top_game = max(gt, key=gt.get) if gt else None
        Sx, Px = new_stats(), new_stats()
        rs = {w: defaultdict(list) for w in ("Field", "Top 1%", "Ours")}      # post-hoc: drafted share by round
        for c in by_date[date]:
            ts = teams_by.get(c["contest_id"]) or []
            if len(ts) < S.MIN_ENTRIES:
                continue
            share, _ = NC.drafted(ts, int(c["pod_size"]))
            pods = defaultdict(list)
            for t in ts:
                pods[t["draft_id"]].append(t)
            est = {}
            for d, v in pods.items():
                allp = sorted(((a, p) for t in v for p, a in zip(t["picks"], t["adps"]) if p and a is not None))
                for i, (a, p) in enumerate(allp):
                    est[(d, p)] = i + 1
            feats = [features(t, info, share, est, top_team, top_game) for t in ts]
            q = {}
            for key in ("tilt", "resid"):
                xs = sorted(f[key] for f in feats if f[key] is not None)
                q[key] = (xs[int(0.25 * (len(xs) - 1))], xs[int(0.75 * (len(xs) - 1))]) if xs else (None, None)
            n = len(ts)
            for t, f in zip(ts, feats):
                coh = [name for name, fn in S.COHORTS if fn(int(t["place"]), n)]
                mine = t.get("username") == S.ME
                for X in (Sx, Px):
                    X["teams"] += 1
                    for cn in coh:
                        X["coh"][cn] += 1
                    X["mine"] += mine
                count(Sx, FLAGS, f, q, coh, mine)
                count(Px, POST_FLAGS, f, q, coh, mine)
                if f["shares"]:
                    for w, on in (("Field", True), ("Top 1%", "Top 1%" in coh), ("Ours", mine)):
                        if on:
                            for i, v in enumerate(f["shares"]):
                                rs[w][i].append(v)
        if Sx["teams"]:
            slate_stats[date] = Sx; post_stats[date] = Px; round_share[date] = rs
    S.FLAGS = FLAGS            # section 13's report, on these flags
    S.report(slate_stats)
    print("\n## Post-hoc (after the pre-registered run)\n")
    S.FLAGS = POST_FLAGS
    S.report(post_stats)
    print("\nChalk by round (post-hoc): mean drafted share of each round's pick, per-slate means ± SE; Top 1% − field k of n slates\n")
    print("| round | field | Top 1% | ours | Top 1% − field | slates Top 1% higher |\n|---|---|---|---|---|---|")
    for i in range(6):
        cell = {}
        for w in ("Field", "Top 1%", "Ours"):
            per = [st.mean(rs[w][i]) for rs in round_share.values() if rs[w][i]]
            cell[w] = per
        d = [st.mean(rs["Top 1%"][i]) - st.mean(rs["Field"][i]) for rs in round_share.values() if rs["Top 1%"][i] and rs["Field"][i]]
        se = lambda v: st.pstdev(v) / math.sqrt(len(v)) if len(v) > 1 else float("nan")
        print("| %d | %.1f%% | %.1f%% | %.1f%% | %+.1f ± %.1f pts | %d of %d |" % (
            i + 1, 100 * st.mean(cell["Field"]), 100 * st.mean(cell["Top 1%"]), 100 * st.mean(cell["Ours"]),
            100 * st.mean(d), 100 * se(d), sum(x > 0 for x in d), len(d)))


if __name__ == "__main__":
    main()
