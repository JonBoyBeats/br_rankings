"""NBA review, section 1: the morning projection against ETR's final, in Battle Royale bands.

Rows: every main-slate player-night in analysis/nba/daily with our morning number (ours_am: the board's number at the
morning record) and ETR's final (etr_last). Bands by the slate's rank: top 12 / 36 / 60 by closing ADP, and by our
morning number, plus all. Each cell: MAE (mean of per-slate MAEs ± SE over slates), bias, slates. The ruler is ETR's
own first upload of the day (etr_first) against its final: how far ETR itself moves. k of n = slates where ours is
closer to ETR's final than ETR's first upload was.

  python3 scripts/nba_review_s1.py [--mirror ../jonboybeats/br-adp-mirror]
"""
import argparse, csv, glob, math, os, statistics as st, sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_returnee_study as R   # noqa: E402  (its morning snapshots and returned-teammate test)

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")


def f(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def load(mirror):
    rows = []
    files = sorted(glob.glob(os.path.join(ROOT, "analysis", "nba", "daily", "*_main.csv")))
    etr_days = [os.path.basename(p)[:10] for p in files if any(r.get("etr_last") for r in csv.DictReader(open(p)))]
    for p in files:
        day = os.path.basename(p)[:10]
        rs = [r for r in csv.DictReader(open(p))]
        if not any(r.get("ours_am") for r in rs):
            continue
        prev = [d for d in etr_days if d < day]
        gap = (R.date_num(day) - R.date_num(prev[-1])) if prev else None
        morning = R.snapshot(mirror, "nba_morning.json", day)
        minutes = R.snapshot(mirror, "nba_minutes.json", day)
        by, core, team = R.index(morning) if morning else ({}, {}, {})
        mins_by = {R.norm(R.ALIASES.get(R.norm(x["name"]), x["name"])): x for x in (minutes or {}).get("players", [])}
        tonight = {R.norm(r["name"]): r for r in rs}
        adp_rank = {r["player_id"]: i + 1 for i, r in enumerate(sorted([r for r in rs if f(r.get("adp_close"))], key=lambda r: f(r["adp_close"])))}
        our_rank = {r["player_id"]: i + 1 for i, r in enumerate(sorted([r for r in rs if f(r.get("ours_am"))], key=lambda r: -f(r["ours_am"])))}
        for r in rs:
            am, last, first = f(r.get("ours_am")), f(r.get("etr_last")), f(r.get("etr_first"))
            if am is None or last is None:
                continue
            k = R.norm(r["name"]); m = by.get(k)
            ret = False
            if m:
                for x in team.get(m["team"], []):
                    if x is m:
                        continue
                    tr = tonight.get(R.norm(x["name"])); mr = R.missed_recent(x, mins_by)
                    if tr and f(tr.get("min")) and mr is not None and mr >= 2:
                        ret = True; break
            um = f(r.get("usual_min")) or (m or {}).get("min")
            rows.append({"day": day, "am": am, "last": last, "first": first, "adp_rank": adp_rank.get(r["player_id"]),
                         "our_rank": our_rank.get(r["player_id"]), "pos": (m or {}).get("pos") or r.get("pos") or "",
                         "usual": um, "gap": gap, "ret": ret, "q": (r.get("injury_am") or "").lower().startswith("q")})
    return rows


def cell(rows, a="am"):
    """mean of per-slate MAE ± SE (slates), mean bias, slates, and k of n slates where ours beats the ruler."""
    by = defaultdict(list)
    for x in rows:
        by[x["day"]].append(x)
    maes, biases, wins, n = [], [], 0, 0
    for d, xs in by.items():
        maes.append(st.mean(abs(x[a] - x["last"]) for x in xs))
        biases.append(st.mean(x[a] - x["last"] for x in xs))
        fs = [x for x in xs if x["first"] is not None]
        if fs:
            n += 1
            wins += st.mean(abs(x[a] - x["last"]) for x in fs) < st.mean(abs(x["first"] - x["last"]) for x in fs)
    if not maes:
        return "", ""
    se = st.pstdev(maes) / math.sqrt(len(maes)) if len(maes) > 1 else 0
    return ("%.2f ± %.2f (%d)" % (st.mean(maes), se, len(maes)), "%+.2f" % st.mean(biases), "%d of %d" % (wins, n), len(rows))


def ruler(rows):
    xs = [x for x in rows if x["first"] is not None]
    by = defaultdict(list)
    for x in xs:
        by[x["day"]].append(abs(x["first"] - x["last"]))
    m = [st.mean(v) for v in by.values()]
    return "%.2f ± %.2f (%d)" % (st.mean(m), st.pstdev(m) / math.sqrt(len(m)) if len(m) > 1 else 0, len(m)) if m else ""


def main(mirror):
    rows = load(mirror)
    print("Section 1 data: %d player-nights with our morning number and ETR's final, %d slates (%s to %s)" % (
        len(rows), len({x["day"] for x in rows}), min(x["day"] for x in rows), max(x["day"] for x in rows)))
    print()
    print("| band | rows | ours MAE vs ETR final | bias | ruler: ETR first vs final | ours closer than ETR's first |")
    print("|---|---|---|---|---|---|")
    bands = [("Top 12 by ADP", lambda x: x["adp_rank"] and x["adp_rank"] <= 12), ("Top 36 by ADP", lambda x: x["adp_rank"] and x["adp_rank"] <= 36),
             ("Top 60 by ADP", lambda x: x["adp_rank"] and x["adp_rank"] <= 60), ("Top 12 by our Proj", lambda x: x["our_rank"] and x["our_rank"] <= 12),
             ("Top 36 by our Proj", lambda x: x["our_rank"] and x["our_rank"] <= 36), ("Top 60 by our Proj", lambda x: x["our_rank"] and x["our_rank"] <= 60),
             ("Full field", lambda x: True)]
    for name, fn in bands:
        xs = [x for x in rows if fn(x)]
        c = cell(xs)
        print("| %s | %d | %s | %s | %s | %s |" % (name, c[3], c[0], c[1], ruler(xs), c[2]))
    print()
    print("Within the top 36 by ADP:")
    print()
    print("| situation | rows | ours MAE vs ETR final | bias | ruler | ours closer |")
    print("|---|---|---|---|---|---|")
    top = [x for x in rows if x["adp_rank"] and x["adp_rank"] <= 36]
    sits = [("Guards", lambda x: x["pos"] == "G"), ("Forwards", lambda x: x["pos"] == "F"), ("Centers", lambda x: x["pos"] == "C"),
            ("Usual minutes 30+", lambda x: x["usual"] and x["usual"] >= 30), ("Usual minutes 24-30", lambda x: x["usual"] and 24 <= x["usual"] < 30),
            ("Usual minutes under 24", lambda x: x["usual"] and x["usual"] < 24),
            ("A teammate back (missed 2+ of last 4)", lambda x: x["ret"]), ("No teammate back", lambda x: not x["ret"]),
            ("Tagged Q in the morning", lambda x: x["q"]),
            ("Day after an ETR night (gap 1)", lambda x: x["gap"] == 1), ("ETR gap 2+ days (stale history)", lambda x: x["gap"] and x["gap"] >= 2)]
    for name, fn in sits:
        xs = [x for x in top if fn(x)]
        if not xs:
            continue
        c = cell(xs)
        print("| %s | %d | %s | %s | %s | %s |" % (name, c[3], c[0], c[1], ruler(xs), c[2]))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--mirror", default=os.path.join(ROOT, "..", "jonboybeats", "br-adp-mirror"))
    main(ap.parse_args().mirror)
