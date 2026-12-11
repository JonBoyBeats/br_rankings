"""dk_eval.supplement_slate, slate_for's fallback for a contest no lobby lists (2026-12-10, the hub):
python3 tests/dk_supplement_slate.py

Made-up data in a temp dir and a fake mirror (no network, no live files): the entry needs draft_group and date and the
night record on disk; the mirror's morning file is searched newest first in the window [date - 1 day, date + 2 days)
for a version listing the draft group; the slate comes back with the supplement entry added to its contests (the
mirror's own slate untouched) and its start; anything missing is (None, None, None)."""
import csv, datetime as dt, json, os, shutil, sys, tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import dk_eval as E  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


class FakeMirror:
    """dk_cbb_morning.json versions [(time, sha)], oldest first, each sha's doc; records every versions() window asked."""
    def __init__(self, docs):
        self.docs, self.asked = docs, []

    def versions(self, file, since, until):
        self.asked.append((file, since, until))
        return [(t, sha) for t, sha, _ in self.docs if since <= t < until]

    def show(self, sha, file):
        return next(d for _, s, d in self.docs if s == sha)


T = lambda s: dt.datetime.fromisoformat(s)
REAL = dict(DK=E.DK, SUPPLEMENT=E.SUPPLEMENT)
tmp = tempfile.mkdtemp()
try:
    E.DK, E.SUPPLEMENT = tmp, os.path.join(tmp, "contests_supplement.json")
    with open(os.path.join(tmp, "2026-12-09_900.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["date", "draft_group", "dk_id", "name"])
        w.writerows([["2026-12-09", "900", str(100 + i), "Player %d" % i] for i in range(3)])
    open(os.path.join(tmp, "2026-12-09_901.csv"), "w").write("date,draft_group,dk_id,name\n")       # a record with no rows
    entry = {"id": 900002, "date": "2026-12-09", "draft_group": 900, "name": "CBB $500 And-One", "entry_fee": 1, "payouts": [[1, 1, 50]]}
    json.dump({"contests": {"900002": entry,
                            "900003": {"id": 900003, "name": "no group or date"},
                            "900004": {"id": 900004, "date": "2026-12-09", "draft_group": 999, "name": "no night record"},
                            "900005": {"id": 900005, "date": "2026-12-09", "draft_group": 901, "name": "empty night record"},
                            "900006": {"id": 900006, "date": "2026-12-09", "draft_group": 902, "name": "record, no mirror slate"}}},
              open(E.SUPPLEMENT, "w"))
    open(os.path.join(tmp, "2026-12-09_902.csv"), "w").write("date,draft_group,dk_id,name\n2026-12-09,902,1,A\n")
    old = {"draft_group_id": 900, "start": "2026-12-09T23:00:00+00:00", "contests": [{"id": 1, "name": "old"}]}
    new = {"draft_group_id": 900, "start": "2026-12-10T00:30:00+00:00", "contests": [{"id": 2, "name": "new"}]}
    M = FakeMirror([(T("2026-12-07T12:00:00+00:00"), "too-early", {"slates": [dict(new, start="2026-12-08T00:00:00+00:00")]}),
                    (T("2026-12-08T12:00:00+00:00"), "a", {"slates": [old]}),
                    (T("2026-12-09T12:00:00+00:00"), "b", {"slates": [new, {"draft_group_id": 777, "contests": []}]}),
                    (T("2026-12-10T06:00:00+00:00"), "c", {"slates": [{"draft_group_id": 777, "contests": []}]}),
                    (T("2026-12-11T00:00:00+00:00"), "too-late", {"slates": [dict(new, start="2026-12-12T00:00:00+00:00")]})])

    rows, s, start = E.supplement_slate(M, "900002")
    check("the night record's rows come back", [r["dk_id"] for r in rows or []] == ["100", "101", "102"], rows)
    check("the newest version in the window that lists the draft group (b, not c which lacks it, nor the too-late one)",
          s and s["start"] == new["start"] and start == E.iso(new["start"]), (s, start))
    check("the supplement entry is added after the slate's own contests", s and [c["id"] for c in s["contests"]] == [2, 900002], s)
    check("the mirror's slate itself is not changed", [c["id"] for c in new["contests"]] == [2])
    f_, since, until = M.asked[-1]
    check("the morning file, searched from the day before the date to two days after",
          f_ == "dk_cbb_morning.json" and since == E.iso("2026-12-09T00:00:00Z") - dt.timedelta(days=1)
          and until == E.iso("2026-12-09T00:00:00Z") + dt.timedelta(days=2), M.asked[-1])
    check("an int or str contest id finds the same entry", E.supplement_slate(M, 900002)[1] == s)
    none = (None, None, None)
    check("a contest not in the supplement: nothing", E.supplement_slate(M, "123") == none)
    check("an entry without draft group / date: nothing", E.supplement_slate(M, "900003") == none)
    check("no night record on disk for the draft group: nothing", E.supplement_slate(M, "900004") == none)
    check("an empty night record: nothing", E.supplement_slate(M, "900005") == none)
    check("a night record but no mirror version listing the draft group: nothing", E.supplement_slate(M, "900006") == none)
    os.remove(E.SUPPLEMENT)
    check("no supplement file: nothing", E.supplement_slate(M, "900002") == none)
finally:
    E.DK, E.SUPPLEMENT = REAL["DK"], REAL["SUPPLEMENT"]
    shutil.rmtree(tmp)

print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
