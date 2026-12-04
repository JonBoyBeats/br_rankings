"""The display haircut's equivalence check on the LS1 nights (2026-12-04): scripts/dk_ls.py builds each night's input as
for LS1 (seed, Nights 1,000, cap 2), and scripts/dk_swap_hc_check.js proposes on dk_swap.js before (BEFORE.js, the file
as it was) and after (with the haircut restate at HC). Prints each night and the totals: proposals, differing swaps (must
be 0), differing unhaircut figures (must be 0: the board without hc is unchanged), and the first break's stated payout
(entered lineups, as LS2's calibration) before and after, against paid.
    python3 scripts/dk_swap_hc_check.py BEFORE.js --hc 7.17 --seed 11 [--jobs 4] [--out results.json]"""
import argparse, json, os, subprocess, sys, tempfile
from concurrent.futures import ProcessPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import dk_ls  # noqa: E402

_real_run = subprocess.run


def night(args):
    key, bf, a = args
    got = {}

    def run(cmd, **kw):          # dk_ls.run_night's call to dk_ls.js: the check instead, its answer kept here
        if any(str(x).endswith("dk_ls.js") for x in cmd):
            fi = cmd[-2]
            fo = fi + ".chk.json"
            r = _real_run(["node", "--max-old-space-size=3000", os.path.join(HERE, "dk_swap_hc_check.js"), a.before, fi, fo, str(a.hc)], capture_output=True, text=True)
            if r.returncode:
                got["err"] = r.stderr[-400:]
            else:
                got["res"] = json.load(open(fo))
            return subprocess.CompletedProcess(cmd, 1, "", "hc check: not an LS run")      # run_night stops here, writes nothing
        return _real_run(cmd, **kw)
    dk_ls.subprocess.run = run
    msg = dk_ls.run_night((key, bf, a))[1]
    return key, msg, got


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("before")
    ap.add_argument("--hc", type=float, required=True)
    ap.add_argument("--seed", type=int, default=11)
    ap.add_argument("--jobs", type=int, default=4)
    ap.add_argument("--out")
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--mirror", default=os.path.join(HERE, "..", "..", "br-adp-mirror"))
    ap.add_argument("--brr", default=os.path.join(HERE, "..", "..", "battle-royale-research"))
    ap.add_argument("--cache", default=os.path.join(tempfile.gettempdir(), "dk_ls_pbp"))
    a = ap.parse_args()
    a.before = os.path.abspath(a.before)
    # dk_ls.run_night's LS1 settings; arm "hccheck" so no LS output exists to skip on, and none is written
    a.arm, a.own, a.field, a.cap, a.live, a.late, a.S, a.force, a.check = "hccheck", "proj", "own", 2, "on", False, 1000, True, 0
    ls1 = {d["key"]: d for d in dk_ls.load(a.brr, "ls1", a.seed)}
    todo = [(k, f, a) for k, f, B in dk_ls.builds() if k in ls1 and (not a.only or k in a.only)]
    T = {"n": 0, "differ": 0, "rawDiffer": 0, "ev_before": 0.0, "ev_after": 0.0, "paid": 0.0, "nights": 0}
    per = {}
    with ProcessPoolExecutor(a.jobs) as ex:
        for key, msg, got in ex.map(night, todo):
            if "res" not in got:
                print(key, "FAILED", msg, got.get("err", ""), flush=True)
                continue
            r = got["res"]
            k1 = [x for x in r["rows"] if x["k"] == 1]
            paid = sum(x["pay0"] for x in ls1[key]["rows"] if x["k"] == 1)
            T["nights"] += 1
            for f in ("n", "differ", "rawDiffer"):
                T[f] += r[f]
            T["ev_before"] += sum(x["ev_before"] for x in k1)
            T["ev_after"] += sum(x["ev_after"] for x in k1)
            T["paid"] += paid
            per[key] = {"n": r["n"], "differ": r["differ"], "rawDiffer": r["rawDiffer"], "ev_before_k1": sum(x["ev_before"] for x in k1),
                        "ev_after_k1": sum(x["ev_after"] for x in k1), "paid_k1": paid}
            print("%s: %d proposals, %d differing swaps, %d differing unhaircut figures; first break stated $%.2f -> $%.2f, paid $%.2f"
                  % (key, r["n"], r["differ"], r["rawDiffer"], per[key]["ev_before_k1"], per[key]["ev_after_k1"], paid), flush=True)
    print("TOTAL seed %d hc %.2f: %d nights, %d proposals, %d differing swaps, %d differing unhaircut figures; first break stated $%.0f (%.2fx paid) -> $%.0f (%.2fx), paid $%.0f"
          % (a.seed, a.hc, T["nights"], T["n"], T["differ"], T["rawDiffer"], T["ev_before"], T["ev_before"] / (T["paid"] or float("nan")), T["ev_after"], T["ev_after"] / (T["paid"] or float("nan")), T["paid"]))
    if a.out:
        json.dump({"seed": a.seed, "hc": a.hc, "total": T, "nights": per}, open(a.out, "w"), indent=1)


if __name__ == "__main__":
    main()
