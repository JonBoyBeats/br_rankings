"""The five lineup traits from NBA review section 13, per main slate: our share, the field's and the Top 1%'s
(follow-ups 2 and 3, pre-registered in analysis/nba/review/review_2026-12-01/prereg_followups.md).

  (a) ETR's final projection in the top quartile of the pod
  (b) CLV top quartile and bottom quartile (picked before / after his ADP fell)
  (c) the least-drafted six (chalk Q1)
  (d) a unique 3-man core (no other team in the contest has it)
  (e) a 3+ team stack
  and section 9's three avoids (operator 2026-12-01): no center, a 2+ team stack with no bring-back, the round-1 pick with
  his opponent in rounds 5-6 (scripts/nba_review_s9.py's definitions), with the count of our lineups breaking each
Contests with 900+ entries, section 13's definitions (scripts/nba_review_s13.py). Also, for follow-up 3, our lineups in
chalk Q1 against our others: finish percentile, top-1% rate and dollars per entry.

  python3 scripts/nba_lineup_traits.py   -> analysis/nba/report/lineup_traits.csv and .md (the nightly workflow runs it)
"""
import csv, math, os, statistics as st, sys
from collections import Counter, defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_contests as NC        # noqa: E402
import nba_review_s13 as S       # noqa: E402
import nba_review_s9 as S9       # noqa: E402  section 9's three avoids (its feature definitions)

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "analysis", "nba", "report", "lineup_traits")
TRAITS = ["etr_q4", "clv_q4", "clv_q1", "chalk_q1", "unique_core", "stack3", "no_center", "stack_nobb", "r1_opp_late"]
LABEL = {"etr_q4": "ETR's final top quartile", "clv_q4": "CLV top quartile", "clv_q1": "CLV bottom quartile",
         "chalk_q1": "least-drafted six", "unique_core": "unique 3-man core", "stack3": "3+ team stack",
         "no_center": "no center (avoid)", "stack_nobb": "2+ team stack, no bring-back (avoid)",
         "r1_opp_late": "R1 pick's opponent in rounds 5-6 (avoid)"}


def slate_rows(date):
    info = S.night_players(date)
    if not info:
        return None
    info9 = S9.night_players(date)            # with positions (section 9)
    contests = [c for c in NC.load_contests() if c["date"] == date and int(c["entries"] or 0) >= S.MIN_ENTRIES]
    if not contests:
        return None
    _, teams_by = NC.load_night(date)
    brk = S.breakers(info)
    fps = sorted(((r["fp"], p) for p, r in info.items() if r["fp"] is not None), reverse=True)
    top3 = {p for _, p in fps[:3]}
    out = []      # one row per team: contest, place, n, mine, payout, traits
    for c in contests:
        ts = teams_by.get(c["contest_id"]) or []
        if len(ts) < S.MIN_ENTRIES:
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
        feats = [S.team_features(t, info, share, core_count, pm_adp, pm_etr, brk, top3) for t in ts]
        q = {}
        for key in ("chalk", "clv", "proj_rel"):
            xs = sorted(f[key] for f in feats if f[key] is not None)
            q[key] = (xs[int(0.25 * (len(xs) - 1))], xs[int(0.75 * (len(xs) - 1))]) if xs else (None, None)
        n = len(ts)
        for t, f in zip(ts, feats):
            tr = {"etr_q4": f["proj_rel"] is not None and q["proj_rel"][1] is not None and f["proj_rel"] >= q["proj_rel"][1],
                  "clv_q4": f["clv"] >= q["clv"][1], "clv_q1": f["clv"] <= q["clv"][0], "chalk_q1": f["chalk"] <= q["chalk"][0],
                  "unique_core": f["core_dup"] <= 1, "stack3": f["team_stack"] >= 3}
            f9 = S9.features(t, info9, share, {}, None, None)
            tr.update({"no_center": f9["c"] == 0, "stack_nobb": f9["stack_nobb"], "r1_opp_late": f9["r1_opp_late"]})
            out.append({"etr_on": q["proj_rel"][1] is not None, "contest": c["contest_id"], "place": int(t["place"]), "n": n, "mine": t.get("username") == S.ME,
                        "payout": float(t.get("payout") or 0), "top1": int(t["place"]) <= math.ceil(0.01 * n), **tr})
    return out


def main():
    dates = sorted({c["date"] for c in NC.load_contests()})
    series, leak = [], []
    for d in dates:
        rows = slate_rows(d)
        if not rows:
            continue
        mine = [r for r in rows if r["mine"]]; top = [r for r in rows if r["top1"]]
        rec = {"date": d, "teams": len(rows), "ours": len(mine), "top1": len(top)}
        for t in TRAITS:
            if t == "etr_q4" and not any(r["etr_on"] for r in rows):     # no ETR file that night: blank, not 0
                rec.update({"field_" + t: "", "top1_" + t: "", "ours_" + t: ""})
                continue
            rec["field_" + t] = round(sum(r[t] for r in rows) / len(rows), 4)
            rec["top1_" + t] = round(sum(r[t] for r in top) / len(top), 4) if top else ""
            rec["ours_" + t] = round(sum(r[t] for r in mine) / len(mine), 4) if mine else ""
            rec["n_ours_" + t] = sum(r[t] for r in mine)                 # our lineups with it (for the avoids: breaking it)
        series.append(rec)
        # follow-up 3: our chalk-Q1 lineups against our others
        q1 = [r for r in mine if r["chalk_q1"]]; oth = [r for r in mine if not r["chalk_q1"]]
        if q1 and oth:
            fin = lambda xs: st.mean((r["place"] - 1) / max(1, r["n"] - 1) for r in xs)
            t1 = lambda xs: sum(r["top1"] for r in xs) / len(xs)
            dol = lambda xs: st.mean(r["payout"] for r in xs)
            leak.append({"date": d, "n_q1": len(q1), "n_other": len(oth), "share_q1": len(q1) / len(mine),
                         "fin_q1": fin(q1), "fin_other": fin(oth), "t1_q1": t1(q1), "t1_other": t1(oth),
                         "usd_q1": dol(q1), "usd_other": dol(oth)})
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    cols = ["date", "teams", "ours", "top1"] + [p + t for t in TRAITS for p in ("ours_", "field_", "top1_", "n_ours_")]
    with open(OUT + ".csv", "w", newline="") as fh:
        w = csv.DictWriter(fh, cols); w.writeheader(); w.writerows(series)
    L = ["# Lineup traits, nightly (NBA review section 13's five)", "",
         "Our share, the field's and the Top 1%'s, per main slate (contests with 900+ entries). From scripts/nba_lineup_traits.py.", "",
         "## Season", "", "| trait | ours | field | Top 1% | slates ours above field | slates | our lineups with it |", "|---|---|---|---|---|---|---|"]
    for t in TRAITS:
        o = [r["ours_" + t] for r in series if r["ours_" + t] != ""]
        fr = [r["field_" + t] for r in series if r["ours_" + t] != ""]
        tp = [r["top1_" + t] for r in series if r["ours_" + t] != "" and r["top1_" + t] != ""]
        above = sum(1 for r in series if r["ours_" + t] != "" and r["ours_" + t] > r["field_" + t])
        L.append("| %s | %.1f%% | %.1f%% | %.1f%% | %d | %d | %d of %d |" % (LABEL[t], 100 * st.mean(o), 100 * st.mean(fr), 100 * st.mean(tp), above, len(o),
                 sum(r["n_ours_" + t] for r in series if r["ours_" + t] != ""), sum(r["ours"] for r in series if r["ours_" + t] != "")))
    L += ["", "## By slate (ours / field / Top 1%)", "", "| date | ours | " + " | ".join(LABEL[t] for t in TRAITS) + " |", "|---|---|" + "---|" * len(TRAITS)]
    for r in series:
        L.append("| %s | %d | %s |" % (r["date"], r["ours"], " | ".join(
            ("%.0f / %.0f / %.0f" % tuple(100 * (x if x != "" else 0) for x in (r["ours_" + t], r["field_" + t], r["top1_" + t]))) if r["ours_" + t] != "" else "–" for t in TRAITS)))
    open(OUT + ".md", "w").write("\n".join(L) + "\n")
    print("\n".join(L[:14]))
    # follow-up 3's leak and counterfactual mix
    if leak:
        diff_fin = [x["fin_q1"] - x["fin_other"] for x in leak]
        diff_t1 = [x["t1_q1"] - x["t1_other"] for x in leak]
        diff_usd = [x["usd_q1"] - x["usd_other"] for x in leak]
        se = lambda v: st.pstdev(v) / math.sqrt(len(v)) if len(v) > 1 else float("nan")
        print()
        print("Follow-up 3: our least-drafted-six lineups against our others, %d slates (%d vs %d lineups)" % (
            len(leak), sum(x["n_q1"] for x in leak), sum(x["n_other"] for x in leak)))
        print("  finish percentile (lower is better): Q1 − others %+.3f ± %.3f; Q1 worse on %d of %d slates" % (
            st.mean(diff_fin), se(diff_fin), sum(1 for v in diff_fin if v > 0), len(diff_fin)))
        kn = lambda v: "Q1 higher on %d, lower on %d, tied on %d of %d slates" % (
            sum(1 for x in v if x > 0), sum(1 for x in v if x < 0), sum(1 for x in v if x == 0), len(v))
        print("  top-1%% rate: Q1 − others %+.4f ± %.4f; %s (pooled Q1 %.2f%%, others %.2f%%)" % (
            st.mean(diff_t1), se(diff_t1), kn(diff_t1),
            100 * sum(x["t1_q1"] * x["n_q1"] for x in leak) / sum(x["n_q1"] for x in leak),
            100 * sum(x["t1_other"] * x["n_other"] for x in leak) / sum(x["n_other"] for x in leak)))
        print("  dollars per entry: Q1 − others %+.2f ± %.2f; %s" % (st.mean(diff_usd), se(diff_usd), kn(diff_usd)))
        # counterfactual: our Q1 share at the field's 25%
        cf_t1, cf_usd, act_t1, act_usd, n_all = 0, 0, 0, 0, 0
        for x in leak:
            n = x["n_q1"] + x["n_other"]; s = x["share_q1"]; tgt = 0.25
            act_t1 += n * (s * x["t1_q1"] + (1 - s) * x["t1_other"]); cf_t1 += n * (tgt * x["t1_q1"] + (1 - tgt) * x["t1_other"])
            act_usd += n * (s * x["usd_q1"] + (1 - s) * x["usd_other"]); cf_usd += n * (tgt * x["usd_q1"] + (1 - tgt) * x["usd_other"])
            n_all += n
        print("  counterfactual mix (our Q1 share %.0f%% → 25%%, re-weighting our own lineups): top-1%% rate %.2f%% → %.2f%%; dollars per entry %.2f → %.2f; over %d lineups %+.0f dollars" % (
            100 * sum(x["n_q1"] for x in leak) / n_all, 100 * act_t1 / n_all, 100 * cf_t1 / n_all, act_usd / n_all, cf_usd / n_all, n_all, cf_usd - act_usd))


if __name__ == "__main__":
    main()
