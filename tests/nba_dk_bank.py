"""NBA DK builds into analysis/nba/dk/builds (scripts/nba_dk_bank.py) and both standings folders (scripts/nba_dk_classic.py):
python3 tests/nba_dk_bank.py

Made-up files in a temp dir (no real build, no network): a sync clone with NBA, CBB and unknown builds; lobbies for NBA
and CBB groups. Checks: only NBA draft groups are picked (an NBA lobby and no CBB lobby of the same group); a clean
NBA build is copied unchanged only with --write; a build with the nba block, the board's per-idea ownership, an entry
ID, an e-mail or the account name is held, not copied; nba_dk_classic reads the NBA and CBB standings folders, an NBA
contest in both once (NBA's), and a CBB contest never."""
import json, os, sys, tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import nba_dk_bank as B  # noqa: E402
import nba_dk_classic as C  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


def put(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, "w").write(text)


T = tempfile.mkdtemp(prefix="nbadkbank-")
sync, brr, out = os.path.join(T, "dk-sync"), os.path.join(T, "brr"), os.path.join(T, "out")
clean = {"kind": "build", "draft_group": 900001, "day": "2026-12-10", "pool": [["1", "2"]], "cut_state": {"board": {"rows": [{"idea": "a", "kept": 3}]}}}
put(os.path.join(sync, "builds", "dk_bank_2026-12-10_900001.json"), json.dumps(clean))                      # NBA, clean
put(os.path.join(sync, "builds", "dk_bank_2026-12-10_900002.json"), json.dumps(dict(clean, draft_group=900002, nba={"field_own": {"1": 30.0}})))
put(os.path.join(sync, "builds", "dk_bank_2026-12-10_900003.json"), json.dumps(dict(clean, draft_group=900003, cut_state={"board": {"rows": [{"idea": "a", "own": 120.5}]}})))
put(os.path.join(sync, "builds", "dk_bank_2026-12-10_900004.json"), json.dumps(dict(clean, draft_group=900004, note="entry 4123456789")))
put(os.path.join(sync, "builds", "dk_bank_2026-12-10_900005.json"), json.dumps(dict(clean, draft_group=900005, note="someone@example.com")))
put(os.path.join(sync, "builds", "dk_bank_2026-12-10_900006.json"), json.dumps(dict(clean, draft_group=900006, note="JonBoyJackson")))
put(os.path.join(sync, "builds", "dk_bank_2026-12-10_800001.json"), json.dumps(dict(clean, draft_group=800001)))   # CBB
put(os.path.join(sync, "builds", "dk_bank_2026-12-10_800009.json"), json.dumps(dict(clean, draft_group=800009)))   # in both lobbies
put(os.path.join(sync, "builds", "dk_bank_2026-12-10_700001.json"), json.dumps(dict(clean, draft_group=700001)))   # no lobby
put(os.path.join(sync, "builds", "notes.json"), "{}")
for g in (900001, 900002, 900003, 900004, 900005, 900006, 800009):
    put(os.path.join(brr, "data", "dk", "nba", "2026-12-10_%d_lobby.json" % g), json.dumps({"contests": [{"id": g * 10, "size": 100}]}))
for g in (800001, 800009):
    put(os.path.join(brr, "data", "dk", "cbb", "2026-12-10_%d_lobby.json" % g), "{}")

picked = sorted(g for _, _, g in B.nba_builds(sync, brr))
check("only NBA draft groups picked (NBA lobby, no CBB lobby): not CBB, not one in both, not one with no lobby",
      picked == ["900001", "900002", "900003", "900004", "900005", "900006"], picked)
done, held = B.run(sync, brr, write=False, out=out)
check("without --write nothing is copied", done == ["dk_bank_2026-12-10_900001.json"] and not os.path.exists(out), (done, held))
hw = dict(held)
check("held: the nba block (ETR-derived field_own)", "nba block" in " ".join(hw.get("dk_bank_2026-12-10_900002.json", [])), hw)
check("held: the cut board's per-idea ownership", "per-idea ownership" in " ".join(hw.get("dk_bank_2026-12-10_900003.json", [])), hw)
check("held: an entry ID, an e-mail, the account name",
      "entry IDs" in " ".join(hw.get("dk_bank_2026-12-10_900004.json", [])) and "e-mail" in " ".join(hw.get("dk_bank_2026-12-10_900005.json", []))
      and "account" in " ".join(hw.get("dk_bank_2026-12-10_900006.json", [])), hw)
done, held = B.run(sync, brr, write=True, out=out)
src = open(os.path.join(sync, "builds", "dk_bank_2026-12-10_900001.json")).read()
check("--write copies the clean NBA build unchanged, and only it", sorted(os.listdir(out)) == ["dk_bank_2026-12-10_900001.json"]
      and open(os.path.join(out, "dk_bank_2026-12-10_900001.json")).read() == src, os.listdir(out))
done, _ = B.run(sync, brr, write=True, out=out)
check("a second run copies nothing (already there, unchanged)", done == [], done)

# nba_dk_classic: both standings folders
nba_s, cbb_s = os.path.join(T, "nba_st"), os.path.join(T, "cbb_st")
put(os.path.join(nba_s, "contest-standings-9000010.csv"), "x\n")       # NBA, new folder
put(os.path.join(cbb_s, "contest-standings-9000020.csv"), "x\n")       # NBA, old folder
put(os.path.join(cbb_s, "contest-standings-9000010.csv"), "x\n")       # NBA, in both
put(os.path.join(cbb_s, "contest-standings-8000010.csv"), "x\n")       # CBB
for g in (900001, 900002):
    put(os.path.join(brr, "data", "dk", "nba", "2026-12-10_%d.csv" % g), "ID\n")
    put(os.path.join(brr, "data", "dk", "nba", "sources", "etr", "2026-12-10_%d.csv" % g), "x\n")
C.STANDINGS_DIRS = [nba_s, cbb_s]
fs = C.standings_files()
check("standings_files reads the NBA folder first, then CBB's", [os.path.dirname(f) for f in fs] == [nba_s, cbb_s, cbb_s, cbb_s], fs)
ns = C.nights(brr)
got = sorted((n["group"], n["cid"], os.path.dirname(n["standings"])) for n in ns)
check("nights: an NBA contest from each folder; the one in both read from NBA's; the CBB contest never",
      got == [("900001", "9000010", nba_s), ("900002", "9000020", cbb_s)], got)
check("--standings still reads that one folder only", [os.path.basename(f) for f in C.standings_files(cbb_s)] ==
      ["contest-standings-8000010.csv", "contest-standings-9000010.csv", "contest-standings-9000020.csv"])

print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
