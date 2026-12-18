"""scripts/dk_team_stints.py's lanes (starters own their lanes; rule 2a, whole-game complement for the bench) and foul trouble on hand-built games (Jon via the hub, 2026-12-18). No network.
  python3 tests/dk_team_stints.py"""
import os, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import dk_team_stints as T  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


def play(seq, per, clock, typ, aid, text=""):
    return {"sequenceNumber": seq, "period": {"number": per}, "clock": {"displayValue": clock}, "type": {"text": typ},
            "participants": [{"athlete": {"id": aid}}], "text": text}


def summary(plays, team_a, team_b):
    def side(tid, ps):
        return {"team": {"id": tid}, "statistics": [{"names": ["MIN"], "athletes": [
            {"athlete": {"id": a, "shortName": a.upper(), "position": {"abbreviation": pos}}, "starter": st, "stats": [str(mn)]} for a, pos, st, mn in ps]}]}
    return {"boxscore": {"players": [side("1", team_a), side("2", team_b)]}, "plays": plays}


B = [("b%d" % i, "G" if i < 2 else "F" if i < 4 else "C", True, 40) for i in range(5)]   # the other side: 40 min each, no subs

# team 1: starters g1 g2 (G) f1 f2 (F) c1 (C); bench g3 (G) f3 (F) c2 (C)
A = [("g1", "G", True, 30), ("g2", "G", True, 40), ("f1", "F", True, 40), ("f2", "F", True, 30), ("c1", "C", True, 20),
     ("g3", "G", False, 10), ("f3", "F", False, 10), ("c2", "C", False, 20)]
S = "Substitution"
plays = [
    play(1, 1, "20:00", "Jump Ball", "c1"),
    play(2, 1, "15:00", "PersonalFoul", "c1"), play(3, 1, "12:00", "PersonalFoul", "c1"),            # c1's 2nd foul at 8:00 elapsed
    play(4, 1, "12:00", S, "c1", "c1 subbing out"), play(5, 1, "12:00", S, "c2", "c2 subbing in"),  # 1-for-1, F2
    play(6, 1, "10:00", S, "g1", "g1 subbing out"), play(7, 1, "10:00", S, "g3", "g3 subbing in"),  # 1-for-1
    # a 3-for-3 at 1H 5:00: g3 f2 c2 out, g1 f3 c1 in (mass: ≈)
    play(8, 1, "5:00", S, "g3", "g3 subbing out"), play(9, 1, "5:00", S, "f2", "f2 subbing out"), play(10, 1, "5:00", S, "c2", "c2 subbing out"),
    play(11, 1, "5:00", S, "c1", "c1 subbing in"), play(12, 1, "5:00", S, "g1", "g1 subbing in"), play(13, 1, "5:00", S, "f3", "f3 subbing in"),
    # 2H: c1 fouls 3, 4 (at 2H 10:00, more than 4:00 left: F4, out 20 s later), back at 2H 6:00, 5th foul at 2H 3:00 (F5)
    play(14, 2, "15:00", "PersonalFoul", "c1"), play(15, 2, "10:00", "PersonalFoul", "c1"),
    play(16, 2, "9:40", S, "c1", "c1 subbing out"), play(17, 2, "9:40", S, "c2", "c2 subbing in"),
    play(18, 2, "6:00", S, "c2", "c2 subbing out"), play(19, 2, "6:00", S, "c1", "c1 subbing in"),
    play(20, 2, "3:00", "PersonalFoul", "c1"), play(21, 2, "3:00", "Technical Foul", "g2"),
    {"sequenceNumber": 21.5, "period": {"number": 2}, "clock": {"displayValue": "3:00"}, "type": {"text": "Technical Foul"}, "participants": [], "text": "Technical Foul on Team."},
    play(22, 2, "3:00", S, "c1", "c1 subbing out"), play(23, 2, "3:00", S, "f2", "f2 subbing in"),   # 1-for-1 across positions: exact
]
rec = T.derive(summary(plays, A, B), "1")
P = rec["players"]
ln, mix, five = T.lanes(rec, "1")
check("five on court every second and each player's lane time = his stint time", five, ln)
check("5 lanes, starters G G F F C", len(ln) == 5 and [l[0][0] for l in ln] == ["g1", "g2", "f1", "f2", "c1"], [l[0][0] for l in ln])
check("the C lane's 1-for-1 chain: c1 -> c2 at 8:00, exact", ln[4][0][:3] == ["c1", 0, 480] and ln[4][1][:3] == ["c2", 480, 900] and not ln[4][1][3], ln[4])
check("the G lane's 1-for-1: g1 -> g3 at 10:00, exact", ln[0][1][:3] == ["g3", 600, 900] and not ln[0][1][3], ln[0])
check("the 3-for-3 at 1H 5:00 pairs by whole-game complement (g1 for g3, f3 for f2, c1 for c2), decisive so no ≈",
      ln[0][2][:2] == ["g1", 900] and ln[3][1][:2] == ["f3", 900] and ln[4][2][:2] == ["c1", 900] and not (ln[0][2][3] or ln[3][1][3] or ln[4][2][3]), ln)
check("starters own their lanes: f2 back at 2H 3:00 takes his own lane, f3 (still on) moves to c1's free lane, no ≈",
      ln[3][-1][:3] == ["f2", 2220, 2400] and ln[3][-2][:3] == ["f3", 900, 2220] and ln[4][-1][:3] == ["f3", 2220, 2400] and not ln[4][-1][3], (ln[3], ln[4]))
check("every starter has all his minutes in his own lane", all(all(x[0] == st or x[0] not in ("g1", "g2", "f1", "f2", "c1") for x in ln[i]) for i, st in enumerate(["g1", "g2", "f1", "f2", "c1"])), ln)
check("sub moments: 6 with no choice (starters back in their lanes leave one free lane each time)", mix == {"one": 6, "clean": 0, "amb": 0}, mix)
check("fouls by half: c1 [2, 3]; g2's own technical counts [0, 1]; the team technical (no athlete) is nobody's", P["c1"]["fouls"] == [2, 3] and P["g2"]["fouls"] == [0, 1] and sum(sum(r["fouls"]) for r in P.values()) == 6, (P["c1"]["fouls"], P["g2"]["fouls"]))
ft = P["c1"]["ft"]
check("c1's F2: out at 8:00 on his 2nd 1H foul, sat 7:00 (back at 15:00)", ft[0] == {"t": 480, "n": 2, "kind": "F2", "sat": 420}, ft)
check("c1's F4: 4th foul at 2H 10:00, out 20 s later (same stoppage), sat 3:40", ft[1] == {"t": 1820, "n": 4, "kind": "F4", "sat": 220}, ft)
check("c1's F5: fouled out at 2H 3:00, sat the rest", ft[2] == {"t": 2220, "n": 5, "kind": "F5", "sat": 180} and len(ft) == 3, ft)
check("his 3rd foul (in the 2nd half) is no flag", all(f["n"] != 3 for f in ft), ft)

# a 4th foul with 4:00 or less left is not F4; a 2nd 1H foul with no sub-out within 30 s is not F2
late = T.derive(summary([play(1, 1, "10:00", "PersonalFoul", "f1"), play(2, 1, "9:00", "PersonalFoul", "f1"),
                         play(3, 1, "8:00", S, "f1", "f1 subbing out"), play(4, 1, "8:00", S, "f3", "f3 subbing in"),
                         play(5, 2, "15:00", S, "f3", "f3 subbing out"), play(6, 2, "15:00", S, "f1", "f1 subbing in"),
                         play(7, 2, "8:00", "PersonalFoul", "f1"), play(8, 2, "3:30", "PersonalFoul", "f1"),
                         play(9, 2, "3:30", S, "f1", "f1 subbing out"), play(10, 2, "3:30", S, "f3", "f3 subbing in")], A, B), "2")
check("a 2nd foul with his sub-out 60 s later: no F2; a 4th with 3:30 left: no F4", late["players"]["f1"]["ft"] == [], late["players"]["f1"]["ft"])

# a player's technical is his foul (F2 here); a bench technical (no athlete) counts for nobody
tech = T.derive(summary([play(1, 1, "15:00", "PersonalFoul", "g1"), play(2, 1, "12:00", "Technical Foul", "g1"),
                         play(3, 1, "12:00", S, "g1", "g1 subbing out"), play(4, 1, "12:00", S, "g3", "g3 subbing in"),
                         {"sequenceNumber": 5, "period": {"number": 1}, "clock": {"displayValue": "11:00"}, "type": {"text": "Technical Foul"},
                          "participants": [], "text": "Technical Foul on Bench."}], A, B), "4")
check("a personal foul then his own technical: F2 at 8:00; the bench technical adds to nobody", tech["players"]["g1"]["ft"][:1] == [{"t": 480, "n": 2, "kind": "F2", "sat": 1920}] and
      sum(sum(r["fouls"]) for r in tech["players"].values()) == 2, (tech["players"]["g1"]["ft"], tech["players"]["g1"]["fouls"]))

# ins and outs at a second that don't match: carried, ≈, and five_ok false while a lane is empty
odd = T.derive(summary([play(1, 1, "10:00", S, "g1", "g1 subbing out"), play(2, 1, "9:50", S, "g3", "g3 subbing in")], A, B), "3")
lo, mo, fo = T.lanes(odd, "1")
check("an out at 10:00 and its in at 9:50: the lane sits empty 10 s (that moment ≈), not five on court", lo[0][1][:3] == ["g3", 610, 2400] and not fo and mo == {"one": 1, "clean": 0, "amb": 1}, (lo[0], mo, fo))

# rule 2a (Jon, 2026-12-18): a returning player takes a vacated lane he has played in before, ahead of the position match
ret = T.derive(summary([play(1, 1, "15:00", S, "f2", "f2 subbing out"), play(2, 1, "15:00", S, "g3", "g3 subbing in"),
                        play(3, 1, "10:00", S, "g3", "g3 subbing out"), play(4, 1, "10:00", S, "f2", "f2 subbing in"),
                        play(5, 1, "5:00", S, "f2", "f2 subbing out"), play(6, 1, "5:00", S, "g2", "g2 subbing out"),
                        play(7, 1, "5:00", S, "g3", "g3 subbing in"), play(8, 1, "5:00", S, "f3", "f3 subbing in")], A, B), "5")
lr, mr, fr = T.lanes(ret, "1")
check("2-for-2 at 1H 5:00: g3 (G) returns to the F lane he played at 15:00, not g2's G lane; f3 takes the G lane",
      fr and lr[3][-1][:3] == ["g3", 900, 2400] and lr[1][-1][:3] == ["f3", 900, 2400], (lr[1], lr[3]))

# complement (Jon via the hub, 2026-12-18): g3 (G) plays exactly f2's gaps, f3 (F) exactly g2's, so the complement beats position
cm = T.derive(summary([play(1, 1, "15:00", S, "g2", "g2 subbing out"), play(2, 1, "15:00", S, "f2", "f2 subbing out"),
                       play(3, 1, "15:00", S, "f3", "f3 subbing in"), play(4, 1, "15:00", S, "g3", "g3 subbing in"),
                       play(5, 1, "10:00", S, "f3", "f3 subbing out"), play(6, 1, "10:00", S, "g2", "g2 subbing in"),
                       play(7, 2, "15:00", S, "g3", "g3 subbing out"), play(8, 2, "15:00", S, "f2", "f2 subbing in"),
                       play(9, 2, "10:00", S, "f2", "f2 subbing out"), play(10, 2, "10:00", S, "g3", "g3 subbing in")], A, B), "6")
lc, mc, fc = T.lanes(cm, "1")
check("2-for-2: the guard g3 takes the F lane of f2 (whose gaps he fills), f3 takes g2's G lane; decisive, no ≈",
      fc and lc[1][1][:2] == ["f3", 300] and not lc[1][1][3] and lc[3][1][:2] == ["g3", 300] and not lc[3][1][3], (lc[1], lc[3]))
# a tie: g1 and g2 both out at 10:00 and both back at 5:00, g3 and f3 the other way: the complement can't tell, so ≈ and by position
tie = T.derive(summary([play(1, 1, "10:00", S, "g1", "g1 subbing out"), play(2, 1, "10:00", S, "g2", "g2 subbing out"),
                        play(3, 1, "10:00", S, "f3", "f3 subbing in"), play(4, 1, "10:00", S, "g3", "g3 subbing in"),
                        play(5, 1, "5:00", S, "f3", "f3 subbing out"), play(6, 1, "5:00", S, "g3", "g3 subbing out"),
                        play(7, 1, "5:00", S, "g1", "g1 subbing in"), play(8, 1, "5:00", S, "g2", "g2 subbing in")], A, B), "7")
lt_, mt, ft_ = T.lanes(tie, "1")
check("a tie on complement is ≈ at 10:00 (the order they came: f3, g3 to the two G lanes); the starters back in their own lanes at 5:00 is no guess",
      ft_ and lt_[0][1][:2] == ["f3", 600] and lt_[1][1][:2] == ["g3", 600] and lt_[0][1][3] and lt_[1][1][3] and lt_[0][2][:2] == ["g1", 900] and lt_[1][2][:2] == ["g2", 900] and
      not lt_[0][2][3] and mt == {"one": 1, "clean": 0, "amb": 1}, (lt_[0], lt_[1], mt))
# a returning starter displaces the bench player in his lane: g1 out at 10:00 (g3 in), g2 out at 5:00 (f3 in); at 2H 15:00
# g1 is back and f3 goes out: g3, still on, moves from g1's lane to g2's free one and splits there
dp = T.derive(summary([play(1, 1, "10:00", S, "g1", "g1 subbing out"), play(2, 1, "10:00", S, "g3", "g3 subbing in"),
                       play(3, 1, "5:00", S, "g2", "g2 subbing out"), play(4, 1, "5:00", S, "f3", "f3 subbing in"),
                       play(5, 2, "15:00", S, "f3", "f3 subbing out"), play(6, 2, "15:00", S, "g1", "g1 subbing in")], A, B), "8")
ld, md, fd = T.lanes(dp, "1")
check("a returning starter (g1, 2H 15:00) takes his lane back; g3, still on, moves to the lane f3 left (g2's): 2 lanes, no ≈",
      fd and ld[0][1][:3] == ["g3", 600, 1500] and ld[0][2][:3] == ["g1", 1500, 2400] and ld[1][2][:3] == ["g3", 1500, 2400] and not ld[1][2][3] and
      [x[0] for x in ld[1]] == ["g2", "f3", "g3"], (ld[0], ld[1]))

print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
