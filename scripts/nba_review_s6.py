"""NBA review section 6: your tiers and ordering rules, as pre-registered in
analysis/nba/review/review_2026-12-01/prereg_s6.md. Built on the morning report's definitions (scripts/nba_report.py):
its player pool per window, decision pairs (ADP within 4 picks), and who played.

  python3 scripts/nba_review_s6.py
"""
import math, os, statistics as st, sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_report as R   # noqa: E402

BANDS = (("Top 12", 12), ("Top 36", 36), ("Top 60", 60), ("Full field", None))
WIN = {"am": (R.AM, "am_rank", "am_built", "am_tier", "injury_am"), "pm": (R.PM, "pm_rank", "pm_built", "pm_tier", "injury")}
TGT = {"actual": lambda r: r["actual"], "ETR final": lambda r: r["etr_last"],
       "closing ADP": lambda r: None if r["adp_close"] is None else -r["adp_close"]}


def se(v):
    return st.pstdev(v) / math.sqrt(len(v)) if len(v) > 1 else float("nan")


def summ(per):
    """per: {slate: (wins, losses)} -> a table cell: per-slate rate (slates with 3+ pairs) mean ± SE, k of n above 50%,
    pooled rate and pairs, and the tag."""
    w = sum(a for a, _ in per.values()); l = sum(b for _, b in per.values())
    rates = [a / (a + b) for a, b in per.values() if a + b >= 3]
    if not rates:
        return "– (%d pairs)" % (w + l), ""
    m, s = st.mean(rates), se(rates)
    above, below = sum(x > 0.5 for x in rates), sum(x < 0.5 for x in rates)
    same = above if m > 0.5 else below
    tag = "PROVEN" if abs(m - 0.5) > 2 * s and same > len(rates) / 2 else "DIRECTIONAL" if same >= 0.6 * len(rates) else "NOISE"
    if len(rates) < 5:                 # presentation guard (added after the run): no tag on under 5 slates
        tag = "too few slates"
    elif tag != "NOISE":
        tag += " (for you)" if m > 0.5 else " (against you)"
    return "%.0f%% ± %.0f (%d of %d slates above 50%%; pooled %.0f%% of %d)" % (
        100 * m, 100 * s, above, len(rates), 100 * w / (w + l) if w + l else 0, w + l), tag


def band_rank(p, bar):
    return {id(r): i + 1 for i, r in enumerate(sorted(p, key=lambda r: r[bar["adp"]]))}


def in_band(br, r, lim):
    return lim is None or br[id(r)] <= lim


def disagree_pairs(p, ka, kb, bar):
    """Decision pairs a and b order differently: (x, y) with x the one a puts first."""
    out = []
    for i in range(len(p)):
        for j in range(i + 1, len(p)):
            x, y = p[i], p[j]
            if not R.is_decision(x, y, bar):
                continue
            a1, a2, b1, b2 = ka(x), ka(y), kb(x), kb(y)
            if None in (a1, a2, b1, b2) or (a1 - a2) * (b1 - b2) >= 0:
                continue
            out.append((x, y) if a1 > a2 else (y, x))
    return out


def grade(pairs, tgt):
    w = l = 0
    for x, y in pairs:
        a, b = TGT[tgt](x), TGT[tgt](y)
        if a is None or b is None or a == b:
            continue
        w += a > b; l += a < b
    return w, l


def section_a(slates):
    print("## (a) Your board against the straight orders (decision pairs where they disagree: how often yours was right)\n")
    for half in ("am", "pm"):
        bar, rk, _, _, _ = WIN[half]
        you, others = bar["sources"][0], bar["sources"][1:]
        tgts = ("actual", "ETR final") if half == "am" else ("actual",)
        print("**%s**\n" % ("Morning: your AM ranks" if half == "am" else "Afternoon: your PM ranks"))
        print("| against | graded on | band | your board right | tag |\n|---|---|---|---|---|")
        for o in others:
            for tg in tgts:
                for bname, lim in BANDS:
                    per = {}
                    for x in slates:
                        p = R.pool(x["rows"], bar)
                        if not p:
                            continue
                        br = band_rank(p, bar)
                        q = [r for r in p if in_band(br, r, lim)]
                        prs = disagree_pairs(q, you.key(x["rows"]), o.key(x["rows"]), bar)
                        if prs:
                            per[x["date"]] = grade(prs, tg)
                    c, t = summ(per)
                    print("| %s | %s | %s | %s | %s |" % (o.label, tg, bname, c, t))
        if half == "pm":
            print("\n(PM against ETR's final: ETR is one of the orders, so it's right by definition; see ours and ADP against it below.)")
            print("\n| order | graded on ETR final | band | ours or ADP right vs your PM board |\n|---|---|---|---|")
            for o in others[1:]:
                for bname, lim in BANDS:
                    per = {}
                    for x in slates:
                        p = R.pool(x["rows"], bar)
                        if not p:
                            continue
                        br = band_rank(p, bar)
                        q = [r for r in p if in_band(br, r, lim)]
                        prs = disagree_pairs(q, o.key(x["rows"]), you.key(x["rows"]), bar)
                        if prs:
                            per[x["date"]] = grade(prs, "ETR final")
                    print("| %s | ETR final | %s | %s |" % (o.label, bname, summ(per)[0]))
        print()
        # value: Spearman of each order with the target inside each band; your board minus each straight order
        print("Value: Spearman with the target inside the band, per slate; your board minus the order (mean ± SE, k of n slates yours higher)\n")
        print("| graded on | band | " + " | ".join("you − " + o.label for o in others) + " |\n|---|---|" + "---|" * len(others))
        for tg in tgts:
            for bname, lim in BANDS:
                cells = []
                for o in others:
                    diffs = []
                    for x in slates:
                        p = R.pool(x["rows"], bar)
                        if not p:
                            continue
                        br = band_rank(p, bar)
                        ky, ko = you.key(x["rows"]), o.key(x["rows"])
                        q = [r for r in p if in_band(br, r, lim) and ky(r) is not None and ko(r) is not None and TGT[tg](r) is not None]
                        if len(q) < 5:
                            continue
                        t = R.ranks([TGT[tg](r) for r in q])
                        cy, co = R.corr(R.ranks([ky(r) for r in q]), t), R.corr(R.ranks([ko(r) for r in q]), t)
                        if cy is not None and co is not None:
                            diffs.append(cy - co)
                    cells.append("%+.3f ± %.3f (%d of %d)" % (st.mean(diffs), se(diffs), sum(d > 0 for d in diffs), len(diffs)) if diffs else "–")
                print("| %s | %s | %s |" % (tg, bname, " | ".join(cells)))
        print()


def section_c(slates):
    print("## (c) Your hand moves against the button's build (untagged decision pairs, credited to the bigger move)\n")
    for half in ("am", "pm"):
        bar, rk, built, tcol, tag = WIN[half]
        takes = []          # (date, direction, band rank, tier, x first, y)
        for x in slates:
            rows = x["rows"]
            if not any(r[built] is not None for r in rows):
                continue
            p = [r for r in R.pool(rows, bar) if r[rk] is not None and r[built] is not None]
            br = band_rank(p, bar)
            for a, b in disagree_pairs(p, lambda r: -r[rk], lambda r: -r[built], bar):
                if a.get(tag) or b.get(tag):
                    continue
                ma, mb = a[built] - a[rk], b[built] - b[rk]
                mover, d = (a, "up") if abs(ma) >= abs(mb) else (b, "down")
                takes.append((x["date"], d, br[id(mover)], mover.get(tcol), a, b))
        nights = len({t[0] for t in takes})
        print("**%s**: %d takes over %d nights\n" % ("Morning" if half == "am" else "Afternoon", len(takes), nights))
        print("| split | takes | right on actual | right on ETR final | right on closing ADP |\n|---|---|---|---|---|")
        splits = [("All", lambda t: True), ("Moved up", lambda t: t[1] == "up"), ("Moved down", lambda t: t[1] == "down")]
        splits += [("Mover in the " + b.lower(), lambda t, lim=lim: lim is None or t[2] <= lim) for b, lim in BANDS[:3]]
        splits += [("Mover in T%d" % k, lambda t, k=k: t[3] is not None and int(t[3]) == k) for k in range(1, 6)]
        splits += [("Below the tier lines", lambda t: t[3] is None)]
        for name, fn in splits:
            sel = [t for t in takes if fn(t)]
            if not sel:
                continue
            cells = []
            for tg in ("actual", "ETR final", "closing ADP"):
                per = defaultdict(lambda: [0, 0])
                for t in sel:
                    a, b = TGT[tg](t[4]), TGT[tg](t[5])
                    if a is None or b is None or a == b:
                        continue
                    per[t[0]][0 if a > b else 1] += 1
                c, g = summ({d: tuple(v) for d, v in per.items()})
                cells.append("%s %s" % (c, g))
            print("| %s | %d | %s |" % (name, len(sel), " | ".join(cells)))
        print()


def section_d(slates):
    print("## (d) Tier edges, and late tiers against early ones\n")
    for half in ("am", "pm"):
        bar, rk, _, tcol, _ = WIN[half]
        tgts = ("actual", "ETR final") if half == "am" else ("actual",)
        edge, inner = {tg: {} for tg in tgts}, {tg: {} for tg in tgts}
        for x in slates:
            p = sorted([r for r in R.pool(x["rows"], bar) if r[rk] is not None and r.get(tcol) is not None], key=lambda r: r[rk])
            for tg in tgts:
                e = [0, 0]; n = [0, 0]
                for a, b in zip(p, p[1:]):
                    va, vb = TGT[tg](a), TGT[tg](b)
                    if va is None or vb is None or va == vb:
                        continue
                    box = e if int(b[tcol]) > int(a[tcol]) else n
                    box[0 if va > vb else 1] += 1
                if sum(e):
                    edge[tg][x["date"]] = tuple(e)
                if sum(n):
                    inner[tg][x["date"]] = tuple(n)
        print("**%s**: adjacent pairs in your order (the one above right?)\n" % ("Morning" if half == "am" else "Afternoon"))
        print("| graded on | tier edges (last of T, first of T+1) | inside a tier | \n|---|---|---|")
        for tg in tgts:
            print("| %s | %s | %s |" % (tg, " ".join(summ(edge[tg])), " ".join(summ(inner[tg]))))
        print()
        # late vs early tiers: (a)'s test with both players in the same tier
        you, others = bar["sources"][0], bar["sources"][1:]
        print("By tier (both players in the tier), your board right against each order, on actual:\n")
        print("| tier | " + " | ".join(o.label for o in others) + " |\n|---|" + "---|" * len(others))
        for k in range(1, 6):
            cells = []
            for o in others:
                per = {}
                for x in slates:
                    q = [r for r in R.pool(x["rows"], bar) if r.get(tcol) is not None and int(r[tcol]) == k]
                    prs = disagree_pairs(q, you.key(x["rows"]), o.key(x["rows"]), bar)
                    if prs:
                        per[x["date"]] = grade(prs, "actual")
                cells.append(" ".join(summ(per)))
            print("| T%d | %s |" % (k, " | ".join(cells)))
        print()


def section_e(slates):
    print("## (e) Your AM order (before ETR) against your PM order, on the same players (closing-ADP decision pairs)\n")
    bar = R.PM
    print("| band | PM order right on actual | tag |\n|---|---|---|")
    for bname, lim in BANDS:
        per = {}
        for x in slates:
            p = [r for r in R.pool(x["rows"], bar) if r["am_rank"] is not None and r["pm_rank"] is not None]
            if not p:
                continue
            br = band_rank(p, bar)
            q = [r for r in p if in_band(br, r, lim)]
            prs = disagree_pairs(q, lambda r: -r["pm_rank"], lambda r: -r["am_rank"], bar)
            if prs:
                per[x["date"]] = grade(prs, "actual")
        c, t = summ(per)
        print("| %s | %s | %s |" % (bname, c, t))
    print()


def section_r(slates):
    """Added 2026-12-01 at the operator's request (after section 6): (r) ETR's last upload rounded to whole points, ADP
    order within the same whole number, beside ETR straight (decimals) and your PM board, PM decision pairs."""
    bar = R.PM
    etr = lambda r: r["etr_last"]
    rnd = lambda r: None if r["etr_last"] is None or r["adp_close"] is None else (int(r["etr_last"] + 0.5), -r["adp_close"])
    def k_r(rows):
        return lambda r: None if rnd(r) is None else rnd(r)[0] * 1000 + rnd(r)[1]      # whole points first, then earlier ADP
    print("## (r) ETR rounded to whole points, ADP within ties: PM decision pairs, on actual\n")
    print("| comparison | band | first-named order right | tag |\n|---|---|---|---|")
    for name, ka, kb in (("rounded vs straight (where they differ: inside one whole number)", k_r, lambda rows: etr),
                         ("rounded vs your PM board", k_r, lambda rows: (lambda r: None if r["pm_rank"] is None else -r["pm_rank"])),
                         ("straight vs your PM board", lambda rows: etr, lambda rows: (lambda r: None if r["pm_rank"] is None else -r["pm_rank"]))):
        for bname, lim in BANDS:
            per = {}
            for x in slates:
                p = [r for r in R.pool(x["rows"], bar) if r["etr_last"] is not None]
                if not p:
                    continue
                br = band_rank(p, bar)
                q = [r for r in p if in_band(br, r, lim)]
                prs = disagree_pairs(q, ka(x["rows"]), kb(x["rows"]), bar)
                if prs:
                    per[x["date"]] = grade(prs, "actual")
            c, t = summ(per)
            print("| %s | %s | %s | %s |" % (name, bname, c, t))
    print()


def main():
    slates = R.load()
    have = lambda c: sum(1 for x in slates if any(r[c] is not None for r in x["rows"]))
    print("Section 6 data: %d slates; AM ranks on %d, PM ranks on %d; the build (hand moves) on %d AM and %d PM; tiers on %d AM and %d PM\n" % (
        len(slates), have("am_rank"), have("pm_rank"), have("am_built"), have("pm_built"), have("am_tier"), have("pm_tier")))
    section_a(slates)
    section_c(slates)
    section_d(slates)
    section_e(slates)
    section_r(slates)


if __name__ == "__main__":
    main()
