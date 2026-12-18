"""Each team's on-court stints in its last games, for the shadow minutes page's Game and Player views (Jon via the hub,
2026-12-18). Review only: nothing here touches a projection or a pick. Read-only on ESPN, paced PACE s a request.

For each team on a slate in the mirror's dk_cbb_morning.json, its last GAMES games before the slate's start (the same
games as scripts/dk_team_games.py, from the battle-royale-research box cache). A game not yet in the stints cache
(battle-royale-research data/cbb/stints/<season>/<event>.json) is fetched once from ESPN's public summary and its stints
derived from the Substitution plays (starters from the box, athlete ids, period / clock -> seconds from tip; OT periods of
300 s after 2400); the cache keeps the stints only (never the raw summary) and a cached game is never fetched again:
  {"id", "nOT", "pbp": true | false, "players": {athlete id: {"team", "st", "min" (box), "stints": [[in, out] s], "recon"
   (rebuilt minutes - box minutes)}}}
pbp false: ESPN has no plays, or not five starters a side (no stints for that game).
Then the public per-slate file analysis/cbb/dk/team_stints/<date>_<draft group>.json: per team, per game (newest first)
the date, opponent, home, scores, nOT, pbp, and tonight's players on it {dk id: [st, box min, recon, [[in, out], ...]]}.

  python3 scripts/dk_team_stints.py --brr ../battle-royale-research --mirror ../br-adp-mirror [--slate 2026-12-18_158507]
"""
import argparse, datetime as dt, json, os, time, urllib.request
from collections import defaultdict

import dk_team_games as TG

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "analysis", "cbb", "dk", "team_stints")
SUMMARY = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/summary?event="
SEASON, PACE = "2026-27", 1.0


def elapsed(per, clock):
    m, _, s = (clock or "0:00").partition(":")
    left = int(m or 0) * 60 + float(s or 0)
    return (per - 1) * 1200 + 1200 - left if per <= 2 else 2400 + (per - 3) * 300 + 300 - left


def derive(d, eid):
    """The cached record of one ESPN summary (see the module's doc)."""
    box, st = {}, defaultdict(set)
    for tb in (d.get("boxscore") or {}).get("players", []):
        t = tb["team"]["id"]
        s0 = tb["statistics"][0]
        names = s0.get("names") or s0.get("labels")
        for a in s0.get("athletes", []):
            v = dict(zip(names, a.get("stats") or []))
            mn = v.get("MIN")
            box[a["athlete"]["id"]] = {"team": t, "st": bool(a.get("starter")), "min": float(mn) if mn not in (None, "--", "") else 0.0}
            if a.get("starter"):
                st[t].add(a["athlete"]["id"])
    plays = sorted(d.get("plays") or [], key=lambda p: int(p.get("sequenceNumber") or 0))
    if not plays or len(st) != 2 or any(len(v) != 5 for v in st.values()):
        return {"id": str(eid), "nOT": 0, "pbp": False, "players": {}}
    nper = max(p["period"]["number"] for p in plays)
    end = 2400 + 300 * max(0, nper - 2)
    on, stints = {a: 0.0 for v in st.values() for a in v}, defaultdict(list)
    for p in plays:
        if (p.get("type") or {}).get("text") != "Substitution":
            continue
        part = [x["athlete"]["id"] for x in p.get("participants") or [] if x.get("athlete")]
        if not part:
            continue
        a, txt = part[0], p.get("text") or ""
        t = min(end, max(0.0, elapsed(p["period"]["number"], (p.get("clock") or {}).get("displayValue"))))
        if "subbing in" in txt and a not in on:
            on[a] = t
        elif "subbing out" in txt and a in on:
            if t > on[a]:
                stints[a].append([round(on[a]), round(t)])
            del on[a]
    for a, t0 in on.items():
        if end > t0:
            stints[a].append([round(t0), round(end)])
    players = {}
    for a in set(box) | set(stints):
        b = box.get(a) or {"team": None, "st": False, "min": 0.0}
        if b["min"] <= 0 and not stints.get(a):
            continue
        sec = sum(o - i for i, o in stints.get(a, []))
        players[a] = {"team": b["team"], "st": b["st"], "min": b["min"], "stints": stints.get(a, []), "recon": round(sec / 60.0 - b["min"], 1)}
    return {"id": str(eid), "nOT": max(0, nper - 2), "pbp": True, "players": players}


def cached(brr, eid, stats):
    p = os.path.join(brr, "data", "cbb", "stints", SEASON, eid + ".json")
    if os.path.exists(p):
        stats["cached"] += 1
        return json.load(open(p, encoding="utf-8"))
    if stats["fetched"] or stats["errors"]:
        time.sleep(PACE)
    try:
        d = json.load(urllib.request.urlopen(SUMMARY + eid, timeout=30))
    except Exception as e:
        stats["errors"] += 1
        print("[stints %s] unreadable (%r): left for the next run" % (eid, e))
        return None
    stats["fetched"] += 1
    rec = derive(d, eid)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w") as fh:
        json.dump(rec, fh, separators=(",", ":"))
    return rec


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--brr", required=True)
    a.add_argument("--mirror", required=True)
    a.add_argument("--slate")
    a = a.parse_args()
    m = json.load(open(os.path.join(a.mirror, "dk_cbb_morning.json"), encoding="utf-8"))
    by, abbr = TG.boxes(a.brr), TG.espn_abbr()
    os.makedirs(OUT, exist_ok=True)
    for s in m["slates"]:
        name = "%s_%s" % (s["day"], s["draft_group_id"])
        if a.slate and name != a.slate:
            continue
        stats = defaultdict(int)
        espn_dk = {str(p.get("espn")): k for k, p in s["players"].items() if p.get("espn")}
        teams = {}
        for t, v in TG.team_games(s, by, abbr).items():
            games = []
            for g in v["games"]:
                rec = cached(a.brr, g["event"], stats)
                if rec is None:
                    continue
                pl = {espn_dk[x]: [r["st"], r["min"], r["recon"], r["stints"]] for x, r in rec["players"].items()
                      if x in espn_dk and r["team"] == v["espn_team"]}
                games.append({k: g[k] for k in ("date", "event", "opp", "home", "score", "opp_score")} | {"nOT": rec["nOT"], "pbp": rec["pbp"], "p": pl})
            teams[t] = {"espn_team": v["espn_team"], "games": games}
        doc = {"kind": "dk-cbb-team-stints", "slate": name, "start": s["start"], "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
               "teams": teams}
        p = os.path.join(OUT, name + ".json")
        with open(p, "w") as fh:
            json.dump(doc, fh, separators=(",", ":"))
        pg = [g for v in teams.values() for g in v["games"]]
        rc = [x[2] for g in pg for x in g["p"].values()]
        print("%s: %d teams, %d games (%d with play-by-play); fetched %d, cached %d, errors %d; tonight's player-games %d, "
              "within 1 min of the box %d; %d bytes" % (name, len(teams), len(pg), sum(g["pbp"] for g in pg), stats["fetched"], stats["cached"],
                                                        stats["errors"], len(rc), sum(abs(x) <= 1 for x in rc), os.path.getsize(p)))


if __name__ == "__main__":
    main()
