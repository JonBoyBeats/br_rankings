"""Apply the ticket rule to the graded rows (2026-12-13, Jon via the hub), once:

  python3 scripts/dk_ticket_pnl.py

eval.csv who=mine: a ticket won in a qualifier / satellite goes from dollars_back to ticket_value (face; display / eval
only), and the entries paid for with a ticket (dk_eval.TICKET_ENTRIES) cost a $0 fee. Adds the ticket_value column
(blank on every other row). Every change is printed. The nightly grade applies the same rule (dk_eval.ticket_rule)."""
import csv, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dk_eval as E  # noqa: E402


def main():
    with open(E.EVAL, newline="") as f:
        rd = csv.DictReader(f)
        cols, rows = rd.fieldnames, list(rd)
    if "ticket_value" in cols:
        print("eval.csv already has ticket_value: nothing to do")
        return
    cols = cols + ["ticket_value"]
    db = df = 0.0
    for r in rows:
        r["ticket_value"] = ""
        if r.get("who") != "mine" or E.num(r.get("fees")) is None:
            continue
        won, fee, k = E.num(r.get("dollars_back")) or 0.0, E.num(r.get("fee")) or 0.0, int(E.num(r.get("lineups")) or 0)
        nb, nf, tv = E.ticket_rule(r["contest_id"], r["contest"], fee, k, won)
        if abs(nb - won) > 0.005 or abs(nf - E.num(r["fees"])) > 0.005 or tv not in ("", 0, 0.0):
            print("  %s %s %s: back %.2f -> %.2f, fees %.2f -> %.2f, ticket_value %s" % (r["date"], r["contest_id"], r["contest"], won, nb, E.num(r["fees"]), nf, tv))
            db += nb - won
            df += nf - E.num(r["fees"])
        if nb != won:
            r["dollars_back"] = repr(nb)
        if abs(nf - E.num(r["fees"])) > 0.005:
            r["fees"] = repr(nf)
        r["ticket_value"] = "" if tv == "" else repr(tv)
    with open(E.EVAL, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols)          # csv's default \r\n, as the nightly grade writes it
        w.writeheader()
        w.writerows(rows)
    print("who=mine: back %+.2f, fees %+.2f, net %+.2f" % (db, df, db - df))


if __name__ == "__main__":
    main()
