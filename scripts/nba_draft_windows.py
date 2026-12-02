"""The draft-window forward test (analysis/nba/review/review_2026-12-01/prereg_draft_windows.md): per main slate and
window (early 8h+ / mid 3-8h / late under 3h before lock, from inferred draft times), ours against the field, our mix
against the 45 / 15 / 40 target, and the 9am auto-drafts' refresh tag. PREVIOUS = the slates before 2026-12-01.

  python3 scripts/nba_draft_windows.py [--mirror ../br-adp-mirror] [--all]
    -> analysis/nba/report/draft_windows.csv, draft_windows_mix.csv and draft_windows.md
  Slates already in the CSV are kept; only new ones are computed (the nightly mirror clone holds a week of history).
"""
import argparse, csv, datetime as dt, glob, gzip, json, math, os, statistics as st, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_contests as NC        # noqa: E402
import nba_daily as D            # noqa: E402
import nba_review_s4_s5 as W     # noqa: E402

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
REP = os.path.join(ROOT, "analysis", "nba", "report")
DAILY = os.path.join(ROOT, "analysis", "nba", "daily")
START = "2026-12-01"
F_FROM = "2026-12-02"     # the PM default (f) from this slate: takes against its built order
TARGET = {"early": 0.45, "mid": 0.15, "late": 0.40}
COLS = ["date", "window", "who", "teams", "top1", "fin", "payout", "clv_q4", "clv_t12", "clv_t36", "clv_t60", "clv_all"]
MIX = ["date", "ours", "early", "mid", "late", "off_target", "count_note", "mid_refreshed", "mid_stale", "mid_cant_tell",
       "pm_etr_agree", "pm_takes_untagged", "pm_takes_tagged"]


def pm_etr(slates):
    """{date: (share of countable PM decision pairs where the PM lock agrees with rounded ETR, untagged takes, tagged takes)}
    (the PM = ETR forward test, prereg_pm_etr.md as amended 2026-12-01): ETR at the PM lock (etr_pm, else its last upload)
    rounded to whole points, ADP inside a whole number. A pair counts only when its two players' rounded ETR differ, or
    they're equal but sit in different tiers at the lock (a move across a tier line); reordering inside one whole number
    in one tier is never a take."""
    import nba_report as R
    out = {}
    for x in slates:
        rows = x["rows"]
        e = lambda r: r["etr_pm"] if r.get("etr_pm") is not None else r["etr_last"]
        p = [r for r in R.pool(rows, R.PM) if r["pm_rank"] is not None and e(r) is not None]
        # from 2026-12-02 (the PM default (f), prereg_pm_etr.md): the reference is (f)'s built order (pm_built); before it,
        # ETR rounded with ADP inside a whole number. Either way a pair counts only across whole numbers or a tier line.
        built = x["date"] >= F_FROM and any(r.get("pm_built") is not None for r in p)
        agree = untag = tag = 0
        for i in range(len(p)):
            for j in range(i + 1, len(p)):
                a, b = p[i], p[j]
                if not R.is_decision(a, b, R.PM):
                    continue
                ra, rb = int(e(a) + 0.5), int(e(b) + 0.5)
                cross_tier = a.get("pm_tier") is not None and b.get("pm_tier") is not None and a["pm_tier"] != b["pm_tier"]
                if built:
                    if a.get("pm_built") is None or b.get("pm_built") is None or (ra == rb and not cross_tier):
                        continue
                    ok = (a["pm_rank"] < b["pm_rank"]) == (a["pm_built"] < b["pm_built"])
                elif ra != rb:
                    ok = (a["pm_rank"] < b["pm_rank"]) == (ra > rb)
                elif cross_tier:
                    ok = (a["pm_rank"] < b["pm_rank"]) == (a["adp_close"] < b["adp_close"])
                else:
                    continue
                if ok:
                    agree += 1
                elif a.get("injury") or b.get("injury"):
                    tag += 1
                else:
                    untag += 1
        if agree + untag + tag:
            out[x["date"]] = (round(agree / (agree + untag + tag), 3), untag, tag)
    return out


def refresh_tags(date, rows, meta):
    """{id(row): tag} for our mid-window teams (the pre-registered rank-sum test on the board's saved orders)."""
    paths = glob.glob(os.path.join(DAILY, date + "_*_orders.json.gz"))
    mpath = glob.glob(os.path.join(DAILY, date + "_*_main.csv"))
    m = meta.get(os.path.basename(mpath[0])) if mpath else None
    orders = json.load(gzip.open(paths[0])) if paths else []
    t_first = dt.datetime.fromisoformat(m["etr_first"]["at"].replace("Z", "+00:00")) if m and m.get("etr_first") else None
    at = lambda o: dt.datetime.fromisoformat(o["at"].replace("Z", "+00:00"))
    out = {}
    for r in rows:
        if not (r["mine"] and r["bucket"] == "mid"):
            continue
        pre = [o for o in orders if t_first and at(o) < t_first]
        post = [o for o in orders if t_first and t_first <= at(o) <= r["t_end"]]
        if not pre or not post:
            out[id(r)] = "cant_tell"; continue
        def rsum(o):
            pos = {p: i + 1 for i, p in enumerate(o["order"])}
            return sum(pos.get(p, len(o["order"]) + 1) for p in r["picks"])
        a, b = rsum(pre[-1]), rsum(post[-1])
        out[id(r)] = "refreshed" if b <= a - 6 else "stale" if a <= b - 6 else "cant_tell"
    return out


def slate_rows(mirror, date, meta):
    s = W.slate(mirror, date, meta)
    if not s or not s["rows"]:
        return None, None
    cr = s["close_rank"]
    timed = [r for r in s["rows"] if r["time"] is not None]
    out = []
    for win in W.BUCKETS + ("all",):
        for who, fn in (("ours", lambda r: r["mine"]), ("field", lambda r: not r["mine"])):
            xs = [r for r in timed if fn(r) and (win == "all" or r["bucket"] == win)]
            if not xs:
                continue
            rec = {"date": date, "window": win, "who": who, "teams": len(xs), "top1": round(st.mean(r["top1"] for r in xs), 5),
                   "fin": round(st.mean(r["fin"] for r in xs), 4), "payout": round(st.mean(r["payout"] for r in xs), 3),
                   "clv_q4": round(st.mean(r["clv_q4"] for r in xs), 4)}
            for key, lim in (("clv_t12", 12), ("clv_t36", 36), ("clv_t60", 60), ("clv_all", None)):
                v = [x for r in xs for p, x in r["pick_clv"] if lim is None or cr.get(p, 999) <= lim]
                rec[key] = round(st.mean(v), 3) if v else ""
            out.append(rec)
    mine = [r for r in timed if r["mine"]]
    mix = None
    if mine:
        sh = {b: sum(r["bucket"] == b for r in mine) / len(mine) for b in W.BUCKETS}
        tags = refresh_tags(date, timed, meta)
        mix = {"date": date, "ours": len(mine), **{b: round(sh[b], 3) for b in W.BUCKETS},
               "off_target": int(any(abs(sh[b] - TARGET[b]) > 0.15 for b in W.BUCKETS)),
               "count_note": "" if 60 <= len(mine) <= 80 else "outside 60-80 (pulled contests only)",
               "mid_refreshed": sum(v == "refreshed" for v in tags.values()), "mid_stale": sum(v == "stale" for v in tags.values()),
               "mid_cant_tell": sum(v == "cant_tell" for v in tags.values())}
    return out, mix


def read(path):
    return list(csv.DictReader(open(path))) if os.path.exists(path) else []


def se(v):
    return st.pstdev(v) / math.sqrt(len(v)) if len(v) > 1 else float("nan")


def report(rows, mixes):
    num = lambda x: float(x) if x not in ("", None) else None
    by = {}
    for r in rows:
        by[(r["date"], r["window"], r["who"])] = r
    dates = sorted({r["date"] for r in rows})
    L = ["# Draft windows: the forward test (from %s)" % START, "",
         "Pre-registered in [prereg_draft_windows.md](../review/review_2026-12-01/prereg_draft_windows.md). Windows by hours before "
         "lock from inferred draft times: early 8h+, mid 3-8h, late under 3h. Target mix 45 / 15 / 40; PREVIOUS 19.9 / 8.5 / 71.6. "
         "From scripts/nba_draft_windows.py.", ""]
    fwd_n = sum(1 for m in mixes if m["date"] >= START)
    L += ["Forward slates so far: %d of 10 for the review." % fwd_n, "", "## Ours − field, PREVIOUS vs forward (per-slate means ± SE)", "",
          "| window | period | slates | finish (lower = better) | ours better on | top-1% rate | payout/entry | our CLV Q4 | field CLV Q4 |",
          "|---|---|---|---|---|---|---|---|---|"]
    for win in W.BUCKETS + ("all",):
        for name, keep in (("PREVIOUS", lambda d: d < START), ("forward", lambda d: d >= START)):
            dd = [d for d in dates if keep(d) and (d, win, "ours") in by and (d, win, "field") in by]
            if not dd:
                L.append("| %s | %s | 0 | – | – | – | – | – | – |" % (win, name)); continue
            diff = lambda k: [num(by[(d, win, "ours")][k]) - num(by[(d, win, "field")][k]) for d in dd]
            fin = diff("fin")
            L.append("| %s | %s | %d | %+.3f ± %.3f | %d of %d | %+.2f ± %.2f pts | %+.2f ± %.2f | %.1f%% | %.1f%% |" % (
                win, name, len(dd), st.mean(fin), se(fin), sum(x < 0 for x in fin), len(fin),
                100 * st.mean(diff("top1")), 100 * se(diff("top1")), st.mean(diff("payout")), se(diff("payout")),
                100 * st.mean(num(by[(d, win, "ours")]["clv_q4"]) for d in dd), 100 * st.mean(num(by[(d, win, "field")]["clv_q4"]) for d in dd)))
    L += ["", "## Our mix by night", "", "PM = ETR adherence (prereg_pm_etr.md): the share of PM decision pairs where your PM lock agrees with ETR's "
          "order, and the takes off it (untagged = off the rule; tagged = a read on an injury tag). More than 5 untagged takes is flagged from %s (PREVIOUS: median 94%% agreement, 22 untagged takes; pairs inside one whole number of ETR in one tier never count)." % START, "",
          "| date | our teams | early | mid | late | off target | 9am refresh: refreshed / stale / can't tell | PM lock agrees with ETR | takes: untagged / tagged | note |",
          "|---|---|---|---|---|---|---|---|---|---|"]
    for m in mixes:
        ag = m.get("pm_etr_agree")
        agc = "–" if ag in ("", None) else ("%.0f%%" % (100 * float(ag))) + (" **off rule**" if m["date"] >= START and int(m["pm_takes_untagged"]) > 5 else "")
        L.append("| %s%s | %s | %.0f%% | %.0f%% | %.0f%% | %s | %s / %s / %s | %s | %s / %s | %s |" % (
            m["date"], "" if m["date"] >= START else " (PREVIOUS)", m["ours"], 100 * float(m["early"]), 100 * float(m["mid"]), 100 * float(m["late"]),
            "**yes**" if str(m["off_target"]) == "1" else "no", m["mid_refreshed"], m["mid_stale"], m["mid_cant_tell"],
            agc, m.get("pm_takes_untagged", ""), m.get("pm_takes_tagged", ""), m["count_note"]))
    L += ["", "## CLV per pick by band, forward (ours / field)", "", "| window | top 12 | top 36 | top 60 | full |", "|---|---|---|---|---|"]
    for win in W.BUCKETS + ("all",):
        dd = [d for d in dates if d >= START and (d, win, "ours") in by and (d, win, "field") in by]
        cells = []
        for k in ("clv_t12", "clv_t36", "clv_t60", "clv_all"):
            o = [num(by[(d, win, "ours")][k]) for d in dd if num(by[(d, win, "ours")][k]) is not None]
            f_ = [num(by[(d, win, "field")][k]) for d in dd if num(by[(d, win, "field")][k]) is not None]
            cells.append("%+.2f / %+.2f" % (st.mean(o), st.mean(f_)) if o and f_ else "–")
        L.append("| %s | %s |" % (win, " | ".join(cells)))
    L += ["", "DK Battle Royale: the DK exports have no draft times or at-pick ADP, so no by-window split from them (all late by plan)."]
    open(os.path.join(REP, "draft_windows.md"), "w").write("\n".join(L) + "\n")
    return L


def main(mirror_path, redo):
    mirror = D.Mirror(mirror_path)
    meta = json.load(open(os.path.join(DAILY, "meta.json")))
    rp, mp = os.path.join(REP, "draft_windows.csv"), os.path.join(REP, "draft_windows_mix.csv")
    rows, mixes = ([], []) if redo else (read(rp), read(mp))
    have = {r["date"] for r in rows}
    for d in sorted({c["date"] for c in NC.load_contests()}):
        if d in have:
            continue
        try:
            out, mix = slate_rows(mirror, d, meta)
        except Exception as e:           # a slate whose ADP history isn't in the clone: left for a run that has it
            print("skip %s: %s" % (d, e)); continue
        if out:
            rows += out
        if mix:
            mixes.append(mix)
    import nba_report as R
    adh = pm_etr(R.load())
    for m in mixes:                       # recomputed every run from the daily record (cheap)
        a = adh.get(m["date"])
        m["pm_etr_agree"], m["pm_takes_untagged"], m["pm_takes_tagged"] = a if a else ("", "", "")
    rows.sort(key=lambda r: (r["date"], r["window"], r["who"])); mixes.sort(key=lambda m: m["date"])
    for path, cols, data in ((rp, COLS, rows), (mp, MIX, mixes)):
        with open(path, "w", newline="") as fh:
            w = csv.DictWriter(fh, cols); w.writeheader(); w.writerows(data)
    print("\n".join(report(rows, mixes)[:20]))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--mirror", default=os.path.join(ROOT, "..", "br-adp-mirror"))
    ap.add_argument("--all", action="store_true", help="recompute every slate")
    a = ap.parse_args()
    main(a.mirror, a.all)
