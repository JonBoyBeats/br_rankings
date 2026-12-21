"""Each team's pregame lines for the shadow minutes page (Jon via the hub, 2026-12-18): the team-side spread and total
of every game it played on a DK slate, from the night files (analysis/cbb/dk/<date>_<dg>.csv: spread, ou as
cbb_daily.py copied them from the mirror's dk_cbb_morning.json just before the first game). The same source and the
same pick as scripts/dk_minutes_card.py game_line(): the team's first row with both a spread and a total. A game on
more than one slate keeps the first slate's line (sorted by name).

With --brr (Jon via the hub, 2026-12-18, ESPN odds): a team's game in a public team_stints or team_games file (2026-12-21)
with no night-file line
takes ESPN's DraftKings line from battle-royale-research data/cbb/odds/<season>/<event>.json (scripts/dk_team_odds.py),
turned to the team's side. The night files' line always wins (matched by team and date); each line says its source.

  python3 scripts/dk_team_lines.py [--brr ../battle-royale-research]
      -> analysis/cbb/dk/team_lines.json  {team: [[date, game, spread, ou, "dk" | "espn"], ...]}
"""
import argparse, csv, glob, json, os, re

DK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "analysis", "cbb", "dk")
OUT = os.path.join(DK, "team_lines.json")
SEASON = "2026-27"


def espn(brr, lines):
    """Add ESPN's line for each team-game in the team_stints / team_games files that has no night-file line; returns the
    count added."""
    have, n = {(t, v[0]) for t, L in lines.items() for v in L}, 0
    for p in sorted(glob.glob(os.path.join(DK, "team_stints", "*.json"))) + sorted(glob.glob(os.path.join(DK, "team_games", "*.json"))):
        for t, v in json.load(open(p, encoding="utf-8"))["teams"].items():
            for g in v["games"]:
                q = os.path.join(brr, "data", "cbb", "odds", SEASON, g["event"] + ".json")
                if (t, g["date"]) in have or not os.path.exists(q):
                    continue
                r = json.load(open(q, encoding="utf-8"))
                if r.get("home_spread") is None or r.get("ou") is None:
                    continue
                sp = r["home_spread"] if g["home"] else -r["home_spread"]
                lines.setdefault(t, []).append([g["date"], (g["opp"] + "@" + t) if g["home"] else (t + "@" + g["opp"]), sp + 0.0, r["ou"], "espn"])
                have.add((t, g["date"]))
                n += 1
    return n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--brr")
    ap = ap.parse_args()
    lines, seen, conflict = {}, {}, 0
    for p in sorted(glob.glob(os.path.join(DK, "????-??-??_*.csv"))):
        slate = os.path.basename(p)[:-4]
        if not re.match(r"\d{4}-\d\d-\d\d_\d+$", slate):
            continue
        rows = list(csv.DictReader(open(p, encoding="utf-8")))
        if not rows or "spread" not in rows[0]:
            continue
        for t in sorted({r["team"] for r in rows}):
            me = next((r for r in rows if r["team"] == t and r["spread"] != "" and r["ou"] != ""), None)
            if not me:
                continue
            k = (t, slate[:10], me["game"])
            v = [slate[:10], me["game"], float(me["spread"]), float(me["ou"]), "dk"]
            if k in seen:
                conflict += seen[k] != v
                continue
            seen[k] = v
            lines.setdefault(t, []).append(v)
    ne = espn(ap.brr, lines) if ap.brr else 0
    for t in lines:
        lines[t].sort(key=lambda x: x[0], reverse=True)
    with open(OUT, "w") as fh:
        json.dump({"kind": "dk-cbb-team-lines", "teams": lines}, fh, separators=(",", ":"))
    print("team lines: %d teams, %d games (%d from ESPN; %d repeated on another slate with a different line: first kept); %d bytes" % (
        len(lines), sum(len(v) for v in lines.values()), ne, conflict, os.path.getsize(OUT)))


if __name__ == "__main__":
    main()
