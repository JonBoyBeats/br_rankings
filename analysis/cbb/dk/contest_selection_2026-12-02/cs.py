"""CBB contest selection, luck removed (pre-registered in ../contest_selection_2026-12-02.md).
  python3 analysis/cbb/dk/contest_selection_2026-12-02/cs.py --mirror ../br-adp-mirror"""
import argparse, collections, glob, json, math, os, random, re, statistics as st, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "../../../.."))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import dk_eval as E          # noqa: E402
import dk_contest_type as CT  # noqa: E402
from nba_daily import Mirror  # noqa: E402


def num(x):
    try: return float(x)
    except (TypeError, ValueError): return None


def bands(c):
    fee, n, rake, top = c["fee"], c["n"], c["rake"], c["top_share"]
    return {"type": c["type"],
            "fee": "$0.25 or less" if fee <= 0.25 else "$0.26-$1" if fee <= 1 else "$1.01-$5" if fee <= 5 else "$5.01-$20" if fee <= 20 else "over $20",
            "size": "under 100" if n < 100 else "100-499" if n < 500 else "500-999" if n < 1000 else "1,000+",
            "entries": "1 entry" if c["mine_n"] == 1 else "2-19 entries" if c["mine_n"] < 20 else "20+ entries",
            "rake": "under 13%" if rake < 0.13 else "13-15%" if rake <= 0.15 else "over 15%",
            "shape": "1st under 10%" if top < 0.10 else "1st 10-20%" if top <= 0.20 else "1st over 20%"}


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--mirror", required=True); a = ap.parse_args()
    mirror = Mirror(a.mirror)
    ev = E.read(os.path.join(E.DK, "eval.csv"))
    files = {}
    for p in glob.glob(os.path.join(E.STANDINGS, "*.csv")):
        m = re.search(r"(\d{6,})", os.path.basename(p))
        if m: files[m.group(1)] = p
    contests, skipped, my_pct = [], [], collections.defaultdict(list)
    hand = [r for r in ev if r.get("who") == "hand_entries"]
    for r in ev:
        if r.get("who") != "mine" or not num(r.get("fees")):
            continue
        cid = str(r["contest_id"]); slate = "%s_%s" % (r["date"], r["draft_group"])
        p = files.get(cid)
        if not p:
            skipped.append((slate, r["contest"], "no standings file")); continue
        _, s, _ = E.slate_for(mirror, cid)
        info = E.contest_info(s, cid) or {}
        pay = E.pay_table(info.get("payouts"))
        if not pay:
            skipped.append((slate, r["contest"], "no payout table")); continue
        entries, _ = E.standings(p)
        n = len(entries)
        ours = [e for e in entries if e["name"].lower().startswith(E.USER)]
        if not n or not ours:
            skipped.append((slate, r["contest"], "no entries of ours in standings")); continue
        fee = num(info.get("entry_fee")) or num(r.get("fee")) or 0
        curve = [pay.get(i, 0.0) for i in range(1, n + 1)]
        prizes = num(info.get("prizes")) or sum(pay.values())
        pool_fees = n * fee          # the field that actually played (standings rows); the lobby count is a snapshot
        for e in ours:
            my_pct[slate].append((e["rank"] - 1) / max(1, n - 1))
        c = {"slate": slate, "date": r["date"], "contest": r["contest"], "type": CT.contest_type(r["contest"], int(num(r.get("entries")) or n)),
             "fee": fee, "n": n, "curve": curve, "mine_n": len(ours), "fees": num(r["fees"]), "won": num(r.get("dollars_back")) or 0.0,
             "rake": 1 - prizes / pool_fees if pool_fees else 0, "top_share": pay.get(1, 0) / prizes if prizes else 0,
             "upct": [(e["rank"] - 1) / max(1, n - 1) for e in ours]}
        c["g"] = bands(c); contests.append(c)
    nights = sorted(my_pct)
    allp = [u for d in nights for u in my_pct[d]]
    def ev_roi(sample, x):
        return st.mean(x["curve"][min(x["n"] - 1, int(round(u * (x["n"] - 1))))] for u in sample) / x["fee"] - 1
    def pooled(xs, sample):
        w = sum(x["fees"] for x in xs); return sum(x["fees"] * ev_roi(sample, x) for x in xs) / w if w else None
    rnd = random.Random(11)
    boots = [[u for d in [rnd.choice(nights) for _ in nights] for u in my_pct[d]] for _ in range(200)]
    def q(v, p): v = sorted(v); return v[int(p * len(v))] if p < 0.5 else v[int(p * len(v)) - 1]
    print("Data: %d contests on %d slates; our entries %d; skill sample %d finish percentiles (mean %.3f vs the field's 0.500)" % (
        len(contests), len(nights), sum(c["mine_n"] for c in contests), len(allp), st.mean(allp)))
    print("Excluded: %d contests: %s\n" % (len(skipped), "; ".join("%s %s (%s)" % s for s in skipped) or "none"))
    mains = [c for c in contests if c["type"] == "main"]
    out = {}
    for dim, order in [("type", ["main", "flagship", "qualifier", "other"]), ("fee", None), ("size", ["under 100", "100-499", "500-999", "1,000+"]),
                       ("entries", ["1 entry", "2-19 entries", "20+ entries"]), ("rake", ["under 13%", "13-15%", "over 15%"]),
                       ("shape", ["1st under 10%", "1st 10-20%", "1st over 20%"])]:
        g = collections.defaultdict(list)
        for c in contests: g[c["g"][dim]].append(c)
        print("## By %s\n" % dim)
        print("| group | contests / entries / nights | fees | net | realized ROI | luck-removed ROI (80%) | luck | field baseline (−rake) | our edge | our finish pct (lower = better; field 0.50) | own-finishes ROI | vs mains, luck-removed (80%) | tag |")
        print("|---|---|---|---|---|---|---|---|---|---|---|---|---|")
        for k in (order or sorted(g)):
            xs = g.get(k)
            if not xs: continue
            fees = sum(x["fees"] for x in xs); won = sum(x["won"] for x in xs)
            lr = pooled(xs, allp); bs = [pooled(xs, b) for b in boots]
            base = sum(x["fees"] * (-x["rake"]) for x in xs) / fees
            nn = len({x["slate"] for x in xs}); fp = st.mean(u for x in xs for u in x["upct"])
            own = pooled(xs, [u for x in xs for u in x["upct"]])     # the group's own finishes through its own curves
            vs, tag = "", ""
            if dim != "type" or k != "main":
                d = [pooled(xs, b) - pooled(mains, b) for b in boots]
                lo, hi = q(d, 0.1), q(d, 0.9)
                vs = "%+.0f%% (%+.0f to %+.0f)" % (100 * (lr - pooled(mains, allp)), 100 * lo, 100 * hi)
                tag = "too few nights" if nn < 5 else ("PROVEN %s" % ("better" if lo > 0 else "worse") if (lo > 0 or hi < 0) and nn >= 10 else
                      "DIRECTIONAL %s" % ("better" if lo > 0 else "worse") if (lo > 0 or hi < 0) else "NOISE")
            row = (k, len(xs), sum(x["mine_n"] for x in xs), nn, fees, won - fees, 100 * (won / fees - 1), 100 * lr, 100 * q(bs, .1), 100 * q(bs, .9),
                   100 * ((won / fees - 1) - lr), 100 * base, 100 * (lr - base), fp)
            print("| %s | %d / %d / %d | $%.0f | %+.0f | %+.0f%% | %+.0f%% (%+.0f to %+.0f) | %+.0f pts | %+.0f%% | %+.0f pts | %.2f | %+.0f%% | %s | %s |" % (row + (100 * own, vs or "–", tag or "base")))
            out.setdefault(dim, {})[k] = {"contests": len(xs), "entries": row[2], "nights": nn, "fees": round(fees, 2), "net": round(won - fees, 2),
                                         "realized_roi": round(row[6], 1), "lr_roi": round(row[7], 1), "lr80": [round(row[8], 1), round(row[9], 1)],
                                         "baseline": round(row[11], 1), "edge": round(row[12], 1), "finish_pct": round(fp, 3), "own_roi": round(100 * own, 1), "vs_mains": vs, "tag": tag}
        print()
    # last 7 20+ nights
    big = sorted({c["slate"] for c in contests if c["mine_n"] >= 20})[-7:]
    xs = [c for c in contests if c["slate"] in big and c["mine_n"] >= 20]
    if xs:
        fees = sum(x["fees"] for x in xs); won = sum(x["won"] for x in xs)
        print("Last 7 slates with a 20+ contest (%s): %d contests, fees $%.0f, net %+.0f, realized %+.0f%%, luck-removed %+.0f%%, finish pct %.2f\n" % (
            ", ".join(big), len(xs), fees, won - fees, 100 * (won / fees - 1), 100 * pooled(xs, allp), st.mean(u for x in xs for u in x["upct"])))
    # hand builds (realized only: their ranks aren't separable from page entries in the standings)
    hf = sum(num(h.get("fees")) or 0 for h in hand); hw = sum(num(h.get("dollars_back")) or 0 for h in hand)
    print("Hand builds (realized only; graded apart in eval.csv, no separable ranks): %d lineups, fees $%.0f, won $%.0f, ROI %s\n" % (
        sum(int(num(h.get("lineups")) or 0) for h in hand), hf, hw, "%+.0f%%" % (100 * (hw / hf - 1)) if hf else "–"))
    # skill vs mix
    tf = sum(c["fees"] for c in contests); tw = sum(c["won"] for c in contests)
    lr_all = pooled(contests, allp); bs_all = [pooled(contests, b) for b in boots]
    base_all = sum(c["fees"] * (-c["rake"]) for c in contests) / tf
    print("## Skill vs mix\n")
    print("Actual mix: realized %+.1f%%, luck-removed %+.1f%% (80%%: %+.1f to %+.1f); rake (field baseline) %+.1f%%; skill (edge) %+.1f pts; luck %+.1f pts" % (
        100 * (tw / tf - 1), 100 * lr_all, 100 * q(bs_all, .1), 100 * q(bs_all, .9), 100 * base_all, 100 * (lr_all - base_all), 100 * ((tw / tf - 1) - lr_all)))
    for k in ["main", "flagship", "qualifier", "other"]:
        xs = [c for c in contests if c["type"] == k]
        if xs:
            bs = [pooled(xs, b) for b in boots]
            print("Our whole season's finishes, played only in our %s contests: %+.1f%% (80%%: %+.1f to %+.1f)" % (k, 100 * pooled(xs, allp), 100 * q(bs, .1), 100 * q(bs, .9)))
    json.dump({"summary": {"realized": round(100 * (tw / tf - 1), 1), "lr": round(100 * lr_all, 1), "rake": round(100 * base_all, 1),
               "skill": round(100 * (lr_all - base_all), 1), "luck": round(100 * ((tw / tf - 1) - lr_all), 1)}, "cuts": out, "excluded": skipped},
              open(os.path.join(HERE, "cs.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
