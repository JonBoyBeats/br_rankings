"""NBA DraftKings Classic graders (2026-12-03; analysis/nba/dk_classic/prereg.md, "The graders, exactly").

  python3 scripts/nba_dk_classic.py own [--brr DIR]          ETR's Own vs realised %Drafted, and the field vs Own
  python3 scripts/nba_dk_classic.py fit [--brr DIR] [--n N]  the NBA bank-noise fit (bake-off method; 24 arms)

Inputs: ETR's DK file (battle-royale-research data/dk/nba/sources/etr/, banked by the page; or nba/inputs/dk_classic/etr/),
DraftKings standings (analysis/nba/dk/standings/contest-standings-<id>.csv: NBA's one standings folder; the 16 saved in
CBB's analysis/cbb/dk/standings before 2026-12-10 moved here on 2026-12-11), BRR data/dk/nba/<date>_<group>.csv and
_lobby.json (salaries, contests). The page's build: the local bank (analysis/nba/dk/builds, scripts/nba_dk_bank.py) first,
else the dk-sync repo (2026-12-11). The field's shares from the page's private field file (BRR data/dk/nba/field/, from
2026-12-10), else the build's nba.field_own (builds before 2026-12-10; the local bank strips it, so those come from dk-sync).
A night is graded once its ETR file and standings are both banked; its contest is the largest with standings.
Outputs: analysis/nba/dk_classic/own_grade.csv, own_grade.md, noise_fit.csv, noise.json (the page reads noise.json).
"""
import argparse
import csv
import glob
import json
import math
import os
import re
import statistics as St
import subprocess
import sys
import tempfile
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "analysis", "nba", "dk_classic")
# NBA standings: one folder (2026-12-11: the 16 NBA Classic files saved in CBB's analysis/cbb/dk/standings before 2026-12-10
# moved here, so the college nightly no longer re-scans them)
STANDINGS_DIRS = [os.path.join(ROOT, "analysis", "nba", "dk", "standings")]
BUILDS = os.path.join(ROOT, "analysis", "nba", "dk", "builds")      # scripts/nba_dk_bank.py --write (ETR-side numbers stripped)
SYNC = "https://raw.githubusercontent.com/JonBoyBeats/dk-sync/main/builds/dk_bank_%s_%s.json"
SLOT_RE = re.compile(r"(?:^|\s)(PG|SG|SF|PF|C|G|F|UTIL)\s")
BANDS = [(0, 5), (5, 10), (10, 20), (20, 30), (30, 101)]
CBB_TIERS = {"lt5": [6.09, 10.6], "5to7": [7.92, 19.0], "7p": [8.33, 29.0]}     # dk.html BANK_NOISE_DEF (provisional)
Z = [-2.51, -2.17, -2.01, -1.88, -1.77, -1.7, -1.63, -1.57, -1.51, -1.47, -1.42, -1.37, -1.33, -1.29, -1.25, -1.21, -1.18,
     -1.14, -1.11, -1.08, -1.05, -1.02, -0.99, -0.96, -0.93, -0.9, -0.87, -0.85, -0.82, -0.79, -0.77, -0.74, -0.71, -0.68,
     -0.65, -0.63, -0.6, -0.57, -0.55, -0.52, -0.49, -0.47, -0.44, -0.41, -0.38, -0.35, -0.32, -0.3, -0.27, -0.24, -0.21,
     -0.19, -0.16, -0.13, -0.1, -0.07, -0.04, -0.0, 0.03, 0.06, 0.1, 0.13, 0.17, 0.2, 0.24, 0.28, 0.32, 0.36, 0.4, 0.45,
     0.49, 0.53, 0.58, 0.62, 0.67, 0.71, 0.76, 0.81, 0.86, 0.91, 0.97, 1.02, 1.09, 1.15, 1.22, 1.28, 1.35, 1.43, 1.52, 1.61,
     1.71, 1.81, 1.92, 2.05, 2.21, 2.4, 2.64, 2.93, 3.34, 4.34]      # dk.html NBA_Z: CBB's outcome shape, provisional
ARMS = [{"key": "s%.2f_k%.1f_%s" % (s, k, sp), "nightS": s, "projK": k, "spread": sp}
        for s in (0.10, 0.20, 0.35, 0.50) for k in (0.0, 0.5, 1.0) for sp in ("default", "ceiling")]
FIRST_FIT, REFIT = 5, 14


def num(x):
    try:
        return float(str(x).replace("$", "").replace(",", "").replace("%", "").strip())
    except (TypeError, ValueError):
        return None


def norm(s):
    return re.sub(r"[^a-z]", "", str(s or "").lower())


# --- inputs ---------------------------------------------------------------------------------------------------------
def etr(path):
    """{dk id: {name, fp, own, ceil}} from ETR's DK file, Scenario Default rows (prereg)."""
    out = {}
    for r in csv.DictReader(open(path, encoding="utf-8-sig")):
        if (r.get("Scenario") or "Default").strip().lower() not in ("default", ""):
            continue
        out[r["DKSlateID"].strip()] = {"name": r.get("DKName") or r["Player"], "fp": num(r["FPTS"]) or 0.0,
                                       "own": num(r["ProjOwn"]) or 0.0, "ceil": num(r.get("Ceiling"))}
    return out


def salaries(path):
    return {r["ID"]: {"id": r["ID"], "name": r["Name"], "roster": r["Roster Position"], "salary": int(r["Salary"])}
            for r in csv.DictReader(open(path, encoding="utf-8-sig"))}


def standings(path):
    """(entries [{rank, points, names}], {name: (own %, fpts)}): ownership from the lineups when all are complete,
    else the summed %Drafted (as dk_eval.standings_rows, NBA slots)."""
    entries, players = [], {}
    for r in csv.DictReader(open(path, encoding="utf-8-sig")):
        if r.get("EntryId") and num(r.get("Points")) is not None:
            parts = SLOT_RE.split(" " + (r.get("Lineup") or "").strip() + " ")
            entries.append({"rank": int(num(r["Rank"])), "points": num(r["Points"]), "names": [x.strip() for x in parts[2::2] if x.strip()]})
        if r.get("Player"):
            nm, pct = r["Player"].strip(), num(r.get("%Drafted"))
            prev = players.get(nm, (None, None))[0]
            players[nm] = (pct if prev is None else prev + (pct or 0), num(r.get("FPTS")))
    if entries and all(len(e["names"]) in (0, 8) for e in entries) and any(e["names"] for e in entries):
        cnt = {}
        for e in entries:
            for nm in e["names"]:
                cnt[nm] = cnt.get(nm, 0) + 1
        players = {nm: (100.0 * cnt.get(nm, 0) / len(entries), (players.get(nm) or (None, None))[1]) for nm in set(players) | set(cnt)}
    return entries, players


def etr_files(brr, date, g):
    """ETR's files for a night, oldest first: the page's bank (data/dk/nba/sources/etr/<date>_<group>[_k].csv, a later
    load of a different file takes the next suffix), then any banked by hand (nba/inputs/dk_classic/etr/)."""
    def suf(f):
        m = re.fullmatch(r"%s_%s_(\d+)\.csv" % (date, g), os.path.basename(f))
        return int(m.group(1)) if m else 1
    d = os.path.join(brr, "data", "dk", "nba", "sources", "etr")
    page = sorted(glob.glob(os.path.join(d, "%s_%s.csv" % (date, g))) + glob.glob(os.path.join(d, "%s_%s_*.csv" % (date, g))), key=suf)
    return sorted(glob.glob(os.path.join(brr, "nba", "inputs", "dk_classic", "etr", "%s_%s_*.csv" % (date, g)))) + page


def standings_files(sdir=None):
    """The standings files to read: the given folder alone (tests), else STANDINGS_DIRS in order (NBA's one folder,
    analysis/nba/dk/standings, from 2026-12-11)."""
    dirs = [sdir] if sdir else STANDINGS_DIRS
    return [f for d in dirs for f in sorted(glob.glob(os.path.join(d, "contest-standings-*.csv")))]


def nights(brr, sdir=None):
    """Every night with ETR's file and standings banked: [{date, group, cid, etr, standings, salaries}]. Standings
    are read from standings_files (a contest in two folders is read once, from the first); a contest is NBA when it is in
    a saved NBA lobby."""
    lobby = {}
    for f in glob.glob(os.path.join(brr, "data", "dk", "nba", "*_lobby.json")):
        d = json.load(open(f))
        for c in d.get("contests", []):
            lobby[str(c["id"])] = (os.path.basename(f).split("_")[0], os.path.basename(f).split("_")[1], c)
    by, seen = {}, set()
    pf = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "analysis", "nba", "dk", "partial_builds.json")
    partial = json.load(open(pf)) if os.path.exists(pf) else {}     # nights entered without the normal build: never graded here
    for f in standings_files(sdir):
        cid = re.sub(r"\D", "", os.path.basename(f))
        if cid not in lobby or cid in seen:
            continue                     # a CBB contest, or one already read from an earlier folder
        seen.add(cid)
        date, g, c = lobby[cid]
        if "%s_%s" % (date, g) in partial:
            print("  %s %s: partial build (analysis/nba/dk/partial_builds.json); skipped" % (date, g))
            continue
        ef = etr_files(brr, date, g)
        sf = os.path.join(brr, "data", "dk", "nba", "%s_%s.csv" % (date, g))
        if not ef or not os.path.exists(sf):
            print("  %s %s: no ETR file or salary file banked; skipped" % (date, g))
            continue
        k = (date, g)
        if k not in by or (c.get("size") or 0) > by[k]["size"]:
            by[k] = {"date": date, "group": g, "cid": cid, "size": c.get("size") or 0, "contest": c.get("name"),
                     "etr": ef[-1], "standings": f, "salaries": sf}
    return [by[k] for k in sorted(by)]


def field_own(brr, date, g):
    """The field's player shares from the page's private field file (battle-royale-research data/dk/nba/field/<date>_<group>
    .json, from 2026-12-10; the latest numbered one: the field the last build write used), or None. Builds from 2026-12-10
    no longer carry nba.field_own (the hub, option 3); the older ones still do in the sync repo."""
    pat = re.compile(r"%s_%s(?:_(\d+))?\.json" % (re.escape(date), re.escape(g)))
    fs = []
    for f in glob.glob(os.path.join(brr, "data", "dk", "nba", "field", "%s_%s*.json" % (date, g))):
        m = pat.fullmatch(os.path.basename(f))
        if m:
            fs.append((int(m.group(1) or 1), f))
    for _, f in sorted(fs, reverse=True):
        try:
            fo = json.load(open(f)).get("field_own")
        except (OSError, ValueError):
            continue
        if fo:
            return fo
    return None


def sync_build(date, g):
    """The page's build as the dk-sync repo holds it (unstripped: pre-2026-12-10 builds carry nba.field_own), or None."""
    try:
        with urllib.request.urlopen(SYNC % (date, g), timeout=30) as r:
            return json.load(r)
    except Exception:
        return None


def build(date, g, builds=None):
    """The page's build for a night: the local bank (analysis/nba/dk/builds/dk_bank_<date>_<group>.json, copied from
    dk-sync by nba_dk_bank.py with the ETR-side numbers stripped) first, else dk-sync over the network (2026-12-11, audit
    item 6: the bank had no reader). None if neither has it."""
    f = os.path.join(builds or BUILDS, "dk_bank_%s_%s.json" % (date, g))
    if os.path.exists(f):
        try:
            return json.load(open(f))
        except (OSError, ValueError):
            pass
    return sync_build(date, g)


# --- 1. ETR's Own against %Drafted ----------------------------------------------------------------------------------
def spearman(a, b):
    def rk(x):
        o = sorted(range(len(x)), key=lambda i: x[i]); r = [0.0] * len(x); i = 0
        while i < len(o):
            j = i
            while j + 1 < len(o) and x[o[j + 1]] == x[o[i]]:
                j += 1
            for t in range(i, j + 1):
                r[o[t]] = (i + j) / 2.0
            i = j + 1
        return r
    ra, rb = rk(a), rk(b)
    ma, mb = St.mean(ra), St.mean(rb)
    num_ = sum((x - ma) * (y - mb) for x, y in zip(ra, rb))
    den = math.sqrt(sum((x - ma) ** 2 for x in ra) * sum((y - mb) ** 2 for y in rb))
    return num_ / den if den else None


def band(x):
    lo, hi = next(b for b in BANDS if b[0] <= x < b[1])
    return "30+" if hi > 100 else "%d-%d" % (lo, hi)


def own(a):
    rows, nightly = [], []
    for n in nights(a.brr, a.standings):
        E, (entries, P) = etr(n["etr"]), standings(n["standings"])
        byname = {norm(k): v for k, v in P.items()}
        fo = field_own(a.brr, n["date"], n["group"])
        b = build(n["date"], n["group"])
        if fo is None and b is not None:          # builds before 2026-12-10 carried it; the local bank strips it: dk-sync's
            fo = (b.get("nba") or {}).get("field_own")
            if fo is None and "nba" in (b.get("stripped") or []):
                fo = ((sync_build(n["date"], n["group"]) or {}).get("nba") or {}).get("field_own")
        for i, e in E.items():
            real = (byname.get(norm(e["name"])) or (0.0, None))[0] or 0.0
            rows.append({"date": n["date"], "draft_group": n["group"], "contest_id": n["cid"], "entries": len(entries), "dk_id": i,
                         "name": e["name"], "etr_fp": e["fp"], "etr_own": e["own"], "real_own": round(real, 2),
                         "field_own": "" if fo is None else fo.get(i, 0.0)})
        R = [r for r in rows if r["date"] == n["date"] and r["draft_group"] == n["group"]]
        x, y = [r["etr_own"] for r in R], [r["real_own"] for r in R]
        bands = {}
        for r in R:
            bands.setdefault(band(r["etr_own"]), []).append(r["real_own"] - r["etr_own"])
        fmae = big = None
        if fo is not None:
            g = sorted(R, key=lambda r: -abs(r["field_own"] - r["etr_own"]))
            fmae = St.mean(abs(r["field_own"] - r["etr_own"]) for r in R)
            big = ", ".join("%s %.1f->%.1f" % (r["name"], r["etr_own"], r["field_own"]) for r in g[:3])
        nightly.append({"date": n["date"], "group": n["group"], "contest": n["contest"], "entries": len(entries), "build": b is not None,
                        "mae": St.mean(abs(p - q) for p, q in zip(x, y)), "rho": spearman(x, y),
                        "bands": {k: St.mean(v) for k, v in bands.items()},
                        "chalk": ", ".join("%s %.0f->%.0f" % (r["name"], r["etr_own"], r["real_own"]) for r in sorted(R, key=lambda r: -r["etr_own"]) if r["etr_own"] >= 25),
                        "field_mae": fmae, "field_big": big or "no build with field shares"})
    os.makedirs(OUT, exist_ok=True)
    cols = ["date", "draft_group", "contest_id", "entries", "dk_id", "name", "etr_fp", "etr_own", "real_own", "field_own"]
    with open(os.path.join(OUT, "own_grade.csv"), "w", newline="") as f:
        w = csv.DictWriter(f, cols); w.writeheader(); w.writerows(rows)
    last = nightly[-14:]
    L = ["# ETR's ownership against DraftKings' %Drafted (NBA Classic)", "",
         "Generated by `scripts/nba_dk_classic.py own`; rules in prereg.md (\"The graders, exactly\" 1). %d graded night%s." % (len(nightly), "" if len(nightly) == 1 else "s"), "",
         # NBA late swap D (the hub, 2026-12-08): B and C wait for 5 replayable nights; at 5, the prereg (LS1/LS3 style)
         "NBA late-swap replay: %d of 5 nights with build + standings." % sum(d["build"] for d in nightly), ""]
    if not nightly:
        L.append("No graded night yet: it starts with the first night whose ETR file and standings are both banked.")
    else:
        L += ["| date | contest | entries | MAE | rank corr | field vs Own MAE | field's largest gaps | chalk (ETR 25%+: ETR -> real) |", "|---|---|---|---|---|---|---|---|"]
        for d in nightly:
            L.append("| %s | %s | %d | %.2f | %s | %s | %s | %s |" % (d["date"], d["contest"], d["entries"], d["mae"], "%.2f" % d["rho"] if d["rho"] is not None else "-",
                                                             "%.2f" % d["field_mae"] if d["field_mae"] is not None else "-", d["field_big"], d["chalk"] or "-"))
        L += ["", "Bias by ETR band, last %d nights (real minus ETR, points; the call needs the same sign on 10 of 14 and the clustered 80%% range on that side):" % len(last), "",
              "| band | nights | mean | 80% range | same sign | call |", "|---|---|---|---|---|---|"]
        for lo, hi in BANDS:
            k = band(lo)
            v = [d["bands"][k] for d in last if k in d["bands"]]
            if not v:
                continue
            m, se = St.mean(v), (St.stdev(v) / math.sqrt(len(v)) if len(v) > 1 else float("inf"))
            sign = max(sum(x > 0 for x in v), sum(x < 0 for x in v))
            call = ("biased " + ("high" if m < 0 else "low")) if len(last) >= 14 and sign >= 10 and (m - 1.2816 * se > 0 or m + 1.2816 * se < 0) else "directional" if len(v) > 1 else "-"
            L.append("| %s | %d | %+.2f | %s | %d of %d | %s |" % (k, len(v), m, "%+.2f to %+.2f" % (m - 1.2816 * se, m + 1.2816 * se) if se != float("inf") else "-", sign, len(v), call))
        L += ["", "`biased high`: ETR projects the band above what it draws; `low`, below. Short of the bar it stays directional, not acted on."]
    open(os.path.join(OUT, "own_grade.md"), "w").write("\n".join(L) + "\n")
    print("  own: %d nights, %d player rows" % (len(nightly), len(rows)))


# --- 2. The noise fit -----------------------------------------------------------------------------------------------
def wasserstein(a, b):
    a, b = sorted(a), sorted(b)
    q = [(i + 0.5) / 200 for i in range(200)]
    pick = lambda x, p: x[min(len(x) - 1, int(p * len(x)))]
    return St.mean(abs(pick(a, p) - pick(b, p)) for p in q)


def tiers(ns):
    """ETR's FPTS against actual by salary tier, over the graded nights (played, FPTS 5+): {tier: [mae, mean, n]}."""
    T = {"lt5": [], "5to7": [], "7p": []}
    for n in ns:
        E, S_, (_, P) = etr(n["etr"]), salaries(n["salaries"]), standings(n["standings"])
        act = {norm(k): v[1] for k, v in P.items()}
        for i, e in E.items():
            a_, s = act.get(norm(e["name"])), (S_.get(i) or {}).get("salary")
            if a_ is None or s is None or e["fp"] < 5:
                continue
            T["lt5" if s < 5000 else "5to7" if s < 7000 else "7p"].append((abs(e["fp"] - a_), e["fp"]))
    return {k: [round(St.mean(x[0] for x in v), 2), round(St.mean(x[1] for x in v), 2), len(v)] for k, v in T.items() if v}


def fit(a):
    ns = nights(a.brr, a.standings)
    os.makedirs(OUT, exist_ok=True)
    if not ns:
        print("  fit: no graded NBA night yet; it starts with the first night whose ETR file and standings are banked")
        return
    nj = os.path.join(OUT, "noise.json")
    cur = json.load(open(nj)) if os.path.exists(nj) else None
    # the tiers: CBB's until the first fit, then frozen with each fit (written into noise.json) until the refit
    refit = cur is not None and cur.get("nights", 0) < REFIT <= len(ns)
    tr = cur["tiers"] if cur and not refit else tiers(ns) if len(ns) >= FIRST_FIT else CBB_TIERS
    sig = json.dumps(tr, sort_keys=True)
    # a night's scores are kept while its tiers are unchanged (a night costs ~6 minutes at 1,000 a arm)
    old = [r for r in csv.DictReader(open(os.path.join(OUT, "noise_fit.csv")))] if os.path.exists(os.path.join(OUT, "noise_fit.csv")) else []
    keep = {(r["date"], r["draft_group"]) for r in old if r.get("tiers") == sig and int(r.get("n") or 0) == a.n}
    res = [r for r in old if (r["date"], r["draft_group"]) in keep]
    for r in res:
        r["w1"] = float(r["w1"]) if r["w1"] != "" else ""
    for n in ns:
        if (n["date"], n["group"]) in keep:
            continue
        E, S_ = etr(n["etr"]), salaries(n["salaries"])
        entries, _ = standings(n["standings"])
        ids = {norm(p["name"]): i for i, p in S_.items()}
        players = [dict(S_[i], fp=e["fp"], ceil=e["ceil"]) for i, e in E.items() if i in S_]
        rel = [(p["ceil"] - p["fp"]) / p["fp"] for p in players if p["ceil"] and p["fp"] > 0 and p["ceil"] > p["fp"]]
        ceil_k = 0.35 / St.median(rel) if rel else 0.0
        night = {"key": "%s_%s" % (n["date"], n["group"]), "players": players, "z": Z, "tiers": tr, "ceil_k": ceil_k, "n": a.n, "arms": ARMS}
        with tempfile.TemporaryDirectory() as td:
            nf, of = os.path.join(td, "night.json"), os.path.join(td, "out.json")
            json.dump(night, open(nf, "w"))
            subprocess.run(["node", os.path.join(ROOT, "scripts", "nba_dk_noise_gen.js"), nf, of], check=True)
            G = json.load(open(of))
        fp = {p["id"]: p["fp"] for p in players}
        top = [[ids.get(norm(x)) for x in e["names"]] for e in sorted(entries, key=lambda e: e["rank"])[:100] if len(e["names"]) == 8]
        top = [L for L in top if all(L)]
        gap = lambda L: (G["opt"] - sum(fp.get(i, 0) for i in L)) / G["opt"]
        real = [gap(L) for L in top]
        for arm in ARMS:
            B = G["banks"][arm["key"]]
            sets = [set(L) for L in B]
            cov = St.mean(1.0 if any(len(set(T) & s) >= 7 for s in sets) else 0.0 for T in top) if top and sets else None
            res.append({"date": n["date"], "draft_group": n["group"], "contest_id": n["cid"], "arm": arm["key"], "nightS": arm["nightS"],
                        "projK": arm["projK"], "spread": arm["spread"], "bank": len(B), "top_n": len(top),
                        "w1": round(wasserstein([gap(L) for L in B], real), 5) if B and real else "", "cover1": round(cov, 4) if cov is not None else "",
                        "opt": round(G["opt"], 2), "ceil_k": round(ceil_k, 4), "n": a.n, "tiers": sig})
    cols = list(res[0].keys())
    with open(os.path.join(OUT, "noise_fit.csv"), "w", newline="") as f:
        w = csv.DictWriter(f, cols); w.writeheader(); w.writerows(res)
    score = {}
    for r in res:
        if r["w1"] != "":
            score.setdefault(r["arm"], []).append(r["w1"])
    rank = sorted(score, key=lambda k: St.mean(score[k]))
    print("  fit: %d nights; best arms by mean distance: %s" % (len(ns), ", ".join("%s %.4f" % (k, St.mean(score[k])) for k in rank[:5])))
    res.sort(key=lambda r: (r["date"], r["draft_group"], [x["key"] for x in ARMS].index(r["arm"])))
    due = (cur is None and len(ns) >= FIRST_FIT) or refit
    if not due:
        print("  fit: noise.json %s (%d graded nights; first fit at %d, refit at %d)" % ("kept" if cur else "not written yet", len(ns), FIRST_FIT, REFIT))
        return
    w = next(x for x in ARMS if x["key"] == rank[0])
    ks = [float(r["ceil_k"]) for r in res if r["arm"] == rank[0]]
    doc = {"nightS": w["nightS"], "projK": w["projK"], "spread": w["spread"], "ceil_k": round(St.median(ks), 4), "tiers": tr,
           "nights": len(ns), "fitted_at": ns[-1]["date"], "frozen": True, "arm": rank[0], "w1": round(St.mean(score[rank[0]]), 5),
           "how": "prereg.md, The graders, exactly 2: the arm whose bank's gap-to-optimum distribution is nearest the real top 100's (1-Wasserstein, mean over nights)"}
    json.dump(doc, open(nj, "w"), indent=1)
    print("  fit: noise.json written: %s" % rank[0])


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("cmd", choices=["own", "fit"])
    p.add_argument("--brr", default=os.path.join(os.path.dirname(ROOT), "battle-royale-research"))
    p.add_argument("--n", type=int, default=1000)
    p.add_argument("--standings", help="one standings folder only (default: analysis/nba/dk/standings; tests)")
    p.add_argument("--out", help="write here instead of analysis/nba/dk_classic (tests)")
    a = p.parse_args(argv)
    global OUT
    if a.out:
        OUT = a.out
    {"own": own, "fit": fit}[a.cmd](a)


if __name__ == "__main__":
    main()
