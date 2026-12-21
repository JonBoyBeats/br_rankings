"""Grade a slate's Proj nudges (Jon via the hub, 2026-12-21): his hand Proj changes on dk.html against the box. Review
only: nothing here touches a projection or a pick.

Inputs, for one slate:
  the log    dk-sync nudges/<slate>.json (dk.html's nudge log: {slate, latest: {dk_id: entry}, history: [entry]}; --sync
             <dk-sync checkout> copies it to analysis/cbb/dk/nudges/<slate>.json, which is what's read)
  actual     the night file analysis/cbb/dk/<slate>.csv's actual_dk (none yet: "not graded yet", nothing written).
Per player nudged: his net nudge, from the proj_before of his first entry to the proj_after of his last (a nudge undone
nets to nothing and is counted, not graded). Each graded player: |actual - before| and |actual - after|; helped when
after is closer, hurt when further, even within 0.05. Overall: n, the sums of |miss| before and after, helped / hurt / even.

  python3 scripts/dk_nudge_grade.py --slate 2026-12-22_158520 [--sync ../dk-sync]
      -> analysis/cbb/dk/nudges/grade_<slate>.json
"""
import argparse, csv, datetime as dt, json, os, shutil, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DK = os.path.join(ROOT, "analysis", "cbb", "dk")


def f(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def r2(v):
    return None if v is None else round(v, 2)


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--slate", required=True)
    a.add_argument("--sync")
    a.add_argument("--dir", default=DK, help="the night files' folder (tests)")
    a = a.parse_args()
    ng = os.path.join(a.dir, "nudges")
    night = os.path.join(a.dir, a.slate + ".csv")
    rows = list(csv.DictReader(open(night, encoding="utf-8"))) if os.path.exists(night) else []
    if not rows or "actual_dk" not in rows[0] or not any(r["actual_dk"] != "" for r in rows):
        print("%s: not graded yet (no actual_dk in %s)" % (a.slate, os.path.relpath(night)))
        return 1
    os.makedirs(ng, exist_ok=True)
    log = os.path.join(ng, a.slate + ".json")
    if a.sync and os.path.exists(os.path.join(a.sync, "nudges", a.slate + ".json")):
        shutil.copyfile(os.path.join(a.sync, "nudges", a.slate + ".json"), log)
    if not os.path.exists(log):
        print("%s: no nudges logged" % a.slate)
        return 1
    doc = json.load(open(log, encoding="utf-8"))
    first, last = {}, {}
    for e in doc.get("history", []):
        first.setdefault(e["dk_id"], e)
        last[e["dk_id"]] = e
    act = {r["dk_id"]: f(r["actual_dk"]) for r in rows}
    graded, undone, missing = [], [], []
    for i, e0 in first.items():
        e1, b, n = last[i], f(e0["proj_before"]), f(last[i]["proj_after"])
        if b is None or n is None or abs(n - b) < 0.005:
            undone.append(i)
            continue
        if act.get(i) is None:
            missing.append(i)
            continue
        x = act[i]
        mb, ma = abs(x - b), abs(x - n)
        graded.append({"dk_id": i, "player": e1.get("player"), "team": e1.get("team"), "before": r2(b), "after": r2(n), "nudge": r2(n - b),
                       "actual": r2(x), "miss_before": r2(mb), "miss_after": r2(ma), "jon_min": e1.get("jon_min"), "ours_min": e1.get("ours_min"),
                       "gj_min": e1.get("gj_min"), "result": "even" if abs(ma - mb) < 0.05 else "helped" if ma < mb else "hurt"})
    out = {"kind": "dk-cbb-nudge-grade", "slate": a.slate, "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
           "n": len(graded), "sum_miss_before": r2(sum(g["miss_before"] for g in graded)), "sum_miss_after": r2(sum(g["miss_after"] for g in graded)),
           "helped": sum(g["result"] == "helped" for g in graded), "hurt": sum(g["result"] == "hurt" for g in graded),
           "even": sum(g["result"] == "even" for g in graded), "undone": len(undone), "no_actual": len(missing),
           "players": sorted(graded, key=lambda g: -abs(g["miss_before"] - g["miss_after"]))}
    p = os.path.join(ng, "grade_%s.json" % a.slate)
    with open(p, "w") as fh:
        json.dump(out, fh, separators=(",", ":"))
    print("%s: %d nudges graded (%d undone, %d without an actual); |miss| before %s, after %s; helped %d, hurt %d, even %d" % (
        a.slate, out["n"], out["undone"], out["no_actual"], out["sum_miss_before"], out["sum_miss_after"], out["helped"], out["hurt"], out["even"]))
    for g in out["players"]:
        print("  %-24s %-5s %+.1f: %.1f -> %.1f, actual %.1f (%s)" % (g["player"], g["team"], g["nudge"], g["before"], g["after"], g["actual"], g["result"]))
    print("-> %s (%d bytes)" % (os.path.relpath(p), os.path.getsize(p)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
