"""NBA review, section 12: is the Live page's sim calibrated? As pre-registered in
analysis/nba/review/review_2026-12-01/prereg_s11_s12.md, on analysis/nba/contests/live_calibration.json (written nightly by
scripts/nba_live_calibration.py: each night's flagship replayed at tip, end of Q1, the half and end of Q3).

  python3 scripts/nba_review_s12.py
"""
import json, math, os, statistics as st

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
PAGE_K = {"0": "3", "0.25": "3", "0.5": "2", "0.75": "2"}      # nba_live.html: 3.0 to a quarter in, 2.0 from the half
STOPS = (("0", "tip"), ("0.25", "end of Q1"), ("0.5", "half"), ("0.75", "end of Q3"))
KS = ("1.6", "2", "3")


def se(v):
    return st.pstdev(v) / math.sqrt(len(v)) if len(v) > 1 else float("nan")


def tag(m, s, same, n):
    if abs(m) > 2 * s and same > n / 2:
        return "PROVEN"
    return "DIRECTIONAL" if n and same >= 0.6 * n else "NOISE"


def main():
    d = json.load(open(os.path.join(ROOT, "analysis", "nba", "contests", "live_calibration.json")))
    N = d["nights"]
    print("Section 12 data: %d nights (%s to %s)\n" % (len(N), min(N), max(N)))
    for src in ("morning", "etr"):
        print("## Usual from %s\n" % ("the morning file" if src == "morning" else "ETR's median"))
        print("| stop | page K | lineups 2%%+ | predicted | actual | ratio (per-night mean ± SE, nights under 1) | flag | best K by log loss | page K − best, per night (k of n page worse) | tag |")
        print("|---|---|---|---|---|---|---|---|---|---|")
        for f, nm in STOPS:
            pk = PAGE_K[f]
            key = lambda k: "%s|%s" % (k, f)
            nights = [x for x in N.values() if src in x and key(pk) in x[src]]
            if not nights:
                print("| %s | %s | – | – | – | – | – | – | – | – |" % (nm, pk)); continue
            # calibration over lineups predicted 2%+ (bands 2-5%, 5-10%, 10-25%, 25-50%, 50%+)
            lin = pred = act = 0; ratios = []
            for x in nights:
                b = x[src][key(pk)]["bands"][2:]
                l_, p_, a_ = sum(r[0] for r in b), sum(r[1] for r in b), sum(r[2] for r in b)
                lin += l_; pred += p_; act += a_
                if p_ > 1:
                    ratios.append(a_ / p_)
            ratio = act / pred if pred else float("nan")
            under = sum(r < 1 for r in ratios)
            flag = ("OVER-confident" if ratio < 0.7 else "UNDER-confident" if ratio > 1.3 else "within 0.7-1.3") if lin >= 300 else "too few"
            if flag.startswith("OVER") and under < 0.6 * len(ratios) or flag.startswith("UNDER") and (len(ratios) - under) < 0.6 * len(ratios):
                flag += " (not consistent across nights)"
            # log loss per lineup by K
            ll = {k: sum(x[src][key(k)]["ll"] for x in nights if key(k) in x[src]) / sum(x[src][key(k)]["n"] for x in nights if key(k) in x[src]) for k in KS}
            best = min(ll, key=ll.get)
            diffs = [x[src][key(pk)]["ll"] / x[src][key(pk)]["n"] - x[src][key(best)]["ll"] / x[src][key(best)]["n"] for x in nights if key(best) in x[src]]
            worse = sum(v > 0 for v in diffs)
            t = "page K is best" if best == pk else tag(st.mean(diffs), se(diffs), worse, len(diffs))
            print("| %s | %s | %d | %.1f%% | %.1f%% | %.2f (%.2f ± %.2f, %d of %d) | %s | %s (%s) | %+.5f ± %.5f (%d of %d) | %s |" % (
                nm, pk, lin, 100 * pred / lin if lin else 0, 100 * act / lin if lin else 0, ratio, st.mean(ratios) if ratios else float("nan"), se(ratios),
                under, len(ratios), flag, best, ", ".join("K %s %.5f" % (k, ll[k]) for k in KS), st.mean(diffs) if diffs else 0, se(diffs) if diffs else 0,
                worse, len(diffs), t))
        print()
        print("Our own lineups at the page's K (pooled; band 2%+):\n")
        print("| stop | our lineups 2%+ | their actual top 1% | the field's 2%+ actual |\n|---|---|---|---|")
        for f, nm in STOPS:
            pk = PAGE_K[f]; k_ = "%s|%s" % (pk, f)
            ml = ma = fl = fa = 0
            for x in N.values():
                if src in x and k_ in x[src]:
                    for r in x[src][k_]["bands"][2:]:
                        fl += r[0]; fa += r[2]; ml += r[3]; ma += r[4]
            print("| %s | %d | %s | %s |" % (nm, ml, "%.1f%%" % (100 * ma / ml) if ml else "–", "%.1f%%" % (100 * fa / fl) if fl else "–"))
        print()


if __name__ == "__main__":
    main()
