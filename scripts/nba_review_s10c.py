"""NBA review, section 10 follow-up 2: H1 on our board, H3 swings by slot, and what lifts seats 4-6, as pre-registered in
analysis/nba/review/review_2026-12-01/prereg_s10c.md. Rows and seats from nba_review_s10b.build (section 10's estimated
seats: Underdog publishes none).

  python3 scripts/nba_review_s10c.py [--mirror ../jonboybeats/br-adp-mirror]
"""
import argparse, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_review_s10b as B      # noqa: E402

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")


def main(mirror_path):
    rows_by, _, _ = B.build(mirror_path)
    out = ["Section 10 follow-up 2: %d slates, %d teams (6-drafter contests; seats estimated)" % (len(rows_by), sum(len(v) for v in rows_by.values())), ""]
    pm = {d: v for d, v in rows_by.items() if any(r["h1b_both"] is not None for r in v)}
    out += ["## 1. H1 on our PM board (both R2/R3 picks the top of the board available vs neither; %d slates with a PM lock)" % len(pm), ""] + B.HEAD
    B.compare(pm, lambda r: r["early"] and r["h1b_both"], lambda r: r["early"] and r["h1b_none"], "**slots 1-3: both on the board's top vs neither**", out)
    B.compare(pm, lambda r: not r["early"] and r["h1b_both"], lambda r: not r["early"] and r["h1b_none"], "slots 4-6, for contrast", out)
    out += ["", "## 2. H3: swings from slots 4-6 against the same from slots 1-3 (each against no such swing in its group)", ""] + B.HEAD
    con = []
    for key, nm in (("v56", "a late value slide (6+ in rounds 5-6)"), ("low46", "a pick in rounds 4-6 drafted in under 50% of pods")):
        e = B.compare(rows_by, lambda r, k=key: r["early"] and r[k], lambda r, k=key: r["early"] and not r[k], "slots 1-3: " + nm, out)
        l = B.compare(rows_by, lambda r, k=key: not r["early"] and r[k], lambda r, k=key: not r["early"] and not r[k], "slots 4-6: " + nm, out)
        B.contrast(l, e, nm, con)
    out += ["", "Late − early contrast (positive = the swing pays more, or costs less, from slots 4-6):", "", "| swing | late − early | slates | tag |", "|---|---|---|---|"] + con
    out += ["", "(Q exposure by slot: section 10b, no difference.)", "",
            "## 3. What lifts seats 4-6 (each trait against its absence within the slot group)", ""] + B.HEAD
    con = []
    for key, nm, keep in (("etrq4", "ETR's final team total in the pod's top quartile", lambda r: r["etrq4"] is not None),
                          ("clvq4", "CLV top quartile", lambda r: r["clvq4"] is not None),
                          ("noc", "no center (avoid)", lambda r: True), ("snobb", "2+ team stack, no bring-back (avoid)", lambda r: True),
                          ("h1_both", "both R2/R3 picks the top ETR available", lambda r: r["h1_both"] or r["h1_none"])):
        l = B.compare(rows_by, lambda r, k=key, kp=keep: not r["early"] and kp(r) and r[k], lambda r, k=key, kp=keep: not r["early"] and kp(r) and not r[k],
                      "slots 4-6: " + nm, out)
        e = B.compare(rows_by, lambda r, k=key, kp=keep: r["early"] and kp(r) and r[k], lambda r, k=key, kp=keep: r["early"] and kp(r) and not r[k],
                      "slots 1-3: " + nm, out)
        B.contrast(l, e, nm, con)
    out += ["", "Late − early contrast (positive = the trait is worth more from slots 4-6):", "", "| trait | late − early | slates | tag |", "|---|---|---|---|"] + con
    print("\n".join(out))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--mirror", default=os.path.join(ROOT, "..", "jonboybeats", "br-adp-mirror"))
    main(ap.parse_args().mirror)
