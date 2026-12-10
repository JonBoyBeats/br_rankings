"""Tests for scripts/cbb_daily.py record_dk (the DraftKings night record's box scores): python3 tests/cbb_daily.py

Two real cases, the box lines as ESPN serves them now (trimmed to the players named):
  - 2026-11-27 PSU@MSST (event 401929289): ESPN marked the game completed with no player box score for days (the
    box-score cache in battle-royale-research, data/cbb/box/2026-27/401929289.json, holds it with no players), and the
    record wrote every player in it as 0; Ivan Juric scored 43.25, Kimani Hamilton 28.5 (the standings' FPTS).
  - 2026-11-19 main (event 401930884): Malique Ewin's card had no ESPN id, so the record left him out; 44.5."""
import datetime as dt, os, sys, tempfile, csv
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import cbb_daily as C

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    if cond:
        ok += 1; print("PASS " + name)
    else:
        bad += 1; print("FAIL " + name + " " + str(info))


NAMES = ["MIN", "PTS", "FG", "3PT", "FT", "REB", "AST", "TO", "STL", "BLK", "OREB", "DREB", "PF"]


def summary(teams, lines, completed=True):
    """An ESPN summary: teams [(id, abbreviation)], lines {team id: [(athlete id, name, stats or None)]}."""
    return {"header": {"competitions": [{"status": {"type": {"completed": completed}},
                                         "competitors": [{"id": t, "team": {"id": t, "abbreviation": ab}} for t, ab in teams]}]},
            "boxscore": {"players": [{"team": {"id": t, "abbreviation": ab}, "statistics": [{"names": NAMES, "athletes": [
                {"athlete": {"id": i, "displayName": n}, "stats": st or [], "didNotPlay": st is None} for i, n, st in lines.get(t, [])]}]}
                for t, ab in teams if t in lines]}}


PSU_MSST = [("344", "MSST"), ("213", "PSU")]
PSU_MSST_FULL = {"213": [("5312025", "Ivan Juric", ["28", "15", "3-9", "2-3", "7-8", "17", "4", "3", "0", "0", "4", "13", "3"])],
                 "344": [("5105538", "Kimani Hamilton", ["31", "6", "1-5", "0-3", "4-8", "10", "3", "1", "2", "1", "2", "8", "2"])]}
ORE_ORST = [("2483", "ORE"), ("204", "ORST")]
ORE_ORST_FULL = {"2483": [("5105546", "Malique Ewin", ["34", "15", "4-15", "0-0", "7-8", "14", "7", "4", "1", "0", "7", "7", "3"])],
                 "204": [("9", "Somebody Else", ["20", "4", "2-5", "0-1", "0-0", "2", "1", "1", "0", "0", "1", "1", "2"])]}

served = {}
C.fetch_json = lambda url: served[url.rsplit("=", 1)[1]]

# box(): a completed game with no player lines (how ESPN served 401929289) is not final; with them it is
served["401929289"] = summary(PSU_MSST, {})
check("box: completed but no player box score -> not ready", C.box("401929289") is None)
served["401929289"] = summary(PSU_MSST, {"213": PSU_MSST_FULL["213"]})
check("box: one team's player box score missing -> not ready", C.box("401929289") is None)
served["401929289"] = summary(PSU_MSST, PSU_MSST_FULL, completed=False)
check("box: not completed -> not ready", C.box("401929289") is None)
served["401929289"] = summary(PSU_MSST, PSU_MSST_FULL)
b = C.box("401929289")
check("box: final with both teams -> Juric 43.25, Hamilton 28.5", b and b[0]["5312025"]["actual_dk"] == 43.25 and b[0]["5105538"]["actual_dk"] == 28.5, b and b[0])
served["401930884"] = summary(ORE_ORST, ORE_ORST_FULL)
b = C.box("401930884")
check("box: Ewin 44.5 (double-double in)", b and b[0]["5105546"]["actual_dk"] == 44.5, b and b[0])
check("name_match: a card with no ESPN id by name", C.name_match({"name": "Malique Ewin", "team": "ORE"}, b[2]) == "5105546")
check("name_match: suffix and accents folded", C.name_match({"name": "Malique Ewin Jr.", "team": "ORE"}, b[2]) == "5105546")
check("name_match: no one by that name -> None", C.name_match({"name": "Nobody Here", "team": "ORE"}, b[2]) is None)


# record_dk end to end on one slate: the box served empty first (not written), then final (written with the points)
def card(name, team, game, event, espn):
    return {"name": name, "team": team, "game": game, "event": event, "espn": espn, "fp_dk": 30.0, "salary": 7000}


START = dt.datetime(2026, 11, 27, 23, 50, tzinfo=C.UTC)
SLATE = {"players": {"45134112": card("Ivan Juric", "PSU", "PSU@MSST", "401929289", "5312025"),
                     "45134223": card("Kimani Hamilton", "MSST", "PSU@MSST", "401929289", "5105538"),
                     "45016444": card("Malique Ewin", "ORE", "ORE@ORST", "401930884", None)}}
C.dk_slates = lambda mirror, since, until: {157547: (START, SLATE, {}, {}, {})}
with tempfile.TemporaryDirectory() as d:
    C.DK_OUT = d
    path = os.path.join(d, "2026-11-27_157547.csv")
    a = type("A", (), {"rebuild": False})()
    served["401929289"] = summary(PSU_MSST, {})
    C.record_dk(a, None, START, START + dt.timedelta(days=1))
    check("record_dk: an empty box writes no record (retried next run, not zeros)", not os.path.exists(path))
    served["401929289"] = summary(PSU_MSST, PSU_MSST_FULL)
    C.record_dk(a, None, START, START + dt.timedelta(days=1))
    rows = {r["name"]: r for r in csv.DictReader(open(path))} if os.path.exists(path) else {}
    check("record_dk: Juric 43.25, 28 minutes", rows.get("Ivan Juric", {}).get("actual_dk") == "43.25" and rows["Ivan Juric"]["min"] == "28.0", rows.get("Ivan Juric"))
    check("record_dk: Hamilton 28.5", rows.get("Kimani Hamilton", {}).get("actual_dk") == "28.5", rows.get("Kimani Hamilton"))
    check("record_dk: Ewin, no ESPN id on his card, found by name: 44.5, espn 5105546",
          rows.get("Malique Ewin", {}).get("actual_dk") == "44.5" and rows["Malique Ewin"]["espn"] == "5105546", rows.get("Malique Ewin"))

print("\n%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
