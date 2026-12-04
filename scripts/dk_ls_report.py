"""LATE SWAP LS1 / LS2 write-up (2026-12-04): the graded nights of scripts/dk_ls.py into the pre-registered tables and
rule-5 tags (battle-royale-research analysis/cbb/dk/lateswap_prereg_2026-12-04.md). Aggregates only.

  python3 scripts/dk_ls.py report [--brr ../battle-royale-research]
"""
import collections, csv, json, os, random
import statistics as S

import dk_ls as D

SEEDS = (11, 12)
LAST = "2026-12-03"


def night(d, sel=lambda c: True):
    """One slate's measures, the average break: per break, our entries' payout difference summed over the contests
    (sel picks contests), then the mean over breaks; points and finish percentile per entry-break."""
    cl = {c["id"]: c["cls"] for c in d["contests"]}
    rs = [r for r in d["rows"] if sel(cl[r["cid"]])]
    if not rs:
        return None
    ks = sorted({r["k"] for r in rs})
    dpay = S.mean(sum(r["pay1"] - r["pay0"] for r in rs if r["k"] == k) for k in ks)
    sw = [s for r in rs for s in r["swaps"]]
    nws = [r for r in rs if r["n_sw"] and all(s["news"] for s in r["swaps"])]
    prj = [r for r in rs if r["n_sw"] and not all(s["news"] for s in r["swaps"])]
    dnp = [r for r in rs if any(s.get("dnp") for s in r["swaps"])]
    rest = [r for r in rs if r["n_sw"] and not any(s.get("dnp") for s in r["swaps"])]
    per = lambda x: S.mean(sum(r["pay1"] - r["pay0"] for r in x if r["k"] == k) for k in ks)
    return {"key": d["key"], "date": d["date"], "dpay": dpay, "dpts": S.mean(r["pts1"] - r["pts0"] for r in rs), "dpct": S.mean(r["pct1"] - r["pct0"] for r in rs),
            "eb": len(rs), "rate": S.mean(1.0 if r["n_sw"] else 0.0 for r in rs), "spe": S.mean(r["n_sw"] for r in rs), "nsw": len(sw),
            "pts_sw": S.mean(s["dpts"] for s in sw) if sw else None, "news_sw": sum(s["news"] for s in sw),
            "dpay_news": per(nws), "dpay_proj": per(prj), "pts_news": S.mean(s["dpts"] for s in sw if s["news"]) if any(s["news"] for s in sw) else None,
            "pts_proj": S.mean(s["dpts"] for s in sw if not s["news"]) if any(not s["news"] for s in sw) else None,
            "dpay_dnp": per(dnp), "dpay_rest": per(rest), "dnp_sw": sum(1 for s in sw if s.get("dnp")),
            "dpay_eb": S.mean(r["pay1"] - r["pay0"] for r in rs), "fees": sum(c["fee"] * c["ours"] for c in d["contests"] if sel(c["cls"])),
            "ev1_0": sum(r["ev0"] for r in rs if r["k"] == 1), "paid1": sum(r["pay0"] for r in rs if r["k"] == 1),
            "pit": [r["pit"] for r in rs], "miss1": [r["sim_mean"] - r["pts0"] for r in rs if r["k"] == 1]}


def slate_tag(xs):
    xs = [x for x in xs if x is not None]
    if len(xs) < 2:
        return None, None, "NOISE"
    m, se = S.mean(xs), S.stdev(xs) / len(xs) ** 0.5
    same = sum(1 for x in xs if x * m > 0) / len(xs)
    t = "PROVEN" if se and abs(m) > 2 * se and same >= 2 / 3 else "DIRECTIONAL" if se and abs(m) > se else "NOISE"
    return m, se, t


def dollar_tag(xs):
    xs = [x for x in xs if x is not None]
    if len(xs) < 2:
        return None, (None, None), "NOISE"
    rng = random.Random(11)
    bs = sorted(S.mean(rng.choice(xs) for _ in xs) for _ in range(200))
    lo, hi = bs[19], bs[179]
    ex = lo > 0 or hi < 0
    return S.mean(xs), (lo, hi), ("PROVEN" if ex and len(xs) >= 10 else "DIRECTIONAL" if ex else "NOISE")


def both(per_seed, f):
    """A tag across seeds: a sign flip between seeds is NOISE; otherwise the weaker seed's tag."""
    rk = {"PROVEN": 2, "DIRECTIONAL": 1, "NOISE": 0}
    ts = [f(x) for x in per_seed]
    ms = [t[0] for t in ts]
    if any(m is None for m in ms) or (ms[0] * ms[1] < 0):
        return ts, "NOISE"
    return ts, min((t[2] for t in ts), key=lambda x: rk[x])


def money(x):
    return "–" if x is None else ("-$%s" % "{:,.2f}".format(-x) if x < 0 else "+$%s" % "{:,.2f}".format(x))


def table(docs_by_seed, sel=lambda c: True, keep=lambda d: True):
    """[seed] -> [night rows]"""
    return [[n for n in (night(d, sel) for d in docs if keep(d)) if n] for docs in docs_by_seed]


def measures(T):
    out = {}
    for name, key, kind in (("payout per slate", "dpay", "$"), ("payout, news swaps", "dpay_news", "$"), ("payout, projection / leverage swaps", "dpay_proj", "$"),
                            ("payout, swaps out of a player who then did not play (hindsight)", "dpay_dnp", "$"),
                            ("payout, every other swapped entry-break", "dpay_rest", "$"), ("points per entry-break", "dpts", "s"), ("finish percentile per entry-break", "dpct", "s"), ("points per swap", "pts_sw", "s"),
                            ("points per news swap", "pts_news", "s"), ("points per projection / leverage swap", "pts_proj", "s")):
        f = dollar_tag if kind == "$" else slate_tag
        ts, tag = both([[n[key] for n in t] for t in T], f)
        out[name] = (kind, ts, tag, len([n for n in T[0] if n[key] is not None]))
    return out


def fmt(m):
    L = ["| Measure | Slates | Seed 11 | Seed 12 | Tag |", "|---|---|---|---|---|"]
    for name, (kind, ts, tag, n) in m.items():
        cell = lambda t: ("%s (80%%: %s to %s)" % (money(t[0]), money(t[1][0]), money(t[1][1]))) if kind == "$" else (
            "–" if t[0] is None else "%+.2f ± %.2f" % (t[0], t[1] or 0))
        L.append("| %s | %d | %s | %s | %s |" % (name, n, cell(ts[0]), cell(ts[1]), tag))
    return L


def edge(m):
    a = m["payout per slate"]
    b = m["finish percentile per entry-break"]
    c = m["payout, projection / leverage swaps"]
    one = a[2] == "PROVEN" and all(t[0] > 0 for t in a[1])
    two = not (b[2] == "PROVEN" and b[1][0][0] < 0)
    three = not (all(t[0] is not None and t[0] < 0 for t in c[1]) and all(t[0] is not None for t in a[1]) and all(c[1][i][0] <= a[1][i][0] for i in range(2)))
    return one, two, three


def section(title, docs_by_seed, keep=lambda d: True):
    T = table(docs_by_seed, keep=keep)
    m = measures(T)
    L = ["### " + title, ""] + fmt(m) + [""]
    t0 = T[0]
    L.append("Proposal rate (seed 11): %.1f%% of %d entry-breaks had a swap, %.2f swaps an entry-break; %d swaps, %d of them news (seed 12: %.1f%%, %.2f, %d, %d)." % (
        100 * S.mean(n["rate"] for n in t0), sum(n["eb"] for n in t0), S.mean(n["spe"] for n in t0), sum(n["nsw"] for n in t0), sum(n["news_sw"] for n in t0),
        100 * S.mean(n["rate"] for n in T[1]), S.mean(n["spe"] for n in T[1]), sum(n["nsw"] for n in T[1]), sum(n["news_sw"] for n in T[1])))
    L.append("")
    L += ["By class (payout per slate, the average break; dollar rule):", "", "| Class | Slates | Seed 11 | Seed 12 | Tag |", "|---|---|---|---|---|"]
    for k in ("flagship", "main", "other"):
        Tk = table(docs_by_seed, sel=lambda c, k=k: c == k, keep=keep)
        ts, tag = both([[n["dpay"] for n in t] for t in Tk], dollar_tag)
        L.append("| %s | %d | %s | %s | %s |" % (k, len(Tk[0]), *("%s (80%%: %s to %s)" % (money(t[0]), money(t[1][0]), money(t[1][1])) if t[0] is not None else "–" for t in ts), tag))
    L.append("")
    for era, f in (("Era 1 (to 11-27)", lambda d: d["date"] < D.ERA2), ("Era 2 (from 11-28)", lambda d: d["date"] >= D.ERA2)):
        Te = table(docs_by_seed, keep=lambda d, f=f: keep(d) and f(d))
        if len(Te[0]) >= 2:
            ts, tag = both([[n["dpay"] for n in t] for t in Te], dollar_tag)
            L.append("- %s: %d slates, payout per slate %s / %s (seeds 11 / 12), %s." % (era, len(Te[0]), money(ts[0][0]), money(ts[1][0]), tag))
    L.append("")
    return L, m, T


def per_night(T):
    L = ["| Night | Slate | Entry-breaks | Swap rate | Swaps (news) | Payout / slate s11 | s12 | Points / entry-break s11 | Finish pct s11 |", "|---|---|---|---|---|---|---|---|---|"]
    s12 = {n["key"]: n for n in T[1]}
    for n in T[0]:
        b = s12.get(n["key"])
        L.append("| %s | %s | %d | %.0f%% | %d (%d) | %s | %s | %+.2f | %+.2f |" % (n["date"], n["key"].split("_")[1], n["eb"], 100 * n["rate"], n["nsw"], n["news_sw"],
                 money(n["dpay"]), money(b["dpay"]) if b else "–", n["dpts"], n["dpct"]))
    return L


def calib(T):
    ev = sum(n["ev1_0"] for n in T)
    paid = sum(n["paid1"] for n in T)
    pit = [p for n in T for p in n["pit"]]
    return ev, paid, S.mean(pit), 100 * S.mean(1.0 if 0.05 <= p <= 0.95 else 0.0 for p in pit), S.mean(m for n in T for m in n["miss1"])


def mark_dnp(docs_by_seed):
    """Each swap flagged when its outgoing player played no minutes (the graded slate file): hindsight, not news the
    page could have had (the morning card is frozen at lock)."""
    G = {}
    for docs in docs_by_seed:
        for d in docs:
            if d["key"] not in G:
                f = os.path.join(D.DK, d["key"] + ".csv")
                G[d["key"]] = {r["dk_id"]: r.get("min") for r in csv.DictReader(open(f))} if os.path.exists(f) else {}
            for r in d["rows"]:
                for s in r["swaps"]:
                    m = G[d["key"]].get(s["out"])
                    s["dnp"] = m not in (None, "") and float(m) == 0
    return docs_by_seed


def main(a):
    brr = a.brr
    ls1 = mark_dnp([D.load(brr, "ls1", s) for s in SEEDS])
    out = os.path.join(brr, "analysis", "cbb", "dk")
    skipped = sorted({os.path.basename(f)[:-5] for s in SEEDS for f in __import__("glob").glob(os.path.join(brr, "data", "dk", "cbb", "ls", "ls1_s%d" % s, "*.json"))
                      if json.load(open(f)).get("skip")})
    have = {d["key"] for d in ls1[0]} | set(skipped)
    skipped += ["%s (no LS run: the build saved no portfolios or entries)" % k for k, _, _ in D.builds() if k not in have]
    summ = {}
    L = ["# LATE SWAP LS1: does swapping earn money? (2026-12-04)", "",
         "Pre-registered in `lateswap_prereg_2026-12-04.md` (507b3a7f). `python3 scripts/dk_ls.py run --seed 11|12` then `report` (br_rankings). "
         "Analysis only; nothing on the page changes.", ""]
    s1, m_all, T_all = section("All nights", ls1)
    s2, m_wo, T_wo = section("Without 12-03", ls1, keep=lambda d: d["date"] != LAST)
    ok = edge(m_all), edge(m_wo)
    chk = [d["check"] for docs in ls1 for d in docs if d.get("check")]
    big = [max(t, key=lambda n: n["dpay"]) for t in T_all]
    ctx = [dollar_tag([n["dpay"] for n in t if n is not b]) for t, b in zip(T_all, big)]
    L += ["## Verdict", "", "EDGE_LINE", "",
          "Context, not pre-registered: the largest night is %s (seed 11, %s) / %s (seed 12, %s); without each seed's largest night, payout per slate is %s (80%%: %s to %s) / %s (80%%: %s to %s)." % (
              big[0]["key"], money(big[0]["dpay"]), big[1]["key"], money(big[1]["dpay"]), money(ctx[0][0]), money(ctx[0][1][0]), money(ctx[0][1][1]),
              money(ctx[1][0]), money(ctx[1][1][0]), money(ctx[1][1][1])), ""]
    L += s1 + s2
    L += ["## Which changes reach late swap (confirmed in this run, dk.html swapRun / swapOwn and scripts/dk_ls_inputs.js)", "",
          "- **Flow in:** Proj as the page computes it (the source blend where loaded, the minutes rescale, the marked outs: an Out player projects 0, "
          "his teammates take his minutes, and swapOwn moves his ownership to them); the field's ownership (`fieldOf().own`, VA where Gajewski is loaded); "
          "the night noise (`fieldDoc.z`); and anything marked Out by the time of the button.",
          "- **Do not flow in:** the simulated P+D field lineups (the swap places us among the real standings, hidden players imputed from that ownership); "
          "the bank, the cut (rank, cash %), Keep and the fill. Late swap starts from whatever lineups were entered.", ""]
    L += ["## Per night", ""] + per_night(T_all) + [""]
    ev, paid, pit, cov, miss = calib(T_all[0])
    L += ["## Notes", "",
          "- Nights: %d builds with our entries and payout standings (%s skipped: %s)." % (len(T_all[0]), len(skipped), ", ".join(skipped) or "none"),
          "- The page-equivalence check (the runner's swaps / proposer with a matching-based canFill against dk_swap.js board / propose at hc 0): %d entry-breaks compared, %d differ." % (
              sum(c["checked"] for c in chk), sum(c["mismatch"] for c in chk)),
          "- Outs at a decision: the build's marked outs plus any player the morning card had Out before that tip (a player ruled out after lock); both project 0 and leave the pools.",
          "- News: the outgoing player Out at the decision, or the incoming player's card projection moved by %.1f+ points since lock. A swap's outgoing player can't have "
          "played minutes by the decision (only players not started swap), so the prereg's \"no minutes\" clause adds nothing. An entry-break counts as news when all its swaps are. "
          "**No swap qualified as news on any night:** the mirror's morning card for a slate is frozen at lock (it carries `locked`), so no Out and no projection "
          "change after lock is visible to a replay, and none was marked in a build after lock. The news / projection split is therefore empty by construction, not "
          "a finding; every swap here is a projection / leverage swap. As a stand-in, swaps out of a player who then played no minutes are split out (hindsight: "
          "the page didn't know)." % D.NEWS_FP,
          "- Placement: each entry among the contest's other real totals and our other entries as the proposals leave them; tied places split the prizes. Finish "
          "percentile = share of the other entries beaten (ties half).",
          "- Calibration at the first break (seed 11, no haircut): stated $%s against $%s paid (%.2fx); mean percentile of our final totals %.3f; %.1f%% inside the 5–95%% band; "
          "mean miss %+.2f points (simulated minus real)." % ("{:,.0f}".format(ev), "{:,.0f}".format(paid), ev / paid if paid else 0, pit, cov, miss), ""]
    e1, e2 = ok
    verdict = all(e1) and all(e2)
    line = ("**Late swap is %san edge.** Payout per slate %s / %s on seeds 11 / 12 (%s); finish percentile %+.2f (%s); projection / leverage swaps %s per slate. "
            "Without 12-03: %s / %s (%s).") % (
        "" if verdict else "not ", money(m_all["payout per slate"][1][0][0]), money(m_all["payout per slate"][1][1][0]), m_all["payout per slate"][2],
        m_all["finish percentile per entry-break"][1][0][0], m_all["finish percentile per entry-break"][2], money(m_all["payout, projection / leverage swaps"][1][0][0]),
        money(m_wo["payout per slate"][1][0][0]), money(m_wo["payout per slate"][1][1][0]), m_wo["payout per slate"][2])
    L[L.index("EDGE_LINE")] = line + " Edge bar (all nights): payout PROVEN positive on both seeds %s; finish not PROVEN worse %s; projection / leverage not carrying a loss %s." % tuple("yes" if x else "no" for x in e1)
    p = os.path.join(out, "lateswap_ls1_2026-12-04.md")
    open(p, "w").write("\n".join(L) + "\n")
    summ["ls1"] = {"edge": verdict, "bar_all": e1, "bar_wo": e2, "pay": [t[0] for t in m_all["payout per slate"][1]], "tag": m_all["payout per slate"][2],
                   "pay_wo": [t[0] for t in m_wo["payout per slate"][1]], "tag_wo": m_wo["payout per slate"][2],
                   "pct": m_all["finish percentile per entry-break"][1][0][0], "pct_tag": m_all["finish percentile per entry-break"][2],
                   "proj": [t[0] for t in m_all["payout, projection / leverage swaps"][1]], "news": [t[0] for t in m_all["payout, news swaps"][1]],
                   "rate": S.mean(n["rate"] for n in T_all[0]), "ctx": [c[0] for c in ctx], "ctx_rng": [c[1] for c in ctx],
                   "dnp": [t[0] for t in m_all["payout, swaps out of a player who then did not play (hindsight)"][1]],
                   "rest": [t[0] for t in m_all["payout, every other swapped entry-break"][1]], "pts": [t[0] for t in m_all["points per entry-break"][1]],
                   "pts_tag": m_all["points per entry-break"][2], "flag": None, "nights": len(T_all[0]), "calib": (ev, paid, pit, cov, miss)}
    # --- LS2
    hc = [D.load(brr, "hc", s) for s in SEEDS]
    if all(hc):
        hc = mark_dnp(hc)
    if all(hc):
        L2 = ["# LATE SWAP LS2: the flat haircut (2026-12-04)", "",
              "Pre-registered in `lateswap_prereg_2026-12-04.md` (507b3a7f). h per night = the mean first-break miss (simulated mean minus real) of our entries "
              "on the other nights (leave one night out), taken off our entered and candidate lineups' simulated points; the field unchanged. "
              "`python3 scripts/dk_ls.py fit --seed S`, then `run --arm hc --seed S`.", "", "PLACEHOLDER", ""]
        hs = {d["key"]: d["hc"] for d in hc[0]}
        L2.append("h by night (seed 11): %s." % ", ".join("%s %.2f" % (k[5:10], v) for k, v in sorted(hs.items())))
        L2.append("")
        L2 += ["## Calibration at the first break (our entries)", "", "| Arm | Seed | Stated $ | Paid $ | Stated / paid | Mean percentile | Inside 5–95% | Mean miss |", "|---|---|---|---|---|---|---|---|"]
        cal = {}
        for arm, docs in (("no haircut", ls1), ("haircut", hc)):
            for i, s in enumerate(SEEDS):
                T = table([docs[i], docs[i]])[0]
                c = calib(T)
                cal[(arm, s)] = c
                L2.append("| %s | %d | %s | %s | %.2fx | %.3f | %.1f%% | %+.2f |" % (arm, s, "{:,.0f}".format(c[0]), "{:,.0f}".format(c[1]), c[0] / c[1] if c[1] else 0, c[2], c[3], c[4]))
        L2 += ["", "The field sample is not re-scored here: the haircut leaves it unchanged, and the 11-27 calibration measured it at 1.10x.", ""]
        # paired by slate
        res = {}
        L2 += ["## Swap gains, haircut minus no haircut (paired by slate)", "", "| Measure | Slates | Seed 11 | Seed 12 | Tag |", "|---|---|---|---|---|"]
        for title, keep in (("All nights", lambda d: True), ("Without 12-03", lambda d: d["date"] != LAST)):
            A, H = table(ls1, keep=keep), table(hc, keep=keep)
            for name, key, f in (("payout per slate", "dpay", dollar_tag), ("points per entry-break", "dpts", slate_tag), ("finish percentile", "dpct", slate_tag),
                                 ("swap rate", "rate", slate_tag)):
                diffs = []
                for i in range(2):
                    h = {n["key"]: n for n in H[i]}
                    diffs.append([h[n["key"]][key] - n[key] for n in A[i] if n["key"] in h])
                ts, tag = both(diffs, f)
                cell = lambda t: ("%s (80%%: %s to %s)" % (money(t[0]), money(t[1][0]), money(t[1][1]))) if f is dollar_tag else "%+.3f ± %.3f" % (t[0], t[1] or 0)
                L2.append("| %s, %s | %d | %s | %s | %s |" % (title, name, len(diffs[0]), cell(ts[0]), cell(ts[1]), tag))
                res[(title, name)] = (ts, tag)
        Lh, m_h, T_h = section("The haircut arm on its own (all nights)", hc)
        L2 += [""] + Lh
        g = res[("All nights", "payout per slate")]
        closer = all(abs(cal[("haircut", s)][0] - cal[("haircut", s)][1]) < abs(cal[("no haircut", s)][0] - cal[("no haircut", s)][1]) for s in SEEDS)
        better = g[1] == "PROVEN" and all(t[0] > 0 for t in g[0]) and closer
        L2[L2.index("PLACEHOLDER")] = ("**The haircut is %s.** Swap payout, haircut minus none: %s / %s per slate (seeds 11 / 12, %s); stated first-break payout %s paid "
                                      "(%.2fx against %.2fx without, seed 11).") % (
            "a better swap" if better else "calibration only, not a better swap", money(g[0][0][0]), money(g[0][1][0]), g[1],
            "closer to" if closer else "not closer to", cal[("haircut", 11)][0] / cal[("haircut", 11)][1], cal[("no haircut", 11)][0] / cal[("no haircut", 11)][1])
        open(os.path.join(out, "lateswap_ls2_2026-12-04.md"), "w").write("\n".join(L2) + "\n")
        summ["ls2"] = {"better": better, "closer": closer, "dpay": [t[0] for t in g[0]], "tag": g[1], "cal": {"%s_%d" % k: v for k, v in cal.items()},
                       "h": [min(hs.values()), max(hs.values())], "hc_pay": [t[0] for t in m_h["payout per slate"][1]], "hc_tag": m_h["payout per slate"][2]}
    print(json.dumps(summ, indent=1, default=str))
