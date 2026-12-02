"""The seat rules (operator adoption 2026-12-02, from review section 10b), logged nightly against PREVIOUS (the slates
before 2026-12-02). Seats are ESTIMATED: Underdog publishes none, so each team's seat is the snake slot that best fits
its pod's at-pick ADPs (nba_review_s10.seats). 6-drafter pods only.

  seats 1-3   round 1 = the board's best available; no reach of 6+ picks in any round
  seats 4-6   no reach of 6+ in rounds 1-4 (swings only in rounds 5-6)
  all seats   rounds 2 and 3 = the board's best available (the turn)

"The board" is the one the team drafted from: the AM lock for a team drafted 3h+ before lock (its inferred draft time,
section 5), else the PM lock. "Available" leaves out players who didn't play (a late scratch is never drafted, so he would
always read as available; section 10's caveat). A reach = at-pick ADP − estimated pick number >= 6.

  python3 scripts/nba_seat_rules.py [--mirror ../br-adp-mirror]   -> analysis/nba/report/seat_rules.csv and .md
"""
import argparse, csv, datetime as dt, glob, json, math, os, statistics as st, sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_contests as NC        # noqa: E402
import nba_daily as D            # noqa: E402
import nba_review_s10 as T       # noqa: E402
from nba_swaps import snake      # noqa: E402

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
REP = os.path.join(ROOT, "analysis", "nba", "report")
START = "2026-12-02"
ME = "jonboybeats"
COLS = ["date", "teams", "early", "late", "r1_best_early", "no_reach_early", "no_reach14_late", "turn_best", "all_rules",
        "top1", "top1_all_rules", "top1_broke"]


def slate(mirror, date):
    contests = [c for c in NC.load_contests() if c["date"] == date and str(c["pod_size"]) == "6"]
    if not contests:
        return None
    info = T.night_players(date)
    if not info:
        return None
    _, teams_by = NC.load_night(date)
    day0 = dt.datetime.fromisoformat(date + "T00:00:00+00:00")
    sl = next((x for x in mirror.main_slates(day0 - dt.timedelta(days=1), day0 + dt.timedelta(days=2)) if x["slate_id"] == contests[0]["slate_id"]), None)
    if not sl:
        return None
    tables = [(t, {p["player_id"]: p["adp"] for p in ps if p["adp"] is not None}) for t, ps in mirror.snapshots(sl)]
    if not tables:
        return None
    teams = []
    for c in contests:
        ts = teams_by.get(c["contest_id"]) or []
        n = len(ts)
        pods = defaultdict(list)
        for t in ts:
            pods[t["draft_id"]].append(t)
        for pt in pods.values():
            if len(pt) != 6 or not any(t.get("username") == ME for t in pt):
                continue
            st6 = T.seats(pt)
            seq = sorted(((snake(r, s, 6), i, r) for i, (s, pl) in enumerate(st6) for r in range(1, len(pl) + 1)))
            for i, t in enumerate(pt):
                if t.get("username") != ME:
                    continue
                seat, plan = st6[i]
                tm = T.draft_time(t, tables)
                col = "am_rank" if tm is not None and (sl["lock"] - tm).total_seconds() >= 3 * 3600 else "pm_rank"
                bcol = col.replace("_rank", "_built")
                best, onbuild, taken = {}, {}, set()
                for _, j, r in seq:
                    pid = st6[j][1][r - 1][0]
                    if j == i:
                        avail = [(info[p][col], p) for p in info if p not in taken and info[p][col] is not None and (info[p]["min"] or 0) > 0]
                        best[r] = (min(avail)[1] == pid) if avail else None
                        built = [(info[p][bcol], p) for p in info if p not in taken and info[p][bcol] is not None and (info[p]["min"] or 0) > 0]
                        onbuild[r] = bool(built) and min(built)[1] == pid
                    taken.add(pid)
                # operator adoption 2026-12-02: from START only hand reaches count; a pick that follows the board's built
                # order ((f) in the PM) is exempt from the reach rule. PREVIOUS stays as it was measured.
                hand = lambda r: date < START or not onbuild.get(r)
                reach = {r: (a - snake(r, seat, 6)) >= 6 and hand(r) for r, (_, a) in enumerate(plan, 1) if a is not None}
                early = seat <= 3
                rules = {"r1_best_early": best.get(1) if early else None,
                         "no_reach_early": (not any(reach.values())) if early else None,
                         "no_reach14_late": (not any(v for r, v in reach.items() if r <= 4)) if not early else None,
                         "turn_best": (best.get(2) and best.get(3)) if best.get(2) is not None and best.get(3) is not None else None}
                ok = [v for v in rules.values() if v is not None]
                teams.append({"early": early, "top1": int(t["place"]) <= math.ceil(0.01 * n), "all": all(ok) if ok else None, **rules})
    if not teams:
        return None
    rate = lambda k: round(st.mean(x[k] for x in teams if x[k] is not None), 3) if any(x[k] is not None for x in teams) else ""
    t1 = lambda xs: round(st.mean(x["top1"] for x in xs), 4) if xs else ""
    return {"date": date, "teams": len(teams), "early": sum(x["early"] for x in teams), "late": sum(not x["early"] for x in teams),
            "r1_best_early": rate("r1_best_early"), "no_reach_early": rate("no_reach_early"), "no_reach14_late": rate("no_reach14_late"),
            "turn_best": rate("turn_best"), "all_rules": rate("all"), "top1": t1(teams),
            "top1_all_rules": t1([x for x in teams if x["all"]]), "top1_broke": t1([x for x in teams if x["all"] is False])}


def main(mirror_path):
    mirror = D.Mirror(mirror_path)
    path = os.path.join(REP, "seat_rules.csv")
    rows = list(csv.DictReader(open(path))) if os.path.exists(path) else []
    have = {r["date"] for r in rows}
    for d in sorted({c["date"] for c in NC.load_contests()}):
        if d in have:
            continue
        try:
            r = slate(mirror, d)
        except Exception as e:          # a slate whose ADP history isn't in the clone: left for a run that has it
            print("skip %s: %s" % (d, e)); continue
        if r:
            rows.append(r)
    rows.sort(key=lambda r: r["date"])
    with open(path, "w", newline="") as fh:
        w = csv.DictWriter(fh, COLS); w.writeheader(); w.writerows(rows)
    num = lambda x: float(x) if x not in ("", None) else None
    L = ["# Seat rules, nightly (adopted 2026-12-02; section 10b)", "",
         "Our teams in 6-drafter pods. Seats are ESTIMATED (the snake slot that best fits each pod's at-pick ADPs; Underdog publishes none). "
         "The board: the AM lock for a team drafted 3h+ before lock, else the PM lock; players who didn't play left out of \"available\". "
         "A reach: 6+ picks before his ADP. From scripts/nba_seat_rules.py.", "",
         "Operator adoption (2026-12-02): from %s the log counts only HAND reaches; a pick that follows the board's built "
         "order ((f) in the PM, pm_built / am_built) is exempt from the reach rule. The PREVIOUS baseline is unchanged." % START, "",
         "| rule | PREVIOUS (before %s) | forward |" % START, "|---|---|---|"]
    for k, nm in (("r1_best_early", "seats 1-3: round 1 = the board's best"), ("no_reach_early", "seats 1-3: no reach in any round"),
                  ("no_reach14_late", "seats 4-6: no reach in rounds 1-4"), ("turn_best", "all seats: rounds 2 and 3 = the board's best"),
                  ("all_rules", "a team keeping every rule for its seat")):
        cells = []
        for keep in (lambda d: d < START, lambda d: d >= START):
            v = [num(r[k]) for r in rows if keep(r["date"]) and num(r[k]) is not None]
            cells.append("%.0f%% (%d nights)" % (100 * st.mean(v), len(v)) if v else "–")
        L.append("| %s | %s | %s |" % (nm, cells[0], cells[1]))
    L += ["", "## By night", "", "| date | our teams (seats 1-3 / 4-6) | R1 best (1-3) | no reach (1-3) | no reach R1-4 (4-6) | R2-3 best | all rules | top 1%: keeping all / broke one |",
          "|---|---|---|---|---|---|---|---|"]
    pc = lambda x: "–" if x in ("", None) else "%.0f%%" % (100 * float(x))
    for r in rows:
        L.append("| %s%s | %s (%s / %s) | %s | %s | %s | %s | %s | %s / %s |" % (
            r["date"], "" if r["date"] >= START else " (PREVIOUS)", r["teams"], r["early"], r["late"], pc(r["r1_best_early"]), pc(r["no_reach_early"]),
            pc(r["no_reach14_late"]), pc(r["turn_best"]), pc(r["all_rules"]),
            "–" if r["top1_all_rules"] in ("", None) else "%.1f%%" % (100 * float(r["top1_all_rules"])),
            "–" if r["top1_broke"] in ("", None) else "%.1f%%" % (100 * float(r["top1_broke"]))))
    open(os.path.join(REP, "seat_rules.md"), "w").write("\n".join(L) + "\n")
    print("\n".join(L[:12]))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--mirror", default=os.path.join(ROOT, "..", "br-adp-mirror"))
    main(ap.parse_args().mirror)
