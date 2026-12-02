"""NBA review, section 10 addendum: what to do from each slot (H1-H3 and the rest), as pre-registered in
analysis/nba/review/review_2026-12-01/prereg_s10b.md. Seats are section 10's estimate (nba_review_s10.seats).

  python3 scripts/nba_review_s10b.py [--mirror ../jonboybeats/br-adp-mirror]
"""
import argparse, csv, datetime as dt, glob, math, os, re, statistics as st, sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_contests as NC        # noqa: E402
import nba_daily as D            # noqa: E402
import nba_review_s13 as S       # noqa: E402
import nba_review_s10 as T       # noqa: E402
from nba_swaps import snake      # noqa: E402

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
QD = re.compile(r"^(q|d(?!ay))", re.I)        # Questionable / Doubtful (not day-to-day)


def night(date):
    out = {}
    for p in glob.glob(os.path.join(ROOT, "analysis", "nba", "daily", date + "_*_main.csv")):
        for r in csv.DictReader(open(p)):
            out[r["player_id"]] = {"team": r["team"], "opp": r.get("opp") or "", "fp": T.f(r.get("actual")), "etr": T.f(r.get("etr_last")),
                                   "min": T.f(r.get("min")), "adp": T.f(r.get("adp_close")),
                                   "q": bool(QD.match(r.get("injury_am") or "") or QD.match(r.get("injury") or "")),
                                   "am_rank": T.f(r.get("am_rank")), "pm_rank": T.f(r.get("pm_rank")), "pos": r.get("pos") or ""}
    return out


def se(v):
    return st.pstdev(v) / math.sqrt(len(v)) if len(v) > 1 else float("nan")


def tag(m, s, up, down):
    nt = up + down
    same = up if m > 0 else down
    if not nt:
        return "NOISE"
    return "PROVEN" if abs(m) > 2 * s and same > nt / 2 else "DIRECTIONAL" if same >= 0.6 * nt else "NOISE"


def compare(by, a, b, label, out):
    """Per slate A − B on the top-1% and top-10% rates; prints a row and returns the per-slate top-1% diffs."""
    d1, d10, na, nb = {}, {}, 0, 0
    for d, rows in by.items():
        A = [r for r in rows if a(r)]; B = [r for r in rows if b(r)]
        if not A or not B:
            continue
        na += len(A); nb += len(B)
        d1[d] = st.mean(r["top1"] for r in A) - st.mean(r["top1"] for r in B)
        d10[d] = st.mean(r["top10"] for r in A) - st.mean(r["top10"] for r in B)
    if not d1:
        out.append("| %s | – | – | – | – | – |" % label); return {}
    v = list(d1.values()); up, down, tie = sum(x > 0 for x in v), sum(x < 0 for x in v), sum(x == 0 for x in v)
    m, s = st.mean(v), se(v)
    out.append("| %s | %d vs %d | %+.2f ± %.2f pts | %d up, %d down, %d tied of %d | %+.2f ± %.2f pts | %s |" % (
        label, na, nb, 100 * m, 100 * s, up, down, tie, len(v), 100 * st.mean(d10.values()), 100 * se(list(d10.values())), tag(m, s, up, down)))
    return d1


def contrast(dl, de, label, out):
    ks = [k for k in dl if k in de]
    if not ks:
        out.append("| %s | – | – | – |" % label); return
    v = [dl[k] - de[k] for k in ks]
    up, down = sum(x > 0 for x in v), sum(x < 0 for x in v)
    m, s = st.mean(v), se(v)
    out.append("| %s | %+.2f ± %.2f pts | %d up, %d down of %d | %s |" % (label, 100 * m, 100 * s, up, down, len(v), tag(m, s, up, down)))


HEAD = ["| comparison | teams (A vs B) | top-1% A − B | slates | top-10% A − B | tag |", "|---|---|---|---|---|---|"]


def build(mirror_path):
    """{date: team rows}, our board picks, and each slate's top-heaviness (also read by nba_review_s10c)."""
    mirror = D.Mirror(mirror_path)
    contests = [c for c in NC.load_contests() if int(c["entries"] or 0) >= S.MIN_ENTRIES and str(c["pod_size"]) == "6"]
    by_date = defaultdict(list)
    for c in contests:
        by_date[c["date"]].append(c)
    rows_by, board, heavy = {}, defaultdict(list), {}
    for date in sorted(by_date):
        info = night(date)
        if not info:
            continue
        e = sorted((x["etr"] for x in info.values() if x["etr"] is not None), reverse=True)
        if len(e) >= 12:
            heavy[date] = st.mean(e[:2]) - st.mean(e[2:12])
        _, teams_by = NC.load_night(date)
        day0 = dt.datetime.fromisoformat(date + "T00:00:00+00:00")
        sl = next((x for x in mirror.main_slates(day0 - dt.timedelta(days=1), day0 + dt.timedelta(days=2)) if x["slate_id"] == by_date[date][0]["slate_id"]), None)
        tables = [(t, {p["player_id"]: p["adp"] for p in ps if p["adp"] is not None}) for t, ps in mirror.snapshots(sl)] if sl else []
        etr_sorted = sorted(((-round(x["etr"]), p) for p, x in info.items() if x["etr"] is not None))
        pm_sorted = sorted(((x["pm_rank"], p) for p, x in info.items() if x["pm_rank"] is not None))
        rows = []
        for c in by_date[date]:
            ts = teams_by.get(c["contest_id"]) or []
            if len(ts) < S.MIN_ENTRIES:
                continue
            n = len(ts)
            share, _ = NC.drafted(ts, 6)
            crow = []                               # this contest's rows, for its quartiles (s10c)
            pods = defaultdict(list)
            for t in ts:
                pods[t["draft_id"]].append(t)
            for pt in pods.values():
                if len(pt) != 6:
                    continue
                st6 = T.seats(pt)
                seq = sorted(((snake(r, s, 6), i, r) for i, (s, pl) in enumerate(st6) for r in range(1, len(pl) + 1)))
                taken, top_avail, top_b = set(), {}, {}
                for _, i, r in seq:
                    pid = st6[i][1][r - 1][0]
                    best = next((-v for v, p in etr_sorted if p not in taken), None)       # highest rounded ETR still available
                    x = info.get(pid)
                    top_avail[(i, r)] = best is not None and x is not None and x["etr"] is not None and round(x["etr"]) == best
                    top_b[(i, r)] = next((p for _, p in pm_sorted if p not in taken), None) == pid if pm_sorted else None   # top of our PM board
                    taken.add(pid)
                pod_etr = [sum(info[p]["etr"] for p, _ in pl) if all(p in info and info[p]["etr"] is not None for p, _ in pl) and len(pl) == 6 else None
                           for _, pl in st6]
                pm_etr = st.mean(pod_etr) if all(v is not None for v in pod_etr) else None
                for i, (t, (seat, plan)) in enumerate(zip(pt, st6)):
                    fl = T.team_flags(seat, plan, info)
                    picks = [info.get(p) for p, _ in plan]
                    qs = [x for x in picks if x and x["q"]]
                    place = int(t["place"])
                    h = [top_avail.get((i, 2)), top_avail.get((i, 3))]
                    rows.append({"seat": seat, "early": seat <= 3, "top1": place <= math.ceil(0.01 * n), "top10": place <= math.ceil(0.10 * n),
                                 "h1_both": all(h), "h1_none": not any(h), "q": bool(qs),
                                 "q_sat": any((x["min"] or 0) <= 0 for x in qs), "r12": fl["reach12"], "r34": fl["reach34"], "r56": fl["reach56"],
                                 "b2b_mates": fl["b2b_mates"], "b2b_game": fl["b2b_game"], "mine": t.get("username") == S.ME,
                                 "q_band": min((info[p]["adp"] or 999) for p, _ in plan if p in info and info[p]["q"]) if qs else None,
                                 # for s10c
                                 "h1b_both": None if not pm_sorted else bool(top_b.get((i, 2)) and top_b.get((i, 3))),
                                 "h1b_none": None if not pm_sorted else not (top_b.get((i, 2)) or top_b.get((i, 3))),
                                 "v56": fl["value56"], "low46": any(share.get(p, 0) < 0.5 for p, _ in plan[3:6]),
                                 "noc": not any(x and x["pos"] == "C" for x in picks),
                                 "snobb": _nobb(picks),
                                 "_etr": None if pm_etr is None or pod_etr[i] is None else pod_etr[i] - pm_etr,
                                 "_clv": sum(a - info[p]["adp"] for p, a in plan if a is not None and p in info and info[p]["adp"] is not None)})
                    crow.append(rows[-1])
                    if t.get("username") == S.ME and tables:
                        tm = T.draft_time(t, tables)
                        if tm is None:
                            continue
                        col = "am_rank" if (sl["lock"] - tm).total_seconds() >= 3 * 3600 else "pm_rank"
                        tk = set()
                        for _, j, r in seq:
                            pid = st6[j][1][r - 1][0]
                            if j == i:
                                avail = [(info[p][col], p) for p in info if p not in tk and info[p][col] is not None and (info[p]["min"] or 0) > 0]
                                if avail:
                                    b = min(avail)[1]
                                    same = b == pid
                                    fp = 0.0 if same else (info[b]["fp"] - info[pid]["fp"]) if pid in info and info[b]["fp"] is not None and info[pid]["fp"] is not None else None
                                    board[date].append((seat <= 3, r, same, fp))
                            tk.add(pid)
            for key, flag in (("_etr", "etrq4"), ("_clv", "clvq4")):        # top quartile within the contest
                xs = sorted(r[key] for r in crow if r[key] is not None)
                hi = xs[int(0.75 * (len(xs) - 1))] if xs else None
                for r in crow:
                    r[flag] = None if r[key] is None or hi is None else r[key] >= hi
        if rows:
            rows_by[date] = rows
    return rows_by, board, heavy


def _nobb(picks):
    """A 2+ team stack with no opponent of a stacked team (section 9's avoid)."""
    known = [x for x in picks if x]
    teams = defaultdict(int)
    for x in known:
        teams[x["team"]] += 1
    present = set(teams)
    stacked = [tm for tm, k in teams.items() if k >= 2]
    opp = {x["team"]: x["opp"] for x in known}
    return bool(stacked) and not any(opp.get(tm) in present for tm in stacked)


def main(mirror_path):
    rows_by, board, heavy = build(mirror_path)
    out = ["Section 10 addendum data: %d slates (6-drafter contests, 900+ entries), %d teams" % (len(rows_by), sum(len(v) for v in rows_by.values())), ""]
    # 1. by slot
    out += ["## 1. By slot (each against the other five)", ""] + HEAD
    for k in range(1, 7):
        compare(rows_by, lambda r, k=k: r["seat"] == k, lambda r, k=k: r["seat"] != k, "slot %d" % k, out)
    med = st.median(heavy.values())
    out += ["", "Slate type: top-heavy = ETR's top-2 average minus its 3rd-12th average at or above the median (%.1f pts)" % med, ""] + HEAD
    for name, keep in (("top-heavy", lambda d: heavy.get(d, -1) >= med), ("flat", lambda d: d in heavy and heavy[d] < med)):
        compare({d: v for d, v in rows_by.items() if keep(d)}, lambda r: r["early"], lambda r: not r["early"], "early (1-3) − late (4-6), %s slates" % name, out)
    # 2. H1
    out += ["", "## 2. H1: slots 1-3, both turn picks (R2, R3) the highest projected available (ETR final, rounded) vs neither", ""] + HEAD
    compare(rows_by, lambda r: r["early"] and r["h1_both"], lambda r: r["early"] and r["h1_none"], "**H1: early, both turn picks top-projected vs neither**", out)
    compare(rows_by, lambda r: not r["early"] and r["h1_both"], lambda r: not r["early"] and r["h1_none"], "the same in slots 4-6 (R2/R3, not a turn there), for contrast", out)
    # 3. H2/H3
    out += ["", "## 3. H2 / H3: Q or D exposure by slot group (against no-Q teams in the same group)", ""] + HEAD
    de = compare(rows_by, lambda r: r["early"] and r["q"], lambda r: r["early"] and not r["q"], "early: Q-holders vs no Q", out)
    dl = compare(rows_by, lambda r: not r["early"] and r["q"], lambda r: not r["early"] and not r["q"], "late: Q-holders vs no Q", out)
    compare(rows_by, lambda r: r["early"] and r["q"] and not r["q_sat"], lambda r: r["early"] and not r["q"], "early: Q played vs no Q", out)
    compare(rows_by, lambda r: r["early"] and r["q_sat"], lambda r: r["early"] and not r["q"], "early: a Q sat vs no Q", out)
    compare(rows_by, lambda r: not r["early"] and r["q"] and not r["q_sat"], lambda r: not r["early"] and not r["q"], "late: Q played vs no Q", out)
    compare(rows_by, lambda r: not r["early"] and r["q_sat"], lambda r: not r["early"] and not r["q"], "late: a Q sat vs no Q", out)
    for bname, lim in (("top 12", 12), ("top 36", 36), ("top 60", 60)):
        compare(rows_by, lambda r, lim=lim: r["early"] and r["q"] and r["q_band"] <= lim, lambda r: r["early"] and not r["q"], "early: Q in the %s by ADP vs no Q" % bname, out)
        compare(rows_by, lambda r, lim=lim: not r["early"] and r["q"] and r["q_band"] <= lim, lambda r: not r["early"] and not r["q"], "late: Q in the %s by ADP vs no Q" % bname, out)
    out += ["", "**The H2/H3 contrast**: (late Q − no Q) minus (early Q − no Q), per slate (positive = a Q costs less, or pays more, from the late slots)", "",
            "| contrast | late − early | slates | tag |", "|---|---|---|---|"]
    contrast(dl, de, "Q exposure", out)
    # 4. reach by round and slot
    out += ["", "## 4. Reach of 6+ by round and slot group (against no such reach in the same group)", ""] + HEAD
    con = []
    for key, nm in (("r12", "rounds 1-2"), ("r34", "rounds 3-4"), ("r56", "rounds 5-6")):
        e_ = compare(rows_by, lambda r, key=key: r["early"] and r[key], lambda r, key=key: r["early"] and not r[key], "early: a reach in %s" % nm, out)
        l_ = compare(rows_by, lambda r, key=key: not r["early"] and r[key], lambda r, key=key: not r["early"] and not r[key], "late: a reach in %s" % nm, out)
        contrast(l_, e_, "a reach in " + nm, con)
    out += ["", "The late − early contrast (positive = a reach costs less from slots 4-6):", "", "| contrast | late − early | slates | tag |", "|---|---|---|---|"] + con
    # 5. the turn
    out += ["", "## 5. The turn: back-to-back pairs (slot 1: R2-3, R4-5; slot 6: R1-2, R3-4, R5-6)", ""] + HEAD
    for k in (1, 6):
        compare(rows_by, lambda r, k=k: r["seat"] == k and r["b2b_mates"], lambda r, k=k: r["seat"] == k and not r["b2b_mates"], "slot %d: back-to-back teammates vs not" % k, out)
        compare(rows_by, lambda r, k=k: r["seat"] == k and r["b2b_game"], lambda r, k=k: r["seat"] == k and not r["b2b_game"], "slot %d: back-to-back from one game vs not" % k, out)
    # 6. our pick vs the board's best, by slot group and round
    out += ["", "## 6. Our pick against the board's best available (played-only), by slot group and round", "",
            "| slot group | round | picks | the board's best | value left when not, actual pts (slates +) |", "|---|---|---|---|---|"]
    for grp, nm in ((True, "early 1-3"), (False, "late 4-6")):
        for r in list(range(1, 7)) + [None]:
            per = {d: [x for x in v if x[0] == grp and (r is None or x[1] == r)] for d, v in board.items()}
            allr = [x for v in per.values() for x in v]
            if not allr:
                continue
            vl = [st.mean(x[3] for x in v if not x[2] and x[3] is not None) for v in per.values() if any(not x[2] and x[3] is not None for x in v)]
            out.append("| %s | %s | %d | %.0f%% | %+.2f ± %.2f (%d of %d) |" % (nm, "all" if r is None else r, len(allr), 100 * st.mean(x[2] for x in allr),
                                                                               st.mean(vl) if vl else float("nan"), se(vl), sum(v > 0 for v in vl), len(vl)))
    out += ["", "7. Pick source (autopick, queue): not in Underdog's exports (section 10)."]
    print("\n".join(out))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--mirror", default=os.path.join(ROOT, "..", "jonboybeats", "br-adp-mirror"))
    main(ap.parse_args().mirror)
