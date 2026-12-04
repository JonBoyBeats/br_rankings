"""LS3 (a) re-cut by position within the slate (2026-12-04, the operator via the coordinator; descriptive, a re-cut of LS3's
outputs, no new runs). Clock time is confounded with slate type, so the LS1 gain (cap 2, projected ownership, Nights
1,000: ls3_b1_S1000) is split by the share of the slate's games already locked at the break's decision (<33%, 33-66%,
>66%) and by slate start (a day slate: first tip before 3 PM ET; else evening). Aggregates only.

  python3 scripts/dk_ls3_position.py [--brr ../battle-royale-research] [--mirror ../br-adp-mirror]
"""
import argparse, datetime as dt, json, os, statistics as S
import dk_ls as D
import dk_sit as K
from dk_ls_report import dollar_tag, both, money, SEEDS, LAST
from dk_ls3_report import nightc, HDR, row


def games(mirror, d):
    """The slate's games and their tips (the lock card), as the harness's sl['tips'] are built."""
    a, _ = K.lock_doc(mirror, "dk_cbb_morning.json", d["date"], d["g"])
    tip = {}
    for c in a["players"].values():
        if c.get("game_start"):
            tip[c.get("event") or c.get("game")] = c["game_start"]
    return tip


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--brr", default=os.path.join(D.HERE, "..", "..", "battle-royale-research"))
    ap.add_argument("--mirror", default=os.path.join(D.HERE, "..", "..", "br-adp-mirror"))
    a = ap.parse_args()
    docs = [D.load(a.brr, "ls3_b1_S1000", s) for s in SEEDS]
    G = {d["key"]: games(a.mirror, d) for d in docs[0]}
    tips = {k: sorted(set(v.values())) for k, v in G.items()}

    def share(d, k):        # break k decides at tips[k]; locked = games tipped at or before tips[k - 1]
        t = tips[d["key"]]
        return sum(1 for x in G[d["key"]].values() if x <= t[k - 1]) / len(G[d["key"]])

    def binof(x):
        return "<33%" if x < 1 / 3 else "33-66%" if x <= 2 / 3 else ">66%"

    def day(d):             # first tip before 3 PM ET (EST: 20:00Z on the slate's day)
        return D.L.iso(tips[d["key"]][0]) < dt.datetime.fromisoformat(d["date"] + "T20:00:00+00:00")

    out = ["# LS3 (a) re-cut: position within the slate, not clock time (2026-12-04)", "",
           "Descriptive re-cut of LS3's outputs (`lateswap_ls3_2026-12-04.md`, d02a9678; arm b1: cap 2, projected ownership, Nights 1,000), asked by the operator "
           "because clock time is confounded with slate type. No new runs, no pre-registration; tags are rule 5 as in LS3 and read as description. "
           "A break's position = the share of its slate's games already locked at its decision (the next tip). Break index (first / middle / last) was "
           "not used: on 2- and 3-tip slates it has no middle and on 10-tip slates it lumps most breaks together, while the locked share compares across "
           "slate sizes. A day slate starts before 3 PM ET. Payout per slate = the mean over all the slate's breaks of our summed payout difference, the "
           "breaks outside the cut counting 0 (as LS3 (a)). `python3 scripts/dk_ls3_position.py` (br_rankings).", ""]
    summ = {}
    for title, keep in (("All nights", lambda d: True), ("Without 12-03", lambda d: d["date"] != LAST)):
        ds = [[d for d in x if keep(d)] for x in docs]
        cnt = {}
        for d in ds[0]:
            for b in d["breaks"]:
                kk = (binof(share(d, b["k"])), "day" if day(d) else "evening")
                cnt[kk] = cnt.get(kk, 0) + 1
        nd = sum(1 for d in ds[0] if day(d))
        L = ["## " + title, "", "Slates: %d day, %d evening. Breaks by locked share (day / evening): %s." % (
            nd, len(ds[0]) - nd, "; ".join("%s %d / %d" % (b, cnt.get((b, "day"), 0), cnt.get((b, "evening"), 0)) for b in ("<33%", "33-66%", ">66%"))), ""] + HDR
        res = {}
        for lab, sel, f in [("all breaks (LS1)", lambda d: True, lambda d, k: True)] + \
                [("locked " + b, lambda d: True, lambda d, k, b=b: binof(share(d, k)) == b) for b in ("<33%", "33-66%", ">66%")] + \
                [("day slates, all breaks", day, lambda d, k: True), ("evening slates, all breaks", lambda d: not day(d), lambda d, k: True)] + \
                [("%s slates, locked %s" % (t, b), (day if t == "day" else (lambda d: not day(d))), lambda d, k, b=b: binof(share(d, k)) == b)
                 for t in ("day", "evening") for b in ("<33%", "33-66%", ">66%")]:
            T = [[nightc(d, keepk=lambda k, d=d, f=f: f(d, k)) for d in x if sel(d)] for x in ds]
            if len(T[0]) < 2:
                L.append("| %s | %d | – | – | too few slates |" % (lab, len(T[0])))
                continue
            line, r = row(lab, T, "dpay")
            L.append(line)
            res[lab] = ([t[0] for t in r[0]], r[1], len(T[0]))
        L.append("")
        out += L
        summ[title] = res
    p = os.path.join(a.brr, "analysis", "cbb", "dk", "lateswap_ls3_position_2026-12-04.md")
    open(p, "w").write("\n".join(out) + "\n")
    print(json.dumps(summ, indent=1))


if __name__ == "__main__":
    main()
