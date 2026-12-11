"""NBA DK builds into analysis/nba/dk/builds (scripts/nba_dk_bank.py) and both standings folders (scripts/nba_dk_classic.py):
python3 tests/nba_dk_bank.py

Made-up files in a temp dir (no real build, no network): a sync clone with NBA, CBB and unknown builds; lobbies for NBA
and CBB groups. Checks: only NBA draft groups are picked (an NBA lobby and no CBB lobby of the same group); a clean
NBA build is copied unchanged only with --write; the nba block and the board rows' own are stripped on copy (a
"stripped" marker, every other byte the same, numbers keeping their text); a build with an entry ID, an e-mail or the
account name is still held after stripping, and one whose text can't be kept byte for byte is held; nba_dk_classic reads NBA's one
standings folder by default (a list of folders: an NBA contest in two once, the first's; a CBB contest never); the field's
shares come from the private field file; the build comes from the local bank first, else dk-sync; the 16 moved NBA
standings are in NBA's folder and not CBB's."""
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
    if path.endswith(".json") and text.startswith("{") and text != "{}":
        text = json.dumps(json.loads(text), separators=(",", ":"))       # as the page writes (JSON.stringify: compact)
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
check("without --write nothing is copied", sorted(done) == ["dk_bank_2026-12-10_900001.json", "dk_bank_2026-12-10_900002.json", "dk_bank_2026-12-10_900003.json"]
      and not os.path.exists(out), (done, held))
hw = dict(held)
check("held after stripping: an entry ID, an e-mail, the account name",
      "entry IDs" in " ".join(hw.get("dk_bank_2026-12-10_900004.json", [])) and "e-mail" in " ".join(hw.get("dk_bank_2026-12-10_900005.json", []))
      and "account" in " ".join(hw.get("dk_bank_2026-12-10_900006.json", [])) and len(held) == 3, hw)
check("the privacy check still flags an nba block or board own if one were left", any("nba block" in w for w in B.privacy(json.dumps({"nba": {"x": 1}})))
      and any("ownership" in w for w in B.privacy(json.dumps({"idea_board": {"rows": [{"own": 1}]}}))))

# the strip itself, on a JS-shaped build (compact, numbers as JS writes them: 2.1e-7, 1e21, -0.000021999979857354954)
raw = ('{"kind":"build","draft_group":900007,"day":"2026-12-10","pool":[["1","2"]],"x":2.1e-7,"y":1e21,"z":-0.000021999979857354954,'
       '"s":"Jos\u00e9 \\"Q\\" \\n","t":"José","cut_state":{"keep":[0],"board":{"rows":[{"idea":"a","kept":3,"roi":1.25,"own":249.3279329608938,"cores":5},'
       '{"idea":"b","own":0}],"values":[0.5]}},"idea_board":{"rows":[{"idea":"a","own":12.5,"top1":0.01}],"p_top1":[0.1]},'
       '"nba":{"etr_at":"2026-12-10T00:00:00Z","field_own":{"1":30.0}},"own_model":{"model":"ETR+PD"}}')
txt, gone = B.strip(raw)
exp = raw.replace(',"own":249.3279329608938', "").replace(',"own":0', "").replace(',"own":12.5', "").replace(
    ',"nba":{"etr_at":"2026-12-10T00:00:00Z","field_own":{"1":30.0}}', "")[:-1] + ',"stripped":["nba","board.own"]}'
check("stripped copy: no nba block, no board own, the marker, every other byte the same", gone == ["nba", "board.own"] and txt == exp, txt)
check("a build with nothing to strip comes back byte for byte, no marker", B.strip(json.dumps(clean, separators=(",", ":"))) ==
      (json.dumps(clean, separators=(",", ":")), []))
check("text that can't be kept byte for byte (pretty-printed) is refused", B.strip(json.dumps(clean, indent=1))[0] is None)
done, held = B.run(sync, brr, write=True, out=out)
src = open(os.path.join(sync, "builds", "dk_bank_2026-12-10_900002.json")).read()
got = open(os.path.join(out, "dk_bank_2026-12-10_900002.json")).read()
d2 = json.loads(got)
check("--write copies the three clean-after-strip NBA builds", sorted(os.listdir(out)) == ["dk_bank_2026-12-10_900001.json", "dk_bank_2026-12-10_900002.json",
      "dk_bank_2026-12-10_900003.json"], os.listdir(out))
check("the copied 900002: no nba block, marker, the rest as in the sync repo", "nba" not in d2 and d2["stripped"] == ["nba"] and
      {k: v for k, v in d2.items() if k != "stripped"} == {k: v for k, v in json.loads(src).items() if k != "nba"}, got)
check("the clean build is copied unchanged", open(os.path.join(out, "dk_bank_2026-12-10_900001.json")).read() ==
      open(os.path.join(sync, "builds", "dk_bank_2026-12-10_900001.json")).read())
done, _ = B.run(sync, brr, write=True, out=out)
check("a second run copies nothing (already there, unchanged)", done == [], done)

# nba_dk_classic: one standings folder by default (2026-12-11: the NBA files left CBB's folder); the reader still takes a
# list, an NBA contest in two folders read once, from the first
R0 = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
check("STANDINGS_DIRS is NBA's one folder (analysis/nba/dk/standings), not CBB's",
      [os.path.relpath(d, R0) for d in C.STANDINGS_DIRS] == [os.path.join("analysis", "nba", "dk", "standings")], C.STANDINGS_DIRS)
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

# nba_dk_classic.field_own: the private field file first (the latest numbered one), else None (the build's, older nights)
fd = os.path.join(brr, "data", "dk", "nba", "field")
put(os.path.join(fd, "2026-12-10_900001.json"), json.dumps({"field_own": {"1": 10.0}}))
put(os.path.join(fd, "2026-12-10_900001_2.json"), json.dumps({"field_own": {"1": 20.0}}))
put(os.path.join(fd, "2026-12-10_9000012.json"), json.dumps({"field_own": {"1": 99.0}}))     # another group's prefix: not read
check("field_own: from the private field file, the latest numbered one", C.field_own(brr, "2026-12-10", "900001") == {"1": 20.0})
check("field_own: no field file gives None (the grader then reads the older build's nba.field_own)", C.field_own(brr, "2026-12-10", "900002") is None)

# nba_dk_classic.build (2026-12-11, audit item 6): the local bank first, dk-sync only when the bank hasn't the night
bd = os.path.join(T, "bank")
put(os.path.join(bd, "dk_bank_2026-12-10_900001.json"), json.dumps(dict(clean, stripped=["nba"])))
calls = []
C.sync_build = lambda d, g: calls.append((d, g)) or {"kind": "build", "from": "sync", "nba": {"field_own": {"1": 7.0}}}
b1 = C.build("2026-12-10", "900001", bd)
check("build: the local bank's file, dk-sync not asked", b1.get("draft_group") == 900001 and b1.get("stripped") == ["nba"] and calls == [], (b1, calls))
b2 = C.build("2026-12-10", "900002", bd)
check("build: a night not in the bank comes from dk-sync", b2.get("from") == "sync" and calls == [("2026-12-10", "900002")], (b2, calls))
check("the default bank is analysis/nba/dk/builds", os.path.relpath(C.BUILDS, R0) == os.path.join("analysis", "nba", "dk", "builds"), C.BUILDS)

# the moved standings (2026-12-11): the 16 NBA Classic files are in NBA's folder and none is left in CBB's
MOVED = ("198491487 198492311 198492312 198492313 198500874 198574756 198574757 198597754 198600529 198617753 198618974 "
         "198618975 198618976 198618977 198618978 198626388").split()
nst, cst = os.path.join(R0, "analysis", "nba", "dk", "standings"), os.path.join(R0, "analysis", "cbb", "dk", "standings")
check("the 16 NBA Classic standings are in analysis/nba/dk/standings", all(os.path.exists(os.path.join(nst, "contest-standings-%s.csv" % c)) for c in MOVED))
check("none of them is left in analysis/cbb/dk/standings (the college nightly no longer scans them)",
      not any(os.path.exists(os.path.join(cst, "contest-standings-%s.csv" % c)) for c in MOVED))
check("the NBA folder's reader lists all 16", set(MOVED) <= {os.path.basename(f)[18:-4] for f in C.standings_files(nst)})

print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
