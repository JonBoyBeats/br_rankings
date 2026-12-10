"""The Results page's cards (scripts/dk_cards.py): rule 5 tags, marks, the trend sentence's rules, eras, and the sections'
discipline (at most 3 open tests, each naming its decision).   python3 tests/dk_cards.py"""
import os, sys
import statistics as St

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import dk_cards as C  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    if cond:
        ok += 1
        print("PASS " + name)
    else:
        bad += 1
        print("FAIL %s %s" % (name, info))


def nights(ms, phase="forward", start=1):
    return [{"date": "2026-12-%02d" % (start + i), "m": m, "g": {"+": 1.0, "-": -1.0, "0": None}[m], "phase": phase} for i, m in enumerate(ms)]


check("eras: 11-27 is Era 1, 11-28 Era 2, 12-03 Era 3", (C.era_of("2026-11-27"), C.era_of("2026-11-28"), C.era_of("2026-12-03")) == ("Era 1", "Era 2", "Era 3"))
check("tag: ahead on most and mean > 2 SE is PROVEN", C.tag([1.0, 1.1, 0.9, 1.2]) == "PROVEN")
check("tag: 60%+ ahead with a positive mean is DIRECTIONAL", C.tag([1.0, 2.0, 1.5, -3.0, 0.4]) == "DIRECTIONAL")
check("tag: flips are NOISE; under 3 nights no tag", C.tag([1.0, -1.0, 1.0, -1.2]) == "NOISE" and C.tag([1.0, 1.0]) is None)
check("mark: tolerance makes a tie", (C.mark(0.3, 0.5), C.mark(0.6, 0.5), C.mark(-0.6, 0.5), C.mark(None)) == ("0", "+", "-", "0"))

t = C.finish({"kind": "test", "marks": nights("++++++++++"), "decision": {"at": 10, "action": "x"}, "backtest": None})
check("trend 1: DECISION DUE when the forward count reaches the decision", t["trend"] == "DECISION DUE: 10 of 10 in, ahead 10.", t["trend"])
t = C.finish({"kind": "test", "marks": nights("+++++-----"), "decision": {"at": 20, "action": "x"}})
check("trend 2: the last 5 vs the earlier nights, worse", t["trend"] == "Trending worse over the last 5 nights.", t["trend"])
t = C.finish({"kind": "test", "marks": nights("+-+-"), "decision": {"at": 10, "action": "x"}})
check("trend 3: a NOISE test", t["trend"] == "Noisy on all 4 nights, no signal.", t["trend"])
t = C.finish({"kind": "test", "marks": nights("+++"), "decision": {"at": 10, "action": "x"}, "backtest": {"n": 6, "tag": "PROVEN", "result": "r", "ref": "c"}})
check("trend 4: backtest word and forward nights", t["trend"] == "Backtested strong on 6 nights; first 3 forward nights all ahead.", t["trend"])
t = C.finish({"kind": "test", "marks": [], "decision": {"at": 7, "action": "x"}, "backtest": None})
check("trend 4: no backtest, no forward nights", t["trend"] == "No backtest; no forward nights yet." and t["read"] == "Forward: no graded nights yet.", t)
t = C.finish({"kind": "scoreboard", "marks": nights("+-+0+-", phase=None)})
check("trend 5: a scoreboard counts its marks, no tag", t["trend"] == "▲ on 3 of 6 nights, 2 of the last 5." and t["tag"] is None, t["trend"])

rows = C.scoreboard_marks([{"date": "2026-11-20", "v": 1.0}, {"date": "2026-11-21", "v": 2.0}, {"date": "2026-11-29", "v": 3.0}], "low")
check("scoreboard marks: against the season median, lower better", [r["m"] for r in rows] == ["+", "0", "-"], rows)
h, c = C.era_lines(rows, "%.1f", "MAE", today="2026-12-03")
check("era lines: the current era first, then one line on the prior era", h == "Era 3: no graded nights yet" and c == "Prior era: Era 2 3.0 over 1 night (MAE)", (h, c))

doc = {"blend": {"slates": [{"slate": "2026-11-29_157384", "status": "graded", "all": {"mae_us": 5.0, "mae_blend": 4.5},
                             "tiers": {"T1": {"n": 10, "min": {"US": {"mae": 4.0, "n": 10}, "GJ": {"mae": 3.0, "n": 10}},
                                              "ppm": {"US": {"mae": 0.2, "n": 9}, "GJ": {"mae": 0.3, "n": 9}}, "pts": {"US": 8.0, "blend": 7.5}}}}]}}
m = C.proj_minutes_tier(doc, today="2026-12-03")
check("minutes by tier: ours vs the better source, a mark per slate and the tier table",
      m["marks"][0]["m"] == "-" and m["table"]["rows"][0][:3] == ["T1 27+", "4.00", "3.00"], m["marks"])
p = C.proj_ppm(doc, today="2026-12-03")
check("ppm: ours ahead of the source that slate", p["marks"][0]["m"] == "+", p["marks"])
b = C.blend_card(doc, loaded={"2026-11-29_157384": True}, today="2026-12-03")
check("blend card: a counted slate's ours − blend gain", b["marks"][0]["g"] == 0.5 and b["marks"][0]["phase"] == "forward")
check("blend card: an uncounted slate is left out", C.blend_card(doc, loaded={}, today="2026-12-03")["marks"] == [])
check("blend card: ADOPTED, monitoring, the review's numbers", b["stage"] == "ADOPTED" and b["backtest"]["tag"] == "PROVEN"
      and "Jon override of the 12-07 freeze" in b["decision"]["action"] and "+0.214 ± 0.098" in b["backtest"]["result"], b)
_lk = {"blend": {"slates": [{"slate": "2026-12-07_1", "status": "graded", "lock": {"US": {"starters": 20, "missed": 1, "outs": 10, "played": 1},
                  "GJ": {"starters": 25, "missed": 1, "outs": 40, "played": 2}, "RW": {"starters": 10, "missed": 1, "outs": 2, "played": 0}}}]}}
_lt = C.lock_by_source(_lk)
check("lock by source: per-source counts and rates, ★ the lowest rate per measure, a season row; a slate without the under-8 counts shows –",
      _lt["rows"][0] == ["2026-12-07_1", "1/20 (5%)", "1/25 (4%) ★", "1/10 (10%)", "1/10 (10%)", "2/40 (5%)", "0/2 (0%) ★", "–", "–", "–"]
      and _lt["rows"][-1][0] == "all 1", _lt)
# the lock card's marks against the sources (the owner via the hub, 2026-12-09): wins and losses per measure, ties neither
_R = lambda st, out, low=(None, None, None): {"st": dict(zip(("US", "GJ", "RW"), st)), "out": dict(zip(("US", "GJ", "RW"), out)),
                                              "low": dict(zip(("US", "GJ", "RW"), low))}
check("lock mark: strictly lowest on both -> ▲; a source below ours on both -> ▼; a win and a loss -> ·; tied lowest is neither",
      [C.lock_mark(_R((1.0, 2.0, 3.0), (0.0, 1.0, 2.0)))[0], C.lock_mark(_R((3.0, 2.0, 3.0), (2.0, 1.0, 2.0)))[0],
       C.lock_mark(_R((1.0, 2.0, 3.0), (2.0, 1.0, 2.0)))[0], C.lock_mark(_R((0.0, 0.0, 1.0), (0.0, 0.0, 0.0)))[0],
       C.lock_mark(_R((0.0, 0.0, 1.0), (0.0, 1.0, None)))[0], C.lock_mark(_R((None, 1.0, 1.0), (None, 1.0, 1.0)))[0]]
      == ["+", "-", "0", "0", "+", "0"])
_lk2 = {"blend": {"slates": [{"slate": "2026-12-08_1", "status": "graded",
        "lock": {"US": {"starters": 20, "missed": 0, "outs": 12, "played": 0, "low": 12, "low_played": 1},
                 "GJ": {"starters": 20, "missed": 1, "outs": 40, "played": 2, "low": 3, "low_played": 0},
                 "RW": {"starters": 12, "missed": 1, "outs": 5, "played": 1, "low": 2, "low_played": 0}},
        "lock_same": {"n": 45, "played": 3, "US": {"listed": 45, "out": 12, "out_played": 0, "in_dnp": 4, "not_listed": 0, "nl_played": 0},
                      "GJ": {"listed": 44, "out": 40, "out_played": 2, "in_dnp": 0, "not_listed": 1, "nl_played": 1},
                      "RW": {"listed": 6, "out": 5, "out_played": 1, "in_dnp": 0, "not_listed": 39, "nl_played": 2}}}]}}
_lc = C.finish(C.proj_lock_status({}, "2026-12-09", _lk2), "2026-12-09")
_p = C.plain(_lc, "2026-12-09")
check("lock card: one mark a source night, a source under 10 players left out of a measure (RotoWire outs, both under 8)",
      [m["m"] for m in _lc["marks"]] == ["+"] and _lc["marks"][0]["rates"]["out"]["RW"] is None and _lc["marks"][0]["rates"]["low"]["GJ"] is None, _lc["marks"])
check("lock card status: every rate from the summed counts, the lowest named, the same-players line with not listed apart",
      _p["status"] == "Starters (27+ min) who played under 8: ours 0.0% (0 of 20), Gajewski 5.0%, RotoWire 8.3%. "
      "Outs/0-minute players who played 10+: ours 0.0% (0 of 12), Gajewski 5.0%, RotoWire 20.0%. "
      "Players projected under 8 minutes who played 15+: ours 8.3% (1 of 12), Gajewski 0.0%, RotoWire 0.0%. "
      "Lowest: starters us; outs us; under 8 Gajewski and RotoWire (tied). "
      "Same players (the 45 any source had Out or at 0 minutes; 3 played 10+): ours had 0 of those 3 Out or at 0, Gajewski 2, RotoWire 1; "
      "not listed: ours 0, Gajewski 1, RotoWire 2." and "T1" not in _p["status"], _p["status"])
_cp = C.proj_component({"component": {"forward_from": "2026-12-08", "reread_at": 10, "slates": [
    {"slate": "2026-12-07_1", "n": 50, "forward": False, "mae_blend": 7.0, "mae_comp": 7.1},
    {"slate": "2026-12-08_1", "n": 50, "forward": True, "mae_blend": 7.0, "mae_comp": 6.9}]}})
check("component card: ▲ when the component blend misses less, forward read apart from the backfill",
      [m["m"] for m in _cp["marks"]] == ["-", "+"] and _cp["read"].startswith("Forward: median − component points MAE +0.100")
      and "ahead on 0 of 1" in _cp["era_line"], _cp)
check("component card: no data yet reads cleanly", C.proj_component({})["read"].startswith("Forward from 2026-12-08: no graded slates yet"))


rec = {"2026-12-03_1": [{"team": "A", "pts": "40", "actual_dk": "60", "fp_dk": "50", "spread": "-5", "ou": "150", "status": "", "min": "30", "min_proj": "30"},
                        {"team": "A", "pts": "35", "actual_dk": "40", "fp_dk": "45", "spread": "-5", "ou": "150", "status": "Out", "min": "5", "min_proj": "0"},
                        {"team": "B", "pts": "70", "actual_dk": "90", "fp_dk": "80", "spread": "5", "ou": "150", "status": "", "min": "2", "min_proj": "28"}]}
tt = C.proj_team_totals(rec, today="2026-12-03")
check("team totals: implied = ou/2 − spread/2 against the box-score sum", abs(tt["marks"][0]["v"] - (abs(77.5 - 75) + abs(72.5 - 70)) / 2) < 1e-9, tt["marks"])
ls = C.proj_lock_status(rec, today="2026-12-03")
_lc = C.proj_lock_status(rec, today="2026-12-03", doc=_lk)
check("lock status: the by-source table, marks from the source nights", _lc["table"]["rows"][0][0] == "2026-12-07_1"
      and [m["slate"] for m in _lc["marks"]] == ["2026-12-07_1"] and not ls["marks"], _lc["marks"])
check("lock status: the night records' line (an Out who played, a 27+ starter under 8 minutes) behind the tap",
      ls["sub"] == "Night records, every graded night: outs at lock that played 1 of 1; starters under 8 minutes 1 of 2.", ls["sub"])

own = [{"date": "2026-12-01", "draft_group": "1", "contest_id": "c", "dk_id": str(i), "p": p_, "a": a_, "n": 500, "type": "main"}
       for i, (p_, a_) in enumerate([(40, 30), (30, 45), (20, 10), (10, 25), (3, 1), (2, 4), (1, 0), (1, 1), (1, 0)])]
sb = {c["id"]: c for c in C.own_scoreboards(own, today="2026-12-03")}
check("chalk miss: hidden (display only), chalk-band MAE still computed; by-type table not hidden",
      sb["own-chalk"].get("hidden") is True and sb["own-chalk"]["marks"][0]["v"] is not None
      and not any(c.get("hidden") for c in C.own_scoreboards(own, today="2026-12-03") if c["id"] != "own-chalk"), sb["own-chalk"]["marks"])
check("top-3 hit rate: 2 of the real top 3 in our top 3", abs(sb["own-top3"]["marks"][0]["v"] - 200 / 3) < 1e-9, sb["own-top3"]["marks"])
_t8 = sum(sorted([30, 45, 10, 25, 1, 4, 0, 1, 0], reverse=True)[:8]) - 107
check("top-8 concentration: a main's sim input is the projected ownership (gamma 1), |real top 8 − projected top 8|",
      sb["own-top8"]["marks"][0]["v"] == abs(_t8) and sb["own-top8"]["table"]["rows"][0][:3] == ["Mains", "1", "%+.1f" % _t8], sb["own-top8"]["table"])
check("top-8 concentration: signed is real − sim input, positive = under-projected concentration",
      _t8 > 0 and sb["own-top8"]["table"]["rows"][0][4] == "1 of 1" and "under-project concentration on 1 of 1" in sb["own-top8"]["read"]
      and "Old measure" in dict(sb["own-top8"]["details"]), sb["own-top8"]["read"])
_dn = [dict(r, a=r["p"] / 2) for r in own]
check("top-8 concentration: a chalkier sim input than the field reads negative, not under-projected",
      {c["id"]: c for c in C.own_scoreboards(_dn, today="2026-12-03")}["own-top8"]["table"]["rows"][0][2:5] == ["%+.1f" % (-107 / 2), "%.1f" % (107 / 2), "0 of 1"])
_tg = C.own_target(dict({"a": 95.0}, **{"p%d" % i: 50.0 for i in range(14)}), 1.25)
check("own_target mirrors dk.html ownTarget: ^1.25, scaled to 800, over 100 capped and the rest rescaled",
      _tg["a"] == 100 and abs(sum(_tg.values()) - 800) < 1e-9 and abs(_tg["p0"] - 700 / 14) < 1e-9, _tg)
_fl = [dict(r, type="flagship", contest="CBB $3K Pull Up Jumper", a=r["p"]) for r in own]
_ft = C.own_target({r["dk_id"]: r["p"] for r in _fl}, 1.25)
_fs = sum(r["p"] for r in sorted(_fl, key=lambda r: -r["p"])[:8]) - sum(sorted(_ft.values(), reverse=True)[:8])
_fc = {c["id"]: c for c in C.own_scoreboards(_fl, today="2026-12-03")}["own-top8"]
check("top-8 concentration: the flagship is graded against the gamma 1.25 target, not the shown ownership (a perfect gamma-1 night misses)",
      _fs < 0 and _fc["table"]["rows"][1][:3] == ["Flagship", "1", "%+.1f" % _fs] and _fc["table"]["rows"][0][1] == "0", _fc["table"])
_sm = [dict(r, type="qualifier", a=r["p"]) for r in own]
check("top-8 concentration: the small group (a pre-12-07 qualifier) gets the flagship's 1.25 target",
      {c["id"]: c for c in C.own_scoreboards(_sm, today="2026-12-03")}["own-top8"]["table"]["rows"][2][2] == "%+.1f" % _fs)
check("grid: rows by predicted band", sb["own-grid"]["table"]["rows"][2][0] == "projected 20+" and sb["own-grid"]["table"]["rows"][2][-1] == "3", sb["own-grid"]["table"])

try:
    import dk_scorecard as S
    S.blend_loaded = lambda: {}
    out = C.sections(today="2026-12-03", doc={}, recs={}, evals=[], slates=[], sel={})
    ok_disc = all(len(s["tests"]) <= 3 and all(t["decision"]["action"] for t in s["tests"]) for s in out["sections"])
    check("sections: seven sections (Bank from 2026-12-03; cut, fill, selection from 2026-12-04), at most 3 open tests each, every test names its decision",
          [s["id"] for s in out["sections"]] == ["projections", "ownership", "field", "bank", "cut", "fill", "selection"] and ok_disc and out["current_era"] == "Era 3")
    check("sections: every card has a trend sentence and only known stages",
          all(c["trend"] and c.get("stage") in (None, "BACKTEST", "FORWARD TEST", "ADOPTED") for s in out["sections"] for c in s["tests"] + s["scoreboards"]))
except Exception as e:
    check("sections build on empty inputs", False, repr(e))

# the Bank card (2026-12-03): coverage lift per slate, and Autopilot v2's forward marks against the pre-v2 mean
_sl = [{"date": "2026-12-01", "slate": "2026-12-01_1", "lift6": 4.0, "lift7": 1.0}, {"date": "2026-12-02", "slate": "2026-12-02_2", "lift6": 8.0, "lift7": 0.0},
       {"date": "2026-12-03", "slate": "2026-12-03_3", "lift6": 9.0, "lift7": 2.0}, {"date": "2026-12-04", "slate": "2026-12-04_4", "lift6": 3.0, "lift7": 2.0}]
_pr = [{"date": "2026-12-03", "slate": "2026-12-03_3", "d1": 1.5, "d2": 0.5}, {"date": "2026-12-04", "slate": "2026-12-04_4", "d1": -0.5, "d2": 1.0}]
_ap = C.finish(C.ap2_card(_sl, today="2026-12-05", paired=_pr), today="2026-12-05")
check("bank: v2 marks are the paired within-1 differences (v2 minus previous): ahead then behind; live lift shown as display only",
      [m["m"] for m in _ap["marks"]] == ["+", "-"] and _ap["forward"] == {"k": 2, "ahead": 1, "of": 10} and _ap["stage"] == "ADOPTED"
      and "+6.0 over 2 v2 slates" in dict(_ap["details"])["Live lift (display, not the test)"] and "7+ of 10" in _ap["decision"]["action"], _ap)
_mk = lambda ds: [{"date": "2026-12-%02d" % (i + 3), "slate": str(i), "d1": d, "d2": 0.0} for i, d in enumerate(ds)]
check("bank: v2 review verdict: none before 10; 7 behind reverts; negative mean beyond 2 SE reverts; else keep",
      C.ap2_verdict(_mk([1.0] * 9)) is None and C.ap2_verdict(_mk([-0.1] * 7 + [5.0] * 3)) == "revert"
      and C.ap2_verdict(_mk([-2.0, -2.1, -1.9, -2.0, -2.2, -1.8, 0.1, 0.2, 0.1, 0.3])) == "revert"
      and C.ap2_verdict(_mk([1.0, -1.0] * 5)) == "keep", "")
_bd = C.finish(C.bank_cover_board(_sl, today="2026-12-05"), today="2026-12-05")
check("bank: coverage scoreboard marks against the season median", [m["m"] for m in _bd["marks"]] == ["-", "+", "+", "-"] and "+1.2 mean over 4 slates" in _bd["details"][1][1], _bd["marks"])
import dk_eval as E  # noqa: E402
_br = E.bank_cover_rows({"7": {"day": "2026-12-03", "draft_group": 7, "pool": [["1", "2", "3", "4", "5", "6", "7", "8"]]}},
                        [{"draft_group": "7", "contest_id": "c", "contest_type": "main", "rank": str(i + 1),
                          "lineup": " ".join(["1", "2", "3", "4", "5", "6", "x%d" % i, "y%d" % i] if i < 100 else ["z%d" % j for j in range(8)])} for i in range(250)])
check("bank_cover_rows: top 100 all within 2 (6/8), none within 1; the random sample in between; under 200 entries skipped",
      len(_br) == 1 and _br[0]["top_6"] == 100.0 and _br[0]["top_7"] == 0.0 and 0 < _br[0]["rand_6"] < 100 and
      E.bank_cover_slates(_br)[0]["lift6"] == round(100.0 - _br[0]["rand_6"], 1), _br)
check("bank_cover_rows: a contest under 200 entries is skipped", E.bank_cover_rows({"7": {"day": "d", "draft_group": 7, "pool": [["1"]]}},
      [{"draft_group": "7", "contest_id": "c", "contest_type": "main", "rank": "1", "lineup": "1 2"}]) == [])

# the cut rank (2026-12-04): the live cash-% cut against the nightly board-value shadow, paired on real top-100 within 2
import json, tempfile  # noqa: E402
_cs = [{"date": "2026-12-05", "slate": "2026-12-05_1", "contests": 1, "live6": 50.0, "shadow6": 47.0, "d6": 3.0, "d7": 1.0},
       {"date": "2026-12-06", "slate": "2026-12-06_2", "contests": 2, "live6": 40.0, "shadow6": 42.0, "d6": -2.0, "d7": 0.0}]
_cc = C.finish(C.cut_card(_cs, today="2026-12-07", missing=[("2026-12-06_9", 2, "failed: no night record")]), today="2026-12-07")
check("cut rank: marks are live minus shadow within 2, ADOPTED, review at 10, a missing shadow is RED in the card",
      [m["m"] for m in _cc["marks"]] == ["+", "-"] and _cc["forward"] == {"k": 2, "ahead": 1, "of": 10} and _cc["stage"] == "ADOPTED"
      and "7+ of 10" in _cc["decision"]["action"] and "Verdict" not in _cc["decision"]["action"]
      and dict(_cc["details"])["Missing shadows"].startswith("RED: 2026-12-06_9") and "+0.5 mean over 2 slates" in dict(_cc["details"])["Within 1"], _cc)
check("cut rank: no missing shadow reads none", dict(C.cut_card(_cs, missing=[])["details"])["Missing shadows"] == "none")
_mc = lambda ds: [{"date": "2026-12-%02d" % (i + 5), "slate": str(i), "d6": d, "d7": 0.0} for i, d in enumerate(ds)]
check("cut rank verdict: none before 10; shadow ahead on 7 reverts; negative mean beyond 2 SE reverts; else keep (shared with v2's)",
      C.cut_verdict(_mc([1.0] * 9)) is None and C.cut_verdict(_mc([-0.1] * 7 + [5.0] * 3)) == "revert"
      and C.cut_verdict(_mc([-2.0, -2.1, -1.9, -2.0, -2.2, -1.8, 0.1, 0.2, 0.1, 0.3])) == "revert"
      and C.cut_verdict(_mc([1.0, -1.0] * 5)) == "keep" and C.cut_verdict(list(reversed(_mc([-0.1] * 7 + [5.0] * 3 + [9.0] * 5)))) == "revert"
      and C.review_verdict([-1.0] * 6 + [1.0] * 4, 10) == "keep", "")
with tempfile.TemporaryDirectory() as _t:
    _P = [["1", "2", "3", "4", "5", "6", "7", "8"], ["1", "2", "3", "4", "5", "6", "7", "q"], ["a", "b", "c", "d", "e", "f", "g", "h"], ["v1", "v2", "v3", "v4", "v5", "v6", "v7", "v8"]]
    _B = {"day": "2026-12-05", "draft_group": 7, "pool": _P, "cut": {"rank": "cash"}, "portfolios": {"c": [0]},
          "cut_state": {"keep": [0, 3], "est": [[1.0]], "bankAt": 3}}       # 3: a variant joined after the cut, not graded
    json.dump(_B, open(os.path.join(_t, "dk_bank_x.json"), "w"))
    _fr = [{"draft_group": "7", "contest_id": "c", "contest_type": "main", "rank": str(i + 1),
            "lineup": " ".join((["1", "2", "3", "4", "5", "6", "7", "x%d" % i] if i < 50 else ["a", "b", "c", "d", "e", "f", "y%d" % i, "z%d" % i]) if i < 100
                               else ["w%d" % j for j in range(8)])} for i in range(250)]
    os.makedirs(os.path.join(_t, "sh"))
    check("cut_shadow_rows: no shadow file, no rows", E.cut_shadow_rows(os.path.join(_t, "sh"), _t, _fr) == [])
    json.dump({"date": "2026-12-05", "draft_group": "7", "cut_shadow_board": {"keep": [2]}}, open(os.path.join(_t, "sh", "2026-12-05_7.json"), "w"))
    _cr = E.cut_shadow_rows(os.path.join(_t, "sh"), _t, _fr)
    check("cut_shadow_rows: live keep (before variants) vs the shadow on the top 100: within 2 / within 1 each side; slate d = live - shadow",
          len(_cr) == 1 and _cr[0]["live_6"] == 50.0 and _cr[0]["live_7"] == 50.0 and _cr[0]["shadow_6"] == 50.0 and _cr[0]["shadow_7"] == 0.0
          and _cr[0]["live_kept"] == 1 and E.cut_shadow_slates(_cr)[0]["d6"] == 0.0 and E.cut_shadow_slates(_cr)[0]["d7"] == 50.0, _cr)
    _sd = os.path.join(_t, "st")
    os.makedirs(_sd)
    open(os.path.join(_sd, "contest-standings-c.csv"), "w").write("x\n")
    _ms = E.cut_shadow_missing(_t, os.path.join(_t, "none"), _sd)
    check("cut_shadow_missing: a cash build with standings and no shadow is listed; with the shadow it is not; a board build never",
          [k for k, _, _ in _ms] == ["2026-12-05_7"] and E.cut_shadow_missing(_t, os.path.join(_t, "sh"), _sd) == []
          and E.cut_shadow_missing(_t, os.path.join(_t, "none"), os.path.join(_t, "none")) == [], _ms)
    # the keep shadow (2026-12-04, Keep 2,000 adopted): due only on a cash cut above cut.keep_prev; graded from cut_shadow_keep
    check("keep shadow: not due on a build without keep_prev (every build before 2026-12-04), so no RED there",
          not E.keep_shadow_due(_B) and E.cut_shadow_missing(_t, os.path.join(_t, "none"), _sd, arm="cut_shadow_keep") == [], "")
    _B["cut"] = {"rank": "cash", "keep": 2000, "keep_prev": 1000}
    json.dump(_B, open(os.path.join(_t, "dk_bank_x.json"), "w"))
    _mk = E.cut_shadow_missing(_t, os.path.join(_t, "sh"), _sd, arm="cut_shadow_keep")
    check("keep shadow: a Keep 2,000 cash build with standings and no cut_shadow_keep is listed (RED), even beside a board shadow; keep 1,000 by hand is not due",
          E.keep_shadow_due(_B) and [k for k, _, _ in _mk] == ["2026-12-05_7"] and "cut_shadow_keep" in _mk[0][2]
          and not E.keep_shadow_due({"cut": {"rank": "cash", "keep": 1000, "keep_prev": 1000}}), _mk)
    json.dump({"date": "2026-12-05", "draft_group": "7", "cut_shadow_board": {"keep": [2]}, "cut_shadow_keep": {"keep": [2]}}, open(os.path.join(_t, "sh", "2026-12-05_7.json"), "w"))
    _kr = E.cut_shadow_rows(os.path.join(_t, "sh"), _t, _fr, arm="cut_shadow_keep")
    check("keep shadow: graded like the cut shadow (same columns), and no RED once it exists",
          _kr == _cr and E.cut_shadow_missing(_t, os.path.join(_t, "sh"), _sd, arm="cut_shadow_keep") == [], _kr)
    import dk_scorecard as SC
    _kl = SC.keep_shadow_lines(_kr, missing=[("2026-12-06_9", 2, "not run")])
    check("keep shadow: the scorecard section counts slates of 10 and prints a RED line for a missing shadow",
          any("Slates: 1 of 10" in x for x in _kl) and any(x.startswith("- **RED** keep shadow missing for 2026-12-06_9") for x in _kl), _kl)
    # mains best first (2026-12-04): RED without fill_shadow_rand on a best-first build; nights read entered minus random
    _B["pick"] = {"mainFill": "best"}
    json.dump(_B, open(os.path.join(_t, "dk_bank_x.json"), "w"))
    _ml = SC.main_best_lines([], _t, os.path.join(_t, "sh"), _sd)
    check("mains best first: a best-first build with standings and no fill_shadow_rand is RED", any(x.startswith("- **RED** top-half random shadow missing for 2026-12-05_7") for x in _ml), _ml)
    _rw = lambda who, d: {"date": "2026-12-05", "draft_group": "7", "contest_id": "c", "type": "main", "who": who, "lineups": "5", "dollars": str(d), "top100": "0.2", "finish_pct": "0.5"}
    _ml2 = SC.main_best_lines([_rw("entered", 30), _rw("fill_shadow_rand", 10), _rw("fill_prev_off", 40), _rw("fill_shadow_capsoff", 30)], _t, os.path.join(_t, "sh"), _sd)
    check("mains best first: a night with every arm counts, entered minus random +$20 ahead, verdict not yet before 10",
          any("Nights: 1 of 10" in x for x in _ml2) and any("entered − fill_shadow_rand: $ +20" in x for x in _ml2) and any("NOT YET" in x for x in _ml2), _ml2)

# the P+D field check (2026-12-04, fill_diag_prereg amendment 2)
import dk_scorecard as SC2
_pr = lambda day, cls, sd, t5, dup: {"date": day, "draft_group": "9", "contest_id": "c" + cls, "class": cls, "entries": "100", "seed": str(sd), "top5": str(t5), "top10_mae": "8", "dup_share": str(dup)}
_mn = lambda days_vals: [r for d, (a, b) in days_vals for r in (_pr(d, "main", 11, a, 0), _pr(d, "main", 12, b, 0))]
_nm = SC2.pd_nights(_mn([("2026-12-03", (34, 35)), ("2026-12-04", (16, 14)), ("2026-12-05", (20, 21)), ("2026-12-06", (16, 18))]))["main"]
check("pd field trigger: a night counts only when both seeds cross (+15 on top-5); fires at 3 of the first 5",
      SC2.pd_trigger("main", _nm[:3]) == (2, 3, False) and SC2.pd_trigger("main", _nm) == (3, 4, True), SC2.pd_trigger("main", _nm))
_fl = SC2.pd_nights([_pr("2026-12-0%d" % d, "flagship", sd, 0, -12) for d in range(3, 9) for sd in (11, 12)])["flagship"]
check("pd field trigger: the flagship counts duplication below -10, the first 5 nights only", SC2.pd_trigger("flagship", _fl) == (5, 5, True), SC2.pd_trigger("flagship", _fl))
_ln = SC2.pd_field_lines(_mn([("2026-12-03", (34, 35)), ("2026-12-04", (16, 18)), ("2026-12-05", (20, 21))]),
                         [{"date": "2026-12-03", "draft_group": "9", "contest": "CBB $1K And-One", "lineup": "a b"},
                          {"date": "2026-12-03", "draft_group": "9", "contest": "CBB $4K Pull Up Jumper", "lineup": "a b"},
                          {"date": "2026-12-02", "draft_group": "8", "contest": "CBB $4K Pull Up Jumper", "lineup": "a b"}],
                         games=lambda k: {"2026-12-03_9": 3}.get(k))
check("pd field section: both seeds per night with its game count (? without a slate file), the trigger count, TRIGGERED when it fires, RED for a P+D night with real lineups and no line (none before 12-03)",
      any("2026-12-03_9 (3 games): top-5 +34.0 / +35.0" in x for x in _ln) and any("(? games)" in x for x in _ln) and any("3 of the first 5" in x for x in _ln) and any("TRIGGERED" in x and "main" in x for x in _ln)
      and [x for x in _ln if "**RED**" in x] == ["- **RED** P+D field line missing for flagship 2026-12-03_9 (real field lineups in; run scripts/dk_pd_field.py, then dk_eval.py pdfield --pd-dir)"], _ln)
_fr = [{"date": "2026-12-03", "draft_group": "9", "contest_id": "77", "contest": "CBB $1K And-One", "rank": str(i + 1), "lineup": " ".join(["a", "b", "c", "d", "e", "f", "g", "h%d" % (i % 2)])} for i in range(10)]
with tempfile.TemporaryDirectory() as _t:
    json.dump({"types": {"main": [["a", "b", "c", "d", "e", "f", "g", "h0"]] * 5}}, open(os.path.join(_t, "2026-12-03_9.json"), "w"))
    _pd = E.pd_field_rows(_t, _fr)
    check("pd_field_rows: both seeds per contest, sim minus real (a one-lineup field: top-5 equal, duplication 100 - 100 = 0, top-10 MAE 0..50)",
          len(_pd) == 2 and {r["seed"] for r in _pd} == {11, 12} and all(r["top5"] == 0.0 and r["dup_share"] == 0.0 for r in _pd), _pd)

_fr2 = [{"date": "2026-12-03", "draft_group": "9", "contest_id": "78", "contest": "CBB $1K And-One", "rank": str(i + 1), "lineup": " ".join(["a", "b", "c", "d", "e", "f", "g", "x%d" % i])} for i in range(10)]
with tempfile.TemporaryDirectory() as _t:
    json.dump({"types": {"main": [["a", "b", "c", "d", "e", "f", "g", "y%d" % i] for i in range(5)]}}, open(os.path.join(_t, "2026-12-03_9.json"), "w"))
    _pd2 = E.pd_field_rows(_t, _fr2)
    check("pd_field_rows (amendment 3): a contest larger than the field draws the field's size without replacement (no manufactured duplicates); the old draw kept beside",
          len(_pd2) == 2 and all(r["dup_share"] == 0.0 and r["dup_share_old"] > 0 for r in _pd2), _pd2)
_ln2 = SC2.pd_field_lines([dict(_pr("2026-12-03", "main", sd, 34, 0.5), dup_share_old=40.0) for sd in (11, 12)] +
                          [dict(_pr("2026-12-03", "flagship", sd, -14, -14), dup_share_old=-14) for sd in (11, 12)], [], games=lambda k: 3)
check("pd field section: the old draw's duplication shown beside where it differs (mains), not where it doesn't (flagship)",
      any("duplicated +0.5 / +0.5 (old draw, before amendment 3: +40.0 / +40.0)" in x for x in _ln2)
      and not any("old draw" in x for x in _ln2 if "top-5 -14.0" in x), _ln2)


# item 6 (2026-12-04): the selection cards and the keep card
_sel = {"nights": [{"date": "2026-12-01", "checked": False, "flags": []}, {"date": "2026-12-02", "checked": True, "flags": []},
                   {"date": "2026-12-03", "checked": True, "flags": ["small field entered (paused)"]}],
        "flagship": {"target": 3, "review_at": 30, "nights": 2, "roi": -0.5, "fees": 10.0, "luck_removed": {},
                     "slates": [{"slate": "2026-12-02_1", "date": "2026-12-02", "flagship": 0.40, "mains": 0.50},
                                {"slate": "2026-12-03_2", "date": "2026-12-03", "flagship": 0.60, "mains": None}]},
        "qualifier": {"paused_from": "2026-12-01", "contests_since": 0, "small_since": 1}}
_rb = C.finish(C.rules_board(_sel), today="2026-12-04")
check("rules board: checked nights only, ▲ no flag, ▼ any flag", [m["m"] for m in _rb["marks"]] == ["+", "-"] and _rb["read"].startswith("1 of 2"), _rb["marks"])
_fc = C.finish(C.flagship_card(_sel), today="2026-12-04")
check("flagship card: one mark per flagship slate, ▲ when flagships finish better than mains, · with no mains",
      [m["m"] for m in _fc["marks"]] == ["+", "0"] and abs(_fc["marks"][0]["g"] - 10.0) < 1e-9 and _fc["forward"]["k"] == 2 and _fc["decision"]["at"] == 30, _fc["marks"])
_kc = C.finish(C.keep_card([{"date": "2026-12-05", "slate": "2026-12-05_1", "d6": -1.0, "d7": 0.5}], missing=[]), today="2026-12-05")
check("keep card: marks live minus the keep-1,000 shadow, reviewed at 10", _kc["marks"][0]["m"] == "-" and _kc["decision"]["at"] == 10
      and dict(_kc["details"])["Missing shadows"] == "none")
_mb = C.finish(C.main_best_card(data=(["2026-12-05_1"], {"fill_shadow_rand": {"dollars": [2.5], "top100": [0.0]}}, [])), today="2026-12-05")
check("mains best-first card: marks entered minus top-half random dollars", _mb["marks"][0]["m"] == "+" and _mb["marks"][0]["slate"] == "2026-12-05_1")


# plain English (2026-12-09, the owner via the hub): every visible card in the converted sections has What / Status / Do,
# none of the three (nor the plain name) carries a code, the tags are translated, and a due card's Do is a recommendation
import json as _json, re as _re  # noqa: E402
CODES = _re.compile(r"\bF\d|\bT\d|MAE|\bEra\b|±")
_doc = _json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "analysis", "cbb", "dk", "results.json")))
_cards = [(s["id"], c) for s in _doc["cards"]["sections"] for c in s["tests"] + s["scoreboards"]]
_conv = [(sid, c) for sid, c in _cards if C.PLAIN_SECTIONS is None or sid in C.PLAIN_SECTIONS]
_vis = [c for sid, c in _conv if not c.get("hidden")]
check("plain: every visible card in %s has What, Status and Do" % (C.PLAIN_SECTIONS or "every section"),
      _vis and all(c.get("what") and c.get("status") and c.get("do") for c in _vis), [c["id"] for c in _vis if not c.get("do")])
_bad = [(c["id"], k, c[k]) for c in _vis for k in ("label", "what", "status", "do") if CODES.search(c.get(k) or "")]
check("plain: no code (F1, T1, MAE, Era, ±) in any visible line", not _bad, _bad)
check("plain: hidden cards stay hidden and get no lines", all(not c.get("what") for _, c in _cards if c.get("hidden")))
_due = [c for c in _vis if C.is_due(c)]
# none may be due in the committed file (2026-12-09: the bench-minutes and bank-draw tests closed); the ownership model at
# 10 of 10 (its rule: a decision due, never moved to the scoreboards by the count alone) stands in for the check
_ov = C.finish({"id": "own-va", "kind": "test", "marks": nights("++++++++-+"), "decision": {"at": 10, "action": "x"}, "backtest": None})
_ov.update(C.plain(_ov, "2026-12-11"))
check("the ownership model at 10 of 10: a decision due, still an open test (not decided)", C.is_due(_ov) and not C.decided(_ov) and _ov["tone"] == "due")
_due = _due or [_ov]
check("plain: a decision-due card says so, recommends and leaves the call to the owner, amber (not red unless getting worse)",
      _due and all(c["do"].startswith("Decision due: we recommend") and "Your call" in c["do"] and c["tone"] in ("due", "worse") for c in _due)
      and all(c["tone"] != "worse" or C.reverse_proven(C.forward_gains(c)) or str(c.get("trend", "")).startswith("Trending worse") for c in _due),
      [c["id"] for c in _due])
_bl = next(c for c in _vis if c["id"] == "blend")
check("plain: a test already decided in versions.csv (the blend, adopted 12-08) is not due: keep it, monitored, not red unless it trips",
      C.decided(_bl) and not C.is_due(_bl) and _bl["do"].startswith("Keep it (adopted Dec 8)") and _bl["tone"] == "", _bl["do"])
_arms = _doc["decisions"] + _doc["tracker"]["arms"]
_ab = [(a["id"], k, a.get(k)) for a in _arms for k in ("label", "what", "plain_status", "do") if not a.get(k) or CODES.search(a.get(k) or "")]
check("plain: every Decisions due and Tracker row has code-free What / Status / Do", not _ab, _ab)
check("plain: a due row's Do is a recommendation or a dated re-read, and the call is the owner's",
      all(a["do"].startswith(("Decision due", "Keep it", "Nothing to decide")) or "Nothing to decide" in a["do"] for a in _doc["decisions"]),
      [a["do"] for a in _doc["decisions"]])
check("plain: the patched lines are what plain() writes now (no hand edits)",
      all({k: c.get(k) for k in ("label", "what", "status", "do", "tone")} == C.plain(c, _doc["meta"]["generated"][:10]) for c in _vis))
_cbi = {c["id"]: c for _, c in _cards}
check("plain: the patched row lines are what arm_plain() writes now", all({k: a.get(k) for k in ("label", "what", "plain_status", "do", "tone")} == C.arm_plain(a, _cbi) for a in _arms)
      and all(a["status"] in ("AWAITING OPERATOR", "ADOPTED-monitoring", "FORWARD TEST", "SHADOW", "PARKED", "CLOSED") for a in _arms))
_kept = C.DECIDED.pop("f1f2")          # the open-test lines, as before its decision
_t = C.finish({"id": "f1f2", "kind": "test", "marks": nights("++-++"), "decision": {"at": 10, "action": "x"}, "backtest": None})
_p = C.plain(_t, "2026-12-09")
C.DECIDED["f1f2"] = _kept
check("plain: a test's status counts better nights, the mean gain in points, the tag in words; not due: keep watching",
      _p["status"] == "Better than the old way on 4 of 5 nights; on average it misses by 0.60 DraftKings points a player less; likely real but not proven."
      and _p["do"] == "Nothing, keep watching; re-read at night 10 (5 of 10 so far)." and _p["tone"] == "", _p)
# a closed test (decided in versions.csv, 2026-12-09): the decision and its date lead, keep it, red only if it trips
_t = C.finish({"id": "f1f2", "kind": "test", "marks": nights("++-++++"), "decision": {"at": 7, "action": "x"}, "backtest": None})
_p = C.plain(_t, "2026-12-09")
check("closed: the status leads with the decision, Do keeps it and names what reopens it, the trend is not due",
      _p["status"].startswith("Kept on Dec 9. Better than the old way on 6 of 7 nights") and _p["tone"] == ""
      and _p["do"] == "Keep it (kept Dec 9). Nothing to decide unless it falls behind the old way on most of the last 7 nights (behind on 1 now)."
      and _t["trend"].startswith("Kept 2026-12-09;"), (_p, _t["trend"]))
_t = C.finish({"id": "bank-draw", "kind": "test", "marks": nights("++++------"), "decision": {"at": 10, "action": "x"}, "backtest": None})
_p = C.plain(_t, "2026-12-09")
check("closed: behind on most of the last N flags it for review, red", _p["do"].startswith("Flag it for review: behind the old draw on 6 of the last 10") and _p["tone"] == "worse", _p)
_sb = {s["id"]: ([c["id"] for c in s["tests"]], [c["id"] for c in s["scoreboards"]]) for s in _doc["cards"]["sections"]}
check("closed tests sit in the scoreboards, ADOPTED, not amber: the blend and bench minutes (projections), the bank draw (bank)",
      {"blend", "f1f2"} <= set(_sb["projections"][1]) and not {"blend", "f1f2"} & set(_sb["projections"][0])
      and "bank-draw" in _sb["bank"][1] and "bank-draw" not in _sb["bank"][0] and "own-va" in _sb["ownership"][0]
      and all(_cbi[k]["closed"]["how"] in ("kept", "adopted") and _cbi[k]["tone"] == "" for k in ("blend", "f1f2", "bank-draw")), _sb)
# per-tier reads on the tier cards (the owner via the hub, 2026-12-09): size from the relative gap, consistency from the nights
check("tier size: under 2% level, 2-5% slightly, 5-10% clearly, 10%+ much",
      [C.tier_size(1.0, x) for x in (1.019, 1.02, 1.049, 1.05, 1.099, 1.10, 2.0)] == ["level", "slightly", "slightly", "clearly", "clearly", "much", "much"])
_n = lambda us, gj, rw: {"US": us, "GJ": gj, "RW": rw}
_r = C.tier_read([_n(5.0, 4.85, 5.4)] * 10)
check("tier read: the order with sizes, consistent when it holds every night",
      _r["words"] == "Gajewski slightly better than us, both clearly better than RotoWire" and _r["consistency"] == "consistent" and _r["held"] == 10, _r)
_r = C.tier_read([_n(5.0, 5.1, 6.0)] * 7 + [_n(5.0, 4.0, 6.0)] * 6)
check("tier read: holds on 6 of 13 (under 60%) but 6 of the last 6 -> emerging over the last 6 nights",
      _r["words"] == "Gajewski clearly better than us, both much better than RotoWire" and (_r["held"], _r["last_held"]) == (6, 6)
      and _r["consistency"] == "emerging over the last 6 nights", _r)
_r = C.tier_read([_n(5.0, 4.0, 6.0)] * 6 + [_n(5.0, 5.1, 6.0)] * 7)
check("tier read: holds early only (6 of 13, 0 of the last 6) -> mixed", _r["consistency"] == "mixed", _r)
_r = C.tier_read([_n(4.0, 5.0, 6.0)] * 9 + [_n(5.2, 5.0, 6.0)] * 4)
check("tier read: ours first; 9 of 13 overall but 2 of the last 6 -> not consistent (needs half the last 6)",
      _r["words"].startswith("ours ") and (_r["held"], _r["last_held"]) == (9, 2) and _r["consistency"] == "mixed", _r)
_r = C.tier_read([_n(4.0, 5.0, 5.02)] * 5)
check("tier read: a level pair at the bottom", _r["words"] == "ours much better than Gajewski and RotoWire, who are level" and _r["pairs"] == [("US", "GJ"), ("US", "RW")], _r)
check("tier read: all three level, no order and no consistency word",
      C.tier_read([_n(5.0, 5.05, 4.98)] * 5)["words"] == "all three level" and "consistency" not in C.tier_read([_n(5.0, 5.05, 4.98)] * 5))
_st = C.tier_status([dict(C.tier_read([_n(5.0, 4.85, 5.4)] * 10), tier="T1")], "%.2f")[0]
check("tier status: plain tier names, no code", _st == "Lower miss is better. Tier 1: Gajewski slightly better than us, both clearly better than RotoWire; consistent."
      and not CODES.search(_st), _st)
# item 8 (2026-12-09): a night graded here before the mirror's misses catch up says so, instead of silently showing the night before
_ml = C.finish(C.own_miss_log({"date": "2026-12-07", "slate": "1", "misses": [{"name": "A", "team": "X", "miss": 5.0, "primary": "other"}]}, "2026-12-08"))
check("misses card: a lag behind the graded ownership is named, with when it updates",
      _ml["lag"] == "2026-12-08" and "Dec 8 is graded; its misses arrive with the next mirror grade run" in C.plain(_ml)["status"]
      and C.own_miss_log({"date": "2026-12-08", "slate": "1", "misses": []}, "2026-12-08")["lag"] is None)
# the field construction card (2026-12-09): the simulated field alone, the bank and the kept lineups apart
_fc_ = next(c for _, c in _cards if c["id"] == "field-construction")
check("construction: sim field only in the marks; bank and kept lineups in Details, not pooled",
      set(_fc_.get("sides") or {}) >= {"sim", "bank", "cut"} and any(d[0].startswith("Bank") for d in _fc_["details"])
      and "Our bank and kept lineups are in the details" in _fc_["status"], _fc_.get("sides"))
_bd = next(c for _, c in _cards if c["id"] == "bank-draw")
check("bank draw: each mark names the draw that built that night's bank; per-draw means in Details",
      all(m.get("draw") in ("Draw the 1", "Autopilot v1", "Autopilot v2") for m in _bd["marks"])
      and [m["draw"] for m in _bd["marks"] if m["date"] <= "2026-12-01"] == ["Draw the 1"] * sum(1 for m in _bd["marks"] if m["date"] <= "2026-12-01")
      and "Autopilot v2" in dict(_bd["details"])["By draw"], [m.get("draw") for m in _bd["marks"]])
check("field section's to-build note in plain words", _doc["cards"]["sections"][2]["to_build"][0].startswith("Still to build (not a test): simulate one shared field"))
check("plain: rule-5 tags in words", (C.tag_words("PROVEN"), C.tag_words("DIRECTIONAL"), C.tag_words("NOISE"), C.tag_words(None)) ==
      ("proven", "likely real but not proven", "no clear difference yet", "too few nights to tell"))
_s = C.finish({"id": "own-top3", "kind": "scoreboard", "marks": [{"date": d, "m": m, "g": None, "v": v} for d, m, v in
              (("2026-11-29", "+", 60.0), ("2026-11-30", "+", 60.0), ("2026-12-01", "+", 60.0), ("2026-12-04", "-", 40.0), ("2026-12-05", "-", 40.0), ("2026-12-06", "-", 40.0))]})
_p = C.plain(_s, "2026-12-06")
check("plain: a scoreboard names the period in dates, the unit, the direction and worse in colour",
      _p["status"].startswith("We had 40% since Dec 3 (was 60%, Nov 28 to Dec 2): worse") and _p["tone"] == "worse", _p)

# the mark colours (the owner via the hub, 2026-12-09): green (▲, "+") = a good night for what we want, red (▼, "-") = a bad
# one, whichever way the number moves. GOOD: each scoreboard's good direction in words, checked against its values.
GOOD = {"field-bar-cash": ("near", 1.5), "field-bar-top10": ("near", 1.5), "field-construction": ("near", 10.0), "proj-team-totals": "low", "own-chalk": "low", "own-top3": "high", "bank-cover": "high", "cut-pool": "high",
        "fill-vs-random": "high", "own-top8": "low"}
_wrong = []
for _sid, _c in _cards:
    for _m in _c.get("marks") or []:
        _g = _m.get("g")
        if isinstance(GOOD.get(_c["id"]), tuple):
            if (_m["m"] == "+") != (abs(_m["v"]) < GOOD[_c["id"]][1]):
                _wrong.append((_c["id"], _m["date"], _m["m"], _m["v"]))
            continue
        if _m["m"] == "+" and _g is not None and not _g > 0 or _m["m"] == "-" and _g is not None and not _g < 0:
            _wrong.append((_c["id"], _m["date"], _m["m"], _g))
    if GOOD.get(_c["id"]) in ("low", "high"):
        _vs = sorted(m["v"] for m in _c["marks"] if m.get("v") is not None)
        _med = St.median(_vs)
        for _m in _c["marks"]:
            good = _m["v"] < _med if GOOD[_c["id"]] == "low" else _m["v"] > _med
            if _m["m"] == "+" and not good or _m["m"] == "-" and good:
                _wrong.append((_c["id"], _m["date"], _m["m"], _m["v"], _med))
# the lock card grades us against the sources (2026-12-09): ▲ more measures won than lost, ▼ more lost, from the stored rates
for _m in next(c for _, c in _cards if c["id"] == "proj-lock")["marks"]:
    _w, _l = C.lock_mark(_m["rates"])[1:]
    if _m["m"] != ("+" if _w > _l else "-" if _l > _w else "0") or (_w, _l) != (_m["wins"], _m["losses"]):
        _wrong.append(("proj-lock", _m["date"], _m["m"], _w, _l))
check("marks: every card's green / red follows its good direction (a lower error is green; the lock card: ours lowest is green)", not _wrong, _wrong[:5])

check("a review already read in versions.csv (the flagship P+D re-gate, 12-09) is a Tracker row, not a decision due",
      not any(a["id"] == "flagship_pd_regate" for a in _doc["decisions"])
      and any(a["id"] == "flagship_pd_regate" and a["status"] != "AWAITING OPERATOR" and not a.get("review_date") for a in _doc["tracker"]["arms"]))
import dk_results as _R  # noqa: E402
check("research headings with a code get a plain name, the code in brackets (and the full heading in the note)",
      _R.research_title("Teammate zero-sum in the sim vs PREVIOUS (from 2026-12-04; F8, the operator)") == "Teammates sharing points in the sim (F8)"
      and not any(_re.search(r"\(.*\b(F6|T3|F8)\b.*,", r["title"]) for r in _doc["research"])
      and all(r["note"].startswith("Full heading: ") for r in _doc["research"] if _re.search(r"\((F6|T3|F8)\)$", r["title"])))

# T3 redefined (2026-12-10): the flagship target's gamma is 1.15 from 12-10, 1.25 before; mains have none
check("own_gamma: flagship 1.25 before 2026-12-10, 1.15 from it; mains none",
      C.own_gamma("flagship", "2026-12-09") == 1.25 and C.own_gamma("flagship", "2026-12-10") == 1.15 and C.own_gamma("main", "2026-12-10") is None)
_fl10 = [{"date": "2026-12-10", "draft_group": "1", "contest_id": "c", "dk_id": str(i), "p": 40.0 - i, "a": 40.0 - i, "n": 500, "type": "flagship",
          "contest": "CBB $3K Pull Up Jumper"} for i in range(40)]
_ft10 = C.own_target({r["dk_id"]: r["p"] for r in _fl10}, 1.15)
_fs10 = sum(r["p"] for r in sorted(_fl10, key=lambda r: -r["p"])[:8]) - sum(sorted(_ft10.values(), reverse=True)[:8])
_ft25 = C.own_target({r["dk_id"]: r["p"] for r in _fl10}, 1.25)
_fs25 = sum(r["p"] for r in sorted(_fl10, key=lambda r: -r["p"])[:8]) - sum(sorted(_ft25.values(), reverse=True)[:8])
_fc10 = {c["id"]: c for c in C.own_scoreboards(_fl10, today="2026-12-10")}["own-top8"]
check("top-8 concentration: a flagship night from 2026-12-10 is graded against the 1.15 target",
      _fc10["table"]["rows"][1][:3] == ["Flagship", "1", "%+.1f" % _fs10] and abs(_fs10 - _fs25) > 0.05, _fc10["table"])
print("\n%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
