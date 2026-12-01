"""NBA review, section 13: what separates top-10 teams from the top 1%, top 10% and the field (Underdog Battle Royale).

Conventions from battle-royale-research (the NFL work): cohorts by finish within each contest (Top 10, Top 1%, Top 2%,
Top 5%, Top 10%) against the full field as the permanent denominator; leverage = cohort rate / field rate - 1; the whole
gradient reported; per slate first, then pooled; the slate is the unit of replication (mean of per-slate leverage +- SE
over slates, and consistency = slates with positive Top-1% leverage / slates measured); n on every number; Top 10 is
colour only. Features are tagged STRUCTURAL (known at the draft: construction) or OUTCOME (who smashed), since the
former replicate and the latter mostly don't.

Each feature is a yes/no flag per team. A continuous one is flagged at its top quartile within the contest (Q4), and
its bottom quartile (Q1) is shown beside it, so both ends of the gradient are visible.

Data: every Underdog main-slate contest with 900+ entries in analysis/nba/contests, joined on player id to the night's
daily record (closing ADP, ETR's final, team, opponent, minutes, points, injury tag at lock).

  python3 scripts/nba_review_s13.py        -> printed tables (saved beside the review)
"""
import csv, glob, math, os, statistics as st, sys
from collections import Counter, defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_contests as NC   # noqa: E402

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
MIN_ENTRIES = 900
ME = "jonboybeats"
COHORTS = [("Top 10", lambda pl, n: pl <= 10), ("Top 1%", lambda pl, n: pl <= math.ceil(0.01 * n)),
           ("Top 2%", lambda pl, n: pl <= math.ceil(0.02 * n)), ("Top 5%", lambda pl, n: pl <= math.ceil(0.05 * n)),
           ("Top 10%", lambda pl, n: pl <= math.ceil(0.10 * n))]


def night_players(date):
    out = {}
    for f in glob.glob(os.path.join(ROOT, "analysis", "nba", "daily", date + "_*_main.csv")):
        for r in csv.DictReader(open(f)):
            num = lambda k: float(r[k]) if r.get(k) not in (None, "") else None
            out[r["player_id"]] = {"name": r["name"], "team": r["team"], "opp": r.get("opp") or "", "adp": num("adp_close"),
                                   "etr": num("etr_last"), "min": num("min"), "fp": num("actual"),
                                   "q": (r.get("injury") or "").lower().startswith(("q", "d"))}
    return out


def breakers(info, pod=6):
    """Players at or past the 90th percentile of their ADP round band that night (the contest scripts' definition)."""
    band = defaultdict(list)
    for p, r in info.items():
        if r["adp"] is not None and r["fp"] is not None:
            band[min(7, math.ceil(r["adp"] / pod))].append((r["fp"], p))
    out = set()
    for b, v in band.items():
        xs = sorted(x for x, _ in v)
        cut = xs[min(len(xs) - 1, int(0.9 * len(xs)))]
        out |= {p for x, p in v if x >= cut}
    return out


def team_features(t, info, share, core_count, pod_mean_adp, pod_mean_etr, brk, top3):
    pk = [p for p in t["picks"] if p]
    rows = [info.get(p) for p in pk]
    known = [r for r in rows if r]
    f = {}
    # STRUCTURAL
    f["chalk"] = st.mean(share.get(p, 0) for p in pk) if pk else 0
    f["core_dup"] = core_count[tuple(sorted(pk[:3]))]
    adps = [a for a in t["adps"] if a is not None]
    f["adp_sum_rel"] = sum(adps) - pod_mean_adp[t["draft_id"]] if adps else 0
    clv = [a - r["adp"] for a, r in zip(t["adps"], rows) if a is not None and r and r["adp"] is not None]
    f["clv"] = sum(clv) if clv else 0
    teams = Counter(r["team"] for r in known)
    f["team_stack"] = max(teams.values()) if teams else 0
    games = Counter(tuple(sorted((r["team"], r["opp"]))) for r in known if r["opp"])
    f["game_stack"] = max(games.values()) if games else 0
    f["games"] = len(games)
    etr = [r["etr"] for r in known if r["etr"] is not None]
    # only when ETR has every pick: a team with an unpriced pick would otherwise read low
    f["proj_rel"] = sum(etr) - pod_mean_etr[t["draft_id"]] if len(etr) == len(pk) == 6 and pod_mean_etr[t["draft_id"]] is not None else None
    f["q_count"] = sum(1 for r in known if r["q"])
    late = [r["etr"] for r, a in zip(rows, t["adps"]) if r and r["etr"] is not None and a is not None and a > 24]
    f["late_proj"] = sum(late) if late else None
    # OUTCOME
    f["dead"] = sum(1 for r in known if r["min"] is not None and r["min"] <= 0)
    f["breakers"] = sum(1 for p in pk if p in brk)
    f["top3"] = int(any(p in top3 for p in pk))
    return f


# flag definitions: (name, kind, how) ; how = ("q4"|"q1") on a continuous feature, or a function of the feature dict
FLAGS = [
    ("chalk Q4 (most-drafted six)", "STRUCTURAL", ("q4", "chalk")),
    ("chalk Q1 (least-drafted six)", "STRUCTURAL", ("q1", "chalk")),
    ("unique 3-man core (no other team has it)", "STRUCTURAL", lambda f: f["core_dup"] <= 1),
    ("ADP sum high (Q4: later picks by ADP, the draft slot)", "STRUCTURAL", ("q4", "adp_sum_rel")),
    ("ADP sum low (Q1)", "STRUCTURAL", ("q1", "adp_sum_rel")),
    ("CLV Q4 (took players before their ADP fell)", "STRUCTURAL", ("q4", "clv")),
    ("CLV Q1", "STRUCTURAL", ("q1", "clv")),
    ("ETR projection Q4 (vs pod)", "STRUCTURAL", ("q4", "proj_rel")),
    ("ETR projection Q1", "STRUCTURAL", ("q1", "proj_rel")),
    ("team stack 2+ (two teammates)", "STRUCTURAL", lambda f: f["team_stack"] >= 2),
    ("team stack 3+", "STRUCTURAL", lambda f: f["team_stack"] >= 3),
    ("game stack 3+ (three from one game)", "STRUCTURAL", lambda f: f["game_stack"] >= 3),
    ("spread across 5+ games", "STRUCTURAL", lambda f: f["games"] >= 5),
    ("1+ player tagged Q/D at lock", "STRUCTURAL", lambda f: f["q_count"] >= 1),
    ("late picks' projection Q4 (ADP 24+)", "STRUCTURAL", ("q4", "late_proj")),
    ("1+ dead player (0 minutes)", "OUTCOME", lambda f: f["dead"] >= 1),
    ("2+ breakers (90th pct of his ADP band)", "OUTCOME", lambda f: f["breakers"] >= 2),
    ("3+ breakers", "OUTCOME", lambda f: f["breakers"] >= 3),
    ("has a top-3 scorer of the night", "OUTCOME", lambda f: f["top3"] == 1),
]


def main():
    contests = [c for c in NC.load_contests() if int(c["entries"] or 0) >= MIN_ENTRIES]
    by_date = defaultdict(list)
    for c in contests:
        by_date[c["date"]].append(c)
    # per slate: per flag, counts in each cohort and the field; and ours
    slate_stats = {}
    for date in sorted(by_date):
        info = night_players(date)
        if not info:
            continue
        _, teams_by = NC.load_night(date)
        brk = breakers(info)
        fps = sorted(((r["fp"], p) for p, r in info.items() if r["fp"] is not None), reverse=True)
        top3 = {p for _, p in fps[:3]}
        S = {"teams": 0, "flags": defaultdict(lambda: defaultdict(int)), "coh": defaultdict(int), "mine": 0, "mine_flags": defaultdict(int)}
        for c in by_date[date]:
            ts = teams_by.get(c["contest_id"]) or []
            if len(ts) < MIN_ENTRIES:
                continue
            share, _ = NC.drafted(ts, 6)
            core_count = Counter(tuple(sorted([p for p in t["picks"] if p][:3])) for t in ts)
            pods = defaultdict(list)
            for t in ts:
                pods[t["draft_id"]].append(t)
            pm_adp = {d: st.mean(sum(a for a in t["adps"] if a is not None) for t in v) for d, v in pods.items()}
            def full_etr(t):
                e = [info[p]["etr"] for p in t["picks"] if p in info and info[p]["etr"] is not None]
                return sum(e) if len(e) == 6 else None
            pm_etr = {}
            for d, v in pods.items():
                xs = [full_etr(t) for t in v]
                pm_etr[d] = st.mean(xs) if xs and all(x is not None for x in xs) else None
            feats = [team_features(t, info, share, core_count, pm_adp, pm_etr, brk, top3) for t in ts]
            # quartile cuts within the contest
            q = {}
            for key in ("chalk", "adp_sum_rel", "clv", "proj_rel", "late_proj"):
                xs = sorted(f[key] for f in feats if f[key] is not None)
                q[key] = (xs[int(0.25 * (len(xs) - 1))], xs[int(0.75 * (len(xs) - 1))]) if xs else (None, None)
            n = len(ts)
            for t, f in zip(ts, feats):
                coh = [name for name, fn in COHORTS if fn(int(t["place"]), n)]
                flags = []
                for name, kind, how in FLAGS:
                    if isinstance(how, tuple):
                        lo, hi = q[how[1]]
                        v = f[how[1]]
                        on = v is not None and hi is not None and (v >= hi if how[0] == "q4" else v <= lo)
                    else:
                        on = how(f)
                    if on:
                        flags.append(name)
                S["teams"] += 1
                for cname in coh:
                    S["coh"][cname] += 1
                for fl in flags:
                    S["flags"][fl]["Field"] += 1
                    for cname in coh:
                        S["flags"][fl][cname] += 1
                if t.get("username") == ME:
                    S["mine"] += 1
                    for fl in flags:
                        S["mine_flags"][fl] += 1
        if S["teams"]:
            slate_stats[date] = S
    report(slate_stats)


def report(slates):
    n_sl = len(slates)
    tot_teams = sum(s["teams"] for s in slates.values())
    tot_coh = {c: sum(s["coh"][c] for s in slates.values()) for c, _ in COHORTS}
    mine = sum(s["mine"] for s in slates.values())
    print("Section 13 data: %d slates, %d teams in %d+ entry contests; cohorts pooled: %s; our teams %d" % (
        n_sl, tot_teams, MIN_ENTRIES, ", ".join("%s %d" % (c, tot_coh[c]) for c, _ in COHORTS), mine))
    print()
    rows = []
    for name, kind, _ in FLAGS:
        field_rate = sum(s["flags"][name]["Field"] for s in slates.values()) / tot_teams
        grad = []
        for c, _ in COHORTS:
            k = sum(s["flags"][name][c] for s in slates.values())
            rate = k / tot_coh[c] if tot_coh[c] else 0
            grad.append((c, rate / field_rate - 1 if field_rate else 0, k))
        # per slate Top-1% leverage, the cluster: mean +- SE and consistency
        per = []
        for s in slates.values():
            fr = s["flags"][name]["Field"] / s["teams"]
            if fr > 0 and s["coh"]["Top 1%"]:
                per.append((s["flags"][name]["Top 1%"] / s["coh"]["Top 1%"]) / fr - 1)
        mean = st.mean(per) if per else 0
        se = st.pstdev(per) / math.sqrt(len(per)) if len(per) > 1 else float("nan")
        pos = sum(1 for v in per if v > 0)
        mine_rate = sum(s["mine_flags"][name] for s in slates.values()) / mine if mine else None
        rows.append((name, kind, field_rate, grad, mean, se, pos, len(per), mine_rate))
    print("| feature | kind | field rate | Top 10 (colour) | Top 1% | Top 2% | Top 5% | Top 10% | Top-1% per slate (mean ± SE) | slates + | ours |")
    print("|---|---|---|---|---|---|---|---|---|---|---|")
    order = sorted(rows, key=lambda r: (r[1] != "STRUCTURAL", -abs(r[4]) * (r[6] / max(1, r[7]) if r[4] > 0 else 1 - r[6] / max(1, r[7]))))
    for name, kind, fr, grad, mean, se, pos, nper, mr in order:
        g = " | ".join("%+.0f%% (%d)" % (100 * lev, k) for _, lev, k in grad)
        print("| %s | %s | %.1f%% | %s | %+.0f%% ± %.0f%% | %d of %d | %s |" % (
            name, kind, 100 * fr, g, 100 * mean, 100 * se, pos, nper, "%.0f%%" % (100 * mr) if mr is not None else ""))


if __name__ == "__main__":
    main()
