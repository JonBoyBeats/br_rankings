"""Grade a slate's shadow minutes (Jon via the hub, 2026-12-18): Jon's minutes from the shadow page against ours and
Gajewski's, by the box. Review only: nothing here touches a projection or a pick.

Inputs, for one slate:
  the save   dk-sync shadow_minutes/<slate>.csv (the page's Save; --sync <dk-sync checkout> copies it to
             analysis/cbb/dk/shadow_minutes/<slate>.csv, which is what's read): player, dk_id, team, ours (the page's
             snapshot), gj, jon, changed, late, jon_lo, jon_hi, jon_blind. Rows saved late (after lock) are counted, not graded.
  actual     the night file analysis/cbb/dk/<slate>.csv's min (no min yet: "not graded yet", nothing written).
  ours       the final minutes at lock, scripts/dk_minutes_card.py final_minutes() (pipeline Outs and Jon's marks at 0,
             his teams refit): the same "Ours" the minutes card shows. The snapshot (the save's ours) is graded too.
  GJ         scripts/dk_minutes_card.py gj_table() (Gajewski's src_min); a row with none is left out of the GJ sums.
Rows graded: the save's on-time rows; with no save, every night-file player (ours and GJ only, the minutes card's rows:
its per-team sums come out the same; Jon's counts read 0).
Per team-game and overall: n and sum |actual - x| for x = jon, ours (final), ours (snapshot), on all rows and on the
rows Jon changed, and on the touched teams (any on-time row Jon changed: a per-team Save writes the whole slate, so
an untouched team's rows save as ours and would inflate Jon = ours; the hub, 2026-12-19); GJ and ours side by side on the rows GJ has. Ranges (jon_lo..jon_hi): the share of actuals inside and
the average width, overall and on changed rows; rows without a range are left out and counted.
Blind (Jon via the hub, 2026-12-21): jon_blind, his minutes before he revealed GJ for the team (his minutes at save for a
team he never revealed), graded as its own side on the same row sets (all, changed, touched); a save before the column
reads none.

  python3 scripts/dk_shadow_minutes_grade.py --brr ../battle-royale-research --mirror ../br-adp-mirror --slate 2026-12-18_158507 [--sync ../dk-sync]
      -> analysis/cbb/dk/shadow_minutes/grade_<slate>.json
"""
import argparse, csv, datetime as dt, json, os, shutil, sys
from collections import defaultdict

import dk_minutes_card as C

SH = os.path.join(C.DK, "shadow_minutes")
# slates graded blind on jon (his saved minutes), with the basis written into the grade: 158516 (12-21) was worked with GJ
# visible before the reveal existed, and Jon says he changed nothing off GJ, using it only as a spot check (Jon via the hub,
# 2026-12-22). PREVIOUS (e2c9547): NOT_BLIND, which left that slate's blind side empty.
SELF_BLIND = {"2026-12-21_158516": "self-reported (Jon, 12-21)"}


def r1(v):
    return None if v is None else round(v, 1)


def block(rows):
    """The sums for one set of graded rows (dicts with act, ours, snap, jon, gj, changed, lo, hi)."""
    def side(key, rs):
        v = [abs(r["act"] - r[key]) for r in rs if r[key] is not None]
        return {"n": len(v), "sum": r1(sum(v)), "mean": r1(sum(v) / len(v)) if v else None}
    out = {}
    for lab, rs in (("all", rows), ("changed", [r for r in rows if r["changed"]]), ("touched", [r for r in rows if r["touched"]])):
        g = [r for r in rs if r["gj"] is not None]
        out[lab] = {"n": len(rs), "jon": side("jon", rs), "blind": side("blind", rs), "ours": side("ours", rs), "snap": side("snap", rs),
                    "gj": side("gj", g), "ours_on_gj_rows": side("ours", g)}
        rg = [r for r in rs if r["lo"] is not None and r["hi"] is not None]
        out[lab]["range"] = {"n": len(rg), "no_range": len(rs) - len(rg),
                             "inside": sum(r["lo"] <= r["act"] <= r["hi"] for r in rg),
                             "share": r1(100.0 * sum(r["lo"] <= r["act"] <= r["hi"] for r in rg) / len(rg)) if rg else None,
                             "width": r1(sum(r["hi"] - r["lo"] for r in rg) / len(rg)) if rg else None}
    return out


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--brr", required=True)
    a.add_argument("--mirror")
    a.add_argument("--slate", required=True)
    a.add_argument("--sync")
    a = a.parse_args()
    night = os.path.join(C.DK, a.slate + ".csv")
    rows = list(csv.DictReader(open(night, encoding="utf-8"))) if os.path.exists(night) else []
    if not rows or "min" not in rows[0] or not any(r["min"] != "" for r in rows):
        print("%s: not graded yet (no actual minutes in %s)" % (a.slate, os.path.relpath(night)))
        return 1
    os.makedirs(SH, exist_ok=True)
    save = os.path.join(SH, a.slate + ".csv")
    if a.sync and os.path.exists(os.path.join(a.sync, "shadow_minutes", a.slate + ".csv")):
        shutil.copyfile(os.path.join(a.sync, "shadow_minutes", a.slate + ".csv"), save)
    gj = C.gj_table(a.brr).get(a.slate, {})
    final, out_by, approx = C.final_minutes(a.slate, rows, gj, a.mirror, a.brr, {})
    by = {r["dk_id"]: r for r in rows}
    sv = list(csv.DictReader(open(save, encoding="utf-8"))) if os.path.exists(save) else []
    late = sum(r.get("late") == "1" for r in sv)
    if sv:
        src = [(r["dk_id"], r) for r in sv if r.get("late") != "1" and r["dk_id"] in by]
    else:
        src = [(i, None) for i in by]
    g = []
    for i, s in src:
        r = by[i]
        g.append({"dk_id": i, "team": r["team"], "game": r["game"], "act": C.f(r["min"]) or 0.0, "ours": final.get(i, 0.0),
                  "snap": C.f(s["ours"]) if s else None, "jon": C.f(s["jon"]) if s else None, "gj": gj.get(i),
                  "changed": bool(s and s.get("changed") == "1"), "lo": C.f(s.get("jon_lo")) if s else None,
                  "hi": C.f(s.get("jon_hi")) if s else None, "blind": C.f(s.get("jon" if a.slate in SELF_BLIND else "jon_blind")) if s else None})
    touched = sorted({r["team"] for r in g if r["changed"]})
    for r in g:
        r["touched"] = r["team"] in touched
    teams = defaultdict(list)
    for r in g:
        teams[r["team"]].append(r)
    doc = {"kind": "dk-cbb-shadow-minutes-grade", "slate": a.slate, "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
           "save": bool(sv), "blind_basis": SELF_BLIND.get(a.slate, "jon_blind"), "saved_at": (sv[0].get("saved_at") if sv else None), "late_rows": late, "touched_teams": touched, "gj_rows": sum(r["gj"] is not None for r in g),
           "approx_teams": sorted(t for t, v in approx.items() if v), "overall": block(g),
           "teams": {t: {"game": rs[0]["game"], **block(rs)} for t, rs in sorted(teams.items())}}
    p = os.path.join(SH, "grade_%s.json" % a.slate)
    with open(p, "w") as fh:
        json.dump(doc, fh, separators=(",", ":"))
    o = doc["overall"]
    fmt = lambda x: "n %d, sum %s, mean %s" % (x["n"], x["sum"], x["mean"])
    print("%s: save %s (late rows %d), graded rows %d (changed %d), GJ rows %d; approximate teams %s" % (
        a.slate, "yes, " + str(doc["saved_at"]) if sv else "none", late, o["all"]["n"], o["changed"]["n"], doc["gj_rows"], doc["approx_teams"]))
    for lab in ("all", "changed", "touched"):
        x = o[lab]
        print("  %-7s jon [%s] | blind [%s] | ours final [%s] | ours snapshot [%s] | GJ [%s] vs ours on those rows [%s] | range %d in %d (%s%%, avg width %s; %d without)" % (
            lab, fmt(x["jon"]), fmt(x["blind"]), fmt(x["ours"]), fmt(x["snap"]), fmt(x["gj"]), fmt(x["ours_on_gj_rows"]),
            x["range"]["inside"], x["range"]["n"], x["range"]["share"], x["range"]["width"], x["range"]["no_range"]))
    for t, v in doc["teams"].items():
        print("  %-6s %-12s n %2d  |miss| jon %s  blind %s  ours %s  GJ %s (ours on GJ rows %s)" % (t, v["game"], v["all"]["n"], v["all"]["jon"]["sum"], v["all"]["blind"]["sum"],
              v["all"]["ours"]["sum"], v["all"]["gj"]["sum"], v["all"]["ours_on_gj_rows"]["sum"]))
    print("-> %s (%d bytes)" % (os.path.relpath(p), os.path.getsize(p)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
