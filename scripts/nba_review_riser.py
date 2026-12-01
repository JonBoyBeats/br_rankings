"""Follow-up 1 to the NBA review: the rising-player fix, backtested as pre-registered
(analysis/nba/review/review_2026-12-01/prereg_followups.md).

Signal: last 3 played games average 4+ more minutes than his usual (morning files as of 8:30am PT).
Fix: new = ours_am x (1 + 0.5 x (l3 - usual) / usual), capped at +25% (the rest of the way to the last 3);
the half dose moves a further quarter of the way. Graded on the recorded morning number vs ETR's final.

  python3 scripts/nba_review_riser.py
"""
import csv, glob, math, os, statistics as st, sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_returnee_study as R   # noqa: E402
import nba_contests as NC        # noqa: E402

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
MIRROR = os.path.join(ROOT, "..", "jonboybeats", "br-adp-mirror")
RISE, CAP, ME = 4.0, 0.25, "jonboybeats"


def f(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def l3_minutes(name, mins_by):
    m = mins_by.get(R.norm(name))
    played = [g for g in (m or {}).get("g", []) if len(g) > 1 and isinstance(g[1], (int, float)) and g[1] > 0][:3]
    return sum(g[1] for g in played) / 3 if len(played) == 3 else None


def spearman(xs, ys):
    def ranks(v):
        o = sorted(range(len(v)), key=lambda i: v[i]); r = [0] * len(v)
        for k, i in enumerate(o):
            r[i] = k
        return r
    if len(xs) < 3:
        return None
    rx, ry = ranks(xs), ranks(ys)
    mx, my = st.mean(rx), st.mean(ry)
    sxy = sum((a - mx) * (b - my) for a, b in zip(rx, ry)); sxx = sum((a - mx) ** 2 for a in rx); syy = sum((b - my) ** 2 for b in ry)
    return sxy / math.sqrt(sxx * syy) if sxx and syy else None


def main():
    rows = []
    for p in sorted(glob.glob(os.path.join(ROOT, "analysis", "nba", "daily", "*_main.csv"))):
        day = os.path.basename(p)[:10]
        rs = list(csv.DictReader(open(p)))
        if not any(r.get("ours_am") for r in rs):
            continue
        morning = R.snapshot(MIRROR, "nba_morning.json", day); minutes = R.snapshot(MIRROR, "nba_minutes.json", day)
        by, _, _ = R.index(morning) if morning else ({}, {}, {})
        mins_by = {R.norm(R.ALIASES.get(R.norm(x["name"]), x["name"])): x for x in (minutes or {}).get("players", [])}
        adp_rank = {r["player_id"]: i + 1 for i, r in enumerate(sorted([r for r in rs if f(r.get("adp_close"))], key=lambda r: f(r["adp_close"])))}
        night = []
        for r in rs:
            am, last = f(r.get("ours_am")), f(r.get("etr_last"))
            if am is None:
                continue
            m = by.get(R.norm(r["name"])); usual = (m or {}).get("min"); l3 = l3_minutes(r["name"], mins_by) if m else None
            fire = usual and l3 is not None and l3 - usual >= RISE
            lift = min(CAP, 0.5 * (l3 - usual) / usual) if fire else 0.0
            night.append({"day": day, "pid": r["player_id"], "name": r["name"], "am": am, "last": last, "lift": lift,
                          "full": am * (1 + lift), "half": am * (1 + lift / 2), "adp_rank": adp_rank.get(r["player_id"]),
                          "adp_am": f(r.get("adp_am")), "adp_close": f(r.get("adp_close")), "fire": bool(fire)})
        # the morning board's rank, recorded and fixed
        for key in ("am", "full"):
            for i, x in enumerate(sorted(night, key=lambda x: -x[key])):
                x["rank_" + key] = i + 1
        rows += night
    graded = [x for x in rows if x["last"] is not None]
    print("Rows: %d with our morning number and ETR's final, %d slates; fix fires on %d (%d slates)" % (
        len(graded), len({x["day"] for x in graded}), sum(x["fire"] for x in graded), len({x["day"] for x in graded if x["fire"]})))
    print()
    print("| band | rows (firing) | recorded MAE | fixed MAE | gain ± SE (slates) | slates better | bias recorded → fixed | half-dose gain |")
    print("|---|---|---|---|---|---|---|---|")
    for name, lim in (("Top 12 by ADP", 12), ("Top 36 by ADP", 36), ("Top 60 by ADP", 60), ("Full field", None)):
        xs = [x for x in graded if lim is None or (x["adp_rank"] and x["adp_rank"] <= lim)]
        by = defaultdict(list)
        for x in xs:
            by[x["day"]].append(x)
        gains, gh, better, nsl = [], [], 0, 0
        for d, v in by.items():
            g = st.mean(abs(x["am"] - x["last"]) for x in v) - st.mean(abs(x["full"] - x["last"]) for x in v)
            gains.append(g); gh.append(st.mean(abs(x["am"] - x["last"]) for x in v) - st.mean(abs(x["half"] - x["last"]) for x in v))
            if any(x["fire"] for x in v):
                nsl += 1; better += g > 0
        se = st.pstdev(gains) / math.sqrt(len(gains))
        print("| %s | %d (%d) | %.3f | %.3f | %+.3f ± %.3f | %d of %d (slates where it fired) | %+.2f → %+.2f | %+.3f |" % (
            name, len(xs), sum(x["fire"] for x in xs), st.mean(abs(x["am"] - x["last"]) for x in xs), st.mean(abs(x["full"] - x["last"]) for x in xs),
            st.mean(gains), se, better, nsl, st.mean(x["am"] - x["last"] for x in xs), st.mean(x["full"] - x["last"] for x in xs), st.mean(gh)))
    print()
    print("Half dose (post-hoc, dose check only):")
    for name, lim in (("Top 36 by ADP", 36), ("Top 60 by ADP", 60), ("Full field", None)):
        by = defaultdict(list)
        for x in graded:
            if lim is None or (x["adp_rank"] and x["adp_rank"] <= lim):
                by[x["day"]].append(x)
        gh = {d: st.mean(abs(x["am"] - x["last"]) for x in v) - st.mean(abs(x["half"] - x["last"]) for x in v) for d, v in by.items()}
        fired = [d for d, v in by.items() if any(x["fire"] for x in v)]
        print("  %s: gain %+.3f ± %.3f over %d slates; better on %d of %d slates where it fired" % (
            name, st.mean(gh.values()), st.pstdev(gh.values()) / math.sqrt(len(gh)), len(gh), sum(gh[d] > 0 for d in fired), len(fired)))
    fx = [x for x in graded if x["fire"]]
    print()
    print("Firing rows only: %d; error vs ETR's final recorded %.2f (bias %+.2f) → fixed %.2f (bias %+.2f); half dose %.2f (bias %+.2f)" % (
        len(fx), st.mean(abs(x["am"] - x["last"]) for x in fx), st.mean(x["am"] - x["last"] for x in fx),
        st.mean(abs(x["full"] - x["last"]) for x in fx), st.mean(x["full"] - x["last"] for x in fx),
        st.mean(abs(x["half"] - x["last"]) for x in fx), st.mean(x["half"] - x["last"] for x in fx)))
    # the CLV link
    top = [x for x in rows if x["adp_rank"] and x["adp_rank"] <= 60 and x["adp_am"] is not None and x["adp_close"] is not None]
    rho = spearman([x["lift"] * x["am"] for x in top], [x["adp_am"] - x["adp_close"] for x in top])
    fired = [x for x in top if x["fire"]]
    print()
    print("CLV link (top 60 by ADP, %d rows): Spearman(fix's raise, ADP drift morning → close) = %s" % (len(top), "%.3f" % rho if rho is not None else "n/a"))
    print("  ADP drift (morning − close; + = moved earlier): firing players %+.2f (%d), others %+.2f (%d)" % (
        st.mean(x["adp_am"] - x["adp_close"] for x in fired) if fired else 0, len(fired),
        st.mean(x["adp_am"] - x["adp_close"] for x in top if not x["fire"]), len(top) - len(fired)))
    # our drafted picks of firing players
    mine = []
    by_day = defaultdict(dict)
    for x in rows:
        by_day[x["day"]][x["pid"]] = x
    for d in sorted(by_day):
        _, teams = NC.load_night(d)
        for ts in teams.values():
            for t in ts:
                if t.get("username") != ME:
                    continue
                for p, a in zip(t["picks"], t["adps"]):
                    x = by_day[d].get(p)
                    if x and x["fire"] and a is not None:
                        mine.append((a, x["rank_am"], x["rank_full"], x["adp_close"]))
    if mine:
        print("  Our picks of firing players: %d; ADP at our pick %.1f; their rank on our recorded morning board %.1f, on the fixed board %.1f; closing ADP %.1f" % (
            len(mine), st.mean(m[0] for m in mine), st.mean(m[1] for m in mine), st.mean(m[2] for m in mine), st.mean(m[3] for m in mine if m[3] is not None)))


if __name__ == "__main__":
    main()
