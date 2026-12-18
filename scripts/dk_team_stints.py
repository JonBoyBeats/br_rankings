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
V2.1 (Jon via the hub, 2026-12-18): the record also keeps "v": 2, the subs as applied ("subs": [[s, athlete id, 1 in | 0
out], ...] in ESPN's order) and per player "pos" (ESPN's G / F / C), "sn" (short name), "fouls" ([H1, H2 + OT]: personal
fouls and his own technicals; a bench / team technical has no athlete and isn't counted), "fl" (each foul: [s, period]) and "ft" (foul-trouble sub-outs, foul_trouble()). A cached record without "v": 2 is fetched once
more. Per game the public file adds "lanes" (lanes()), "five_ok", "sub_mix" and per player [.., pos, fouls, ft].
Then the public per-slate file analysis/cbb/dk/team_stints/<date>_<draft group>.json: per team, per game (newest first)
the date, opponent, home, scores, nOT, pbp, and tonight's players on it {dk id: [st, box min, recon, [[in, out], ...]]}.

  python3 scripts/dk_team_stints.py --brr ../battle-royale-research --mirror ../br-adp-mirror [--slate 2026-12-18_158507]
"""
import argparse, datetime as dt, itertools, json, os, time, urllib.request
from collections import defaultdict

import dk_team_games as TG

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "analysis", "cbb", "dk", "team_stints")
SUMMARY = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/summary?event="
SEASON, PACE = "2026-27", 1.0
FT_GAP = 30          # s of game clock: a sub-out this soon after his foul is at the same stoppage
F4_LEFT = 240        # s left in the 2nd half: a 4th foul with more than this left flags F4
POS_RANK = {"G": 0, "F": 1, "C": 2}
CREDIT = 60        # s of complement score a returning player's old lane is worth (rule 2a, now a tie-breaker)
DECISIVE = 60      # s: a k-for-k's best matching must beat the next by this much to drop the ≈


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
            ath = a["athlete"]
            box[ath["id"]] = {"team": t, "st": bool(a.get("starter")), "min": float(mn) if mn not in (None, "--", "") else 0.0,
                              "pos": ((ath.get("position") or {}).get("abbreviation") or "").upper()[:1], "sn": ath.get("shortName") or ath.get("displayName") or ""}
            if a.get("starter"):
                st[t].add(a["athlete"]["id"])
    plays = sorted(d.get("plays") or [], key=lambda p: int(p.get("sequenceNumber") or 0))
    if not plays or len(st) != 2 or any(len(v) != 5 for v in st.values()):
        return {"id": str(eid), "v": 2, "nOT": 0, "pbp": False, "players": {}}
    nper = max(p["period"]["number"] for p in plays)
    end = 2400 + 300 * max(0, nper - 2)
    on, stints, subs, fouls = {a: 0.0 for v in st.values() for a in v}, defaultdict(list), [], defaultdict(list)
    for p in plays:
        typ = (p.get("type") or {}).get("text") or ""
        part = [x["athlete"]["id"] for x in p.get("participants") or [] if x.get("athlete")]
        if not part:
            continue
        a, txt, per = part[0], p.get("text") or "", p["period"]["number"]
        t = min(end, max(0.0, elapsed(per, (p.get("clock") or {}).get("displayValue"))))
        if "Foul" in typ:          # a player's technical counts toward his five (NCAA men's); a bench / team one has no athlete
            fouls[a].append([round(t), per])
        if typ != "Substitution":
            continue
        if "subbing in" in txt and a not in on:
            on[a] = t
            subs.append([round(t), a, 1])
        elif "subbing out" in txt and a in on:
            if t > on[a]:
                stints[a].append([round(on[a]), round(t)])
            del on[a]
            subs.append([round(t), a, 0])
    for a, t0 in on.items():
        if end > t0:
            stints[a].append([round(t0), round(end)])
    players = {}
    for a in set(box) | set(stints):
        b = box.get(a) or {"team": None, "st": False, "min": 0.0}
        if b["min"] <= 0 and not stints.get(a):
            continue
        sec = sum(o - i for i, o in stints.get(a, []))
        players[a] = {"team": b["team"], "st": b["st"], "min": b["min"], "stints": stints.get(a, []), "recon": round(sec / 60.0 - b["min"], 1),
                      "pos": b.get("pos") or "", "sn": b.get("sn") or "", "fouls": [sum(1 for f in fouls.get(a, []) if f[1] == 1), sum(1 for f in fouls.get(a, []) if f[1] >= 2)],
                      "ft": foul_trouble(fouls.get(a, []), stints.get(a, []), end), "fl": sorted(fouls.get(a, []))}
    return {"id": str(eid), "v": 2, "nOT": max(0, nper - 2), "pbp": True, "subs": subs, "players": players, "end": end}


def foul_trouble(fl, stints, end):
    """His foul-trouble sub-outs (Jon via the hub, 2026-12-18): a foul taking him to 2 or 3 in the 1st half (F2 / F3), to 4
    in the 2nd half with more than F4_LEFT s left (F4), or to 5 anywhere (F5, fouled out), then his sub-out at the same
    stoppage (a stint ending at most FT_GAP s of game clock after the foul). [{"t" (s, the sub-out), "n", "kind",
    "sat" (s on the bench after: to his next stint, or the end)}]. F5 is kept even with no sub-out logged (t = the foul)."""
    out = []
    for n, (t, per) in enumerate(sorted(fl), 1):
        kind = "F5" if n >= 5 else "F%d" % n if per == 1 and n in (2, 3) else "F4" if per == 2 and n == 4 and t < 2400 - F4_LEFT else None
        if not kind or (out and out[-1]["kind"] == "F5"):
            continue
        so = [o for i, o in stints if t <= o <= t + FT_GAP and o < end]
        if not so and kind != "F5":
            continue
        tout = so[0] if so else t
        nxt = [i for i, o in stints if i >= tout and i > t]
        out.append({"t": tout, "n": n, "kind": kind, "sat": (min(nxt) if nxt else end) - tout})
    return out


def lanes(rec, team):
    """The team's game as 5 court lanes (Jon via the hub, 2026-12-18): each lane starts with a starter, G, G, F, F, C by
    ESPN's position, and is the chain of who replaced whom. At each second with subs, the outs leave their lanes and the
    ins fill them: 1-for-1 is exact (whatever the positions); a k-for-k takes the out -> in matching with the best whole-game
    complement (Jon via the hub, 2026-12-18: seconds the in is on while the out is off, minus seconds both are on), a
    returning player's old lane worth CREDIT s (rule 2a), then by position (in = the one going out), then the lane's starting
    position, then ESPN's order. A segment is marked amb when a k-for-k's best matching beats the next by under DECISIVE s,
    or when ins and outs at a second don't match (carried to the next second with subs). Returns (lanes [[[athlete id, in, out, amb], ..]
    x 5], mix {"one": 1-for-1, "clean": k-for-k decided, "amb": the rest} in sub moments, five_ok: 5 on court at every
    second and each player's lane time = his stint time)."""
    P = {a: r for a, r in rec["players"].items() if r["team"] == team}
    st = sorted([a for a, r in P.items() if r["st"]], key=lambda a: (POS_RANK.get(P[a]["pos"], 1), a))
    end = rec.get("end") or 2400 + 300 * rec["nOT"]
    if len(st) != 5:
        return [], {"one": 0, "clean": 0, "amb": 0}, False
    slot = [P[a]["pos"] or "F" for a in st]
    L = [[[a, 0, None, False]] for a in st]
    occ = {a: i for i, a in enumerate(st)}
    seen = defaultdict(set, {a: {i} for i, a in enumerate(st)})
    on = {a: r["stints"] for a, r in P.items()}

    def comp(a, o):        # whole game: seconds a is on while o is off, minus seconds both are on
        both = sum(max(0, min(q[1], w[1]) - max(q[0], w[0])) for q in on[a] for w in on[o])
        return sum(q[1] - q[0] for q in on[a]) - 2 * both
    by_t = defaultdict(list)
    for t, a, inn in rec.get("subs", []):
        if a in P:
            by_t[t].append((a, inn))
    mix = {"one": 0, "clean": 0, "amb": 0}
    pend_in, pend_lane = [], []
    for t in sorted(by_t):
        ev = by_t[t]
        ins = [a for a, i in ev if i]
        outs = [a for a, i in ev if not i]
        both = set(ins) & set(outs)
        ins, outs = [a for a in ins if a not in both], [a for a in outs if a not in both]
        empty = []
        for a in outs:
            if a in occ:
                i = occ.pop(a)
                L[i][-1][2] = t
                empty.append((i, P[a]["pos"], a))
        carried = bool(pend_in or pend_lane)
        ins, empty = pend_in + ins, pend_lane + empty
        if not ins and not empty:
            continue
        k = len(ins)
        all_amb = carried or k != len(empty)
        m = min(k, len(empty))
        cands = []
        for ai in (itertools.permutations(ins, m) if k > len(empty) else [tuple(ins)]):
            for ei in itertools.permutations(empty, m):
                pr = list(zip(ai, ei))
                cs = sum(comp(a, e[2]) for a, e in pr)
                score = cs + sum(CREDIT for a, e in pr if e[0] in seen[a])
                cands.append((-score, -sum(P[a]["pos"] == e[1] for a, e in pr), -sum(P[a]["pos"] == slot[e[0]] for a, e in pr), len(cands), pr, cs))
        cands.sort(key=lambda c: c[:4])
        best = cands[0]
        # decisive: on the complement alone (no credit), the chosen matching beats every other by DECISIVE+ s (Jon via the hub, 2026-12-18)
        decisive = m < 2 or all(best[5] - c[5] >= DECISIVE for c in cands[1:])
        pairs = [(a, e[0], all_amb or not decisive) for a, e in best[4]]
        la = [a for a in ins if a not in {x[0] for x in pairs}]
        li = [e for e in empty if e[0] not in {x[1] for x in pairs}]
        for a, i, amb in pairs:
            L[i].append([a, t, None, amb])
            occ[a] = i
            seen[a].add(i)
        pend_in, pend_lane = la, li
        amb = any(x[2] for x in pairs) or bool(la or li)
        mix["one" if k == 1 and len(empty) == 1 and not amb else "amb" if amb else "clean"] += 1
    for i, a in [(i, a) for a, i in occ.items()]:
        L[i][-1][2] = end
    lanes_ = [[s for s in lane if s[2] is not None and s[2] > s[1]] for lane in L]
    ok = not pend_in and not pend_lane
    lt = defaultdict(int)
    for lane in lanes_:
        ok = ok and abs(sum(s[2] - s[1] for s in lane) - end) == 0 and all(lane[j][2] == lane[j + 1][1] for j in range(len(lane) - 1)) and bool(lane) and lane[0][1] == 0
        for a, i, o, _ in lane:
            lt[a] += o - i
    ok = ok and all(lt.get(a, 0) == sum(o - i for i, o in r["stints"]) for a, r in P.items())
    return lanes_, mix, ok


def cached(brr, eid, stats):
    p = os.path.join(brr, "data", "cbb", "stints", SEASON, eid + ".json")
    if os.path.exists(p):
        rec = json.load(open(p, encoding="utf-8"))
        if rec.get("v") == 2:
            stats["cached"] += 1
            return rec
        stats["upgraded"] += 1
        old = rec
    else:
        old = None
    if stats["fetched"] or stats["errors"]:
        time.sleep(PACE)
    try:
        d = json.load(urllib.request.urlopen(SUMMARY + eid, timeout=30))
    except Exception as e:
        stats["errors"] += 1
        print("[stints %s] unreadable (%r): left for the next run" % (eid, e))
        return old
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
                pl = {espn_dk[x]: [r["st"], r["min"], r["recon"], r["stints"], r.get("pos", ""), r.get("fouls", [0, 0]), r.get("ft", [])]
                      for x, r in rec["players"].items() if x in espn_dk and r["team"] == v["espn_team"]}
                ln, mix, ok = lanes(rec, v["espn_team"]) if rec["pbp"] else ([], {"one": 0, "clean": 0, "amb": 0}, False)
                names = {x: r.get("sn", "") for x, r in rec["players"].items() if r["team"] == v["espn_team"]}
                ln = [[[espn_dk.get(a) or "", "" if espn_dk.get(a) else names.get(a, ""), i, o, int(m)] for a, i, o, m in lane] for lane in ln]
                games.append({k: g[k] for k in ("date", "event", "opp", "home", "score", "opp_score")} |
                             {"nOT": rec["nOT"], "pbp": rec["pbp"], "p": pl, "lanes": ln, "five_ok": ok, "sub_mix": mix})
            teams[t] = {"espn_team": v["espn_team"], "games": games}
        doc = {"kind": "dk-cbb-team-stints", "slate": name, "start": s["start"], "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
               "teams": teams}
        p = os.path.join(OUT, name + ".json")
        with open(p, "w") as fh:
            json.dump(doc, fh, separators=(",", ":"))
        pg = [g for v in teams.values() for g in v["games"]]
        rc = [x[2] for g in pg for x in g["p"].values()]
        print("%s: %d teams, %d games (%d with play-by-play); fetched %d (%d of them cached before V2.1), cached %d, errors %d; "
              "tonight's player-games %d, within 1 min of the box %d; %d bytes" % (name, len(teams), len(pg), sum(g["pbp"] for g in pg),
              stats["fetched"], stats["upgraded"], stats["cached"], stats["errors"], len(rc), sum(abs(x) <= 1 for x in rc), os.path.getsize(p)))
        mx = defaultdict(int)
        for g in pg:
            for k2, n in g["sub_mix"].items():
                mx[k2] += n
        ft = [f for g in pg for x in g["p"].values() for f in x[6]]
        tr = [f for f in ft if f["kind"] != "F5"]
        print("  lanes: %d of %d play-by-play games clean (5 on court, lane time = stint time); sub moments %s; foul-trouble "
              "sub-outs %d (%s) on tonight's players, %.2f a game; of the F2-F4, %d of %d sat 3+ min"
              % (sum(g["five_ok"] for g in pg), sum(g["pbp"] for g in pg), dict(mx), len(ft),
                 dict(sorted(defaultdict(int, {k2: sum(1 for f in ft if f["kind"] == k2) for k2 in ("F2", "F3", "F4", "F5")}).items())),
                 len(ft) / max(1, len(pg)), sum(f["sat"] >= 180 for f in tr), len(tr)))


if __name__ == "__main__":
    main()
