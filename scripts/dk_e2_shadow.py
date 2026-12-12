"""The e2 projection shadow (2026-12-12, Jon via the hub; logging and grading only: the live projection and the fill
are unchanged). battle-royale-research research/bank_cut_oracle/minutes_blend.py, arm e2, ported once here:

  e2 = blended minutes x the player's median points-per-minute across sources

  minutes sources  ours = the lock-time slate's `min` (the mirror's dk_cbb_morning.json, last version before the start);
                   Gajewski / RotoWire = src_min in battle-royale-research data/dk/cbb/sources/<source>_table.csv
  blended minutes  per tier of OUR projected minutes (under 12, 12-22, 22-30, 30+): each source weighted 1 / (its minutes
                   MAE in that tier over EARLIER slates only, against the real `min` in analysis/cbb/dk/<slate>.csv,
                   Out players left out), normalised over the sources the player has; weight 1 where a source has no
                   past error (so equal weights on the first slate)
  points per min.  the median of lock / ours, Gajewski src_fp / src_min, RotoWire src_fp / src_min (those defined)
  e2               blended minutes x that median; a player Out, with no minutes of ours or no rate keeps the lock value
  lock             fp_dk x the gate's Questionable factor (DKSim.gatedProj)

The arm is graded by the CUT (minutes_blend.py's oracle, oracle_cut.js): the build's saved bank re-cut through
DKSim.cutPool at the build's Keep / Cut % / nights, mode merit, rank cash, the build's idea groups, the simulated field at
lock, on the night's largest And-One; twice with the same seed, once on the lock projection ("live") and once on e2.
scripts/dk_e2_shadow.js does the cut. One file per build in analysis/cbb/dk/e2_shadow/<day>_<dg>.json: the kept bank
indexes per arm and aggregates (tier weights, counts); NO per-player source value (the sources are paid, this repo is
public). dk_eval.py e2shadow (run by cutshadow, nightly) grades them into e2_shadow_eval.csv.

The paid source tables live only in battle-royale-research, which the nightly job can't read: the nightly run logs
"e2: skipped (private sources)" (e2_shadow_log.csv) and the CBB morning report runs this by hand:
  python3 scripts/dk_e2_shadow.py --mirror ../br-adp-mirror --sources ../battle-royale-research/data/dk/cbb/sources [--force] [--only DAY_DG]
"""
import argparse, csv, datetime as dt, glob, json, os, statistics, subprocess, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dk_eval as E                  # noqa: E402

OUT = os.path.join(E.DK, "e2_shadow")
LOG = os.path.join(E.DK, "e2_shadow_log.csv")
LOG_COLS = ["at", "date", "draft_group", "status", "why"]
E2_START = "2026-11-28"              # minutes_blend.py's first slate (Gajewski's table from here on)
SOURCES = ("gajewski", "rotowire")
TIERS = [0, 12, 22, 30, 99]
LAB = ["under 12", "12-22", "22-30", "30+"]
S3 = ("ours", "gaj", "rw")
SKIP_WHY = "private sources (gajewski+rotowire); run by hand in the morning report"


def tier(m):
    """pd.cut(ours, TIERS, labels=LAB, right=False): None outside [0, 99)."""
    for lo, hi, lab in zip(TIERS, TIERS[1:], LAB):
        if lo <= m < hi:
            return lab
    return None


def _ok(v):
    return v is not None and v == v


def _mean(xs):
    return sum(xs) / len(xs) if xs else float("nan")


def weights(past):
    """{tier: {source: weight}} from the earlier slates' rows (actual known, not Out): 1 / MAE, 1.0 without one."""
    out = {}
    for t in LAB:
        p = [r for r in past if r["tier"] == t]
        wt = {}
        for c in S3:
            mae = _mean([abs(r[c] - r["actual"]) for r in p if _ok(r[c])]) if p else float("nan")
            wt[c] = 1 / mae if _ok(mae) and mae > 0 else 1.0
        out[t] = wt
    return out


def project(rows, wt):
    """{id: e2} for one slate's rows (dicts: id, status, ours, lock, gaj, rw, gaj_fp, rw_fp; NaN where a source lacks
    the player) under the tier weights wt; plus per-row blend and ppm for the tests."""
    out, info = {}, {}
    for r in rows:
        t = r.get("tier") or tier(r["ours"])
        blend = float("nan")
        if t is not None:
            w = {c: (wt[t][c] if _ok(r[c]) else 0.0) for c in S3}
            blend = sum((r[c] if _ok(r[c]) else 0.0) * w[c] for c in S3) / sum(w.values())
        rates = [r["lock"] / r["ours"] if r["ours"] > 0 else float("nan"),
                 r["gaj_fp"] / r["gaj"] if _ok(r["gaj"]) and r["gaj"] > 0 else float("nan"),
                 r["rw_fp"] / r["rw"] if _ok(r["rw"]) and r["rw"] > 0 else float("nan")]
        rates = [x for x in rates if _ok(x)]
        ppm = statistics.median(rates) if rates else float("nan")
        ok = r["status"] != "Out" and r["ours"] > 0
        out[r["id"]] = blend * ppm if ok and _ok(ppm) else r["lock"]
        info[r["id"]] = (blend, ppm)
    return out, info


def slate_rows(players, gaj, rw, actual, qf):
    """minutes_blend.py's rows for one slate: every player with a projection (fp_dk), the sources' minutes and points."""
    nan = float("nan")
    rows = []
    for k, v in players.items():
        if v.get("fp_dk") is None:
            continue
        lock = v["fp_dk"] * (qf if v.get("status") == "Questionable" and not v.get("zero_gp") else 1)
        g, w = gaj.get(k) or {}, rw.get(k) or {}
        r = dict(id=k, status=v.get("status") or "", ours=v.get("min") or 0.0, lock=lock,
                 gaj=g.get("min", nan), rw=w.get("min", nan), gaj_fp=g.get("fp", nan), rw_fp=w.get("fp", nan), actual=actual.get(k, nan))
        r["tier"] = tier(r["ours"])
        rows.append(r)
    return rows


def source_tables(src_dir):
    """{source: {slate: {dk_id: {min, fp}}}} from <source>_table.csv (the first row per slate and player)."""
    out = {}
    for s in SOURCES:
        d = {}
        with open(os.path.join(src_dir, s + "_table.csv"), newline="", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                p = d.setdefault(r["slate"], {})
                if r["dk_id"] not in p:
                    p[r["dk_id"]] = {"min": E.num(r.get("src_min")), "fp": E.num(r.get("src_fp"))}
        for sl in d.values():
            for k, v in sl.items():
                sl[k] = {a: (x if x is not None else float("nan")) for a, x in v.items()}
        out[s] = d
    return out


def table_commits(src_dir):
    """{source: the table's last commit time (ISO) in the checkout --sources points into, as of this run} (None where git
    can't tell: not a git checkout, the file untracked or missing)."""
    out = {}
    for s in SOURCES:
        f = s + "_table.csv"
        r = subprocess.run(["git", "-C", src_dir, "log", "-1", "--format=%cI", "--", f], capture_output=True, text=True) \
            if os.path.isdir(src_dir) else None
        t = (r.stdout.strip() if r is not None and not r.returncode else "")
        out[s] = t or None
    return out


def src_after_lock(commits, start):
    """("1" | "0" | "unknown", reason): "1" when any source table read was last committed after the slate's lock (it holds
    an upload from after lock), "0" when every one was committed before it, "unknown" when git can't tell or no lock time."""
    if start is None:
        return "unknown", "no lock time for the slate"
    st = start if start.tzinfo else start.replace(tzinfo=dt.timezone.utc)
    lock = st.strftime("%Y-%m-%dT%H:%MZ")
    none = [s for s in SOURCES if not commits.get(s)]
    late = [s for s in SOURCES if commits.get(s) and E.iso(commits[s]) > st]
    if late:
        return "1", "%s committed after lock %s (%s)" % (" and ".join(s + "_table.csv" for s in late), lock,
                                                          ", ".join(E.iso(commits[s]).astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ") for s in late))
    if none:
        return "unknown", "git can't tell when %s was committed" % " and ".join(s + "_table.csv" for s in none)
    return "0", "every source table committed before lock %s" % lock


def actual_minutes(key):
    """{dk_id: real minutes} from the graded record analysis/cbb/dk/<slate>.csv ({} before it is graded)."""
    f = os.path.join(E.DK, key + ".csv")
    out = {}
    for r in (E.read(f) if os.path.exists(f) else []):
        m = E.num(r.get("min"))
        if m is not None and r.get("dk_id"):
            out[r["dk_id"]] = m
    return out


def lock_slate(mirror, B):
    """(the slate's players at lock, start, the night for the sim, why), as battle-royale-research
    research/bank_cut_oracle/extract.py: the start from the first dk_cbb_morning.json around the day listing the draft
    group, the last version before it with the slate's players, and the simulated field (dk_cbb_field.json) at lock."""
    g, day = str(B["draft_group"]), B["day"]
    t0 = E.iso(day + "T00:00:00Z")
    start = None
    for _, sha in reversed(mirror.versions(E.SLATES, t0 - dt.timedelta(days=1), t0 + dt.timedelta(days=2))):
        s = next((x for x in mirror.show(sha, E.SLATES).get("slates") or [] if str(x["draft_group_id"]) == g), None)
        if s:
            start = E.iso(s["start"])
            break
    if start is None:
        return None, None, None, "no slate in the mirror's history"
    for _, sha in reversed(mirror.versions(E.SLATES, start - dt.timedelta(days=2), start)):
        s = next((x for x in mirror.show(sha, E.SLATES).get("slates") or [] if str(x["draft_group_id"]) == g), None)
        if s and s.get("players"):
            fd = E.at_lock(mirror, "dk_cbb_field.json", start, g)
            F = ((fd or {}).get("slates") or {}).get(g)
            if not F or not F.get("field"):
                return None, None, None, "no simulated field saved before lock"
            return s["players"], start, {"slate": s, "field": {"field": F["field"], "own": F.get("own") or {}}, "z": fd.get("z")}, None
    return None, None, None, "no dk_cbb_morning.json with the slate's players before lock"


def main_contest(day, g, field_rows=None):
    """(contest id, entries) of the night's largest And-One in field_lineups.csv (minutes_blend.py's grading contest), or (None, 0)."""
    rows = field_rows if field_rows is not None else (E.read(E.FIELD_LINEUPS) if os.path.exists(E.FIELD_LINEUPS) else [])
    size = {}
    for r in rows:
        if str(r["draft_group"]) == str(g) and r.get("date") == day and "And-One" in (r.get("contest") or ""):
            size[r["contest_id"]] = E.num(r.get("size")) or 0
    if not size:
        return None, 0
    cid = max(sorted(size), key=lambda c: size[c])
    return cid, size[cid]


def builds(builds_dir=None):
    out = []
    for bf in sorted(glob.glob(os.path.join(builds_dir or E.BUILDS, "dk_bank_*.json"))):
        B = json.load(open(bf))
        if (B.get("day") or "") >= E2_START and B.get("pool"):
            out.append((bf, B, "%s_%s" % (B["day"], B["draft_group"])))
    return out


def log(row, path=None):
    path = path or LOG
    new = not os.path.exists(path)
    with open(path, "a", newline="") as f:
        w = csv.DictWriter(f, LOG_COLS, lineterminator="\r\n")
        if new:
            w.writeheader()
        w.writerow(row)


def log_skips(builds_dir=None, out_dir=None, path=None):
    """The nightly job's line (no private sources there): each build from E2_START with no e2 file is logged "skipped"
    once (e2_shadow_log.csv); returns the keys."""
    path = path or LOG
    seen = {(r["date"], r["draft_group"], r["status"]) for r in (E.read(path) if os.path.exists(path) else [])}
    keys = []
    for _, B, key in builds(builds_dir):
        if os.path.exists(os.path.join(out_dir or OUT, key + ".json")):
            continue
        keys.append(key)
        if (B["day"], str(B["draft_group"]), "skipped") not in seen:
            log({"at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "date": B["day"], "draft_group": str(B["draft_group"]),
                 "status": "skipped", "why": SKIP_WHY}, path)
    return keys


def run(mirror, src_dir, force=False, only=None, builds_dir=None):
    os.makedirs(OUT, exist_ok=True)
    T = source_tables(src_dir)
    commits = table_commits(src_dir)
    gate = json.load(open(os.path.join(E.DK, "gate.json")))
    hist, done = [], []                  # hist: earlier slates' rows (walk-forward), in date order
    for bf, B, key in builds(builds_dir):
        base = {"at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "date": B["day"], "draft_group": str(B["draft_group"])}
        if key not in T["gajewski"]:
            if (not only or key in only) and not os.path.exists(os.path.join(OUT, key + ".json")):
                log(dict(base, status="failed", why="no Gajewski rows for the slate"))
                print("  e2 shadow %s: no Gajewski rows" % key)
            continue
        players, start, night, why = lock_slate(mirror, B)
        if not players:
            if not only or key in only:
                log(dict(base, status="pending" if why == "no night record yet" else "failed", why=why))
                print("  e2 shadow %s: %s" % (key, why))
            continue
        qf = (((B.get("gate") or gate).get("questionable") or {}).get("factor")) or 1.0
        rows = slate_rows(players, T["gajewski"].get(key, {}), T["rotowire"].get(key, {}), actual_minutes(key), qf)
        past = [r for r in hist if _ok(r["actual"]) and r["status"] != "Out"]
        wt = weights(past)
        hist += rows
        of = os.path.join(OUT, key + ".json")
        if (only and key not in only) or (os.path.exists(of) and not force):
            continue
        cid, size = main_contest(B["day"], B["draft_group"])
        e2, _ = project(rows, wt)
        flag, reason = src_after_lock(commits, start)
        if cid is None:
            log(dict(base, status="pending", why="no And-One in field_lineups.csv yet"))
            print("  e2 shadow %s: no And-One standings yet" % key)
            continue
        with tempfile.TemporaryDirectory() as td:
            nf, pf = os.path.join(td, "night.json"), os.path.join(td, "proj.json")
            json.dump(night, open(nf, "w"))
            json.dump({"e2": {k: round(v, 3) for k, v in e2.items()}}, open(pf, "w"))
            r = subprocess.run(["node", os.path.join(os.path.dirname(os.path.abspath(__file__)), "dk_e2_shadow.js"), nf, bf, pf, str(cid)],
                               capture_output=True, text=True, timeout=7200)
        try:
            o = json.loads(r.stdout) if not r.returncode else None
        except ValueError:
            o = None
        if not o or o.get("err") or not (o.get("arms") or {}).get("e2"):
            why = (o or {}).get("err") or (r.stderr.strip()[-300:] if r.returncode else "") or "an empty cut"
            log(dict(base, status="failed", why=why))
            print("  e2 shadow %s: FAILED %s" % (key, why))
            continue
        tot = {t: sum(wt[t].values()) for t in LAB}
        doc = {"date": B["day"], "draft_group": str(B["draft_group"]), "made_at": base["at"], "contest_id": str(cid), "entries": int(size),
               "bank_n": len(B["pool"]), "bank_used": o["bank"], "cut": o["cut"], "arms": o["arms"],
               # aggregates only (no per-player value): the walk-forward tier weights and how many players moved
               "weights": {t: {c: round(wt[t][c] / tot[t], 4) for c in S3} for t in LAB}, "past_rows": len(past),
               "players": len(rows), "with_gajewski": sum(1 for x in rows if _ok(x["gaj"])), "with_rotowire": sum(1 for x in rows if _ok(x["rw"])),
               "changed": sum(1 for x in rows if round(e2[x["id"]], 3) != round(x["lock"], 3)),
               # a source upload after lock would flatter e2: the tables read, by their last commit as of this run
               "lock": start.strftime("%Y-%m-%dT%H:%M:%SZ"), "src_commits": commits, "src_after_lock": flag, "src_reason": reason}
        json.dump(doc, open(of, "w"), separators=(",", ":"))
        log(dict(base, status="ok", why="contest %s; kept live %d, e2 %d" % (cid, len(o["arms"]["live"]["keep"]), len(o["arms"]["e2"]["keep"]))))
        print("  e2 shadow %s: contest %s, kept live %d, e2 %d (%ss / %ss)" % (key, cid, len(o["arms"]["live"]["keep"]), len(o["arms"]["e2"]["keep"]),
                                                                            o["arms"]["live"]["seconds"], o["arms"]["e2"]["seconds"]))
        done.append(key)
    return done


def add_flags(mirror, src_dir, only=None, builds_dir=None):
    """Existing e2 files without src_after_lock (made before 2026-12-12's flag): the flag added from the tables' last
    commit as of this run and the slate's lock, nothing else rewritten."""
    commits = table_commits(src_dir)
    for _, B, key in builds(builds_dir):
        of = os.path.join(OUT, key + ".json")
        if (only and key not in only) or not os.path.exists(of):
            continue
        d = json.load(open(of))
        if "src_after_lock" in d:
            continue
        _, start, _, _ = lock_slate(mirror, B)
        flag, reason = src_after_lock(commits, start)
        d.update({"lock": start.strftime("%Y-%m-%dT%H:%M:%SZ") if start else None, "src_commits": commits, "src_after_lock": flag, "src_reason": reason})
        json.dump(d, open(of, "w"), separators=(",", ":"))
        print("  e2 shadow %s: src_after_lock %s (%s)" % (key, flag, reason))


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--mirror", required=True)
    ap.add_argument("--sources", required=True, help="battle-royale-research data/dk/cbb/sources (private)")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--builds")
    ap.add_argument("--flags-only", action="store_true", help="add src_after_lock to existing files only (no cut)")
    a = ap.parse_args(argv)
    if a.flags_only:
        return add_flags(E.Mirror(a.mirror), a.sources, set(a.only) if a.only else None, a.builds)
    run(E.Mirror(a.mirror), a.sources, a.force, set(a.only) if a.only else None, a.builds)


if __name__ == "__main__":
    main()
