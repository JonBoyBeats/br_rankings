"""The Minutes card (CBB Results tab; Jon via the hub, 2026-12-17). Review only: nothing here touches a projection or a pick.

One card per slate, picked by date, read on a phone: one block per team, games in tip order. The team header carries the
team's sum |actual - projected| for ours and Gajewski's, and the rotation size (players at ROT_MIN+ minutes) projected
(ours) and actual. Players sort by actual minutes, high to low: Player, Sal, Ours, GJ, Actual, d ours, d GJ, the DraftKings
tag (Q / Out). NO automatic tags: Jon's read is his own (scripts/dk_minutes_team.py's tags are a later cross-check).

A player is hidden only when he didn't matter BEFORE the games and didn't matter AFTER:
  before  ours < MIN_LOW and Gajewski < MIN_LOW (none on file counts as under) and our projected ownership < OWN_LOW (%)
          and no DraftKings Q / Out tag;
  after   actual minutes < MIN_LOW and real ownership < OWN_LOW (%) and DraftKings points < FP_LOW.
Each team ends with "+N hidden". Real ownership: own_eval.csv's own_actual in the slate's biggest contest (most entries);
a player not in it counts as 0. The team sums cover every player, the hidden ones included.

Sources: analysis/cbb/dk/<date>_<draft group>.csv (ours = min_proj, actual = min, own = projected ownership, actual_dk,
status); battle-royale-research data/dk/cbb/sources/gajewski_table.csv (src_min; the last row per player wins) and
data/dk/cbb/<date>_<draft group>.csv (Game Info: the tip times, for the order).

The game line on each team header (Jon via the hub, 2026-12-17): the lock-time spread and total from the night file
(spread, ou: cbb_daily.py copies them from the mirror's dk_cbb_morning.json as it stood just before the first game; the
spread is the team's side, negative = favourite), the implied team total (ou / 2 - spread / 2), and the final from
battle-royale-research data/cbb/box/2026-27/<event>.json (ESPN's teams[id].score; the event is the one both teams' players
are in, on the slate date or the next UTC day): the margin, d total = both scores - ou, d team = score - implied, covered by
= margin + spread (negative: didn't cover). A game with no stored final shows its line only.
Starters (Jon via the hub, 2026-12-17): the box's own starter flag ("st") from the same event; each player carries st
(true / false; null with no box), and the team header the starters' and the bench's net shift, sum(actual - ours), over
every player (the hidden ones too). No box (PSU@MSST 11-27): no markers, no shift.

Ours is the FINAL minutes (Jon via the hub, 2026-12-18): what the board we played had at lock. A player Out tonight shows
0, the pipeline's Out (its status, his minutes already with his teammates) or Jon's page Mark out (the build's outs,
analysis/cbb/dk/builds/dk_bank_<slate>.json); out_by says which (pipeline / jon / none). A team with a Jon mark is refit
the page's way (scripts/dk_final_minutes.js, dk.html applyOuts with DKSim) from the mirror's dk_cbb_morning.json as it stood
at the last commit before the slate's start; with no min_pre there (projections before 2026-11-25) the page's older
hand-off, and with no lock-time file at all only the marked player goes to 0: both counted approximate (team "approx").
From 2026-12-15 a mark on a player Gajewski had under MIN_LOW refits no teammate (the page's Rule 7). A player whose final differs
by PRE_SHOW+ keeps his pipeline minutes as "pre". |miss|, the starters / bench shift, the rotation and the deltas use final.
Each team carries refit (a Jon mark refit it), approx, and min_total (final minutes of its players not Out, hidden included).

  python3 scripts/dk_minutes_card.py --brr ../battle-royale-research --mirror ../br-adp-mirror
(--mirror: a full git clone of br-adp-mirror; left out, Jon's marks still go to 0 but every marked team is approximate)
writes analysis/cbb/dk/minutes_card.json and prints the filter's counts.
"""
import argparse, csv, datetime as dt, glob, json, os, re, subprocess
from collections import defaultdict

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
DK = os.path.join(ROOT, "analysis", "cbb", "dk")
OUT = os.path.join(DK, "minutes_card.json")
MIN_LOW, OWN_LOW, FP_LOW, ROT_MIN = 6.0, 1.0, 10.0, 5.0
PRE_SHOW = 0.5           # a player's pipeline minutes ("pre") are carried when final differs by this much or more


def f(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def gj_table(brr):
    out = defaultdict(dict)
    p = os.path.join(brr, "data", "dk", "cbb", "sources", "gajewski_table.csv")
    for r in csv.DictReader(open(p, encoding="utf-8")):
        if f(r.get("src_min")) is not None:
            out[r["slate"]][r["dk_id"]] = f(r["src_min"])
    return out


def tips(brr, slate):
    """game ("A@B") -> tip time, from the saved DraftKings salary file; {} when there is none."""
    p = os.path.join(brr, "data", "dk", "cbb", slate + ".csv")
    out = {}
    if os.path.exists(p):
        for r in csv.DictReader(open(p, encoding="utf-8")):
            m = re.match(r"(\S+@\S+) (\d+/\d+/\d+ \d+:\d+[AP]M)", r.get("Game Info") or "")
            if m:
                out.setdefault(m.group(1), dt.datetime.strptime(m.group(2), "%m/%d/%Y %I:%M%p"))
    return out


def real_own():
    """slate -> {dk_id: own_actual %} in the slate's biggest contest."""
    by = defaultdict(lambda: defaultdict(dict))
    size = defaultdict(dict)
    for r in csv.DictReader(open(os.path.join(DK, "own_eval.csv"), encoding="utf-8")):
        s = "%s_%s" % (r["date"], r["draft_group"])
        by[s][r["contest_id"]][r["dk_id"]] = f(r["own_actual"]) or 0.0
        size[s][r["contest_id"]] = max(size[s].get(r["contest_id"], 0), int(f(r["entries"]) or 0))
    return {s: cs[max(size[s], key=size[s].get)] for s, cs in by.items()}


def finals(brr):
    """(espn athlete id -> {event ids}, event id -> {"date", "teams": {team id: {"score"}}, "p": ...})."""
    ath, evs = defaultdict(set), {}
    for p in glob.glob(os.path.join(brr, "data", "cbb", "box", "*", "*.json")):
        d = json.load(open(p, encoding="utf-8"))
        if "teams" not in d or "date" not in d:
            continue
        i = str(d.get("id") or os.path.basename(p)[:-5])
        evs[i] = d
        for a in d.get("p") or {}:
            ath[a].add(i)
    return ath, evs


def game_line(rows, team, opp, fin, date):
    """(the team's line and result, None for any part not on file; the game's box players {espn id: {..., "st"}} or None)."""
    me = next((r for r in rows if r["team"] == team and r["spread"] != "" and r["ou"] != ""), None)
    sp, ou = (f(me["spread"]), f(me["ou"])) if me else (None, None)
    out = {"spread": sp, "ou": ou, "implied": None if sp is None or ou is None else round(ou / 2 - sp / 2, 2),
           "score": None, "opp_score": None}
    box = None
    if fin:
        ath, evs = fin
        d0 = dt.date.fromisoformat(date)
        win = {d0.isoformat(), (d0 + dt.timedelta(days=1)).isoformat()}
        side = lambda t: {e for r in rows if r["team"] == t for e in ath.get(r.get("espn") or "", ()) if evs[e]["date"][:10] in win}
        ev = side(team) & side(opp)
        if len(ev) == 1:
            e = evs[ev.pop()]
            box = e.get("p") or None
            mine = {e["p"][r["espn"]]["t"] for r in rows if r["team"] == team and r.get("espn") in e["p"]}
            if len(mine) == 1:
                tid = mine.pop()
                sc = {k: v.get("score") for k, v in e["teams"].items()}
                o = [v for k, v in sc.items() if k != tid]
                if sc.get(tid) is not None and len(o) == 1 and o[0] is not None:
                    out["score"], out["opp_score"] = sc[tid], o[0]
    if out["score"] is not None:
        m = out["score"] - out["opp_score"]
        out["margin"] = m
        out["d_total"] = None if ou is None else round(out["score"] + out["opp_score"] - ou, 2)
        out["d_team"] = None if out["implied"] is None else round(out["score"] - out["implied"], 2)
        out["cover"] = None if sp is None else round(m + sp, 2)
    return out, box


RULE7_FROM = "2026-12-15"


def lock_players(mirror, brr, slate, cache):
    """{dk_id: card} from the mirror's dk_cbb_morning.json at its last commit before the slate's start; None if none."""
    lob = os.path.join(brr, "data", "dk", "cbb", slate + "_lobby.json")
    if not mirror or not os.path.exists(lob):
        return None
    start = json.load(open(lob))["draft_group"]["StartDate"][:19] + "Z"
    dg = int(slate.split("_")[1])
    hs = subprocess.run(["git", "-C", mirror, "log", "-40", "--format=%H", "--before=" + start, "--", "dk_cbb_morning.json"],
                        capture_output=True, text=True, check=True).stdout.split()
    for h in hs:
        if h not in cache:
            cache[h] = json.loads(subprocess.run(["git", "-C", mirror, "show", h + ":dk_cbb_morning.json"],
                                                 capture_output=True, text=True, check=True).stdout)
        s = next((x for x in cache[h].get("slates", []) if x.get("draft_group_id") == dg), None)
        if s and s.get("players"):
            return s["players"]
    return None


def final_minutes(slate, rows, gj, mirror, brr, cache):
    """({dk_id: final minutes}, {dk_id: out_by}, {team: approximate}) for the slate: see the module's doc."""
    b = os.path.join(DK, "builds", "dk_bank_%s.json" % slate)
    outs = set((json.load(open(b)).get("outs") or {}) if os.path.exists(b) else ())
    out_by = {r["dk_id"]: "pipeline" if r.get("status") == "Out" else "jon" if r["dk_id"] in outs else "none" for r in rows}
    final = {r["dk_id"]: 0.0 if out_by[r["dk_id"]] != "none" else (f(r["min_proj"]) or 0.0) for r in rows}
    team_of = {r["dk_id"]: r["team"] for r in rows}
    marked = defaultdict(list)
    for i in outs:
        if out_by.get(i) == "jon" and not (slate[:10] >= RULE7_FROM and gj.get(i) is not None and gj[i] < MIN_LOW):
            marked[team_of[i]].append(i)
    if not marked:
        return final, out_by, {}
    lp = lock_players(mirror, brr, slate, cache)
    approx = {t: True for t in marked}
    if lp:
        teams = []
        for t, fl in sorted(marked.items()):
            cards = [dict(id=i, min=p.get("min"), min_pre=p.get("min_pre"), min_ctx=p.get("min_ctx"), min_f1_from=p.get("min_f1_from"),
                          p_play=p.get("p_play"), roster=p.get("roster") or "", out=p.get("status") == "Out" or i in outs)
                     for i, p in lp.items() if team_of.get(i) == t]
            teams.append((t, {"cards": cards, "flipped": fl}))
        js = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dk_final_minutes.js")
        res = json.loads(subprocess.run(["node", js], input=json.dumps({"teams": [x for _, x in teams]}), capture_output=True,
                                        text=True, check=True).stdout)
        for (t, _), r in zip(teams, res):
            approx[t] = r["path"] != "refit"
            for i, m in r["min"].items():
                if i in final and out_by[i] == "none":
                    final[i] = m
    return final, out_by, approx


def r1(v):
    return None if v is None else round(v, 1)


def card(slate, rows, gj, tip, own, fin=None, fm=None):
    teams = defaultdict(list)
    for r in rows:
        teams[r["team"]].append(r)
    games = sorted({r["game"] for r in rows}, key=lambda g: (tip.get(g) or dt.datetime.max, g))
    blocks, shown, hidden = [], 0, 0
    final, out_by, approx = fm or ({r["dk_id"]: f(r["min_proj"]) or 0.0 for r in rows}, {}, {})
    for g in games:
        for t in g.split("@"):
            if t not in teams:
                continue
            ps, out, nh = [], [], 0
            opp = [x for x in g.split("@") if x != t][0]
            line, box = game_line(rows, t, opp, fin, slate[:10])
            for r in teams[t]:
                st = None if not box else bool((box.get(r.get("espn") or "") or {}).get("st"))
                pre, ours = f(r["min_proj"]) or 0.0, final[r["dk_id"]]
                act, gm, ob = f(r["min"]) or 0.0, gj.get(r["dk_id"]), out_by.get(r["dk_id"], "none")
                tag = {"Questionable": "Q", "Out": "Out"}.get(r.get("status") or "", "")
                before = max(ours, pre) < MIN_LOW and (gm or 0) < MIN_LOW and (f(r.get("own")) or 0) < OWN_LOW and not tag
                after = act < MIN_LOW and own.get(r["dk_id"], 0.0) < OWN_LOW and (f(r.get("actual_dk")) or 0) < FP_LOW
                ps.append((ours, act, gm, st))
                if before and after:
                    nh += 1
                    continue
                out.append({"name": r["name"], "sal": int(f(r["salary"]) or 0), "ours": r1(ours), "gj": r1(gm), "act": r1(act),
                            "d_ours": r1(act - ours), "d_gj": None if gm is None else r1(act - gm), "tag": tag, "st": st,
                            "pre": r1(pre) if abs(pre - ours) >= PRE_SHOW else None, "out_by": ob})
            out.sort(key=lambda p: (-p["act"], -p["ours"], p["name"]))
            gjs = [abs(a - gm) for o, a, gm, st in ps if gm is not None]
            starters = [(o, a) for o, a, gm, st in ps if st] if box else None
            blocks.append({"team": t, "game": g, "line": line,
                           "starters": None if starters is None else len(starters),
                           "st_shift": None if starters is None else r1(sum(a - o for o, a in starters)),
                           "bench_shift": None if starters is None else r1(sum(a - o for o, a, gm, st in ps if not st)), "tip": tip[g].strftime("%I:%M %p ET").lstrip("0") if g in tip else "",
                           "sum_ours": r1(sum(abs(a - o) for o, a, gm, st in ps)), "sum_gj": r1(sum(gjs)) if gjs else None,
                           "rot_ours": sum(o >= ROT_MIN for o, a, gm, st in ps), "rot_act": sum(a >= ROT_MIN for o, a, gm, st in ps),
                           "players": out, "hidden": nh, "approx": bool(approx.get(t)), "refit": t in approx,
                           "min_total": r1(sum(final[r["dk_id"]] for r in teams[t] if out_by.get(r["dk_id"], "none") == "none"))})
            shown += len(out)
            hidden += nh
    date, dg = slate.split("_")
    return {"slate": slate, "date": date, "draft_group": dg, "gj": bool(gj), "teams": blocks, "shown": shown, "hidden": hidden}


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--brr", required=True)
    a.add_argument("--mirror")
    a = a.parse_args()
    cache = {}
    gj, own, fin = gj_table(a.brr), real_own(), finals(a.brr)
    slates = []
    for p in sorted(glob.glob(os.path.join(DK, "????-??-??_*.csv"))):
        slate = os.path.basename(p)[:-4]
        if not re.match(r"\d{4}-\d\d-\d\d_\d+$", slate):
            continue
        rows = list(csv.DictReader(open(p, encoding="utf-8")))
        if not rows or "min" not in rows[0] or not any(r["min"] != "" for r in rows):
            continue                                  # not graded yet
        g = gj.get(slate, {})
        slates.append(card(slate, rows, g, tips(a.brr, slate), own.get(slate, {}), fin, final_minutes(slate, rows, g, a.mirror, a.brr, cache)))
    slates.sort(key=lambda s: s["slate"], reverse=True)
    doc = {"kind": "dk-cbb-minutes-card", "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
           "filter": {"min_low": MIN_LOW, "own_low": OWN_LOW, "fp_low": FP_LOW, "rot_min": ROT_MIN}, "slates": slates}
    with open(OUT, "w") as fh:
        json.dump(doc, fh, separators=(",", ":"))
    tot_s, tot_h = sum(s["shown"] for s in slates), sum(s["hidden"] for s in slates)
    for s in slates:
        if s["slate"] == "2026-12-14_158001":
            print("12-14 (158001): %d shown, %d hidden of %d" % (s["shown"], s["hidden"], s["shown"] + s["hidden"]))
    lines = [t["line"] for s in slates for t in s["teams"]]
    print("starters on file: %d of %d teams (5 each: %d)" % (sum(t["starters"] is not None for s in slates for t in s["teams"]), len(lines),
                                                            sum(t["starters"] == 5 for s in slates for t in s["teams"])))
    print("lines on file: %d of %d teams; finals on file: %d of %d" % (sum(l["spread"] is not None for l in lines), len(lines),
                                                                      sum(l["score"] is not None for l in lines), len(lines)))
    ap = [(s["slate"], t["team"]) for s in slates for t in s["teams"] if t["approx"]]
    print("Jon's marks: %d players (%d at %g+ pipeline minutes) on %d teams; approximate (no lock-time min_pre / file): %d teams %s" % (
        sum(p["out_by"] == "jon" for s in slates for t in s["teams"] for p in t["players"]),
        sum(p["out_by"] == "jon" and (p["pre"] or 0) >= MIN_LOW for s in slates for t in s["teams"] for p in t["players"]), MIN_LOW,
        len({(s["slate"], t["team"]) for s in slates for t in s["teams"] if any(p["out_by"] == "jon" for p in t["players"])}), len(ap), ap))
    print("%d slates: %d shown, %d hidden; per slate %.1f shown, %.1f hidden (%.0f%% hidden); %d with Gajewski; %d bytes" % (
        len(slates), tot_s, tot_h, tot_s / len(slates), tot_h / len(slates), 100.0 * tot_h / (tot_s + tot_h),
        sum(s["gj"] for s in slates), os.path.getsize(OUT)))


if __name__ == "__main__":
    main()
