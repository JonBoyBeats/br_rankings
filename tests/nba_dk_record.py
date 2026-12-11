"""The NBA DK night record (scripts/nba_dk_record.py): python3 tests/nba_dk_record.py

Made-up slate, ETR numbers and box scores (no network): DraftKings' game codes to ESPN's, the box read from the NBA's
ESPN base, a player matched by name, one who sat (0s), one ETR doesn't carry (src blank), a game not final (no record),
the field's share blank before the field file existed, and the columns."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import cbb_daily as C  # noqa: E402
import nba_dk_record as R  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


check("DK game codes to ESPN's", R.espn_game("PHO@GSW") == "PHX@GS" and R.espn_game("DEN@LAL") == "DEN@LAL" and R.espn_game("UTA@NOP") == "UTAH@NO")

NAMES = ["MIN", "PTS", "REB", "AST", "STL", "BLK", "TO", "3PT"]
seen = []


def fake(url):
    seen.append(url)
    return {"header": {"competitions": [{"status": {"type": {"completed": True}}, "competitors": [{"id": "1"}, {"id": "2"}]}]},
            "boxscore": {"players": [
                {"team": {"id": "1", "abbreviation": "PHX"}, "statistics": [{"names": NAMES, "athletes": [
                    {"athlete": {"id": "11", "displayName": "Ann Able"}, "stats": ["30", "20", "10", "5", "1", "0", "2", "2-5"]},
                    {"athlete": {"id": "12", "displayName": "Bo Bench"}, "didNotPlay": True, "stats": []}]}]},
                {"team": {"id": "2", "abbreviation": "GS"}, "statistics": [{"names": NAMES, "athletes": [
                    {"athlete": {"id": "21", "displayName": "Cy Center Jr."}, "stats": ["25", "8", "4", "1", "0", "3", "1", "0-0"]}]}]}]}}


C.fetch_json = fake
b = C.box("777", R.ESPN)
check("the box read from the NBA's ESPN", seen and seen[0].startswith(R.ESPN + "/summary?event=777") and "basketball/nba" in seen[0], seen)
check("DraftKings points with the double-double", b[0]["11"]["actual_dk"] == 20 + 1 + 12.5 + 7.5 + 2 - 1 + 1.5 and b[0]["11"]["dd"] == 1, b[0]["11"])

slate = {"players": [
    {"dk_id": "1", "name": "Ann Able", "team": "PHO", "game": "PHO@GSW", "position": "PG", "roster": "PG/G/UTIL", "salary": 9000, "dk_avg": 40, "status": None},
    {"dk_id": "2", "name": "Bo Bench", "team": "PHO", "game": "PHO@GSW", "position": "C", "roster": "C/UTIL", "salary": 3000, "dk_avg": 8, "status": "O"},
    {"dk_id": "3", "name": "Cy Center", "team": "GSW", "game": "PHO@GSW", "position": "C", "roster": "C/UTIL", "salary": 6000, "dk_avg": 30, "status": None}]}
E = {"1": {"fp": 44.1, "own": 31.5, "ceil": 55.0}, "3": {"fp": 28.0, "own": 12.0, "ceil": None}}
rows = R.rows_for("2026-12-10", "999", slate, E, None, {"777": b}, {"PHO@GSW": "777"})
by = {r["dk_id"]: r for r in rows}
check("every slate player, ETR's projection first", [r["dk_id"] for r in rows] == ["1", "3", "2"], [r["dk_id"] for r in rows])
check("ETR's numbers and the box", by["1"]["fp_dk"] == 44.1 and by["1"]["own"] == 31.5 and by["1"]["ceil"] == 55.0 and by["1"]["src"] == "etr"
      and by["1"]["min"] == 30 and by["1"]["espn"] == "11", by["1"])
check("matched by name (Jr. folded)", by["3"]["espn"] == "21" and by["3"]["actual_dk"] == 8 + 5 + 1.5 + 6 - 0.5, by["3"])
check("a player ETR doesn't carry: src and projection blank, sat: 0s", by["2"]["src"] == "" and by["2"]["fp_dk"] == "" and by["2"]["min"] == 0 and by["2"]["actual_dk"] == 0, by["2"])
check("no field file: field_own blank", all(r["field_own"] == "" for r in rows))
rows2 = R.rows_for("2026-12-10", "999", slate, E, {"1": 40.5}, {"777": b}, {"PHO@GSW": "777"})
check("with the field file: his share, 0 for a player not in it", [r["field_own"] for r in rows2] == [40.5, 0.0, 0.0], [r["field_own"] for r in rows2])
check("a game not final: no record", R.rows_for("2026-12-10", "999", slate, E, None, {"777": None}, {"PHO@GSW": "777"}) is None)
check("a game with no ESPN event: no record", R.rows_for("2026-12-10", "999", slate, E, None, {}, {}) is None)
check("the columns: no entry, user or account column", set(rows[0]) == set(R.COLS) and not any(k in R.COLS for k in ("entry_id", "user", "entry_name")))
print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
