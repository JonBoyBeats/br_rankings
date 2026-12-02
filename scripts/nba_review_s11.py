"""NBA review, section 11: which Underdog contests make money once luck is taken out, as pre-registered in
analysis/nba/review/review_2026-12-01/prereg_s11_s12.md.

  python3 scripts/nba_review_s11.py
"""
import collections, math, os, random, statistics as st, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_contests as NC        # noqa: E402
import nba_money as M            # noqa: E402

ME = "jonboybeats"


def group_keys(c, n):
    t = c["title"].strip()
    typ = t if t in M.FEES else "flagships"
    fee = c["fee"]
    return {"type": typ, "fee": "$3-5" if fee <= 5 else "$10-25" if fee <= 25 else "$100",
            "size": "under 2,000" if n < 2000 else "2,000-10,000" if n <= 10000 else "over 10,000", "pod": "%s-drafter" % c["pod_size"]}


def main():
    contests = []
    my_pct = collections.defaultdict(list)                   # night -> our finish percentiles
    for date in sorted({c["date"] for c in NC.load_contests()}):
        cs, teams = NC.load_night(date)
        for c in cs:
            ts = teams.get(c["contest_id"]) or []
            if not ts:
                continue
            c = dict(c); c["fee"] = M.fee_of(c, ts)
            n = len(ts)
            pay = {}
            for t in sorted(ts, key=lambda t: int(t["place"])):
                pay.setdefault(int(t["place"]), float(t.get("payout") or 0))
            curve, last = [], 0.0
            for p in range(1, n + 1):                         # places tied in the export: the payout of the place at or above
                last = pay.get(p, last if p > 1 else 0.0)
                curve.append(last)
            mine = [t for t in ts if t.get("username") == ME]
            for t in mine:
                my_pct[date].append((int(t["place"]) - 1) / max(1, n - 1))
            contests.append({"date": date, "c": c, "n": n, "curve": curve, "prizes": sum(float(t.get("payout") or 0) for t in ts),
                             "mine_n": len(mine), "mine_won": sum(float(t.get("payout") or 0) for t in mine), "g": group_keys(c, n)})
    nights = sorted(my_pct)
    def ev_roi(sample, x):
        ev = st.mean(x["curve"][min(x["n"] - 1, int(round(u * (x["n"] - 1))))] for u in sample)
        return ev / x["c"]["fee"] - 1
    allp = [u for d in nights for u in my_pct[d]]
    print("Section 11 data: %d contests, %d nights; our teams %d (skill sample: their finish percentiles, %d nights)\n" % (
        len(contests), len({x["date"] for x in contests}), sum(x["mine_n"] for x in contests), len(nights)))
    rnd = random.Random(11)
    boots = []
    for _ in range(200):
        ns = [rnd.choice(nights) for _ in nights]
        boots.append([u for d in ns for u in my_pct[d]])
    for dim in ("type", "fee", "size", "pod"):
        print("## By %s\n" % dim)
        print("| group | contests (nights) | our entries | our fees | net $ | realized ROI | per-night ROI mean ± SE (nights in profit) | luck-removed ROI (80% range) | field baseline (rake) | our edge | vs flagships (80% range) |")
        print("|---|---|---|---|---|---|---|---|---|---|---|")
        groups = collections.defaultdict(list)
        for x in contests:
            groups[x["g"][dim]].append(x)
        flag = groups.get("flagships") if dim == "type" else None
        def pooled_roi(xs, sample):
            w = sum(x["c"]["fee"] for x in xs)
            return sum(x["c"]["fee"] * ev_roi(sample, x) for x in xs) / w if w else None
        for g, xs in sorted(groups.items(), key=lambda kv: -len(kv[1])):
            fees = sum(x["mine_n"] * x["c"]["fee"] for x in xs); won = sum(x["mine_won"] for x in xs)
            per = collections.defaultdict(lambda: [0.0, 0.0])
            for x in xs:
                per[x["date"]][0] += x["mine_n"] * x["c"]["fee"]; per[x["date"]][1] += x["mine_won"]
            pr = [w_ / f_ - 1 for f_, w_ in per.values() if f_]
            lr = pooled_roi(xs, allp)
            bs = sorted(pooled_roi(xs, b) for b in boots)
            base = sum(x["prizes"] for x in xs) / sum(x["n"] * x["c"]["fee"] for x in xs) - 1
            vs = ""
            if flag is not None and g != "flagships":
                d = sorted(pooled_roi(xs, b) - pooled_roi(flag, b) for b in boots)
                lo, hi = d[int(0.1 * len(d))], d[int(0.9 * len(d)) - 1]
                nn = len({x["date"] for x in xs})
                tag = ("favoured" if lo > 0 else "avoid" if hi < 0 else "NOISE") if nn >= 5 else "too few nights"
                vs = "%+.0f%% (%+.0f to %+.0f), %s" % (100 * (lr - pooled_roi(flag, allp)), 100 * lo, 100 * hi, tag)
            print("| %s | %d (%d) | %d | $%.0f | %+.0f | %s | %s | %+.0f%% (%+.0f to %+.0f) | %+.0f%% | %+.0f pts | %s |" % (
                g, len(xs), len({x["date"] for x in xs}), sum(x["mine_n"] for x in xs), fees, won - fees,
                "%+.0f%%" % (100 * (won / fees - 1)) if fees else "–",
                "%+.0f%% ± %.0f (%d of %d)" % (100 * st.mean(pr), 100 * st.pstdev(pr) / math.sqrt(len(pr)) if len(pr) > 1 else float("nan"), sum(r > 0 for r in pr), len(pr)) if pr else "–",
                100 * lr, 100 * bs[int(0.1 * len(bs))], 100 * bs[int(0.9 * len(bs)) - 1], 100 * base, 100 * (lr - base), vs))
        print()
    tf = sum(x["mine_n"] * x["c"]["fee"] for x in contests); tw = sum(x["mine_won"] for x in contests)
    print("Season, all Underdog contests: fees $%.0f, won $%.0f, net %+.0f, ROI %+.1f%%; luck-removed ROI over our mix %+.1f%%" % (
        tf, tw, tw - tf, 100 * (tw / tf - 1), 100 * sum(x["mine_n"] * x["c"]["fee"] * ev_roi(allp, x) for x in contests) / tf))


if __name__ == "__main__":
    main()
