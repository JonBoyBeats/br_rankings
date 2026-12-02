"""NBA review, section 10: the draft room, as pre-registered in analysis/nba/review/review_2026-12-01/prereg_s10.md.

Underdog publishes no pick order, slot or pick source. Seats are estimated the pod replay's way (nba_pod_replay.pod_plan):
each team's picks in round order by at-pick ADP, and each team in the snake seat that minimises the pod's total
|at-pick ADP - pick number|. That fit pulls picks toward ADP, so reaches read small.

  python3 scripts/nba_review_s10.py [--mirror ../jonboybeats/br-adp-mirror]
"""
import argparse, csv, datetime as dt, glob, itertools, json, math, os, statistics as st, sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_contests as NC        # noqa: E402
import nba_daily as D            # noqa: E402
import nba_review_s13 as S       # noqa: E402
from nba_swaps import snake      # noqa: E402

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
PERMS = list(itertools.permutations(range(6)))


def f(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def seats(ts):
    """[(seat 1..6, picks in round order [(pid, adp)])] for a 6-team pod, by the pod replay's fit."""
    plans = [sorted(((p, a) for p, a in zip(t["picks"], t["adps"]) if p), key=lambda x: (x[1] is None, x[1] or 0)) for t in ts]
    cost = [[sum(abs(a - snake(r, k, 6)) for r, (_, a) in enumerate(pl, 1) if a is not None) for k in range(1, 7)] for pl in plans]
    best = min(PERMS, key=lambda perm: sum(cost[i][perm[i]] for i in range(6)))
    return [(best[i] + 1, plans[i]) for i in range(6)]


def team_flags(seat, plan, info):
    fl = {"seat": seat, "turn": seat in (1, 6)}
    d = {}
    for r, (p, a) in enumerate(plan, 1):
        if a is not None:
            d[r] = a - snake(r, seat, 6)                     # + = taken before his ADP (a reach)
    fl["d"] = d
    for lo, hi in ((1, 2), (3, 4), (5, 6)):
        fl["reach%d%d" % (lo, hi)] = any(d.get(r, 0) >= 6 for r in (lo, hi))
        fl["value%d%d" % (lo, hi)] = any(d.get(r, 0) <= -6 for r in (lo, hi))
    # back-to-back pairs at the turns: seat 6 picks rounds 1-2, 3-4, 5-6 together; seat 1 rounds 2-3, 4-5
    pairs = [(1, 2), (3, 4), (5, 6)] if seat == 6 else [(2, 3), (4, 5)] if seat == 1 else []
    tm = lambda r: (info.get(plan[r - 1][0]) or {}) if r <= len(plan) else {}
    fl["b2b_mates"] = any(tm(x).get("team") and tm(x).get("team") == tm(y).get("team") for x, y in pairs)
    fl["b2b_game"] = any(tm(x).get("team") and tm(y).get("team") and (tm(x)["team"] == tm(y).get("team") or tm(x).get("opp") == tm(y)["team"]) for x, y in pairs)
    return fl


FLAGS = [("seat %d" % k, "STRUCTURAL", (lambda k: lambda f: f["seat"] == k)(k)) for k in range(1, 7)] + [
    ("a turn seat (1 or 6)", "STRUCTURAL", lambda f: f["turn"]),
    ("a middle seat (2-5)", "STRUCTURAL", lambda f: not f["turn"]),
    ("a reach of 6+ in rounds 1-2", "STRUCTURAL", lambda f: f["reach12"]),
    ("a reach of 6+ in rounds 3-4", "STRUCTURAL", lambda f: f["reach34"]),
    ("a reach of 6+ in rounds 5-6", "STRUCTURAL", lambda f: f["reach56"]),
    ("a value of 6+ in rounds 1-2", "STRUCTURAL", lambda f: f["value12"]),
    ("a value of 6+ in rounds 3-4", "STRUCTURAL", lambda f: f["value34"]),
    ("a value of 6+ in rounds 5-6", "STRUCTURAL", lambda f: f["value56"]),
    ("turn seat, back-to-back teammates", "STRUCTURAL", lambda f: f["b2b_mates"]),
    ("turn seat, back-to-back from one game", "STRUCTURAL", lambda f: f["b2b_game"]),
]


def night_players(date):
    out = {}
    for p in glob.glob(os.path.join(ROOT, "analysis", "nba", "daily", date + "_*_main.csv")):
        for r in csv.DictReader(open(p)):
            out[r["player_id"]] = {"team": r["team"], "opp": r.get("opp") or "", "fp": f(r.get("actual")), "etr": f(r.get("etr_last")),
                                   "am_rank": f(r.get("am_rank")), "pm_rank": f(r.get("pm_rank")), "min": f(r.get("min")),
                                   "am_built": f(r.get("am_built")), "pm_built": f(r.get("pm_built"))}
    return out


def draft_time(team, tables):
    best = None
    for t, tab in tables:
        e = [abs(a - tab[p]) for p, a in zip(team["picks"], team["adps"]) if a is not None and p in tab]
        if len(e) >= 4:
            m = sum(e) / len(e)
            if best is None or m < best[0]:
                best = (m, t)
    return best[1] if best and best[0] <= 0.05 else None


def se(v):
    return st.pstdev(v) / math.sqrt(len(v)) if len(v) > 1 else float("nan")


def main(mirror_path):
    mirror = D.Mirror(mirror_path)
    contests = [c for c in NC.load_contests() if int(c["entries"] or 0) >= S.MIN_ENTRIES and str(c["pod_size"]) == "6"]
    by_date = defaultdict(list)
    for c in contests:
        by_date[c["date"]].append(c)
    stats, dev, seatmix, board = {}, defaultdict(lambda: defaultdict(lambda: defaultdict(list))), defaultdict(list), defaultdict(list)
    for date in sorted(by_date):
        info = night_players(date)
        if not info:
            continue
        _, teams_by = NC.load_night(date)
        day0 = dt.datetime.fromisoformat(date + "T00:00:00+00:00")
        sl = next((x for x in mirror.main_slates(day0 - dt.timedelta(days=1), day0 + dt.timedelta(days=2)) if x["slate_id"] == by_date[date][0]["slate_id"]), None)
        tables = [(t, {p["player_id"]: p["adp"] for p in ps if p["adp"] is not None}) for t, ps in mirror.snapshots(sl)] if sl else []
        Sx = {"teams": 0, "flags": defaultdict(lambda: defaultdict(int)), "coh": defaultdict(int), "mine": 0, "mine_flags": defaultdict(int)}
        for c in by_date[date]:
            ts = teams_by.get(c["contest_id"]) or []
            if len(ts) < S.MIN_ENTRIES:
                continue
            n = len(ts)
            pods = defaultdict(list)
            for t in ts:
                pods[t["draft_id"]].append(t)
            for did, pt in pods.items():
                if len(pt) != 6:
                    continue
                st6 = seats(pt)
                seq = sorted(((snake(r, s, 6), i, r) for i, (s, pl) in enumerate(st6) for r in range(1, len(pl) + 1)))
                for t, (seat, plan) in zip(pt, st6):
                    fl = team_flags(seat, plan, info)
                    coh = [name for name, fn in S.COHORTS if fn(int(t["place"]), n)]
                    mine = t.get("username") == S.ME
                    Sx["teams"] += 1; Sx["mine"] += mine
                    for cn in coh:
                        Sx["coh"][cn] += 1
                    for name, kind, fn in FLAGS:
                        if fn(fl):
                            Sx["flags"][name]["Field"] += 1
                            for cn in coh:
                                Sx["flags"][name][cn] += 1
                            if mine:
                                Sx["mine_flags"][name] += 1
                    for w, on in (("Field", True), ("Top 1%", "Top 1%" in coh), ("Ours", mine)):
                        if on:
                            for r, v in fl["d"].items():
                                dev[date][w][r].append(v)
                    if mine:
                        seatmix[date].append((seat, "Top 1%" in coh))
                        # test 3: our pick against the board's best available, in estimated order
                        tm = draft_time(t, tables) if tables else None
                        if tm is None:
                            continue
                        col = "am_rank" if (sl["lock"] - tm).total_seconds() >= 3 * 3600 else "pm_rank"
                        ti = pt.index(t)
                        taken = set()
                        for pick_no, i, r in seq:
                            pid = st6[i][1][r - 1][0]
                            if i == ti:
                                for key, keep in (("pre", lambda p: True), ("played", lambda p: (info[p]["min"] or 0) > 0)):
                                    avail = [(info[p][col], p) for p in info if p not in taken and info[p][col] is not None and keep(p)]
                                    if avail:
                                        b = min(avail)[1]
                                        same = b == pid
                                        fp_l = (info[b]["fp"] - info[pid]["fp"]) if not same and pid in info and info[b]["fp"] is not None and info[pid]["fp"] is not None else (0.0 if same else None)
                                        et_l = (info[b]["etr"] - info[pid]["etr"]) if not same and pid in info and info[b]["etr"] is not None and info[pid]["etr"] is not None else (0.0 if same else None)
                                        board[(key, date)].append((r, col, same, fp_l, et_l, (info[b]["min"] or 0) <= 0))
                            taken.add(pid)
        if Sx["teams"]:
            stats[date] = Sx
    print("Section 10 data: %d slates (6-drafter contests, 900+ entries); seats estimated by the pod replay's fit\n" % len(stats))
    S.FLAGS = FLAGS
    S.report(stats)
    print("\n## Reach (+) / value (-) by round: at-pick ADP − estimated pick number, per-slate means ± SE\n")
    print("| round | field | Top 1% | ours | Top 1% − field (slates higher) |\n|---|---|---|---|---|")
    for r in range(1, 7):
        cell = {}
        for w in ("Field", "Top 1%", "Ours"):
            cell[w] = [st.mean(dev[d][w][r]) for d in dev if dev[d][w][r]]
        diff = [st.mean(dev[d]["Top 1%"][r]) - st.mean(dev[d]["Field"][r]) for d in dev if dev[d]["Top 1%"][r] and dev[d]["Field"][r]]
        print("| %d | %+.2f ± %.2f | %+.2f ± %.2f | %+.2f ± %.2f | %+.2f ± %.2f (%d of %d) |" % (
            r, st.mean(cell["Field"]), se(cell["Field"]), st.mean(cell["Top 1%"]), se(cell["Top 1%"]), st.mean(cell["Ours"]), se(cell["Ours"]),
            st.mean(diff), se(diff), sum(x > 0 for x in diff), len(diff)))
    print("\n## Our seats\n")
    allm = [s for v in seatmix.values() for s, _ in v]
    print("Our teams by seat: " + ", ".join("%d: %d" % (k, sum(1 for s in allm if s == k)) for k in range(1, 7)) + " (of %d)" % len(allm))
    print("Our top-1%% rate by seat: " + ", ".join("%d: %.2f%% (%d)" % (k, 100 * st.mean(t1 for s, t1 in [x for v in seatmix.values() for x in v] if s == k), sum(1 for s in allm if s == k))
                                                  for k in range(1, 7) if any(s == k for s in allm)))
    for key, title in (("pre", "as pre-registered"), ("played", "POST-HOC: players who didn't play taken out of the available pool")):
      dnp = [x[5] for (k, d), v in board.items() if k == key for x in v if not x[2]]
      print("\n## Our pick against the board's best available, %s (estimated order; AM lock order for teams drafted 3h+ before lock, PM lock after)\n" % title)
      print("When our pick wasn't the board's best, the board's best didn't play in %.0f%% of picks (%d)\n" % (100 * st.mean(dnp) if dnp else 0, len(dnp)))
      print("| round | picks | the board's best | value left when not: actual pts, per-slate mean ± SE (slates +) | ETR final pts (slates +) |\n|---|---|---|---|---|")
      for r in list(range(1, 7)) + [None]:
        rows = {d: [x for x in v if r is None or x[0] == r] for (k, d), v in board.items() if k == key}
        allr = [x for v in rows.values() for x in v]
        if not allr:
            continue  # noqa
        fp = [st.mean(x[3] for x in v if not x[2] and x[3] is not None) for v in rows.values() if any(not x[2] and x[3] is not None for x in v)]
        et = [st.mean(x[4] for x in v if not x[2] and x[4] is not None) for v in rows.values() if any(not x[2] and x[4] is not None for x in v)]
        print("| %s | %d | %.0f%% | %+.2f ± %.2f (%d of %d) | %+.2f ± %.2f (%d of %d) |" % (
            "all" if r is None else r, len(allr), 100 * st.mean(x[2] for x in allr),
            st.mean(fp) if fp else float("nan"), se(fp), sum(v > 0 for v in fp), len(fp), st.mean(et) if et else float("nan"), se(et), sum(v > 0 for v in et), len(et)))
    print("\n(value left = the board's best available minus our pick; + = the board's pick scored more. Pick source (autopick, queue) isn't in the exports.)")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--mirror", default=os.path.join(ROOT, "..", "jonboybeats", "br-adp-mirror"))
    main(ap.parse_args().mirror)
