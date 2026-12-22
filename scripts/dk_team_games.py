"""Each team's last games, for the shadow minutes page (cbb_minutes_shadow.html; Jon via the hub, 2026-12-18). Review only:
nothing here touches a projection or a pick.

For each team on a DraftKings college slate in the mirror's dk_cbb_morning.json: its last GAMES games before the slate's
start, from the battle-royale-research box cache (data/cbb/box/<season>/<event>.json, ESPN's box scores): the date (Pacific), the
opponent (ESPN's abbreviation; "?" for a team ESPN's list doesn't have), home or away, both scores, and for each of
tonight's players on the team his minutes, whether he started and his DraftKings points ([min, st, dk]; dk from the box
line, dk_points, added 2026-12-22 for the minutes sheet's points a minute: a file from before is [min, st] and the page
reads both); a player of tonight's not in a game's box
did not play in it (DNP: the box can't tell Out from a coach's decision; ESPN's college summaries mark didNotPlay with no
reason, 412 of 412 DNPs in 40 of this slate's games, checked 2026-12-19). Box-score minutes only: no in-game stints.
Every game of the season so far (2026-12-19, Jon via the hub: the page's "Like tonight" filter reads the whole season);
scripts/dk_team_stints.py still takes the last GAMES.

  python3 scripts/dk_team_games.py --brr ../battle-royale-research --mirror ../br-adp-mirror [--slate 2026-12-18_158507]
writes analysis/cbb/dk/team_games/<date>_<draft group>.json for each slate (or the one named) and prints a line each.
"""
import argparse, datetime as dt, glob, json, os, urllib.request
from zoneinfo import ZoneInfo
from collections import defaultdict

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "analysis", "cbb", "dk", "team_games")
GAMES = 10
PT = ZoneInfo("America/Los_Angeles")
TEAMS = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/teams?limit=2000"
SUMMARY_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/summary?event="


def espn_abbr():
    try:
        d = json.load(urllib.request.urlopen(TEAMS, timeout=30))
        return {t["team"]["id"]: t["team"]["abbreviation"] for t in d["sports"][0]["leagues"][0]["teams"]}
    except Exception as e:
        print("ESPN's team list unreadable (%r): opponents by id" % (e,))
        return {}


def boxes(brr):
    """ESPN team id -> [box, ...] newest first."""
    by = defaultdict(list)
    for p in glob.glob(os.path.join(brr, "data", "cbb", "box", "*", "*.json")):
        d = json.load(open(p, encoding="utf-8"))
        if "teams" in d and "date" in d:
            for t in d["teams"]:
                by[t].append(d)
    for v in by.values():
        v.sort(key=lambda d: d["date"], reverse=True)
    return by


def dk_points(x):
    """A box-score line's DraftKings points, as battle-royale-research scripts/dk_source.py dk_actual: points, 0.5 a three,
    1.25 a rebound, 1.5 an assist, 2 a steal, 2 a block, -0.5 a turnover, +1.5 for a double-double, +3 more for a
    triple-double (10+ in points, rebounds, assists, steals, blocks). Rounded to 2 places."""
    g = lambda k: x.get(k) or 0
    tens = sum(g(k) >= 10 for k in ("pts", "reb", "ast", "stl", "blk"))
    return round(g("pts") + 0.5 * g("tpm") + 1.25 * g("reb") + 1.5 * g("ast") + 2 * g("stl") + 2 * g("blk") - 0.5 * g("to")
                 + (1.5 if tens >= 2 else 0) + (3 if tens >= 3 else 0), 2)


def season_from(day):
    """The season's first day for a slate day (a season runs August to July)."""
    y, m = int(day[:4]), int(day[5:7])
    return "%d-08-01" % (y if m >= 8 else y - 1)


def _nm(x):
    import re, unicodedata
    x = unicodedata.normalize("NFKD", x or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z ]", "", re.sub(r"\b(jr|sr|ii|iii|iv)\b\.?", "", x))).strip()


def fill_espn(slate, by):
    """A slate player with no ESPN id (one our projection file doesn't carry: Jakub Szumert, SMU, 2026-12-22) gets his from
    the box scores of his team's last games by name (ESPN's game summary; its roster page can lack a player), so his games
    show. In place; ESPN unreachable or no single match: left as he is. by: boxes()."""
    P, team_tid, got = slate["players"], defaultdict(lambda: defaultdict(int)), []
    for p in P.values():
        if p.get("espn_team"):
            team_tid[p["team"]][str(p["espn_team"])] += 1
    names = {}
    for k, p in P.items():
        if p.get("espn") or not team_tid.get(p.get("team")):
            continue
        tid = max(team_tid[p["team"]], key=team_tid[p["team"]].get)
        if tid not in names:
            names[tid] = {}
            for d in by.get(tid, [])[:4]:
                try:
                    req = urllib.request.Request(SUMMARY_URL + str(d["id"]), headers={"User-Agent": "Mozilla/5.0"})
                    with urllib.request.urlopen(req, timeout=30) as r:
                        for tb in (json.load(r).get("boxscore") or {}).get("players") or []:
                            if str((tb.get("team") or {}).get("id")) != tid:
                                continue
                            for st in tb.get("statistics") or []:
                                for x in st.get("athletes") or []:
                                    names[tid][str(x["athlete"]["id"])] = _nm(x["athlete"].get("displayName"))
                except Exception:
                    pass
        used = {str(q.get("espn")) for q in P.values() if q.get("espn")}
        c = [i for i, n in names[tid].items() if n == _nm(p.get("name")) and i not in used]
        if len(c) == 1:
            p["espn"], p["espn_team"] = c[0], p.get("espn_team") or tid
            got.append(p.get("name"))
    return got


def team_games(slate, by, abbr, n=GAMES):
    """n: the last n games before the slate (None: every game of the season so far)."""
    start, s0 = slate["start"][:16].replace("+00:00", ""), season_from(slate["day"])
    teams = defaultdict(dict)          # DK team -> {espn team id: [dk ids]}
    for k, p in slate["players"].items():
        if p.get("espn_team"):
            teams[p["team"]].setdefault(str(p["espn_team"]), []).append(k)
    out = {}
    for t, ids in sorted(teams.items()):
        tid = max(ids, key=lambda i: len(ids[i]))        # the ESPN team most of its players are on
        ks = ids[tid]
        espn = {str(slate["players"][k].get("espn")): k for k in ks if slate["players"][k].get("espn")}
        games = []
        for d in by.get(tid, []):
            if d["date"][:16] >= start:
                continue
            if d["date"][:10] < s0:
                break
            opp = next((o for o in d["teams"] if o != tid), None)
            pl = {espn[a]: [x.get("min") or 0, bool(x.get("st")), dk_points(x)] for a, x in d["p"].items() if a in espn and x.get("t") == tid}
            day = dt.datetime.strptime(d["date"][:16], "%Y-%m-%dT%H:%M").replace(tzinfo=dt.timezone.utc).astimezone(PT).date().isoformat()
            games.append({"date": day, "event": d["id"], "opp": abbr.get(opp, "?"), "home": bool(d["teams"][tid].get("home")),
                          "score": d["teams"][tid].get("score"), "opp_score": (d["teams"].get(opp) or {}).get("score"), "p": pl})
            if n is not None and len(games) == n:
                break
        out[t] = {"espn_team": tid, "games": games}
    return out


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--brr", required=True)
    a.add_argument("--mirror", required=True)
    a.add_argument("--slate")
    a = a.parse_args()
    m = json.load(open(os.path.join(a.mirror, "dk_cbb_morning.json"), encoding="utf-8"))
    by, abbr = boxes(a.brr), espn_abbr()
    os.makedirs(OUT, exist_ok=True)
    for s in m["slates"]:
        name = "%s_%s" % (s["day"], s["draft_group_id"])
        if a.slate and name != a.slate:
            continue
        got = fill_espn(s, by)
        if got:
            print("ESPN ids found by name:", ", ".join(got))
        tg = team_games(s, by, abbr, n=None)
        doc = {"kind": "dk-cbb-team-games", "slate": name, "start": s["start"], "games": "season",
               "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "teams": tg}
        p = os.path.join(OUT, name + ".json")
        with open(p, "w") as fh:
            json.dump(doc, fh, separators=(",", ":"))
        n = [len(v["games"]) for v in tg.values()]
        print("%s: %d teams, games each %d-%d, last game %s; %d bytes" % (
            name, len(tg), min(n or [0]), max(n or [0]), max((g["date"] for v in tg.values() for g in v["games"]), default="-"), os.path.getsize(p)))


if __name__ == "__main__":
    main()
