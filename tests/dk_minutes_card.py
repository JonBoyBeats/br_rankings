"""The Minutes card's data and image text (scripts/dk_minutes_card.py, scripts/dk_minutes_card_png.py): python3 tests/dk_minutes_card.py
Over analysis/cbb/dk/minutes_card.json: every team has its lock-time line; where a final is on file the deltas add up
(d team + the opponent's d team = d total; covered by = margin + spread; implied = O/U / 2 - spread / 2; the two sides'
spreads and margins are opposites); 12-14 (158001)'s headers read the line and the result; the hidden filter's rows add up."""
import json, os, sys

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
print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
