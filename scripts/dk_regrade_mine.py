"""Regrade our own entries' dollars (eval.csv who=mine) the way DraftKings pays (2026-12-04, the operator):

  python3 scripts/dk_regrade_mine.py --mirror ../br-adp-mirror

Each of our entries is paid its prize with entries tied on points splitting the places they cover (dk_eval.split_prize;
the grade paid a tied entry its rank's full place), from the lobby's payout table or contests_supplement.json. Only
dollars_back on who=mine rows changes (top 10 / cash / the other portfolios' rows stay as graded); every change is printed.
Run once; the nightly grade does the same from 2026-12-04."""
import argparse, csv, glob, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dk_eval as E  # noqa: E402
from nba_daily import Mirror  # noqa: E402


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--mirror", required=True)
    a = ap.parse_args(argv)
    mirror = Mirror(a.mirror)
    files = {}
    for p in glob.glob(os.path.join(E.STANDINGS, "*.csv")):
        m = re.search(r"(\d{6,})", os.path.basename(p))
        if m:
            files[m.group(1)] = p
    with open(E.EVAL, newline="") as f:
        rd = csv.DictReader(f)
        cols, rows = rd.fieldnames, list(rd)
    changed, before, after = 0, 0.0, 0.0
    for r in rows:
        if r.get("who") != "mine" or E.num(r.get("fees")) is None:
            continue
        p = files.get(str(r["contest_id"]))
        if not p:
            continue
        entries, _ = E.standings(p)
        field = sorted((e["points"] for e in entries), reverse=True)
        _, s, _ = E.slate_for(mirror, str(r["contest_id"]))
        pay = E.pay_table((E.contest_info(s, str(r["contest_id"])) or {}).get("payouts"))
        won = round(sum(E.split_prize(e["points"], field, pay) for e in entries if e["name"].lower().startswith(E.USER)), 2)
        old = E.num(r.get("dollars_back")) or 0.0
        before += old
        after += won
        if abs(won - old) > 0.005:
            changed += 1
            print("  %s %s: %.2f -> %.2f" % (r["date"], r["contest"], old, won))
            r["dollars_back"] = repr(won)
    with open(E.EVAL, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols)          # csv's default \r\n, as the nightly grade writes it
        w.writeheader()
        w.writerows(rows)
    print("who=mine: %d rows changed; won %.2f -> %.2f (%+.2f)" % (changed, before, after, after - before))


if __name__ == "__main__":
    main()
