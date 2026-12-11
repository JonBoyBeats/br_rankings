"""DraftKings standings intake (2026-12-11): file the DK puller's Morning standings where the graders read them, so the
hand upload becomes the fallback.

  python3 scripts/dk_standings_intake.py --brr ../battle-royale-research [--date YYYY-MM-DD ...] [--root DIR]

Reads battle-royale-research data/dk_contests/<sport>/<date>/<date>_<sport>_<class>_<contest id>_final.{zip|csv} (the
puller's Morning; a zip holds one contest-standings-<id>.csv, the file DK sends) for --date (repeatable), else the
newest 3 dates present. Each contest goes, as the CSV's bytes exactly (byte-equal to the hand download: BOM and line
endings kept), to the folder its grader already reads, named as the hand upload is:
  cbb, every class (flagship / main / small)  -> analysis/cbb/dk/standings/contest-standings-<id>.csv  (dk_eval.py)
  nba classic                                 -> analysis/nba/dk/standings/contest-standings-<id>.csv  (nba_dk_classic.py,
                                                 DK_SPORT=nba dk_eval.py)
  nba br (Battle Royale)                      -> not written here. Its folder, analysis/nba/dk_br/standings, holds files
                                                 scripts/dkbr_standings.py derives from battle-royale-research's raw folder
                                                 (nba/inputs/dk_br/standings) with DK's payout json; scripts/dkbr_intake.py
                                                 is its one step. A BR contest not in dk_br/standings/contests.csv yet is
                                                 listed with that command; one already there is compared with its raw file.
  anything else (other sports, NBA showdown)  -> listed as skipped: no grader reads it.
A contest already on file is never overwritten: byte-equal or row-equal (same rows; only the BOM or line endings
differ) is a skip; otherwise the difference is printed (rows only in each, entries whose fields differ) and the file
on file stays. A file holding an e-mail address is held, not written. --root writes under another folder (a dry run
into a temp dir). Exit status 1 when any contest differed or was held, else 0.
"""
import argparse, csv, glob, io, os, re, sys, zipfile

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
NAME = re.compile(r"(\d{4}-\d{2}-\d{2})_([a-z0-9]+)_([a-z0-9_-]+?)_(\d{6,})_final\.(zip|csv)$")
EMAIL = re.compile(rb"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
DEFAULT_DATES = 3


def puller_files(brr, dates=None):
    """[(date, sport, class, contest id, path)] from the puller's folder, for the given dates or the newest 3."""
    base = os.path.join(brr, "data", "dk_contests")
    present = sorted({os.path.basename(d) for d in glob.glob(os.path.join(base, "*", "????-??-??"))})
    want = set(dates) if dates else set(present[-DEFAULT_DATES:])
    out = []
    for path in sorted(glob.glob(os.path.join(base, "*", "????-??-??", "*"))):
        m = NAME.match(os.path.basename(path))
        if not m:
            print("  skipped (name not <date>_<sport>_<class>_<id>_final.zip|csv): %s" % os.path.relpath(path, base))
            continue
        date, sport, cls, cid, _ = m.groups()
        if date in want:
            out.append((date, sport, cls, cid, path))
    return out


def read_bytes(path):
    """The standings CSV's bytes, as DK sent them: the .csv itself, or the one CSV in the .zip (its
    contest-standings-<id>.csv). Unlike dkbr_intake.read_export the bytes are not decoded (the BOM stays), so the
    file filed is byte-equal to the hand download."""
    if path.lower().endswith(".zip"):
        with zipfile.ZipFile(path) as z:
            names = [n for n in z.namelist() if n.lower().endswith(".csv")]
            if len(names) != 1:
                raise ValueError("%s: %d CSV files in the zip, expected 1" % (path, len(names)))
            return z.read(names[0])
    with open(path, "rb") as f:
        return f.read()


def rows(data):
    return [r for r in csv.reader(io.StringIO(data.decode("utf-8-sig"), newline=""))]


def compare(old, new):
    """'byte-equal', 'row-equal (...)' or a row-level summary of how new differs from old (a list of lines)."""
    if old == new:
        return "byte-equal", []
    a, b = rows(old), rows(new)
    if a == b:
        why = []
        if old.startswith(b"\xef\xbb\xbf") != new.startswith(b"\xef\xbb\xbf"):
            why.append("BOM")
        if (b"\r\n" in old) != (b"\r\n" in new):
            why.append("line endings")
        return "row-equal (%s differ)" % (", ".join(why) or "bytes"), []
    lines = ["%d rows on file, %d in the puller's" % (len(a), len(b))]
    if a[:1] != b[:1]:
        lines.append("header differs: on file %s, puller %s" % (a[:1], b[:1]))
    ta, tb = [tuple(r) for r in a[1:]], [tuple(r) for r in b[1:]]
    sa, sb = set(ta), set(tb)
    only_a, only_b = [r for r in ta if r not in sb], [r for r in tb if r not in sa]
    lines.append("%d rows only on file, %d only in the puller's" % (len(only_a), len(only_b)))
    # entries (EntryId, column 2) in both whose entry fields (Rank..Lineup, columns 1-6) differ
    ea = {r[1]: r[:6] for r in a[1:] if len(r) > 5 and r[1]}
    eb = {r[1]: r[:6] for r in b[1:] if len(r) > 5 and r[1]}
    head = (a[0] if a else [])[:6]
    changed = [e for e in ea if e in eb and ea[e] != eb[e]]
    lines.append("entries: %d on file, %d in the puller's, %d only on file, %d only in the puller's, %d with fields that differ"
                 % (len(ea), len(eb), len(set(ea) - set(eb)), len(set(eb) - set(ea)), len(changed)))
    for e in changed[:5]:
        diff = [i for i in range(6) if ea[e][i] != eb[e][i]]
        lines.append("  entry %s: %s" % (e, "; ".join("%s %r -> %r" % (head[i] if i < len(head) else "col %d" % (i + 1),
                                                                       ea[e][i], eb[e][i]) for i in diff)))
    for r in only_a[:3]:
        lines.append("  only on file: %s" % ",".join(r)[:160])
    for r in only_b[:3]:
        lines.append("  only in the puller's: %s" % ",".join(r)[:160])
    return "DIFFERS", lines


def dest(root, sport, cls, cid):
    """The folder and name the graders read for this contest, or None (BR and ungraded kinds)."""
    if sport == "cbb":
        d = os.path.join(root, "analysis", "cbb", "dk", "standings")
    elif sport == "nba" and cls == "classic":
        d = os.path.join(root, "analysis", "nba", "dk", "standings")
    else:
        return None
    return os.path.join(d, "contest-standings-%s.csv" % cid)


def br_on_file(root, cid):
    path = os.path.join(root, "analysis", "nba", "dk_br", "standings", "contests.csv")
    if not os.path.exists(path):
        return False
    return any(r.get("contest_id") == cid and r.get("stage") == "final" for r in csv.DictReader(open(path, newline="")))


def run(brr, dates=None, root=ROOT):
    """File every contest; returns [(date, sport, class, cid, status, detail lines)]."""
    out = []
    for date, sport, cls, cid, path in puller_files(brr, dates):
        data = read_bytes(path)
        if sport == "nba" and cls == "br":
            raw = sorted(glob.glob(os.path.join(brr, "nba", "inputs", "dk_br", "standings", "*_%s_*_final.csv" % cid)))
            if br_on_file(root, cid) and raw:
                status, lines = compare(open(raw[-1], "rb").read(), data)
                out.append((date, sport, cls, cid, "BR on file; raw " + status, lines))
            elif br_on_file(root, cid):
                out.append((date, sport, cls, cid, "BR on file (no raw file to compare)", []))
            else:
                out.append((date, sport, cls, cid, "BR new: not filed here", [
                    "python3 scripts/dkbr_intake.py %s --raw %s" % (path, os.path.join(brr, "nba", "inputs", "dk_br", "standings"))]))
            continue
        target = dest(root, sport, cls, cid)
        if target is None:
            out.append((date, sport, cls, cid, "skipped: no grader reads %s %s" % (sport, cls), []))
            continue
        if os.path.exists(target):
            status, lines = compare(open(target, "rb").read(), data)
            out.append((date, sport, cls, cid, ("on file, " + status) if status != "DIFFERS" else
                        "DIFFERS from the file on file (kept, not overwritten)", lines))
            continue
        if EMAIL.search(data):
            out.append((date, sport, cls, cid, "HELD: holds an e-mail address, not written", []))
            continue
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with open(target, "wb") as f:
            f.write(data)
        out.append((date, sport, cls, cid, "written %s" % os.path.relpath(target, root), []))
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--brr", required=True, help="the battle-royale-research checkout")
    ap.add_argument("--date", action="append", help="YYYY-MM-DD (repeatable); default the newest 3 dates present")
    ap.add_argument("--root", default=ROOT, help="write under this folder instead of the repo (a dry run)")
    a = ap.parse_args(argv)
    res = run(a.brr, a.date, a.root)
    if not res:
        print("  no puller standings for %s" % (", ".join(a.date) if a.date else "the newest dates"))
    for date, sport, cls, cid, status, lines in res:
        print("  %s %s %-8s %s: %s" % (date, sport, cls, cid, status))
        for l in lines:
            print("      " + l)
    return 1 if any("DIFFERS" in s or s.startswith("HELD") for *_, s, _ in res) else 0


if __name__ == "__main__":
    sys.exit(main())
