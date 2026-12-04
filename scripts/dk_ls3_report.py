"""LATE SWAP LS3 write-up (2026-12-04): late swap on the operator's commute, from scripts/dk_ls.py's LS3 arms
(battle-royale-research analysis/cbb/dk/lateswap_ls3_prereg_2026-12-04.md). Aggregates only.

  python3 scripts/dk_ls3_report.py [--brr ../battle-royale-research]
"""
import argparse, datetime as dt, json, os, statistics as S
import dk_ls as D
from dk_ls_report import dollar_tag, slate_tag, both, money, SEEDS, LAST

CAPS = ("1", "2", "3", "4", "8")


def et_min(d, at):
    """Minutes after midnight ET on the slate's day (EST, UTC-5, for every night here)."""
    t = dt.datetime.fromisoformat(at.replace("Z", "+00:00")) - dt.timedelta(hours=5)
    return (t.date() - dt.date.fromisoformat(d["date"])).days * 1440 + t.hour * 60 + t.minute


def bin_of(m):
    return "before 6 PM ET" if m < 1080 else "6-8 PM ET" if m <= 1200 else "after 8 PM ET"


def nightc(d, cap="2", keepk=lambda k: True):
    """A slate's measures at a cap, swaps only at the breaks keepk allows (the others count 0): payout per slate (mean over
    all the slate's breaks of our summed payout difference), and per entry-break points, finish percentile, swaps made."""
    ks = sorted({r["k"] for r in d["rows"]})
    if not ks:
        return None
    v = lambda r, f: r["caps"][cap][f] if keepk(r["k"]) else r[f.replace("1", "0")]
    dpay = S.mean(sum(v(r, "pay1") - r["pay0"] for r in d["rows"] if r["k"] == k) for k in ks)
    return {"key": d["key"], "date": d["date"], "dpay": dpay, "dpts": S.mean(v(r, "pts1") - r["pts0"] for r in d["rows"]),
            "dpct": S.mean(v(r, "pct1") - r["pct0"] for r in d["rows"]),
            "swaps": S.mean(r["caps"][cap]["n_sw"] if keepk(r["k"]) else 0 for r in d["rows"]), "secs": d.get("secs")}


def cell(t, dollars):
    if t[0] is None:
        return "–"
    return "%s (80%%: %s to %s)" % (money(t[0]), money(t[1][0]), money(t[1][1])) if dollars else "%+.3f ± %.3f" % (t[0], t[1] or 0)


def row(label, per_seed, key, dollars=True):
    ts, tag = both([[n[key] for n in t] for t in per_seed], dollar_tag if dollars else slate_tag)
    return "| %s | %d | %s | %s | %s |" % (label, len(per_seed[0]), cell(ts[0], dollars), cell(ts[1], dollars), tag), (ts, tag)


def paired(A, B, key):
    out = []
    for i in range(2):
        b = {n["key"]: n for n in B[i]}
        out.append([{"key": n["key"], key: b[n["key"]][key] - n[key]} for n in A[i] if n["key"] in b])
    return out


HDR = ["| Measure | Slates | Seed 11 | Seed 12 | Tag |", "|---|---|---|---|---|"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--brr", default=os.path.join(D.HERE, "..", "..", "battle-royale-research"))
    a = ap.parse_args()
    arms = {n: [D.load(a.brr, n, s) for s in SEEDS] for n in ("ls3_b1_S1000", "ls3_b2_S1000", "ls3_b3_S1000", "ls3_b4_S1000", "ls3_b1_S500", "ls3_b1_S300")}
    out, summ = [], {}
    for title, keep in (("All nights", lambda d: True), ("Without 12-03", lambda d: d["date"] != LAST)):
        base = [[d for d in docs if keep(d)] for docs in arms["ls3_b1_S1000"]]
        T = lambda docs, **k: [[n for n in (nightc(d, **k) for d in ds) if n] for ds in docs]
        b1 = T(base)
        L = ["## " + title, ""]
        # --- (a)
        bins = {}
        for d in base[0]:
            for b in d["breaks"]:
                x = bin_of(et_min(d, b["at"]))
                bins.setdefault(x, [0, 0])
                bins[x][0] += 1
                bins[x][1] += sum(1 for r in d["rows"] if r["k"] == b["k"])
        L += ["### (a) Time windows (cap 2, projected ownership, Nights 1,000)", "",
              "A break is timed by its decision (the tip that ends it). Breaks / entry-breaks by bin: " +
              "; ".join("%s %d / %d" % (k, bins.get(k, [0, 0])[0], bins.get(k, [0, 0])[1]) for k in ("before 6 PM ET", "6-8 PM ET", "after 8 PM ET")) + ".", ""] + HDR
        tot = b1
        L.append(row("all breaks (LS1)", tot, "dpay")[0])
        sa = {}
        for lab, f in (("before 6 PM ET only", lambda m: m < 1080), ("6-8 PM ET only (the commute)", lambda m: 1080 <= m <= 1200),
                       ("at or before 8 PM ET", lambda m: m <= 1200), ("after 8 PM ET only", lambda m: m > 1200)):
            Tw = [[nightc(d, keepk=lambda k, d=d, f=f: f(et_min(d, next(b["at"] for b in d["breaks"] if b["k"] == k)))) for d in ds] for ds in base]
            line, res = row(lab, Tw, "dpay")
            L.append(line)
            sa[lab] = res
        share = lambda lab, i: sa[lab][0][i][0] / tot_m[i] if tot_m[i] else None
        tot_m = [S.mean(n["dpay"] for n in t) for t in tot]
        L += ["", "Share of LS1's gain (seed 11 / 12): " + "; ".join("%s %s / %s" % (lab, *("%.0f%%" % (100 * share(lab, i)) if share(lab, i) is not None else "–" for i in range(2)))
                                                          for lab in ("before 6 PM ET only", "6-8 PM ET only (the commute)", "after 8 PM ET only")) + ".", ""]
        # --- (b)
        L += ["### (b) Ownership source and the proxy field (cap 2, Nights 1,000)", ""] + HDR
        Tb = {k: T([[d for d in docs if keep(d)] for docs in arms[k]]) for k in ("ls3_b2_S1000", "ls3_b3_S1000", "ls3_b4_S1000")}
        lab = {"ls3_b2_S1000": "b2 each contest's realised", "ls3_b3_S1000": "b3 And-One's realised for the mains", "ls3_b4_S1000": "b4 And-One's standings as every main's field"}
        L.append(row("b1 projected (LS1)", b1, "dpay")[0])
        rb = {}
        for k in Tb:
            L.append(row(lab[k], Tb[k], "dpay")[0])
        for nm, A_, B_ in (("b2 − b1 (uploading each contest)", b1, Tb["ls3_b2_S1000"]), ("b3 − b2 (one main's ownership vs each)", Tb["ls3_b2_S1000"], Tb["ls3_b3_S1000"]),
                           ("b3 − b1", b1, Tb["ls3_b3_S1000"]), ("b4 − b1 (one main's standings as the field)", b1, Tb["ls3_b4_S1000"])):
            line, res = row(nm, paired(A_, B_, "dpay"), "dpay")
            L.append(line)
            rb[nm] = res
        neg = lambda r: r[1] == "PROVEN" and all(t[0] < 0 for t in r[0])
        pos = lambda r: r[1] == "PROVEN" and all(t[0] > 0 for t in r[0])
        upload = pos(rb["b2 − b1 (uploading each contest)"])
        proxy_ok = not neg(rb["b3 − b2 (one main's ownership vs each)"]) and (rb["b3 − b1"][0][0][0] * rb["b2 − b1 (uploading each contest)"][0][0][0] >= 0)
        b4own = row("b4", Tb["ls3_b4_S1000"], "dpay")[1]
        field_ok = not neg(rb["b4 − b1 (one main's standings as the field)"]) and pos(b4own)
        L += ["", "Uploading each contest's ownership worth it: **%s**. One main as the ownership proxy good enough: **%s**. One main's standings as every main's field good enough: **%s**." %
              ("yes" if upload else "no", "yes" if proxy_ok else "no", "yes" if field_ok else "no"), ""]
        # --- (c)
        L += ["### (c) Swap cap (projected ownership, Nights 1,000)", "", "| Cap | Payout per slate s11 | s12 | Tag | Points / entry-break s11 / s12 | Finish pct s11 / s12 | Swaps / entry-break s11 / s12 | Minus cap 2 (s11 / s12) | Tag |", "|---|---|---|---|---|---|---|---|---|"]
        Tc = {c: T(base, cap=c) for c in CAPS}
        rc = {}
        for c in CAPS:
            ts, tag = both([[n["dpay"] for n in t] for t in Tc[c]], dollar_tag)
            dd, dtag = both([[n["dpay"] for n in t] for t in paired(Tc["2"], Tc[c], "dpay")], dollar_tag) if c != "2" else (None, "")
            rc[c] = (ts, tag, dd, dtag)
            m = lambda key, i: S.mean(n[key] for n in Tc[c][i])
            L.append("| %s | %s | %s | %s | %+.2f / %+.2f | %+.2f / %+.2f | %.2f / %.2f | %s | %s |" % (
                "no cap" if c == "8" else c, money(ts[0][0]), money(ts[1][0]), tag, m("dpts", 0), m("dpts", 1), m("dpct", 0), m("dpct", 1), m("swaps", 0), m("swaps", 1),
                "%s / %s" % (money(dd[0][0]), money(dd[1][0])) if dd else "–", dtag))
        higher = [c for c in ("3", "4", "8") if rc[c][3] == "PROVEN" and all(t[0] > 0 for t in rc[c][2])]
        L += ["", "Keep cap 2: **%s**%s. Cap 1 minus cap 2: %s." % ("no, raise to " + ("no cap" if higher[0] == "8" else higher[0]) if higher else "yes", "" if higher else " (no higher cap PROVEN better on both seeds)",
                                                                  rc["1"][3] + (" worse" if rc["1"][2] and rc["1"][2][0][0] < 0 else "")), ""]
        # --- (d)
        L += ["### (d) Speed (projected ownership)", "", "| Nights | Cap | Payout per slate s11 | s12 | Tag | Minus Nights 1,000 (s11 / s12) | Tag | Runner seconds / slate (mean) |", "|---|---|---|---|---|---|---|---|"]
        rd = {}
        for Sn in ("1000", "500", "300"):
            docs = [[d for d in ds if keep(d)] for ds in arms["ls3_b1_S" + Sn]]
            for c in ("2",) if Sn != "1000" else ("2",):
                Ts = T(docs, cap=c)
                ts, tag = both([[n["dpay"] for n in t] for t in Ts], dollar_tag)
                dd, dtag = both([[n["dpay"] for n in t] for t in paired(Tc[c], Ts, "dpay")], dollar_tag) if Sn != "1000" else (None, "")
                secs = S.mean(d["secs"] for ds in docs for d in ds if d.get("secs"))
                rd[Sn] = (ts, tag, dd, dtag, secs)
                L.append("| %s | %s | %s | %s | %s | %s | %s | %.0f |" % (Sn, c, money(ts[0][0]), money(ts[1][0]), tag, "%s / %s" % (money(dd[0][0]), money(dd[1][0])) if dd else "–", dtag, secs))
        okS = [Sn for Sn in ("300", "500") if rd[Sn][1] == "PROVEN" and all(t[0] > 0 for t in rd[Sn][0]) and not (rd[Sn][3] == "PROVEN" and all(t[0] < 0 for t in rd[Sn][2]))]
        L += ["", "Recommended Nights: **%s**. (Runner seconds are for the uncapped proposal with all its prefixes, 4 slates at once on 4 cores.)" % (okS[0] if okS else "1,000"), ""]
        out += L
        summ[title] = {"a": {k: ([t[0] for t in v[0]], v[1]) for k, v in sa.items()}, "a_tot": tot_m, "bins": bins,
                       "b": {k: ([t[0] for t in v[0]], v[1]) for k, v in rb.items()}, "b_abs": {k: row("", Tb[k], "dpay")[1][0] and [t[0] for t in row("", Tb[k], "dpay")[1][0]] for k in Tb},
                       "b_tags": {k: row("", Tb[k], "dpay")[1][1] for k in Tb}, "upload": upload, "proxy_ok": proxy_ok, "field_ok": field_ok,
                       "c": {c: ([t[0] for t in rc[c][0]], rc[c][1], [t[0] for t in rc[c][2]] if rc[c][2] else None, rc[c][3]) for c in CAPS},
                       "c_swaps": {c: [S.mean(n["swaps"] for n in Tc[c][i]) for i in range(2)] for c in CAPS},
                       "c_pts": {c: [S.mean(n["dpts"] for n in Tc[c][i]) for i in range(2)] for c in CAPS},
                       "c_pct": {c: [S.mean(n["dpct"] for n in Tc[c][i]) for i in range(2)] for c in CAPS}, "raise": higher,
                       "d": {k: ([t[0] for t in v[0]], v[1], [t[0] for t in v[2]] if v[2] else None, v[3], v[4]) for k, v in rd.items()}, "nights_ok": okS}
    chk = all(json.dumps(d.get("caps") is not None) for docs in arms["ls3_b1_S1000"] for d in docs)
    head = ["# LATE SWAP LS3: late swap on the operator's commute (2026-12-04)", "",
            "Pre-registered in `lateswap_ls3_prereg_2026-12-04.md` (7a91b2bf), on LS1's harness and 20 build nights, seeds 11 and 12. Payout per slate = the mean over a "
            "slate's breaks of our summed payout difference (swapped minus entered), on real standings. `python3 scripts/dk_ls.py run --arm ls3_*` then "
            "`python3 scripts/dk_ls3_report.py` (br_rankings). Analysis only.", "", "SUMMARY", ""]
    p = os.path.join(a.brr, "analysis", "cbb", "dk", "lateswap_ls3_2026-12-04.md")
    open(p, "w").write("\n".join(head + out) + "\n")
    print(json.dumps(summ, indent=1, default=str))


if __name__ == "__main__":
    main()
