"""The Minutes card's data and image text (scripts/dk_minutes_card.py, scripts/dk_minutes_card_png.py): python3 tests/dk_minutes_card.py
Over analysis/cbb/dk/minutes_card.json: every team has its lock-time line; where a final is on file the deltas add up
(d team + the opponent's d team = d total; covered by = margin + spread; implied = O/U / 2 - spread / 2; the two sides'
spreads and margins are opposites); 12-14 (158001)'s headers read the line and the result; the hidden filter's rows add up.
Ours is the final minutes (2026-12-18): every team a Jon mark refit sums to 200 (+-0.5) over its players not Out; every
other team's total is the night file's own (min_proj over players not Out) less Jon's marks, recomputed here from the night
file and the build; 12-14 Ellis (pipeline Out) and Gavalyugov (Jon's mark) are 0 with their pre; |miss| and the shifts use final."""
import csv, json, os, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import dk_minutes_card_png as P  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)[:300]))
    ok += bool(cond)
    bad += not cond


doc = json.load(open(os.path.join(ROOT, "analysis", "cbb", "dk", "minutes_card.json")))
teams = [(s, t) for s in doc["slates"] for t in s["teams"]]
check("every team has a lock-time line", all(t["line"]["spread"] is not None and t["line"]["ou"] is not None for s, t in teams))
fin = [(s, t) for s, t in teams if t["line"]["score"] is not None]
check("finals on file for all but the known PSU@MSST 11-27 box", {(s["slate"], t["game"]) for s, t in teams if t["line"]["score"] is None} <= {("2026-11-27_157547", "PSU@MSST")})
eq = lambda a, b: abs(a - b) < 1e-6
check("implied = O/U / 2 - spread / 2", all(eq(t["line"]["implied"], t["line"]["ou"] / 2 - t["line"]["spread"] / 2) for s, t in teams))
check("covered by = margin + spread", all(eq(t["line"]["cover"], t["line"]["margin"] + t["line"]["spread"]) for s, t in fin))
pairs = {}
for s, t in teams:
    pairs.setdefault((s["slate"], t["game"]), []).append(t)
two = [p for p in pairs.values() if len(p) == 2 and p[0]["line"]["score"] is not None]
check("opponents' spreads are opposites", all(eq(a["line"]["spread"], -b["line"]["spread"]) for a, b in two))
check("opponents' margins are opposites, scores mirror", all(eq(a["line"]["margin"], -b["line"]["margin"]) and eq(a["line"]["score"], b["line"]["opp_score"]) for a, b in two))
check("d team + the opponent's d team = d total", all(eq(a["line"]["d_team"] + b["line"]["d_team"], a["line"]["d_total"]) for a, b in two))
s14 = next(s for s in doc["slates"] if s["slate"] == "2026-12-14_158001")
txt = {t["team"]: P.line_text(t["line"]) for t in s14["teams"]}
check("12-14 COFC header", txt["COFC"] == "Line −1.5 · O/U 152.5 · implied 77.0 → final 74–81 (−7) · Δtotal +2.5 · Δteam −3 · missed the cover by 8.5", txt["COFC"])
check("12-14 BEL header", txt["BEL"] == "Line +1.5 · O/U 152.5 · implied 75.5 → final 81–74 (+7) · Δtotal +2.5 · Δteam +5.5 · covered by 8.5", txt["BEL"])
check("12-14: every header has a line and a final", all(x.startswith("Line ") and "→ final " in x and "not on file" not in x for x in txt.values()), txt)
check("12-14: 57 shown + 28 hidden = 85 players", s14["shown"] == 57 and s14["hidden"] == 28, (s14["shown"], s14["hidden"]))
check("shown + hidden per team adds up to the slate", all(sum(len(t["players"]) for t in s["teams"]) == s["shown"] and sum(t["hidden"] for t in s["teams"]) == s["hidden"] for s in doc["slates"]))
st = {t["team"]: [p["name"] for p in t["players"] if p["st"]] for t in s14["teams"]}
check("12-14: 5 box starters per team", all(t["starters"] == 5 for t in s14["teams"]), {t["team"]: t["starters"] for t in s14["teams"]})
check("12-14 COFC starters (box)", st["COFC"] == ["Tavari Johnson", "Ben Bradford", "Martin Kalu", "Xavier Abreu", "Braden Pierce"], st["COFC"])
check("12-14 COFC: starters +8.2 / bench -8.2 (final minutes)", s14["teams"][0]["st_shift"] == 8.2 and s14["teams"][0]["bench_shift"] == -8.2, s14["teams"][0])
nobox = [t for s, t in teams if t["line"]["score"] is None]
check("no box (PSU@MSST 11-27): no markers, no shift", nobox and all(t["starters"] is None and t["st_shift"] is None and all(p["st"] is None for p in t["players"]) for t in nobox))
# hidden players count in the shifts (each under 6 minutes either way) but are not in the rows
check("starters' + bench shift = the shown players' net minutes, give or take the hidden ones", all(t["starters"] is None or abs(t["st_shift"] + t["bench_shift"] - sum(p["d_ours"] for p in t["players"])) <= 6 * t["hidden"] + 0.1 * (len(t["players"]) + 2) for s, t in teams))
html = P.team(s14["teams"][0])
check("the image marks starters and shows the shift", html.count('class="st">S<') == 5 and "starters +8.2 / bench −8.2" in html)
# final minutes
DK = os.path.join(ROOT, "analysis", "cbb", "dk")
ref = [(s["slate"], t["team"], t["min_total"]) for s, t in teams if t["refit"]]
check("every team a Jon mark refit sums to 200 +-0.5 (%d teams)" % len(ref), ref and all(abs(m - 200) <= 0.5 for _, _, m in ref), [x for x in ref if abs(x[2] - 200) > 0.5])
miss = []
for s in doc["slates"]:
    b = os.path.join(DK, "builds", "dk_bank_%s.json" % s["slate"])
    outs = set(json.load(open(b)).get("outs") or {}) if os.path.exists(b) else set()
    tot = {}
    for r in csv.DictReader(open(os.path.join(DK, s["slate"] + ".csv"), encoding="utf-8")):
        if r["status"] != "Out" and r["dk_id"] not in outs:
            tot[r["team"]] = tot.get(r["team"], 0.0) + float(r["min_proj"] or 0)
    miss += [(s["slate"], t["team"], t["min_total"], round(tot.get(t["team"], 0), 1)) for t in s["teams"]
             if not t["refit"] and abs(t["min_total"] - tot.get(t["team"], 0)) > 0.1]
check("every other team: the night file's minutes less Jon's marks", not miss, miss)
p14 = {p["name"]: p for t in s14["teams"] for p in t["players"]}
check("12-14 Ellis: final 0, pre 22.8, pipeline Out", (p14["Eli Ellis"]["ours"], p14["Eli Ellis"]["pre"], p14["Eli Ellis"]["out_by"]) == (0.0, 22.8, "pipeline"), p14["Eli Ellis"])
g = p14["Sash Gavalyugov"]
check("12-14 Gavalyugov: final 0, pre 24.8, Jon's mark", (g["ours"], g["pre"], g["out_by"]) == (0.0, 24.8, "jon"), g)
check("deltas use final (d ours = act - ours)", all(abs(p["d_ours"] - (p["act"] - p["ours"])) <= 0.11 for s, t in teams for p in t["players"]))
stc = next(t for t in s14["teams"] if t["team"] == "STC")
check("12-14 STC |miss| over final: 59.7, refit exactly", stc["sum_ours"] == 59.7 and stc["refit"] and not stc["approx"], stc["sum_ours"])
check("approximate teams: the 4 before 2026-11-25", sorted((s["slate"], t["team"]) for s, t in teams if t["approx"]) == [
    ("2026-11-20_157013", "DAY"), ("2026-11-20_157013", "UTAH"), ("2026-11-23_157021", "PROV"), ("2026-11-24_157026", "KSU")])
hs = P.team(stc)
check("the image: Jon's J marker and the pre note", 'class="st jm">J<' in hs and "pre 24.8" in hs)
print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
