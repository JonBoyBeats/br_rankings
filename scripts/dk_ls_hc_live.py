"""The late-swap display haircut's live h (2026-12-04, LS2 -> display only): LS2's leave-one-night-out h for a night not
yet seen, i.e. the mean first-break miss (simulated mean minus real final) of our entries over every LS1 night, pooled
as one set of entry-breaks (scripts/dk_ls.py fit_hc with no night held out). Printed per seed.
    python3 scripts/dk_ls_hc_live.py [battle-royale-research dir]"""
import glob, json, os, statistics as S, sys

brr = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "..", "battle-royale-research")
for seed in (11, 12):
    docs = [json.load(open(f)) for f in sorted(glob.glob(os.path.join(brr, "data", "dk", "cbb", "ls", "ls1_s%d" % seed, "*.json")))]
    docs = [d for d in docs if not d.get("skip")]
    x = [r["sim_mean"] - r["pts0"] for d in docs for r in d["rows"] if r["k"] == 1]
    print("seed %d: nights %d, first-break entries %d, h %.3f" % (seed, len(docs), len(x), S.mean(x)))
