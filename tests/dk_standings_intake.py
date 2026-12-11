"""DK standings intake (scripts/dk_standings_intake.py): python3 tests/dk_standings_intake.py

Made-up standings in a temp dir (no real contest, no network): a puller folder with a CBB zip and a plain CBB csv, an NBA
classic zip, an NBA BR zip, an NBA showdown and an NFL file, on two dates plus an older one. Checks: zip and csv are
filed byte for byte (BOM and CRLF kept) under the hand upload's name in the folder each grader reads; BR and ungraded
kinds are not written; the default takes the newest 3 dates; --date picks one; a second run skips everything; a hand file
that is byte-equal or only differs in BOM/line endings is a skip; one with different rows is reported row by row and not
overwritten (exit 1); a file holding an e-mail is held; a BR contest already graded is compared with its raw file."""
import csv, io, os, sys, tempfile, zipfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import dk_standings_intake as I  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


HEAD = ["Rank", "EntryId", "EntryName", "TimeRemaining", "Points", "Lineup", "", "Player", "Roster Position", "%Drafted", "FPTS"]


def standings(entries, bom=True, crlf=True):
    """A DK-shaped standings file's bytes: entries [(rank, entry id, name, points)] and a two-player block."""
    s = io.StringIO()
    w = csv.writer(s, lineterminator="\r\n" if crlf else "\n")
    w.writerow(HEAD)
    players = [("Player A", "G", "50.00%", "30"), ("Player B", "F", "25.00%", "12.5")]
    for i, (rank, eid, name, pts) in enumerate(entries):
        p = players[i] if i < len(players) else ("", "", "", "")
        w.writerow([rank, eid, name, "0", pts, "G Player A F Player B", ""] + list(p))
    return (b"\xef\xbb\xbf" if bom else b"") + s.getvalue().encode("utf-8")


def put(path, data, zipped_as=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if zipped_as:
        with zipfile.ZipFile(path, "w") as z:
            z.writestr(zipped_as, data)
    else:
        open(path, "wb").write(data)


T = tempfile.mkdtemp(prefix="dkintake-")
brr, root = os.path.join(T, "brr"), os.path.join(T, "repo")
P = os.path.join(brr, "data", "dk_contests")
A = standings([("1", "100001", "alpha (1/2)", "200.5"), ("2", "100002", "bravo", "150")])
B = standings([("1", "100011", "charlie", "180"), ("2", "100012", "delta", "90.25")])
C = standings([("1", "100021", "echo", "310"), ("2", "100022", "foxtrot", "300")])
D = standings([("1", "100031", "golf", "250"), ("2", "100032", "hotel", "240")])
put(os.path.join(P, "cbb", "2026-01-12", "2026-01-12_cbb_main_900000001_final.zip"), A, "contest-standings-900000001.csv")
put(os.path.join(P, "cbb", "2026-01-12", "2026-01-12_cbb_small_900000002_final.csv"), B)
put(os.path.join(P, "nba", "2026-01-12", "2026-01-12_nba_classic_900000003_final.zip"), C, "contest-standings-900000003.csv")
put(os.path.join(P, "nba", "2026-01-12", "2026-01-12_nba_br_900000004_final.zip"), D, "contest-standings-900000004.csv")
put(os.path.join(P, "nba", "2026-01-12", "2026-01-12_nba_showdown_900000005_final.zip"), D, "contest-standings-900000005.csv")
put(os.path.join(P, "nfl", "2026-01-12", "2026-01-12_nfl_classic_900000006_final.csv"), D)
put(os.path.join(P, "cbb", "2026-01-11", "2026-01-11_cbb_flagship_900000011_final.zip"), B, "contest-standings-900000011.csv")
put(os.path.join(P, "cbb", "2026-01-10", "2026-01-10_cbb_main_900000021_final.csv"), A)
put(os.path.join(P, "cbb", "2026-01-09", "2026-01-09_cbb_main_900000031_final.csv"), A)      # 4th newest: not by default
put(os.path.join(P, "cbb", "2026-01-12", "notes.txt"), b"not a standings file")

cbb = os.path.join(root, "analysis", "cbb", "dk", "standings")
nba = os.path.join(root, "analysis", "nba", "dk", "standings")
br = os.path.join(root, "analysis", "nba", "dk_br", "standings")
f = lambda d, cid: os.path.join(d, "contest-standings-%s.csv" % cid)
read = lambda p: open(p, "rb").read()

check("read_bytes: a zip's one CSV, bytes unchanged (BOM kept)", I.read_bytes(os.path.join(P, "cbb", "2026-01-12", "2026-01-12_cbb_main_900000001_final.zip")) == A)
got = sorted(cid for _, _, _, cid, _ in I.puller_files(brr))
check("default dates: the newest 3 present, every sport (not 01-09; notes.txt skipped)",
      got == ["900000001", "900000002", "900000003", "900000004", "900000005", "900000006", "900000011", "900000021"], got)
check("--date picks that date only", [c for *_, c, _ in I.puller_files(brr, ["2026-01-09"])] == ["900000031"])

res = {r[3]: r for r in I.run(brr, ["2026-01-12"], root)}
check("CBB zip filed byte for byte as contest-standings-<id>.csv", os.path.exists(f(cbb, 900000001)) and read(f(cbb, 900000001)) == A)
check("CBB plain csv filed byte for byte", read(f(cbb, 900000002)) == B)
check("NBA classic filed in NBA's folder, not CBB's", read(f(nba, 900000003)) == C and not os.path.exists(f(cbb, 900000003)))
check("BR: nothing written; the dkbr_intake command listed", not os.path.exists(br) and not os.path.exists(f(nba, 900000004))
      and res["900000004"][4].startswith("BR new") and "dkbr_intake.py" in res["900000004"][5][0], res["900000004"])
check("NBA showdown and NFL: skipped, not written", res["900000005"][4].startswith("skipped") and res["900000006"][4].startswith("skipped")
      and not os.path.exists(f(nba, 900000005)) and not os.path.exists(f(cbb, 900000006)))
check("first run exits 0", I.main(["--brr", brr, "--date", "2026-01-12", "--root", root]) == 0)

res = {r[3]: r for r in I.run(brr, ["2026-01-12"], root)}
check("second run: every filed contest is 'on file, byte-equal', nothing rewritten",
      all(res[c][4] == "on file, byte-equal" for c in ("900000001", "900000002", "900000003")), res)

# hand uploads already there: one row-equal (no BOM, LF), one with different rows
put(f(cbb, 900000011), standings([("1", "100011", "charlie", "180"), ("2", "100012", "delta", "90.25")], bom=False, crlf=False))
hand = standings([("1", "100001", "alpha (1/2)", "201.5"), ("3", "100009", "india", "10")])
put(f(cbb, 900000021), hand)
res = {r[3]: r for r in I.run(brr, ["2026-01-11", "2026-01-10"], root)}
check("hand file differing only in BOM and line endings: row-equal, kept", res["900000011"][4] == "on file, row-equal (BOM, line endings differ)"
      and not read(f(cbb, 900000011)).startswith(b"\xef\xbb\xbf"), res["900000011"][4])
st, lines = res["900000021"][4], res["900000021"][5]
check("hand file with different rows: DIFFERS, not overwritten", st.startswith("DIFFERS") and read(f(cbb, 900000021)) == hand, st)
check("the difference is row-level: counts, rows only in each, the changed entry's fields",
      lines[0] == "3 rows on file, 3 in the puller's" and "2 rows only on file, 2 only in the puller's" in lines
      and any("1 only on file, 1 only in the puller's, 1 with fields that differ" in l for l in lines)
      and any("entry 100001: Points '201.5' -> '200.5'" in l for l in lines), lines)
check("a difference exits 1", I.main(["--brr", brr, "--date", "2026-01-10", "--root", root]) == 1)

# an e-mail in a new file: held
put(os.path.join(P, "cbb", "2026-01-12", "2026-01-12_cbb_main_900000007_final.csv"),
    standings([("1", "100041", "someone@example.com", "100")]))
res = {r[3]: r for r in I.run(brr, ["2026-01-12"], root)}
check("a file holding an e-mail is held, not written", res["900000007"][4].startswith("HELD") and not os.path.exists(f(cbb, 900000007)))
os.remove(os.path.join(P, "cbb", "2026-01-12", "2026-01-12_cbb_main_900000007_final.csv"))

# BR already graded: compared with battle-royale-research's raw file (dkbr_intake writes it decoded: no BOM)
os.makedirs(br)
open(os.path.join(br, "contests.csv"), "w").write("date,contest_id,label,stage,lineups,users,max_per_user,mine,source\r\n"
                                                  "2026-01-12,900000004,1K-Zone,final,2,2,1,0,2026-01-12_900000004_1K-Zone_final.csv\r\n")
raw = os.path.join(brr, "nba", "inputs", "dk_br", "standings", "2026-01-12_900000004_1K-Zone_final.csv")
put(raw, D[3:])
res = {r[3]: r for r in I.run(brr, ["2026-01-12"], root)}
check("BR graded: raw compared, row-equal (BOM differs), nothing written", res["900000004"][4] == "BR on file; raw row-equal (BOM differ)"
      and sorted(os.listdir(br)) == ["contests.csv"], res["900000004"][4])

print("\n%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
