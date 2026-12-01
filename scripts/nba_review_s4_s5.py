"""NBA review sections 4 (CLV) and 5 (when we draft), and the operator's time-of-day tests T1-T4, as pre-registered in
analysis/nba/review/review_2026-12-01/prereg_s4_s5_time.md.

Draft times are inferred: Underdog's exports carry no pick times, so each team's at-pick ADPs are matched to the
mirror's hourly ADP snapshots (the nba_contests.draft_times method, with the tied set kept for precision).

  python3 scripts/nba_review_s4_s5.py [--mirror ../jonboybeats/br-adp-mirror]
"""
import argparse, csv, datetime as dt, glob, json, math, os, statistics as st, sys
from collections import Counter, defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_contests as NC        # noqa: E402
import nba_daily as D            # noqa: E402
import nba_review_s13 as S       # noqa: E402

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
ME = "jonboybeats"
TIE, MAX_ERR, MAX_SPAN = 0.01, 0.05, 3 * 3600
BUCKETS = ("early", "mid", "late")                      # 8h+, 3-8h, under 3h before lock
BANDS = (("Top 12", 12), ("Top 36", 36), ("Top 60", 60), ("Full field", None))


def f(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def bucket(hours):
    return "early" if hours >= 8 else "mid" if hours >= 3 else "late"


def out_tag(inj):
    return (inj or "").lower().startswith("out")


def sat(r):
    return r is None or r["min"] is None or r["min"] <= 0


def slate(mirror, date, meta):
    contests = [c for c in NC.load_contests() if c["date"] == date and int(c["entries"] or 0) >= S.MIN_ENTRIES]
    info = S.night_players(date)
    if not contests or not info:
        return None
    path = glob.glob(os.path.join(ROOT, "analysis", "nba", "daily", date + "_*_main.csv"))[0]
    daily = {r["player_id"]: r for r in csv.DictReader(open(path))}
    m = meta.get(os.path.basename(path)) or {}
    day0 = dt.datetime.fromisoformat(date + "T00:00:00+00:00")
    sl = next((x for x in mirror.main_slates(day0 - dt.timedelta(days=1), day0 + dt.timedelta(days=2)) if x["slate_id"] == contests[0]["slate_id"]), None)
    if not sl:
        return None
    lock = sl["lock"]
    snaps = [(t, {p["player_id"]: p for p in ps}) for t, ps in mirror.snapshots(sl)]
    if not snaps:
        return None
    pod = int(contests[0]["pod_size"])
    _, teams_by = NC.load_night(date)
    # ranks and bands
    close_rank = {p: i + 1 for i, p in enumerate(sorted((p for p in info if info[p]["adp"] is not None), key=lambda p: info[p]["adp"]))}
    etr_first = {p: f(r.get("etr_first")) for p, r in daily.items() if f(r.get("etr_first")) is not None}
    etr_last = {p: info[p]["etr"] for p in info if info[p]["etr"] is not None}
    rk = lambda d: {p: i + 1 for i, p in enumerate(sorted(d, key=lambda p: -d[p]))}
    rank_first, rank_last = rk(etr_first), rk(etr_last)
    t_first = dt.datetime.fromisoformat(m["etr_first"]["at"].replace("Z", "+00:00")) if m.get("etr_first") else None
    t_last = dt.datetime.fromisoformat(m["etr_last"]["at"].replace("Z", "+00:00")) if m.get("etr_last") else None
    # duds: under the 25th percentile of the night's players in his ADP round band
    band = defaultdict(list)
    for p, r in info.items():
        if r["adp"] is not None and r["fp"] is not None:
            band[min(7, math.ceil(r["adp"] / pod))].append(r["fp"])
    p25 = {b: sorted(v)[int(0.25 * (len(v) - 1))] for b, v in band.items()}
    dud = lambda p: sat(info.get(p)) or (info[p]["adp"] is not None and info[p]["fp"] is not None and info[p]["fp"] < p25[min(7, math.ceil(info[p]["adp"] / pod))])
    # base snapshot (latest at least 8h before lock), T2 events, T3 fallers
    early = [i for i, (t, _) in enumerate(snaps) if (lock - t).total_seconds() >= 8 * 3600]
    events, fallers = [], set()
    if early:
        bi = early[-1]; base = snaps[bi][1]
        for c, cp in base.items():
            if cp["adp"] is None or cp["adp"] > 36 or out_tag(cp.get("injury")) or not sat(info.get(c)):
                continue
            for j in range(bi + 1, len(snaps)):
                t, tab = snaps[j]
                if c not in tab or out_tag(tab[c].get("injury")):
                    if (lock - t).total_seconds() >= 3600:
                        pre = snaps[j - 1][1]
                        mates = [(pre[q]["adp"] - info[q]["adp"], q) for q in pre if q != c and pre[q].get("team") == cp.get("team")
                                 and q in info and info[q]["adp"] is not None and pre[q]["adp"] is not None]
                        if mates and max(mates)[0] >= 3:
                            drop, r = max(mates)
                            events.append({"c": c, "r": r, "t": t, "pre_adp": pre[r]["adp"], "close_adp": info[r]["adp"]})
                    break
        if t_first and t_last:
            for p, bp in base.items():
                r = info.get(p)
                if (r and r["adp"] is not None and bp["adp"] is not None and r["adp"] - bp["adp"] >= 3
                        and not (daily.get(p, {}).get("injury") or "").lower().startswith(("out", "o", "d"))
                        and p in rank_first and p in rank_last and rank_last[p] <= rank_first[p]):
                    fallers.add(p)
    tables = [(t, {p: x["adp"] for p, x in tab.items() if x["adp"] is not None}) for t, tab in snaps]
    rows = []
    for c in contests:
        ts = teams_by.get(c["contest_id"]) or []
        if len(ts) < S.MIN_ENTRIES:
            continue
        n = len(ts)
        clv_sum = []
        for tm in ts:
            errs = []
            for k, (t, tab) in enumerate(tables):
                e = [abs(a - tab[p]) for p, a in zip(tm["picks"], tm["adps"]) if a is not None and p in tab]
                if len(e) >= 4:
                    errs.append((sum(e) / len(e), k))
            row = {"date": date, "contest": c["contest_id"], "n": n, "pod": pod, "place": int(tm["place"]), "mine": tm.get("username") == ME,
                   "payout": float(tm.get("payout") or 0), "picks": tm["picks"], "adps": tm["adps"], "time": None, "bucket": None}
            row["top1"] = row["place"] <= math.ceil(0.01 * n)
            row["fin"] = (row["place"] - 1) / max(1, n - 1)
            pick_clv = [(p, a - info[p]["adp"]) for p, a in zip(tm["picks"], tm["adps"]) if a is not None and p in info and info[p]["adp"] is not None]
            row["pick_clv"] = pick_clv
            row["clv"] = sum(v for _, v in pick_clv) if pick_clv else 0
            clv_sum.append(row["clv"])
            if errs:
                best = min(errs)[0]
                tied = [k for e, k in errs if e <= best + TIE]
                t0, t1 = snaps[min(tied)][0], snaps[max(tied)][0]
                row["k_best"] = min(errs)[1]
                if best <= MAX_ERR and (t1 - t0).total_seconds() <= MAX_SPAN:
                    row["time"] = t0 + (t1 - t0) / 2
                    row["t_start"], row["t_end"] = t0, t1
                    row["bucket"] = bucket((lock - row["time"]).total_seconds() / 3600)
            # T1: news-optional players at the team's matched snapshot
            row["t1"] = []
            if "k_best" in row:
                tab = snaps[row["k_best"]][1]
                for p, a in zip(tm["picks"], tm["adps"]):
                    if a is None or a <= 3 * pod or p not in tab:
                        continue
                    for q, x in tab.items():
                        if (q != p and x.get("team") == tab[p].get("team") and x["adp"] is not None and x["adp"] <= 36
                                and (x.get("injury") or "") in ("Questionable", "Doubtful")):
                            row["t1"].append((p, q))
            row["late_picks_dud"] = [dud(p) for p, a in zip(tm["picks"], tm["adps"]) if a is not None and a > 3 * pod]
            row["t1_dud"] = [dud(p) for p, _ in row["t1"]]
            row["t1_c_sat"] = any(sat(info.get(q)) for _, q in row["t1"])
            # T2
            row["t2"] = []
            for i, ev in enumerate(events):
                if row["time"] is None:
                    continue
                has = ev["r"] in tm["picks"]
                when = "after" if row["t_start"] >= ev["t"] else "before" if row["t_end"] < ev["t"] else None
                a = next((a for p, a in zip(tm["picks"], tm["adps"]) if p == ev["r"]), None)
                row["t2"].append((i, when, has, a))
            # T3
            row["t3"] = any(p in fallers for p in tm["picks"])
            # T4: the ETR-rank vs ADP gap at pick time
            row["t4"] = []
            if row["time"] is not None and t_first and row["time"] >= t_first:
                rnk = rank_last if (t_last and row["time"] >= t_last) else rank_first
                for p, a in zip(tm["picks"], tm["adps"]):
                    if a is not None and p in rnk and a - rnk[p] >= 10:
                        row["t4"].append(rnk[p])
                row["t4_on"] = True
            rows.append(row)
        # section 13's CLV Q4 within the contest
        xs = sorted(clv_sum)
        hi = xs[int(0.75 * (len(xs) - 1))]
        for row in rows[-len(ts):]:
            row["clv_q4"] = row["clv"] >= hi
    for r in rows:
        r["band_of"] = close_rank
    return {"rows": rows, "events": events, "fallers": fallers, "lock": lock, "info": info, "close_rank": close_rank,
            "etr": bool(t_first and t_last), "t_first": t_first}


# ---------------------------------------------------------------- comparisons
def se(v):
    return st.pstdev(v) / math.sqrt(len(v)) if len(v) > 1 else float("nan")


def compare(by_slate, a, b, label):
    """by_slate: {date: rows}; a, b: predicates. Per slate A − B on top-1% rate, finish and payout."""
    d1, d2, d3, na, nb = [], [], [], 0, 0
    for d, rows in by_slate.items():
        A = [r for r in rows if a(r)]; B = [r for r in rows if b(r)]
        if not A or not B:
            continue
        na += len(A); nb += len(B)
        d1.append(st.mean(r["top1"] for r in A) - st.mean(r["top1"] for r in B))
        d2.append(st.mean(r["fin"] for r in A) - st.mean(r["fin"] for r in B))
        d3.append(st.mean(r["payout"] for r in A) - st.mean(r["payout"] for r in B))
    if not d1:
        print("| %s | – | – | – | – | – | no slates |" % label)
        return None
    up, down, tie = sum(x > 0 for x in d1), sum(x < 0 for x in d1), sum(x == 0 for x in d1)
    m, s = st.mean(d1), se(d1)
    nt = up + down
    same = up if m > 0 else down
    tag = "PROVEN" if abs(m) > 2 * s and same > nt / 2 else "DIRECTIONAL" if nt and same >= 0.6 * nt else "NOISE"
    print("| %s | %d vs %d | %+.2f ± %.2f pts | %d up, %d down, %d tied of %d | %+.3f ± %.3f | %+.2f ± %.2f | %s |" % (
        label, na, nb, 100 * m, 100 * s, up, down, tie, len(d1), st.mean(d2), se(d2), st.mean(d3), se(d3), tag))
    return m


HEAD = ["| comparison | teams (A vs B) | top-1% rate A − B | slates | finish pct A − B (lower = better) | payout A − B | tag |",
        "|---|---|---|---|---|---|---|"]


def main(mirror_path):
    mirror = D.Mirror(mirror_path)
    meta = json.load(open(os.path.join(ROOT, "analysis", "nba", "daily", "meta.json")))
    dates = sorted({c["date"] for c in NC.load_contests()})
    data = {}
    for d in dates:
        s = slate(mirror, d, meta)
        if s and s["rows"]:
            data[d] = s
    allrows = [r for s in data.values() for r in s["rows"]]
    timed = [r for r in allrows if r["time"] is not None]
    print("Data: %d slates, %d teams; draft time inferred for %d (%.1f%%; ours %d of %d)" % (
        len(data), len(allrows), len(timed), 100 * len(timed) / len(allrows), sum(r["mine"] for r in timed), sum(r["mine"] for r in allrows)))
    by = {d: s["rows"] for d, s in data.items()}
    tby = {d: [r for r in rows if r["time"] is not None] for d, rows in by.items()}

    # ---- section 5: time mix
    print("\n## Section 5: when we draft\n")
    print("Time mix (per-slate mean share of teams; early 8h+ before lock, mid 3-8h, late under 3h):\n")
    print("| who | early | mid | late | slates |\n|---|---|---|---|---|")
    for who, fn in (("Ours", lambda r: r["mine"]), ("Field", lambda r: True), ("Top 1%", lambda r: r["top1"])):
        sh = defaultdict(list)
        for d, rows in tby.items():
            xs = [r for r in rows if fn(r)]
            if xs:
                for b in BUCKETS:
                    sh[b].append(sum(r["bucket"] == b for r in xs) / len(xs))
        print("| %s | %s | %d |" % (who, " | ".join("%.1f%% ± %.1f" % (100 * st.mean(sh[b]), 100 * se(sh[b])) for b in BUCKETS), len(sh["early"])))
    print("\nThe field by bucket (this bucket vs the other two):\n")
    print("\n".join(HEAD))
    for b in BUCKETS:
        compare(tby, lambda r, b=b: r["bucket"] == b, lambda r, b=b: r["bucket"] != b, "Field: %s vs the rest" % b)
    print("\nOurs by bucket, against the field in the same bucket:\n")
    print("\n".join(HEAD))
    for b in BUCKETS:
        compare(tby, lambda r, b=b: r["bucket"] == b and r["mine"], lambda r, b=b: r["bucket"] == b and not r["mine"], "Ours vs field, %s" % b)
    compare(tby, lambda r: r["mine"], lambda r: not r["mine"], "Ours vs field, all timed")
    print("\n(With ~40 of our teams a slate against a 1% rate, most slates have no top-1% hit of ours, so 'down' on top-1% is\n"
          "mostly zero-inflation; for our rows read the mean ± SE and the finish column.)")

    # ---- section 4: CLV
    print("\n## Section 4: CLV\n")
    print("Mean CLV per pick (at-pick ADP − closing ADP; + = he went earlier by the close), per-slate means ± SE:\n")
    print("| band | ours | field | Top 1% | ours early | ours mid | ours late | field early | field mid | field late |")
    print("|---|---|---|---|---|---|---|---|---|---|")
    for name, lim in BANDS:
        cells = []
        for fn in (lambda r: r["mine"], lambda r: True, lambda r: r["top1"],
                   lambda r: r["mine"] and r["bucket"] == "early", lambda r: r["mine"] and r["bucket"] == "mid", lambda r: r["mine"] and r["bucket"] == "late",
                   lambda r: r["bucket"] == "early", lambda r: r["bucket"] == "mid", lambda r: r["bucket"] == "late"):
            per = []
            for d, s in data.items():
                cr = s["close_rank"]
                v = [x for r in s["rows"] if fn(r) for p, x in r["pick_clv"] if lim is None or cr.get(p, 999) <= lim]
                if v:
                    per.append(st.mean(v))
            cells.append("%+.2f ± %.2f" % (st.mean(per), se(per)) if per else "–")
        print("| %s | %s |" % (name, " | ".join(cells)))
    print("\nCLV Q4 share (section 13's team quartile) by bucket, per-slate means:\n")
    print("| who | early | mid | late | all |\n|---|---|---|---|---|")
    for who, fn in (("Ours", lambda r: r["mine"]), ("Field", lambda r: True), ("Top 1%", lambda r: r["top1"])):
        cells = []
        for b in BUCKETS + (None,):
            per = [st.mean(r["clv_q4"] for r in rows if fn(r) and (b is None or r["bucket"] == b)) for rows in tby.values()
                   if any(fn(r) and (b is None or r["bucket"] == b) for r in rows)]
            cells.append("%.1f%%" % (100 * st.mean(per)) if per else "–")
        print("| %s | %s |" % (who, " | ".join(cells)))
    print("\nWithin a bucket, CLV Q4 teams vs the rest:\n")
    print("\n".join(HEAD))
    for b in BUCKETS:
        compare(tby, lambda r, b=b: r["bucket"] == b and r["clv_q4"], lambda r, b=b: r["bucket"] == b and not r["clv_q4"], "Field CLV Q4 vs rest, %s" % b)
    # decomposition
    act, exp_, fld = [], [], []
    for d, rows in tby.items():
        mine = [r for r in rows if r["mine"]]
        if not mine:
            continue
        rate = {b: (st.mean(r["clv_q4"] for r in rows if r["bucket"] == b) if any(r["bucket"] == b for r in rows) else 0) for b in BUCKETS}
        mix = {b: sum(r["bucket"] == b for r in mine) / len(mine) for b in BUCKETS}
        act.append(st.mean(r["clv_q4"] for r in mine)); exp_.append(sum(mix[b] * rate[b] for b in BUCKETS)); fld.append(st.mean(r["clv_q4"] for r in rows))
    gap_t = [f_ - e for f_, e in zip(fld, exp_)]; gap_c = [e - a for e, a in zip(exp_, act)]
    print("\nOur CLV Q4 gap, decomposed (%d slates, timed teams): field %.1f%%, expected at our time mix %.1f%%, ours %.1f%%" % (
        len(act), 100 * st.mean(fld), 100 * st.mean(exp_), 100 * st.mean(act)))
    print("  time mix explains %+.1f ± %.1f pts (field − expected); our choices within buckets %+.1f ± %.1f pts (expected − ours); ours above expected on %d of %d slates" % (
        100 * st.mean(gap_t), 100 * se(gap_t), 100 * st.mean(gap_c), 100 * se(gap_c), sum(g < 0 for g in gap_c), len(gap_c)))

    # ---- T1
    print("\n## T1: morning optionality (news-optional player: teammate of a Q/D-tagged ADP-36 player, taken past round 3)\n")
    n_t1 = sum(1 for r in timed if r["bucket"] == "early" and r["t1"])
    print("Early teams holding one: %d of %d (%.1f%%), on %d slates\n" % (n_t1, sum(r["bucket"] == "early" for r in timed),
          100 * n_t1 / max(1, sum(r["bucket"] == "early" for r in timed)), sum(1 for rows in tby.values() if any(r["bucket"] == "early" and r["t1"] for r in rows))))
    print("\n".join(HEAD))
    compare(tby, lambda r: r["bucket"] == "early" and r["t1"], lambda r: r["bucket"] == "early" and not r["t1"], "**Early: with X vs without (primary)**")
    compare(tby, lambda r: r["bucket"] == "early" and r["t1"] and r["t1_c_sat"], lambda r: r["bucket"] == "early" and not r["t1"], "Early, the tagged teammate sat")
    compare(tby, lambda r: r["bucket"] == "early" and r["t1"] and not r["t1_c_sat"], lambda r: r["bucket"] == "early" and not r["t1"], "Early, the tagged teammate played")
    compare(tby, lambda r: r["bucket"] == "mid" and r["t1"], lambda r: r["bucket"] == "mid" and not r["t1"], "Mid: with X vs without")
    for name, lim in BANDS[1:]:
        compare(tby, lambda r, lim=lim: r["bucket"] == "early" and any(lim is None or data[r["date"]]["close_rank"].get(p, 999) <= lim for p, _ in r["t1"]),
                lambda r: r["bucket"] == "early" and not r["t1"], "Early, X in the %s" % name.lower())
    xd = [x for r in timed if r["bucket"] == "early" for x in r["t1_dud"]]
    ad = [x for r in timed if r["bucket"] == "early" for x in r["late_picks_dud"]]
    print("\nDownside: news-optional picks DNP or dud %.1f%% (%d picks) vs every past-round-3 pick in early teams %.1f%% (%d)" % (
        100 * st.mean(xd), len(xd), 100 * st.mean(ad), len(ad)))

    # ---- T2
    print("\n## T2: don't chase risers late\n")
    evs = [(d, e) for d, s in data.items() for e in s["events"]]
    print("Events (a core player ruled out 1h+ before lock, a teammate rising 3+ picks): %d on %d slates" % (len(evs), len({d for d, _ in evs})))
    for d, e in evs:
        info = data[d]["info"]
        print("  %s: %s out (%.1fh before lock) -> %s ADP %.1f -> %.1f at close" % (d, info.get(e["c"], {}).get("name", e["c"][:8]),
              (data[d]["lock"] - e["t"]).total_seconds() / 3600, info[e["r"]]["name"], e["pre_adp"], e["close_adp"]))
    print()
    print("\n".join(HEAD))
    def ev_cmp(a, b, label):
        # per event, rows expanded so each (team, event) is one comparison unit; clustered by slate
        per = defaultdict(list)
        for d, rows in tby.items():
            for r in rows:
                for i, when, has, adp in r["t2"]:
                    per[d].append({**r, "_w": when, "_h": has, "_i": i})
        return compare(per, a, b, label)
    ev_cmp(lambda r: r["_w"] == "after" and r["_h"], lambda r: r["_w"] == "after" and not r["_h"], "**After the news: took R vs skipped him (primary)**")
    ev_cmp(lambda r: r["_w"] == "before" and r["_h"], lambda r: r["_w"] == "after" and r["_h"], "R-holders: before the news (cheap) vs after (chased)")
    ev_cmp(lambda r: r["_w"] == "before" and r["_h"], lambda r: r["_w"] == "before" and not r["_h"], "Before the news: took R vs skipped him")
    cost_pre, cost_close = [], []
    for d, rows in tby.items():
        for r in rows:
            for i, when, has, adp in r["t2"]:
                if when == "after" and has and adp is not None:
                    e = data[d]["events"][i]
                    cost_pre.append(e["pre_adp"] - adp); cost_close.append(adp - e["close_adp"])
    if cost_pre:
        print("\nChase cost (after-news takers, %d picks): at-pick ADP %.1f picks earlier than his pre-news ADP; %+.1f against his closing ADP" % (
            len(cost_pre), st.mean(cost_pre), st.mean(cost_close)))

    # ---- T3
    print("\n## T3: fallers late (ADP slid 3+ from the base snapshot, ETR's rank held or rose)\n")
    print("Fallers: %d on %d slates with both ETR uploads" % (sum(len(s["fallers"]) for s in data.values()), sum(1 for s in data.values() if s["fallers"])))
    print("\n".join(HEAD))
    compare(tby, lambda r: r["bucket"] == "late" and r["t3"], lambda r: r["bucket"] == "late" and not r["t3"], "**Late: with a faller vs without (primary)**")
    compare(tby, lambda r: r["bucket"] == "mid" and r["t3"], lambda r: r["bucket"] == "mid" and not r["t3"], "Mid: with a faller vs without")

    # ---- T4
    print("\n## T4: the ETR-rank vs ADP gap at pick time (gap = at-pick ADP − ETR rank, large = 10+)\n")
    on = [r for r in timed if r.get("t4_on")]
    print("Teams drafted after ETR's first upload: %d on %d slates; holding a large-gap pick %.1f%%" % (
        len(on), len({r["date"] for r in on}), 100 * st.mean(bool(r["t4"]) for r in on) if on else 0))
    hrs = [(s["lock"] - s["t_first"]).total_seconds() / 3600 for s in data.values() if s.get("t_first")]
    if hrs:
        print("ETR's first upload: %.1f to %.1f hours before lock (median %.1f), so no early (8h+) team drafts after it" % (min(hrs), max(hrs), st.median(hrs)))
    print("\n".join(HEAD))
    for b in BUCKETS:
        compare(tby, lambda r, b=b: r.get("t4_on") and r["bucket"] == b and r["t4"], lambda r, b=b: r.get("t4_on") and r["bucket"] == b and not r["t4"],
                "Large gap vs none, " + b)
    for name, lim in BANDS:
        compare(tby, lambda r, lim=lim: r.get("t4_on") and any(lim is None or k <= lim for k in r["t4"]), lambda r: r.get("t4_on") and not r["t4"],
                "Large gap, gap player ETR %s, all buckets" % name.lower())
    mine_on = [r for r in on if r["mine"]]
    if mine_on:
        print("\nOurs: %.1f%% of our teams after ETR's first upload hold a large-gap pick (field %.1f%%)" % (
            100 * st.mean(bool(r["t4"]) for r in mine_on), 100 * st.mean(bool(r["t4"]) for r in on)))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--mirror", default=os.path.join(ROOT, "..", "jonboybeats", "br-adp-mirror"))
    main(ap.parse_args().mirror)
