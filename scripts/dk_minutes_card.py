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

  python3 scripts/dk_minutes_card.py --brr ../battle-royale-research
writes analysis/cbb/dk/minutes_card.json and prints the filter's counts.
"""
import argparse, csv, datetime as dt, glob, json, os, re
from collections import defaultdict

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
DK = os.path.join(ROOT, "analysis", "cbb", "dk")
OUT = os.path.join(DK, "minutes_card.json")
MIN_LOW, OWN_LOW, FP_LOW, ROT_MIN = 6.0, 1.0, 10.0, 5.0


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


def r1(v):
    return None if v is None else round(v, 1)


def card(slate, rows, gj, tip, own):
    teams = defaultdict(list)
    for r in rows:
        teams[r["team"]].append(r)
    games = sorted({r["game"] for r in rows}, key=lambda g: (tip.get(g) or dt.datetime.max, g))
    blocks, shown, hidden = [], 0, 0
    for g in games:
        for t in g.split("@"):
            if t not in teams:
                continue
            ps, out, nh = [], [], 0
            for r in teams[t]:
                ours, act, gm = f(r["min_proj"]) or 0.0, f(r["min"]) or 0.0, gj.get(r["dk_id"])
                tag = {"Questionable": "Q", "Out": "Out"}.get(r.get("status") or "", "")
                before = ours < MIN_LOW and (gm or 0) < MIN_LOW and (f(r.get("own")) or 0) < OWN_LOW and not tag
                after = act < MIN_LOW and own.get(r["dk_id"], 0.0) < OWN_LOW and (f(r.get("actual_dk")) or 0) < FP_LOW
                ps.append((ours, act, gm))
                if before and after:
                    nh += 1
                    continue
                out.append({"name": r["name"], "sal": int(f(r["salary"]) or 0), "ours": r1(ours), "gj": r1(gm), "act": r1(act),
                            "d_ours": r1(act - ours), "d_gj": None if gm is None else r1(act - gm), "tag": tag})
            out.sort(key=lambda p: (-p["act"], -p["ours"], p["name"]))
            gjs = [abs(a - gm) for o, a, gm in ps if gm is not None]
            blocks.append({"team": t, "game": g, "tip": tip[g].strftime("%I:%M %p ET").lstrip("0") if g in tip else "",
                           "sum_ours": r1(sum(abs(a - o) for o, a, gm in ps)), "sum_gj": r1(sum(gjs)) if gjs else None,
                           "rot_ours": sum(o >= ROT_MIN for o, a, gm in ps), "rot_act": sum(a >= ROT_MIN for o, a, gm in ps),
                           "players": out, "hidden": nh})
            shown += len(out)
            hidden += nh
    date, dg = slate.split("_")
    return {"slate": slate, "date": date, "draft_group": dg, "gj": bool(gj), "teams": blocks, "shown": shown, "hidden": hidden}


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--brr", required=True)
    a = a.parse_args()
    gj, own = gj_table(a.brr), real_own()
    slates = []
    for p in sorted(glob.glob(os.path.join(DK, "????-??-??_*.csv"))):
        slate = os.path.basename(p)[:-4]
        if not re.match(r"\d{4}-\d\d-\d\d_\d+$", slate):
            continue
        rows = list(csv.DictReader(open(p, encoding="utf-8")))
        if not rows or "min" not in rows[0] or not any(r["min"] != "" for r in rows):
            continue                                  # not graded yet
        slates.append(card(slate, rows, gj.get(slate, {}), tips(a.brr, slate), own.get(slate, {})))
    slates.sort(key=lambda s: s["slate"], reverse=True)
    doc = {"kind": "dk-cbb-minutes-card", "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
           "filter": {"min_low": MIN_LOW, "own_low": OWN_LOW, "fp_low": FP_LOW, "rot_min": ROT_MIN}, "slates": slates}
    with open(OUT, "w") as fh:
        json.dump(doc, fh, separators=(",", ":"))
    tot_s, tot_h = sum(s["shown"] for s in slates), sum(s["hidden"] for s in slates)
    for s in slates:
        if s["slate"] == "2026-12-14_158001":
            print("12-14 (158001): %d shown, %d hidden of %d" % (s["shown"], s["hidden"], s["shown"] + s["hidden"]))
    print("%d slates: %d shown, %d hidden; per slate %.1f shown, %.1f hidden (%.0f%% hidden); %d with Gajewski; %d bytes" % (
        len(slates), tot_s, tot_h, tot_s / len(slates), tot_h / len(slates), 100.0 * tot_h / (tot_s + tot_h),
        sum(s["gj"] for s in slates), os.path.getsize(OUT)))


if __name__ == "__main__":
    main()
