"""Pregame DraftKings lines from ESPN for the shadow minutes page's past games (Jon via the hub, 2026-12-18): the games
our night files have no line for (a team's game that wasn't on one of our DK slates). Review only: nothing here
touches a projection or a pick. Read-only on ESPN's public summary, paced PACE s a request.

For each game in a slate's public team_stints and team_games files (analysis/cbb/dk/team_{stints,games}/<slate>.json: the
season's games, Jon via the hub, 2026-12-21), the summary's pickcenter
entry from DraftKings is cached once in battle-royale-research data/cbb/odds/<season>/<event>.json (its own folder, apart
from the stints cache) and never fetched again:
  {"id", "home", "away" (ESPN abbreviations), "home_spread" (the home side's: ESPN's "spread" is the home side's, checked
   against its "details", e.g. "NEB -4.5"), "ou", "provider"}; "home_spread" and "ou" null when ESPN lists no DraftKings
   line for the game.
scripts/dk_team_lines.py --brr reads this cache for the games no night file covers.

  python3 scripts/dk_team_odds.py --brr ../battle-royale-research --slate 2026-12-18_158507
"""
import argparse, json, os, re, time, urllib.request
from collections import defaultdict

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
STINTS = os.path.join(ROOT, "analysis", "cbb", "dk", "team_stints")
GAMES = os.path.join(ROOT, "analysis", "cbb", "dk", "team_games")
SUMMARY = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/summary?event="
SEASON, PACE = "2026-27", 1.0


def home_line(d):
    """(home abbr, away abbr, home-side spread, total, provider, details-check) from one summary."""
    c = d["header"]["competitions"][0]
    side = {x["homeAway"]: x["team"]["abbreviation"] for x in c["competitors"]}
    pk = next((p for p in d.get("pickcenter") or [] if (p.get("provider") or {}).get("name") == "DraftKings"), None)
    if not pk or pk.get("spread") is None:
        return side.get("home"), side.get("away"), None, None, None, "none"
    sp, chk = float(pk["spread"]), "ok"
    m = re.match(r"^(\S+) ([+-]?\d+(?:\.\d+)?)$", (pk.get("details") or "").strip())
    if m:
        x = float(m.group(2))
        want = x if m.group(1) == side.get("home") else -x if m.group(1) == side.get("away") else None
        if want is not None and want != sp:
            chk, sp = "details", want        # the details name the side: trust them
    elif (pk.get("details") or "").strip().upper() in ("EVEN", "PK", "PICK"):
        chk, sp = ("ok" if sp == 0 else "details"), 0.0
    ou = pk.get("overUnder")
    return side.get("home"), side.get("away"), sp, (float(ou) if ou is not None else None), "DraftKings", chk


def cached(brr, eid, stats):
    p = os.path.join(brr, "data", "cbb", "odds", SEASON, eid + ".json")
    if os.path.exists(p):
        stats["cached"] += 1
        return json.load(open(p, encoding="utf-8"))
    if stats["fetched"] or stats["errors"]:
        time.sleep(PACE)
    try:
        d = json.load(urllib.request.urlopen(SUMMARY + eid, timeout=30))
        h, a, sp, ou, prov, chk = home_line(d)
    except Exception as e:
        stats["errors"] += 1
        print("[odds %s] unreadable (%r): left for the next run" % (eid, e))
        return None
    stats["fetched"] += 1
    stats["check_" + chk] += 1
    rec = {"id": eid, "home": h, "away": a, "home_spread": sp, "ou": ou, "provider": prov}
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w") as fh:
        json.dump(rec, fh, separators=(",", ":"))
    return rec


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--brr", required=True)
    a.add_argument("--slate", required=True)
    a = a.parse_args()
    ev = set()
    for d in (STINTS, GAMES):
        p = os.path.join(d, a.slate + ".json")
        if os.path.exists(p):
            ev |= {g["event"] for v in json.load(open(p, encoding="utf-8"))["teams"].values() for g in v["games"]}
    stats, ev = defaultdict(int), sorted(ev)
    recs = [r for r in (cached(a.brr, e, stats) for e in ev) if r]
    print("%s: %d games; fetched %d, cached %d, errors %d; DraftKings line on ESPN %d, none %d; spread side %s" % (
        a.slate, len(ev), stats["fetched"], stats["cached"], stats["errors"], sum(r["home_spread"] is not None for r in recs),
        sum(r["home_spread"] is None for r in recs), {k[6:]: n for k, n in stats.items() if k.startswith("check_")}))


if __name__ == "__main__":
    main()
