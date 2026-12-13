"""College basketball daily record: one CSV per slate, our projection against what happened.

For every CBB slate that locked, each player our projection covered on its teams:

  at lock   adp_close: his last ADP before lock (blank: not priced); fp: our projection as
            it stood at lock (the mirror's cbb_morning.json, battle-royale-research
            scripts/cbb_nightly.py); fp_base: the same without EvanMiya; ud: Underdog's
            projection; src: what it was built from (box: a college season behind him,
            miya / miya+ud: a newcomer started from EvanMiya, ud / ud+box: from Underdog);
            min_proj and ppm_proj: the minutes and points per minute it multiplied;
            miya_ppm, bpr_rank: EvanMiya's part; spread, ou: his game's line
  actual    min, pts, reb, ast, stl, blk, tov from ESPN's box score and actual in Underdog
            points (the NBA's scoring: points 1, rebounds 1.2, assists 1.5, steals and
            blocks 3, turnovers -1); 0 for a player whose team played without him

DraftKings (analysis/cbb/dk/<date>_<draft group>.csv): every player we projected on each DraftKings Classic slate
that started, from the mirror's dk_cbb_morning.json as it stood just before the first game (the rows the DK page
used): salary, fp_dk (ours in DraftKings points, with the double-double bonus at p_dd), fp_base_dk (without
EvanMiya), dk_avg (DraftKings' season average, the number the field sees), min_proj (after the 200-minute cap) and
min_raw (before), miss_dk and fragile (fragility), bpr_rank, status, own (projected ownership, dk_cbb_field.json: the live, corrected value; own_raw before the 2026-11-24 correction);
then the box score and actual_dk: DraftKings' scoring, +1.5 a double-double (two of points, rebounds, assists,
steals, blocks at 10+), +3 a triple-double on top (DraftKings lists both bonuses; whether they stack is
unconfirmed, and triple-doubles were 7 in 37,405 college player-games of 2025-26). Then, for the projection audit
(dk_eval.py audit): dk_last5 (his last 5 games' DraftKings points before the slate, from 2026-11-17 on), min_last5 and
min_avg (his minutes, last 5 and this season, for the minutes-change split). From 2026-11-25: ruler_min, ruler_fp,
ruler_fp_gate and own_ruler (the frozen ruler-2026-11-23, battle-royale-research cbb_ruler.py; empty before) and
ver_<arm>, each arm's version that night (scripts/dk_arms.py), for the scorecard (dk_eval.py scorecard).

  python3 scripts/cbb_daily.py record --mirror ../br-adp-mirror [--since 2026-11-03] [--rebuild]   (both sites)
  python3 scripts/cbb_daily.py report [--since 2026-11-03] [--date 2026-11-03]

report grades both sites. Underdog: last night and every slate on file: mean error and bias of ours, ours
without EvanMiya and Underdog's on the players who played, overall, drafted only and by
src; where ours missed (minutes, and points per minute in the minutes played); and last
night's misses of MISS_PTS+. DraftKings: ours, ours without EvanMiya and DraftKings' average against what
DraftKings paid, by build and salary; fragility (expected against actual miss, fragile against the rest);
double-doubles expected against had; EvanMiya's rank bands; the misses. Then the one projection under both:
its minutes and points per minute over every player either site carried. EvanMiya's November trial is
decided on it; the college morning report (.claude/skills/cbb-morning-report) reads it.
"""
import argparse
import csv
import datetime as dt
import glob
import json
import os
import re
import statistics as S
import unicodedata
import sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(__file__))
import dk_arms  # noqa: E402
from nba_daily import ET, Mirror, UTC, at_pt, fetch_json, iso, pacific_day, unshallow  # noqa: E402

OUT = os.path.join(os.path.dirname(__file__), "..", "analysis", "cbb", "daily")
DK_OUT = os.path.join(os.path.dirname(__file__), "..", "analysis", "cbb", "dk")
SLATE_CSV = re.compile(r"\d{4}-\d{2}-\d{2}_\d+\.csv$")
ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball"
MISS_PTS = 8                # a miss worth writing up: ours off by this many points
SCORING = {"PTS": 1, "REB": 1.2, "AST": 1.5, "STL": 3, "BLK": 3, "TO": -1}
COLS = ["date", "slate", "player_id", "name", "team", "adp_close", "src", "fp", "fp_base", "ud", "min_proj", "ppm_proj",
        "miya_ppm", "bpr_rank", "missed", "spread", "ou", "min", "pts", "reb", "ast", "stl", "blk", "tov", "actual"]
DK_COLS = ["date", "draft_group", "dk_id", "espn", "name", "team", "game", "position", "salary", "src", "status", "fp_dk", "fp_base_dk",
           "dk_avg", "value", "own", "fp", "min_proj", "min_raw", "ppm_proj", "miss_dk", "fragile", "p_dd", "bpr_rank", "missed",
           "spread", "ou", "min", "pts", "reb", "ast", "stl", "blk", "tov", "tpm", "dd", "actual", "actual_dk",
           "dk_last5", "min_last5", "min_avg", "own_raw", "min_old", "old_fp", "old_ppm",
           # the frozen ruler (battle-royale-research cbb_ruler.py, ruler-2026-11-23; logged from 2026-11-25) and each arm's
           # live version on the slate (scripts/dk_arms.py)
           "ruler_min", "ruler_fp", "ruler_fp_gate", "own_ruler"] + ["ver_" + a for a in dk_arms.ARMS] + [
           # games played this season at lock (2026-11-28: the scorecard's games-played split; analysis/cbb/dk/gp_at_lock.csv
           # holds it for the records written before this column)
           "gp"]


def dk_points(a):
    """DraftKings' points for a box line, bonuses in (see the docstring)."""
    n10 = sum(a[k] >= 10 for k in ("pts", "reb", "ast", "stl", "blk"))
    return round(a["pts"] + 0.5 * a["tpm"] + 1.25 * a["reb"] + 1.5 * a["ast"] + 2 * a["stl"] + 2 * a["blk"] - 0.5 * a["tov"]
                 + 1.5 * (n10 >= 2) + 3 * (n10 >= 3), 2)


def slates(mirror, since, until):
    """Every CBB slate that locked in [since, until]."""
    found = {}
    for _, sha in mirror.versions("cbb_latest.json", since - dt.timedelta(days=2), until):
        for s in mirror.show(sha, "cbb_latest.json").get("slates", []):
            lock = iso(s["cutoff"])
            if since <= lock <= until:
                found[s["slate_id"]] = {"slate_id": s["slate_id"], "label": s["label"], "lock": lock}
    return sorted(found.values(), key=lambda s: s["lock"])


def at_lock(mirror, file, slate):
    """The file as it stood at lock, or None."""
    v = mirror.versions(file, slate["lock"] - dt.timedelta(days=2), slate["lock"])
    return mirror.show(v[-1][1], file) if v else None


def box(event, base=None):
    """{espn athlete id: {min, pts, ...}} for a final game, plus the team ids that played and the box score's athletes
    [{id, name, jersey, team}] (did-not-plays too: the name fallback, name_match); None if not final.

    Not final also covers a game ESPN marks completed before its player box score is posted (2026-12-10): a competitor
    with no stat line at all. PSU@MSST on 2026-11-27 (event 401929289) was served that way for days (the box-score cache
    battle-royale-research data/cbb/box holds it with no players, fetched 2026-12-01), and the record wrote every player
    in it as 0 minutes and 0 points."""
    s = fetch_json(f"{base or ESPN}/summary?event={event}")      # base: the NBA's ESPN for the NBA DK record (nba_dk_record.py)
    comp = (s.get("header") or {}).get("competitions", [{}])[0]
    if not ((comp.get("status") or {}).get("type") or {}).get("completed"):
        return None
    out, teams, ath, lined = {}, set(), [], set()
    for team in (s.get("boxscore") or {}).get("players", []):
        teams.add(str(team["team"]["id"]))
        st = team["statistics"][0] if team.get("statistics") else {"athletes": [], "names": []}
        for a in st["athletes"]:
            x = a.get("athlete") or {}
            if x.get("id"):
                ath.append({"id": str(x["id"]), "name": x.get("displayName") or "", "jersey": x.get("jersey") or "",
                            "team": (team.get("team") or {}).get("abbreviation") or ""})
            v = dict(zip(st["names"], a.get("stats") or []))
            if a.get("didNotPlay") or not v:
                continue
            try:
                row = {"min": float(v["MIN"]), "pts": float(v["PTS"]), "reb": float(v["REB"]), "ast": float(v["AST"]),
                       "stl": float(v["STL"]), "blk": float(v["BLK"]), "tov": float(v["TO"]),
                       "tpm": float(str(v.get("3PT") or "0-0").split("-")[0] or 0)}
            except (KeyError, ValueError):
                continue
            row["actual"] = round(sum(row[k] * w for k, w in zip(("pts", "reb", "ast", "stl", "blk", "tov"), SCORING.values())), 1)
            row["actual_dk"] = dk_points(row)
            row["dd"] = int(sum(row[k] >= 10 for k in ("pts", "reb", "ast", "stl", "blk")) >= 2)
            out[str(a["athlete"]["id"])] = row
            lined.add(str(team["team"]["id"]))
    played_in = {str((c.get("team") or {}).get("id") or c.get("id")) for c in comp.get("competitors") or []} or teams
    if not played_in or played_in - lined:
        return None             # final, but a team's player box score isn't posted yet
    return out, teams, ath


def norm(s):
    """dk_swap.js norm: accents folded, lowercase, suffixes and punctuation dropped."""
    s = unicodedata.normalize("NFD", str(s or ""))
    s = "".join(ch for ch in s if not unicodedata.combining(ch)).lower()
    s = re.sub(r"\b(jr|sr|ii|iii|iv|v)\b\.?", "", s)
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def name_match(r, ath):
    """dk_swap.js nameMatch: a card's ESPN athlete in the game's box score by name, then first initial + last name, the
    team breaking a tie; None unless exactly one. (The page's live points and dk_lateswap_study.py do the same for a
    card with no ESPN id, 2026-11-24; the record took it on 2026-12-10.)"""
    nm = norm(r.get("name"))
    c = [a for a in ath if norm(a["name"]) == nm]
    if len(c) != 1:
        w = nm.split(" ")
        if not c:
            c = [a for a in ath if norm(a["name"]).split(" ")[-1:] == w[-1:] and norm(a["name"])[:1] == nm[:1]]
        if len(c) > 1 and r.get("team"):
            t = [a for a in c if a["team"] and a["team"].upper() == str(r["team"]).upper()]
            c = t or c
    return c[0]["id"] if len(c) == 1 else None


def events_by_opp(day):
    """{opponent's ESPN abbreviation: event id} for a day, for rows made before the projection carried its event."""
    out = {}
    for d in (day, day + dt.timedelta(days=1)):
        for e in fetch_json(f"{ESPN}/scoreboard?dates={d:%Y%m%d}&groups=50&limit=500").get("events", []):
            for c in e["competitions"][0]["competitors"]:
                out.setdefault(c["team"].get("abbreviation"), e["id"])
    return out


def build(mirror, slate):
    latest, morning = at_lock(mirror, "cbb_latest.json", slate), at_lock(mirror, "cbb_morning.json", slate)
    if not latest or not morning:
        return None
    s = next((x for x in latest["slates"] if x["slate_id"] == slate["slate_id"]), None)
    if not s:
        return None
    adp = {p["player_id"]: p["adp"] for p in s["players"]}
    teams = {p["team"] for p in s["players"]}
    rows = {pid: r for pid, r in morning["players"].items() if r.get("team") in teams}
    if not teams and slate["slate_id"] in (morning.get("slates") or []):
        rows = dict(morning["players"])     # a slate no one priced (no contest): every player we projected for it
    day = slate["lock"].astimezone(ET).date()
    need_scoreboard = any(not r.get("event") for r in rows.values())
    by_opp = events_by_opp(day) if need_scoreboard else {}
    boxes = {}
    out = []
    for pid, r in sorted(rows.items(), key=lambda x: -(x[1].get("fp") or 0)):
        ev = r.get("event") or by_opp.get(r.get("opp"))
        if not ev:
            continue
        if ev not in boxes:
            boxes[ev] = box(ev)
        if boxes[ev] is None:
            return None                     # a game not final yet: build the slate next run
        played = boxes[ev][0]
        a = played.get(str(r.get("espn"))) if r.get("espn") else None
        if not a and not r.get("espn"):
            continue                        # not matched to ESPN: his night can't be read
        a = a or {"min": 0, "pts": 0, "reb": 0, "ast": 0, "stl": 0, "blk": 0, "tov": 0, "actual": 0}
        out.append({"date": pacific_day(slate["lock"]), "slate": slate["label"], "player_id": pid, "name": r.get("name"),
                    "team": r.get("team"), "adp_close": adp.get(pid, ""), "src": r.get("src"), "fp": r.get("fp"),
                    "fp_base": r.get("fp_base", r.get("fp") if r.get("miya_ppm") is None else ""), "ud": r.get("ud") or "",
                    "min_proj": r.get("min", ""), "ppm_proj": r.get("ppm", ""), "miya_ppm": r.get("miya_ppm", ""),
                    "bpr_rank": r.get("bpr_rank", ""), "missed": r.get("missed", ""), "spread": r.get("spread", ""), "ou": r.get("ou", ""), **a})
    return out


def record(a):
    now = dt.datetime.now(UTC)
    since = at_pt(a.since, 0) if a.since else at_pt(pacific_day(now - dt.timedelta(days=3)), 0)
    os.makedirs(OUT, exist_ok=True)
    unshallow(a.mirror)          # the graders after this read every slate (2026-12-13)
    mirror = Mirror(a.mirror)
    for slate in slates(mirror, since, now - dt.timedelta(hours=3)):
        path = os.path.join(OUT, "%s_%s.csv" % (pacific_day(slate["lock"]), slate["label"].replace("cbb_", "")))
        if os.path.exists(path) and not a.rebuild:
            continue
        rows = build(mirror, slate)
        if not rows:
            print("  %s: not ready (no projection at lock, or a game not final)" % slate["label"])
            continue
        with open(path, "w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=COLS, extrasaction="ignore")
            w.writeheader()
            w.writerows(rows)
        print("  wrote %s: %d players, %d played" % (os.path.basename(path), len(rows), sum(1 for r in rows if r["min"])))
    record_dk(a, mirror, since, now)


def dk_slates(mirror, since, until):
    """Every DraftKings slate that started in [since, until]: {draft group: (start, its entry in dk_cbb_morning.json
    as it stood last before the start, projected ownership then)}."""
    found = {}
    for t, sha in mirror.versions("dk_cbb_morning.json", since - dt.timedelta(days=2), until):
        for s in mirror.show(sha, "dk_cbb_morning.json").get("slates", []):
            start = iso(s["start"])
            if since <= start <= until and t < start and not s.get("locked"):
                found[s["draft_group_id"]] = (start, s, t)
    out = {}
    for g, (start, s, t) in found.items():
        own, raw, ruler = {}, {}, {}
        for ft, fsha in mirror.versions("dk_cbb_field.json", t - dt.timedelta(days=1), start):
            f = mirror.show(fsha, "dk_cbb_field.json").get("slates", {}).get(str(g)) or {}
            own = f.get("own", own)
            raw = f.get("own_raw", f.get("own", raw))      # before the ownership correction (2026-11-24); the same before it
            ruler = f.get("own_ruler", ruler)               # the frozen ruler's (from 2026-11-25, drawn near lock)
        out[g] = (start, s, own, raw, ruler)
    return out


def record_dk(a, mirror, since, now):
    os.makedirs(DK_OUT, exist_ok=True)
    for g, (start, s, own, own_raw, own_ruler) in sorted(dk_slates(mirror, since, now - dt.timedelta(hours=3)).items()):
        path = os.path.join(DK_OUT, "%s_%s.csv" % (pacific_day(start), g))
        if os.path.exists(path) and not a.rebuild:
            continue
        boxes, out, ready = {}, [], True
        for pid, r in sorted(s["players"].items(), key=lambda x: -(x[1].get("fp_dk") or 0)):
            ev = r.get("event")
            if not ev:
                continue                        # no game: his night can't be read
            if ev not in boxes:
                boxes[ev] = box(ev)
            if boxes[ev] is None:
                ready = False
                break
            played, _, ath = boxes[ev]
            # a card with no ESPN id: by name in his game's box score (2026-12-10; before, he was left out of the record,
            # e.g. Malique Ewin on 2026-11-19 main, 44.5 DraftKings points)
            espn = r.get("espn") or name_match(r, ath)
            if not espn:
                continue                        # not matched to ESPN: his night can't be read
            b = played.get(str(espn)) or {"min": 0, "pts": 0, "reb": 0, "ast": 0, "stl": 0, "blk": 0, "tov": 0, "tpm": 0,
                                          "actual": 0, "actual_dk": 0, "dd": 0}
            out.append({"date": pacific_day(start), "draft_group": g, "dk_id": pid, "espn": espn, "name": r.get("name"),
                        "team": r.get("team"), "game": r.get("game"), "position": r.get("position"), "salary": r.get("salary"), "src": r.get("src"),
                        "status": r.get("status", ""), "fp_dk": r.get("fp_dk"), "fp_base_dk": r.get("fp_base_dk", ""),
                        "dk_avg": r.get("dk_avg"), "value": r.get("value"), "own": own.get(pid, ""), "own_raw": own_raw.get(pid, own.get(pid, "")), "fp": r.get("fp", ""),
                        "min_proj": r.get("min", ""), "min_raw": r.get("min_raw", r.get("min", "")), "ppm_proj": r.get("ppm", ""),
                        # the minutes projection before quality minutes (2026-11-25, cbb_nightly min_old): the same as min_proj before
                        "min_old": r.get("min_old", r.get("min", "")),
                        # the projection before the rebuilt points per minute (2026-11-25, cbb_nightly old_fp / old_ppm): the old
                        # half on the same minutes; fp_dk itself before then
                        "old_fp": r.get("old_fp", r.get("fp_dk", "")), "old_ppm": r.get("old_ppm", ""),
                        "miss_dk": r.get("miss_dk", ""), "fragile": int(bool(r.get("fragile"))), "p_dd": r.get("p_dd", ""),
                        "bpr_rank": r.get("bpr_rank", ""), "missed": r.get("missed", ""), "spread": r.get("spread", ""),
                        "ou": r.get("ou", ""), **b,
                        # the projection audit's benchmark and the minutes-change split (dk_eval.py audit)
                        "dk_last5": r.get("dk_last5", ""), "min_avg": r.get("min_avg", ""),
                        "min_last5": round(sum(r["min_last5"]) / len(r["min_last5"]), 1) if r.get("min_last5") else "",
                        "ruler_min": r.get("ruler_min", ""), "ruler_fp": r.get("ruler_fp", ""), "ruler_fp_gate": r.get("ruler_fp_gate", ""),
                        "own_ruler": own_ruler.get(pid, ""), "gp": r.get("gp", ""), **dk_arms.tags(pacific_day(start), g)})
        if not ready or not out:
            print("  DK %s: not ready (a game not final, or no projection before the start)" % g)
            continue
        with open(path, "w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=DK_COLS, extrasaction="ignore")
            w.writeheader()
            w.writerows(out)
        print("  wrote dk/%s: %d players, %d played" % (os.path.basename(path), len(out), sum(1 for r in out if r["min"])))


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def base(r):
    """Ours without EvanMiya: fp_base, or for a newcomer EvanMiya started, Underdog's number (what we used before)."""
    if num(r["fp_base"]) is not None:
        return num(r["fp_base"])
    return num(r["ud"]) if r["src"] in ("miya", "miya+ud") else None


def report(a):
    rows = []
    for f in sorted(glob.glob(os.path.join(OUT, "*.csv"))):
        if not a.since or os.path.basename(f) >= a.since:
            rows += list(csv.DictReader(open(f)))
    nights = sorted({r["date"] for r in rows})
    if not nights:
        print("CBB record (Underdog): nothing on file yet")
        report_dk(a, rows)
        return
    print("=" * 30 + " UNDERDOG " + "=" * 30)
    last = a.date or nights[-1]
    night = [r for r in rows if r["date"] == last]
    print("CBB record: %d player-nights, %d slate days (%s); last night %s" % (len(rows), len(nights), ", ".join(nights), last))

    def grade(label, rs):
        rs = [dict(r, base=base(r)) for r in rs if num(r["min"]) and num(r["fp"]) is not None and num(r["ud"]) is not None]
        rs = [r for r in rs if r["base"] is not None]
        if not rs:
            print("  %-34s none yet" % label)
            return
        parts = []
        for k, name in (("fp", "ours"), ("base", "ours w/o Miya"), ("ud", "Underdog")):
            err = [num(r[k]) - num(r["actual"]) for r in rs]
            parts.append("%s %.2f (%+.2f)" % (name, S.mean(abs(e) for e in err), S.mean(err)))
        print("  %-34s n=%-4d mean error (bias): %s" % (label, len(rs), " | ".join(parts)))

    def split(label, rs):
        """Where ours missed: minutes, and points per minute in the minutes he played."""
        rs = [r for r in rs if num(r["min"]) and num(r["min_proj"]) and num(r["ppm_proj"])]
        if not rs:
            return
        dm = [num(r["min_proj"]) - num(r["min"]) for r in rs]
        dp = [num(r["ppm_proj"]) - num(r["actual"]) / num(r["min"]) for r in rs]
        print("  %-34s n=%-4d minutes off %.1f (bias %+.1f) | points/minute off %.2f (bias %+.2f), weighted by minutes %.2f" % (
            label, len(rs), S.mean(map(abs, dm)), S.mean(dm), S.mean(map(abs, dp)), S.mean(dp),
            sum(abs(d) * num(r["min"]) for d, r in zip(dp, rs)) / sum(num(r["min"]) for r in rs)))

    for title, rs in (("LAST NIGHT (%s)" % last, night), ("SEASON (%d nights)" % len(nights), rows)):
        print("\n%s. Players who played, where ours and Underdog's both had a number (without EvanMiya: Underdog's"
              " for a newcomer it started):" % title)
        grade("everyone", rs)
        grade("drafted (an ADP at lock)", [r for r in rs if r["adp_close"]])
        by = defaultdict(list)
        for r in rs:
            by[r["src"]].append(r)
        for k in sorted(by):
            grade("built from: " + k, by[k])
        print("  Where ours missed, players who played:")
        split("everyone", rs)
        split("drafted", [r for r in rs if r["adp_close"]])
        split("newcomers (EvanMiya / Underdog)", [r for r in rs if str(r["src"]).startswith(("miya", "ud"))])

    # standing watches (2026-11-03 report): minutes by EvanMiya's rank on his team (by total BPR on 11-03, by
    # offensive BPR from 11-04: evanmiya.players), players built from last
    # season (the board's green chip is ranks 1-3); and players back from a missed season (MISSED_SEASON)
    for title, rs in (("LAST NIGHT", night), ("SEASON", rows)):
        box = [r for r in rs if r["src"] == "box" and num(r["min_proj"]) and num(r["min"]) is not None and not r.get("missed")]
        line = []
        for lo, hi in ((1, 3), (4, 7), (8, 99)):
            v = [num(r["min"]) - num(r["min_proj"]) for r in box if r["bpr_rank"] and lo <= int(r["bpr_rank"]) <= hi]
            if v:
                line.append("ranks %d-%s n=%d %+.1f" % (lo, hi if hi < 99 else "+", len(v), S.mean(v)))
        miss = [r for r in rs if r.get("missed") and num(r["min_proj"]) and num(r["min"]) is not None]
        print("\nWatch, %s: minutes actual - projected by EvanMiya team rank (built from last season, DNPs as 0): %s" % (
            title.lower(), "; ".join(line) or "none"))
        if miss:
            print("  back from a missed season: n=%d, minutes %+.1f (actual %.1f vs %.1f projected)" % (
                len(miss), S.mean(num(r["min"]) - num(r["min_proj"]) for r in miss),
                S.mean(num(r["min"]) for r in miss), S.mean(num(r["min_proj"]) for r in miss)))

    big = sorted((r for r in night if num(r["fp"]) is not None and num(r["min"]) and (r["adp_close"] or num(r["fp"]) >= 15)
                  and abs(num(r["fp"]) - num(r["actual"])) >= MISS_PTS), key=lambda r: -abs(num(r["fp"]) - num(r["actual"])))
    print("\nLast night's misses of %d+ (drafted, or projected 15+), biggest first:" % MISS_PTS)
    for r in big:
        print("  %-24s %-5s ADP %-5s ours %5.1f%s UD %-5s actual %5.1f | min %4.1f vs %4.1f proj | pts/min %.2f vs %.2f | spread %s | %s" % (
            r["name"], r["team"], r["adp_close"] or "-", num(r["fp"]),
            " (w/o Miya %.1f)" % num(r["fp_base"]) if num(r["fp_base"]) is not None and num(r["fp_base"]) != num(r["fp"]) else "",
            r["ud"] or "-", num(r["actual"]), num(r["min"]), num(r["min_proj"]) or 0,
            num(r["actual"]) / num(r["min"]), num(r["ppm_proj"]) or 0, r["spread"] or "-", r["src"]))
    dnp = [r for r in night if not num(r["min"]) and r["adp_close"]]
    if dnp:
        print("Drafted and didn't play last night: " + ", ".join("%s %s" % (r["name"], r["team"]) for r in dnp))
    report_dk(a, rows)


def report_dk(a, ud_rows):
    """DraftKings' slates, then the one projection under both sites (see the docstring)."""
    rows = []
    for f in sorted(glob.glob(os.path.join(DK_OUT, "*.csv"))):
        if not SLATE_CSV.match(os.path.basename(f)):   # the night files only; evals and logs share the folder
            continue
        if not a.since or os.path.basename(f) >= a.since:
            rows += list(csv.DictReader(open(f)))
    print("\n" + "=" * 30 + " DRAFTKINGS " + "=" * 30)
    nights = sorted({r["date"] for r in rows})
    if not nights:
        print("DraftKings record: nothing on file yet")
        return
    last = a.date if a.date in nights else nights[-1]
    night = [r for r in rows if r["date"] == last]
    print("DraftKings record: %d player-nights, %d slate days (%s); last night %s" % (len(rows), len(nights), ", ".join(nights), last))

    def grade(label, rs, played=True):
        rs = [r for r in rs if num(r["fp_dk"]) is not None and (num(r["min"]) or not played) and r["status"] != "Out"]
        if not rs:
            return
        parts = []
        for k, name in (("fp_dk", "ours"), ("fp_base_dk", "ours w/o Miya"), ("dk_avg", "DK avg")):
            err = [(num(r[k]) if num(r[k]) is not None else num(r["fp_dk"])) - num(r["actual_dk"]) for r in rs]
            parts.append("%s %.2f (%+.2f)" % (name, S.mean(abs(e) for e in err), S.mean(err)))
        print("  %-36s n=%-4d mean error (bias): %s" % (label, len(rs), " | ".join(parts)))

    for title, rs in (("LAST NIGHT (%s)" % last, night), ("SEASON (%d nights)" % len(nights), rows)):
        print("\n%s. DraftKings points, ours (bonus at its chance) against what DraftKings paid; DK avg: its season"
              " average, what the field sees:" % title)
        grade("played", rs)
        grade("everyone not tagged Out (sat = 0)", rs, played=False)
        for lo, hi in ((6000, 99999), (4000, 5999), (0, 3999)):
            grade("played, salary " + ("$%s+" % format(lo, ",") if hi > 9999 else "$%s-%s" % (format(lo, ","), format(hi, ","))),
                  [r for r in rs if lo <= num(r["salary"]) <= hi])
        by = defaultdict(list)
        for r in rs:
            by[r["src"]].append(r)
        for k in sorted(by):
            grade("played, built from: " + k, by[k])

        pl = [r for r in rs if num(r["min"]) and num(r["miss_dk"]) is not None and r["status"] != "Out"]
        if pl:
            print("  Fragility: expected miss %.2f against actual %.2f (n=%d)" % (
                S.mean(num(r["miss_dk"]) for r in pl), S.mean(abs(num(r["fp_dk"]) - num(r["actual_dk"])) for r in pl), len(pl)))
            for name, v in (("fragile", [r for r in pl if r["fragile"] == "1"]), ("the rest", [r for r in pl if r["fragile"] != "1"])):
                v = [r for r in v if num(r["fp_dk"]) >= 10]
                if v:
                    print("    %-9s projected 10+: missed by %.0f%% of their projection (n=%d)  [2025-26: fragile 49%%, rest 35-36%%]" % (
                        name, 100 * sum(abs(num(r["fp_dk"]) - num(r["actual_dk"])) for r in v) / sum(num(r["fp_dk"]) for r in v), len(v)))
        pd = [r for r in rs if num(r["p_dd"]) is not None and r["status"] != "Out"]
        if pd:
            print("  Double-doubles: %.1f expected, %d had (n=%d)" % (sum(num(r["p_dd"]) for r in pd), sum(int(r["dd"] or 0) for r in pd), len(pd)))
        cut = [r for r in rs if num(r["min_raw"]) and num(r["min_proj"]) and num(r["min_raw"]) - num(r["min_proj"]) >= 1 and r["status"] != "Out"]
        if cut:
            print("  200-minute cap, players it cut 1+ (sat = 0): minutes off %.1f after the cut against %.1f before (n=%d)" % (
                S.mean(abs(num(r["min_proj"]) - num(r["min"])) for r in cut), S.mean(abs(num(r["min_raw"]) - num(r["min"])) for r in cut), len(cut)))
        line = []
        for lo, hi in ((1, 3), (4, 7), (8, 99)):
            for bench in (True, False):
                v = [r for r in rs if r["bpr_rank"] and lo <= int(float(r["bpr_rank"])) <= hi and num(r["min"]) and num(r["min_proj"])
                     and (num(r["min_proj"]) < 20) == bench and num(r["fp_dk"]) and r["status"] != "Out"]
                if v:
                    line.append("ranks %s %s: %.0f%% (n=%d)" % ("%d-%d" % (lo, hi) if hi < 99 else "%d+" % lo, "under 20 min" if bench else "20+ min",
                                100 * sum(abs(num(r["fp_dk"]) - num(r["actual_dk"])) for r in v) / sum(num(r["fp_dk"]) for r in v), len(v)))
        print("  Watch, EvanMiya rank (miss as a share of projection): " + ("; ".join(line) or "none"))

    big = sorted((r for r in night if num(r["fp_dk"]) is not None and r["status"] != "Out"
                  and (num(r["salary"]) >= 5000 or num(r["fp_dk"]) >= 20) and abs(num(r["fp_dk"]) - num(r["actual_dk"])) >= MISS_PTS),
                 key=lambda r: -abs(num(r["fp_dk"]) - num(r["actual_dk"])))
    print("\nLast night's DraftKings misses of %d+ ($5,000+ or projected 20+), biggest first:" % MISS_PTS)
    for r in big:
        print("  %-24s %-5s $%-5s ours %5.1f%s DK avg %5.1f actual %5.1f | min %4.1f vs %4.1f proj | pts/min %.2f vs %.2f | spread %s | %s%s%s" % (
            r["name"], r["team"], r["salary"], num(r["fp_dk"]),
            " (w/o Miya %.1f)" % num(r["fp_base_dk"]) if num(r["fp_base_dk"]) is not None and num(r["fp_base_dk"]) != num(r["fp_dk"]) else "",
            num(r["dk_avg"]) or 0, num(r["actual_dk"]), num(r["min"]), num(r["min_proj"]) or 0,
            num(r["actual"]) / num(r["min"]) if num(r["min"]) else 0, num(r["ppm_proj"]) or 0, r["spread"] or "-", r["src"],
            " fragile" if r["fragile"] == "1" else "", " own %s%%" % r["own"] if r["own"] else ""))
    sat = [r for r in night if not num(r["min"]) and r["status"] != "Out" and num(r["salary"]) >= 4000]
    if sat:
        print("Not tagged Out, $4,000+, and didn't play: " + ", ".join("%s %s (%s)" % (r["name"], r["team"], r["status"] or "no tag") for r in sat))

    # the one projection under both sites: minutes and points per minute (Underdog's scale) over every player either
    # carried, a player on both counted once (DraftKings' row)
    both, seen = [], set()
    for r in rows:
        seen.add((r["date"], r["name"], r["team"]))
        both.append(r)
    both += [r for r in ud_rows if (r["date"], r["name"], r["team"]) not in seen]
    rs = [r for r in both if num(r["min"]) and num(r["min_proj"]) and num(r["ppm_proj"])]
    if rs:
        dm = [num(r["min_proj"]) - num(r["min"]) for r in rs]
        dp = [num(r["ppm_proj"]) - num(r["actual"]) / num(r["min"]) for r in rs]
        print("\nOne projection, both sites (%d player-nights who played): minutes off %.1f (bias %+.1f) | points/minute off"
              " %.2f (bias %+.2f), weighted by minutes %.2f" % (len(rs), S.mean(map(abs, dm)), S.mean(dm), S.mean(map(abs, dp)), S.mean(dp),
              sum(abs(d) * num(r["min"]) for d, r in zip(dp, rs)) / sum(num(r["min"]) for r in rs)))


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("record")
    r.add_argument("--mirror", required=True)
    r.add_argument("--since", help="YYYY-MM-DD, Pacific; default three days back")
    r.add_argument("--rebuild", action="store_true")
    p = sub.add_parser("report")
    p.add_argument("--since", help="YYYY-MM-DD: only slates from this day")
    p.add_argument("--date", help="YYYY-MM-DD: the night to show as last night (default the newest on file)")
    a = ap.parse_args()
    return record(a) if a.cmd == "record" else report(a)


if __name__ == "__main__":
    sys.exit(main())
