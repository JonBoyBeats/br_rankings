"""Each team's pregame lines for the shadow minutes page (Jon via the hub, 2026-12-18): the team-side spread and total
of every game it played on a DK slate, from the night files (analysis/cbb/dk/<date>_<dg>.csv: spread, ou as
cbb_daily.py copied them from the mirror's dk_cbb_morning.json just before the first game). The same source and the
same pick as scripts/dk_minutes_card.py game_line(): the team's first row with both a spread and a total. A game on
more than one slate keeps the first slate's line (sorted by name).

  python3 scripts/dk_team_lines.py        -> analysis/cbb/dk/team_lines.json  {team: [[date, game, spread, ou], ...]}
"""
import csv, glob, json, os, re

DK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "analysis", "cbb", "dk")
OUT = os.path.join(DK, "team_lines.json")


def main():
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
            v = [slate[:10], me["game"], float(me["spread"]), float(me["ou"])]
            if k in seen:
                conflict += seen[k] != v
                continue
            seen[k] = v
            lines.setdefault(t, []).append(v)
    for t in lines:
        lines[t].sort(key=lambda x: x[0], reverse=True)
    with open(OUT, "w") as fh:
        json.dump({"kind": "dk-cbb-team-lines", "teams": lines}, fh, separators=(",", ":"))
    print("team lines: %d teams, %d games (%d repeated on another slate with a different line: first kept); %d bytes" % (
        len(lines), sum(len(v) for v in lines.values()), conflict, os.path.getsize(OUT)))


if __name__ == "__main__":
    main()
