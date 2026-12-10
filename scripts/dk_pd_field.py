"""The live P+D field per class, saved privately (2026-12-04, battle-royale-research fill_diag_prereg_2026-12-04 amendment 2).

For each saved build from the first P+D night (2026-12-03) on with no saved field yet, the page's P+D fields by contest
class (scripts/dk_pd_field.js, headless dk.html loaded as the fill shadows load it) are written to
<out>/<day>_<dg>.json in battle-royale-research (the fields carry paid-source ownership, so they never go in this repo).
`python3 scripts/dk_eval.py pdfield --pd-dir <out>` then grades them against the real fields (aggregates only).

  python3 scripts/dk_pd_field.py --mirror ../br-adp-mirror --sources ../battle-royale-research/data/dk/cbb/sources \\
      --out ../battle-royale-research/data/dk/cbb/pd_field
"""
import argparse, glob, json, os, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import dk_eval as E                   # noqa: E402
import dk_fill_shadow as FS           # noqa: E402

PD_FROM = "2026-12-03"


def run(mirror, sources, out, only=None, force=False, builds=None):
    os.makedirs(out, exist_ok=True)
    done = []
    for bf in sorted(glob.glob(os.path.join(builds or E.BUILDS, "dk_bank_*.json"))):
        B = json.load(open(bf))
        key = "%s_%s" % (B.get("day"), B.get("draft_group"))
        if (B.get("day") or "") < PD_FROM or (only and key not in only):
            continue
        of = os.path.join(out, key + ".json")
        if os.path.exists(of) and not force:
            continue
        night, why = FS.night_files(mirror, B, sources)
        if not night:
            print("  pd field %s: %s" % (key, why))
            continue
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as t:
            json.dump(night, t)
            nf = t.name
        r = subprocess.run(["node", os.path.join(HERE, "dk_pd_field.js"), nf, bf], capture_output=True, text=True, timeout=3600)
        os.unlink(nf)
        try:
            o = json.loads(r.stdout.strip().splitlines()[-1])
        except (ValueError, IndexError):
            print("  pd field %s: FAILED %s" % (key, (r.stderr or "")[-300:]))
            continue
        if not o.get("types"):
            print("  pd field %s: no P+D fields on the page (%s)" % (key, o.get("errors") or o.get("err")))
            continue
        json.dump({"date": B.get("day"), "draft_group": str(B.get("draft_group")), "types": o["types"], "classes": o.get("classes") or {}, "types_prev": o.get("types_prev") or {}, "puj": o.get("puj"),
                   "errors": o.get("errors") or []}, open(of, "w"))
        print("  pd field %s: %s" % (key, ", ".join("%s %d" % (k, len(v)) for k, v in sorted(o["types"].items()))))
        done.append(key)
    return done


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--mirror", required=True)
    ap.add_argument("--sources", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args(argv)
    run(E.Mirror(a.mirror), a.sources, a.out, set(a.only) if a.only else None, a.force)


if __name__ == "__main__":
    main()
