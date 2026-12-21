#!/usr/bin/env python3
"""The CBB Results tab's tracked lines (2026-12-17, the CBB freeze, Jon via the hub): analysis/cbb/dk/tracked.json, the only
thing cbb_results.html tracks (tracked.js draws it). One line per process step, in process order:

  1a our PPM bias by salary band          1b our minutes miss vs GJ (*)
  2a-2f each source rule, live vs its alternatives (*)                 2g e2 rules vs previous (cut coverage)
  3a ownership miss vs real (*)           4a pay-line miss by contest type (*)
  5a bank coverage -> 6a cut coverage -> 7a entered coverage (the funnel)
  7b $ net per night by contest type      7c contest-value fill side arm (one read at 10 nights)
  8a swap money

(*) computed in battle-royale-research (scripts/dk_tracked_src.py, private inputs: Gajewski, RotoWire, the page's fields)
and read here as aggregates from the mirror's dk_cbb_source_grades.json "tracked"; a night it's missing shows "no data".

Each line: {id, name, value, verdict, n, nights, window, baseline, method, feeds, columns, rows, note}. A night is one
slate (12-12's two slates count as two). SE = sd / sqrt(n) over the line's per-night values unless the line says otherwise.
Public: totals and rates only, never a paid source's per-player number.

    python3 scripts/dk_tracked.py [--mirror ../br-adp-mirror] [--out analysis/cbb/dk/tracked.json]
"""
import argparse
import csv
import datetime as dt
import glob
import json
import math
import os
import statistics as S
import sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import dk_eval as E  # noqa: E402

DK = E.DK
OUT = os.path.join(DK, "tracked.json")
ROLL, ROLL_SRC = 7, 9
BANDS = (("<4.5k", 0, 4500), ("4.5-6k", 4500, 6000), ("6-7.5k", 6000, 7500), ("7.5k+", 7500, 10 ** 9))
BASE_5A, BASE_6A, BASE_7A = 59.6, 49.3, 14.0          # the hub's baselines (2026-12-16)
CV_READ_AT = 10                                       # 7c: one read at 10 graded nights, then the line is removed
E2_READ_BY = "2026-12-25"                             # 2g: until its 10-slate read, then removed


def rows(path):
    return list(csv.DictReader(open(path, newline=""))) if os.path.exists(path) else []


def num(x):
    try:
        v = float(x)
        return None if math.isnan(v) else v
    except (TypeError, ValueError):
        return None


def se(xs):
    return S.stdev(xs) / math.sqrt(len(xs)) if len(xs) > 1 else None


def r1(x, k=1):
    return None if x is None else round(x, k)


def pc(x):
    return None if x is None else "%.1f%%" % x


def usd(x):
    return ("+" if x >= 0 else "-") + "$%.2f" % abs(x)


def last(slates, k):
    return sorted(slates)[-k:]


def line(id_, name, **kw):
    d = {"id": id_, "name": name, "value": None, "verdict": None, "n": None, "nights": 0, "window": None, "baseline": None,
         "method": "", "feeds": "", "columns": [], "rows": [], "note": None}
    d.update(kw)
    return d


def types():
    """{contest_id: review type (mains / sharp / flagship / small)} from contest_types.csv."""
    return {r["contest_id"]: r["type"] for r in rows(os.path.join(DK, "contest_types.csv"))}


# ---------- 1a: our points-per-minute bias by salary band (the night records) ----------

def night_records():
    out = {}
    for f in sorted(glob.glob(os.path.join(DK, "????-??-??_*.csv"))):
        b = os.path.basename(f)[:-4]
        if b.count("_") != 1 or not b.split("_")[1].isdigit():
            continue
        rs = rows(f)
        if rs and any(num(r.get("actual_dk")) is not None and num(r.get("min")) for r in rs):
            out[b] = rs
    return out


def line_1a(recs, src):
    per = {}
    for key, rs in recs.items():
        b = {}
        for name, lo, hi in BANDS:
            pp = pm = ap = am = 0.0
            k = 0
            for r in rs:
                m, a, p, mp, s = (num(r.get("min")), num(r.get("actual_dk")), num(r.get("ppm_proj")), num(r.get("min_proj")),
                                  num(r.get("salary")))
                if m is None or m < 1 or a is None or p is None or not mp or s is None or not lo <= s < hi:
                    continue        # everyone who played (the hub, 12-17: a 15+ minute filter manufactures a cheap-player bias)
                pp += p * mp; pm += mp; ap += a; am += m; k += 1
            if k >= 3 and ap > 0:
                b[name] = (100.0 * ((pp / pm) / (ap / am) - 1), k)
        if b:
            per[key] = b
    win = last(per, ROLL)
    rows_, flag = [], []
    for name, _, _ in BANDS:
        v = [per[k][name][0] for k in win if name in per[k]]
        over, under = sum(1 for x in v if x > 5), sum(1 for x in v if x < -5)
        rows_.append([name, r1(S.mean(v)) if v else None, len(v), over, under, sum(per[k][name][1] for k in win if name in per[k])])
        if max(over, under) >= 5:
            flag.append((name, 1 if over >= 5 else -1))
    # the downstream check: 2a/2b's final-projection bias (battle-royale-research) pointing the same way
    fb = ((src or {}).get("final_bias") or {}).get("value")
    hit = [n for n, s in flag if fb is not None and fb * s > 0]
    verdict = ("Test it: " + ", ".join(hit)) if hit else "Keep (corrected downstream)"
    note = None if fb is not None or not flag else "2a/2b final-projection bias not available tonight: read as corrected downstream"
    allv = [x for k in win for x, _ in per[k].values()]
    return line("1a", "Our PPM bias vs actual, by salary band", value=("%+.1f%% (all bands, mean)" % S.mean(allv)) if allv else None,
                verdict=verdict if win else None, nights=len(win), window="rolling %d" % ROLL, baseline="0%",
                n=sum(rw[5] for rw in rows_),
                method="Per night and salary band, everyone who played (1+ minute): our points a minute at lock as a ratio of sums "
                       "(sum of our PPM x our minutes / sum of our minutes) against the real one (sum of DK points / sum of minutes); "
                       "bias = ours / real - 1. \"Test it\" only if a band "
                       "is >5% the same direction on 5 of 7 nights AND 2a/2b's final-projection bias points the same way; else "
                       "\"Keep (corrected downstream)\".",
                feeds="2a, 2b, 2e (the final projection), and 3a through raw fp_dk.",
                columns=["Band", "Mean bias %", "Nights", "Nights >+5%", "Nights <-5%", "Players"], rows=rows_, note=note)


# ---------- 3a: ownership miss vs real (own_eval.csv; the layer ladder and leftover check from battle-royale-research) ----------

REF_3A = 2.12                       # reference only: the research rebuild under the source-rules Out (research/ownership_final), a different measure
FWD_3A = "2026-12-15"                # the baseline is the mean miss of the first 7 nights from here (the source-rules Out live; the hub, 12-17)
OWN_BANDS = (("chalk 20%+", 20, 101), ("mid 5-20%", 5, 20), ("punts <5%", -1, 5))


def contest_names():
    n = {r["contest_id"]: r["contest"] for r in rows(os.path.join(DK, "eval.csv"))}
    for r in rows(E.FIELD_LINEUPS):
        n.setdefault(r["contest_id"], r["contest"])
    return n


def line_3a(src):
    names = contest_names()
    by = defaultdict(list)
    for r in rows(os.path.join(DK, "own_eval.csv")):
        p, a = num(r.get("own_proj")), num(r.get("own_actual"))
        if p is not None and a is not None:
            by[(r["date"], r["draft_group"], r["contest_id"])].append((p, a, int(num(r.get("entries")) or 0)))
    per = {}
    for (d, g, c), v in by.items():
        if "and-one" not in (names.get(c) or "").lower():
            continue
        k = "%s_%s" % (d, g)
        if k not in per or v[0][2] > per[k][0]:
            per[k] = (v[0][2], v)
    fwd = sorted(k for k in per if k >= FWD_3A)
    def miss(k):
        e = [abs(p - a) for p, a, _ in per[k][1]]
        return S.mean(e), se(e)
    base = S.mean(miss(k)[0] for k in fwd[:ROLL]) if len(fwd) >= ROLL else None
    win = last(per, ROLL)
    tab, worse = [], 0
    for k in win:
        v = per[k][1]
        m, s_ = miss(k)
        w = base is not None and s_ is not None and m - base > 2 * s_
        worse += w
        bands = []
        for _, lo, hi in OWN_BANDS:
            b = [abs(p - a) for p, a, _ in v if lo <= a < hi]
            bands.append(r1(S.mean(b), 2) if b else None)
        tab.append([k.split("_")[0], k.split("_")[1], per[k][0], len(v), r1(m, 2), r1(s_, 2)] + bands + ["yes" if w else ""])
    lad, left = (src or {}).get("ladder"), (src or {}).get("leftover")
    flags = (["overall"] if worse >= 5 else []) + list((lad or {}).get("hurts") or []) + list((left or {}).get("leans") or [])
    note = None if lad and left else "the layer ladder and the leftover check: no data tonight (battle-royale-research)"
    allm = [x[4] for x in tab]
    d = line("3a", "Ownership miss vs real", value=("%.2f (mean of nights)" % S.mean(allm)) if allm else None,
             verdict=(None if not win else ("Reading: %d of %d nights" % (len(fwd), ROLL)) if base is None
                      else (("Test it: " + ", ".join(flags)) if flags else "Keep")), nights=len(win), n=sum(x[3] for x in tab),
             window="rolling %d" % ROLL,
             baseline=(("%.2f (the first %d nights from %s)" % (base, ROLL, FWD_3A)) if base is not None else
                       "set from the first %d nights from %s (%d so far)" % (ROLL, FWD_3A, len(fwd)))
                      + "; reference %.2f (research rebuild, different measure)" % REF_3A,
             method="Each slate's largest And-One contest: the mean over every player in the lock pool of |our ownership at lock - "
                    "real|, overall and by real ownership band. \"Test it: <x>\" if the overall is worse than the baseline by more than 2 x the "
                    "night's SE on 5 of 7 nights; or a ladder step hurts on 5 of 7; or a leftover variable leans the same way on 6 of 7 "
                    "by more than 2 x SE. The verdict reads the overall, the ladder and the leftover, never the bands. Until the baseline's "
                    "7 nights exist: \"Reading\".",
             feeds="1a/1b (raw) + Gajewski; 2c/2f only through the Out set.",
             columns=["Date", "Slate", "Entries", "Players", "Miss", "SE"] + [b[0] for b in OWN_BANDS] + ["Worse > 2 SE"], rows=tab, note=note)
    d["extra"] = []
    if lad:
        d["extra"].append({"title": "Layer ladder: the miss after each step of the live chain (rebuilt at lock); a step hurts when "
                                    "it raises the miss on 5 of 7 nights",
                           "columns": ["Slate"] + list(lad.get("steps") or []),
                           "rows": (lad.get("rows") or []) + [["mean"] + list(lad.get("mean") or []),
                                                              ["nights worse than the step before"] + list(lad.get("worse_nights") or [])]})
    if lad and lad.get("rows"):
        logged = {"%s_%s" % (x[0], x[1]): x[4] for x in tab}
        g = [[x[0], logged.get(x[0]), x[-1], r1(x[-1] - logged[x[0]], 2) if logged.get(x[0]) is not None and x[-1] is not None else None]
             for x in lad["rows"]]
        d["extra"].append({"title": "Rebuilt vs logged: the live chain rebuilt at lock (the ladder's last step) against the miss logged "
                                    "at lock (own_eval); a growing gap is a post-freeze item", "columns": ["Slate", "Logged", "Rebuilt", "Gap"], "rows": g})
    if left:
        d["extra"].append({"title": "Leftover check: t of each variable in the night's regression of the live miss (ours - real); "
                                    "a variable leans when |t| > 2 the same way on 6 of 7 nights",
                           "columns": ["Slate"] + list(left.get("variables") or []), "rows": left.get("rows") or []})
    return d


# ---------- the funnel: 5a bank, 6a cut (kept), 7a entered; real top 100 within 2 ----------

def builds_by_slate():
    out = {}
    for f in sorted(glob.glob(os.path.join(E.BUILDS, "dk_bank_*.json"))):
        try:
            b = json.load(open(f))
        except (OSError, ValueError):
            continue
        k = "%s_%s" % (b.get("day"), b.get("draft_group"))
        if k not in out or (b.get("saved_at") or "") >= (out[k].get("saved_at") or ""):
            out[k] = b
    return out


def funnel(builds, tops):
    """{slate: {"5a": (hits, n), "6a": ..., "7a": ..., "by_type": {type: {...}}, "by_draw": {tag: (hits, n)}}}: each 200+ review
    contest's real top 100 (flagship: top 20 for 6a), the share within 2 players (6 of 8 shared) of the bank / kept / entered."""
    out = {}
    for key, b in builds.items():
        g = str(b.get("draft_group"))
        if g not in tops or not b.get("pool"):
            continue
        pool = b["pool"]
        cs = b.get("cut_state") or {}
        kept = (cs.get("keep") or [])[:len(cs.get("est") or cs.get("keep") or [])]
        ent = sorted({i for v in (b.get("portfolios") or {}).values() for i in v if i < len(pool)})
        nb, nk, ne = E.nearest(pool), (E.nearest([pool[i] for i in kept]) if kept else None), (E.nearest([pool[i] for i in ent]) if ent else None)
        tags = defaultdict(list)
        for i, t in enumerate(b.get("tags") or []):
            for x in (t if isinstance(t, list) else [t]):
                x = str(x)
                tags["variant" if x.startswith("variant of") else x].append(pool[i])
        nt = {t: E.nearest(L) for t, L in tags.items()}
        acc = {"5a": [0, 0], "6a": [0, 0], "7a": [0, 0]}
        by_type, by_draw = defaultdict(lambda: {"5a": [0, 0], "6a": [0, 0], "7a": [0, 0]}), defaultdict(lambda: [0, 0])
        for cid, lst in tops[g].items():
            if len(lst) < E.BANK_COVER_MIN:
                continue
            ranked = sorted(lst, key=lambda t: t[0])
            ctype = lst[0][2] or "other"
            top100, top6a = ranked[:100], ranked[:20] if ctype == "flagship" else ranked[:100]
            for arm, near, top in (("5a", nb, top100), ("6a", nk, top6a), ("7a", ne, top100)):
                if near is None:
                    continue
                h = sum(1 for _, L, _ in top if near(L) >= 6)
                acc[arm][0] += h; acc[arm][1] += len(top)
                by_type[ctype][arm][0] += h; by_type[ctype][arm][1] += len(top)
            for t, near in nt.items():
                by_draw[t][0] += sum(1 for _, L, _ in top100 if near(L) >= 6); by_draw[t][1] += len(top100)
        if acc["5a"][1]:
            out[key] = {"acc": acc, "by_type": by_type, "by_draw": by_draw}
    return out


def pct(h_n):
    return 100.0 * h_n[0] / h_n[1] if h_n and h_n[1] else None


def bin_se(h_n):
    p = h_n[0] / h_n[1]
    return 100.0 * math.sqrt(max(p * (1 - p), 1e-9) / h_n[1])


def below(h_n, base):
    """The night's coverage below the baseline by more than 2 x its binomial SE."""
    return bool(h_n and h_n[1]) and base - pct(h_n) > 2 * bin_se(h_n)


def funnel_lines(F):
    win = last(F, ROLL)
    def val(arm):
        h = sum(F[k]["acc"][arm][0] for k in win); n = sum(F[k]["acc"][arm][1] for k in win)
        return (pct((h, n)), n) if n else (None, 0)
    out = {}
    nights_rows = [[k.split("_")[0], k.split("_")[1]] + [r1(pct(F[k]["acc"][a])) for a in ("5a", "6a", "7a")] +
                   [r1(pct(F[k]["acc"]["6a"]) / pct(F[k]["acc"]["5a"]), 2) if pct(F[k]["acc"]["6a"]) is not None and pct(F[k]["acc"]["5a"]) else None]
                   for k in win]
    b5 = {k: below(F[k]["acc"]["5a"], BASE_5A) for k in win}
    b6 = {k: below(F[k]["acc"]["6a"], BASE_6A) for k in win}
    b7 = {k: below(F[k]["acc"]["7a"], BASE_7A) for k in win}
    v5, n5 = val("5a"); v6, n6 = val("6a"); v7, n7 = val("7a")
    draw = defaultdict(lambda: [0, 0])
    for k in win:
        for t, hn in F[k]["by_draw"].items():
            draw[t][0] += hn[0]; draw[t][1] += hn[1]
    out["5a"] = line("5a", "Bank coverage: real top 100 within 2", value=pc(v5), n=n5, nights=len(win), window="rolling %d" % ROLL,
                     baseline="%.1f%%" % BASE_5A,
                     verdict=("Below baseline" if sum(b5.values()) >= 5 else "Holding") if win else None,
                     method="Each 200+ contest's real top 100 lineups: the share within 2 players (6 of 8 shared) of any lineup in the "
                            "bank as saved; pooled over the window's contests. Below baseline: under %.1f%% by more than 2 x the "
                            "night's binomial SE on 5 of 7 nights." % BASE_5A,
                     feeds="1-2 (the final projection the bank is drawn from).",
                     columns=["Draw type", "Within 2 %", "Real lineups"],
                     rows=[[t, r1(pct(hn)), hn[1]] for t, hn in sorted(draw.items())])
    if win and sum(b6.values()) >= 5:
        v6verdict = "Upstream (see 5a)" if sum(1 for k in win if b6[k] and b5[k]) >= 5 else "Test it"
    else:
        v6verdict = "Keep" if win else None
    out["6a"] = line("6a", "Cut coverage: kept 2,000 vs real top 100 within 2", value=pc(v6), n=n6, nights=len(win),
                     window="rolling %d" % ROLL, baseline="%.1f%% (flagship: real top 20)" % BASE_6A, verdict=v6verdict,
                     method="The cut's kept lineups (cut_state.keep, before variants joined) against each 200+ contest's real top 100 "
                            "(a flagship contest's real top 20), within 2 players. \"Test it\" if below %.1f%% by more than 2 x the "
                            "night's binomial SE on 5 of 7 nights while 5a holds; if 5a dropped on those nights too: \"Upstream (see 5a)\"."
                            % BASE_6A,
                     feeds="5a (the bank), 3a (ownership), 4a (the field the cut is valued against).",
                     columns=["Date", "Slate", "5a %", "6a %", "7a %", "6a / 5a"], rows=nights_rows)
    tt = defaultdict(lambda: {"5a": [0, 0], "6a": [0, 0], "7a": [0, 0]})
    for k in win:
        for t, d in F[k]["by_type"].items():
            for a in d:
                tt[t][a][0] += d[a][0]; tt[t][a][1] += d[a][1]
    out["7a"] = line("7a", "Entered coverage: entered vs real top 100 within 2", value=pc(v7), n=n7, nights=len(win),
                     window="rolling %d" % ROLL, baseline="%.1f%%" % BASE_7A,
                     verdict=("Below baseline" if sum(b7.values()) >= 5 else "Holding") if win else None,
                     method="Every lineup we entered on the slate against each 200+ contest's real top 100, within 2 players. Below "
                            "baseline: under %.1f%% by more than 2 x the night's binomial SE on 5 of 7 nights." % BASE_7A,
                     feeds="6a (the kept lineups the fill picks from) and the fill rules.",
                     columns=["Type", "5a %", "6a %", "7a %", "7a / 6a"],
                     rows=[[t, r1(pct(d["5a"])), r1(pct(d["6a"])), r1(pct(d["7a"])),
                            r1(pct(d["7a"]) / pct(d["6a"]), 2) if pct(d["7a"]) is not None and pct(d["6a"]) else None] for t, d in sorted(tt.items())])
    return out


# ---------- 2g: e2 rules vs previous (cut coverage) ----------

def line_2g():
    rs = rows(os.path.join(DK, "e2_shadow_eval.csv"))
    per = defaultdict(lambda: defaultdict(list))
    for r in rs:
        if r.get("arm") in ("e2", "live") and num(r.get("top1pct_w2")) is not None:
            per["%s_%s" % (r["date"], r["draft_group"])][r["arm"]].append((num(r["top1pct_w2"]), num(r["top10_w2"]), num(r.get("top1pct_n")) or 0))
    both = sorted(k for k, d in per.items() if d.get("e2") and d.get("live"))
    fw = {"%s_%s" % (r["date"], r["draft_group"]) for r in rs if (r.get("sample") or "").startswith("forward")}
    sample = defaultdict(lambda: "in-sample", {k: "forward" for k in fw})
    tab, diffs = [], []
    for k in both:
        m = lambda a, j: S.mean(x[j] for x in per[k][a])
        d = m("e2", 0) - m("live", 0)
        if sample.get(k) == "forward":
            diffs.append(d)
        tab.append([k.split("_")[0], k.split("_")[1], sample.get(k), r1(m("live", 0)), r1(m("e2", 0)), r1(d), r1(m("live", 1)), r1(m("e2", 1))])
    fwd = [k for k in both if sample.get(k) == "forward"]
    return line("2g", "Source rules vs previous: cut coverage (e2)", value=("%+.1f pt (e2 - live, top 1%% within 2, forward)" % S.mean(diffs)) if diffs else None,
                verdict=("Reading: %d forward slates, read by %s" % (len(fwd), E2_READ_BY)), n=len(fwd), nights=len(fwd),
                window="all slates", baseline="live (previous rules)",
                method="The e2 shadow (scripts/dk_e2_shadow.py, by hand): the bank cut with the source rules vs the live cut, each "
                       "contest's real top 1%% and top 10 within 2 players. Read once at about 10 forward slates (%s), then removed." % E2_READ_BY,
                feeds="2a-2f (the rules) through the cut.",
                columns=["Date", "Slate", "Sample", "Live top1% w2", "e2 top1% w2", "e2 - live", "Live top10 w2", "e2 top10 w2"], rows=tab)


# ---------- 7b: $ net per night by contest type ----------

def line_7b(ct):
    per = defaultdict(lambda: defaultdict(lambda: [0.0, 0.0]))
    for r in rows(os.path.join(DK, "eval.csv")):
        if r.get("who") != "mine":
            continue
        k = "%s_%s" % (r["date"], r["draft_group"])
        t = ct.get(r["contest_id"])
        if not t:                       # before contest_types.csv (12-12): the three-way type, main read as mains
            import dk_contest_type as CT
            t = CT.contest_type(r["contest"], num(r.get("entries")) or 0, date=r["date"], fee=num(r.get("fee")), contest_id=r["contest_id"])
            t = "mains" if t == "main" else (t or "other")
        per[k][t][0] += num(r.get("dollars_back")) or 0.0          # cash only: a won qualifier ticket counts $0
        per[k][t][1] += num(r.get("fees")) or 0.0
    win = last(per, ROLL)
    ts = sorted({t for k in win for t in per[k]})
    tab = [[k.split("_")[0], k.split("_")[1]] + [r1(per[k][t][0] - per[k][t][1], 2) if t in per[k] else None for t in ts] +
           [r1(sum(v[0] - v[1] for v in per[k].values()), 2)] for k in win]
    net = sum(sum(v[0] - v[1] for v in per[k].values()) for k in win)
    fees = sum(sum(v[1] for v in per[k].values()) for k in win)
    season = sum(sum(v[0] - v[1] for v in d.values()) for d in per.values())
    return line("7b", "$ net per night by contest type", value="%s on $%.2f fees (season %s)" % (usd(net), fees, usd(season)) if win else None,
                verdict=None, n=len(win), nights=len(win), window="rolling %d" % ROLL, baseline="fees",
                method="Our entered lineups' cash won minus entry fees per night, by contest type (contest_types.csv); won qualifier "
                       "tickets count $0. Descriptive: no verdict.",
                feeds="Everything above.", columns=["Date", "Slate"] + ts + ["Night"], rows=tab)


# ---------- 7c: the contest-value fill side arm ----------

def line_7c():
    rs = rows(E.FILL_SHADOW_EVAL)
    per = defaultdict(lambda: defaultdict(lambda: [0.0, 0.0, 0.0, 0]))       # dollars, fees, top100 x lineups, lineups
    have = {(r["date"], r["draft_group"], r["contest_id"]) for r in rs if r["who"] == "fill_shadow_cv"}
    for r in rs:
        if r["who"] not in ("fill_shadow_cv", "entered") or (r["date"], r["draft_group"], r["contest_id"]) not in have:
            continue
        a = per["%s_%s" % (r["date"], r["draft_group"])][r["who"]]
        L = int(num(r["lineups"]) or 0)
        a[0] += num(r["dollars"]) or 0; a[1] += num(r["fees"]) or 0; a[2] += (num(r["top100"]) or 0) * L; a[3] += L
    ks = sorted(k for k in per if per[k]["fill_shadow_cv"][3] and per[k]["entered"][3])
    d = [per[k]["fill_shadow_cv"][0] - per[k]["entered"][0] for k in ks]
    tab = [[k.split("_")[0], k.split("_")[1], r1(per[k]["entered"][0], 2), r1(per[k]["fill_shadow_cv"][0], 2), r1(x, 2),
            r1(100 * per[k]["entered"][2] / per[k]["entered"][3]), r1(100 * per[k]["fill_shadow_cv"][2] / per[k]["fill_shadow_cv"][3])]
           for k, x in zip(ks, d)]
    if len(ks) < CV_READ_AT:
        verdict = "Reading at %d of %d nights" % (len(ks), CV_READ_AT)
    else:
        s = se(d)
        verdict = "Read: contest value %s a night (SE %.2f, better on %d of %d)" % (usd(S.mean(d)), s or 0, sum(1 for x in d if x > 0), len(d))
    return line("7c", "Contest-value fill (side arm)", value=("%s a night (contest value - entered)" % usd(S.mean(d))) if d else None,
                verdict=verdict, n=len(ks), nights=len(ks), window="all nights since 2026-12-16", baseline="entered (projection order)",
                method="fill_shadow_cv: the same build re-filled with contest value (FILL_CV on) on the same contests, scored on the "
                       "real standings beside what we entered (projection order). One read at %d graded nights, then the line is "
                       "removed whichever way it goes; nothing changes on the page from it." % CV_READ_AT,
                feeds="6a (the kept lineups both fills pick from).",
                columns=["Date", "Slate", "Entered $", "Contest value $", "Diff $", "Entered top 100 %", "CV top 100 %"], rows=tab)


# ---------- 8a: swap money ----------

def line_8a():
    per = defaultdict(lambda: [[], [], 0])
    for r in rows(os.path.join(DK, "swap_money.csv")):
        k = "%s_%s" % (r["date"], r.get("group") or r.get("draft_group"))
        if int(num(r.get("swapped_entries")) or 0) == 0:
            continue
        per[k][0].append(0.0 if str(r.get("ticket")) == "1" else (num(r.get("delta")) or 0.0))   # the ticket rule: $0 cash
        per[k][1].append((num(r.get("entered_pts")) or 0.0) - (num(r.get("noswap_pts")) or 0.0))
        per[k][2] += int(num(r.get("swapped_entries")) or 0)
    win = last(per, ROLL)
    neg = 0
    tab = []
    for k in win:
        ds = per[k][0]
        tot = sum(ds)
        s = S.stdev(ds) * math.sqrt(len(ds)) if len(ds) > 1 else None
        bad = s is not None and tot < -2 * s
        neg += bad
        tab.append([k.split("_")[0], k.split("_")[1], per[k][2], r1(tot, 2), r1(s, 2), r1(sum(per[k][1]), 1), "yes" if bad else ""])
    tot7 = sum(sum(per[k][0]) for k in win)
    season = sum(sum(v[0]) for v in per.values())
    return line("8a", "Swap money: swapped vs unswapped", value="%s last %d (season %s)" % (usd(tot7), len(win), usd(season)) if win else None,
                verdict=("Test it" if neg >= 5 else "Keep") if win else None, n=sum(per[k][2] for k in win), nights=len(win),
                window="rolling %d plus season" % ROLL, baseline="$0 (no swap)",
                method="Each contest's entered lineups after late swap vs the same lineups unswapped, on the real standings ($ and "
                       "points). \"Test it\" if the night's $ is negative by more than 2 x SE (SE of the night's sum over its "
                       "contests) on 5 of 7 nights.",
                feeds="1a-2f (the projection the swap reads), 3a.",
                columns=["Date", "Slate", "Swapped entries", "Swap $", "SE", "Swap points", "Below -2 SE"], rows=tab)


# ---------- the battle-royale-research lines (1b, 2a-2f, 3a, 4a): aggregates from the mirror ----------

SRC_LINES = (("1b", "Our minutes miss vs Gajewski"), ("2a", "GJ 15+: median"), ("2b", "GJ 6-15: GJ minutes x our PPM"),
             ("2c", "News check: flagged vs really out"), ("2d", "X: GJ under 6 who scored 15+"),
             ("2e", "Play on GJ 0: mean of ours / RotoWire"), ("2f", "Out: Outs who played 10+ minutes"),
             ("4a", "Pay-line miss by contest type"))


def src_lines(src, generated):
    out = {}
    for id_, name in SRC_LINES:
        d = (src or {}).get(id_)
        if d:
            out[id_] = line(id_, d.get("name") or name, **{k: v for k, v in d.items() if k in ("value", "verdict", "n", "nights", "window",
                            "baseline", "method", "feeds", "columns", "rows", "note", "extra")})
        else:
            out[id_] = line(id_, name, verdict=None, note="no data tonight: battle-royale-research did not send this line (%s)"
                            % (("tracked: " + str(src.get("status"))) if src else "no tracked aggregates in the mirror's source grades"
                               + ((", generated %s" % generated) if generated else "")))
    return out


ORDER = ["1a", "1b", "2a", "2b", "2c", "2d", "2e", "2f", "2g", "3a", "4a", "5a", "6a", "7a", "7b", "7c", "8a"]
SECTIONS = [("1", "Projection inputs", ["1a", "1b"]), ("2", "Source rules", ["2a", "2b", "2c", "2d", "2e", "2f", "2g"]),
            ("3", "Ownership", ["3a"]), ("4", "Field and pay line", ["4a"]),
            ("5-7", "Coverage funnel: bank -> cut -> entered", ["5a", "6a", "7a"]), ("7", "Money and the fill", ["7b", "7c"]),
            ("8", "Late swap", ["8a"])]


def build(mirror=None):
    import dk_scorecard as SC
    if mirror:
        os.environ["MIRROR"] = mirror
    sg = SC.source_grades() or {}
    src = sg.get("tracked") or {}
    L = {}
    L["1a"] = line_1a(night_records(), src)
    L.update(src_lines(src, sg.get("generated_at")))
    L["2g"] = line_2g()
    L["3a"] = line_3a(src.get("3a"))
    L.update(funnel_lines(funnel(builds_by_slate(), E.field_tops())))
    L["7b"] = line_7b(types())
    L["7c"] = line_7c()
    L["8a"] = line_8a()
    # Sections 1 and 2 as redesigned with Jon (2026-12-21): "Raw sources" and "What we did with them", ready-made lines from
    # battle-royale-research scripts/dk_tracked_s12.py (the lineup test, the players-who-mattered lens, last 7 against the season).
    # PREVIOUS (1a, 1b, 2a-2g above) is drawn only on a night the mirror carries no s12.
    order, sections = list(ORDER), list(SECTIONS)
    s12 = src.get("s12") or {}
    if not s12.get("sections") and os.path.exists(OUT):
        # The mirror was read before battle-royale-research published tonight's s12 (or it failed): carry the last good
        # sections 1 and 2 forward from the tracked.json in place, marked as carried, instead of falling back to PREVIOUS.
        try:
            prev = json.load(open(OUT))
            old = [x for x in prev.get("sections") or [] if x.get("id") in ("1", "2") and x.get("title") in ("Raw sources", "What we did with them")]
            if len(old) == 2:
                for x in old:
                    for d in x["lines"]:
                        if not (d.get("note") or "").startswith("carried"):
                            d["note"] = "carried from the build of %s: tonight's lines were not on the mirror yet" % (prev.get("meta") or {}).get("generated")
                s12 = {"sections": old}
        except Exception:
            pass
    if s12.get("sections"):
        keep = ("value", "verdict", "n", "nights", "window", "baseline", "method", "feeds", "columns", "rows", "note", "extra")
        new = []
        for sec in s12["sections"]:
            for d in sec["lines"]:
                L[d["id"]] = line(d["id"], d["name"], **{k: v for k, v in d.items() if k in keep})
            new.append((sec["id"], sec["title"], [d["id"] for d in sec["lines"]]))
        sections = new + [x for x in SECTIONS if x[0] not in ("1", "2")]
        order = [i for _, _, ids in sections for i in ids]
    nights = sorted({r["date"] for r in rows(os.path.join(DK, "eval.csv")) if r.get("who") == "mine"})
    return {"meta": {"title": "CBB results: what we track", "generated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
                     "through": nights[-1] if nights else None, "freeze": "CBB process frozen 2026-12-16 to the week of 2027-01-04",
                     "source_grades_at": sg.get("generated_at")},
            "sections": [{"id": s, "title": t, "lines": [L[i] for i in ids]} for s, t, ids in sections], "order": order,
            "funnel": ["5a", "6a", "7a"]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mirror")
    ap.add_argument("--out", default=OUT)
    a = ap.parse_args()
    doc = build(a.mirror)
    json.dump(doc, open(a.out, "w"), indent=1, default=lambda x: round(x, 4) if isinstance(x, float) else str(x))
    open(a.out, "a").write("\n")
    for s in doc["sections"]:
        for l in s["lines"]:
            print("  %-3s %-45s %-40s %s" % (l["id"], l["name"][:45], str(l["value"])[:40], l["verdict"] or l.get("note") or ""))


if __name__ == "__main__":
    main()
