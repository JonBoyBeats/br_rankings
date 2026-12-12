"""The small-field rules' grading (2026-12-12, Jon's decision; versions.csv fill-2026-12-12-small-rules):
python3 tests/dk_small_rules.py

On made-up files in a temp dir (a night record, a build filled with pick.smallFill "rules", one shadow file, standings):
dk_eval.fill_shadow_rows grades the new arm fill_shadow_small_norules beside entered; dk_scorecard.small_rules_rows /
small_rules_lines count small contests (entered vs no rules on mean finish pct), say REVIEW DUE at 10, RED REOPEN at 6+ worse in
the first 10, RED when a rules build has graded small standings and no shadow; a build not on the rules is not counted. And
dk_contest_type's fee classification from 2026-12-12 (dk.html SMALL_CUT fee3) when the fee is passed."""
import csv, json, os, shutil, sys, tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import dk_eval as E  # noqa: E402
import dk_scorecard as SC  # noqa: E402
import dk_contest_type as T  # noqa: E402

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
    day, g = "2026-12-12", "157995"
    pts = {str(i): float(i) for i in range(1, 17)}
    with open(os.path.join(tmp, "%s_%s.csv" % (day, g)), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["date", "draft_group", "dk_id", "name", "actual_dk"])
        w.writerows([[day, g, i, "P" + i, p] for i, p in pts.items()])
    L = {"hi": [str(i) for i in range(9, 17)], "mid": [str(i) for i in range(5, 13)], "lo": [str(i) for i in range(1, 9)]}   # 100, 68, 36
    pool = [L["hi"], L["mid"], L["lo"]]
    build = {"day": day, "draft_group": int(g), "pool": pool, "portfolios": {"7": [2, 1]},
             "pick": {"smallFill": "rules", "small": {"cut": "fee3", "contests": {"7": {"n": 2, "pass": 2, "got": 2}}}}}
    json.dump(build, open(os.path.join(B, "dk_bank_%s_%s.json" % (day, g)), "w"))
    contests = {"7": {"name": "CBB $20K Slam Jam Special", "size": 100, "fee": 222, "max_per_user": 3, "payouts": [[1, 1, 1000], [2, 3, 300]]}}
    json.dump({"date": day, "draft_group": g, "contests": contests, "ids": {"fill_shadow_small_norules": {"7": [L["hi"], L["mid"]]}}},
              open(os.path.join(SH, "%s_%s.json" % (day, g)), "w"))
    with open(os.path.join(ST, "contest-standings-7.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["Rank", "EntryId", "EntryName", "TimeRemaining", "Points", "Lineup", "", "Player", "Roster Position", "%Drafted", "FPTS"])
        for r, p in enumerate([120, 90, 70, 50, 20], 1):
            w.writerow([r, 5000 + r, "user%d" % r, 0, p, "", "", "", "", "", ""])

    rows = E.fill_shadow_rows(SH, B, ST)
    by = {r["who"]: r for r in rows if r["contest_id"] == "7"}
    nr, en = by.get("fill_shadow_small_norules"), by.get("entered")
    # hi 100 -> 2nd ($300), mid 68 -> 4th, lo 36 -> 5th
    check("dk_eval grades the no-rules arm: hi and mid, $300, finish ((2-1)+(4-1))/2/4", nr and nr["lineups"] == 2 and nr["dollars"] == 300 and nr["finish_pct"] == round(((2 - 1) + (4 - 1)) / 2 / 4, 4), nr)
    check("entered beside it: lo and mid, $0, finish ((5-1)+(4-1))/2/4", en and en["dollars"] == 0 and en["finish_pct"] == round(((5 - 1) + (4 - 1)) / 2 / 4, 4), en)
    check("the rows keep FILL_SHADOW_COLS", all(set(r) == set(E.FILL_SHADOW_COLS) for r in rows))

    sr, red = SC.small_rules_rows(B, SH, ST)
    check("small_rules_rows: entered and norules for the small contest, no RED", {r["who"] for r in sr} == {"entered", "norules"} and not red, (sr, red))
    ls = SC.small_rules_lines(sr, red, hand_ids=set())
    check("the counter: 1 of 10 contests, rules-on worse in 1; WORSE on the contest line", any("small contests 1 of 10: rules-on worse on finish in 1, better in 0, level 0" in x for x in ls) and any("WORSE" in x for x in ls), ls)
    check("no review line before 10 contests", not any("REVIEW DUE" in x or "REOPEN" in x for x in ls))
    # as entered (2026-12-12, the late swap audit): our own rows in the standings (E.USER) graded beside as filled, named apart
    sp = os.path.join(ST, "contest-standings-7.csv")
    keep = open(sp).read()
    with open(sp, "a", newline="") as f:
        csv.writer(f).writerow([6, 5006, E.USER + " (1/1)", 0, 95, "", "", "", "", "", ""])      # 95 -> 2nd of 6 (tied 90 below)
    sa, _ = SC.small_rules_rows(B, SH, ST)
    ae = next((r for r in sa if r["who"] == "as_entered"), None)
    la = SC.small_rules_lines(sa, [], hand_ids=set())
    check("as entered: our standings row graded (1 lineup, its real points, 2nd of 6) beside as filled and no rules; both named on the lines",
          ae is not None and ae["lineups"] == 1 and ae["finish_sum"] == (2 - 1) / 5 and {r["who"] for r in sa} == {"entered", "norules", "as_entered"} and
          any("as filled 2 lineups" in x for x in la) and any("as entered (standings, late swaps in) 1 lineups" in x for x in la) and
          any(x.startswith("- as entered (standings): worse than no rules on finish in 0 of 1") for x in la), (ae, la))
    open(sp, "w", newline="").write(keep)
    # ten made-up contests: 6 worse -> RED REOPEN; 5 worse -> REVIEW DUE
    mk = lambda i, e, v: [dict(date="2026-12-%02d" % (12 + i), draft_group="1", contest_id=str(100 + i), contest="c", entries=10, who="entered", lineups=2, finish_sum=2 * e, dollars=0),
                          dict(date="2026-12-%02d" % (12 + i), draft_group="1", contest_id=str(100 + i), contest="c", entries=10, who="norules", lineups=2, finish_sum=2 * v, dollars=5)]
    r6 = sum([mk(i, 0.6 if i < 6 else 0.3, 0.4) for i in range(10)], [])
    r5 = sum([mk(i, 0.6 if i < 5 else 0.3, 0.4) for i in range(11)], [])
    l6, l5 = SC.small_rules_lines(r6, [], hand_ids=set()), SC.small_rules_lines(r5, [], hand_ids=set())
    check("6 worse of the first 10: RED REOPEN", any("**RED** REOPEN" in x and "6 of the first 10" in x for x in l6), l6[:8])
    check("5 worse: REVIEW DUE, no REOPEN; an 11th contest outside the window", any("REVIEW DUE" in x for x in l5) and not any("REOPEN" in x for x in l5) and any("1 later contest outside the window" in x for x in l5), l5[:8])
    check("hand copies out", "small contests 0 of 10" in SC.small_rules_lines(r6[:2], [], hand_ids={"100"})[next(i for i, x in enumerate(SC.small_rules_lines(r6[:2], [], hand_ids={"100"})) if x.startswith("- small"))])
    os.remove(os.path.join(SH, "%s_%s.json" % (day, g)))
    _, red2 = SC.small_rules_rows(B, SH, ST)
    check("a rules build with small standings and no shadow: RED", len(red2) == 1 and "fill_shadow_small_norules" in red2[0], red2)
    build["pick"]["smallFill"] = "andone"
    json.dump(build, open(os.path.join(B, "dk_bank_%s_%s.json" % (day, g)), "w"))
    check("a build not on the rules is not counted", SC.small_rules_rows(B, SH, ST) == ([], []))
finally:
    E.DK = REAL_DK
    shutil.rmtree(tmp)

D = "2026-12-12"
ct = lambda n, s, fee, d=D: T.contest_type(n, s, date=d, fee=fee)
check("contest_type (fee given, from 12-12): Slam Jam, High Five 237, Big Five, FCP, a 6-entry satellite small",
      [ct("CBB $20K Slam Jam Special", 100, 222), ct("CBB $500 High Five [Single Entry]", 237, 5), ct("CBB $300 Big Five", 71, 5), ct("CBB $1K Full Court Press", 35, 33), ct("CBB Satellite to X", 6, 20)] == ["small"] * 5)
check("contest_type: $1 And-One at 89, 237 and 47,000; a 95-entry Quarter Jukebox; a $2 contest: main",
      [ct("CBB $75 And-One", 89, 1), ct("CBB $200 And-One", 237, 1), ct("CBB $1M And-One", 47000, 1), ct("CBB $25 Quarter Jukebox", 95, 0.25), ct("CBB $100 Two", 50, 2)] == ["main"] * 5)
check("contest_type: Pull Up Jumpers at 100 and 470 and a Pull-Up name: flagship", [ct("CBB $1K Early Pull Up Jumper", 100, 15), ct("CBB $6K Pull Up Jumper", 470, 15), ct("CBB $3K Pull-Up", 235, 15)] == ["flagship"] * 3)
check("contest_type: no fee, or before 12-12, the 12-07 rule unchanged (High Five main, a 89 And-One small)",
      ct("CBB $500 High Five", 237, None) == "main" and ct("CBB $75 And-One", 89, 1, "2026-12-11") == "small" and T.contest_type("CBB $75 And-One", 89, date=D) == "small")

# Small and Sharp apart (2026-12-12, the late swap audit): page_type_of reads contest_types.csv's type, else page_type on the lobby
lob = [{"id": "901", "name": "CBB $1.25K Full Court Press [3 Entry Max]", "size": 44, "entry_fee": 33}, {"id": "902", "name": "CBB $750 High Five [Single Entry]", "size": 178, "entry_fee": 5}]
st0 = next((r for r in T.stored_types().values() if r.get("type") == "sharp"), None)
check("page_type_of: the lobby's Full Court Press (44 seats, ~30 users) sharp, the High Five (178) small; a stored contest its stored type",
      T.page_type_of(lob[0], lob) == "sharp" and T.page_type_of(lob[1], lob) == "small" and
      (st0 is None or T.page_type_of({"id": st0["contest_id"], "name": "x", "size": 100000, "entry_fee": 1}, []) == "sharp"), st0)

print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
