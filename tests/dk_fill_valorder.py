"""The sim value order shadow's grading (fill_shadow_valorder, 2026-12-10; versions.csv fill-2026-12-10-proj-order):
python3 tests/dk_fill_valorder.py

dk_eval.fill_shadow_rows on made-up files in a temp dir (a night record, a build, one shadow file, standings): the
valorder arm is scored on the real standings like every arm (dollars by the payout table, mean finish (rank - 1) /
(n - 1), share in the top 100), next to entered (the build's portfolio less hand builds); a shadow file without the arm,
or a contest without standings, gives no valorder row."""
import csv, json, os, shutil, sys, tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import dk_eval as E  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


REAL_DK = E.DK
tmp = tempfile.mkdtemp()
try:
    E.DK = tmp
    B, SH, ST = (os.path.join(tmp, d) for d in ("builds", "shadow", "standings"))
    for d in (B, SH, ST):
        os.makedirs(d)
    day, g = "2026-12-10", "9300"
    pts = {str(i): float(i) for i in range(1, 17)}            # player i scores i points
    with open(os.path.join(tmp, "%s_%s.csv" % (day, g)), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["date", "draft_group", "dk_id", "name", "actual_dk"])
        w.writerows([[day, g, i, "P" + i, p] for i, p in pts.items()])
    L = {"hi": [str(i) for i in range(9, 17)], "mid": [str(i) for i in range(5, 13)], "lo": [str(i) for i in range(1, 9)]}
    tot = {k: sum(pts[i] for i in v) for k, v in L.items()}        # 100, 68, 36
    pool = [L["hi"], L["mid"], L["lo"]]
    json.dump({"day": day, "draft_group": int(g), "pool": pool, "portfolios": {"1": [1, 2, 0], "2": [2]},
               "hand_entries": {"1": {"idx": [0]}}}, open(os.path.join(B, "dk_bank_%s_%s.json" % (day, g)), "w"))
    contests = {"1": {"name": "CBB $1K And-One", "size": 1200, "fee": 1, "payouts": [[1, 1, 10], [2, 3, 2]]},
                "2": {"name": "CBB $200 Quarter Jukebox", "size": 300, "fee": 2, "payouts": [[1, 1, 5]]},
                "3": {"name": "CBB no standings", "size": 300, "fee": 1, "payouts": [[1, 1, 5]]}}
    json.dump({"date": day, "draft_group": g, "contests": contests,
               "ids": {"fill_shadow_valorder": {"1": [L["hi"], L["lo"]], "2": [L["hi"]], "3": [L["hi"]]}}},
              open(os.path.join(SH, "%s_%s.json" % (day, g)), "w"))
    # the real field: 5 entries at 120, 90, 70, 50, 20 points (ranks 1..5)
    for cid in ("1", "2"):
        with open(os.path.join(ST, "contest-standings-%s.csv" % cid), "w", newline="") as f:
            w = csv.writer(f)
            w.writerow(["Rank", "EntryId", "EntryName", "TimeRemaining", "Points", "Lineup", "", "Player", "Roster Position", "%Drafted", "FPTS"])
            for r, p in enumerate([120, 90, 70, 50, 20], 1):
                w.writerow([r, 5000 + r, "user%d" % r, 0, p, "", "", "", "", "", ""])

    rows = E.fill_shadow_rows(SH, B, ST)
    by = {(r["contest_id"], r["who"]): r for r in rows}
    v1, e1 = by.get(("1", "fill_shadow_valorder")), by.get(("1", "entered"))
    # placed: 1 + entries scoring more. hi 100 -> 2nd (pays 2), lo 36 -> 5th; mid 68 -> 4th
    check("valorder graded in the And-One: 2 lineups, $2, mean finish ((2-1)+(5-1))/2/4, all in the top 100",
          v1 and v1["lineups"] == 2 and v1["dollars"] == 2 and v1["finish_pct"] == round(((2 - 1) + (5 - 1)) / 2 / 4, 4)
          and v1["top100"] == 1.0 and v1["fees"] == 2 and v1["entries"] == 5, v1)
    check("entered beside it: the portfolio less the hand build (bank 0): mid and lo, $0, finish ((4-1)+(5-1))/2/4",
          e1 and e1["lineups"] == 2 and e1["dollars"] == 0 and e1["finish_pct"] == round(((4 - 1) + (5 - 1)) / 2 / 4, 4), e1)
    v2 = by.get(("2", "fill_shadow_valorder"))
    check("valorder in the Quarter Jukebox: hi alone, 2nd, $0 (only 1st pays), its fee", v2 and v2["lineups"] == 1 and v2["dollars"] == 0
          and v2["finish_pct"] == 0.25 and v2["fees"] == 2, v2)
    check("a contest without standings has no rows", not any(r["contest_id"] == "3" for r in rows))
    check("each row carries the review type (the And-One and Quarter Jukebox are mains)",
          all(r["type"] == "main" for r in rows if r["contest_id"] in ("1", "2")), sorted({(r["contest_id"], r["type"]) for r in rows}))
    check("the columns are FILL_SHADOW_COLS", all(set(r) == set(E.FILL_SHADOW_COLS) for r in rows), rows[:1])

    sd = json.load(open(os.path.join(SH, "%s_%s.json" % (day, g))))
    sd["ids"] = {"fill_shadow_bf": sd["ids"]["fill_shadow_valorder"]}         # a shadow made before the arm (or a value-order build)
    json.dump(sd, open(os.path.join(SH, "%s_%s.json" % (day, g)), "w"))
    rows = E.fill_shadow_rows(SH, B, ST)
    check("a shadow file without fill_shadow_valorder gives no valorder row, the other arms still graded",
          not any(r["who"] == "fill_shadow_valorder" for r in rows) and any(r["who"] == "fill_shadow_bf" for r in rows), sorted({r["who"] for r in rows}))
    os.remove(os.path.join(B, "dk_bank_%s_%s.json" % (day, g)))
    check("a shadow whose build isn't saved is not graded", E.fill_shadow_rows(SH, B, ST) == [])
finally:
    E.DK = REAL_DK
    shutil.rmtree(tmp)

print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
