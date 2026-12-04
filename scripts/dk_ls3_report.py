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


def rebuild(docs, a):
    """The play-by-play rebuild at full time against the box score's DraftKings points (players who played), with the
    name fallback the harness uses; and the started game-breaks without play-by-play."""
    import csv
    L = D.L
    diffs, np_, ng = [], 0, 0
    for d in docs:
        for b in d["breaks"]:
            np_ += b["summ"]["no_pbp"]
            ng += b["summ"]["started"]
        L.SLATES = [(d["date"], d["g"])]
        sl = L.load(a.mirror)[0]
        R = sl["R"]
        gr = os.path.join(D.DK, d["key"] + ".csv")
        act = {r["dk_id"]: float(r["actual_dk"]) for r in csv.DictReader(open(gr)) if r.get("actual_dk") not in ("", None) and float(r.get("min") or 0) > 0}
        for ev in sorted({r["event"] for r in R.values() if r["event"]}):
            pl = L.pbp(ev, a.cache)
            if pl is None:
                continue
            e2d = {r["espn"]: i for i, r in R.items() if r["espn"]}
            ath = L.summary(ev, a.cache).get("athletes") or []
            for i, r in R.items():
                if r["event"] == ev and not r["espn"]:
                    x = L.name_match(r, ath)
                    if x and x not in e2d:
                        e2d[x] = i
            pts, _, _ = L.so_far(pl, L.iso("2100-01-01T00:00:00Z"), e2d)
            diffs += [pts.get(i, 0.0) - v for i, v in act.items() if R.get(i, {}).get("event") == ev]
    return {"n": len(diffs), "within1": 100.0 * sum(abs(x) <= 1 for x in diffs) / len(diffs) if diffs else 0.0, "mae": S.mean(abs(x) for x in diffs) if diffs else None,
            "np": np_, "ng": ng, "nopbp": 100.0 * np_ / ng if ng else 0.0}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--brr", default=os.path.join(D.HERE, "..", "..", "battle-royale-research"))
    ap.add_argument("--mirror", default=os.path.join(D.HERE, "..", "..", "br-adp-mirror"))
    ap.add_argument("--cache", default=os.path.join(__import__("tempfile").gettempdir(), "dk_ls_pbp"))
    a = ap.parse_args()
    arms = {n: [D.load(a.brr, n, s) for s in SEEDS] for n in ("ls3_b1_S1000", "ls3_b2_S1000", "ls3_b3_S1000", "ls3_b4_S1000", "ls3_b5_S1000", "ls3_e0_S1000", "ls3_f_S1000")}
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
        Tb = {k: T([[d for d in docs if keep(d)] for docs in arms[k]]) for k in ("ls3_b2_S1000", "ls3_b3_S1000", "ls3_b4_S1000", "ls3_b5_S1000")}
        lab = {"ls3_b2_S1000": "b2 each contest's realised", "ls3_b3_S1000": "b3 And-One's realised for the mains", "ls3_b4_S1000": "b4 And-One's standings as every main's field", "ls3_b5_S1000": "b5 no upload (field drawn from projected ownership)"}
        L.append(row("b1 projected (LS1)", b1, "dpay")[0])
        rb = {}
        for k in Tb:
            L.append(row(lab[k], Tb[k], "dpay")[0])
        for nm, A_, B_ in (("b2 − b1 (uploading each contest)", b1, Tb["ls3_b2_S1000"]), ("b3 − b2 (one main's ownership vs each)", Tb["ls3_b2_S1000"], Tb["ls3_b3_S1000"]),
                           ("b3 − b1", b1, Tb["ls3_b3_S1000"]), ("b4 − b1 (one main's standings as the field)", b1, Tb["ls3_b4_S1000"]), ("b5 − b1 (no upload)", b1, Tb["ls3_b5_S1000"])):
            line, res = row(nm, paired(A_, B_, "dpay"), "dpay")
            L.append(line)
            rb[nm] = res
        neg = lambda r: r[1] == "PROVEN" and all(t[0] < 0 for t in r[0])
        pos = lambda r: r[1] == "PROVEN" and all(t[0] > 0 for t in r[0])
        upload = pos(rb["b2 − b1 (uploading each contest)"])
        proxy_ok = not neg(rb["b3 − b2 (one main's ownership vs each)"]) and (rb["b3 − b1"][0][0][0] * rb["b2 − b1 (uploading each contest)"][0][0][0] >= 0)
        b4own = row("b4", Tb["ls3_b4_S1000"], "dpay")[1]
        field_ok = not neg(rb["b4 − b1 (one main's standings as the field)"]) and pos(b4own)
        b5own = row("b5", Tb["ls3_b5_S1000"], "dpay")[1]
        none_ok = not neg(rb["b5 − b1 (no upload)"]) and pos(b5own)
        L += ["", "No upload at all good enough (amendment 2): **%s**." % ("yes" if none_ok else "no")]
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
        # --- (e)
        e0 = T([[d for d in docs if keep(d)] for docs in arms["ls3_e0_S1000"]])
        L += ["### (e) Live scores vs projection only for locked players (cap 2, projected ownership, Nights 1,000)", "", "REBUILD", ""] + HDR
        L.append(row("e1 live (LS1)", b1, "dpay")[0])
        L.append(row("e0 projection only", e0, "dpay")[0])
        re_ = {}
        for nm, key, dol in (("e1 − e0, payout per slate", "dpay", True), ("e1 − e0, points per entry-break", "dpts", False), ("e1 − e0, finish percentile", "dpct", False)):
            line, res = row(nm, paired(e0, b1, key), key, dol)
            L.append(line)
            re_[nm] = res
        L.append("")
        # --- (f)
        F = [[d for d in docs if keep(d)] for docs in arms["ls3_f_S1000"]]
        first = lambda d, arm, f: (d["late"][0][arm][f] if d["late"] else 0.0)
        Tf = {arm: [[{"key": d["key"], "dpay": first(d, arm, "dpay"), "d10": first(d, arm, "d10")} for d in ds] for ds in F] for arm in ("th1", "th2", "ev1", "ev2")}
        nlate = sum(1 for d in F[0] if d["late"])
        L += ["### (f) Phone after 8 PM ET: the night's best 1 or 2 swaps at one check (projected ownership, live scores, Nights 1,000)", "",
              "Top-heavy equity = expected payout from finishing 10th or better (each contest's payout table, places 1–10). %d of %d slates have a break after 8 PM ET; the others count 0. "
              "Against no swaps after 8 PM ET (the entered lineups)." % (nlate, len(F[0])), ""] + HDR
        rf = {}
        for arm, lab in (("th1", "best 1 by top-heavy equity, first break after 8 PM"), ("th2", "best 2 by top-heavy equity, first break after 8 PM"),
                         ("ev1", "best 1 by EV (the page's objective)"), ("ev2", "best 2 by EV")):
            l1, r1 = row(lab + ", $", Tf[arm], "dpay")
            l2, r2 = row(lab + ", top-10 finishes", Tf[arm], "d10", False)
            L += [l1, l2]
            rf[arm] = (r1, r2)
        for n in ("1", "2"):
            pd_ = paired(Tf["ev" + n], Tf["th" + n], "dpay")
            p10 = paired(Tf["ev" + n], Tf["th" + n], "d10")
            l1, r1 = row("top-heavy − EV, best %s, $" % n, pd_, "dpay")
            l2, r2 = row("top-heavy − EV, best %s, top-10 finishes" % n, p10, "d10", False)
            L += [l1, l2]
            rf["diff" + n] = (r1, r2)
        sb = [b for d in F[0] for b in d["late"]]
        L += ["", "Where the objectives part (seed 11): the best swap of the night differs at %d of %d late slate-breaks; each entry's best single swap differs for %d of %d entry-breaks." % (
            sum(b["differ_best"] for b in sb), len(sb), sum(b["entry_differ"] for b in sb), sum(b["entries"] for b in sb)), "",
              "Which single check would be best (best 1 / best 2 by top-heavy equity, $ per slate over the slates that have that break; seeds 11 / 12):", "",
              "| Break after 8 PM ET | Slates | Best 1 | Best 2 | Top-10 finishes (best 1) |", "|---|---|---|---|---|"]
        byj = {}
        for j in range(1, 1 + max((len(d["late"]) for d in F[0]), default=0)):
            v = [[b for d in ds for b in d["late"] if b["order"] == j] for ds in F]
            mm = lambda arm, f: " / ".join("%+.2f" % S.mean(b[arm][f] for b in v[i]) if f == "d10" else money(S.mean(b[arm][f] for b in v[i])) for i in range(2))
            L.append("| %d | %d | %s | %s | %s |" % (j, len(v[0]), mm("th1", "dpay"), mm("th2", "dpay"), mm("th1", "d10")))
            byj[j] = (len(v[0]), [S.mean(b["th1"]["dpay"] for b in v[i]) for i in range(2)], [S.mean(b["th2"]["dpay"] for b in v[i]) for i in range(2)])
        L.append("")
        out += L
        summ[title] = {"a": {k: ([t[0] for t in v[0]], v[1]) for k, v in sa.items()}, "a_tot": tot_m, "bins": bins,
                       "b": {k: ([t[0] for t in v[0]], v[1]) for k, v in rb.items()}, "b_abs": {k: row("", Tb[k], "dpay")[1][0] and [t[0] for t in row("", Tb[k], "dpay")[1][0]] for k in Tb},
                       "b_tags": {k: row("", Tb[k], "dpay")[1][1] for k in Tb}, "upload": upload, "proxy_ok": proxy_ok, "field_ok": field_ok, "none_ok": none_ok,
                       "c": {c: ([t[0] for t in rc[c][0]], rc[c][1], [t[0] for t in rc[c][2]] if rc[c][2] else None, rc[c][3]) for c in CAPS},
                       "c_swaps": {c: [S.mean(n["swaps"] for n in Tc[c][i]) for i in range(2)] for c in CAPS},
                       "c_pts": {c: [S.mean(n["dpts"] for n in Tc[c][i]) for i in range(2)] for c in CAPS},
                       "c_pct": {c: [S.mean(n["dpct"] for n in Tc[c][i]) for i in range(2)] for c in CAPS}, "raise": higher,
                       "e": {k: ([t[0] for t in v[0]], v[1]) for k, v in re_.items()}, "e0": [S.mean(n["dpay"] for n in t) for t in e0],
                       "f": {k: ([t[0] for t in v[0][0]], v[0][1], [t[0] for t in v[1][0]], v[1][1]) for k, v in rf.items()}, "f_byj": byj, "f_nlate": nlate,
                       "f_differ": (sum(b["differ_best"] for b in sb), len(sb), sum(b["entry_differ"] for b in sb), sum(b["entries"] for b in sb))}
    rb_ = rebuild(arms["ls3_b1_S1000"][0], a)
    gate = rb_["within1"] >= 95 and rb_["nopbp"] < 5
    txt = ("**The rebuild check %s.** Rebuilt at full time from ESPN's play-by-play (the plays scored by DraftKings' college rules, a card without an ESPN id "
           "matched by name in the box score), against the box score's DraftKings points for every player who played: %d player-games, %.1f%% within 1 point, "
           "mean absolute miss %.2f. Started game-breaks without play-by-play at the decision: %d of %d (%.1f%%). Gate: 95%%+ within 1 point and under 5%% "
           "without play-by-play. What it can't show: that ESPN's play wallclock stamps were live (a play logged late counts as known at the decision)%s.") % (
        "passes" if gate else "FAILS: (e) is not read", rb_["n"], rb_["within1"], rb_["mae"], rb_["np"], rb_["ng"], rb_["nopbp"],
        "" if gate else "")
    out = [x.replace("REBUILD", txt) for x in out]
    for k in summ:
        summ[k]["rebuild"] = rb_; summ[k]["gate"] = gate
    head = ["# LATE SWAP LS3: late swap on the operator's commute (2026-12-04)", "",
            "Pre-registered in `lateswap_ls3_prereg_2026-12-04.md` (7a91b2bf), on LS1's harness and 20 build nights, seeds 11 and 12. Payout per slate = the mean over a "
            "slate's breaks of our summed payout difference (swapped minus entered), on real standings. `python3 scripts/dk_ls.py run --arm ls3_*` then "
            "`python3 scripts/dk_ls3_report.py` (br_rankings). Analysis only.", "", "SUMMARY", ""]
    A = summ["All nights"]
    m = lambda v: "%s / %s" % (money(v[0][0]), money(v[0][1]))
    lines = ["- **(a) Time windows:** the commute window (6–8 PM ET) alone is worth %s a slate (seeds 11 / 12, %s), %s of LS1's %s; at or before 8 PM ET %s (%s); after 8 PM ET %s (%s)." % (
                 m(A["a"]["6-8 PM ET only (the commute)"]), A["a"]["6-8 PM ET only (the commute)"][1],
                 " / ".join("%.0f%%" % (100 * A["a"]["6-8 PM ET only (the commute)"][0][i] / A["a_tot"][i]) if A["a_tot"][i] else "–" for i in range(2)),
                 "%s / %s" % (money(A["a_tot"][0]), money(A["a_tot"][1])), m(A["a"]["at or before 8 PM ET"]), A["a"]["at or before 8 PM ET"][1],
                 m(A["a"]["after 8 PM ET only"]), A["a"]["after 8 PM ET only"][1]),
             "- **(b) Ownership:** uploading each contest's ownership %s (b2 − b1 %s, %s); And-One as the ownership proxy %s (b3 − b2 %s, %s); And-One's standings as every main's field %s (b4 − b1 %s, %s)." % (
                 "is worth it" if A["upload"] else "is not worth it", m(A["b"]["b2 − b1 (uploading each contest)"]), A["b"]["b2 − b1 (uploading each contest)"][1],
                 "is good enough" if A["proxy_ok"] else "is not good enough", m(A["b"]["b3 − b2 (one main's ownership vs each)"]), A["b"]["b3 − b2 (one main's ownership vs each)"][1],
                 "is good enough" if A["field_ok"] else "is not good enough", m(A["b"]["b4 − b1 (one main's standings as the field)"]), A["b"]["b4 − b1 (one main's standings as the field)"][1]) + " No upload at all (b5, the field drawn from projected ownership) %s (b5 − b1 %s, %s)." % (
                 "is good enough" if A["none_ok"] else "is not good enough", m(A["b"]["b5 − b1 (no upload)"]), A["b"]["b5 − b1 (no upload)"][1]),
             "- **(c) Swap cap:** %s. Cap 1 %s, cap 3 %s, cap 4 %s, no cap %s a slate against cap 2's %s." % (
                 "keep 2" if not A["raise"] else "raise to " + A["raise"][0], *("%s / %s (%s)" % (money(A["c"][c][2][0]), money(A["c"][c][2][1]), A["c"][c][3]) for c in ("1", "3", "4", "8")),
                 "%s / %s" % (money(A["c"]["2"][0][0]), money(A["c"]["2"][0][1]))),
             "- **(f) Phone after 8 PM ET:** the best 1 swap by top-10 equity at the first break after 8 PM ET is worth %s a slate (%s), top-10 finishes %+.2f / %+.2f (%s); best 2 %s (%s). Top-heavy minus EV: best 1 %s (%s), best 2 %s (%s)." % (
                 "%s / %s" % (money(A["f"]["th1"][0][0]), money(A["f"]["th1"][0][1])), A["f"]["th1"][1], A["f"]["th1"][2][0], A["f"]["th1"][2][1], A["f"]["th1"][3],
                 "%s / %s" % (money(A["f"]["th2"][0][0]), money(A["f"]["th2"][0][1])), A["f"]["th2"][1],
                 "%s / %s" % (money(A["f"]["diff1"][0][0]), money(A["f"]["diff1"][0][1])), A["f"]["diff1"][1], "%s / %s" % (money(A["f"]["diff2"][0][0]), money(A["f"]["diff2"][0][1])), A["f"]["diff2"][1]),
             "- **(e) Live scores:** %s" % (("live minus projection-only %s a slate (%s); points %+.2f / %+.2f (%s)." % (
                 m(A["e"]["e1 − e0, payout per slate"]), A["e"]["e1 − e0, payout per slate"][1], A["e"]["e1 − e0, points per entry-break"][0][0],
                 A["e"]["e1 − e0, points per entry-break"][0][1], A["e"]["e1 − e0, points per entry-break"][1])) if A["gate"] else "not read: the rebuild check failed.")]
    head = [("\n".join(lines) if x == "SUMMARY" else x) for x in head]
    p = os.path.join(a.brr, "analysis", "cbb", "dk", "lateswap_ls3_2026-12-04.md")
    open(p, "w").write("\n".join(head + out) + "\n")
    print(json.dumps(summ, indent=1, default=str))


if __name__ == "__main__":
    main()
