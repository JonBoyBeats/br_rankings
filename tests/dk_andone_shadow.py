"""The And-One split's nightly shadow (2026-12-09, dk_eval.py andone_arms / fill_shadow_rows): python3 tests/dk_andone_shadow.py

A made-up night (made-up ids, players and entries): a PUJ, a Full Court Press, the big And-One, a small And-One and an Early
And-One. Every lineup of the big And-One's portfolio is scored alone into the PUJ's and the FCP's real standings with each
contest's own payout table (andone_in_puj / andone_in_fcp: finish percentile and dollars), and the real PUJ entries are
graded split by the build's source tag (entered_andone / entered_flagship). Checked by hand against the fixture."""
import csv, json, os, sys, tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import dk_eval as E  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


PUJ, FCP, AO, AOS, EAO = "900001", "900002", "900003", "900004", "900005"
contests = {PUJ: {"name": "CBB $6K Pull Up Jumper [$2K to 1st]", "size": 470, "fee": 15, "payouts": [[1, 1, 100], [2, 3, 20]], "max_per_user": 14},
            FCP: {"name": "CBB $1K Full Court Press [2 Entry Max]", "size": 35, "fee": 33, "payouts": [[1, 1, 500], [2, 2, 50]], "max_per_user": 2},
            AO: {"name": "CBB $1.25K And-One", "size": 1486, "fee": 1, "payouts": [[1, 1, 100]], "max_per_user": 20},
            AOS: {"name": "CBB $75 And-One", "size": 89, "fee": 1, "payouts": [[1, 1, 10]], "max_per_user": 5},
            EAO: {"name": "CBB $500 Early And-One", "size": 600, "fee": 1, "payouts": [[1, 1, 50]], "max_per_user": 5}}
# players 1..12, points = 10 x id; a lineup's points = the sum of its ids x 10
pool = [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12], [1, 12], [2, 11]]
pts = {i: 10.0 * i for i in range(1, 13)}
lp = lambda L: sum(pts[i] for i in L)
build = {"day": "2026-12-09", "draft_group": 999001, "pool": pool,
         "portfolios": {PUJ: [0, 1, 4, 5], AO: [2, 3, 4, 5], AOS: [0], EAO: [1], FCP: [6, 7]},
         "pick": {"flagFill": "best", "pujFill": "andone",
                  "puj_src": {PUJ: {"tags": ["flagship", "flagship", "andone", "andone"], "andone_contest": AO, "seed": 7, "drawn": [4, 5]},
                              FCP: {"tags": ["andone", "small"], "andone_contest": AO, "seed": 8, "drawn": [6]}}},
         "hand_entries": {}}
# each contest's real field (our entries in it), high to low; PUJ 10 entries, FCP 5
field = {PUJ: [250, 230, 200, 180, 150, 120, 90, 60, 40, 20], FCP: [240, 200, 150, 100, 50]}

with tempfile.TemporaryDirectory() as td:
    dk, bd, sdir, st = (os.path.join(td, x) for x in ("dk", "builds", "shadow", "standings"))
    for d in (dk, bd, sdir, st):
        os.makedirs(d)
    E.DK = dk
    with open(os.path.join(dk, "2026-12-09_999001.csv"), "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["date", "draft_group", "dk_id", "name", "actual_dk"])
        w.writeheader()
        for i in range(1, 13):
            w.writerow({"date": "2026-12-09", "draft_group": 999001, "dk_id": i, "name": "Player %d" % i, "actual_dk": pts[i]})
    json.dump(build, open(os.path.join(bd, "dk_bank_2026-12-09_999001.json"), "w"))
    json.dump({"date": "2026-12-09", "draft_group": "999001", "ids": {}, "contests": contests}, open(os.path.join(sdir, "2026-12-09_999001.json"), "w"))
    for cid, F in field.items():
        with open(os.path.join(st, "contest-standings-%s.csv" % cid), "w", newline="") as f:
            w = csv.writer(f)
            w.writerow(["Rank", "EntryId", "EntryName", "TimeRemaining", "Points", "Lineup", "", "Player", "Roster Position", "%Drafted", "FPTS"])
            for k, p in enumerate(F):
                w.writerow([k + 1, 70000 + k, "user%d" % k, 0, p, "", "", "", "", "", ""])
    rows = E.fill_shadow_rows(shadow_dir=sdir, builds_dir=bd, standings_dir=st)
    got = {(r["contest_id"], r["who"]): r for r in rows}

    # hand: placed = 1 + field entries scoring more; finish pct = (place - 1) / (n - 1); dollars from the payout table
    def grade(Ls, F, pay):
        ps = [1 + sum(1 for x in F if x > lp(L)) for L in Ls]
        return round(sum(pay.get(p, 0) for p in ps), 2), round(sum((p - 1) / (len(F) - 1) for p in ps) / len(ps), 4)
    aoL = [pool[i] for i in build["portfolios"][AO]]          # 110, 150, 190, 230 points
    want_puj = grade(aoL, field[PUJ], E.pay_table(contests[PUJ]["payouts"]))
    want_fcp = grade(aoL, field[FCP], E.pay_table(contests[FCP]["payouts"]))
    r1, r2 = got.get((PUJ, "andone_in_puj")), got.get((FCP, "andone_in_fcp"))
    check("andone_in_puj: every And-One portfolio lineup (4) scored alone into the PUJ standings with its payout table",
          r1 and r1["lineups"] == 4 and (r1["dollars"], r1["finish_pct"]) == want_puj and r1["fees"] == 60, (r1, want_puj))
    check("andone_in_fcp: the same lineups in the Full Court Press standings with its payout table",
          r2 and r2["lineups"] == 4 and (r2["dollars"], r2["finish_pct"]) == want_fcp, (r2, want_fcp))
    check("andone_in_puj: hand-checked numbers (places 2, 4, 5, 7 of 10: $20 back, finish pct 0.3889; a tie with the field counts as level)", want_puj == (20.0, 0.3889), want_puj)
    ea, ef = got.get((PUJ, "entered_andone")), got.get((PUJ, "entered_flagship"))
    check("the real PUJ entries split by the build's source tag (2 andone, 2 flagship), beside the entered row",
          ea and ef and ea["lineups"] == 2 and ef["lineups"] == 2 and got.get((PUJ, "entered"))["lineups"] == 4
          and (ea["dollars"], ea["finish_pct"]) == grade([pool[4], pool[5]], field[PUJ], E.pay_table(contests[PUJ]["payouts"])), (ea, ef))
    check("FCP entries split by tag (andone / small)", got.get((FCP, "entered_andone")) and got.get((FCP, "entered_small")), sorted(k for k in got if k[0] == FCP))
    check("no And-One arms on the And-One itself", not any(k[1].startswith("andone_in") for k in got if k[0] == AO))

# the And-One chosen: the build's record first, else the largest 100+ And-One, Early with Early when both kinds are there
c2 = dict(contests, **{"900006": {"name": "CBB $3K Early Pull Up Jumper", "size": 300}})
check("andone_for: the build's recorded And-One", E.andone_for(PUJ, contests, build) == AO)
check("andone_for: no record: the largest non-Early And-One for a PUJ (the small one never), the Early one for an Early PUJ",
      E.andone_for(PUJ, c2) == AO and E.andone_for("900006", c2) == EAO)
check("andone_for: only an Early And-One entered: it, for any PUJ; none entered: None",
      E.andone_for(PUJ, {PUJ: contests[PUJ], EAO: contests[EAO]}) == EAO and E.andone_for(PUJ, {PUJ: contests[PUJ]}) is None)
check("a build without tags (older builds): only the andone_in arm, no entered split",
      set(E.andone_arms(PUJ, contests[PUJ], contests, dict(build, pick={}))) == {"andone_in_puj"})

# the Results card (dk_cards.andone_puj_card): per graded PUJ night, the And-One lineups' finish against the flagship-filled entries,
# in plain English, read at the flagship review (30 flagship nights)
import dk_cards as C  # noqa: E402
card = C.andone_puj_card({"flagship": {"nights": 24, "review_at": 30}}, rows=rows)
m = card["marks"]
want_g = 100 * (grade([pool[0], pool[1]], field[PUJ], E.pay_table(contests[PUJ]["payouts"]))[1] - want_puj[1])
check("card: one mark for the night, + when the And-One lineups finished better than the flagship-filled entries",
      len(m) == 1 and abs(m[0]["g"] - want_g) < 1e-6 and m[0]["m"] == C.mark(want_g), (m, want_g))
pl = C.plain(dict(card, forward={"k": 1, "ahead": int(want_g > 0)}))
check("card: plain What / Status / Do, read at the flagship review at 30 (24 so far)",
      pl["label"] == "Pull Up Jumper: lineups from the And-One" and "percentile points" in pl["status"] and "Money so far" in pl["status"]
      and pl["do"] == "Nothing, keep watching; read it at the flagship review at 30 flagship nights (24 so far).", pl)
fcpd = dict(card["details"])["Full Court Press"]
check("card: the Full Court Press line (the And-One lineups in its standings, beside our entries)", fcpd.startswith("1 contest: the And-One lineups would finish at"), fcpd)

import dk_scorecard as SC  # noqa: E402
ls = SC.andone_split_lines(rows)
check("scorecard: one line per graded PUJ / FCP night with the And-One arm beside our entries",
      sum(1 for x in ls if x.startswith("- 2026-12-09")) == 2 and any("andone_in_puj 4: pct 0.389, $20.00 on $60.00" in x for x in ls), ls)

print("\n%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
