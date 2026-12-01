"""Each NBA player's DraftKings-to-Underdog points ratio this season, for turning the board's Proj into DK points
(DK BR's and Live NBA-DK's fallback projection). From the box lines in analysis/nba/daily/*_main.csv:
DK = points + 0.5 a three + 1.25 a rebound + 1.5 an assist + 2 a steal or block - 0.5 a turnover + 1.5 a double-double
+ 3 a triple-double; Underdog's is the record's own `actual`. A player's ratio is his season DK total over his UD total,
shrunk to the league ratio as if 10 games of it were added: (n x his + 10 x league) / (n + 10).

  python3 scripts/nba_dk_ratio.py        -> analysis/nba_dk_ratio.json {league, players: {key: [ratio, games]}}
Keys are the board's normalized names (index.html normName). Seconds to run; the nightly workflow refreshes it.
"""
import csv, glob, json, os, re

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SHRINK_GAMES = 10


def norm(s):
    s = str(s or "").lower()
    s = re.sub(r"[‘’'`.]", "", s); s = re.sub(r"[-‐-―]", " ", s)
    s = re.sub(r"\b(jr|sr|ii|iii|iv|v)\b", " ", s); s = re.sub(r"[^a-z0-9 ]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return 0.0


def dk_points(r):
    pts, reb, ast, stl, blk, tov = (num(r.get(k)) for k in ("pts", "reb", "ast", "stl", "blk", "tov"))
    threes = num(str(r.get("fg3") or "0-0").split("-")[0])
    tens = sum(1 for v in (pts, reb, ast, stl, blk) if v >= 10)
    return pts + 0.5 * threes + 1.25 * reb + 1.5 * ast + 2 * (stl + blk) - 0.5 * tov + (1.5 if tens >= 2 else 0) + (3 if tens >= 3 else 0)


def main():
    tot = {}
    seen = set()
    for f in sorted(glob.glob(os.path.join(ROOT, "analysis", "nba", "daily", "*_main.csv"))):
        day = os.path.basename(f)[:10]
        for r in csv.DictReader(open(f)):
            if num(r.get("min")) <= 0 or r.get("actual") in (None, ""):
                continue
            k = norm(r.get("name"))
            if (day, k) in seen:
                continue
            seen.add((day, k))
            t = tot.setdefault(k, [0.0, 0.0, 0])
            t[0] += dk_points(r); t[1] += num(r["actual"]); t[2] += 1
    sdk = sum(t[0] for t in tot.values()); sud = sum(t[1] for t in tot.values())
    league = sdk / sud if sud else 0.85
    players = {}
    for k, (dk, ud, n) in sorted(tot.items()):
        if ud <= 0:
            continue
        players[k] = [round((n * dk / ud + SHRINK_GAMES * league) / (n + SHRINK_GAMES), 4), n]
    json.dump({"league": round(league, 4), "shrink_games": SHRINK_GAMES, "players": players},
              open(os.path.join(ROOT, "analysis", "nba_dk_ratio.json"), "w"), indent=0, sort_keys=True)
    print("DK/UD ratio: league %.3f, %d players" % (league, len(players)))


if __name__ == "__main__":
    main()
