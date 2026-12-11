"""The scorecard and the arm versions (scripts/dk_scorecard.py, scripts/dk_arms.py): python3 tests/dk_scorecard.py

arm_versions.json: every listed versions.csv row exists, each arm's versions run in date order, and the mid-day switch
(the ownership correction from 157026 on 2026-11-24) lands on the right slate. Made-up rows: the paired three-way MAE
(each column on the rows that logged it, live minus it on those rows), a PREVIOUS column equal to live counts as not
logged, the ruler backfill, the chalk band for ownership; made-up slates: the settling count and the same-night-pair
check (MISSING named), and the night record's new columns."""
import csv, os, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import cbb_daily  # noqa: E402
import dk_arms as A  # noqa: E402
import dk_scorecard as SC  # noqa: E402
import tempfile  # noqa: E402


ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


# 1. arm_versions.json against versions.csv
arms = A.load()
vrows = list(csv.DictReader(open(os.path.join(SC.E.DK, "versions.csv"), newline="", encoding="utf-8")))
keys = {"%s | %s | %s" % (r["date"], r["component"], r["change"][:40]) for r in vrows}
missing = [x for h in arms.values() for v in h for x in v["rows"] if x not in keys]
check("every arm version's versions.csv rows exist", not missing, missing[:3])
check("the arms are the six tags", tuple(arms) == A.ARMS)
check("each arm's versions in date order, unique tags",
      all([v["from"] for v in h] == sorted(v["from"] for v in h) for h in arms.values())
      and len({v["tag"] for h in arms.values() for v in h}) == sum(len(h) for h in arms.values()))
check("ownership: the lock's field on 157024, the correction from 157026",
      A.version("ownership", "2026-11-24", "157024", arms)[0]["tag"] == "own-2026-11-23"
      and A.version("ownership", "2026-11-24", "157026", arms)[0]["tag"] == "own-2026-11-24"
      and A.version("ownership", "2026-11-25", "157293", arms)[1]["tag"] == "own-2026-11-23")
t = A.tags("2026-11-25", "157295", arms)
check("tags for a night record row", t["ver_projection"] == "proj-2026-11-25" and set(t) == {"ver_" + a for a in A.ARMS}, t)
check("before the first version: none", A.version("cut", "2026-11-01", "1", arms) == (None, None))

# 2. the paired three-way
rows = [{"a": 10, "l": 12, "p": 11, "r": None}, {"a": 20, "l": 15, "p": 15.0, "r": 22}, {"a": 30, "l": 30, "p": None, "r": 27}]
x = SC.three_way(rows, lambda r: r["a"], lambda r: r["l"], lambda r: r["p"], lambda r: r["r"])
check("live MAE on every row", abs(x["live"] - (2 + 5 + 0) / 3) < 1e-9 and x["n"] == 3, x)
check("previous on its rows, live minus it on the same rows", abs(x["prev"] - (1 + 5) / 2) < 1e-9 and abs(x["d_prev"] - ((2 + 5) / 2 - 3)) < 1e-9, x)
check("ruler on its rows", abs(x["ruler"] - (2 + 3) / 2) < 1e-9 and abs(x["d_ruler"] - ((5 + 0) / 2 - 2.5)) < 1e-9, x)
check("previous equal to live: not logged", not SC.logged([{"min_old": "20", "min_proj": "20"}], "min_old", "min_proj")
      and SC.logged([{"min_old": "20", "min_proj": "21"}], "min_old", "min_proj"))
check("ruler backfill: the live column on 157021, n/a on 156660 without a ruler column",
      SC.ruler_col([{"ruler_min": ""}], "157021", "ruler_min", "min_proj")({"min_proj": "31"}) == 31.0
      and SC.ruler_col([{"ruler_min": ""}], "156660", "ruler_min", "min_proj")({"min_proj": "31"}) is None
      and SC.ruler_col([{"ruler_min": "29"}], "157300", "ruler_min", "min_proj")({"ruler_min": "29"}) == 29.0)

# 3. ownership: the chalk band per column, the ruler joined from the record
own = [{"draft_group": "157300", "dk_id": "1", "p": 30.0, "raw": 25.0, "a": 40.0},
       {"draft_group": "157300", "dk_id": "2", "p": 5.0, "raw": 16.0, "a": 6.0},
       {"draft_group": "157300", "dk_id": "3", "p": 2.0, "raw": 2.0, "a": 1.0}]
rec = [{"dk_id": "1", "own_ruler": "35"}, {"dk_id": "2", "own_ruler": "4"}, {"dk_id": "3", "own_ruler": ""}]
o = SC.ownership_arm("157300", rec, own)
check("ownership live: band by max(actual, live)", o["n"] == 1 and o["live"] == 10.0 and o["live_off"] == 1.0, o)
check("ownership previous: band by max(actual, live, raw), live minus raw on it",
      abs(o["prev"] - (15 + 10) / 2) < 1e-9 and abs(o["d_prev"] - ((10 + 1) / 2 - 12.5)) < 1e-9 and o["prev_off"] == 1.0, o)
check("ownership ruler: from the record's own_ruler", o["ruler"] == 5.0 and o["d_ruler"] == 5.0, o)

# 4. settling and the same-night-pair check on made-up slates (a change on 2026-12-01)
fake = {"projection": [{"tag": "p-old", "from": "2026-11-16", "rows": []}, {"tag": "p-new", "from": "2026-12-01", "rows": []}],
        "ownership": [{"tag": "o", "from": "2026-11-16", "rows": []}], "field": [{"tag": "f", "from": "2026-11-16", "rows": []}],
        "cut": [{"tag": "c", "from": "2026-11-16", "rows": []}], "fill": [{"tag": "fi", "from": "2026-11-16", "rows": []}],
        "late_swap": [{"tag": "s", "from": "2026-11-16", "rows": []}]}
arm = lambda prev: {"live": 7.0, "prev": prev, "ruler": 7.5, "d_prev": None if prev is None else 7.0 - prev, "d_ruler": -0.5, "n": 40}
sl = [{"slate": "2026-11-%02d_1" % d, "date": "2026-11-%02d" % d, "group": "1", "arms": {"minutes": arm(None)}} for d in (28, 29, 30)]
sl += [{"slate": "2026-12-01_1", "date": "2026-12-01", "group": "1", "arms": {"minutes": arm(6.5)}},
       {"slate": "2026-12-02_1", "date": "2026-12-02", "group": "1", "arms": {"minutes": arm(None)}}]
ls = SC.lines(sl, fake, today="2026-12-03")
row = next(l for l in ls if l.startswith("| minutes |") and "last 5" in l)
check("settling: 2 of 7 under the new version", "p-new (2026-12-01)" in row and "settling 2 of 7" in row, row)
chk = next(l for l in ls if l.startswith("- minutes:"))
check("pair check names the slate without PREVIOUS", "1 of 2" in chk and "MISSING on 2026-12-02_1" in chk, chk)
check("pair check: an arm never changed has nothing to pair", not any(l.startswith("- field:") for l in ls))
real = SC.lines(SC.collect(), arms, today="2026-11-25")
check("pair check: a changed arm with no PREVIOUS column says so",
      any(l.startswith("- field:") and "no PREVIOUS column" in l for l in real), [l for l in real if l.startswith("- field")])
check("paired diff with SE and slate count", "+0.50 (1)" in row and "-0.50 ± 0.00 (5)" in row, row)
check("results read over 20+ nights only", any("20+ nights only" in l for l in ls))

# 5. the night record carries the ruler and the version tags
check("night record columns", all(c in cbb_daily.DK_COLS for c in ("ruler_min", "ruler_fp", "ruler_fp_gate", "own_ruler", "ver_projection", "ver_late_swap")))

check("the night record logs gp (games played at lock); the games-played split is retired (2026-12-03)",
      "gp" in cbb_daily.DK_COLS and not any("games played at lock" in x for x in SC.lines()))
_doc = {"sources": {"gajewski": {"slates": [
    {"slate": "2026-11-27_157547", "status": "graded", "rows": 200,
     "rot_min": {"ours": 8.0, "source": 7.0, "ruler": 8.5, "n": 60}, "stars_pts": {"ours": 9.0, "source": 9.5, "ruler": 9.2, "n": 20},
     "rot_pts": {"ours": 7.5, "source": 7.4, "ruler": 7.9, "n": 60}, "spearman": {"ours": 0.31, "source": 0.39, "n": 120},
     "disagree": {"below $7k": {"n": 10, "source_closer": 0.6, "mae_ours_minus_source": 0.5}, "$7k+": {"n": 0}},
     "min_disagree": {"below $7k": {"n": 5, "source_closer": 3, "ours_closer": 2, "mae_ours_minus_source": 1.0}, "$7k+": {"n": 0}},
     "ppm": {"below $7k": {"n": 40, "mae_ours": 0.25, "mae_source": 0.27, "bias_ours": -0.05, "bias_source": -0.02}, "$7k+": {"n": 0}}},
    {"slate": "2026-11-28_157555", "status": "not final"}]},
    "rotowire": {"slates": [{"slate": "2026-11-27_157545", "status": "not final",
                 "coverage": {"ours_matched": 175, "lock_players": 305, "teams_covered": 19, "teams": 20, "teams_missing": ["STMRY"]}}]}}}
_sl = SC.source_lines(_doc)
check("the shadow source section: aggregates, the not-final slate, the blend trigger",
      any("Gajewski (shadow): 1 graded slate; not final yet: 2026-11-28_157555" in x for x in _sl)
      and any("-1.00" in x and "1 of 1" in x for x in _sl) and any("due at 10 graded slates (now 1)" in x for x in _sl)
      and any("the source closer on 3, ours on 2" in x for x in _sl) and any("ours MAE 0.250" in x for x in _sl) and any("hybrid" in x for x in _sl)
      and any("RotoWire (shadow): 0 graded slates" in x for x in _sl) and any("ours with a source row 175 of 305, teams 19 of 20" in x for x in _sl))
# fill arm on a main-only night (2026-11-28): small fees, no flagship; the gap also reads as % of the night's fees
import tempfile  # noqa: E402
with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, newline="") as f:
    w = csv.DictWriter(f, fieldnames=["date", "draft_group", "subset", "fees", "avg_dollars", "entered_dollars", "beat_entered"])
    w.writeheader()
    w.writerow({"date": "2026-12-01", "draft_group": "999001", "subset": "bank", "fees": "20.0", "avg_dollars": "15.0",
                "entered_dollars": "18.0", "beat_entered": "0.3"})
    w.writerow({"date": "2026-12-02", "draft_group": "999002", "subset": "bank", "fees": "0", "avg_dollars": "0",
                "entered_dollars": "0", "beat_entered": "0.5"})
_fe, SC.E.FILL_EVAL = SC.E.FILL_EVAL, f.name
fa = SC.fill_arm()
SC.E.FILL_EVAL = _fe
os.unlink(f.name)
check("fill arm: gap as % of fees on a main-only night, none (no division) on a zero-fee night",
      abs(fa["999001"]["fee"] - 15.0) < 1e-9 and fa["999002"]["fee"] is None and abs(fa["999001"]["dollars"] - 3.0) < 1e-9, fa)
cell = SC.window_cells("fill", [{"arms": {"fill": fa["999001"]}}, {"arms": {"fill": fa["999002"]}}])[0]
check("fill cell reads with the % of fees", "% of fees" in cell and "+15 (1)" in cell, cell)

# fill proposal 1 (2026-11-28): entered minus fill_prev per contest type; the main review trigger; the 11-27 gate
_ev = [dict(date="2026-11-29", draft_group="999101", contest_id="1", contest="CBB $15 Pull Up Jumper", entries="300", who="mine", dollars_back="30", fees="30"),
       dict(date="2026-11-29", draft_group="999101", contest_id="1", contest="CBB $15 Pull Up Jumper", entries="300", who="fill_prev", dollars_back="10", fees="30"),
       dict(date="2026-11-29", draft_group="999101", contest_id="2", contest="CBB $1 And-One", entries="2000", who="mine", dollars_back="5", fees="20"),
       dict(date="2026-11-29", draft_group="999101", contest_id="2", contest="CBB $1 And-One", entries="2000", who="fill_prev", dollars_back="8", fees="20"),
       dict(date="2026-11-20", draft_group="999100", contest_id="3", contest="CBB $1 And-One", entries="2000", who="fill_prev", dollars_back="8", fees="20")]
_ev += [dict(date="2026-11-29", draft_group="999101", contest_id="4", contest="CBB $10 King of the Bracket Qualifier", entries="20", who="mine", dollars_back="0", fees="10"),
        dict(date="2026-11-29", draft_group="999101", contest_id="4", contest="CBB $10 King of the Bracket Qualifier", entries="20", who="fill_prev", dollars_back="0", fees="10")]
_fl = SC.fill_type_lines(_ev, gate={}, standings_in=False)   # {}: no verdict (gate=None reads the live fill_p1_gate.json)
check("fill by type: the qualifier tier reads PAUSED (operator, 2026-12-01); its QUAL_CHALK review is retired", any("qualifier (PROVISIONAL)" in x and "PAUSED (operator, 2026-12-01)" in x and "QUAL_CHALK" not in x for x in _fl), _fl)
check("fill by type: flagship +20 ahead 1, main -3 ahead 0 with the 10-slate review count; gate pending without standings",
      any("flagship (PROVEN): +20.00 (1), ahead 1" in x for x in _fl) and any("main (PROVISIONAL): -3.00 (1), ahead 0" in x and "(now 1)" in x for x in _fl)
      and any("pending (11-27's flagship standings" in x for x in _fl), _fl)
_fl2 = SC.fill_type_lines(_ev, gate={"status": "fails", "note": "+20 vs 2xSE 30"}, standings_in=True)
check("fill gate: a failed 11-27 gate says revert", any("FAILS – revert the flagship tier (+20 vs 2xSE 30)" in x for x in _fl2), _fl2)
# Quick lineup hand builds (2026-11-29): when a contest has page_pick (the entries less the hand builds), the fill arm
# compares page_pick with fill_prev scaled to its lineup count, not the entries with the hand build in them
_evh = [dict(date="2026-11-29", draft_group="999102", contest_id="5", contest="CBB $1 And-One", entries="2000", who="mine", dollars_back="100", fees="20", lineups="20"),
        dict(date="2026-11-29", draft_group="999102", contest_id="5", contest="CBB $1 And-One", entries="2000", who="page_pick", dollars_back="9", fees="19", lineups="19"),
        dict(date="2026-11-29", draft_group="999102", contest_id="5", contest="CBB $1 And-One", entries="2000", who="fill_prev", dollars_back="10", fees="20", lineups="20"),
        dict(date="2026-11-29", draft_group="999102", contest_id="5", contest="CBB $1 And-One", entries="2000", who="hand_entries", dollars_back="91", fees="1", lineups="1")]
_flh = SC.fill_type_lines(_evh, gate={}, standings_in=False)
check("fill by type: a hand build is left out (page_pick vs fill_prev scaled 19/20: 9 - 9.5 = -0.50)", any("main (PROVISIONAL): -0.50 (1), ahead 0" in x for x in _flh), _flh)
# per-night caps beside the main tier (2026-11-29): off-default nights marked
_flc = SC.fill_type_lines(_ev + _evh, gate={}, standings_in=False, caps={"2026-11-29_999101": {"maxExpo": 60, "minUnique": 2, "maxCore": 30},
                                                                         "2026-11-29_999102": {"maxExpo": 60, "minUnique": 3, "maxCore": 15}})
check("fill by type: per-night main rows with the pick's caps, off-default marked",
      any("2026-11-29_999101: main -3.00 $ · caps 60/2/30 (off default: minUnique, maxCore)" in x for x in _flc)
      and any("2026-11-29_999102: main -0.50 $ · caps 60/3/15" in x and "off default" not in x for x in _flc), _flc)
# the bank (batch item 2, 2026-11-28): the line reads n/a with the 10-build review count before any graded build
_bl = SC.bank_lines([])
check("bank line: live bank minus the Draw-the-9 replay, PROVISIONAL with the 10-build review", any("live bank − Draw-the-9 replay" in x and "review at 10 builds" in x for x in _bl), _bl)
# batch item 5 (2026-11-28): the late-swap arm is off the scorecard; the over-trust gauge reads ours vs the field
check("scorecard: no late-swap arm row", "late swap" not in SC.ARM_OF and not any(l.startswith("| late swap") for l in SC.lines(sl, fake, today="2026-12-03")))
_ot = SC.over_trust_lines([{"slate": "2026-12-01_1", "ours": -8.0, "field": -1.0, "d": -7.0, "n": 20},
                           {"slate": "2026-12-02_2", "ours": -6.0, "field": -2.0, "d": -4.0, "n": 10}])
check("over-trust gauge: ours, field and ours minus field, rolling and last night",
      any("ours -7.0 ± 1.0 (2), field -1.5 ± 0.5 (2), ours − field -5.5 ± 1.5 (2)" in x for x in _ot) and any("last night (2026-12-02_2, 10 entries): ours -6.0, field -2.0" in x for x in _ot), _ot)
# the source blend (2026-11-28): counted only where the build says it was loaded; the 7-slate review
_bd = {"slates": [{"slate": "2026-11-28_1", "status": "graded", "all": {"n": 30, "mae_us": 8.0, "mae_blend": 7.5, "bias_us": 2.0, "bias_blend": 1.0},
                   "by_group": {"G1": {"n": 9, "mae_us": 7.0, "mae_blend": 6.9, "bias_us": 1.0, "bias_blend": 1.0}}},
                  {"slate": "2026-11-29_2", "status": "graded", "all": {"n": 30, "mae_us": 8.0, "mae_blend": 9.0, "bias_us": 2.0, "bias_blend": 1.0}},
                  {"slate": "2026-11-30_3", "status": "not final"}]}
_bdl = SC.blend_lines(_bd, {"2026-11-28_1": True, "2026-11-29_2": False})
check("source blend: counts loaded nights only, flags the rest, 7-slate review",
      any("1 counted slate" in x for x in _bdl) and any("+0.50 (1); blend ahead on 1 of 1" in x for x in _bdl) and any("G1 +0.10 (1)" in x for x in _bdl)
      and any("2026-11-29_2 sources not loaded" in x for x in _bdl) and any("2026-11-30_3 no saved build (sources not loaded)" in x for x in _bdl)
      and any("review at 7 counted slates (now 1)" in x for x in _bdl), _bdl)
_bd7 = {"slates": [{"slate": "2026-12-%02d_%d" % (i, i), "status": "graded", "all": {"n": 30, "mae_us": 8.0, "mae_blend": 7.5 if i % 4 else 8.5,
                    "bias_us": 0.0, "bias_blend": 0.0}} for i in range(1, 9)]}
_bdl7 = SC.blend_lines(_bd7, {x["slate"]: True for x in _bd7["slates"]})
check("source blend: ADOPTED 2026-12-08 (Jon override of the freeze); monitoring on the last 7 counted slates",
      "ADOPTED 2026-12-08, Jon override of the 12-07 freeze" in _bdl7[0] and "PROVISIONAL" not in _bdl7[0]
      and any("monitoring, last 7 counted slates: blend ahead on 5 of 7" in x for x in _bdl7) and not any("DUE NOW" in x for x in _bdl7), _bdl7)
_ov = SC.own_va_lines({"n": 2, "review_at": 10, "status": "settling (2 of 10)", "va_vs_v0": {"gain": 1.2, "se": 0.5, "better": 2, "n": 2},
                       "conc": {"V0": 50.0, "VA": 40.0}, "fallback_nights": [{"slate": "157999", "why": "no Gajewski file", "page": "V0"}]},
                      {"fitted_at": "2026-12-01T06:00:00Z", "slates": ["a", "b"], "c0": -34.1, "b": {"chalk_team": -0.85, "val_gj": 8.74}}, None)
check("own VA: header counts toward the 10-slate review", _ov[0].startswith("Ownership VA (PROVISIONAL from 2026-12-01; Gajewski slates with real ownership: 2 of 10"), _ov[0])
check("own VA: coefficients, VA vs V0 with the top-8 miss, the V0 nights listed", "val_gj +8.740" in _ov[1] and "better on 2 of 2" in _ov[2] and "V0 +50.0, VA +40.0" in _ov[2] and "157999 (no Gajewski file" in _ov[3], _ov)
check("own VA: nothing yet -> no lines", SC.own_va_lines(None) == [])
_om = SC.own_misses_lines({"status": "ok", "slates": 3, "recency": False, "date": "2026-12-02", "slate": "157583",
                           "misses": [{"name": "A B", "team": "ND", "miss": -25.4, "primary": "other", "all_tags": "other"},
                                      {"name": "C D", "team": "OKST", "miss": 20.7, "primary": "late out / replacement", "all_tags": "late out / replacement|Vegas total"}],
                           "primary_counts": {"late out / replacement": 1, "chalk team": 0, "other": 1}})
check("own misses: header, one line per miss with tags, primary counts (zeros dropped), recency flag",
      len(_om) == 4 and "157583" in _om[0] and _om[2] == "- C D (OKST) +20.7: late out / replacement, Vegas total"
      and "late out / replacement 1, other 1." in _om[3].replace(" (recency off: no mirror history)", "") and "chalk team" not in _om[3] and "recency off" in _om[3], _om)
check("own misses: nothing -> no lines", SC.own_misses_lines(None) == [] and SC.own_misses_lines({"status": "no graded slates", "slates": 0}) == [])
_m = {"n": 4, "mean": 0.2, "se": 0.1, "pos": 3, "neg": 1}
_mx = SC.mixture_lines({"status": "ok", "slates": 4, "latest": "2026-12-02_157583",
                        "summary": {"verdict": "pre-decision (4 of 10 source slates)", "d_rho_tier": "NOISE", "d_rho": _m, "d_spread": _m, "d_gap": _m, "d_net": _m, "d_pct": _m}})
check("mixture: one aggregate line, pre-decision, rho with its tier", len(_mx) == 1 and "4 source slates" in _mx[0] and "pre-decision" in _mx[0]
      and "quintile ρ +0.200 ± 0.100 (3 up, 1 down) [NOISE]" in _mx[0], _mx)
_mw = SC.mixture_lines({"status": "ok", "slates": 4, "latest": "x", "summary": {"verdict": "pre-decision", "d_rho_tier": "NOISE", "d_rho": _m, "d_spread": _m, "d_gap": _m, "d_net": _m, "d_pct": _m},
                        "summary_w": {"verdict": "pre-decision", "d_rho_tier": "NOISE", "d_rho": _m, "d_spread": _m, "d_gap": _m, "d_net": _m, "d_pct": _m},
                        "w_vs_eq": {"verdict": "pre-decision", "d_rho_tier": "NOISE", "d_rho": _m, "d_spread": _m, "d_gap": _m, "d_net": _m, "d_pct": _m},
                        "rw_cover": {"mean": 0.5784, "min": 0.2693, "slates": 2, "by_slate": {"a": 0.2693, "b": 0.8875}}})
check("mixture: weighted vs live, weighted vs equal, RW coverage lines", len(_mw) == 4 and "Weighted (ours 0.30" in _mw[1] and "read, not gated" in _mw[2]
      and "mean 58%, lowest 27%, over 2 slates (a 27%, b 89%)" in _mw[3], _mw)
check("mixture: nothing -> no lines; no sources -> status", SC.mixture_lines(None) == [] and "no sources" in SC.mixture_lines({"status": "no sources", "slates": 0})[0])
_tp = SC.own_va_lines({"n": 1, "review_at": 10, "status": "settling (1 of 10)", "total_vs_prev": {"gain": 0.2, "se": None, "better": 1, "n": 1, "review_at": 7}})
check("own VA: the game total term vs PREVIOUS line", any("Game total term" in x and "better on 1 of 1; review at 7" in x for x in _tp), _tp)

# strengths recipe section (amendment 2026-12-01)
_mk = lambda b, s1: {"n": 10, "US": {"pts": 7.0, "bias": 0.5, "min": 5.0, "ppm": 0.25}, "BLEND": {"pts": b, "bias": 1.0, "min": None, "ppm": None},
                     "S1": {"pts": s1, "bias": 0.4, "min": 4.5, "ppm": 0.24}, "S2": {"pts": s1, "bias": 0.4, "min": 4.5, "ppm": 0.24},
                     "MEAN_PPM": {"pts": 6.5, "bias": 0.8, "min": 4.6, "ppm": 0.24}, "MEDIAN_PPM": {"pts": 6.6, "bias": 0.8, "min": 4.6, "ppm": 0.24}}
_st = {"slates": [{"slate": "2026-11-27_157547", "strengths": {"all": {"all": _mk(6.8, 6.7), "groups": {}}, "rw": {"all": None, "groups": {}}}},
                  {"slate": "2026-11-28_157555", "strengths": {"all": {"all": _mk(6.6, 6.5), "groups": {}}, "rw": {"all": _mk(6.9, 7.0), "groups": {}}}}]}
_sl = SC.strengths_lines(_st)
check("strengths: counts only the blend's slates", "2 graded slates, 1 counted" in _sl[0], _sl[0])
check("strengths: S1 vs blend paired", any(l.startswith("| S1 | 6.50") and "+0.10" in l for l in _sl), _sl)
check("strengths: context table when earlier slates exist", any(l.startswith("Context, every graded source slate, all rows") for l in _sl))
check("strengths: nothing without strengths data", SC.strengths_lines({"slates": [{"slate": "x"}]}) == [])

# the Bank autopilot's step yield (2026-12-02): dk_eval ap_yield_rows on a made-up build, its scorecard section
import tempfile  # noqa: E402
import dk_eval as E  # noqa: E402
_td = tempfile.mkdtemp()
_keep = (E.DK, E.STANDINGS, E.standings, E.night_points)
E.DK, E.STANDINGS = _td, _td
with open(os.path.join(_td, "2026-12-02_9001.csv"), "w", newline="") as _f:
    _w = csv.writer(_f)
    _w.writerow(["dk_id", "actual_dk"])
    _w.writerows([[str(i), str(i * 10)] for i in range(1, 9)])
for _c in ("c1", "c2"):
    open(os.path.join(_td, "contest-standings-%s.csv" % _c), "w").close()
# a field of 200: 100 at 300, 100 at 0; lineup [1..8] scores 360 (1st: pct 100), [1] scores 10 (101st: pct 50)
E.standings = lambda path: ([{"points": 300.0}] * 100 + [{"points": 0.0}] * 100, None)
E.night_points = lambda rec, players: {r["dk_id"]: float(r["actual_dk"]) for r in rec}
_b = {"draft_group": 9001, "day": "2026-12-02", "pool": [list(range(1, 9)), [1], [2], [3]],
      "tags": [["AP base"], ["AP base", "AP game:A@B stack"], ["AP game:A@B stack"], ["hand"]], "final": [0, 1, 2], "portfolios": {"c1": [0]}}
_ev = [{"draft_group": "9001", "contest_id": "c1"}, {"draft_group": "9001", "contest_id": "c2"}, {"draft_group": "1", "contest_id": "c3"}]
try:
    _y = {r["step"]: r for r in E.ap_yield_rows({"9001": _b}, _ev)}
finally:
    E.DK, E.STANDINGS, E.standings, E.night_points = _keep
_base, _st = _y.get("AP base"), _y.get("AP game:A@B stack")
check("ap yield: one row per AP step, other tags left out", set(_y) == {"AP base", "AP game:A@B stack"}, sorted(_y))
check("ap yield: drawn / banked first / dups / kept / entered", _base and (_base["drawn"], _base["banked"], _base["dups"], _base["kept"], _base["entered"]) == (2, 2, 0, 2, 1) and
      (_st["drawn"], _st["banked"], _st["dups"], _st["kept"], _st["entered"]) == (2, 1, 1, 2, 0), [_base, _st])
check("ap yield: finish pct over the graded contests and the top-1% rate", _base["contests"] == 2 and _base["finish_pct"] == 75.0 and _base["top1"] == 0.5 and _st["kind"] == "game stack", _base)
_al = SC.autopilot_lines([dict(r, finish_pct=str(r["finish_pct"]), top1=str(r["top1"])) for r in _y.values()])
check("ap yield: scorecard section, per kind, review at 10 nights", _al[0].startswith("## Autopilot step yield") and "Review the step sizes at 10 nights (now 1)" in _al[2] and
      any(l.startswith("- base: 1 night · drew 2 · banked 2 · dups 0 · kept 2 · entered 1 · finish pct 75.0 (1) · top-1% 50.0%") for l in _al), _al)
# Autopilot v2's tags (2026-12-03): AP2 base / bust / shock graded per tag, listed before the previous Autopilot's kinds
_keep = (E.DK, E.STANDINGS, E.standings, E.night_points)
E.DK, E.STANDINGS = _td, _td
E.standings = lambda path: ([{"points": 300.0}] * 100 + [{"points": 0.0}] * 100, None)
E.night_points = lambda rec, players: {r["dk_id"]: float(r["actual_dk"]) for r in rec}
_b2 = dict(_b, tags=[["AP2 base"], ["AP2 bust"], ["AP2 shock"], ["AP2 base"]], final=[0, 1, 2, 3], portfolios={"c1": [0]})
try:
    _y2 = {r["step"]: r for r in E.ap_yield_rows({"9001": _b2}, _ev)}
finally:
    E.DK, E.STANDINGS, E.standings, E.night_points = _keep
check("ap yield v2: one row per AP2 tag, kinds v2 base / bust / shock", set(_y2) == {"AP2 base", "AP2 bust", "AP2 shock"} and
      (_y2["AP2 base"]["kind"], _y2["AP2 bust"]["kind"], _y2["AP2 shock"]["kind"]) == ("v2 base", "v2 bust", "v2 shock") and
      (_y2["AP2 base"]["drawn"], _y2["AP2 base"]["entered"], _y2["AP2 base"]["finish_pct"]) == (2, 1, 75.0), _y2)
_al2 = SC.autopilot_lines([dict(r, finish_pct=str(r["finish_pct"]), top1=str(r["top1"])) for r in list(_y.values()) + list(_y2.values())])
_kinds = [l.split(":")[0] for l in _al2 if l.startswith("- ") and " night" in l]
check("ap yield v2: the scorecard lists v2 base, bust, shock first", _kinds[:3] == ["- v2 base", "- v2 bust", "- v2 shock"], _kinds)
check("ap yield: no rows reads as none yet", SC.autopilot_lines([])[-2] == "- no graded autopilot build yet")

# the write-up cap's shadow (2026-12-03): dk_eval wu_group / wucap_slate on a made-up slate, its scorecard section
_PR = "no 5x game in his last 5 and projected under 20 minutes"
check("wucap: the band split (capped = pool rule out, kept = in; deep, under 3 games, outside 8-20 left out)",
      E.wu_group({"pool": "out", "why": _PR, "deep": False}, 12) == "capped" and E.wu_group({"pool": "in", "why": "x", "deep": False}, 8) == "kept" and
      E.wu_group({"pool": "out", "why": _PR, "deep": False}, 7.9) is None and E.wu_group({"pool": "in", "why": "x", "deep": False}, 20) is None and
      E.wu_group({"pool": "out", "why": "deep bench, no 5x", "deep": True}, 12) is None and
      E.wu_group({"pool": "out", "why": "under 3 games: projected under 8 minutes", "deep": False}, 12) is None and E.wu_group(None, 12) is None)
_rec = [{"dk_id": "1", "name": "A", "min_proj": "12", "actual_dk": "30", "own": "1"}, {"dk_id": "2", "name": "B", "min_proj": "15", "actual_dk": "10", "own": "3"},
        {"dk_id": "3", "name": "C", "min_proj": "10", "actual_dk": "26", "own": "5"}, {"dk_id": "4", "name": "D", "min_proj": "30", "actual_dk": "40", "own": "20"}]
_pool = {"1": {"pool": "out", "why": _PR, "deep": False}, "2": {"pool": "out", "why": _PR, "deep": False},
         "3": {"pool": "in", "why": "x", "deep": False}, "4": {"pool": "in", "why": "x", "deep": False}}
_bw = {"pool": [["1", "4"], ["3", "4"], ["4"], ["2"]], "final": [0, 1, 2], "portfolios": {"c1": [0, 2], "c2": [1, 2]}}
_ws = {r["group"]: r for r in E.wucap_slate(_rec, _pool, _bw, [[{"A", "D"}, {"C"}], [{"D"}]])}
_c, _k = _ws["capped"], _ws["kept"]
check("wucap: per group players, exposure from the entered lineups, own, 25+ rate, top-1% apps over every contest's top-1% lineups",
      (_c["players"], _c["exposure"], _c["exp_src"], _c["own_proj"], _c["hit25"], _c["rate25"], _c["top1_lineups"], _c["top1_apps"], _c["top1_rate"], _c["contests"]) ==
      (2, 0.125, "entered", 2.0, 1, 0.5, 3, 1, round(1 / 6, 4), 2) and (_k["players"], _k["exposure"], _k["hit25"], _k["top1_apps"], _k["top1_rate"]) == (1, 0.25, 1, 1, round(1 / 3, 4)), _ws)
_ws2 = {r["group"]: r for r in E.wucap_slate(_rec, _pool, None, [])}
check("wucap: no build -> exposure blank; no contests -> top-1% rate blank", _ws2["capped"]["exposure"] == "" and _ws2["capped"]["top1_rate"] == "", _ws2)
_wl = SC.wucap_lines([dict(r, date="2026-12-03", draft_group="9001") for r in _ws.values()])
check("wucap: scorecard section, last slate and pooled per group, re-read at 25 slates", _wl[0].startswith("## Write-up cap: capped vs kept") and "Re-read at 25 slates (now 1)" in _wl[2] and
      any(l.startswith("- capped, 2026-12-03 9001: 2 players · exposure 12.5% · own 2.0% · 25+ 50.0% (1) · top-1% 16.67% (1 apps in 3 lineups)") for l in _wl) and
      any(l == "- capped at or over kept on the 25+ rate: 0 of 1 slates; on the top-1% rate: 0 of 1" for l in _wl), _wl)
check("wucap: no rows reads as none yet", SC.wucap_lines([])[-2] == "- no graded slate with the write-ups at lock yet")

# the flagship P+D re-gate (2026-12-03): vapd_slate on made-up lineups, the node helper against dk_sim.js, the section
_rl = {"1": [["a", "b"], ["a", "b"], ["c", "d"], ["e", "f"]]}
_vr = E.vapd_slate(_rl, [["a", "b"]] * 4, [["a", "b"], ["a", "b"], ["c", "d"], ["d", "e"]], {"a": 50, "b": 30, "c": 10, "d": 10, "e": 0, "f": 0})
check("vapd: real 50% dup / redraw 100 / P+D 50; P+D closer on dup and top-10, ahead",
      _vr["real_dup"] == 50 and _vr["old_dup"] == 100 and _vr["new_dup"] == 50 and _vr["gain_dup"] == 50 and _vr["ahead"] == 1, _vr)
import json, subprocess as _sp
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
_pool = [[str(i), str(i + 1), str(i + 2)] for i in range(30)]
_own = {str(i): 100.0 * 3 / 32 for i in range(32)}
_o = json.loads(_sp.run(["node", os.path.join(ROOT, "scripts", "dk_vapd.js")], input=json.dumps({"field": _pool[:20], "pool": _pool, "own": _own}),
                        capture_output=True, text=True, check=True).stdout)
_pd = lambda P: json.loads(_sp.run(["node", "-e", "const S=require(process.argv[1]);process.stdout.write(JSON.stringify(S.vaFieldPD(JSON.parse(process.argv[2]),"
               "JSON.parse(process.argv[3]),JSON.parse(process.argv[4]),20,11)))", os.path.join(ROOT, "dk_sim.js"), json.dumps(_pool), json.dumps(_own),
               json.dumps(P)], capture_output=True, text=True, check=True).stdout)
check("vapd: dk_vapd.js NEW = DKSim.vaFieldPD at flagship's params (F6: r 0.00, q 0.14); OLD the redraw at the field's size",
      _o["new"] == _pd({"r": 0.00, "q": 0.14, "K": 5}) and _o["params"] == {"r": 0.00, "q": 0.14, "K": 5} and len(_o["old"]) == 20, _o["params"])
check("F6: dk_vapd.js PREV = DKSim.vaFieldPD at the previous flagship constants (r 0.10, q 0.06)",
      _o["prev"] == _pd({"r": 0.10, "q": 0.06, "K": 5}) and _o["prev_params"] == {"r": 0.10, "q": 0.06, "K": 5} and _o["prev"] != _o["new"], _o["prev_params"])
# F6 shadow: prev graded like new; prev_closer_dup when PREVIOUS is nearer real on dup
_v6 = E.vapd_slate(_rl, [["a", "b"]] * 4, [["a", "b"], ["a", "b"], ["c", "d"], ["d", "e"]], {"a": 50, "b": 30, "c": 10, "d": 10, "e": 0, "f": 0},
                   prev=[["a", "b"]] * 4)
check("F6: vapd_slate grades PREVIOUS (100% dup vs real 50, live 50): live closer", _v6["prev_dup"] == 100 and _v6["prev_closer_dup"] == 0 and
      "prev_dup" not in _vr, _v6)
_v6b = E.vapd_slate(_rl, [["a", "b"]] * 4, [["a", "b"]] * 4, {"a": 50}, prev=[["a", "b"], ["a", "b"], ["c", "d"], ["d", "e"]])
check("F6: PREVIOUS closer when it is", _v6b["prev_closer_dup"] == 1, _v6b)
_f6 = SC.f6_shadow_lines([dict(_v6b, date="2026-12-04", draft_group="9001")] * 7 + [dict(_v6, date="2026-12-05", draft_group="9002")] * 3, missing=[])
check("F6: scorecard, due at 10, PREVIOUS closer on 7 -> REVERT", "Review at 10 slates (now 10) — DUE NOW" in _f6[2] and
      "VERDICT: REVERT flagship to r 0.10, q 0.06" in _f6[-2], _f6)
_f6k = SC.f6_shadow_lines([dict(_v6b, date="2026-12-04", draft_group="9001")] * 6 + [dict(_v6, date="2026-12-05", draft_group="9002")] * 4, missing=[])
check("F6: PREVIOUS closer on 6 of 10 -> keep", "VERDICT: keep the refit" in _f6k[-2], _f6k[-2])
_f6r = SC.f6_shadow_lines([dict(_vr, date="2026-12-03", draft_group="9000")], missing=[("2026-12-04", "9003")])
check("F6: a flagship slate with real lineups and no shadow row is RED; pre-F6 rows not counted",
      any(l.startswith("- **RED** F6 shadow missing for 2026-12-04 9003") for l in _f6r) and "(now 0)" in _f6r[2], _f6r)
check("F6: none yet", SC.f6_shadow_lines([], missing=[])[-2] == "- no graded flagship slate from 2026-12-04 yet")
# F8: teammate zero-sum shadow; nights live (fill_shadow_zs) minus PREVIOUS (fill_shadow_nozs) in dollars, review at 10
import tempfile as _tf8
_r8 = lambda day, z, nz: [dict(date=day, draft_group="9100", contest_id="c1", who="fill_shadow_zs", dollars=z),
                          dict(date=day, draft_group="9100", contest_id="c1", who="fill_shadow_nozs", dollars=nz)]
_e8 = _tf8.mkdtemp()
_rows8 = sum([_r8("2026-12-%02d" % (5 + i), 0, 5) for i in range(7)] + [_r8("2026-12-%02d" % (12 + i), 5, 0) for i in range(3)], [])
_f8 = SC.f8_shadow_lines(_rows8, builds_dir=_e8, shadow_dir=_e8, standings_dir=_e8)
check("F8: PREVIOUS ahead on 7 of 10 nights -> REVERT", "- Verdict (teammate zero-sum): REVERT TO TEAMZS OFF" in _f8 and "- Nights: 10 of 10" in "\n".join(_f8), _f8)
_f8k = SC.f8_shadow_lines(sum([_r8("2026-12-%02d" % (5 + i), 0, 5) for i in range(4)] + [_r8("2026-12-%02d" % (12 + i), 5, 0) for i in range(6)], []),
                          builds_dir=_e8, shadow_dir=_e8, standings_dir=_e8)
check("F8: PREVIOUS ahead on 4 of 10 -> keep", "- Verdict (teammate zero-sum): KEEP" in _f8k, _f8k)
check("F8: rows before 2026-12-04 not counted; fewer than 10 -> not yet",
      "- Verdict (teammate zero-sum): NOT YET" in SC.f8_shadow_lines(_r8("2026-12-03", 0, 5) + _r8("2026-12-05", 0, 5), builds_dir=_e8, shadow_dir=_e8, standings_dir=_e8)
      and "- Nights: 1 of 10 (2026-12-05_9100)" in SC.f8_shadow_lines(_r8("2026-12-03", 0, 5) + _r8("2026-12-05", 0, 5), builds_dir=_e8, shadow_dir=_e8, standings_dir=_e8))
json.dump({"day": "2026-12-05", "draft_group": 9101, "cut": {"keep": 2000}, "portfolios": {"c9": [0]}}, open(os.path.join(_e8, "dk_bank_2026-12-05_9101.json"), "w"))
open(os.path.join(_e8, "contest-standings-c9.csv"), "w").write("x\n")
json.dump({"day": "2026-12-03", "draft_group": 9102, "cut": {"keep": 2000}, "portfolios": {"c9": [0]}}, open(os.path.join(_e8, "dk_bank_2026-12-03_9102.json"), "w"))
_f8r = SC.f8_shadow_lines([], builds_dir=_e8, shadow_dir=_e8, standings_dir=_e8)
check("F8: a build from 2026-12-04 with standings and no fill_shadow_nozs is RED; earlier builds are not",
      any(l.startswith("- **RED** teammate zero-sum shadow (fill_shadow_nozs) missing for 2026-12-05_9101") for l in _f8r) and not any("9102" in l for l in _f8r), _f8r)
json.dump({"fill_shadow_nozs": {"c9": [1]}}, open(os.path.join(_e8, "2026-12-05_9101.json"), "w"))
check("F8: no RED once the shadow is there", not any("RED" in l for l in SC.f8_shadow_lines([], builds_dir=_e8, shadow_dir=_e8, standings_dir=_e8)))
_vl = SC.vapd_lines([dict(_vr, date="2026-12-03", draft_group="9001")] * 5)
check("vapd: scorecard section, due at 5, the pre-set rule, verdict keep when ahead on most",
      _vl[0].startswith("## Field P+D flagship re-gate") and "Read at 5 slates (now 5) — DUE NOW" in _vl[2] and "behind on most" in _vl[2]
      and "VERDICT: keep P+D" in _vl[-2], _vl)
_vb = SC.vapd_lines([dict(_vr, date="2026-12-03", draft_group="9001", ahead=0)] * 3 + [dict(_vr, date="2026-12-04", draft_group="9002")] * 2)
check("vapd: behind on 3 of 5 -> REVERT", "REVERT flagship to the redraw" in _vb[-2], _vb[-2])
check("vapd: no rows reads as none yet", SC.vapd_lines([])[-2] == "- no graded flagship slate with the field pool at lock yet")

# the mains review's four arms (2026-12-03, caps off 12-04): a night counts only with all four; a graded build with no shadow,
# or a shadow without the caps-off arm, is RED
import json as _json  # noqa: E402
_r = lambda d, c, who, n, dol, fin, t1: {"date": d, "draft_group": "9", "contest_id": c, "type": "main", "who": who, "lineups": str(n),
                                         "dollars": str(dol), "finish_pct": str(fin), "top100": str(t1)}
_fr = [_r("2026-12-04", "1", "entered", 10, 30, 0.40, 0.2), _r("2026-12-04", "1", "fill_prev_off", 10, 10, 0.45, 0.1),
       _r("2026-12-04", "1", "fill_shadow_bf", 5, 20, 0.30, 0.4), _r("2026-12-04", "1", "fill_shadow_capsoff", 10, 25, 0.42, 0.3),
       _r("2026-12-07", "3", "entered", 10, 9, 0.5, 0), _r("2026-12-07", "3", "fill_prev_off", 10, 5, 0.5, 0),
       _r("2026-12-07", "3", "fill_shadow_bf", 10, 5, 0.5, 0),   # no caps off: not counted
       _r("2026-12-05", "2", "entered", 10, 0, 0.5, 0), _r("2026-12-05", "2", "fill_prev_off", 10, 5, 0.5, 0)]   # no bf: not counted
with tempfile.TemporaryDirectory() as _td:
    _bd, _sd, _st = [os.path.join(_td, x) for x in ("b", "s", "st")]
    [os.makedirs(x) for x in (_bd, _sd, _st)]
    _b = {"day": "2026-12-06", "draft_group": 7, "entries_n": {"55": 3}, "portfolios": {"55": [0, 1, 2]}, "cut_state": {"board": {"values": [1, 2]}}}
    _json.dump(_b, open(os.path.join(_bd, "dk_bank_2026-12-06_7.json"), "w"))
    open(os.path.join(_st, "contest-standings-55.csv"), "w").write("x")
    _fs = SC.fill_shadow_lines(_fr, log=[{"date": "2026-12-06", "draft_group": "7", "status": "failed", "why": "no night record"}],
                               builds_dir=_bd, shadow_dir=_sd, standings_dir=_st)
    _fs_ok = SC.fill_shadow_lines(_fr, log=[], builds_dir=_bd, shadow_dir=_bd, standings_dir=_sd)
    _json.dump({"fill_prev": {}, "fill_shadow_bf": {}}, open(os.path.join(_sd, "2026-12-06_7.json"), "w"))
    _fs_nc = SC.fill_shadow_lines(_fr, log=[], builds_dir=_bd, shadow_dir=_sd, standings_dir=_st)
    _json.dump({"fill_prev": {}, "fill_shadow_bf": {}, "fill_shadow_capsoff": {}}, open(os.path.join(_sd, "2026-12-06_7.json"), "w"))
    _fs_4 = SC.fill_shadow_lines(_fr, log=[], builds_dir=_bd, shadow_dir=_sd, standings_dir=_st)
_txt = "\n".join(_fs)
check("fill shadows: a graded build with a cut and entries but no shadow is a RED line naming why",
      "**RED** fill shadow missing for 2026-12-06_7 (standings in for 1 contest): failed: no night record" in _txt and not any("RED" in x for x in _fs_ok), _txt)
check("fill shadows: a shadow file without the caps-off arm is a RED line; with it, none",
      any("**RED** caps-off shadow missing for 2026-12-06_7 (standings in for 1 contest)" in x for x in _fs_nc)
      and not any("RED" in x for x in _fs_4), _fs_nc)
check("fill shadows: only the night with all four arms counts; entered − Max ROI +20 $, entered − best first −10 $ (bf scaled ×2), "
      "entered − caps off +5 $",
      "- Nights with all four arms: 1 of 10 needed (2026-12-04_9)" in _txt and _fs[0].startswith("## Mains review, four arms")
      and "entered − fill_shadow_capsoff: $ +5.00 (1), ahead 1; top-100 -10.00 (1), ahead 0; finish pct +2.00 (1), ahead 1" in _txt and "entered − fill_prev_off: $ +20.00 (1), ahead 1" in _txt
      and "entered − fill_shadow_bf: $ -10.00 (1), ahead 0; top-100 -20.00 (1), ahead 0; finish pct -10.00 (1), ahead 0" in _txt, _txt)

# the cut rank (2026-12-04): live cash-% cut minus the board-value shadow, RED for a missing shadow
_cl = SC.cut_shadow_lines([{"date": "2026-12-05", "draft_group": "1", "n": "100", "live_6": "50", "shadow_6": "47", "live_7": "20", "shadow_7": "21"}],
                          missing=[("2026-12-06_7", 2, "failed: no night record")])
_ct = "\n".join(_cl)
check("cut shadow: a missing shadow is a RED line naming why; the slate's within 2 / within 1 differences and the count to 10",
      "**RED** cut shadow missing for 2026-12-06_7 (standings in for 2 contests): failed: no night record" in _ct
      and "- Slates: 1 of 10 (2026-12-05_1 +3.0 / -1.0)" in _ct and "+3.0 over 1, ahead 1, behind 0; verdict NOT YET" in _ct, _ct)
check("cut shadow: nothing missing, no RED", not any("RED" in x for x in SC.cut_shadow_lines([], missing=[])))

# the gamma dial (2026-12-07, tracking only): T3's fit rule, per night and running
g_rows = [{"date": d, "draft_group": "1", "cls": "main", "gamma": "%.2f" % g, "top5": str(t5), "top10": str(t10), "note": ""}
          for d, pts in (("2026-12-01", {1.0: (5.0, 10.0), 1.05: (5.05, 9.0), 1.25: (0.5, 12.0)}), ("2026-12-02", {1.0: (1.0, 10.0), 1.05: (1.0, 9.5), 1.25: (9.0, 9.0)}))
          for g, (t5, t10) in pts.items()] + [{"date": "2026-12-03", "draft_group": "2", "cls": "flagship", "gamma": "", "top5": "", "top10": "", "note": "no pool"}]
gl = SC.gamma_dial_lines(g_rows)
check("gamma dial: T3's rule (lowest |top-5| within 0.1, then top-10 MAE) per night and running; a skipped night listed",
      SC.gamma_best({1.0: (5.0, 10.0), 1.05: (5.05, 9.0), 1.25: (0.5, 12.0)}) == 1.25 and SC.gamma_best({1.0: (1.0, 10.0), 1.05: (1.0, 9.5)}) == 1.05
      and any(x.startswith("- Main (live gamma 1.00): last night 2026-12-02 1 best 1.05") and "running best 1.05 over 2 nights" in x for x in gl)
      and any("No fit for 2026-12-03 2 flagship: no pool" in x for x in gl), gl)
# flagship best first (2026-12-07): per PUJ slate, shadow minus live finish pct; the small group apart; RED with no shadow
fr = []
for k, (e, sh) in enumerate(((0.40, 0.50), (0.45, 0.40))):
    for who, fp in (("entered", e), ("fill_shadow_flagrand", sh)):
        fr.append({"date": "2026-12-%02d" % (8 + k), "draft_group": str(k), "contest_id": "p%d" % k, "contest": "CBB $4K Pull Up Jumper", "entries": "313",
                   "who": who, "finish_pct": str(fp), "dollars": "10" if who == "entered" else "4"})
fr += [{"date": "2026-12-08", "draft_group": "0", "contest_id": "s1", "contest": "CBB Big Five", "entries": "45", "who": w, "finish_pct": f, "dollars": "0"}
       for w, f in (("entered", "0.30"), ("fill_shadow_flagrand", "0.50"))]
fl = SC.flag_best_lines(fr, builds_dir="/nonexistent")
check("flagship best first: slates counted from 12-08, shadow − live finish pct, the small group apart",
      "- Slates: 2 of 10 (2026-12-08_0, 2026-12-09_1)" in fl and any(x.startswith("- Finish pct, shadow − live: +0.025") and "shadow ahead 1" in x for x in fl)
      and any(x.startswith("- Small group (read at its 30-contest review): 1 contests graded, finish pct shadow − live +0.200") for x in fl), fl)
# T3 redefined (2026-12-10, the hub's option A): the shown ownership ^ 1.05 from 12-10; the review counts the new definition's
# slates only and lists the old ones apart, never pooled; a row's definition is its defn column, else its date
def _t3(day, g, ks_live, ks_prev, defn=None):
    out = []
    for arm, ks in (("t3", ks_live), ("prev", ks_prev)):
        for sd in (11, 12):
            r = {"date": day, "draft_group": g, "contest_id": "c" + g, "entries": "300", "seed": str(sd), "arm": arm, "ks": str(ks), "top5": "0", "top10_mae": "1"}
            if defn:
                r["defn"] = defn
            out.append(r)
    return out
_r3 = _t3("2026-12-08", "1", 0.6, 0.5) + _t3("2026-12-09", "2", 0.6, 0.5, "old") + _t3("2026-12-10", "3", 0.4, 0.5, "new") + _t3("2026-12-11", "4", 0.6, 0.5)
_l3 = SC.t3_shadow_lines(_r3, missing=[])
_sl = [x for x in _l3 if x.startswith("- Slates:")]
check("T3 split: the review counts only nights under the new definition (2 of 10: 12-10 by defn, 12-11 by date), PREVIOUS closer on 1",
      _sl == ["- Slates: 2 of 10 (shown ownership ^ 1.05); PREVIOUS closer on KS on 1"], _l3)
check("T3 split: the old definition's nights (12-08 by date, 12-09 by defn) are listed apart with their own count, after the review line",
      "- Old definition: 2 slates; PREVIOUS closer on KS on 2" in _l3 and _l3.index("- Old definition: 2 slates; PREVIOUS closer on KS on 2") > _l3.index(_sl[0])
      and sum(1 for x in _l3 if x.startswith("- 2026-12-0")) == 2 and sum(1 for x in _l3 if x.startswith("- 2026-12-1")) == 2, _l3)
_l3b = SC.t3_shadow_lines(_t3("2026-12-09", "2", 0.6, 0.5, "new"), missing=[])
check("T3 split: a row's own defn wins over its date (a 12-09 replay drawn under the new definition counts as new)",
      "- Slates: 1 of 10 (shown ownership ^ 1.05); PREVIOUS closer on KS on 1" in _l3b and not any(x.startswith("- Old definition") for x in _l3b), _l3b)
_l3d = SC.t3_shadow_lines(sum((_t3("2026-12-%02d" % (10 + i), str(i), 0.6, 0.5) for i in range(10)), []) + _t3("2026-12-08", "x", 0.4, 0.5), missing=[])
check("T3 split: due at 10 new-definition nights, verdict on those only (the old night ahead for live is not counted)",
      "- Slates: 10 of 10 (shown ownership ^ 1.05); PREVIOUS closer on KS on 10; VERDICT: REVERT the Pull Up Jumper target to gamma 1" in _l3d
      and "- Old definition: 1 slate; PREVIOUS closer on KS on 0" in _l3d, _l3d)
import re as _re3  # noqa: E402
import dk_results as _R3  # noqa: E402
_pat = [x for x in _R3.COUNTED if x[0] == "t3"][0][2]
if _pat:
    _m3 = _re3.search(_pat, "\n".join(_l3), _re3.S)
    check("T3 split: the Results review regex reads the new definition's count", _m3 and (_m3.group("n"), _m3.group("at")) == ("2", "10"), _l3)
check("t3_defn: the saved field's puj base wins (stack / shown new, field old), else the date",
      E.t3_defn({"puj": {"base": "stack"}}, "2026-12-01") == "new" and E.t3_defn({"puj": {"base": "shown"}}, "2026-12-01") == "new"
      and E.t3_defn({"puj": {"base": "field"}}, "2026-12-12") == "old" and E.t3_defn({}, "2026-12-10") == "new" and E.t3_defn({"puj": None}, "2026-12-09") == "old"
      and "defn" in E.T3_SHADOW_COLS)

# Projection-order fill reopen counter (2026-12-11): made-up per-contest rows (fillrank_rows' shape)
def _fr(date, cid, name, size, who, ln, fin, won=0.0, t10=0, rank="proj"):
    return {"date": date, "draft_group": "9200", "contest_id": cid, "contest": name, "entries": size, "fill_rank": rank, "who": who,
            "lineups": ln, "finish_sum": fin * ln, "dollars": won, "top10": t10}


def _frn(date, e_fin, v_fin, rank="proj"):
    return [_fr(date, "910001", "CBB $1K And-One", 1200, "entered", 20, e_fin, 10, 2, rank), _fr(date, "910001", "CBB $1K And-One", 1200, "valorder", 20, v_fin, 12, 3, rank),
            _fr(date, "910002", "CBB $500 High Five [Single Entry]", 118, "entered", 1, 0.1, 15, 1, rank), _fr(date, "910002", "CBB $500 High Five [Single Entry]", 118, "valorder", 1, 0.5, 0, 0, rank),
            _fr(date, "910003", "CBB $200 Big Five", 47, "entered", 3, 0.9, 0, 0, rank), _fr(date, "910003", "CBB $200 Big Five", 47, "valorder", 2, 0.1, 30, 1, rank),
            _fr(date, "910004", "CBB $4K Pull Up Jumper [$1K to 1st]", 303, "entered", 9, v_fin, 50, 1, rank), _fr(date, "910004", "CBB $4K Pull Up Jumper [$1K to 1st]", 303, "valorder", 7, e_fin, 20, 1, rank),
            _fr(date, "910004", "CBB $4K Pull Up Jumper [$1K to 1st]", 303, "page_fill", 7, 0.6, 5, 0, rank)]


_frl = SC.fillrank_lines(_frn("2026-12-10", 0.5, 0.3) + _frn("2026-12-11", 0.2, 0.4), red=[], hand_ids=set())
check("fillrank: mains counted on And-One + High Five (Big Five, small, out), lineup-weighted; PUJ apart",
      "- MAINS: night 2 of 8, below on finish 1" in _frl and "- PUJ: night 2 of 8, below on finish 1" in _frl
      and "  - 2026-12-10_9200: entered 21 lineups, finish 0.4810, $25.00, top-10% 3; valorder 21 lineups, finish 0.3095, $12.00, top-10% 3; BELOW" in _frl
      and "    - page fill only (hand slots out): 7 lineups, finish 0.6000, $5.00, top-10% 0" in _frl, _frl)
_fr4 = SC.fillrank_lines(sum([_frn("2026-12-%02d" % (10 + i), 0.5, 0.3) for i in range(4)] + [_frn("2026-12-%02d" % (14 + i), 0.2, 0.3) for i in range(4)], []), red=[], hand_ids=set())
_fr5 = SC.fillrank_lines(sum([_frn("2026-12-%02d" % (10 + i), 0.5, 0.3) for i in range(5)] + [_frn("2026-12-%02d" % (15 + i), 0.2, 0.3) for i in range(4)], []), red=[], hand_ids=set())
check("fillrank: 4 below of 8, no REOPEN line",
      "- MAINS: night 8 of 8, below on finish 4" in _fr4 and not any("REOPEN" in l for l in _fr4), _fr4)
check("fillrank: 5 below in the first 8, RED REOPEN for each group; a 9th night outside the window",
      "- **RED** REOPEN: revert MAINS to Sim value (previous) (below on finish on 5 of the first 8 nights)" in _fr5
      and "- MAINS: night 8 of 8, below on finish 5 (1 later night outside the window)" in _fr5
      and not any("revert PUJ" in l for l in _fr5), _fr5)
_frv = SC.fillrank_lines(_frn("2026-12-10", 0.5, 0.3, rank="value") + _frn("2026-12-11", 0.5, 0.3) + [dict(r, fill_rank=None) for r in _frn("2026-12-12", 0.5, 0.3)], red=[], hand_ids=set())
check("fillrank: only fillRank proj nights counted",
      "- MAINS: night 1 of 8, below on finish 1" in _frv and not any("2026-12-10_9200" in l or "2026-12-12_9200" in l for l in _frv), _frv)
_frh = SC.fillrank_lines(_frn("2026-12-10", 0.5, 0.3), red=[], hand_ids={"910001", "910004"})
check("fillrank: hand copies out (And-One and PUJ marked hand_copy: mains on the High Five alone, no PUJ night)",
      "- PUJ: night 0 of 8, below on finish 0" in _frh
      and "  - 2026-12-10_9200: entered 1 lineups, finish 0.1000, $15.00, top-10% 1; valorder 1 lineups, finish 0.5000, $0.00, top-10% 0; above" in _frh, _frh)
check("fillrank: a contest without its valorder arm is not counted",
      "- MAINS: night 0 of 8, below on finish 0" in SC.fillrank_lines([r for r in _frn("2026-12-10", 0.5, 0.3) if r["who"] != "valorder"], red=[], hand_ids=set()))
_fre = tempfile.mkdtemp()
json_ = __import__("json")
json_.dump({"day": "2026-12-10", "draft_group": 9201, "pick": {"fillRank": "proj"}, "portfolios": {"910001": [0]}, "pool": [[1]]},
           open(os.path.join(_fre, "dk_bank_2026-12-10_9201.json"), "w"))
open(os.path.join(_fre, "contest-standings-910001.csv"), "w").write("")
_fr_rows, _fr_red = SC.fillrank_rows(builds_dir=_fre, shadow_dir=_fre, standings_dir=_fre)
check("fillrank: a proj build with graded standings and no valorder shadow is RED",
      _fr_red == ["- **RED** sim value shadow (fill_shadow_valorder) missing for 2026-12-10_9201 (standings in for 1 contest)"] and not _fr_rows, _fr_red)
# Auto top-up seats in a PUJ split (2026-12-11, a label fix; grading only): dk_eval.puj_tags relabels a pre-fix build's "hand"
# seats that are no hand build as "topup", up to the split's shortfall; the page's own "topup" tags are read as they are
_pb = {"pool": [["p%d" % i] for i in range(12)], "tags": [["AP2 base"]] * 10 + [["Hand build"], ["AP2 bust"]],
       "portfolios": {"910004": [0, 1, 2, 3, 4, 5, 6, 7, 10]}, "hand_entries": {},
       "pick": {"puj_src": {"910004": {"tags": ["flagship"] * 4 + ["andone"] * 2 + ["flagship", "hand", "hand"], "n": 9, "got_andone": 2, "got_flagship": 5}}}}
check("puj_tags: a pre-fix build's short-split 'hand' seat that is no hand build reads topup; a Hand build seat stays hand",
      E.puj_tags(_pb, "910004") == ["flagship"] * 4 + ["andone"] * 2 + ["flagship", "topup", "hand"], E.puj_tags(_pb, "910004"))
_pb2 = json.loads(json.dumps(_pb)); _pb2["pick"]["puj_src"]["910004"]["got_flagship"] = 7
check("puj_tags: never more topups than the split's shortfall (n - got_andone - got_flagship)",
      E.puj_tags(_pb2, "910004").count("topup") == 0, E.puj_tags(_pb2, "910004"))
_pb3 = json.loads(json.dumps(_pb)); _pb3["pick"]["puj_src"]["910004"]["tags"][7] = "topup"
check("puj_tags: a build the page tagged itself (a topup present) is read as it is",
      E.puj_tags(_pb3, "910004") == _pb3["pick"]["puj_src"]["910004"]["tags"], E.puj_tags(_pb3, "910004"))
_pb4 = json.loads(json.dumps(_pb)); _pb4["hand_entries"] = {"910004": {"source": "hand", "idx": [7]}}; _pb4["pick"]["puj_src"]["910004"]["n"] = 10
check("puj_tags: a seat in hand_entries stays hand", E.puj_tags(_pb4, "910004")[7] == "hand", E.puj_tags(_pb4, "910004"))
check("andone_arms: topup and hand seats are in neither entered_andone nor entered_flagship",
      E.andone_arms("910004", {"name": "CBB $4K Pull Up Jumper"}, {"910004": {"name": "CBB $4K Pull Up Jumper"}}, _pb).get("entered_flagship") == [["p0"], ["p1"], ["p2"], ["p3"], ["p6"]])
# the 12-10 relabel on the real banked build (byte-identical to dk-sync; nothing in it edited): PUJ 198676987's two "hand" seats
_b1210 = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "analysis", "cbb", "dk", "builds", "dk_bank_2026-12-10_157975.json")
if os.path.exists(_b1210):
    _t1210 = E.puj_tags(json.load(open(_b1210)), "198676987")
    check("12-10 PUJ 198676987: the two 'hand' seats (got_andone 2 of 5, short 2) read topup; no hand left",
          _t1210.count("topup") == 2 and "hand" not in _t1210 and _t1210.count("andone") == 2 and _t1210.count("flagship") == 5, _t1210)

print("\n%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
