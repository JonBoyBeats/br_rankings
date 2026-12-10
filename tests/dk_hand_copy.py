"""Off-lobby contests and hand copies (2026-12-10, the hub; 2026-12-09 198662106): python3 tests/dk_hand_copy.py

slate_for falls back to a contests_supplement.json entry that carries draft_group and date; a hand copy (the entry's
"hand_copy" marker) is graded for money but kept out of the fill, bank and cut verdicts; a CBB standings file that no lobby
and no supplement entry lists is a RED line on the scorecard. Made-up data in a temp dir, then the live files."""
import csv, json, os, sys, tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import dk_eval as E  # noqa: E402
import dk_scorecard as S  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


class FakeMirror:
    """One dk_cbb_morning.json version whose slate lists only contest 1."""
    def __init__(self, slates):
        self.slates = slates

    def versions(self, file, since, until):
        return [(since, "sha1")]

    def show(self, sha, file):
        return {"slates": self.slates}


REAL = dict(DK=E.DK, SUPPLEMENT=E.SUPPLEMENT, STANDINGS=E.STANDINGS, EVAL=E.EVAL)
tmp = tempfile.mkdtemp()
try:
    E.DK, E.SUPPLEMENT, E.STANDINGS = tmp, os.path.join(tmp, "contests_supplement.json"), os.path.join(tmp, "standings")
    os.makedirs(E.STANDINGS)
    with open(os.path.join(tmp, "2026-12-09_900.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["date", "draft_group", "dk_id", "name"])
        for i in range(10):
            w.writerow(["2026-12-09", "900", str(100 + i), "Player %d" % i])
    slate = {"draft_group_id": 900, "start": "2026-12-09T23:00:00+00:00", "contests": [{"id": 900001, "name": "CBB Listed", "payouts": [[1, 1, 5]]}]}
    M = FakeMirror([slate])
    hand = {"of": "900001", "slots": [0, 1], "note": "test"}
    json.dump({"note": "", "contests": {
        "900002": {"id": 900002, "date": "2026-12-09", "draft_group": 900, "name": "CBB $500 And-One", "entry_fee": 1, "payouts": [[1, 1, 50]], "hand_copy": hand},
        "900003": {"id": 900003, "name": "CBB no group", "entry_fee": 1, "payouts": [[1, 1, 5]]}}}, open(E.SUPPLEMENT, "w"))

    # 1. the fallback
    rows, s, start = E.slate_for(M, "900001")
    check("slate_for: a lobby-listed contest found as before", rows and s is slate and str(start).startswith("2026-12-09 23:00"), (s, start))
    rows, s, start = E.slate_for(M, "900002")
    check("slate_for: a contest no lobby lists falls back to its supplement entry (draft group and date)",
          rows and rows[0]["draft_group"] == "900" and s["draft_group_id"] == 900 and any(str(c["id"]) == "900002" for c in s["contests"]))
    check("slate_for: the mirror's slate itself is not changed", [c["id"] for c in slate["contests"]] == [900001])
    check("contest_info: the fallback contest reads its supplement record (fee, payouts)", (E.contest_info(s, "900002") or {}).get("entry_fee") == 1
          and E.pay_table(E.contest_info(s, "900002")["payouts"]) == {1: 50.0})
    check("slate_for: a supplement entry without draft group / date still finds nothing", E.slate_for(M, "900003") == (None, None, None))
    check("slate_for: an unknown contest finds nothing", E.slate_for(M, "900004") == (None, None, None))

    # 2. hand copies out of the verdicts
    check("hand_copy / hand_copy_ids read the marker", E.hand_copy("900002") == hand and E.hand_copy("900001") is None and E.hand_copy_ids() == {"900002"})
    ev = [{"contest_id": "900001", "who": "mine"}, {"contest_id": "900002", "who": "mine"}]
    check("without_hand_copies drops only the hand copy", [r["contest_id"] for r in E.without_hand_copies(ev)] == ["900001"])
    fr = [{"date": "2026-12-09", "draft_group": "900", "contest_id": c, "contest": "CBB And-One", "size": 1189, "rank": "1",
           "lineup": "1 2 3 4 5 6 7 8", "contest_type": "main"} for c in ("900001", "900002")]
    check("field_tops (bank cover, cut and keep shadows): the hand copy out", sorted(E.field_tops(fr)["900"]) == ["900001"])

    def er(cid, who, dollars):
        return {"date": "2026-12-09", "draft_group": "900", "contest_id": cid, "contest": "CBB $1.5K And-One", "entries": "1783",
                "who": who, "lineups": "17", "fees": "17", "dollars_back": str(dollars)}
    base = [er("900001", "mine", 30), er("900001", "fill_prev", 10)]
    check("fill_type_lines: a hand copy's rows change nothing (it was never a page fill)",
          S.fill_type_lines(evals=base + [er("900002", "mine", 64), er("900002", "fill_prev", 0)]) == S.fill_type_lines(evals=base))

    # 4. the RED line
    def standings(cid, names, ours=1):
        with open(os.path.join(E.STANDINGS, "contest-standings-%s.csv" % cid), "w", newline="") as f:
            w = csv.writer(f)
            w.writerow(["Rank", "EntryId", "EntryName", "TimeRemaining", "Points", "Lineup", "", "Player", "Roster Position", "%Drafted", "FPTS"])
            for i in range(3):
                lu = " ".join("%s %s" % (p, n) for p, n in zip(["F", "F", "F", "G", "G", "G", "UTIL", "UTIL"], names))
                w.writerow([i + 1, "1", (E.USER if i < ours else "someone%d" % i) + " (1/1)", 0, 100 - i, lu, "", "", "", "", ""])
    cbb = ["Player %d" % i for i in range(8)]
    standings("900005", cbb)                                  # CBB, graded nowhere, no supplement entry: RED
    standings("900002", cbb)                                  # in the supplement: not RED
    standings("900006", ["Nba Guy %d" % i for i in range(8)])  # NBA filed in the same folder: not RED
    standings("900007", cbb)                                  # graded (in eval.csv): not RED
    un = S.unlisted_standings(evals=[{"contest_id": "900007"}])
    check("unlisted standings: only the CBB file no lobby or supplement lists", [u[0] for u in un] == ["900005"] and un[0][1] == "2026-12-09_900", un)
    ls = S.unlisted_standings_lines(un)
    check("unlisted standings: a RED line in the scorecard's style", any(x.startswith("- **RED** contest 900005 ") for x in ls) and ls[0].startswith("## "), ls)
    check("unlisted standings: nothing to say, no section", S.unlisted_standings_lines([]) == [])
finally:
    for k, v in REAL.items():
        setattr(E, k, v)

# the live files: 198662106 graded for money as a hand copy, out of every fill / bank / cut file
sup = E.supplement().get("198662106") or {}
check("live: 198662106 in contests_supplement.json with draft group 157973, its payout table and the hand-copy marker",
      sup.get("draft_group") == 157973 and sup.get("date") == "2026-12-09" and sup.get("payouts")
      and (sup.get("hand_copy") or {}).get("of") == "198651972" and sup["hand_copy"].get("slots") == list(range(17)))
mine = [r for r in E.read(E.EVAL) if r["contest_id"] == "198662106"]
check("live: eval.csv has exactly one row for 198662106, who=mine, a hand copy with no pool percentiles",
      len(mine) == 1 and mine[0]["who"] == "mine" and mine[0]["rules"] == "hand_copy" and mine[0]["pool_src"].startswith("hand copy")
      and not mine[0]["pct_dollars"], mine)
for fn in ("own_eval.csv", "team_eval.csv"):
    check("live: %s has 198662106 rows" % fn, any(r.get("contest_id") == "198662106" for r in E.read(os.path.join(E.DK, fn))))
for fn in ("fill_eval.csv", "fill_shadow_eval.csv", "cut_eval.csv", "idea_eval.csv", "ap_yield.csv", "bank_cover.csv", "cut_shadow_eval.csv",
           "keep_shadow_eval.csv", "lab_eval.csv", "wucap_eval.csv", "core_shadow.csv", "riser_eval.csv"):
    p = os.path.join(E.DK, fn)
    check("live: %s has no 198662106 row" % fn, "198662106" not in (open(p).read() if os.path.exists(p) else ""))
fe = [r for r in E.read(os.path.join(E.DK, "field_eval.csv")) if r["contest_id"] == "198662106"]
check("live: field_eval.csv keeps the real and sim sides only for the hand copy", sorted(r["side"] for r in fe) == ["real", "sim"], fe)
check("live: no CBB standings file is unlisted", S.unlisted_standings() == [], S.unlisted_standings())

print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
