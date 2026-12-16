"""The late swap money line (scripts/dk_eval.py swapmoney, swap_money.csv): python3 tests/dk_swap_money.py

Made-up rows: cash leaves ticket contests at $0 (the ticket rule), ticket value adds them back; the last night and the
season; then the committed swap_money.csv files: the columns, and no entry ID or lineup in them."""
import csv, os, re, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import dk_eval as E  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


def row(date, delta, ticket=0, sw=1, pts=(100, 110)):
    return {"date": date, "delta": str(delta), "ticket": str(ticket), "swapped_entries": str(sw), "noswap_pts": str(pts[0]), "entered_pts": str(pts[1])}


rows = [row("2026-12-01", 10), row("2026-12-01", 150, ticket=1), row("2026-12-02", -4.5, sw=3, pts=(200, 190)), row("2026-12-02", 20, ticket=1)]
line = E.swap_money_line(rows)
check("last night cash excludes the ticket", "2026-12-02 $-4.50 cash, $+15.50 with ticket value, +0 DK points (2 contests, 4 swapped entries)" in line, line)
check("season both ways", "season $+5.50 cash, $+175.50 with ticket value, +20 DK points (4 contests, 6 swapped entries) (2 nights)" in line, line)
check("empty", "none graded yet" in E.swap_money_line([]))

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "analysis")
for sport in ("cbb", "nba"):
    p = os.path.join(root, sport, "dk", "swap_money.csv")
    if not os.path.exists(p):
        continue
    text = open(p).read()
    rs = list(csv.DictReader(open(p)))
    check("%s columns" % sport, list(rs[0].keys()) == E.SWAP_MONEY_COLS if rs else True)
    check("%s delta = entered - noswap" % sport, all(abs(float(r["delta"]) - (float(r["entered_dollars"]) - float(r["noswap_dollars"]))) < 0.011 for r in rs))
    check("%s nothing private" % sport, not re.search(r"\b\d{10,}\b|@|jonboy|jonthn", text, re.I))

print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
