"""The CBB Results data (scripts/dk_results.py): python3 tests/dk_results.py

results.json in the shared shape (results_schema.md), nothing private in it (no username, no entry id, no paid
source's per-player number), the decisions list, scorecard.md rendered from the same document, and the contest mix
against the operator's contest-selection rules (made-up contests, then the live document)."""
import json, os, re, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import dk_eval as E  # noqa: E402
import dk_results as R  # noqa: E402
import dk_cards  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


path = R.RESULTS
check("results.json exists", os.path.exists(path))
doc = json.load(open(path))
text = open(path).read()

# 1. shape
for k in ("meta", "decisions", "money", "finishes", "tracker", "research"):
    check("top-level " + k, k in doc)
check("meta fields", all(k in doc["meta"] for k in ("sport", "title", "generated", "through", "nights")))
check("money totals fields", all(k in doc["money"]["totals"] for k in ("entries", "fees", "won", "net", "roi")))
check("money series: date / fees / won / net_cum", all(set(("date", "fees", "won", "net_cum")) <= set(r) for r in doc["money"]["series"]))
check("money series cumulative", abs(doc["money"]["series"][-1]["net_cum"] - doc["money"]["totals"]["net"]) < 0.05 if doc["money"]["series"] else True)
for g in ("by_type", "by_fee", "by_week"):
    check("money %s GROUP labels" % g, all("label" in x and "net" in x for x in doc["money"][g]))
check("by_week labelled by Monday", all(__import__("datetime").date.fromisoformat(x["label"]).weekday() == 0 for x in doc["money"]["by_week"]))
check("by_type labelled by class", {x["label"] for x in doc["money"]["by_type"]} <= {"Mains", "Flagship", "Qualifiers / satellites", "Small field"})
check("by_type Qualifiers / satellites noted CAPPED from 2026-12-07 (PAUSED until then)",
      all((x.get("note") or "").startswith("CAPPED from 2026-12-07") for x in doc["money"]["by_type"] if x["label"] == "Qualifiers / satellites"))
check("by_type Small field noted CAPPED from 2026-12-07 (the small group; PAUSED until then)",
      all((x.get("note") or "").startswith("CAPPED from 2026-12-07") for x in doc["money"]["by_type"] if x["label"] == "Small field"))
check("klass: a qualifier / satellite by name, any other under-100 contest a small field",
      R.klass({"type": "qualifier", "contest": "CBB $30 King of the Bracket Qualifier Satellite"}) == "qualifier"
      and R.klass({"type": "qualifier", "contest": "CBB $200 Big Five"}) == "small" and R.klass({"type": "main", "contest": "CBB $1K And-One"}) == "main")
# a satellite in the 12-07+ small group (dk_contest_type "small") keeps its Qualifier label and stays in the $73 cap (hub, 2026-12-08)
_sat = {"type": "small", "contest": "CBB $20 Pull Up Jumper Satellite", "lineups": 1, "fees": 20.0}
_b5 = {"type": "small", "contest": "CBB $15 Big Five", "lineups": 3, "fees": 45.0}
check("klass: a 12-07+ satellite is labelled Qualifier, not Small field", R.klass(_sat) == "qualifier" and R.klass(_b5) == "small")
check("cap: the satellite counts in the cap's qualifier entries and fee total",
      R.cap_kind(_sat) == "qualifier" and R.cap_flags([_sat, _b5, dict(_sat, fees=9.0)]) ==
      ["qualifier past the cap (2 entries of 1)", "small group and High Five over the cap ($74.00 of $73.00)"], R.cap_flags([_sat, _b5, dict(_sat, fees=9.0)]))
_sc = open(os.path.join(os.path.dirname(path), "scorecard.md")).read()
check("scorecard 12-07: satellite $20 under Qualifier $, inside the $76.00 cap total",
      "| 2026-12-07 | 33.40 | 135.00 | 20.00 | 51.00 |" in _sc and "over the cap ($76.00 of $73.00)" in _sc)
# ties split as DraftKings pays (2026-12-04): two entries tied for 1st share 1st + 2nd
check("split_prize: a tie splits the places it covers", E.split_prize(100, [100, 100, 90], {1: 10, 2: 6, 3: 2}) == 8 and E.split_prize(90, [100, 100, 90], {1: 10, 2: 6, 3: 2}) == 2)
# the operator's review schedule (2026-12-04): dated reviews carry their date; the counted ones are listed with their count
allarms = doc["tracker"]["arms"] + doc["decisions"]
for k in ("tiers", "f9_rerun"):
    check("dated review listed: " + k, any(a["id"] == k and a.get("review_date") == "2026-12-16" for a in allarms))
cardd = {c["id"]: (c.get("decision") or {}).get("date") for s_ in doc["cards"]["sections"] for c in s_["tests"]}
check("dated reviews on their cards: field-pd 12-09, mixture 12-10; the blend's decided (ADOPTED 2026-12-08), no date",
      (cardd.get("blend"), cardd.get("field-pd"), cardd.get("field-mixture")) == (None, "2026-12-09", "2026-12-10"), cardd)
for k in ("f6", "f8"):
    check("counted review listed: " + k, any(a["id"] == k and a.get("of") == 10 for a in allarms), [a["id"] for a in allarms])
# item 6 (2026-12-04): bank / cut / fill / selection as cards; the tracker drops them until they are due
_ct = {c["id"]: c for s_ in doc["cards"]["sections"] for c in s_["tests"] + s_["scoreboards"]}
check("sections: bank, cut, fill, selection after the field", [s_["id"] for s_ in doc["cards"]["sections"]][3:] == ["bank", "cut", "fill", "selection"],
      [s_["id"] for s_ in doc["cards"]["sections"]])
for k, cid in (("main_best", "fill-main-best"), ("keep2000", "cut-keep"), ("bank", "bank-draw"), ("flagship_review", "sel-flagship")):
    check("carded until due, not in the tracker: " + k, cid in _ct and (_ct[cid]["decision"]["at"] or 0) >= 10
          and (k not in [a["id"] for a in allarms] or any(a["id"] == k and a["status"] == "AWAITING OPERATOR" for a in doc["decisions"])), [a["id"] for a in allarms])
for k, cid in (("arm-pool", "cut-pool"), ("arm-fill", "fill-vs-random")):
    check("scorecard arm drawn as a scoreboard, not in the tracker: " + k, cid in _ct and k not in [a["id"] for a in doc["tracker"]["arms"]])
_fl = _ct.get("sel-flagship") or {}
check("flagship card counts the same nights as the review", (_fl.get("forward") or {}).get("k") == doc["money"]["selection"]["flagship"]["nights"],
      (_fl.get("forward"), doc["money"]["selection"]["flagship"]["nights"]))
fm = [a for a in allarms if a["id"] == "fill_main"]
check("fill_main retired to the shadow of best first", fm and fm[0]["status"] == "SHADOW" and fm[0]["title"].startswith("Previous: mains top-half random"), fm)
# the tidy-up (2026-12-04): season P&L, then by class, then nightly; every total adds up to the season's
check("layout: season, classes, nightly first", (doc.get("layout") or [])[:3] == ["season", "classes", "nightly"], doc.get("layout"))
C, N, T = doc["money"]["classes"], doc["money"]["nights"], doc["money"]["totals"]
for k in ("fees", "won", "entries"):
    check("classes add up to the season: " + k, abs(sum(c[k] for c in C) - T[k]) < 0.05, (sum(c[k] for c in C), T[k]))
    check("nights add up to the season: " + k, abs(sum(n[k] for n in N) - T[k]) < 0.05, (sum(n[k] for n in N), T[k]))
check("one nightly row per night", len(N) == len({n["date"] for n in N}) == doc["meta"]["nights"], (len(N), doc["meta"]["nights"]))
check("nightly running net ends at the season net", abs(N[-1]["net_cum"] - T["net"]) < 0.05 if N else True)
check("no duplicated sections (tracker shadows = research folds, listed once)", not doc["tracker"]["shadows"])
check("research titles unique", len({r["title"] for r in doc["research"]}) == len(doc["research"]))
s = doc["finishes"]["season"]
check("finishes season rates are fractions", all(0 <= (s[k] or 0) <= 1 for k in ("top1", "top10", "cash", "exp_top1", "exp_top10", "exp_cash")))
check("finishes nights have teams", all("teams" in n and "date" in n for n in doc["finishes"]["nights"]))
STAT = {"AWAITING OPERATOR", "ADOPTED-monitoring", "FORWARD TEST", "SHADOW", "PARKED", "CLOSED"}
arms = doc["tracker"]["arms"] + doc["tracker"]["shadows"] + doc["decisions"]
check("every ARM has id / title / status in the schema's set", all(a.get("id") and a.get("title") and a.get("status") in STAT for a in arms),
      [a.get("status") for a in arms if a.get("status") not in STAT][:3])

# 2. decisions: every review listed once, the qualifier PAUSED
ids = [a["id"] for a in doc["decisions"] + doc["tracker"]["arms"]]
for k in ("green_core", "fill_main"):
    check("review listed: " + k, ids.count(k) == 1, ids)
# retired 2026-12-03 (process.md: RETIRED = removed from the page, tracker, scorecard lines and nightly jobs)
for k in ("pair_rerun", "value_own", "triangulation", "qualifier"):
    check("retired, not listed: " + k, k not in ids, ids)
# the reviews drawn as cards (dk_cards.py, 2026-12-03) are listed once, as cards, not in the tracker
cids = [c["id"] for s in (doc.get("cards") or {}).get("sections", []) for c in s["tests"]]
sids = [c["id"] for s in (doc.get("cards") or {}).get("sections", []) for c in s["scoreboards"]]
check("review carded once, not in the tracker: blend", (cids + sids).count("blend") == 1 and "blend" not in ids, (cids, ids))
# own-va (2026-12-11): carded once and never a tracker row; listed under Decisions due only while its review is due (DUE at
# 10 of 10, dk_results.py line 36) and not yet decided (once in dk_cards.DECIDED it moves to the scoreboards)
tids = [a["id"] for a in doc["tracker"]["arms"]]
ova = [a for a in doc["decisions"] if a["id"] == "own_va"]
ova_ok = not ova or (len(ova) == 1 and ova[0].get("chip") == "DUE" and "own-va" not in dk_cards.DECIDED)
check("review carded once, not in the tracker: own-va; in Decisions only while due and undecided",
      (cids + sids).count("own-va") == 1 and "own_va" not in tids and ova_ok, (cids, ids, ova))
# decided tests close to the scoreboards (the owner via the hub, Results-tab review 2026-12-09): the source blend (adopted 12-08),
# bench minutes first and the bank draw (kept 12-09); not open tests, not Decisions due; the ownership model stays a test
for k in ("blend", "f1f2", "bank-draw"):
    check("closed to the scoreboards: " + k, k in sids and k not in cids)
check("the bank draw's row is not a decision due once decided", "bank" not in [a["id"] for a in doc["decisions"]])
check("the ownership model is an open test until its read is recorded", "own-va" in cids)
_fake = {"cards": {"sections": [{"id": "x", "tests": [{"id": "own-va"}], "scoreboards": [{"id": "bank-draw"}]}]},
         "decisions": [{"id": "own_va"}, {"id": "bank"}, {"id": "green_core"}]}
check("drop_decided: a decided card's row leaves Decisions due; the ownership model's due row stays (not moved by the count)",
      R.drop_decided(_fake) == ["bank"] and [a["id"] for a in _fake["decisions"]] == ["own_va", "green_core"])
_dv = {d["key"]: d for d in R.decisions("", {"own_va": {"n": 10, "review_at": 10}})}
_cv = R.conform({"arms": [], "sections": []}, [_dv["own_va"]], {}, {}, [{"date": "2026-12-09", "slate": "2026-12-09_1"}], [])
check("the ownership model at 10 of 10 is listed under Decisions due", [a["id"] for a in _cv["decisions"]] == ["own_va"]
      and _cv["decisions"][0]["status"] == "AWAITING OPERATOR", _cv["decisions"])
_cv = R.conform({"arms": [], "sections": []}, [R.decisions("", {"own_va": {"n": 8, "review_at": 10}})[0]], {}, {}, [{"date": "2026-12-09", "slate": "2026-12-09_1"}], [])
check("the ownership model at 8 of 10 is not due", not _cv["decisions"])
q = [a for a in doc["tracker"]["arms"] + doc["decisions"] if a["id"] == "small_group"]
check("the small group (2026-12-07) is a counted review at 30 small contests, not PAUSED; the qualifier pause gone",
      len(q) == 1 and q[0]["of"] == 30 and "PAUSED" not in (q[0].get("chip") or "") and "qualifier_pause" not in ids, q)
check("DUE items are AWAITING OPERATOR", all(a["status"] == "AWAITING OPERATOR" for a in doc["decisions"]))

# 3. privacy
check("no username", E.USER not in text.lower())
check("no entry id (10-digit 5xxxxxxxxx)", not re.search(r"\b5\d{9}\b", text))
check("no email", not re.search(r"[\w.]+@[\w-]+\.\w+", text))
check("no raw source columns", not any(w in text for w in ("FPTs", "TTL Min", "FTP/MIN")))


def keys(o, out):
    if isinstance(o, dict):
        for k, v in o.items():
            out.add(k)
            keys(v, out)
    elif isinstance(o, list):
        for v in o:
            keys(v, out)
    return out
ks = keys(doc, set())
check("no per-player source keys", not ks & {"src_fp", "src_min", "gj_fp", "rw_fp", "gj_min", "rw_min", "blend_fp", "per_player"}, ks & {"src_fp", "src_min", "gj_fp", "rw_fp"})

# 4. the md rendered from the document
md = "\n".join(R.render_md(doc)) + "\n"
check("scorecard.md is rendered from results.json", md == open(E.os.path.join(E.DK, "scorecard.md")).read())
check("md keeps the arm table", "| Arm | Headline |" in md and "Same-night-pair check" in md)

# 5. contest selection vs the operator's rules (2026-12-02, 5d1d430): made-up contests, then the live document
def row(date, typ, fee, size, lineups, cid, won=0.0):
    return {"date": date, "slate": date + "_1", "contest_id": cid, "contest": "x", "type": typ, "fee": fee, "size": size,
            "lineups": lineups, "fees": fee * lineups, "won": won, "field_cash": None}
mine = [row("2026-12-01", "flagship", 20, 300, 6, "1", 50), row("2026-12-01", "main", 1, 1500, 20, "2", 30),
        row("2026-12-02", "main", 0.25, 900, 20, "3"), row("2026-12-02", "flagship", 20, 300, 3, "4"),
        row("2026-12-03", "main", 1, 1200, 20, "5"), dict(row("2026-12-03", "qualifier", 10, 50, 1, "6"), contest="CBB Qualifier"),
        row("2026-12-04", "flagship", 20, 300, 5, "7")]
cs = {"cuts": {"type": {"flagship": {"lr_roi": 21.0, "lr80": [-17.7, 63.9], "nights": 16}}}}
sel = R.selection(mine, {"1": [0.6, 0.4], "4": [0.5], "2": [0.4], "5": [0.5]}, cs)
nd = {n["date"]: n for n in sel["nights"]}
check("selection: a night before the rules is not checked", not nd["2026-12-01"]["checked"] and not nd["2026-12-01"]["flags"])
check("selection: 3 flagship entries and no qualifier pass", nd["2026-12-02"]["flags"] == [], nd["2026-12-02"])
check("selection: a qualifier entered and no flagship are flagged",
      nd["2026-12-03"]["flags"] == ["qualifier entered (paused)", "no flagship (don't quit)"], nd["2026-12-03"]["flags"])
check("selection: 5 flagship entries flagged as sizing up", nd["2026-12-04"]["flags"] == ["flagship sized up (5 entries)"], nd["2026-12-04"]["flags"])
# Pull Up Jumper's own standard (operator, 2026-12-03): about 10 a night, not counted against the other flagships' 4
pj = [dict(row("2026-12-05", "flagship", 15, 500, 10, "8"), contest="CBB $15 Pull Up Jumper"), row("2026-12-05", "flagship", 8, 300, 4, "9"),
      dict(row("2026-12-06", "flagship", 15, 500, 13, "10"), contest="CBB $15 Pull Up Jumper")]
pd = {n["date"]: n for n in R.selection(pj, {}, cs)["nights"]}
check("selection: 10 Pull Up Jumper + 4 other flagship entries pass", pd["2026-12-05"]["flags"] == [] and pd["2026-12-05"]["puj_entries"] == 10, pd["2026-12-05"])
check("selection: 13 Pull Up Jumper entries flagged on their own", pd["2026-12-06"]["flags"] == ["Pull Up Jumper sized up (13 entries)"], pd["2026-12-06"]["flags"])
n2 = nd["2026-12-02"]
check("selection: fees by type and shares", n2["fees_by_type"] == {"main": 5.0, "flagship": 60.0, "qualifier": 0.0, "small": 0.0}
      and n2["share_main"] == round(5 / 65, 3) and n2["share_1000"] == 0 and n2["share_20"] == round(5 / 65, 3) and n2["share_low_fee"] == 0, n2)
check("selection: $0.26-$1 and 1,000+ shares", nd["2026-12-03"]["share_low_fee"] == round(20 / 30, 3) and nd["2026-12-03"]["share_1000"] == round(20 / 30, 3))
f = sel["flagship"]
check("selection: flagship nights, realized ROI and the study's luck-removed ROI",
      f["nights"] == 3 and f["fees"] == 280 and f["roi"] == round((50 - 280) / 280, 4) and f["luck_removed"]["roi"] == 21.0, f)
check("selection: finish pct flagship vs mains", f["flagship"] == {"finish_pct": 0.5, "entries": 3} and f["mains"] == {"finish_pct": 0.45, "entries": 2}, f)
check("selection: the qualifier pause counts contests from 2026-12-01 until 2026-12-07", sel["qualifier"] == {"paused_from": "2026-12-01", "paused_to": "2026-12-07",
      "contests_since": 1, "fees_since": 10.0, "small_since": 0, "small_fees_since": 0})
# the small group (the owner via the hub, 2026-12-07): capped, not paused; a night over the cap is flagged, small play itself is not
sg = [dict(row("2026-12-07", "small", 5, 45, 3, "21"), contest="CBB $200 Big Five"), dict(row("2026-12-07", "small", 3, 26, 2, "22"), contest="CBB Full Court Press"),
      dict(row("2026-12-07", "main", 5, 118, 1, "23"), contest="CBB $500 High Five [Single Entry]"), dict(row("2026-12-07", "flagship", 15, 313, 10, "24"), contest="CBB Pull Up Jumper")]
s0 = R.selection(sg, {"21": [0.2, 0.4, 0.6], "22": [0.1, 0.3]}, cs)
check("selection: small play within the cap is not flagged (Big Five 3, Full Court Press 2 is past its 1)",
      s0["nights"][0]["flags"] == ["full court press past the cap (2 entries of 1)"], s0["nights"][0])
check("selection: the High Five from 2026-12-07 counts as a main, not a flagship", s0["nights"][0]["flagship_entries"] == 10 and s0["nights"][0]["fees_by_type"]["main"] == 5.0)
check("selection: the small group graded apart (finish pct primary, fees, review at 30)",
      s0["small"]["contests"] == 2 and s0["small"]["fees"] == 21.0 and s0["small"]["finish_pct"] == 0.32 and s0["small"]["review_at"] == 30 and s0["small"]["since"] == "2026-12-07", s0["small"])
check("the cap: 1 qualifier, 1 Full Court Press, 3 Big Five, 1 High Five, 2 small Quarter Jukebox, $73", R.SMALL_CAP == {"fees": 73.0, "entries": {"qualifier": 1, "full court press": 1, "big five": 3, "high five": 1, "quarter jukebox": 2}})
ok_n = [dict(row("2026-12-08", "small", 20, 45, 3, "31"), contest="CBB $200 Big Five"), dict(row("2026-12-08", "small", 5, 26, 1, "32"), contest="CBB Full Court Press"),
        dict(row("2026-12-08", "small", 3, 35, 1, "33"), contest="CBB KotB Qualifier"), dict(row("2026-12-08", "main", 5, 118, 1, "34"), contest="CBB $500 High Five")]
check("selection: exactly the cap ($73, every count at its limit) is not flagged", R.selection(ok_n, {}, cs)["nights"][0]["flags"] == ["no flagship (don't quit)"])
over = ok_n + [dict(row("2026-12-08", "small", 1, 40, 1, "35"), contest="CBB $5 Double Up"), dict(row("2026-12-08", "main", 5, 118, 1, "36"), contest="CBB $500 High Five")]
check("selection: past a count, a small contest outside the list and over $73 each flagged",
      R.selection(over, {}, cs)["nights"][0]["flags"] == ["high five past the cap (2 entries of 1)", "small contest outside the cap list (1 entries)",
                                                         "small group and High Five over the cap ($79.00 of $73.00)", "no flagship (don't quit)"],
      R.selection(over, {}, cs)["nights"][0]["flags"])
qj = [dict(row("2026-12-08", "small", 2, 95, 2, "41"), contest="CBB $20 Quarter Jukebox [Just $0.25!]"), dict(row("2026-12-08", "main", 200, 5000, 1, "42"), contest="CBB $200 Quarter Jukebox")]
check("selection: a small (under-100) Quarter Jukebox counts against the cap list (2 entries is within it), a full-size one is a main",
      R.cap_kind(qj[0]) == "quarter jukebox" and R.cap_kind(qj[1]) is None and "small contest outside the cap list" not in " ".join(R.selection(qj, {}, cs)["nights"][0]["flags"])
      and R.selection([dict(qj[0], lineups=3)], {}, cs)["nights"][0]["flags"][0] == "quarter jukebox past the cap (3 entries of 2)", R.selection(qj, {}, cs)["nights"][0]["flags"])
import dk_contest_type as CT  # noqa: E402
check("classes: before 2026-12-07 the old types; from it the High Five main, the small group small",
      CT.contest_type("CBB High Five", 118, date="2026-12-06") == "flagship" and CT.contest_type("CBB High Five", 118, date="2026-12-07") == "main"
      and CT.contest_type("CBB Big Five", 45, date="2026-12-07") == "small" and CT.contest_type("CBB KotB Qualifier", 35, date="2026-12-07") == "small"
      and CT.contest_type("CBB Full Court Press", 26, date="2026-12-07") == "small" and CT.contest_type("CBB Late Add", 300, date="2026-12-07") == "flagship"
      and CT.contest_type("CBB Big Five", 45) == "qualifier")
check("contest_type: under 100 is small whatever the name from 2026-12-07 (a $75 And-One at 89; the bug fix); a full-size And-One, the High Five at 118 and the Pull Up Jumper unchanged; before 2026-12-07 and with no size, the name rules",
      [CT.contest_type(n, z, date=d) for n, z, d in (("CBB $75 And-One", 89, "2026-12-07"), ("CBB $1K And-One", 1189, "2026-12-07"), ("CBB $500 High Five", 118, "2026-12-07"),
       ("CBB $4K Pull Up Jumper", 80, "2026-12-07"), ("CBB $75 And-One", 89, "2026-12-06"), ("CBB $75 And-One", 0, "2026-12-07"), ("CBB $100 Dime Time", 60, "2026-12-07"))]
      == ["small", "main", "main", "flagship", "main", "main", "small"]
      and CT.review_type("CBB $75 And-One", 89, date="2026-12-07") is None and CT.review_type("CBB $1K And-One", 1189, date="2026-12-07") == "main")
check("P+D field: a sub-100 And-One is not graded against the mains' field (pd_class None); a full-size one is main",
      E.pd_class({"contest": "CBB $75 And-One", "size": "89", "date": "2026-12-07"}) is None and E.pd_class({"contest": "CBB $1K And-One", "size": "1189", "date": "2026-12-07"}) == "main")
check("review_type: the old types before 2026-12-07; from it the High Five and the small group out of every review, the old main set and the Pull Up Jumper in",
      [CT.review_type(n, z, date=d) for n, z, d in (("CBB High Five", 118, "2026-12-05"), ("CBB Big Five", 45, "2026-12-05"), ("CBB High Five", 118, "2026-12-07"),
                                                   ("CBB Big Five", 118, "2026-12-07"), ("CBB $5 Double Up", 46, "2026-12-07"), ("CBB And-One", 1189, "2026-12-07"),
                                                   ("CBB Quarter Jukebox", 900, "2026-12-07"), ("CBB Dime Time", 600, "2026-12-07"), ("CBB Pull Up Jumper", 313, "2026-12-07"))]
      == ["flagship", "qualifier", None, None, None, "main", "main", "main", "flagship"])
ft = E.field_tops([{"date": "2026-12-07", "draft_group": "9", "contest_id": c, "contest": n, "size": z, "rank": "1", "lineup": "1 2 3 4 5 6 7 8", "contest_type": ""}
                   for c, n, z in (("a", "CBB And-One", 1189), ("b", "CBB $500 High Five", 237), ("c", "CBB Pull Up Jumper", 313), ("d", "CBB Big Five", 45))]
                  + [{"date": "2026-12-06", "draft_group": "8", "contest_id": "e", "contest": "CBB $500 High Five", "size": 237, "rank": "1", "lineup": "1 2 3 4 5 6 7 8", "contest_type": ""}])
check("field_tops (the cut, keep and bank reviews): the High Five and the small group out from 2026-12-07, earlier nights as they were",
      sorted(ft["9"]) == ["a", "c"] and sorted(ft["8"]) == ["e"], {k: sorted(v) for k, v in ft.items()})
sm = R.selection([row("2026-12-03", "flagship", 20, 300, 3, "11"), dict(row("2026-12-03", "qualifier", 5, 47, 3, "12"), contest="CBB $200 Big Five")], {}, cs)
check("selection: a small field reads 'small field entered (paused)'", sm["nights"][0]["flags"] == ["small field entered (paused)"], sm["nights"][0]["flags"])
md = R.selection_lines(sel)
check("selection md: heading, REVIEW count, a row per night", md[0].startswith("## Contest selection vs the rules") and "REVIEW at 30 flagship nights (now 3)" in md[2]
      and sum(1 for x in md if x.startswith("| 2026-12-")) == 4)
dec = {d["key"]: d for d in R.decisions("", None, sel)}
check("selection decisions: flagship REVIEW settling 3 of 30, the small group 0 of 30 (none from 2026-12-07)",
      dec["flagship_review"]["n"] == 3 and dec["flagship_review"]["of"] == 30 and dec["flagship_review"]["chip"] == "SETTLING"
      and dec["small_group"]["n"] == 0 and dec["small_group"]["of"] == 30 and "qualifier_pause" not in dec)
live = doc["money"].get("selection") or {}
check("results.json money.selection: nights, flagship, qualifier", live.get("nights") and "flagship" in live and "qualifier" in live)
_cids = [c["id"] for s_ in doc["cards"]["sections"] for c in s_["tests"]]
check("results.json lists the flagship REVIEW (its card until due) and the small group once",
      ids.count("flagship_review") + _cids.count("sel-flagship") >= 1 and ids.count("flagship_review") <= 1 and ids.count("small_group") == 1, (ids, _cids))
check("scorecard.md carries the contest-selection section", "## Contest selection vs the rules" in md_all if (md_all := open(os.path.join(E.DK, "scorecard.md")).read()) else False)

print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
