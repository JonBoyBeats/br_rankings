"""Minutes tags (CBB post-slate review; Jon, 2026-12-18). Analysis only: nothing here touches a projection, the card or a pick.

Every player on the Minutes card gets one tag per game, by rule, from analysis/cbb/dk/minutes_card.json (Ours = final minutes
at lock). Jon's confirmed reads override (analysis/cbb/dk/minutes_tags/overrides.csv). Then each team-game gets a game-script
tag and a shape tag, and players and teams get profiles across games. Questionable rows go to flags.csv for Jon to revisit.

Matter class (Jon: what counts is players who mattered before and after, or didn't matter before and did after; a guy who
popped up for a few minutes and still didn't matter is noise). Stricter than the card's filter:
  before  max(ours, pre, Gajewski) >= 12 or projected own >= 3% or a DraftKings Q / Out tag with ours or Gajewski >= 12
  after   actual >= 12 or real own >= 3% (biggest contest) or DK points >= 20
  BOTH (before and after), SURPRISE (after only), FADE (before only), NOISE (neither).

Player tags, first match wins (d = actual - ours final):
  OUT-OK           ours 0 because Out / Jon's mark, and he didn't play
  OUT-WRONG-SMALL  ours 0 because Out / Jon's mark, played 1-10
  OUT-WRONG-BIG    ours 0 because Out / Jon's mark, played more than 10
  LATE-NEWS?       didn't play, ours >= 15 and Gajewski >= 15 (or no Gajewski on file)
  OURS-ONLY-IN     didn't play, ours >= 15, Gajewski under 15 (we had him in, Gajewski didn't)
  DNP              didn't play, ours under 15 (end of the rotation)
  ON-MARK / OVER / UNDER   |d| < 5 / d >= 5 / d <= -5
Team-game tags: script OT (team minutes > 208), TIGHT (final margin <= 6 and starters +5 or more), BLOWOUT (margin >= 15 and
starters -5 or less); shape CLEAN (no player off by SHAPE_BIG+), ONE-OFF (1), SWAP (2, opposite signs), ROTATION (3+), TEAM-MISS
(sum |d| over the players that count >= TEAM_MISS), counting BOTH / SURPRISE / FADE players and leaving out OUT-OK.
Player profile (BOTH games): INSULATED with 4+ games, ON-MARK in 75%+ and mean |d| <= 4; SWINGY with 3+ games, ON-MARK in
40% or fewer and mean |d| >= 6.

  python3 scripts/dk_minutes_tags.py
"""
import csv, json, os, statistics as stt
from collections import defaultdict

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
DK = os.path.join(ROOT, "analysis", "cbb", "dk")
OUT = os.path.join(DK, "minutes_tags")
LOW, OWN_LOW, FP_LOW, HOT, BIG_IN, OUT_SMALL, TEAM_MISS = 12.0, 3.0, 20.0, 5.0, 15.0, 10.0, 80.0
SHAPE_BIG = 8.0  # a player off by this much counts toward the team's shape


def f(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def real_own():
    by = defaultdict(lambda: defaultdict(dict))
    ent = defaultdict(dict)
    for r in csv.DictReader(open(os.path.join(DK, "own_eval.csv"), encoding="utf-8")):
        s = r["date"] + "_" + r["draft_group"]
        by[s][r["contest_id"]][r["dk_id"]] = f(r["own_actual"]) or 0.0
        ent[s][r["contest_id"]] = f(r["entries"]) or 0
    return {s: by[s][max(ent[s], key=ent[s].get)] for s in by}


def overrides():
    p = os.path.join(OUT, "overrides.csv")
    if not os.path.exists(p):
        return {}
    return {(r["date"], r["team"], r["player"]): r for r in csv.DictReader(open(p, encoding="utf-8"))}


def ptag(p, ob):
    ours, act, gj, d = p["ours"], p["act"], p["gj"], p["d_ours"]
    if ours == 0 and (ob != "none" or p["tag"] == "Out"):
        return "OUT-OK" if act == 0 else "OUT-WRONG-SMALL" if act <= OUT_SMALL else "OUT-WRONG-BIG"
    if act == 0 and ours > 0:
        if ours >= BIG_IN:
            return "LATE-NEWS?" if gj is None or gj >= BIG_IN else "OURS-ONLY-IN"
        return "DNP"
    return "ON-MARK" if abs(d) < HOT else "OVER" if d > 0 else "UNDER"


def main():
    card = json.load(open(os.path.join(DK, "minutes_card.json"), encoding="utf-8"))
    slates = card["slates"] if isinstance(card["slates"], list) else list(card["slates"].values())
    own, ovr = real_own(), overrides()
    pg, tg, seen = [], [], set()
    for s in sorted(slates, key=lambda x: x["slate"]):
        rows = {}
        path = os.path.join(DK, s["slate"] + ".csv")
        if os.path.exists(path):
            for r in csv.DictReader(open(path, encoding="utf-8")):
                rows[(r["team"], r["name"])] = r
        ro = own.get(s["slate"], {})
        for t in s["teams"]:
            key = (s["date"], t["team"])
            if key in seen:  # the same game on two slates of one night: keep the first
                continue
            seen.add(key)
            l = t.get("line") or {}
            tot = sum(p["act"] for p in t["players"])
            items = []
            for p in t["players"]:
                r = rows.get((t["team"], p["name"]), {})
                pre = p["pre"] if p.get("pre") is not None else p["ours"]
                before = max(p["ours"], pre, p["gj"] or 0) >= LOW or (f(r.get("own")) or 0) >= OWN_LOW
                after = p["act"] >= LOW or ro.get(r.get("dk_id"), 0.0) >= OWN_LOW or (f(r.get("actual_dk")) or 0) >= FP_LOW
                cls = "BOTH" if before and after else "SURPRISE" if after else "FADE" if before else "NOISE"
                tag, src = ptag(p, p.get("out_by", "none")), "rule"
                o = ovr.get((s["date"], t["team"], p["name"]))
                if o:
                    tag, src = o["tag"], "jon"
                items.append((p, cls, tag, src))
                pg.append({"date": s["date"], "slate": s["slate"], "team": t["team"], "game": t["game"], "player": p["name"],
                           "starter": {True: "S", False: "", None: ""}[p.get("st")], "ours": p["ours"], "pre": pre, "gj": p["gj"],
                           "act": p["act"], "d_ours": p["d_ours"], "d_gj": p["d_gj"], "dk_tag": p["tag"], "out_by": p.get("out_by", ""),
                           "own_proj": f(r.get("own")), "own_real": ro.get(r.get("dk_id")), "dk_pts": f(r.get("actual_dk")),
                           "class": cls, "tag": tag, "tag_src": src})
            cnt = [(p, tag) for p, cls, tag, src in items if cls != "NOISE" and tag != "OUT-OK"]
            big = [p["d_ours"] for p, tag in cnt if abs(p["d_ours"]) >= SHAPE_BIG]
            miss = sum(abs(p["d_ours"]) for p, tag in cnt)
            shape = ("TEAM-MISS" if miss >= TEAM_MISS else "CLEAN" if not big else "ONE-OFF" if len(big) == 1 else
                     "SWAP" if len(big) == 2 and big[0] * big[1] < 0 else "ROTATION")
            m, sh = l.get("margin"), t.get("st_shift")
            script = ("OT" if tot > 208 else "TIGHT" if m is not None and abs(m) <= 6 and (sh or 0) >= HOT else
                      "BLOWOUT" if m is not None and abs(m) >= 15 and (sh or 0) <= -HOT else "")
            o, src = ovr.get((s["date"], t["team"], "")), "rule"  # a row with no player is Jon's team read
            if o:
                shape, src = o["tag"], "jon"
            tg.append({"date": s["date"], "slate": s["slate"], "team": t["team"], "game": t["game"], "spread": l.get("spread"),
                       "margin": m, "d_total": l.get("d_total"), "st_shift": sh, "bench_shift": t.get("bench_shift"),
                       "miss": round(miss, 1), "big_misses": len(big), "script": script, "shape": shape, "shape_src": src})
    os.makedirs(OUT, exist_ok=True)
    for name, data in (("player_games.csv", pg), ("team_games.csv", tg)):
        w = csv.DictWriter(open(os.path.join(OUT, name), "w", newline="", encoding="utf-8"), fieldnames=list(data[0]))
        w.writeheader()
        w.writerows(data)

    # player profiles over the games where he mattered before and after
    by = defaultdict(list)
    for r in pg:
        if r["class"] == "BOTH" and not r["tag"].startswith("OUT"):
            by[(r["team"], r["player"])].append(r)
    scr = {(r["date"], r["team"]): r["script"] for r in tg}
    prof = []
    for (team, pl), rs in by.items():
        ds = [r["d_ours"] for r in rs]
        on = sum(abs(d) < HOT for d in ds) / len(ds)
        tight = [r["d_ours"] for r in rs if scr.get((r["date"], team)) in ("TIGHT", "OT")]
        lab = ("INSULATED" if len(ds) >= 4 and on >= 0.75 and stt.mean(abs(d) for d in ds) <= 4 else
               "SWINGY" if len(ds) >= 3 and on <= 0.4 and stt.mean(abs(d) for d in ds) >= 6 else "")
        prof.append({"team": team, "player": pl, "games": len(ds), "starts": sum(r["starter"] == "S" for r in rs),
                     "avg_act": round(stt.mean(r["act"] for r in rs), 1), "on_mark": round(on, 2), "mean_d": round(stt.mean(ds), 1),
                     "mean_abs_d": round(stt.mean(abs(d) for d in ds), 1), "tight_mean_d": round(stt.mean(tight), 1) if tight else "",
                     "dnp": sum(r["tag"] in ("DNP", "LATE-NEWS?", "OURS-ONLY-IN") for r in rs), "label": lab})
    prof.sort(key=lambda r: (r["team"], -r["avg_act"]))
    w = csv.DictWriter(open(os.path.join(OUT, "players.csv"), "w", newline="", encoding="utf-8"), fieldnames=list(prof[0]))
    w.writeheader()
    w.writerows(prof)

    # flags for Jon: the rows a rule can't settle
    fl = []
    for r in pg:
        why = ""
        if r["tag_src"] == "jon":
            continue
        if r["tag"] in ("LATE-NEWS?", "OURS-ONLY-IN", "OUT-WRONG-BIG"):
            why = r["tag"]
        elif r["class"] == "SURPRISE" and r["act"] >= 15 and r["d_ours"] >= 10:
            why = "came from nowhere"
        if why:
            fl.append({"date": r["date"], "team": r["team"], "player": r["player"], "ours": r["ours"], "gj": r["gj"], "act": r["act"], "why": why})
    for r in tg:
        if r["shape"] == "TEAM-MISS" and r["shape_src"] == "rule":
            fl.append({"date": r["date"], "team": r["team"], "player": "", "ours": "", "gj": "", "act": "", "why": "TEAM-MISS %.0f" % r["miss"]})
    fl.sort(key=lambda r: (r["date"], r["team"], r["player"]))
    w = csv.DictWriter(open(os.path.join(OUT, "flags.csv"), "w", newline="", encoding="utf-8"), fieldnames=list(fl[0]))
    w.writeheader()
    w.writerows(fl)
    # team profiles, one section per team with 3+ games, for Jon's minutes tool
    tgs = defaultdict(list)
    for r in tg:
        tgs[r["team"]].append(r)
    pr = defaultdict(list)
    for p in prof:
        pr[p["team"]].append(p)
    md = ["# Team minutes profiles", "", "Built by scripts/dk_minutes_tags.py from the Minutes card (Ours = final minutes at lock). "
          "Insulated: on our number (within 5) in 75%+ of 4+ games. Swingy: on it in 40% or fewer of 3+ games, off by 6+ on average. "
          "Only games where the player mattered before and after count.", "",
          "Descriptive only: insulated and swingy rest on as few as 3 to 4 games per player (7 at most). Read them as what happened so far, "
          "not as a rule for projecting minutes.", ""]
    for team in sorted(tgs, key=lambda k: (-len(tgs[k]), k)):
        gs = tgs[team]
        if len(gs) < 3:
            continue
        sc = defaultdict(int)
        for g in gs:
            sc[g["shape"]] += 1
        md += ["## %s (%d games, avg miss %.0f)" % (team, len(gs), stt.mean(g["miss"] for g in gs)),
               "Shapes: " + ", ".join("%s %d" % (k, v) for k, v in sorted(sc.items(), key=lambda x: -x[1])),
               "Games: " + "; ".join("%s %s%s %s%s" % (g["date"][5:], g["game"], " " + g["script"] if g["script"] else "", g["shape"],
                                                     "" if g["shape_src"] == "rule" else " (Jon)") for g in gs)]
        ins = [p for p in pr[team] if p["label"] == "INSULATED"]
        sw = [p for p in pr[team] if p["label"] == "SWINGY"]
        if ins:
            md.append("Insulated: " + "; ".join("%s (%d g, %.0f min, on %d%%)" % (p["player"], p["games"], p["avg_act"], p["on_mark"] * 100) for p in ins))
        if sw:
            md.append("Swingy: " + "; ".join("%s (%d g, %.0f min, mean %+.1f, |d| %.1f)" % (p["player"], p["games"], p["avg_act"], p["mean_d"], p["mean_abs_d"]) for p in sw))
        md.append("")
    open(os.path.join(OUT, "teams.md"), "w", encoding="utf-8").write("\n".join(md))
    print("%d player-games, %d team-games, %d player profiles (%d insulated, %d swingy), %d flags" % (
        len(pg), len(tg), len(prof), sum(p["label"] == "INSULATED" for p in prof), sum(p["label"] == "SWINGY" for p in prof), len(fl)))


if __name__ == "__main__":
    main()
