"""The NBA DraftKings night record (2026-12-11; beside the NBA build bank, analysis/nba/dk/builds): one CSV per NBA Classic
slate the DK page was used on, analysis/nba/dk/<date>_<draft group>.csv, the NBA twin of CBB's analysis/cbb/dk/<date>_<draft
group>.csv (scripts/cbb_daily.py record_dk), which the NBA grading reads (dk_eval.py --sport nba).

A slate is recorded once ETR's file for it is banked (battle-royale-research data/dk/nba/sources/etr/<date>_<group>[_k].csv,
the page's own bank: the projection the page used; the last one banked) and every game on it is final. Each player on the
slate as the mirror's dk_nba_latest.json carried it last before the first game:

  at lock   salary, roster (DraftKings' positions), status, dk_avg (DraftKings' season average); fp_dk, own, ceil: ETR's
            FPTS, ProjOwn and Ceiling (the page's Proj and Own in NBA mode; public by the owner's override, 2026-12-11);
            field_own: the page's simulated field's share of him (battle-royale-research data/dk/nba/field, from
            2026-12-10; blank before); src: etr, or blank for a player ETR's file doesn't carry
  actual    min, pts, reb, ast, stl, blk, tov, tpm from ESPN's NBA box score, dd, and actual_dk: DraftKings' scoring
            (cbb_daily.dk_points: the same NBA Classic scoring, double- and triple-double bonuses in); 0 for a player whose
            team played without him

No entry, user or account is in it: the slate's players only.

  python3 scripts/nba_dk_record.py --mirror ../br-adp-mirror [--brr ../battle-royale-research] [--since 2026-12-04] [--rebuild]
"""
import argparse
import csv
import datetime as dt
import glob
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cbb_daily as C  # noqa: E402
import nba_dk_classic as K  # noqa: E402
from nba_daily import ESPN, Mirror, UTC, fetch_json, iso, pacific_day  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "analysis", "nba", "dk")
COLS = ["date", "draft_group", "dk_id", "espn", "name", "team", "game", "position", "roster", "salary", "status", "dk_avg",
        "fp_dk", "own", "ceil", "field_own", "src", "min", "pts", "reb", "ast", "stl", "blk", "tov", "tpm", "dd", "actual_dk"]
# DraftKings' NBA team codes -> ESPN's (dk.html ESPN_NBA_AB)
ESPN_AB = {"GSW": "GS", "NOP": "NO", "NYK": "NY", "PHO": "PHX", "SAS": "SA", "UTA": "UTAH", "WAS": "WSH"}
ZERO = {"min": 0, "pts": 0, "reb": 0, "ast": 0, "stl": 0, "blk": 0, "tov": 0, "tpm": 0, "dd": 0, "actual_dk": 0}


def etr_groups(brr):
    """{(date, group)} with ETR's file banked by the page."""
    out = set()
    for f in glob.glob(os.path.join(brr, "data", "dk", "nba", "sources", "etr", "*.csv")):
        m = re.match(r"(\d{4}-\d{2}-\d{2})_(\d+)(?:_\d+)?\.csv$", os.path.basename(f))
        if m:
            out.add((m.group(1), m.group(2)))
    return out


def slate_at_lock(mirror, date, g):
    """(start, slate) from dk_nba_latest.json as it stood last before the slate's start, or (None, None)."""
    day = iso(date + "T00:00:00Z")
    found = None
    for t, sha in mirror.versions("dk_nba_latest.json", day - dt.timedelta(days=1), day + dt.timedelta(days=2)):
        for s in mirror.show(sha, "dk_nba_latest.json").get("slates", []):
            if str(s.get("draft_group_id")) == str(g) and t < iso(s["start"]):
                found = (iso(s["start"]), s)
    return found or (None, None)


def events(day):
    """{"AWY@HOM" in ESPN codes: event id} for the slate's day (ET), from ESPN's NBA scoreboard."""
    out = {}
    for e in fetch_json("%s/scoreboard?dates=%s&limit=50" % (ESPN, day.replace("-", ""))).get("events", []):
        cs = e["competitions"][0]["competitors"]
        aw = next((c for c in cs if c.get("homeAway") == "away"), None)
        hm = next((c for c in cs if c.get("homeAway") == "home"), None)
        if aw and hm:
            out["%s@%s" % (aw["team"]["abbreviation"], hm["team"]["abbreviation"])] = str(e["id"])
    return out


def espn_game(game):
    a, _, h = str(game or "").partition("@")
    return "%s@%s" % (ESPN_AB.get(a, a), ESPN_AB.get(h, h))


def rows_for(date, g, slate, E, fo, boxes, evmap):
    """The record's rows, or None when a game isn't final (boxes[event] None) or has no ESPN event. E: ETR's {dk id: {fp,
    own, ceil}}; fo: the field's {dk id: share} or None; boxes: {event: cbb_daily.box() result}; evmap: {DK game: event}."""
    players = slate["players"]
    players = players.items() if isinstance(players, dict) else [(str(p["dk_id"]), p) for p in players]
    out = []
    for pid, r in sorted(players, key=lambda x: (-((E.get(x[0]) or {}).get("fp") or 0), x[0])):
        ev = evmap.get(r.get("game"))
        if not ev or boxes.get(ev) is None:
            return None
        played, _, ath = boxes[ev]
        espn = C.name_match(r, ath)
        b = (played.get(str(espn)) if espn else None) or ZERO
        e = E.get(pid) or {}
        out.append({"date": date, "draft_group": g, "dk_id": pid, "espn": espn or "", "name": r.get("name"), "team": r.get("team"),
                    "game": r.get("game"), "position": r.get("position"), "roster": r.get("roster"), "salary": r.get("salary"),
                    "status": r.get("status") or "", "dk_avg": r.get("dk_avg"), "fp_dk": e.get("fp", ""), "own": e.get("own", ""),
                    "ceil": e.get("ceil") if e.get("ceil") is not None else "", "field_own": (fo or {}).get(pid, 0.0) if fo is not None else "",
                    "src": "etr" if e else "", **{k: b.get(k, 0) for k in ZERO}})
    return out


def record(a):
    mirror, now = Mirror(a.mirror), dt.datetime.now(UTC)
    os.makedirs(OUT, exist_ok=True)
    for date, g in sorted(etr_groups(a.brr)):
        if a.since and date < a.since:
            continue
        path = os.path.join(OUT, "%s_%s.csv" % (date, g))
        if os.path.exists(path) and not a.rebuild:
            continue
        start, s = slate_at_lock(mirror, date, g)
        if not s:
            print("  NBA DK %s %s: the mirror has no version of the slate before its start" % (date, g))
            continue
        if start > now - dt.timedelta(hours=3):
            continue
        E = K.etr(K.etr_files(a.brr, date, g)[-1])
        fo = K.field_own(a.brr, date, g)
        ev = events(s.get("day") or date)
        evmap = {r.get("game"): ev.get(espn_game(r.get("game"))) for r in (s["players"].values() if isinstance(s["players"], dict) else s["players"])}
        boxes = {e: C.box(e, ESPN) for e in sorted({x for x in evmap.values() if x})}
        rows = rows_for(date, g, s, E, fo, boxes, evmap)
        if not rows:
            print("  NBA DK %s %s: not ready (a game not final, or not found on ESPN)" % (date, g))
            continue
        with open(path, "w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=COLS, extrasaction="ignore")
            w.writeheader()
            w.writerows(rows)
        print("  wrote nba/dk/%s: %d players, %d played" % (os.path.basename(path), len(rows), sum(1 for r in rows if r["min"])))


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--mirror", required=True)
    p.add_argument("--brr", default=os.path.join(os.path.dirname(ROOT), "battle-royale-research"))
    p.add_argument("--since", help="YYYY-MM-DD: only slates from this day")
    p.add_argument("--rebuild", action="store_true")
    p.add_argument("--out", help="write here instead of analysis/nba/dk (tests)")
    a = p.parse_args(argv)
    global OUT
    if a.out:
        OUT = a.out
    record(a)


if __name__ == "__main__":
    main()
