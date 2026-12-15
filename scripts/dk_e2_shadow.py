"""The e2 projection shadow (2026-12-12, Jon via the hub; logging and grading only: the live projection and the fill
are unchanged). battle-royale-research research/bank_cut_oracle/minutes_blend.py, arm e2, ported once here:

  e2 = blended minutes x the player's median points-per-minute across sources

  minutes sources  ours = the lock-time slate's `min` (the mirror's dk_cbb_morning.json, last version before the start);
                   Gajewski / RotoWire = src_min in battle-royale-research data/dk/cbb/sources/<source>_table.csv
                   (point-in-time, 2026-12-12: each table as of its last git commit before the slate's lock)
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
import argparse, csv, datetime as dt, glob, io, json, os, statistics, subprocess, sys, tempfile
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
# Two more arms in the same re-cut (2026-12-12, the hub; shadow, graded forward from ARMS_FROM, read at 10 slates like e2):
#   ppmcal   the rate recalibration by salary band (proj-2026-12-13-ppm-band): the lock value x the band's factor for a
#            player with minutes of ours, not Out (fit on 12-03..12-11: actual points / (our ppm x actual minutes), players
#            we projected 15+ minutes; $4.5-6K held at 1.00, its minutes run 5% high and its points were even)
#   gjcheap  under $4.5K, where (Gajewski - ours - m) >= 3 (m = the slate's median Gajewski - ours over Gajewski 15+, the
#            field's view's m): ours + 0.65 x (Gajewski - ours), x the Questionable factor; everyone else the lock value
ARMS_FROM = "2026-12-13"
PPM_BANDS = ((4500, 1.10), (6000, 1.00), (7500, 1.05), (float("inf"), 1.04))     # (salary below, factor)
GJC = {"sal_below": 4500, "edge": 3.0, "w": 0.65, "med_fp": 15.0}
# 2026-12-15 (Jon): the source rules (versions.csv proj-2026-12-15-src-rules) are the page's projection from the 12-15 slate. Their arm,
# "rules", joins the re-cut from RULES_FROM: each player's rules value (dk_blend.js DKBlend.rulesOne, the page's own rule, run in node;
# battle-royale-research dk_blend.rules_one is checked against it) on the lock value, as the page applies it (lock x rules / fp_dk).
# e2 stays as the comparison arm. ppmcal and gjcheap are retired from RETIRED on: not computed for those slates; their files and
# graded rows before it are kept.
RULES_FROM = "2026-12-15"
RETIRED = {"ppmcal": "2026-12-15", "gjcheap": "2026-12-15"}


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


def ppm_band(sal):
    return next(f for hi, f in PPM_BANDS if (sal or 0) < hi)


def lock_value(v, qf):
    return v["fp_dk"] * (qf if v.get("status") == "Questionable" and not v.get("zero_gp") else 1)


def ppmcal(players, qf):
    """{id: ppmcal} for every player with a projection: the lock value x ppm_band(salary) when he has minutes of ours and
    isn't Out, else the lock value."""
    return {k: lock_value(v, qf) * (ppm_band(v.get("salary")) if v.get("status") != "Out" and (v.get("min") or 0) > 0 else 1.0)
            for k, v in players.items() if v.get("fp_dk") is not None}


def gjcheap(players, gaj, qf):
    """({id: gjcheap}, m, moved) for every player with a projection; gaj: {id: {fp}} (the pinned table's slate rows)."""
    g = {k: gaj[k]["fp"] for k in gaj if _ok(gaj[k].get("fp")) and gaj[k]["fp"] > 0 and k in players and players[k].get("fp_dk") is not None}
    gaps = [g[k] - players[k]["fp_dk"] for k in g if g[k] > GJC["med_fp"]]
    m = statistics.median(gaps) if gaps else None
    out, moved = {}, 0
    for k, v in players.items():
        if v.get("fp_dk") is None:
            continue
        out[k] = lock_value(v, qf)
        if m is not None and k in g and v.get("status") != "Out" and (v.get("salary") or 0) < GJC["sal_below"] and g[k] - v["fp_dk"] - m >= GJC["edge"]:
            out[k] = (v["fp_dk"] + GJC["w"] * (g[k] - v["fp_dk"])) * (lock_value(v, qf) / v["fp_dk"] if v["fp_dk"] else 1)
            moved += 1
    return out, m, moved


def rules_arm(players, gaj, rw, qf):
    """({id: rules value}, {rule: players}) for every player with a projection: the lock value x (DKBlend.rulesOne's points / fp_dk),
    the lock value where fp_dk is 0; gaj / rw: {id: {min, fp}} (the pinned tables' slate rows, NaN where blank)."""
    js = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "dk_blend.js")
    cl = lambda d: None if not d or not _ok(d.get("min")) or not _ok(d.get("fp")) else {"min": d["min"], "fp": d["fp"]}
    inp = {k: {"us": {"min": v.get("min"), "fp": v["fp_dk"], "gp": v.get("gp"), "status": v.get("status") or None},
               "gj": cl(gaj.get(k)), "rw": cl(rw.get(k))} for k, v in players.items() if v.get("fp_dk") is not None}
    r = subprocess.run(["node", "-e", "const B=require(process.argv[1]),I=JSON.parse(require('fs').readFileSync(0,'utf8')),o={};"
                        "for(const k in I){const x=B.rulesOne(I[k].us,I[k].gj,I[k].rw);o[k]=[x.fp,x.rule];}console.log(JSON.stringify(o));", js],
                       input=json.dumps(inp), capture_output=True, text=True, timeout=600, check=True)
    o, out, n = json.loads(r.stdout), {}, {}
    for k, (fp, rule) in o.items():
        v = players[k]
        out[k] = lock_value(v, qf) * (fp / v["fp_dk"]) if v["fp_dk"] else lock_value(v, qf)
        n[rule] = n.get(rule, 0) + 1
    return out, n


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


def parse_table(text):
    """{slate: {dk_id: {min, fp}}} from a <source>_table.csv's text (the first row per slate and player; NaN where blank)."""
    d = {}
    for r in csv.DictReader(io.StringIO(text, newline="")):
        p = d.setdefault(r["slate"], {})
        if r["dk_id"] not in p:
            p[r["dk_id"]] = {a: (x if x is not None else float("nan")) for a, x in (("min", E.num(r.get("src_min"))), ("fp", E.num(r.get("src_fp"))))}
    return d


def source_tables(src_dir):
    """{source: {slate: {dk_id: {min, fp}}}} from the CURRENT <source>_table.csv files (the tests; the runs read
    pinned_tables)."""
    return {s: parse_table(open(os.path.join(src_dir, s + "_table.csv"), encoding="utf-8").read()) for s in SOURCES}


def _git(src_dir, *a):
    if not os.path.isdir(src_dir):
        return None
    r = subprocess.run(["git", "-C", src_dir] + list(a), capture_output=True, text=True)
    return r.stdout if not r.returncode else None


def pinned_version(src_dir, source, lock):
    """(sha, commit time ISO) of the source table's last commit before the lock, in the --sources checkout (git log -1
    --before=<lock>); (None, None) when there is none or git can't tell."""
    out = _git(src_dir, "log", "-1", "--before=" + lock.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
               "--format=%H %cI", "--", source + "_table.csv")
    if not out or not out.strip():
        return None, None
    sha, t = out.split()
    return sha, t


_TABLES = {}


def pinned_tables(src_dir, lock):
    """({source: {slate: {dk_id: {min, fp}}}}, {source: {sha, committed}}) as the tables stood at the lock: each one's
    last commit before it (git show <sha>:<table>), never the current file. A source with no pre-lock version: {}."""
    T, V = {}, {}
    for s in SOURCES:
        sha, t = pinned_version(src_dir, s, lock)
        V[s] = {"sha": sha, "committed": t}
        if sha and (s, sha) not in _TABLES:
            txt = _git(src_dir, "show", "%s:./%s_table.csv" % (sha, s))
            _TABLES[(s, sha)] = parse_table(txt) if txt is not None else None
        T[s] = _TABLES.get((s, sha)) or {} if sha else {}
        if sha and _TABLES.get((s, sha)) is None:
            V[s]["sha"] = None
    return T, V


RAW_PRELOCK = "table built after lock; raw files pre-lock"     # the fixed reason the raw-file trigger counts (the hub, 2026-12-12)


def raw_prelock(src_dir, key, lock):
    """True when a raw Gajewski or RotoWire file for the slate (<source>/<day>_<dg>* or <day>_all*, in the --sources
    checkout) was first committed before the lock (git log --diff-filter=A --before, read-only)."""
    day, g = key.split("_", 1)
    for s in SOURCES:
        out = _git(src_dir, "log", "-1", "--diff-filter=A", "--before=" + lock.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                   "--format=%H", "--", "%s/%s_%s*" % (s, day, g), "%s/%s_all*" % (s, day))
        if out and out.strip():
            return True
    return False


COVER_MIN = 90.0          # % of the bank's players with a Gajewski or RotoWire row in the pre-lock tables; below: unknown


def coverage(pool, T, key):
    """% of the bank's distinct players with a Gajewski or RotoWire row for the slate in the tables T."""
    ids = {str(x) for L in pool for x in L}
    have = set((T.get("gajewski") or {}).get(key, {})) | set((T.get("rotowire") or {}).get(key, {}))
    return round(100.0 * len(ids & have) / len(ids), 1) if ids else 0.0


def src_flag(V, cov, lock):
    """("0" | "unknown", reason) for a run on point-in-time tables: 0 when both tables were read at a version committed
    before the lock and the bank coverage is at least COVER_MIN; unknown when a table has no pre-lock version or the
    coverage is low. ("1", a table read after lock, can't happen with pinned inputs; it stays defined for older files.)"""
    if lock is None:
        return "unknown", "no lock time for the slate"
    lk = lock.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    none = [s for s in SOURCES if not (V.get(s) or {}).get("sha")]
    if none:
        return "unknown", "no %s version committed before lock %s" % (" or ".join(s + "_table.csv" for s in none), lk)
    if cov < COVER_MIN:
        return "unknown", "pre-lock tables cover %.1f%% of the bank's players (under %.0f%%), lock %s" % (cov, COVER_MIN, lk)
    return "0", "pinned pre-lock tables (lock %s), %.1f%% of the bank's players covered" % (lk, cov)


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
    """Each build from E2_START, on point-in-time inputs: the source tables as they stood at the slate's lock (each one's
    last commit before it, pinned_tables), for the slate itself and for the earlier slates its tier weights come from."""
    os.makedirs(OUT, exist_ok=True)
    gate = json.load(open(os.path.join(E.DK, "gate.json")))
    seen, done = [], []                  # seen: earlier slates (key, players at lock, Q factor), in date order
    for bf, B, key in builds(builds_dir):
        base = {"at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "date": B["day"], "draft_group": str(B["draft_group"])}
        players, start, night, why = lock_slate(mirror, B)
        if not players:
            if not only or key in only:
                log(dict(base, status="pending" if why == "no night record yet" else "failed", why=why))
                print("  e2 shadow %s: %s" % (key, why))
            continue
        qf = (((B.get("gate") or gate).get("questionable") or {}).get("factor")) or 1.0
        seen.append((key, players, qf))
        of = os.path.join(OUT, key + ".json")
        if (only and key not in only) or (os.path.exists(of) and not force):
            continue
        cid, size = main_contest(B["day"], B["draft_group"])
        if cid is None:
            log(dict(base, status="pending", why="no And-One in field_lineups.csv yet"))
            print("  e2 shadow %s: no And-One standings yet" % key)
            continue
        T, V = pinned_tables(src_dir, start)
        tab = lambda k, p_, q: slate_rows(p_, T["gajewski"].get(k, {}), T["rotowire"].get(k, {}), actual_minutes(k), q)
        past = [r for k, p_, q in seen[:-1] for r in tab(k, p_, q) if _ok(r["actual"]) and r["status"] != "Out"]
        wt = weights(past)
        rows = tab(key, players, qf)
        e2, _ = project(rows, wt)
        live_arm = lambda a: B["day"] < RETIRED[a]      # ppmcal / gjcheap: computed only before their retirement (2026-12-15)
        pc = ppmcal(players, qf) if live_arm("ppmcal") else None
        gc, gm, g_moved = gjcheap(players, T["gajewski"].get(key, {}), qf) if live_arm("gjcheap") else (None, None, None)
        ru, ru_n = rules_arm(players, T["gajewski"].get(key, {}), T["rotowire"].get(key, {}), qf) if B["day"] >= RULES_FROM else (None, None)
        cov = coverage(B["pool"], T, key)
        flag, reason = src_flag(V, cov, start)
        if flag != "0" and not any(key in (T.get(x) or {}) for x in SOURCES) and raw_prelock(src_dir, key, start):
            reason = "%s (%s)" % (RAW_PRELOCK, reason)
        # the private repo's commit ids stay out of this public repo: printed for the record of the run, never written
        print("  e2 shadow %s: tables read at %s" % (key, ", ".join("%s %s (%s)" % (k, (v["sha"] or "none")[:12], v["committed"] or "-") for k, v in V.items())), flush=True)
        with tempfile.TemporaryDirectory() as td:
            nf, pf = os.path.join(td, "night.json"), os.path.join(td, "proj.json")
            json.dump(night, open(nf, "w"))
            json.dump({a: {k: round(v, 3) for k, v in d.items()} for a, d in (("e2", e2), ("ppmcal", pc), ("gjcheap", gc), ("rules", ru)) if d is not None}, open(pf, "w"))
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
               # ppmcal / gjcheap (2026-12-12): players moved; gjcheap's slate median m (an aggregate, as the field file's median_gap)
               "changed_ppmcal": sum(1 for x in rows if round(pc[x["id"]], 3) != round(x["lock"], 3)) if pc is not None else None, "changed_gjcheap": g_moved,
               "gjcheap_m": round(gm, 2) if gm is not None else None,
               # the source rules (2026-12-15): players moved and the count per rule (aggregates only)
               "changed_rules": sum(1 for x in rows if round(ru[x["id"]], 3) != round(x["lock"], 3)) if ru is not None else None, "rules_n": ru_n,
               # point-in-time inputs (2026-12-12, the hub): the commit time of each table version read (last commit before lock; its
               # sha is the private repo's, printed during the run, never written here), the bank's coverage
               "inputs": "pinned", "lock": start.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "src_versions": {k: {"committed": v["committed"]} for k, v in V.items()},
               "src_coverage": cov, "src_after_lock": flag, "src_reason": reason}
        json.dump(doc, open(of, "w"), separators=(",", ":"))
        log(dict(base, status="ok", why="contest %s; kept live %d, e2 %d; src_after_lock %s, coverage %.1f%%" % (
            cid, len(o["arms"]["live"]["keep"]), len(o["arms"]["e2"]["keep"]), flag, cov)))
        print("  e2 shadow %s: contest %s, kept live %d, e2 %d (%ss / %ss); src_after_lock %s (%s)" % (
            key, cid, len(o["arms"]["live"]["keep"]), len(o["arms"]["e2"]["keep"]), o["arms"]["live"]["seconds"], o["arms"]["e2"]["seconds"], flag, reason), flush=True)
        done.append(key)
    return done


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--mirror", required=True)
    ap.add_argument("--sources", required=True, help="battle-royale-research data/dk/cbb/sources (private)")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--builds")
    a = ap.parse_args(argv)
    run(E.Mirror(a.mirror), a.sources, a.force, set(a.only) if a.only else None, a.builds)


if __name__ == "__main__":
    main()
