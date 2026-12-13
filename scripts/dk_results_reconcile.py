"""The CBB Results tab's money, reconciled to the standings and fees (2026-12-04, the Results tidy-up).

  python3 scripts/dk_results_reconcile.py --mirror ../br-adp-mirror

For every contest we entered (eval.csv who=mine), recomputed independently of the grade:
  fees  = the lobby entry fee x our entries in the contest's DraftKings standings file
  won   = each of our entries' prize at DraftKings' own Rank, prizes split among entries tied on points (the lobby's
          payout table; contests_supplement.json where the lobby has none)
both under the ticket rule (dk_eval.ticket_rule: a ticket won is $0 back, an entry paid by ticket a $0 fee), and compared with the Results tab's numbers (results.json money: totals, by contest type, per night). Writes
analysis/cbb/dk/results_reconcile/reconcile.md and contests.csv (aggregates and contest names only: no entry ids, no
usernames). A difference is listed with its contests, never smoothed over."""
import argparse, csv, json, os, re, sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dk_contest_type as CT  # noqa: E402
import dk_eval as E  # noqa: E402
import dk_results as DR  # noqa: E402
from nba_daily import Mirror  # noqa: E402

OUT = os.path.join(E.DK, "results_reconcile")
RESULTS = os.path.join(E.DK, "results.json")
CLASS = DR.CLASS_LABEL
TOL = 0.005


def num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def standings_files():
    files = {}
    for p in __import__("glob").glob(os.path.join(E.STANDINGS, "*.csv")):
        m = re.search(r"(\d{6,})", os.path.basename(p))
        if m:
            files[m.group(1)] = p
    return files


def prizes(entries, pay):
    """{rank-ordered index: prize} with ties on points splitting the places they cover."""
    pts = sorted((e["points"] for e in entries), reverse=True)
    first, count = {}, defaultdict(int)
    for i, p in enumerate(pts, 1):
        first.setdefault(p, i)
        count[p] += 1
    return lambda p: sum(pay.get(k, 0.0) for k in range(first[p], first[p] + count[p])) / count[p]


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--mirror", required=True)
    a = ap.parse_args(argv)
    mirror, files = Mirror(a.mirror), standings_files()
    rows = []
    for r in E.read(E.EVAL):
        if r.get("who") != "mine" or num(r.get("fees")) is None:
            continue
        cid = str(r["contest_id"])
        x = {"date": r["date"], "slate": "%s_%s" % (r["date"], r["draft_group"]), "contest_id": cid, "contest": r["contest"],
             "class": CLASS[DR.klass({"type": CT.contest_type(r["contest"], int(num(r.get("entries")) or 0), date=r["date"], fee=r.get("fee"), contest_id=cid), "contest": r["contest"]})],
             "tab_lineups": int(num(r.get("lineups")) or 0), "tab_fees": round(num(r["fees"]), 2), "tab_won": round(num(r.get("dollars_back")) or 0.0, 2),
             "std_lineups": None, "std_fees": None, "std_won": None, "note": ""}
        p = files.get(cid)
        if not p:
            x["note"] = "no standings file"
            rows.append(x)
            continue
        entries, _ = E.standings(p)
        ours = [e for e in entries if e["name"].lower().startswith(E.USER)]
        _, s, _ = E.slate_for(mirror, cid)
        info = E.contest_info(s, cid) or {}
        pay = E.pay_table(info.get("payouts"))
        fee = num(info.get("entry_fee"))
        fee = num(r.get("fee")) if fee is None else fee
        prize = prizes(entries, pay)
        won, fees, _ = E.ticket_rule(cid, r["contest"], fee, len(ours), sum(prize(e["points"]) for e in ours))   # the ticket rule (2026-12-13)
        x.update(std_lineups=len(ours), std_fees=round(fees, 2), std_won=round(won, 2))
        if not pay:
            x["note"] = "no payout table"
        rows.append(x)

    os.makedirs(OUT, exist_ok=True)
    cols = ["date", "slate", "contest_id", "contest", "class", "tab_lineups", "std_lineups", "tab_fees", "std_fees", "tab_won", "std_won", "note"]
    with open(os.path.join(OUT, "contests.csv"), "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols, lineterminator="\n")
        w.writeheader()
        for x in rows:
            w.writerow({k: x[k] for k in cols})

    doc = json.load(open(RESULTS))
    M = doc["money"]

    def tot(rs, k):
        return round(sum((x[k] or 0) for x in rs), 2)

    def line(label, rs, tab_fees, tab_won):
        sf, sw = tot(rs, "std_fees"), tot(rs, "std_won")
        ok = abs(sf - tab_fees) <= TOL and abs(sw - tab_won) <= TOL
        return "| %s | %d | %.2f | %.2f | %+.2f | %.2f | %.2f | %+.2f | %s |" % (
            label, len(rs), tab_fees, sf, sf - tab_fees, tab_won, sw, sw - tab_won, "ok" if ok else "DIFF"), ok

    hdr = ["| | Contests | Tab fees | Standings fees | Diff | Tab won | Standings won | Diff | |", "|---|---|---|---|---|---|---|---|---|"]
    out = ["# CBB Results tab: money reconciled to the standings and fees", "",
           "Generated by `python3 scripts/dk_results_reconcile.py --mirror ../br-adp-mirror` against results.json built %s (through %s). "
           "Tab = the Results tab's numbers (results.json money, from eval.csv who=mine). Standings = recomputed here: the lobby fee x our "
           "entries in the contest's standings file; won = each entry's prize at DraftKings' own rank, ties on points splitting the places "
           "they cover. ok = within $%.3f." % (doc["meta"]["generated"], doc["meta"]["through"], TOL), "", "## Season", ""] + hdr
    l, ok_season = line("Season", rows, M["totals"]["fees"], M["totals"]["won"])
    out.append(l)
    out += ["", "## By contest class", ""] + hdr
    tab_type = {CLASS.get(g["label"], g["label"]): g for g in M["by_type"]}
    for c in [CLASS[k] for k in DR.KLASSES]:
        rs = [x for x in rows if x["class"] == c]
        g = tab_type.get(c) or {"fees": 0, "won": 0}
        out.append(line(c, rs, g["fees"] or 0, g["won"] or 0)[0])
    out += ["", "## By night", ""] + hdr
    tab_night = {s["date"]: s for s in M["series"]}
    bad_nights = []
    for d in sorted({x["date"] for x in rows}):
        rs = [x for x in rows if x["date"] == d]
        t = tab_night.get(d) or {"fees": 0, "won": 0}
        l, ok = line(d, rs, t["fees"] or 0, t["won"] or 0)
        out.append(l)
        if not ok:
            bad_nights.append(d)
    nopay = [x for x in rows if x["note"] == "no payout table"]
    diffs = [x for x in rows if x["std_fees"] is None or abs(x["std_fees"] - x["tab_fees"]) > TOL or abs(x["std_won"] - x["tab_won"]) > TOL
             or x["std_lineups"] != x["tab_lineups"]]
    out += ["", "## Contests that differ (%d of %d)" % (len(diffs), len(rows)), ""]
    if diffs:
        out += ["| Night | Contest | Class | Lineups tab / standings | Fees tab / standings | Won tab / standings | Note |", "|---|---|---|---|---|---|---|"]
        for x in diffs:
            out.append("| %s | %s | %s | %s / %s | %.2f / %s | %.2f / %s | %s |" % (
                x["date"], x["contest"], x["class"], x["tab_lineups"], x["std_lineups"], x["tab_fees"],
                "–" if x["std_fees"] is None else "%.2f" % x["std_fees"], x["tab_won"], "–" if x["std_won"] is None else "%.2f" % x["std_won"], x["note"]))
    else:
        out.append("None.")
    out += ["", "## No payout table (%d contests, counted $0 won)" % len(nopay), "",
            "Neither the lobby nor contests_supplement.json has these contests' payout tables, so they count $0 won in the tab and here.", ""]
    out += ["- %s %s (%s): %d entries, $%.2f fees" % (x["date"], x["contest"].strip(), x["class"], x["std_lineups"] or 0, x["std_fees"] or 0) for x in nopay] or ["None."]
    out += ["", "Season %s; %d of %d nights differ%s." % ("reconciles" if ok_season else "DIFFERS", len(bad_nights),
                                                       len({x['date'] for x in rows}), (": " + ", ".join(bad_nights)) if bad_nights else "")]
    with open(os.path.join(OUT, "reconcile.md"), "w", newline="\n") as f:
        f.write("\n".join(out) + "\n")
    print("\n".join(out))
    CT.report_tally("dk_results_reconcile:")


if __name__ == "__main__":
    main()
