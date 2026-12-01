"""The returning-teammate study for the morning Proj (pre-registered: analysis/nba/report/returnee_study_prereg.md).

Replays the board's morning number (index.html nbaValues before ETR's file) on every main slate from what was on file
that morning: the mirror's nba_morning.json / nba_minutes.json as of 8:30am PT (its git history), and an ETR history of
each earlier main slate's ETR final (etr_last in analysis/nba/daily). Checks the replica against the recorded Lock AM
number, then grades the pre-registered candidates against ETR's final and the actual points.

  python3 scripts/nba_returnee_study.py [--mirror ../jonboybeats/br-adp-mirror]
Writes analysis/nba/report/returnee_study.md.
"""
import argparse, csv, glob, json, os, random, re, subprocess, statistics as st
from collections import defaultdict

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
DAILY = os.path.join(ROOT, "analysis", "nba", "daily")
OUT = os.path.join(ROOT, "analysis", "nba", "report", "returnee_study.md")

# the board's constants (index.html)
NBA_OUT_BUMP = [[16.1, 3.6, 2.3], [23.9, 3.2, 1.4], [30.4, 2.7, 1.1], [float("inf"), 1.9, 0.8]]
NBA_OUT_REF, NBA_WO_TAU2, NBA_CEIL = 34, 12, (1.045, 7.31)
NBA_ETR_PRIOR_DAYS, NBA_RECENT_MIN_SHARE, NBA_BOX_TO_ETR, NBA_FRESH_OUT = 3, 0.5, (1.103, -6.91), 1.5
NBA_AVG_GAMES, NBA_AVG_GAMES_NEW, PROJ_CEILING_WEIGHT = 10, 3, 0.75
ALIASES = {"miles mcbride": "deuce mcbride", "herbert jones": "herb jones", "moritz wagner": "moe wagner",
           "luguentz dort": "lu dort", "cameron johnson": "cam johnson"}


def norm(s):
    s = str(s or "").lower()
    s = re.sub(r"[‘’'`.]", "", s); s = re.sub(r"[-‐-―]", " ", s)
    s = re.sub(r"\b(jr|sr|ii|iii|iv|v)\b", " ", s); s = re.sub(r"[^a-z0-9 ]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def blend(median, ceiling):
    return median if ceiling is None else (1 - PROJ_CEILING_WEIGHT) * median + PROJ_CEILING_WEIGHT * ceiling


def box_blend(fp):
    return blend(fp, NBA_CEIL[0] * fp + NBA_CEIL[1])


def snapshot(mirror, path, day, cache={}):
    """The mirror's file as of 8:30am PT on `day` (16:30 UTC)."""
    key = (path, day)
    if key not in cache:
        h = subprocess.run(["git", "-C", mirror, "rev-list", "-1", "--before=%sT16:30:00Z" % day, "HEAD", "--", path],
                           capture_output=True, text=True).stdout.strip()
        cache[key] = json.loads(subprocess.run(["git", "-C", mirror, "show", "%s:%s" % (h, path)], capture_output=True, text=True).stdout) if h else None
    return cache[key]


def index(doc):
    by, core, team = {}, defaultdict(list), defaultdict(list)
    for r in (doc or {}).get("players", []):
        k = norm(r["name"]); r = dict(r, name=ALIASES.get(k, r["name"])); k = norm(r["name"])
        by[k] = r
        if r.get("team"):
            team[r["team"]].append(r)
            if r.get("core"):
                core[r["team"]].append(r)
    return by, core, team


def bump(p, x):
    i = 0
    while p["min"] >= NBA_OUT_BUMP[i][0]:
        i += 1
    b = (NBA_OUT_BUMP[i][1] if p.get("pos") and p.get("pos") == x.get("pos") else NBA_OUT_BUMP[i][2]) * max(0, x.get("fp") or 0) / NBA_OUT_REF
    s = (p.get("wo") or {}).get(x.get("id"))
    if not s:
        return b
    w = NBA_WO_TAU2 / (NBA_WO_TAU2 + s[1])
    return w * s[0] + (1 - w) * b


def box_scale(history, by):
    xs, ys = [], []
    for d in history:
        for k, v in history[d].items():
            r = by.get(k)
            if r and r.get("min", 0) >= 15 and (r.get("fp") or 0) > 0 and v[0] is not None:
                xs.append(r["fp"]); ys.append(v[0])
    if len(xs) < 40:
        return NBA_BOX_TO_ETR
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    sxx = sum((x - mx) ** 2 for x in xs); sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    a = sxy / sxx if sxx > 0 else 1
    return (a, my - a * mx)


def recent_fp(r, mins_by):
    m = mins_by.get(norm(r["name"]))
    played = [g for g in (m or {}).get("g", []) if len(g) > 1 and isinstance(g[1], (int, float)) and g[1] > 0][:3]
    if len(played) < 3 or not (r.get("min", 0) > 0):
        return r["fp"]
    l3 = sum(g[1] for g in played) / 3
    mins = r["min"] + NBA_RECENT_MIN_SHARE * (l3 - r["min"])
    return r["fp"] * mins / r["min"]


def missed_recent(x, mins_by, n=4):
    """How many of his team's last n games he missed (morning minutes file, newest first)."""
    m = mins_by.get(norm(x["name"]))
    if not m:
        return None
    g = m.get("g", [])[:n]
    return sum(1 for e in g if len(e) < 2 or not isinstance(e[1], (int, float)) or e[1] <= 0)


def wider_core(team_rows):
    """Candidate iii: top four by minutes (the morning file's core), or top three on the team in usage, or 24+ minutes."""
    rows = [r for r in team_rows if (r.get("games") or 0) > 0]
    top_u = {id(r) for r in sorted(rows, key=lambda r: -(r.get("upm") or 0))[:3]}
    return [r for r in rows if r.get("core") or id(r) in top_u or (r.get("min") or 0) >= 24]


def value(day, key, r, ctx, cand):
    """The board's morning number for one player, with candidate tweaks (cand: set of 'i'..'iv')."""
    by, core, team, history, mins_by, outs, scale = ctx["by"], ctx["core"], ctx["team"], ctx["history"], ctx["mins"], ctx["outs"], ctx["scale"]
    mates_core = (wider_core(team[r["team"]]) if "iii" in cand else core[r["team"]]) if r else []
    days = sorted([d for d in history if key in history[d]], reverse=True)
    days = days[:NBA_AVG_GAMES_NEW if r and not r.get("crowd") else NBA_AVG_GAMES]
    avg = None
    if days:
        def missing(d):
            return [x for x in mates_core if x is not r and norm(x["name"]) not in history[d]]
        use = days
        if "i" in cand and r:
            clean = [d for d in days if not missing(d)]
            if len(clean) >= 3:
                use = clean
        vals = []
        for d in use:
            v = history[d][key][1]
            if r:
                for x in missing(d):
                    v -= shift(key, x, r, history) if "ii" in cand else bump(r, x)
            vals.append(v)
        avg = (sum(vals) / len(vals), len(use), use)
    if not avg and not r:
        return None
    if not r:
        return avg[0]
    bw = 1 if not avg else NBA_ETR_PRIOR_DAYS / (avg[1] + NBA_ETR_PRIOR_DAYS)
    if "iv" in cand and avg and (date_num(day) - date_num(avg[2][0])) >= 4:
        bw = min(1, 2 * bw)
    fp = recent_fp(r, mins_by)
    box = box_blend(max(0, scale[0] * fp + scale[1]))
    base = (1 - bw) * (avg[0] if avg else 0) + bw * box
    mt = (r.get("mtch") or {}).get(day)
    if mt and mt[0]:
        base += box_blend(max(0, scale[0] * (fp + mt[0]) + scale[1])) - box
    mates = list(mates_core)
    for k2 in outs:
        x = by.get(k2)
        if x and x.get("team") == r["team"] and (x.get("games") or 0) > 0 and x not in mates:
            mates.append(x)
    add = 0
    for x in mates:
        if x is r:
            continue
        b = bump(r, x); seen = bw * ((r.get("out") or {}).get(x.get("id"), 0)); is_out = norm(x["name"]) in outs
        fresh = False
        if is_out and b > 0:
            n = days_out(x, core, history, day)
            fresh = n is not None and n <= 1
        d = b * (NBA_FRESH_OUT if fresh else 1) * (1 - seen) if is_out else -b * seen
        if abs(d) >= 0.05:
            add += d
    return base + add


def shift(key, x, r, history):
    """Candidate ii: his own ETR number with the teammate out minus with him in, shrunk to the table."""
    kx = norm(x["name"])
    out_v = [history[d][key][1] for d in history if key in history[d] and kx not in history[d]]
    in_v = [history[d][key][1] for d in history if key in history[d] and kx in history[d]]
    b = bump(r, x)
    if not out_v or not in_v:
        return b
    h = len(out_v) * len(in_v) / (len(out_v) + len(in_v))
    w = h / (h + 3)
    return w * (sum(out_v) / len(out_v) - sum(in_v) / len(in_v)) + (1 - w) * b


def days_out(x, core, history, day):
    kx = norm(x["name"]); n = 0
    ds = sorted([d for d in history if d < day], reverse=True)
    if not ds:
        return None
    for d in ds:
        if kx in history[d]:
            break
        if any(c is not x and norm(c["name"]) in history[d] for c in core[x.get("team")]):
            n += 1
    return n


def date_num(d):
    import datetime
    return datetime.date.fromisoformat(d).toordinal()


def boot_ci(pairs_by_night, reps=2000, seed=7):
    """Night-clustered bootstrap of the mean improvement (baseline error - candidate error)."""
    nights = [v for v in pairs_by_night.values() if v]
    rnd = random.Random(seed); out = []
    for _ in range(reps):
        s = [rnd.choice(nights) for _ in nights]
        allv = [x for n in s for x in n]
        out.append(sum(allv) / len(allv))
    out.sort()
    return out[int(0.05 * reps)], out[int(0.95 * reps)]


def main(mirror):
    files = sorted(glob.glob(os.path.join(DAILY, "*_main.csv")))
    nights = []
    for f in files:
        day = os.path.basename(f)[:10]
        rows = list(csv.DictReader(open(f)))
        nights.append((day, rows))
    CANDS = {"baseline": set(), "i": {"i"}, "ii": {"ii"}, "iii": {"iii"}, "iv": {"iv"}, "v (i+iii)": {"i", "iii"}, "vi (ii+iii)": {"ii", "iii"}}
    res = []           # (day, key, name, team, returned info, ours_am, etr_last, actual, {cand: value})
    history = {}
    for day, rows in nights:
        morning = snapshot(mirror, "nba_morning.json", day)
        minutes = snapshot(mirror, "nba_minutes.json", day)
        if morning and history:
            by, core, team = index(morning)
            mins_by = {norm(ALIASES.get(norm(p["name"]), p["name"])): p for p in (minutes or {}).get("players", [])}
            outs = {norm(r["name"]) for r in rows if (r.get("injury_am") or "").lower().startswith("o")}
            ctx = {"by": by, "core": core, "team": team, "history": history, "mins": mins_by, "outs": outs, "scale": box_scale(history, by)}
            tonight = {norm(r["name"]): r for r in rows}
            for row in rows:
                k = norm(row["name"]); r = by.get(k)
                if not row.get("etr_last") or not r or (r.get("min") or 0) < 12 or k in outs:
                    continue
                vals = {c: value(day, k, r, ctx, cs) for c, cs in CANDS.items()}
                # returned teammates: played tonight after missing 2+ of the team's previous 4
                ret = []
                for x in team[r["team"]]:
                    if x is r:
                        continue
                    tr = tonight.get(norm(x["name"]))
                    mr = missed_recent(x, mins_by)
                    if tr and tr.get("min") and float(tr["min"]) > 0 and mr is not None and mr >= 2:
                        days = sorted([d for d in history if k in history[d]], reverse=True)[:NBA_AVG_GAMES]
                        out_days = sum(1 for d in days if norm(x["name"]) not in history[d])
                        ret.append({"name": x["name"], "core": bool(x.get("core")), "out_days": out_days})
                act = float(row["actual"]) if row.get("actual") not in (None, "") and row.get("min") not in (None, "") and float(row["min"] or 0) > 0 else None
                res.append({"day": day, "key": k, "name": row["name"], "team": r["team"], "ret": ret,
                            "ours_am": float(row["ours_am"]) if row.get("ours_am") else None, "src": row.get("am_src"),
                            "etr": float(row["etr_last"]), "act": act, "v": vals})
        # this night's ETR finals join the history for later nights
        history[day] = {norm(r["name"]): (float(r["etr_median"]) if r.get("etr_median") else None, float(r["etr_last"])) for r in rows if r.get("etr_last")}
    report(res, CANDS)


def to_median(proj):
    """The board's Proj back on ETR's median scale, to set against actual points (Proj leans 75% toward the ceiling line)."""
    a = (1 - PROJ_CEILING_WEIGHT) + PROJ_CEILING_WEIGHT * NBA_CEIL[0]
    return (proj - PROJ_CEILING_WEIGHT * NBA_CEIL[1]) / a


def report(res, CANDS):
    L = ["# Returning-teammate study: results", "", "Pre-registered in returnee_study_prereg.md. Generated by scripts/nba_returnee_study.py.", ""]
    rep = [x for x in res if x["ours_am"] is not None and x["src"] == "ours" and x["v"]["baseline"] is not None]
    within = sum(1 for x in rep if abs(x["v"]["baseline"] - x["ours_am"]) <= 1.0)
    L += ["## Replica check", "",
          "Replica baseline against the recorded Lock AM number (ours_am, morning-built rows): %d of %d within 1.0 point (%.0f%%; bar 80%%), "
          "mean abs gap %.2f." % (within, len(rep), 100 * within / max(1, len(rep)), st.mean(abs(x["v"]["baseline"] - x["ours_am"]) for x in rep) if rep else 0),
          "Candidates are graded against the replica's own baseline, so the comparison is like for like either way. "
          "For reference, the recorded Lock AM number itself: MAE %.2f / bias %+.2f against ETR's final on the same rows." % (
              st.mean(abs(x["ours_am"] - x["etr"]) for x in rep) if rep else 0, st.mean(x["ours_am"] - x["etr"] for x in rep) if rep else 0),
          "Against actual points every number is first put back on ETR's median scale (the board's Proj leans 75% toward the ceiling).", ""]
    sets = {"All": [x for x in res], "Returned": [x for x in res if x["ret"]],
            "Returned, core returnee": [x for x in res if any(r["core"] for r in x["ret"])],
            "Returned, non-core only": [x for x in res if x["ret"] and not any(r["core"] for r in x["ret"])],
            "Returned, 4+ averaged ETR days out": [x for x in res if any(r["out_days"] >= 4 for r in x["ret"])],
            "Returned, 1-3 days out": [x for x in res if x["ret"] and max(r["out_days"] for r in x["ret"]) in (1, 2, 3)],
            "Returned, 0 days out": [x for x in res if x["ret"] and max(r["out_days"] for r in x["ret"]) == 0]}
    L += ["## Error against ETR's final (primary) and against the actual points", "",
          "| subset | n | nights | " + " | ".join("%s MAE / bias" % c for c in CANDS) + " |", "|---|---|---|" + "---|" * len(CANDS)]
    for name, xs in sets.items():
        xs = [x for x in xs if all(x["v"][c] is not None for c in CANDS)]
        if not xs:
            continue
        cells = []
        for c in CANDS:
            e = [x["v"][c] - x["etr"] for x in xs]
            cells.append("%.2f / %+.2f" % (st.mean(abs(v) for v in e), st.mean(e)))
        L.append("| %s vs ETR | %d | %d | %s |" % (name, len(xs), len({x["day"] for x in xs}), " | ".join(cells)))
        xa = [x for x in xs if x["act"] is not None]
        if xa:
            cells = []
            for c in CANDS:
                e = [to_median(x["v"][c]) - x["act"] for x in xa]
                cells.append("%.2f / %+.2f" % (st.mean(abs(v) for v in e), st.mean(e)))
            L.append("| %s vs actual | %d | %d | %s |" % (name, len(xa), len({x["day"] for x in xa}), " | ".join(cells)))
    # the decision rule on Returned vs ETR
    L += ["", "## Against the pre-registered bar (Returned, vs ETR's final)", "",
          "| candidate | MAE gain | 90% interval (night-clustered) | nights better | All MAE change | passes |", "|---|---|---|---|---|---|"]
    ret = [x for x in sets["Returned"] if all(x["v"][c] is not None for c in CANDS)]
    allx = [x for x in sets["All"] if all(x["v"][c] is not None for c in CANDS)]
    for c in CANDS:
        if c == "baseline":
            continue
        by_n = defaultdict(list)
        for x in ret:
            by_n[x["day"]].append(abs(x["v"]["baseline"] - x["etr"]) - abs(x["v"][c] - x["etr"]))
        gain = st.mean(v for n in by_n.values() for v in n) if by_n else 0
        lo, hi = boot_ci(by_n) if by_n else (0, 0)
        better = sum(1 for n in by_n.values() if st.mean(n) > 0) / max(1, len(by_n))
        dall = st.mean(abs(x["v"][c] - x["etr"]) for x in allx) - st.mean(abs(x["v"]["baseline"] - x["etr"]) for x in allx)
        ok = lo > 0 and better >= 0.6 and dall <= 0.05
        L.append("| %s | %+.3f | %+.3f to %+.3f | %.0f%% of %d | %+.3f | %s |" % (c, gain, lo, hi, 100 * better, len(by_n), dall, "yes" if ok else "no"))
    # spot checks
    L += ["", "## Spot checks (Returned nights)", "", "| night | player | returned | ETR final | actual | " + " | ".join(CANDS) + " |", "|---|---|---|---|---|" + "---|" * len(CANDS)]
    for x in sorted(ret, key=lambda x: x["day"]):
        if any(s in x["name"] for s in ("Edgecombe", "Daniels", "Alexander-Walker", "Okongwu", "Ty Jerome")):
            L.append("| %s | %s | %s | %.1f | %s | %s |" % (x["day"], x["name"], ", ".join(r["name"] + (" (core)" if r["core"] else "") + " %d ETR days out" % r["out_days"] for r in x["ret"]),
                     x["etr"], "" if x["act"] is None else "%.1f" % x["act"], " | ".join("%.1f" % x["v"][c] for c in CANDS)))
    open(OUT, "w").write("\n".join(L) + "\n")
    print("\n".join(L))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--mirror", default=os.path.join(ROOT, "..", "jonboybeats", "br-adp-mirror"))
    main(ap.parse_args().mirror)
