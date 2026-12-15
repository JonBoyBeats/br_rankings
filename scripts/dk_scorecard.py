"""The DraftKings CBB scorecard (2026-11-25, the coordinator's tracking and grading framework): one headline per arm,
LIVE against PREVIOUS (the arm's version before its last change, logged the same nights) against RULER (the frozen
ruler-2026-11-23, battle-royale-research scripts/cbb_ruler.py), over the last LAST slates and the season. The slate is
the unit: every number is a per-slate value, averaged over slates, and every comparison is a paired difference over the
slates that logged both, +- its SE (the per-slate differences' sd / sqrt(slates)). Grading only.

  minutes      ROTATION band (ours 10-25 DK points) minutes MAE: min_proj | min_old | ruler_min
  per-minute   STARS band (ours 25+) points MAE: fp_dk | old_fp | ruler_fp (all without the DK-average gate; ruler_fp_gate,
               the lock's gated number, is in the night record beside it)
  ownership    the chalk band (max(projected, actual) 15%+) over the slate's graded player-contests: MAE in points and
               the share off by 10+: own_proj | own_raw | own_ruler (the record's, joined by player)
  field        the simulated field's lines against the real ones, per graded contest of 100+ entries: cash line and
               top-10% line, sim minus real (the top-1% line is not logged; eval.csv has the winning score, cash and
               top 10%)
  pool         the cut's kept lineups minus the whole bank: mean real finish percentile in each 100+ contest (as the lab)
  fill         the entered set minus random fills from the whole bank (fill_eval.csv): dollars back, and the entered
               set's percentile among the random fills
  (late swap   removed from the scorecard 2026-11-28, batch item 5: the operator doesn't use late swap)
  over-trust   our entries' real points minus their projected (the sim's mean at lock) points, against the field's
               (field_lineups.csv), per night and rolling (batch item 5, 2026-11-28)
  results      the owner's entries: dollars back minus fees, and return on fees. Read over 20+ nights only.

Columns that were not logged on a slate are n/a on it, never filled in, with three exceptions marked "backfilled":
the ruler's projection on 2026-11-23 and 2026-11-24 (157021, 157024, 157026) IS the live one (the live model was the
lock's until 2026-11-25), and its ownership there is own_raw (the lock's field, before the correction). Slates before
2026-11-23 have no ruler: the lock model's inputs (careers, game logs) for them were never stored.

Versions: scripts/dk_arms.py (analysis/cbb/dk/arm_versions.json). An arm is settling until LAST graded slates have run
under its current version. The same-night-pair check: after a change, the PREVIOUS column must be logged on each of
the first LAST slates (analysis/cbb/dk/process.md); where it is missing, the scorecard says so.

  python3 scripts/dk_eval.py scorecard        (writes analysis/cbb/dk/scorecard.md; misses --friday prints it too)
"""
import csv, datetime as dt, glob, json, math, os, re, statistics as S
from collections import defaultdict

import dk_arms
import dk_eval as E
import dk_proj_grade as PG

LAST = 7
SCORECARD = os.path.join(E.DK, "scorecard.md")
RULER = "ruler-2026-11-23"
RULER_BACKFILL = {"157021", "157024", "157026"}     # the live model was the ruler's: see the docstring
ARM_OF = {"minutes": "projection", "per-minute": "projection", "ownership": "ownership", "field": "field", "pool": "cut",
          "fill": "fill", "results": None}       # late swap removed 2026-11-28 (batch item 5)
num = PG.num


def mae(pairs):
    return S.mean(abs(a - p) for a, p in pairs) if pairs else None


def three_way(rows, act, live, prev, ruler):
    """{"live", "prev", "ruler", "d_prev", "d_ruler", "n"}: live MAE on every row; each other column's MAE on the rows
    that have it, and live minus it on those same rows (None where it isn't logged)."""
    L = [(act(r), live(r)) for r in rows]
    out = {"live": mae(L), "n": len(L), "prev": None, "ruler": None, "d_prev": None, "d_ruler": None}
    for k, f in (("prev", prev), ("ruler", ruler)):
        rs = [r for r in rows if f(r) is not None]
        if rs:
            c, l = mae([(act(r), f(r)) for r in rs]), mae([(act(r), live(r)) for r in rs])
            out[k], out["d_" + k] = c, l - c
    return out


def logged(rows, col, live_col):
    """The previous column counts as logged on a slate only where it differs from live on some row (cbb_daily fills it
    with the live value before it existed)."""
    return any(num(r.get(col)) is not None and num(r.get(live_col)) is not None and abs(num(r[col]) - num(r[live_col])) > 1e-9 for r in rows)


def ruler_col(rows, g, col, live_col):
    """The ruler's value getter for a slate: the logged column, the live one on the backfilled slates, else None."""
    if g in RULER_BACKFILL:
        return lambda r: num(r.get(live_col))
    if any(num(r.get(col)) is not None for r in rows):
        return lambda r: num(r.get(col))
    return lambda r: None


def projection_arms(name, rows):
    g = name.split("_")[1]
    G = PG.graded(rows)
    rot = [r for r in PG.band(G, *PG.ROTATION) if num(r.get("min")) is not None and num(r.get("min_proj")) is not None]
    stars = PG.band(G, *PG.STARS)
    mp = logged(rows, "min_old", "min_proj")
    pp = logged(rows, "old_fp", "fp_dk")
    m = three_way(rot, lambda r: num(r["min"]), lambda r: num(r["min_proj"]),
                  (lambda r: num(r.get("min_old"))) if mp else (lambda r: None), ruler_col(rows, g, "ruler_min", "min_proj"))
    p = three_way(stars, lambda r: num(r["actual_dk"]), lambda r: num(r["fp_dk"]),
                  (lambda r: num(r.get("old_fp"))) if pp else (lambda r: None), ruler_col(rows, g, "ruler_fp", "fp_dk"))
    for x in (m, p):
        x["backfilled"] = g in RULER_BACKFILL
    return m, p


def ownership_arm(g, rec, own_rows):
    """The chalk band for live, raw and ruler, each scored on the player-contests in the band by max(actual, live, it)."""
    ruler_by = {r["dk_id"]: num(r.get("own_ruler")) for r in rec}
    rows = [r for r in own_rows if str(r["draft_group"]) == g]
    if not rows:
        return None
    prev_on = any(abs(r["p"] - r["raw"]) > 1e-9 for r in rows)
    get = {"prev": (lambda r: r["raw"]) if prev_on else (lambda r: None),
           "ruler": (lambda r: r["raw"]) if g in RULER_BACKFILL else (lambda r: ruler_by.get(r["dk_id"]))}
    band = [r for r in rows if max(r["a"], r["p"]) >= E.CHALK_OWN]
    if not band:
        return None
    off = lambda rs, f: sum(abs(r["a"] - f(r)) >= E.CHALK_OFF for r in rs) / len(rs)
    out = {"live": mae([(r["a"], r["p"]) for r in band]), "live_off": off(band, lambda r: r["p"]), "n": len(band),
           "backfilled": g in RULER_BACKFILL}
    for k, f in get.items():
        rs = [r for r in rows if f(r) is not None and max(r["a"], r["p"], f(r)) >= E.CHALK_OWN]
        if rs:
            c, l = mae([(r["a"], f(r)) for r in rs]), mae([(r["a"], r["p"]) for r in rs])
            out[k], out[k + "_off"], out["d_" + k] = c, off(rs, f), l - c
        else:
            out[k] = out[k + "_off"] = out["d_" + k] = None
    return out


def field_arm(evals):
    """{draft group: {"cash": mean sim - real, "top10": ..., "n": contests}} over graded contests of 100+ entries."""
    by = defaultdict(dict)
    for r in evals:
        if (num(r.get("entries")) or 0) >= 100 and num(r.get("sim_cash")) is not None and num(r.get("field_cash")) is not None:
            by[str(r["draft_group"])][r["contest_id"]] = r
    out = {}
    for g, cs in by.items():
        v = list(cs.values())
        out[g] = {"cash": S.mean(num(r["sim_cash"]) - num(r["field_cash"]) for r in v),
                  "top10": S.mean(num(r["sim_top10"]) - num(r["field_top10"]) for r in v if num(r.get("sim_top10")) is not None),
                  "n": len(v)}
    return out


def pool_arm(evals):
    """{draft group: {"diff": kept minus whole bank, mean real finish percentile, "n": contests}} from the latest saved
    bank with a cut, over its slate's graded contests of 100+ entries."""
    banks = {}
    for f in sorted(glob.glob(os.path.join(E.BUILDS, "dk_bank_*.json"))):
        b = json.load(open(f))
        g = str(b.get("draft_group"))
        if b.get("pool") and b.get("final") and (g not in banks or (b.get("saved_at") or "") >= (banks[g].get("saved_at") or "")):
            banks[g] = b
    contests = defaultdict(set)
    for r in evals:
        contests[str(r["draft_group"])].add(r["contest_id"])
    out = {}
    for g, b in banks.items():
        rec = E.read(os.path.join(E.DK, "%s_%s.csv" % (b["day"], g)))
        if not rec:
            continue
        kept, diffs = sorted(set(b["final"])), []
        for cid in sorted(contests.get(g, ())):
            path = os.path.join(E.STANDINGS, "contest-standings-%s.csv" % cid)
            if not os.path.exists(path):
                continue
            entries, players = E.standings(path)
            n = len(entries)
            if n < E.LAB_MIN_ENTRIES:
                continue
            pts = E.night_points(rec, players)
            field = sorted((e["points"] for e in entries), reverse=True)
            pct = [100.0 * (n - (E.placed(sum(pts.get(str(i)) or 0 for i in lu), field) - 1)) / n for lu in b["pool"]]
            diffs.append(S.mean(pct[k] for k in kept) - S.mean(pct))
        if diffs:
            out[g] = {"diff": S.mean(diffs), "n": len(diffs)}
    return out


def fill_arm():
    out = {}
    for r in E.read(E.FILL_EVAL) if os.path.exists(E.FILL_EVAL) else []:
        if r["subset"] == "bank" and num(r.get("entered_dollars")) is not None:
            gap, fees = num(r["entered_dollars"]) - num(r["avg_dollars"]), num(r.get("fees"))
            # "fee": the gap as a share of the night's fees (2026-11-28): $0.10-$1 main-only nights read on the same
            # scale as nights carrying $15 flagships, whose dollars otherwise swamp the mean
            out[str(r["draft_group"])] = {"dollars": gap, "pct": 100.0 * (1 - num(r["beat_entered"])),
                                          "fee": 100.0 * gap / fees if fees else None}
    return out


def swap_arm():
    by = defaultdict(list)
    for r in E.read(E.SWAP_GRADES) if os.path.exists(E.SWAP_GRADES) else []:
        if r.get("accepted") == "1" and num(r.get("gain_actual")) is not None:
            by[str(r["draft_group"])].append(num(r["gain_actual"]))
    return {g: {"gain": S.mean(v), "n": len(v)} for g, v in by.items()}


def results_arm(evals):
    by = defaultdict(lambda: [0.0, 0.0])
    for r in evals:
        if r.get("who") == "mine" and num(r.get("fees")):
            by[str(r["draft_group"])][0] += num(r.get("dollars_back")) or 0
            by[str(r["draft_group"])][1] += num(r["fees"])
    return {g: {"net": d - f, "roi": (d - f) / f} for g, (d, f) in by.items() if f}


def collect():
    """[{slate, date, group, arms: {arm: per-slate dict or None}}] for every graded slate, oldest first."""
    evals = E.read(E.EVAL)
    own_rows = E.own_grade_rows()
    fld, pool, fill, res = field_arm(evals), pool_arm(E.without_hand_copies(evals)), fill_arm(), results_arm(evals)   # hand copies: money only
    out = []
    for name, rows in PG.slates():
        d, g = name.split("_")
        m, p = projection_arms(name, rows)
        out.append({"slate": name, "date": d, "group": g, "arms": {
            "minutes": m if m["live"] is not None else None, "per-minute": p if p["live"] is not None else None,
            "ownership": ownership_arm(g, rows, own_rows), "field": fld.get(g), "pool": pool.get(g), "fill": fill.get(g),
            "results": res.get(g)}})
    return out


def agg(vals):
    """(mean, SE, slates) of per-slate values (None skipped)."""
    v = [x for x in vals if x is not None]
    if not v:
        return None, None, 0
    return S.mean(v), (S.stdev(v) / math.sqrt(len(v)) if len(v) > 1 else None), len(v)


def f_ms(m, se, n, fmt="%.2f", signed=False):
    if not n:
        return "n/a"
    f = ("%+" + fmt[1:]) if signed else fmt
    return (f % m) + (" ± " + fmt % se if se is not None else "") + " (%d)" % n


def current(arm, arms, today):
    """(the arm's version live today, the one before it): a slate later today than any draft group."""
    return dk_arms.version(arm, today, 10 ** 12, arms)


def settling(arm, slates, arms, today):
    """(version live today, last-changed date, graded slates under it, status)."""
    if arm is None:
        return None, None, None, "-"
    v, _ = current(arm, arms, today)
    if v is None:
        return None, None, 0, "-"
    k = sum(1 for s in slates if dk_arms.version(arm, s["date"], s["group"], arms)[0] is v)
    return v, v["from"] + (" from %s" % v["first_slate"] if v.get("first_slate") else ""), k, ("settled" if k >= LAST else "settling %d of %d" % (k, LAST))


def pair_check(name, arm, slates, arms, today):
    """The same-night-pair check for the arm's version live today: PREVIOUS logged on each of its first LAST graded
    slates."""
    if arm is None:
        return None
    v, before = current(arm, arms, today)
    if v is None or before is None:
        return None
    under = [s for s in slates if dk_arms.version(arm, s["date"], s["group"], arms)[0] is v][:LAST]
    if name in ("minutes", "per-minute", "ownership"):
        miss = [s["slate"] for s in under if not s["arms"].get(name) or s["arms"][name].get("prev") is None]
        if not under:
            return "%s since %s: no graded slate yet; PREVIOUS must be logged on its first %d" % (v["tag"], v["from"], LAST)
        return ("%s: PREVIOUS logged on %d of %d slates" % (v["tag"], len(under) - len(miss), len(under))) + (
            "; MISSING on " + ", ".join(miss) if miss else "")
    return "%s: no PREVIOUS column is logged for this arm (a change here can't be paired on the same nights)" % v["tag"]


HEAD = {"minutes": "ROTATION minutes MAE", "per-minute": "STARS points MAE", "ownership": "chalk-band MAE (off 10+)",
        "field": "sim - real: cash line (top 10%)", "pool": "kept - bank, finish pct", "fill": "entered - random fills: $ (pct); % of fees",
        "late swap": "in - out, DK pts", "results": "net $ (ROI); 20+ nights only"}


def window_cells(name, part):
    """[LIVE, PREVIOUS, RULER, LIVE-PREV, LIVE-RULER] for one window."""
    xs = [s["arms"].get(name) for s in part]
    xs = [x for x in xs if x]
    if name in ("minutes", "per-minute", "ownership"):
        live = agg([x["live"] for x in xs])
        cells = [f_ms(*live), f_ms(*agg([x["prev"] for x in xs])), f_ms(*agg([x["ruler"] for x in xs])),
                 f_ms(*agg([x["d_prev"] for x in xs]), signed=True), f_ms(*agg([x["d_ruler"] for x in xs]), signed=True)]
        if name == "ownership":
            for i, k in ((0, "live_off"), (1, "prev_off"), (2, "ruler_off")):
                m, _, n = agg([x.get(k) for x in xs])
                if n:
                    cells[i] += " (%.0f%%)" % (100 * m)
        if any(x.get("backfilled") for x in xs):
            cells[2] += "*"
        return cells
    if name == "field":
        c, t = agg([x["cash"] for x in xs]), agg([x["top10"] for x in xs])
        return [f_ms(*c, fmt="%.1f", signed=True) + (" (%s)" % f_ms(*t, fmt="%.1f", signed=True) if t[2] else ""), "n/a", "n/a", "n/a", "n/a"]
    if name == "pool":
        return [f_ms(*agg([x["diff"] for x in xs]), fmt="%.1f", signed=True), "n/a", "n/a", "n/a", "n/a"]
    if name == "fill":
        d, p, fe = agg([x["dollars"] for x in xs]), agg([x["pct"] for x in xs]), agg([x.get("fee") for x in xs])
        return [f_ms(*d, fmt="%.2f", signed=True) + (" (%.0f pct)" % p[0] if p[2] else "")
                + ("; %s %% of fees" % f_ms(*fe, fmt="%.0f", signed=True) if fe[2] else ""), "n/a", "n/a", "n/a", "n/a"]
    if name == "late swap":
        return [f_ms(*agg([x["gain"] for x in xs]), fmt="%.1f", signed=True), "n/a", "n/a", "n/a", "n/a"]
    if name == "results":
        n, r = agg([x["net"] for x in xs]), agg([x["roi"] for x in xs])
        return [f_ms(*n, fmt="%.2f", signed=True) + (" (%+.0f%%)" % (100 * r[0]) if r[2] else ""), "n/a", "n/a", "n/a", "n/a"]


def lines(slates=None, arms=None, today=None):
    slates = collect() if slates is None else slates
    arms = arms or dk_arms.load()
    today = today or dt.datetime.now(dt.timezone.utc).date().isoformat()
    if not slates:
        return ["Scorecard: no graded slates yet"]
    last = slates[-LAST:]
    out = ["# DraftKings CBB scorecard", "",
           "%d graded slates (%s to %s); last %d: %s to %s. LIVE = what ran that night; PREVIOUS = the arm's version before "
           "its last change, logged the same nights; RULER = %s (frozen). Cells: mean over slates ± SE (slates). "
           "PREVIOUS and RULER: their own level on the slates that logged them; LIVE − X: paired per slate on the rows both "
           "logged, the comparison to read (negative = LIVE better for the MAE arms). Version: live today, with its last-changed date; "
           "status counts the graded slates under it. "
           "* = ruler backfilled (157021, 157024, 157026: the live model was the ruler's). Generated by "
           "`python3 scripts/dk_eval.py scorecard`." % (len(slates), slates[0]["slate"], slates[-1]["slate"], len(last),
                                                       last[0]["slate"], last[-1]["slate"], RULER), "",
           "| Arm | Headline | Version (last changed) | Status | Window | LIVE | PREVIOUS | RULER | LIVE − PREV | LIVE − RULER |",
           "|---|---|---|---|---|---|---|---|---|---|"]
    checks = []
    for name, arm in ARM_OF.items():
        v, since, k, status = settling(arm, slates, arms, today)
        ver = "%s (%s)" % (v["tag"], since) if v else "-"
        for wname, part in (("last %d" % len(last), last), ("season %d" % len(slates), slates)):
            out.append("| %s | %s | %s | %s | %s | %s |" % (name, HEAD[name], ver, status, wname, " | ".join(window_cells(name, part))))
        c = pair_check(name, arm, slates, arms, today)
        if c:
            checks.append("- %s: %s" % (name, c))
    out += ["", "Same-night-pair check (process.md: after a change, PREVIOUS logged on each of the first %d slates):" % LAST, ""] + checks
    sl_ = source_lines()
    if sl_:
        out += [""] + sl_
    out += [""] + over_trust_lines()
    out += [""] + fill_type_lines()
    out += [""] + fill_shadow_lines()
    out += [""] + main_best_lines()
    out += [""] + cut_shadow_lines()
    out += [""] + keep_shadow_lines()
    out += [""] + e2_shadow_lines()
    out += [""] + pd_field_lines()
    out += [""] + f6_shadow_lines()
    out += [""] + t3_shadow_lines()
    out += [""] + gamma_dial_lines()
    out += [""] + flag_best_lines()
    out += [""] + andone_split_lines()
    out += [""] + tier_a_lines()
    out += [""] + f8_shadow_lines()
    out += [""] + bank_lines()
    out += [""] + autopilot_lines()
    out += [""] + wucap_lines()
    cs_ = core_shadow_lines()
    if cs_:
        out += [""] + cs_
    out += ["", "Notes: the field arm's top-1% line is not logged (eval.csv keeps the winning score, top 10% and cash); "
            "the field, pool and fill arms read LIVE only in the table (fill and bank PREVIOUS: their own sections below/above). Results: read over 20+ nights only."]
    return out


# External projection sources in shadow (2026-11-28): battle-royale-research scripts/dk_source.py grades each source
# against ours and the ruler and publishes AGGREGATES only (the sources are paid content) to the mirror's
# dk_cbb_source_grades.json; read here from the mirror beside this checkout (MIRROR=<dir> overrides). Display only.
SOURCE_NAMES = {"gajewski": "Gajewski (shadow)", "rotowire": "RotoWire (shadow)"}
BLEND_AT = 10


def source_grades():
    root = os.path.abspath(os.path.join(E.DK, "..", "..", ".."))
    for d in (os.environ.get("MIRROR"), os.path.join(os.path.dirname(root), "br-adp-mirror")):
        if d and os.path.exists(os.path.join(d, "dk_cbb_source_grades.json")):
            return json.load(open(os.path.join(d, "dk_cbb_source_grades.json")))
    return None


def source_lines(doc=None):
    doc = doc if doc is not None else source_grades()
    if not doc:
        return []
    out = ["## External projection sources (shadow)", "",
           "Graded by battle-royale-research `scripts/dk_source.py` on the rows each source projects (aggregates only: the per-player "
           "values stay in the private repo). Bands by OUR projection; ours = 0 for a player Out at lock. Cells: mean over graded slates "
           "± SE (slates); source − ours is paired per slate (negative = the source better); 'better on' counts slates.", ""]
    for src, d in sorted((doc.get("sources") or {}).items()):
        name = SOURCE_NAMES.get(src, src + " (shadow)")
        sl = d.get("slates") or []
        g = [x for x in sl if x.get("status") == "graded"]
        pend = [x["slate"] for x in sl if x.get("status") != "graded"]
        out.append("### %s: %d graded slate%s%s" % (name, len(g), "" if len(g) == 1 else "s", ("; not final yet: " + ", ".join(pend)) if pend else ""))
        cov = [x["coverage"] for x in sl if isinstance(x.get("coverage"), dict)]
        if cov:
            out += ["", "Coverage (only covered players are graded; a player the source leaves out is not a zero): " + "; ".join(
                "%s ours with a source row %d of %d, teams %d of %d" % (x["slate"], c["ours_matched"], c["lock_players"], c["teams_covered"], c["teams"])
                for x, c in ((x, x["coverage"]) for x in sl if isinstance(x.get("coverage"), dict))) + "."]
        if g:
            out += ["", "| Headline | Ours | %s | Ruler | %s − ours | %s better on | rows |" % (name, name, name), "|---|---|---|---|---|---|---|"]
            for k, lab in (("rot_min", HEAD["minutes"]), ("stars_pts", HEAD["per-minute"]), ("rot_pts", "ROTATION points MAE"),
                           ("all_pts", "points MAE, every covered player"), ("all_min", "minutes MAE, every covered player")):
                xs = [x[k] for x in g if x.get(k) and x[k].get("ours") is not None and x[k].get("source") is not None]
                d_ = [x["source"] - x["ours"] for x in xs]
                out.append("| %s | %s | %s | %s | %s | %d of %d | %d |" % (lab, f_ms(*agg([x["ours"] for x in xs])), f_ms(*agg([x["source"] for x in xs])),
                                                                     f_ms(*agg([x["ruler"] for x in xs])), f_ms(*agg(d_), signed=True),
                                                                     sum(v < 0 for v in d_), len(d_), sum(x["n"] for x in xs)))
            sp = [x["spearman"] for x in g if x.get("spearman") and x["spearman"].get("ours") is not None and x["spearman"].get("source") is not None]
            out.append("| Spearman, projected 10+ (higher better) | %s | %s | n/a | %s | %d of %d | %d |" % (
                f_ms(*agg([x["ours"] for x in sp])), f_ms(*agg([x["source"] for x in sp])), f_ms(*agg([x["source"] - x["ours"] for x in sp]), signed=True),
                sum(x["source"] > x["ours"] for x in sp), len(sp), sum(x["n"] for x in sp)))
            out += ["", "Disagreements (|source − ours| ≥ 4 points), pooled over graded slates:"]
            for t in ("below $7k", "$7k+"):
                ds = [x["disagree"][t] for x in g if x.get("disagree") and x["disagree"].get(t) and x["disagree"][t].get("n")]
                n = sum(x["n"] for x in ds)
                if n:
                    closer = sum(x["source_closer"] * x["n"] for x in ds) / n
                    gap = sum(x["mae_ours_minus_source"] * x["n"] for x in ds) / n
                    out.append("- %s: %d players; the source closer on %.0f%%; |error| ours minus source %+.2f points" % (t, n, 100 * closer, gap))
                else:
                    out.append("- %s: none yet" % t)
            out += ["", "Minutes disagreements (|source − ours| ≥ 6 minutes), pooled over graded slates, who was closer on actual minutes:"]
            for t in ("below $7k", "$7k+"):
                ds = [x["min_disagree"][t] for x in g if x.get("min_disagree") and x["min_disagree"].get(t) and x["min_disagree"][t].get("n")]
                n = sum(x["n"] for x in ds)
                out.append("- %s: %d players; the source closer on %d, ours on %d; |minutes error| ours minus source %+.2f" % (
                    t, n, sum(x["source_closer"] for x in ds), sum(x["ours_closer"] for x in ds),
                    sum(x["mae_ours_minus_source"] * x["n"] for x in ds) / n) if n else "- %s: none yet" % t)
            out += ["", "DK points per minute, players with 10+ actual minutes (MAE; bias = actual − projected), by tier:"]
            for t in ("below $7k", "$7k+"):
                ps = [x["ppm"][t] for x in g if x.get("ppm") and x["ppm"].get(t) and x["ppm"][t].get("n")]
                if ps:
                    out.append("- %s: ours MAE %s, bias %s | source MAE %s, bias %s | rows %d" % (
                        t, f_ms(*agg([x["mae_ours"] for x in ps]), fmt="%.3f"), f_ms(*agg([x["bias_ours"] for x in ps]), fmt="%.3f", signed=True),
                        f_ms(*agg([x["mae_source"] for x in ps]), fmt="%.3f"), f_ms(*agg([x["bias_source"] for x in ps]), fmt="%.3f", signed=True), sum(x["n"] for x in ps)))
                else:
                    out.append("- %s: none yet" % t)
            ow = [x["own"] for x in g if isinstance(x.get("own"), dict)]
            if ow:
                out.append("")
                out.append("Ownership (chalk band, real from 100+ entry contests): source MAE %s, ours %s; off 10+ source %s, ours %s; "
                           "concentration miss (field top 8 − projected top 8) source %s, ours %s." % (
                               f_ms(*agg([x["source"]["mae"] for x in ow])), f_ms(*agg([x["ours"]["mae"] for x in ow])),
                               f_ms(*agg([x["source"]["off10"] for x in ow])), f_ms(*agg([x["ours"]["off10"] for x in ow])),
                               f_ms(*agg([x["conc_source"] for x in ow]), fmt="%.1f", signed=True), f_ms(*agg([x["conc_ours"] for x in ow]), fmt="%.1f", signed=True)))
        out += ["", "%s blend test (ours vs each source vs held-out blend weights of ours and the sources; a hybrid of the source's minutes x "
                "our points per minute; a held-out minutes-only blend weight; projection and ownership by salary tier, on covered players): due at %d graded slates "
                "(now %d)%s." % (name, BLEND_AT, len(g), " — DUE NOW" if len(g) >= BLEND_AT else ""), ""]
    return out + own_va_lines(doc.get("own_va"), doc.get("own_va_coef"), doc.get("gj_lean")) + own_misses_lines(doc.get("own_misses")) + mixture_lines(doc.get("mixture")) + strengths_lines(doc.get("triangulation")) + blend_lines(doc.get("blend"))


def own_va_lines(v, coef=None, lean=None):
    """VA, the ownership arm's PROVISIONAL change (2026-12-01, ideas.md): VA vs PREVIOUS V0 on the Gajewski slates with
    real ownership since it went live (battle-royale-research dk_own_va.grade; aggregates only); review at 10."""
    if not v:
        return []
    out = ["Ownership VA (PROVISIONAL from 2026-12-01; Gajewski slates with real ownership: %d of %d for the review): %s." % (
        v.get("n", 0), v.get("review_at", 10), v.get("status"))]
    if coef:
        out.append("- Coefficients in force (fitted %s on %d slates): c0 %+.2f; %s." % (str(coef.get("fitted_at", ""))[:10], len(coef.get("slates") or []),
                   coef.get("c0", 0), ", ".join("%s %+.3f" % (k, b) for k, b in (coef.get("b") or {}).items())))
    d = v.get("va_vs_v0")
    if d:
        c = v.get("conc") or {}
        out.append("- Chalk MAE, VA vs V0: %s, better on %d of %d; top-8 miss (real - predicted) V0 %+.1f, VA %+.1f." % (
            f_ms(d["gain"], d.get("se"), d["n"], signed=True), d["better"], d["n"], c.get("V0", 0), c.get("VA", 0)))
    tp = v.get("total_vs_prev")
    if tp:
        out.append("- Game total term (from 2026-12-03) vs PREVIOUS (VA without it), chalk MAE: %s, better on %d of %d; review at %d." % (
            f_ms(tp["gain"], tp.get("se"), tp["n"], signed=True), tp["better"], tp["n"], tp.get("review_at", 7)))
    fb = v.get("fallback_nights") or []
    if fb:
        out.append("- Not counted (V0 that night): %s." % "; ".join("%s (%s%s)" % (x["slate"], x["why"], ", page " + x["page"] if x.get("page") else "") for x in fb))
    if v.get("n", 0) >= v.get("review_at", 10) and lean:
        al = (lean or {}).get("all") or {}
        if al.get("vs_V0"):
            h = lambda x: "%+.2f (%d of %d)" % (x["gain"], x["better"], x["n"])
            out.append("- Head to head at the review (gj_lean, held out): VA %s; VB %s; VC %s vs V0; VB vs VA %s." % (
                h(al["vs_V0"]["VA"]), h(al["vs_V0"]["VB"]), h(al["vs_V0"]["VC"]), h(al["VB_vs_VA"])))
    return out


def own_misses_lines(v):
    """The night's 5 biggest ownership misses with their cause tags (battle-royale-research dk_own_misslog.nightly,
    pre-registered b9a8c78f): names, tags and real - ours only; the per-player log stays private."""
    if not v or not v.get("misses"):
        return []
    out = ["Ownership misses, %s (%s; real - ours, primary tag first):" % (v.get("date"), v.get("slate"))]
    out += ["- %s (%s) %+.1f: %s" % (m["name"], m["team"], m["miss"], m["all_tags"].replace("|", ", ")) for m in v["misses"]]
    pc = v.get("primary_counts") or {}
    out.append("- Primary tags over %d graded slates: %s%s." % (v.get("slates", 0), ", ".join("%s %d" % (t, n) for t, n in pc.items() if n),
               "" if v.get("recency", True) else " (recency off: no mirror history)"))
    return out


def mixture_lines(v):
    """Mixture valuation shadow (battle-royale-research dk_mixture.nightly, pre-registered 4d48bb61): each sim world's means
    from one source (ours / GJ / RW at 1/3), mix − live paired by slate; aggregates only. Nothing live changes."""
    if not v:
        return []
    if v.get("status") != "ok":
        return ["Mixture valuation (shadow, prereg 4d48bb61): %s." % v.get("status")]
    s = v["summary"]
    f = lambda m, fmt="%+.3f": ("%s ± %s (%d up, %d down)" % (fmt % m["mean"], fmt.replace("+", "") % (m.get("se") or 0), m["pos"], m["neg"])) if m.get("n") else "n/a"
    body = lambda s: "quintile ρ %s [%s]; Q5 − Q1 realised ROI %s; over-trust gap %s; fill real net $ %s; finish pct %s." % (
        f(s["d_rho"]), s.get("d_rho_tier"), f(s["d_spread"]), f(s["d_gap"], "%+.2f"), f(s["d_net"], "%+.1f"), f(s["d_pct"]))
    out = ["Mixture valuation (shadow, prereg 4d48bb61), %d source slates, latest %s: %s. Mix − live, paired by slate: %s" % (
        v["slates"], v.get("latest"), s.get("verdict"), body(s))]
    if v.get("summary_w"):        # the weighted arm, ours 0.30 / GJ 0.50 / RW 0.20 (prereg 2d133964)
        out.append("- Weighted (ours 0.30 / GJ 0.50 / RW 0.20, prereg 2d133964) − live: %s %s" % (v["summary_w"].get("verdict"), body(v["summary_w"])))
    if v.get("w_vs_eq"):
        out.append("- Weighted − equal (read, not gated): %s" % body(v["w_vs_eq"]))
    rc = v.get("rw_cover")
    if rc:
        out.append("- RotoWire coverage of the kept pool's player slots (uncovered players use ours in RW worlds): mean %.0f%%, "
                   "lowest %.0f%%, over %d slates (%s)." % (100 * rc["mean"], 100 * rc["min"], rc["slates"],
                                                           ", ".join("%s %.0f%%" % (k, 100 * x) for k, x in sorted((rc.get("by_slate") or {}).items()))))
    return out


# The source blend (2026-11-28, the operator; PROVISIONAL on the projection arm, ideas.md): the DK page blends ours with
# the operator's Gajewski / RotoWire files in the browser (dk_blend.js). Graded in battle-royale-research (dk_blend.py,
# the same rule over the banked files; aggregates only) against PREVIOUS = fp_dk, counted on the nights whose saved
# build says the blend was loaded (build "blend": {"loaded": true}); the others read "sources not loaded".
BLEND_REVIEW = 7


def blend_loaded():
    """{"<date>_<group>": True / False} from the saved builds (the newest per group)."""
    out = {}
    for f in sorted(glob.glob(os.path.join(E.BUILDS, "dk_bank_*.json"))):
        try:
            b = json.load(open(f))
        except Exception:
            continue
        k = "%s_%s" % (b.get("day"), b.get("draft_group"))
        if b.get("kind") == "build" and b.get("day"):
            out[k] = bool((b.get("blend") or {}).get("loaded"))
    return out



STR_RECIPES = ("US", "BLEND", "S1", "S2", "MEAN_PPM", "MEDIAN_PPM")
STR_COUNTED_FROM = "2026-11-28_157555"     # the blend counts from its first loaded slate (pre-registration 2026-12-01)


def strengths_lines(t):
    """The strengths recipe (shadow; pre-registered analysis/cbb/dk/source_triangulation.md, amendment 2026-12-01):
    S1 / S2 / MEAN_PPM / MEDIAN_PPM paired with the live blend and ours on the same rows; all rows and the RotoWire-covered
    subset; the counted slates (the blend's, from 157555) toward the 7-slate review, earlier ones as context."""
    if not t or not t.get("slates"):
        return []
    sl = [x for x in t["slates"] if x.get("strengths")]
    if not sl:
        return []
    cnt = [x for x in sl if x["slate"] >= STR_COUNTED_FROM]
    out = ["### Strengths recipe (shadow): %d graded slate%s, %d counted toward the blend's 7-slate review; DECIDED 2026-12-08: "
           "none clears rule 5 against the live blend (MEAN_PPM DIRECTIONAL), the live blend stays, candidates retired" % (
               len(sl), "" if len(sl) == 1 else "s", len(cnt)), "",
           "S1: minutes = mean of the sources (team-rescaled to 200), ppm = RotoWire's where he is listed else the sources' mean; "
           "S2: the same with the median; MEAN_PPM / MEDIAN_PPM: mean minutes (rescaled) x the sources' mean / median ppm; G5 = the live "
           "G5 rule, G1 = ours in S1 / S2. Paired on the same rows as the live blend and ours. Decision at the blend's 7-slate review: of "
           "blend / S1 / MEAN_PPM / MEDIAN_PPM (S2 = S1, dropped; amendment 2026-12-01 b), the one ahead on paired points MAE by rule 5.", ""]

    def tab(rows, scope, label):
        rows = [x for x in rows if (x["strengths"].get(scope) or {}).get("all")]
        if not rows:
            return []
        L = ["%s (%d slate%s, %d player-rows):" % (label, len(rows), "" if len(rows) == 1 else "s", sum(x["strengths"][scope]["all"]["n"] for x in rows)), "",
             "| Recipe | Points MAE | Minutes MAE | ppm MAE | Bias | vs blend (+ = better) | vs ours |", "|---|---|---|---|---|---|---|"]
        for rc in STR_RECIPES:
            a = [x["strengths"][scope]["all"][rc] for x in rows]
            m = lambda k: (sum(v[k] for v in a if v.get(k) is not None) / max(1, sum(1 for v in a if v.get(k) is not None))) if any(v.get(k) is not None for v in a) else None
            dvb = [x["strengths"][scope]["all"]["BLEND"]["pts"] - x["strengths"][scope]["all"][rc]["pts"] for x in rows]
            dvu = [x["strengths"][scope]["all"]["US"]["pts"] - x["strengths"][scope]["all"][rc]["pts"] for x in rows]

            def d(v):
                mu = sum(v) / len(v)
                se = (sum((y - mu) ** 2 for y in v) / (len(v) - 1)) ** 0.5 / len(v) ** 0.5 if len(v) > 1 else None
                return "%+.2f%s (%d of %d)" % (mu, " ± %.2f" % se if se is not None else "", sum(y > 0 for y in v), len(v))
            f = lambda v, n=2: "–" if v is None else ("%." + str(n) + "f") % v
            L.append("| %s | %s | %s | %s | %s | %s | %s |" % (rc, f(m("pts")), f(m("min")), f(m("ppm"), 3), f(m("bias")) if m("bias") is None else "%+.2f" % m("bias"),
                                                           "–" if rc == "BLEND" else d(dvb), "–" if rc == "US" else d(dvu)))
        return L + [""]
    out += tab(cnt, "all", "Counted, all rows") + tab(cnt, "rw", "Counted, RotoWire-covered rows")
    ctx = [x for x in sl if x["slate"] < STR_COUNTED_FROM]
    if ctx:
        out += tab(sl, "all", "Context, every graded source slate, all rows") + tab(sl, "rw", "Context, every graded source slate, RotoWire-covered rows")
    return out


def blend_lines(t, loaded=None):
    if not t or not t.get("slates"):
        return []
    loaded = blend_loaded() if loaded is None else loaded
    rows, notes = [], []
    for x in t["slates"]:
        if not loaded.get(x["slate"]):
            notes.append("%s %s" % (x["slate"], "sources not loaded" if x["slate"] in loaded else "no saved build (sources not loaded)"))
        elif x.get("status") != "graded":
            notes.append("%s %s" % (x["slate"], x.get("status")))
        else:
            rows.append(x)
    gain = [x["all"]["mae_us"] - x["all"]["mae_blend"] for x in rows if x.get("all")]
    ahead = sum(1 for d in gain if d > 0)
    out = ["### Source blend (projection arm, live from 2026-11-28; ADOPTED 2026-12-08, Jon override of the 12-07 freeze): %d counted slate%s" % (
        len(rows), "" if len(rows) == 1 else "s"), "",
           "Median of ours / Gajewski / RotoWire DK points (two: mean; ours alone: ours; Out keeps ours; an in/out split, from 2026-11-30: "
           "the sources decide, all play: their median, none: 0, split: 0.5 x the median of those that play), on the "
           "players a source file covers; PREVIOUS = fp_dk. Counted only where the saved build says the blend was loaded.", ""]
    if rows:
        out.append("- MAE ours − blend (positive: the blend misses less): %s; blend ahead on %d of %d" % (f_ms(*agg(gain), signed=True), ahead, len(gain)))
        out.append("- bias ours %s, blend %s" % (f_ms(*agg([x["all"]["bias_us"] for x in rows])), f_ms(*agg([x["all"]["bias_blend"] for x in rows]))))
        gs = sorted({g for x in rows for g in (x.get("by_group") or {})})
        cells = []
        for g in gs:
            d = [x["by_group"][g]["mae_us"] - x["by_group"][g]["mae_blend"] for x in rows if (x.get("by_group") or {}).get(g)]
            cells.append("%s %s" % (g, f_ms(*agg(d), signed=True)))
        if cells:
            out.append("- by triangulation group (MAE ours − blend): " + "; ".join(cells))
    out += g5_lines(t, rows)
    if len(rows) >= BLEND_REVIEW:   # reviewed 2026-12-07 at 10 (cbdb1f8: PROVEN, 8 of 10), ADOPTED 2026-12-08: monitored on the last 7
        last = gain[-BLEND_REVIEW:]
        k = sum(1 for d in last if d > 0)
        out.append("- ADOPTED (reviewed 2026-12-07 at 10 counted slates: blend ahead on 8 of 10, +0.214 ± 0.098, PROVEN); "
                   "monitoring, last %d counted slates: blend ahead on %d of %d%s" % (
                       len(last), k, len(last), " — REVIEW: behind on most" if k * 2 < len(last) else ""))
    else:
        out.append("- review at %d counted slates (now %d); reverted if the blend is behind on most" % (BLEND_REVIEW, len(rows)))
    if notes:
        out.append("- not counted: " + "; ".join(notes))
    return out + [""]


def g5_lines(t, rows):
    """The in/out splits: the 2026-11-30 rule (the sources decide) vs ours (= the old keep-ours rule). Counted slates, and
    every graded slate as context (the rule is graded on the banked files whether or not the blend was loaded)."""
    def line(xs, lab):
        xs = [x["g5"] for x in xs if x.get("g5")]
        if not xs:
            return None
        d = [z["mae_us"] - z["mae_rule"] for z in xs]
        n = sum(z["n"] for z in xs)
        mr = sum(z["mae_rule"] * z["n"] for z in xs) / n
        mu = sum(z["mae_us"] * z["n"] for z in xs) / n
        return ("- in/out splits (G5), %s: %d players on %d slate%s (%d played); MAE rule %.2f vs ours (old keep-ours) %.2f; "
                "per slate ours − rule %s, rule ahead on %d of %d" % (lab, n, len(xs), "" if len(xs) == 1 else "s", sum(z["played"] for z in xs),
                                                                       mr, mu, f_ms(*agg(d), signed=True), sum(1 for v in d if v > 0), len(d)))
    out = []
    a = line(rows, "counted")
    b = line([x for x in t.get("slates", []) if x.get("status") == "graded"], "context, every graded source slate")
    return [z for z in (a, b) if z]


# The green-core shadow (2026-11-28, the operator): scripts/dk_core_shadow.py logs, for every main contest of every saved
# build, what the top-5-cores and top-5 green-core picks would have entered beside the page's pick (base, replayed) and
# the real entries, graded on the real standings (analysis/cbb/dk/core_shadow.csv). The decision (process.md rule 5):
# PROVEN needs dollars AND finish pct ahead of the page's pick on 7 of 10 counted main slates. The nights graded in
# cc44bc8 (pre-registration) are context, outside the count.
CORE_SHADOW = os.path.join(E.DK, "core_shadow.csv")
CORE_VARIANTS = (("green_top5", "Top-5 green cores (2+ greens at lock)"), ("top5cores", "Top-5 cores"))
CORE_DECIDE = (7, 10)


def core_shadow_lines(rows=None, evals=None):
    rows = E.read(CORE_SHADOW) if rows is None else rows
    evals = E.without_hand_copies(E.read(os.path.join(E.DK, "eval.csv")) if evals is None else evals)
    if not rows:
        return []
    import dk_contest_type as CT
    from dk_core_shadow import PREREG_END
    by = defaultdict(lambda: defaultdict(dict))          # slate -> contest -> variant -> row
    phase = {}
    for r in rows:
        k = "%s_%s" % (r["date"], r["draft_group"])
        by[k][r["contest_id"]][r["variant"]] = r
        phase[k] = r["phase"]
    def per_slate(v, ref, keys):
        """{slate: (finish pct delta, $ delta per lineup)} over the slate's main contests where both graded."""
        out = {}
        for k in keys:
            dp, dd = [], []
            for c in by[k].values():
                a, b = c.get(v), c.get(ref)
                if not a or not b or a["finish_pct"] in ("", None) or b["finish_pct"] in ("", None):
                    continue
                dp.append(float(a["finish_pct"]) - float(b["finish_pct"]))
                per = lambda x: float(x["dollars"]) / max(1, len(x["lineups"].split("|")) if x.get("lineups") else int(x["n"]))
                dd.append(per(a) - per(b))     # per lineup picked (a restricted set can fill short), each contest weighted alike (as cc44bc8)
            if dp:
                out[k] = (sum(dp) / len(dp), sum(dd) / len(dd))
        return out
    def net(v, keys):
        d = f = 0.0
        for k in keys:
            for c in by[k].values():
                a = c.get(v)
                if a and a["dollars"] not in ("", None):
                    d += float(a["dollars"])
                    f += float(a["fees"])
        return "%+.1f%%" % (100 * (d - f) / f) if f else "n/a"
    def filled(v, keys):
        """Lineups the pick found / entries to fill: within 5 cores the build's max exposure and min-unique caps can't always fill a contest."""
        got = want = 0
        for k in keys:
            for c in by[k].values():
                a = c.get(v)
                if a:
                    got += len(a["lineups"].split("|")) if a.get("lineups") else 0
                    want += int(a["n"])
        return "%d of %d" % (got, want)
    counted = sorted(k for k in by if phase[k] == "counted")
    pre = sorted(k for k in by if phase[k] != "counted")
    out = ["## Green-core shadow (mains)", "",
           "What two picks would have entered in each main contest (`scripts/dk_core_shadow.py`, logging only; nothing played changes): "
           "the page's pick from the top 5 cores (a core = the lineup's 3 highest salaries; cores ranked by their best board value), and from "
           "the top 5 cores holding 2+ greens at lock (the checks green flag). Each is compared with the page's own pick on the whole kept pool "
           "(replayed on the same machinery) and with the lineups really entered, on the real standings. Cells: per-slate deltas (the mean over the slate's "
           "main contests; $ per lineup, each contest weighted alike), mean ± SE (slates), ahead = slates the variant beat the reference. Decision (process.md rule 5): PROVEN needs dollars "
           "AND finish pct ahead of the page's pick on %d of %d counted main slates. Pre-registration: the %d nights graded in cc44bc8 (through %s), "
           "context only, outside the count. A restricted pick can fill short (the build's max exposure and min-unique caps within 5 cores): "
           "finish pct and $ are per lineup picked, net %% of fees on the fees those lineups would cost, and the last column shows the shortfall." % (
               CORE_DECIDE[0], CORE_DECIDE[1], len(pre), PREREG_END), ""]
    for lab, keys in (("Counted (from %s)" % (counted[0] if counted else "the first main night after %s" % PREREG_END), counted), ("Pre-registration", pre)):
        out += ["### %s: %d main slate%s" % (lab, len(keys), "" if len(keys) == 1 else "s"), ""]
        if not keys:
            out += ["No main slate graded yet: the count starts with the first main night after %s whose build is saved." % PREREG_END, ""]
            continue
        out += ["| Variant | vs the page's pick: finish pct | vs page: $ a lineup | vs entered: finish pct | vs entered: $ a lineup | "
                "Ahead of the page's pick on both | Net % of fees, pooled (variant / page / entered) | Entries filled (variant / page) |", "|---|---|---|---|---|---|---|---|"]
        for v, name in CORE_VARIANTS:
            pb, pe = per_slate(v, "base", keys), per_slate(v, "entered", keys)
            both = sum(1 for x in pb.values() if x[0] > 0 and x[1] > 0)
            cell = lambda d, i, fmt: f_ms(*agg([x[i] for x in d.values()]), fmt=fmt, signed=True) + ", ahead %d" % sum(1 for x in d.values() if x[i] > 0)
            need = " (need %d of %d)" % CORE_DECIDE if lab.startswith("Counted") else ""
            out.append("| %s | %s | %s | %s | %s | %d of %d%s | %s / %s / %s | %s / %s |" % (
                name, cell(pb, 0, "%.2f"), cell(pb, 1, "%.2f"), cell(pe, 0, "%.2f"), cell(pe, 1, "%.2f"), both, len(pb), need,
                net(v, keys), net("base", keys), net("entered", keys), filled(v, keys), filled("base", keys)))
        out.append("")
    # main nights played with no saved build (can't be graded): from eval.csv, after the pre-registration window
    builds = {os.path.basename(f)[8:-5] for f in glob.glob(os.path.join(E.BUILDS, "dk_bank_*.json"))}
    miss = sorted({"%s_%s" % (r["date"], r["draft_group"]) for r in evals if r.get("who") == "mine" and r["date"] > PREREG_END
                   and CT.review_type(r.get("contest"), int(float(r.get("entries") or 0)), date=r["date"]) == "main"
                   and "%s_%s" % (r["date"], r["draft_group"]) not in builds})
    if miss:
        out += ["Main nights with no saved build (can't be graded): " + ", ".join("%s — no saved build, press Save build" % m for m in miss) + ".", ""]
    return out


# Fill proposal 1 (2026-11-28, the operator's batch): flagship and main contests fill by a random draw from the kept
# pool's top half by sim value. Graded per contest type (dk_contest_type) against PREVIOUS, the fill as it was
# (fill_prev: the flagships' joint top-1%, the mains' Max ROI), on the same contests. Flagship tier PROVEN; main tier
# PROVISIONAL, reviewed at MAIN_REVIEW graded main slates on dollars (mains alone revert if they fail). The 11-27 gate:
# when 11-27's standings land, fr_fill.py then fr_p1_recut.py; if the flagship tier no longer clears 2 x SE on 7 slates,
# it reverts. The verdict goes in P1_GATE ({"status": "passes" | "fails", "note": ...}) by hand after that run.
P1_FROM = "2026-11-28"


# Standings no lobby lists (2026-12-10, the hub; 2026-12-09 198662106, a $500 And-One posted and filled between two lobby
# pulls): a CBB standings file graded nowhere, because neither a lobby file (the mirror's slates) nor contests_supplement.json
# lists its contest, is a RED line. CBB = its players are on one CBB night record (UNLISTED_MATCH of them), so NBA standings
# filed in the same folder before 2026-12-10 are not flagged.
UNLISTED_MATCH = 0.9


def unlisted_standings(standings_dir=None, evals=None, sup=None, records=None):
    """[(contest id, night record key, entries, ours)] for CBB standings files no lobby or supplement entry lists."""
    evals = E.read(E.EVAL) if evals is None else evals
    sup = E.supplement() if sup is None else sup
    graded = {r["contest_id"] for r in evals}
    if records is None:
        records = {}
        for f in sorted(glob.glob(os.path.join(E.DK, "????-??-??_*.csv"))):
            records[os.path.basename(f)[:-4]] = {r["name"] for r in E.read(f)}
    out = []
    for p in sorted(glob.glob(os.path.join(standings_dir or E.STANDINGS, "*.csv"))):
        m = re.search(r"(\d{6,})", os.path.basename(p))
        if not m or m.group(1) in graded or m.group(1) in sup:
            continue
        entries, players = E.standings(p)
        names = {nm for e in entries for nm in E.lineup_names(e.get("lineup") or "")} or set(players)
        if not names:
            continue
        best = max(records.items(), key=lambda kv: len(names & kv[1]), default=None)
        if not best or len(names & best[1]) < UNLISTED_MATCH * len(names):
            continue
        out.append((m.group(1), best[0], len(entries), sum(1 for e in entries if (e["name"] or "").lower().startswith(E.USER))))
    return out


def unlisted_standings_lines(rows=None):
    rows = unlisted_standings() if rows is None else rows
    if not rows:
        return []
    out = ["## Standings no lobby lists (2026-12-10)", "",
           "A CBB standings file whose contest no lobby file and no contests_supplement.json entry lists is graded nowhere (not in "
           "eval.csv, results or the reconcile). Add the contest to contests_supplement.json (draft_group, date, payout table; "
           "hand_copy when the page never filled it), then rerun the nightly.", ""]
    out += ["- **RED** contest %s (players on the %s record; %d entries, ours %d): no lobby or supplement entry lists it, not graded" % r for r in rows]
    return out + [""]
MAIN_REVIEW = 10
# The operator hard-paused small-field contests (satellites, qualifiers, small) on 2026-12-01: "Seems like I'm just shoving
# money away there." The qualifier tier reads PAUSED, not pending (its QUAL_CHALK review retired 2026-12-03); contest types stay
# separate, so the flagship and main review counts never included them.
PAUSED = {"qualifier": "PAUSED (operator, 2026-12-01)"}
P1_GATE = os.path.join(E.DK, "fill_p1_gate.json")
P1_GATE_CONTESTS = ("198269753", "198278517")


# the page's pick caps (2026-11-29): the defaults; a night off them is marked in the per-night rows
CAP_DEFAULT = {"maxExpo": 60, "minUnique": 3, "maxCore": 15}


def night_caps(builds_dir=None):
    """{'<day>_<dg>': {maxExpo, minUnique, maxCore}} from each saved build's pick block (the last save of a slate)."""
    out = {}
    for f in sorted(glob.glob(os.path.join(builds_dir or E.BUILDS, "dk_bank_*.json"))):
        try:
            b = json.load(open(f))
        except (OSError, ValueError):
            continue
        if b.get("day") and b.get("draft_group") and isinstance(b.get("pick"), dict):
            out["%s_%s" % (b["day"], b["draft_group"])] = b["pick"]
    return out


def fill_type_lines(evals=None, gate=None, standings_in=None, caps=None):
    import dk_contest_type as CT
    evals = E.without_hand_copies(E.read(E.EVAL) if evals is None else evals)      # hand copies were never a page fill
    by = defaultdict(lambda: defaultdict(dict))            # type -> slate -> who -> [dollars, fees]
    for r in evals:
        if r.get("who") not in ("mine", "fill_prev", "page_pick") or r["date"] < P1_FROM or num(r.get("fees")) is None:
            continue
        t = CT.review_type(r.get("contest"), int(float(r.get("entries") or 0)), date=r["date"])     # the High Five and small group out (2026-12-07)
        if t not in ("flagship", "main", "qualifier"):
            continue
        k = "%s_%s" % (r["date"], r["draft_group"])
        c = by[t][k].setdefault(r["contest_id"], {})
        c[r["who"]] = (num(r.get("dollars_back")) or 0.0, num(r["fees"]), num(r.get("lineups")) or 0)
    out = ["## Fill by contest type (proposal 1, from %s)" % P1_FROM, "",
           "Flagship and main contests fill by a random draw from the kept pool's top half by sim value (dk.html, 2026-11-28); "
           "PREVIOUS = the fill as it was (fill_prev: flagships' joint top-1%, mains' Max ROI) from the same pool, graded on the same contests. "
           "Cells: entered minus PREVIOUS, $ per slate (summed over the slate's contests of that type), mean ± SE (slates), ahead = slates entered beat PREVIOUS.", ""]
    for t, tier in (("flagship", "PROVEN"), ("main", "PROVISIONAL"), ("qualifier", "PROVISIONAL")):
        d = []
        for k, cs in sorted(by[t].items()):
            # the page's pick: page_pick when the contest had Quick lineup hand builds (graded apart), else the entries
            both = [c for c in cs.values() if ("page_pick" in c or "mine" in c) and "fill_prev" in c]
            if both:
                # page_pick has fewer lineups than fill_prev (the hand builds left out): PREVIOUS scaled to its count
                d.append(sum(c["page_pick"][0] - c["fill_prev"][0] * (c["page_pick"][2] / c["fill_prev"][2] if c["fill_prev"][2] else 1)
                             if "page_pick" in c else c["mine"][0] - c["fill_prev"][0] for c in both))
        m, se, n = agg(d)
        line = "- %s (%s): %s, ahead %d" % (t, tier, f_ms(m, se, n, fmt="%.2f", signed=True), sum(1 for x in d if x > 0))
        if t == "main":
            line += "; review on dollars at %d graded main slates (now %d)%s" % (MAIN_REVIEW, n, " — DUE NOW" if n >= MAIN_REVIEW else "")
        if t == "qualifier" and t in PAUSED:     # the QUAL_CHALK review is retired (2026-12-03); the tier reads its pause
            line += "; %s: small-field contests not played" % PAUSED[t]
        out.append(line)
    # per night (2026-11-29): the main tier's result beside the caps the page's pick ran under
    caps = night_caps() if caps is None else caps
    nights = []
    for k, cs in sorted(by["main"].items()):
        both = [c for c in cs.values() if ("page_pick" in c or "mine" in c) and "fill_prev" in c]
        if not both:
            continue
        d = sum(c["page_pick"][0] - c["fill_prev"][0] * (c["page_pick"][2] / c["fill_prev"][2] if c["fill_prev"][2] else 1)
                if "page_pick" in c else c["mine"][0] - c["fill_prev"][0] for c in both)
        cp = caps.get(k) or {}
        vals = [cp.get(x) for x in ("maxExpo", "minUnique", "maxCore")]
        off = [x for x in CAP_DEFAULT if cp.get(x) is not None and cp.get(x) != CAP_DEFAULT[x]]
        nights.append("  - %s: main %+.2f $ · caps %s%s" % (k, d, "/".join("—" if v is None else "%g" % v for v in vals) if cp else "not saved",
                                                           " (off default: %s)" % ", ".join(off) if off else ""))
    if nights:
        out += ["- Per night, main tier (entered − PREVIOUS, $) and the pick's caps (max exposure / min unique / max core; default %d/%d/%d):"
                % (CAP_DEFAULT["maxExpo"], CAP_DEFAULT["minUnique"], CAP_DEFAULT["maxCore"])] + nights
    if gate is None and os.path.exists(P1_GATE):
        gate = json.load(open(P1_GATE))
    if standings_in is None:
        standings_in = all(os.path.exists(os.path.join(E.STANDINGS, "contest-standings-%s.csv" % c)) for c in P1_GATE_CONTESTS[:1])
    if gate and gate.get("status") == "fails":
        st = "FAILS – revert the flagship tier" + (" (%s)" % gate["note"] if gate.get("note") else "")
    elif gate and gate.get("status") == "passes":
        st = "passes" + (" (%s)" % gate["note"] if gate.get("note") else "")
    elif standings_in:
        st = "pending: 11-27's standings are in; run friday_review_2026-11-27/fr_fill.py then fr_p1_recut.py and record the verdict in fill_p1_gate.json"
    else:
        st = "pending (11-27's flagship standings, contest %s, not uploaded)" % P1_GATE_CONTESTS[0]
    out += ["- 11-27 gate (flagship tier on 7 slates since 11-24, must clear 2 × SE): " + st, ""]
    return out


# The mains review's four arms (2026-12-03, battle-royale-research cutfill_prereg amendments 2 and 5): entered (top-half
# random), fill_prev_off (Max ROI, offline), fill_shadow_bf (best first by board value) and fill_shadow_capsoff (the
# mains' Max exposure and night cap off, from 2026-12-04), all from fill_shadow_eval.csv (dk_eval.py fillshadow; the
# shadows from scripts/dk_fill_shadow.py). A night counts only when all four exist for its main contests. A build with a
# cut, entries and graded standings but no shadow file, or a file without the caps-off arm, is a RED line.
def cut_shadow_lines(rows=None, missing=None):
    """The cut rank (2026-12-04): the live cash-% cut minus its board-value shadow per slate, the review count, and a RED
    line for each cash-cut build with standings in and no shadow."""
    import dk_cards as C
    sl = C.cut_shadow(rows)
    missing = E.cut_shadow_missing() if missing is None else missing
    out = ["## Cut rank: cash %% vs the board-value shadow (from %s; the operator, 2026-12-04)" % C.CUT_FROM, "",
           "The live cut (sim cash %%) against the same bank re-cut by board value (PREVIOUS) on each slate's real top 100, 200+ contests "
           "pooled: within 2 / within 1, live minus shadow, pts. Review at %d slates: back to board value if the shadow is ahead on "
           "within 2 on 7+ of %d, or the mean is negative with its 2-SE range excluding 0." % (C.CUT_REVIEW, C.CUT_REVIEW), ""]
    out += ["- **RED** cut shadow missing for %s (standings in for %d contest%s): %s" % (k, n, "" if n == 1 else "s", w) for k, n, w in missing]
    d = [x["d6"] for x in sl]
    m, se, k = C.mean_se(d)
    out.append("- Slates: %d of %d%s" % (len(sl), C.CUT_REVIEW, (" (" + ", ".join("%s %+.1f / %+.1f" % (x["slate"], x["d6"], x["d7"]) for x in sl) + ")") if sl else ""))
    if d:
        out.append("- Within 2, live minus shadow: %+.1f%s over %d, ahead %d, behind %d; verdict %s" % (
            m, (" ± %.1f" % se) if se is not None else "", k, sum(1 for v in d if v > 0), sum(1 for v in d if v < 0), (C.cut_verdict(sl) or "not yet").upper()))
    return out


def keep_shadow_lines(rows=None, missing=None):
    """Keep 2,000 (2026-12-04, the operator): the live cut minus its keep-1,000 shadow (cash %, the same bank) per slate on
    real top-100 within 2, the review count and verdict (the cut rank's rule shape), and a RED line for each due build
    with standings in and no keep shadow."""
    import dk_cards as C
    rows = (E.read(E.KEEP_SHADOW_EVAL) if os.path.exists(E.KEEP_SHADOW_EVAL) else []) if rows is None else rows
    sl = E.cut_shadow_slates(rows)
    missing = E.cut_shadow_missing(arm="cut_shadow_keep") if missing is None else missing
    out = ["## Keep 2,000 vs the keep-1,000 shadow (from 2026-12-04; the operator, 2026-12-04)", "",
           "The live cut (cash %%, Keep 2,000) against the same bank re-cut by cash %% at keep 1,000 (PREVIOUS) on each slate's real "
           "top 100, 200+ contests pooled: within 2 / within 1, live minus shadow, pts. Review at %d slates: back to keep 1,000 if the "
           "shadow is ahead on within 2 on 7+ of %d, or the mean is negative with its 2-SE range excluding 0." % (C.CUT_REVIEW, C.CUT_REVIEW), ""]
    out += ["- **RED** keep shadow missing for %s (standings in for %d contest%s): %s" % (k, n, "" if n == 1 else "s", w) for k, n, w in missing]
    d = [x["d6"] for x in sl]
    m, se, k = C.mean_se(d)
    out.append("- Slates: %d of %d%s" % (len(sl), C.CUT_REVIEW, (" (" + ", ".join("%s %+.1f / %+.1f" % (x["slate"], x["d6"], x["d7"]) for x in sl) + ")") if sl else ""))
    if d:
        out.append("- Within 2, live minus shadow: %+.1f%s over %d, ahead %d, behind %d; verdict %s" % (
            m, (" ± %.1f" % se) if se is not None else "", k, sum(1 for v in d if v > 0), sum(1 for v in d if v < 0), (C.cut_verdict(sl) or "not yet").upper()))
    return out



def e2_shadow_lines(rows=None, missing=None):
    """The e2 projection shadow (2026-12-12, Jon via the hub; battle-royale-research research/bank_cut_oracle/minutes_blend.py):
    the bank re-cut on e2 vs the lock projection, coverage of the largest And-One's real top 10 / top 1%, the running
    comparison (DIRECTIONAL until E2_REVIEW slates), and a RED line for each graded slate with no e2 row."""
    import dk_e2_shadow as X
    rows = E.read(E.E2_SHADOW_EVAL) if rows is None else rows
    missing = E.e2_shadow_missing() if missing is None else missing
    out = ["## Projection e2 (blended minutes x median points per minute) vs live, the cut (shadow, from 2026-11-28; Jon, 2026-12-12)", "",
           "The saved bank re-cut on the lock projection (live) and on e2, same seed; share of the night's largest And-One's real "
           "top-10 and top-1%% lineups within 1 / within 2 players of a kept lineup. Run by hand (private sources): "
           "scripts/dk_e2_shadow.py, on point-in-time inputs (each source table at its last commit before the slate's lock). Read at %d "
           "forward slates from %s, counting only src_after_lock 0 (pinned pre-lock tables covering %.0f%%+ of the bank's players); a "
           "slate flagged unknown (no pre-lock version, or low coverage) or 1 is AMBER and not counted. The backfill before %s is "
           "%s: context only, never counted. Two more arms in the same re-cut, each against live (2026-12-12, the hub): ppmcal, the rate "
           "recalibration by salary band (x1.10 under $4.5K, 1.00 $4.5-6K, 1.05 $6-7.5K, 1.04 $7.5K+), and gjcheap (under $4.5K "
           "where Gajewski - ours - m >= 3: ours + 0.65 x the gap), counted forward from %s the same way; both retired %s (Jon: "
           "replaced by the source rules; their rows kept, not read). rules, the source rules (the page's projection from %s), counted "
           "forward from %s the same way, e2 kept beside it as the comparison." % (E.E2_REVIEW, E.E2_FROM, X.COVER_MIN, E.E2_FROM, E.E2_INSAMPLE, X.ARMS_FROM,
           X.RETIRED["ppmcal"], X.RULES_FROM, X.RULES_FROM), ""]
    out += ["- **RED** e2 shadow missing for %s (And-One %s graded): %s" % (k, c, w) for k, c, w in missing]
    out += ["- " + ("**AMBER**" + x[5:] if x.startswith("AMBER") else "**TRIGGER FIRED**" + x[14:] if x.startswith("TRIGGER FIRED:") else x.strip())
            for x in E.e2_summary_lines(rows)]
    return out

# The live P+D field against the real field (2026-12-04, battle-royale-research fill_diag_prereg_2026-12-04 amendment 2):
# per class and P+D night (12-03 on), sim minus real top-5 summed ownership, MAE on the real top-10 owned and share
# duplicated, both seeds, from pd_field_eval.csv (dk_eval.py pdfield). Triggers, a night counting only when both seeds
# cross: the mains' top-5 above +15 on 3 of the first 5 P+D nights, the flagship's duplication below -10 on 3 of the first
# 5; either brings the coordinator a refit of that class's r / q. A P+D night with real field lineups for a class and no
# graded field line is RED.
PD_TRIGGERS = {"main": ("top5", lambda v: v > 15.0, "top-5 summed ownership above +15"),
               "flagship": ("dup_share", lambda v: v < -10.0, "share duplicated below -10")}
PD_FIRST = 5
PD_NEED = 3


def pd_nights(rows):
    """{class: [(night, {seed: {measure: mean over the night's contests}})]}, oldest first."""
    by = defaultdict(lambda: defaultdict(lambda: defaultdict(list)))
    for r in rows:
        by[r["class"]][(r["date"], str(r["draft_group"]))][str(r["seed"])].append(r)
    out = {}
    for cls, nights in by.items():
        out[cls] = [("%s_%s" % k, {sd: dict({m: sum(num(x[m]) for x in rs) / len(rs) for m in ("top5", "top10_mae", "dup_share")},
                                           **({"dup_share_old": sum(num(x["dup_share_old"]) for x in rs) / len(rs)}
                                              if all(num(x.get("dup_share_old")) is not None for x in rs) else {}))
                                     for sd, rs in seeds.items()})
                    for k, seeds in sorted(nights.items())]
    return out


def pd_trigger(cls, nights):
    """(nights crossing among the first PD_FIRST, of how many, fired)."""
    m, test, _ = PD_TRIGGERS[cls]
    first = nights[:PD_FIRST]
    n = sum(1 for _, sv in first if len(sv) == 2 and all(test(v[m]) for v in sv.values()))
    return n, len(first), n >= PD_NEED


def pd_games(night):
    """A night's game count: distinct games in its slate file (analysis/cbb/dk/<date>_<dg>.csv); None without one."""
    p = os.path.join(E.DK, night + ".csv")
    return len({r.get("game") for r in E.read(p)}) if os.path.exists(p) else None


def pd_field_lines(rows=None, field_rows=None, games=pd_games):
    rows = (E.read(E.PD_FIELD_EVAL) if os.path.exists(E.PD_FIELD_EVAL) else []) if rows is None else rows
    fr = (E.read(E.FIELD_LINEUPS) if os.path.exists(E.FIELD_LINEUPS) else []) if field_rows is None else field_rows
    nights = pd_nights(rows)
    have = {(cls, k) for cls, v in nights.items() for k, _ in v}
    want = set()
    for r in fr:
        if (r.get("date") or "") >= E.PD_FROM and r.get("lineup"):
            cls = E.pd_class(r)
            if cls:
                want.add((cls, "%s_%s" % (r["date"], r["draft_group"])))
    out = ["## P+D field vs the real field (from %s; fill_diag_prereg amendment 2)" % E.PD_FROM, "",
           "The page's live P+D field per class, recomputed from each saved build (scripts/dk_pd_field.py, kept in "
           "battle-royale-research), drawn at contest size, sim minus real per night (seed 11 / 12): top-5 summed ownership, "
           "MAE on the real top-10 owned, share of lineups duplicated (pts); game count from the slate file (reporting only). Drawn at most the field's size, without replacement (amendment 3); where the old draw (contest size, with replacement) read differently its duplication is shown beside. Triggers, both seeds needed: mains top-5 above +15, "
           "flagship duplication below -10, on %d of the first %d P+D nights: bring the coordinator a refit of that class's r / q." % (PD_NEED, PD_FIRST), ""]
    out += ["- **RED** P+D field line missing for %s %s (real field lineups in; run scripts/dk_pd_field.py, then dk_eval.py pdfield --pd-dir)" % (cls, k)
            for cls, k in sorted(want - have)]
    for cls in ("flagship", "main"):
        v = nights.get(cls, [])
        out.append("- %s:" % cls.capitalize())
        for k, sv in v:
            f = lambda m: " / ".join(("%.1f" if m == "top10_mae" else "%+.1f") % sv[sd][m] if sd in sv else "–" for sd in ("11", "12"))
            g = games(k)
            old = all("dup_share_old" in sv.get(sd, {}) for sd in ("11", "12")) and any(
                abs(sv[sd]["dup_share_old"] - sv[sd]["dup_share"]) > 0.05 for sd in ("11", "12"))
            out.append("  - %s (%s games): top-5 %s; top-10 MAE %s; duplicated %s%s" % (
                k, "?" if g is None else g, f("top5"), f("top10_mae"), f("dup_share"),
                " (old draw, before amendment 3: %s)" % f("dup_share_old") if old else ""))
        n, of, fired = pd_trigger(cls, v)
        out.append("  - Trigger (%s): %d of the first %d (%d P+D nights so far)" % (PD_TRIGGERS[cls][2], n, PD_FIRST, of))
        if fired:
            out.append("  - **TRIGGERED**: bring the coordinator a refit of the %s class's r / q" % cls)
    return out


def fill_shadow_lines(rows=None, log=None, builds_dir=None, shadow_dir=None, standings_dir=None):
    rows = (E.read(E.FILL_SHADOW_EVAL) if os.path.exists(E.FILL_SHADOW_EVAL) else []) if rows is None else rows
    if log is None:
        lp = os.path.join(E.DK, "fill_shadow_log.csv")
        log = E.read(lp) if os.path.exists(lp) else []
    why = {"%s_%s" % (r["date"], r["draft_group"]): (r.get("status"), r.get("why")) for r in log}
    red = []
    for f in sorted(glob.glob(os.path.join(builds_dir or E.BUILDS, "dk_bank_*.json"))):
        try:
            b = json.load(open(f))
        except (OSError, ValueError):
            continue
        key = "%s_%s" % (b.get("day"), b.get("draft_group"))
        cs = b.get("cut_state") or {}
        if not {k: v for k, v in (b.get("entries_n") or {}).items() if v} or not ((cs.get("board") or {}).get("values") or (b.get("idea_board") or {}).get("values")):
            continue
        graded = [c for c, v in (b.get("portfolios") or {}).items() if v and os.path.exists(os.path.join(standings_dir or E.STANDINGS, "contest-standings-%s.csv" % c))]
        sf = os.path.join(shadow_dir or E.FILL_SHADOW, key + ".json")
        if not graded:
            continue
        st, w = why.get(key, (None, None))
        w = ("%s: %s" % (st, w)) if st else "not run (python3 scripts/dk_fill_shadow.py)"
        if not os.path.exists(sf):
            red.append("- **RED** fill shadow missing for %s (standings in for %d contest%s): %s" % (key, len(graded), "" if len(graded) == 1 else "s", w))
        else:
            try:
                has = "fill_shadow_capsoff" in json.load(open(sf))
            except (OSError, ValueError):
                has = False
            if not has:
                red.append("- **RED** caps-off shadow missing for %s (standings in for %d contest%s): %s" % (key, len(graded), "" if len(graded) == 1 else "s", w))
    by = defaultdict(lambda: defaultdict(dict))        # night -> contest -> who -> row
    for r in rows:
        if r.get("type") == "main" and r["date"] >= P1_FROM:      # before 11-28 the entries were the Max ROI fill themselves
            by["%s_%s" % (r["date"], r["draft_group"])][r["contest_id"]][r["who"]] = r
    arms = ("fill_prev_off", "fill_shadow_bf", "fill_shadow_capsoff")
    d = {a: {"dollars": [], "finish": [], "top100": []} for a in arms}
    nights = []
    for k, cs in sorted(by.items()):
        full = [c for c in cs.values() if all(w in c for w in ("entered",) + arms)]
        if not full or len(full) < len(cs):
            continue
        nights.append(k)
        for a in arms:
            sc = lambda c: num(c["entered"]["lineups"]) / num(c[a]["lineups"]) if num(c[a]["lineups"]) else 1
            d[a]["dollars"].append(sum(num(c["entered"]["dollars"]) - num(c[a]["dollars"]) * sc(c) for c in full))
            w = sum(num(c["entered"]["lineups"]) for c in full)
            d[a]["finish"].append(100 * sum((num(c[a]["finish_pct"]) - num(c["entered"]["finish_pct"])) * num(c["entered"]["lineups"]) for c in full) / w)
            d[a]["top100"].append(100 * sum((num(c["entered"]["top100"]) - num(c[a]["top100"])) * num(c["entered"]["lineups"]) for c in full) / w)
    out = ["## Mains review, four arms (nights from %s; amendments 2 and 5, 2026-12-03/04)" % P1_FROM, "",
           "Entered (top-half random) against each shadow from the same build: fill_prev_off (Max ROI, offline), fill_shadow_bf "
           "(best first by board value) and fill_shadow_capsoff (the mains' Max exposure and night cap off), main contests only, "
           "a night counted only when all four arms exist. Cells: entered minus "
           "the arm per slate (dollars, the arm scaled to the entered count; top-100 rate, pts; finish percentile, pts, the arm minus "
           "entered so + = entered finished higher), mean ± SE (nights), ahead = nights entered beat the arm. Review at %d nights; "
           "a switch needs an arm PROVEN ahead on luck-removed dollars and not behind on top-100 rate." % MAIN_REVIEW, ""]
    out += red
    out.append("- Nights with all four arms: %d of %d needed%s" % (len(nights), MAIN_REVIEW, (" (" + ", ".join(nights) + ")") if nights else ""))
    for a in arms:
        cells = []
        for m_ in ("dollars", "top100", "finish"):
            v = d[a][m_]
            m, se, n = agg(v)
            cells.append("%s %s, ahead %d" % ({"dollars": "$", "top100": "top-100", "finish": "finish pct"}[m_], f_ms(m, se, n, signed=True), sum(1 for x in v if x > 0)))
        out.append("- entered − %s: %s" % (a, "; ".join(cells)))
    return out + [""]


# Mains best first (2026-12-04, the operator; F3 / C4): from the first build whose pick.mainFill is "best", the entered
# main fill against fill_shadow_rand (top-half random, PREVIOUS) on dollars (the arm scaled to the entered count), with
# Max ROI and caps off beside it. Review at MAIN_REVIEW nights (dk_cards.review_verdict on dollars): back to top-half
# random if it is ahead on 7+ of 10, or the mean is negative beyond 2 SE. A best-first build with graded standings and no
# fill_shadow_rand is RED.
def main_best_data(rows=None, builds_dir=None, shadow_dir=None, standings_dir=None):
    """(nights, {arm: {"dollars": [], "top100": []}} aligned to nights, RED lines) for the mains best-first review."""
    rows = (E.read(E.FILL_SHADOW_EVAL) if os.path.exists(E.FILL_SHADOW_EVAL) else []) if rows is None else rows
    best, red = set(), []
    for f in sorted(glob.glob(os.path.join(builds_dir or E.BUILDS, "dk_bank_*.json"))):
        try:
            b = json.load(open(f))
        except (OSError, ValueError):
            continue
        if (b.get("pick") or {}).get("mainFill") != "best":
            continue
        key = "%s_%s" % (b.get("day"), b.get("draft_group"))
        best.add(key)
        graded = [c for c, v in (b.get("portfolios") or {}).items() if v and os.path.exists(os.path.join(standings_dir or E.STANDINGS, "contest-standings-%s.csv" % c))]
        sf = os.path.join(shadow_dir or E.FILL_SHADOW, key + ".json")
        try:
            has = os.path.exists(sf) and bool(json.load(open(sf)).get("fill_shadow_rand"))
        except (OSError, ValueError):
            has = False
        if graded and not has:
            red.append("- **RED** top-half random shadow missing for %s (standings in for %d contest%s)" % (key, len(graded), "" if len(graded) == 1 else "s"))
    by = defaultdict(lambda: defaultdict(dict))
    for r in rows:
        k = "%s_%s" % (r["date"], r["draft_group"])
        if r.get("type") == "main" and k in best:
            by[k][r["contest_id"]][r["who"]] = r
    arms = ("fill_shadow_rand", "fill_prev_off", "fill_shadow_capsoff")
    d = {a: {"dollars": [], "top100": []} for a in arms}
    nights = []
    for k, cs in sorted(by.items()):
        full = [c for c in cs.values() if all(w in c for w in ("entered",) + arms)]
        if not full or len(full) < len(cs):
            continue
        nights.append(k)
        for a in arms:
            sc = lambda c: num(c["entered"]["lineups"]) / num(c[a]["lineups"]) if num(c[a]["lineups"]) else 1
            d[a]["dollars"].append(sum(num(c["entered"]["dollars"]) - num(c[a]["dollars"]) * sc(c) for c in full))
            w = sum(num(c["entered"]["lineups"]) for c in full)
            d[a]["top100"].append(100 * sum((num(c["entered"]["top100"]) - num(c[a]["top100"])) * num(c["entered"]["lineups"]) for c in full) / w)
    return nights, d, red


def main_best_lines(rows=None, builds_dir=None, shadow_dir=None, standings_dir=None):
    import dk_cards as C
    nights, d, red = main_best_data(rows, builds_dir, shadow_dir, standings_dir)
    arms = ("fill_shadow_rand", "fill_prev_off", "fill_shadow_capsoff")
    v = C.review_verdict(d["fill_shadow_rand"]["dollars"], MAIN_REVIEW)
    out = ["## Mains best first vs top-half random (from 2026-12-04; the operator, 2026-12-04)", "",
           "Entered (best first by board value) minus each shadow from the same build, main contests only, a night counted when "
           "all arms exist: fill_shadow_rand (top-half random, PREVIOUS), fill_prev_off (Max ROI) and fill_shadow_capsoff. Dollars "
           "(the arm scaled to the entered count) and top-100 rate, pts. Review at %d nights: back to top-half random if it is "
           "ahead on dollars on 7+ of %d, or the mean is negative with its 2-SE range excluding 0." % (MAIN_REVIEW, MAIN_REVIEW), ""]
    out += red
    out.append("- Nights: %d of %d%s" % (len(nights), MAIN_REVIEW, (" (" + ", ".join(nights) + ")") if nights else ""))
    for a in arms:
        cells = []
        for m_ in ("dollars", "top100"):
            m, se, n = agg(d[a][m_])
            cells.append("%s %s, ahead %d" % ({"dollars": "$", "top100": "top-100"}[m_], f_ms(m, se, n, signed=True), sum(1 for x in d[a][m_] if x > 0)))
        out.append("- entered − %s: %s" % (a, "; ".join(cells)))
    if nights:
        out.append("- Verdict (best first vs top-half random): %s" % (v or "not yet").upper())
    return out + [""]


# The bank (2026-11-28, batch item 2): the bank draws plain with Projection noise k 0.5 (Draw the 1). PREVIOUS = the
# night's Draw-the-9 replay at lock (analysis/cbb/dk/bank_prev/, dk_eval.py bankprev). Per slate: the live bank's
# lineups minus PREVIOUS's, mean real finish percentile over the slate's graded 100+ contests. PROVISIONAL, reviewed at
# BANK_REVIEW builds; the fallback is all plain (k 0).
BANK_FROM = "2026-11-28"
BANK_REVIEW = 10
BANK_PREV = os.path.join(E.DK, "bank_prev")


def bank_slate_diff(b, prev_lineups, contests):
    """Live bank minus PREVIOUS, mean real finish percentile over the slate's graded 100+ contests (None if none)."""
    rec = E.read(os.path.join(E.DK, "%s_%s.csv" % (b["day"], b["draft_group"])))
    if not rec:
        return None
    diffs = []
    for cid in sorted(contests):
        path = os.path.join(E.STANDINGS, "contest-standings-%s.csv" % cid)
        if not os.path.exists(path):
            continue
        entries, players = E.standings(path)
        n = len(entries)
        if n < E.LAB_MIN_ENTRIES:
            continue
        pts = E.night_points(rec, players)
        field = sorted((e["points"] for e in entries), reverse=True)
        pc = lambda lu: 100.0 * (n - (E.placed(sum(pts.get(str(i)) or 0 for i in lu), field) - 1)) / n
        diffs.append(S.mean(pc(lu) for lu in b["pool"]) - S.mean(pc(lu) for lu in prev_lineups))
    return S.mean(diffs) if diffs else None


def bank_slates(evals=None):
    """([(slate, day, live minus PREVIOUS)], slates with no Draw-the-9 replay, builds) for the bank's review."""
    evals = E.without_hand_copies(E.read(E.EVAL) if evals is None else evals)      # hand copies out of the bank review
    contests = defaultdict(set)
    for r in evals:
        contests[str(r["draft_group"])].add(r["contest_id"])
    builds = {}
    for f in sorted(glob.glob(os.path.join(E.BUILDS, "dk_bank_*.json"))):
        b = json.load(open(f))
        g = str(b.get("draft_group"))
        if (b.get("day") or "") >= BANK_FROM and b.get("pool") and (g not in builds or (b.get("saved_at") or "") >= (builds[g].get("saved_at") or "")):
            builds[g] = b
    d, miss = [], []
    for g, b in sorted(builds.items(), key=lambda kv: kv[1]["day"]):
        pf = os.path.join(BANK_PREV, "%s_%s.json" % (b["day"], g))
        if not os.path.exists(pf):
            miss.append("%s_%s" % (b["day"], g))
            continue
        x = bank_slate_diff(b, json.load(open(pf)).get("lineups") or [], contests.get(g, ()))
        if x is not None:
            d.append(("%s_%s" % (b["day"], g), b["day"], x))
    return d, miss, builds


def bank_lines(evals=None):
    sl, miss, builds = bank_slates(evals)
    d = [x for _, _, x in sl]
    m, se, n = agg(d)
    out = ["## Bank (batch item 2, from %s)" % BANK_FROM, "",
           "The bank draws plain with Projection noise k 0.5 (Draw the 1); PREVIOUS = the night's Draw-the-9 replay at lock (bank_prev/). "
           "Per slate: live bank minus PREVIOUS, mean real finish percentile over the slate's graded 100+ contests.", "",
           "- live bank − Draw-the-9 replay: %s, ahead %d; PROVISIONAL, review at %d builds (now %d)%s; fallback all plain (k 0)" % (
               f_ms(m, se, n, fmt="%.2f", signed=True), sum(1 for x in d if x > 0), BANK_REVIEW, len(builds), " — DUE NOW" if len(builds) >= BANK_REVIEW else "")]
    if miss:
        out.append("- no Draw-the-9 replay yet for: " + ", ".join(miss) + " (dk_eval.py bankprev, nightly)")
    return out + [""]


# The Bank autopilot's step yield (2026-12-02, the operator; SHADOW: no setting reads it). dk_eval.py apyield writes
# ap_yield.csv nightly: per graded build and AP step, the lineups it drew, banked first, its repeats, kept, entered, and
# their real finish percentile and top-1% rate. Read per step kind (each game's stack pooled as "game stack").
AP_REVIEW = 10
AP_KIND_ORDER = ("v2 base", "v2 bust", "v2 shock", "base", "game stack", "game greens", "slate greens 3", "slate greens 4", "slate greens 5", "slate blues 3", "slate blues 4", "slate blues 5")


def autopilot_lines(rows=None):
    rows = E.read(E.AP_YIELD) if rows is None and os.path.exists(E.AP_YIELD) else (rows or [])
    nights = sorted({r["draft_group"] for r in rows})
    out = ["## Autopilot step yield (shadow, from 2026-12-02)", "",
           "The Bank autopilot's steps (tags AP ...) per graded build: lineups the step drew, banked first, repeats of lineups "
           "already banked, kept by the cut, entered; and those lineups' mean real finish percentile and top-1%% rate over the "
           "slate's graded 100+ contests (dk_eval.py apyield, ap_yield.csv). Review the step sizes at %d nights (now %d)%s." % (
               AP_REVIEW, len(nights), " — DUE NOW" if len(nights) >= AP_REVIEW else ""), ""]
    pk = E.read(E.AP_PICKS) if os.path.exists(E.AP_PICKS) else []
    if pk:
        v2 = [r for r in pk if r["size"] not in ("", None)]
        f_ = lambda rs, sz, ex: "mean size %.1f, final = proposal on %d of %d games" % (S.mean(int(r[sz]) for r in rs), sum(int(r[ex]) for r in rs), len(rs))
        out.append("- best-players sizing (ap_picks.csv; the shown proposal is the one he edits, so agreement leans to it): v2 thin 3 / normal 5 / deep 6 %s; PREVIOUS %s" % (
            f_(v2, "size", "exact") if v2 else "no build yet", f_(pk, "size_prev", "exact_prev")))
    if not rows:
        return out + ["- no graded autopilot build yet", ""]
    by = defaultdict(list)
    for r in rows:
        by[r["kind"]].append(r)
    n_ = lambda v: int(float(v or 0))
    for k in sorted(by, key=lambda k: (AP_KIND_ORDER.index(k) if k in AP_KIND_ORDER else 99, k)):
        rs = by[k]
        per = defaultdict(list)
        for r in rs:
            per[r["draft_group"]].append(r)
        fin = [S.mean(float(r["finish_pct"]) for r in v if r["finish_pct"] not in ("", None)) for v in per.values() if any(r["finish_pct"] not in ("", None) for r in v)]
        t1 = [float(r["top1"]) for r in rs if r["top1"] not in ("", None)]
        m, se, n = agg(fin)
        out.append("- %s: %d night%s · drew %d · banked %d · dups %d · kept %d · entered %d · finish pct %s · top-1%% %s" % (
            k, len(per), "" if len(per) == 1 else "s", sum(n_(r["drawn"]) for r in rs), sum(n_(r["banked"]) for r in rs), sum(n_(r["dups"]) for r in rs),
            sum(n_(r["kept"]) for r in rs), sum(n_(r["entered"]) for r in rs), f_ms(m, se, n, fmt="%.1f") if fin else "n/a",
            "%.1f%%" % (100 * S.mean(t1)) if t1 else "n/a"))
    return out + [""]


# The write-up cap's shadow (2026-12-03, the operator; SHADOW: no setting reads it). dk_eval.py wucap writes
# wucap_eval.csv nightly: the 8-20 minute band per graded slate, "capped" (the pool rule fires: Max% 8 from 2026-12-03,
# PREVIOUS excluded) against "kept" (it doesn't). Read per slate and pooled; re-read at E.WU_REVIEW slates.
def wucap_lines(rows=None):
    rows = E.read(E.WU_EVAL) if rows is None and os.path.exists(E.WU_EVAL) else (rows or [])
    nights = sorted({(r["date"], r["draft_group"]) for r in rows})
    out = ["## Write-up cap: capped vs kept (shadow, from 2026-12-03)", "",
           "The 8-20 projected-minute band at lock (not the deep bench, 3+ games), split by the write-up's pool rule: capped "
           "(it fires: in the pool at Max%% 8 from 2026-12-03, PREVIOUS excluded) against kept (it doesn't). Our exposure "
           "(entered, else kept, else bank), the projected field ownership, the %d+ rate and the share of the real top-1%% "
           "lineups holding a band player, over the slate's graded 100+ contests (dk_eval.py wucap, wucap_eval.csv). "
           "Re-read at %d slates (now %d)%s." % (E.WU_HIT, E.WU_REVIEW, len(nights), " — DUE NOW" if len(nights) >= E.WU_REVIEW else ""), ""]
    if not rows:
        return out + ["- no graded slate with the write-ups at lock yet", ""]
    fl = lambda v: float(v) if v not in ("", None) else None
    n_ = lambda v: int(float(v or 0))
    line = lambda rs: "%d players · exposure %s · own %s · %d+ %s (%d) · top-1%% %s (%d apps in %d lineups)" % (
        sum(n_(r["players"]) for r in rs),
        "%.1f%%" % (100 * sum(fl(r["exposure"]) * n_(r["players"]) for r in rs if fl(r["exposure"]) is not None) /
                    max(1, sum(n_(r["players"]) for r in rs if fl(r["exposure"]) is not None))) if any(fl(r["exposure"]) is not None for r in rs) else "n/a",
        "%.1f%%" % (sum((fl(r["own_proj"]) or 0) * n_(r["players"]) for r in rs) / max(1, sum(n_(r["players"]) for r in rs))),
        E.WU_HIT, "%.1f%%" % (100 * sum(n_(r["hit25"]) for r in rs) / max(1, sum(n_(r["players"]) for r in rs))), sum(n_(r["hit25"]) for r in rs),
        "%.2f%%" % (100 * sum(n_(r["top1_apps"]) for r in rs) / max(1, sum(n_(r["players"]) * n_(r["top1_lineups"]) for r in rs))),
        sum(n_(r["top1_apps"]) for r in rs), sum(n_(r["top1_lineups"]) for r in rs))
    last = [r for r in rows if (r["date"], r["draft_group"]) == nights[-1]]
    for g in ("capped", "kept"):
        out.append("- %s, %s %s: %s" % (g, nights[-1][0], nights[-1][1], line([r for r in last if r["group"] == g])))
    for g in ("capped", "kept"):
        out.append("- %s, %d slate%s: %s" % (g, len(nights), "" if len(nights) == 1 else "s", line([r for r in rows if r["group"] == g])))
    by = defaultdict(dict)
    for r in rows:
        by[(r["date"], r["draft_group"])][r["group"]] = r
    both = [v for v in by.values() if fl((v.get("capped") or {}).get("rate25")) is not None and fl((v.get("kept") or {}).get("rate25")) is not None]
    out.append("- capped at or over kept on the %d+ rate: %d of %d slates; on the top-1%% rate: %d of %d" % (
        E.WU_HIT, sum(fl(v["capped"]["rate25"]) >= fl(v["kept"]["rate25"]) for v in both), len(both),
        sum((fl(v["capped"]["top1_rate"]) or 0) >= (fl(v["kept"]["top1_rate"]) or 0) for v in both if fl(v["capped"]["top1_rate"]) is not None),
        sum(1 for v in both if fl(v["capped"]["top1_rate"]) is not None)))
    return out + [""]


def vapd_lines(rows=None):
    """The flagship P+D re-gate (dk_eval.py vapd, vapd_eval.csv): per slate and pooled, read at E.VAPD_REVIEW."""
    rows = E.read(E.VAPD_EVAL) if rows is None and os.path.exists(E.VAPD_EVAL) else (rows or [])
    n, ah = len(rows), sum(int(r["ahead"]) for r in rows)
    due = n >= E.VAPD_REVIEW
    out = ["## Field P+D flagship re-gate (from 2026-12-03)", "",
           "Flagship's page field is P+D (r 0.00, q 0.14, K 5 from 2026-12-04, F6; r 0.10, q 0.06 before), operator-adopted over a failed n = 2 gate (top-10 -1.3, own-sum "
           "-2.1). Each graded flagship slate with the field pool at lock: P+D against the redraw (PREVIOUS) on the real flagship "
           "lineups' duplicated share, top-10 share and ownership sum (dk_eval.py vapd, vapd_eval.csv); P+D is ahead on a slate "
           "when it is closer on 2+ of the 3. Read at %d slates (now %d)%s. Pre-set rule: if P+D is behind on most of them, "
           "flagship reverts to the redraw." % (E.VAPD_REVIEW, n, " — DUE NOW" if due else ""), ""]
    if not rows:
        return out + ["- no graded flagship slate with the field pool at lock yet", ""]
    fl = float
    for r in rows:
        out.append("- %s %s (%s contests): dup real %s / redraw %s / P+D %s · top-10 %s / %s / %s · own-sum %s / %s / %s — P+D %s" % (
            r["date"], r["draft_group"], r["contests"], r["real_dup"], r["old_dup"], r["new_dup"], r["real_top10"], r["old_top10"],
            r["new_top10"], r["real_own"], r["old_own"], r["new_own"], "ahead" if int(r["ahead"]) else "behind"))
    m = lambda k: sum(fl(r[k]) for r in rows) / n
    out.append("- P+D ahead on %d of %d slates; mean gain dup %+.2f, top-10 %+.2f, own-sum %+.2f%s" % (
        ah, n, m("gain_dup"), m("gain_top10"), m("gain_own"),
        ("; VERDICT: %s" % ("keep P+D" if ah * 2 >= n else "REVERT flagship to the redraw")) if due else ""))
    return out + [""]


def vapd_missing():
    """Flagship slates from E.F6_FROM with real lineups in field_lineups.csv and no graded F6 shadow row."""
    have = {(r["date"], r["draft_group"]) for r in (E.read(E.VAPD_EVAL) if os.path.exists(E.VAPD_EVAL) else []) if r.get("prev_dup") not in (None, "")}
    fl = E.read(E.FIELD_LINEUPS) if os.path.exists(E.FIELD_LINEUPS) else []
    return sorted({(r["date"], str(r["draft_group"])) for r in fl if r["contest_type"] == "flagship" and r["date"] >= E.F6_FROM} - have)


def f6_shadow_lines(rows=None, missing=None):
    """F6 (2026-12-04): the flagship P+D at the refitted constants against PREVIOUS (r 0.10, q 0.06) on the real flagship
    lineups' duplicated share, per slate; review at E.F6_REVIEW, revert if PREVIOUS is closer on dup on E.F6_REVERT+;
    a flagship slate with real lineups and no shadow row is RED."""
    rows = (E.read(E.VAPD_EVAL) if os.path.exists(E.VAPD_EVAL) else []) if rows is None else rows
    rows = [r for r in rows if r["date"] >= E.F6_FROM and r.get("prev_dup") not in (None, "")]
    missing = vapd_missing() if missing is None else missing
    n, pc = len(rows), sum(int(r["prev_closer_dup"]) for r in rows)
    due = n >= E.F6_REVIEW
    out = ["## Flagship P+D refit vs its previous constants (from 2026-12-04; F6, the operator)", "",
           "Live flagship P+D (r 0.00, q 0.14) against PREVIOUS (r 0.10, q 0.06) on each graded flagship slate's real duplicated "
           "share (dk_eval.py vapd, prev_* in vapd_eval.csv). Review at %d slates (now %d)%s: revert to r 0.10, q 0.06 if PREVIOUS "
           "is closer on dup on %d or more." % (E.F6_REVIEW, n, " — DUE NOW" if due else "", E.F6_REVERT), ""]
    out += ["- **RED** F6 shadow missing for %s %s (real flagship lineups in; run dk_eval.py vapd)" % k for k in missing]
    for r in rows:
        out.append("- %s %s: dup real %s / live %s / PREVIOUS %s — %s closer" % (
            r["date"], r["draft_group"], r["real_dup"], r["new_dup"], r["prev_dup"], "PREVIOUS" if int(r["prev_closer_dup"]) else "live"))
    if not rows and not missing:
        return out + ["- no graded flagship slate from 2026-12-04 yet", ""]
    out.append("- PREVIOUS closer on dup on %d of %d%s" % (pc, n, ("; VERDICT: %s" % (
        "REVERT flagship to r 0.10, q 0.06" if pc >= E.F6_REVERT else "keep the refit")) if due else ""))
    return out + [""]

def t3_shadow_lines(rows=None, missing=None):
    """T3 (2026-12-07, PROVISIONAL): the Pull Up Jumper P+D field toward its gamma'd target against PREVIOUS (the shown
    ownership, gamma 1), per graded Pull Up Jumper slate from E.T3_FROM: KS distance (mean over contests and seeds 11 / 12)
    decides; top-5 and top-10 MAE reported. The live arm changed definition on E.T3_NEW_FROM (the owner via the hub, 12-09,
    option A): before, the field file's ownership ^ 1.25; from then, the shown ownership (the 12-10 stack, cap 80) ^ 1.05. The
    two are counted apart and never pooled: the review (E.T3_REVIEW slates, revert if PREVIOUS is closer on KS on 7 or more)
    runs on the new definition's slates only; the old definition's slates are listed under their own count. A row's
    definition is its defn column (dk_eval t3_defn), else its date. A Pull Up Jumper slate with real lineups and no PREVIOUS
    row is RED."""
    rows = (E.read(E.T3_SHADOW_EVAL) if os.path.exists(E.T3_SHADOW_EVAL) else []) if rows is None else rows
    missing = E.t3_missing() if missing is None else missing
    by = defaultdict(lambda: defaultdict(list))
    for r in rows:
        dn = r.get("defn") or ("new" if r["date"] >= E.T3_NEW_FROM else "old")
        by[(dn, r["date"], r["draft_group"])][r["arm"]].append(r)
    sl = {"new": [], "old": []}
    for k in sorted(by):
        a = by[k]
        if not a.get("t3") or not a.get("prev"):
            continue
        m = {arm: {x: S.mean(float(r[x]) for r in a[arm]) for x in ("ks", "top5", "top10_mae")} for arm in ("t3", "prev")}
        sl[k[0]].append((k[1:], m))
    new, old = sl["new"][:E.T3_REVIEW], sl["old"]
    n, pc = len(new), sum(1 for _, m in new if m["prev"]["ks"] < m["t3"]["ks"])
    po = sum(1 for _, m in old if m["prev"]["ks"] < m["t3"]["ks"])
    due = n >= E.T3_REVIEW
    out = ["## Pull Up Jumper field target ^ 1.05 vs PREVIOUS (from 2026-12-10; T3 redefined, the hub, PROVISIONAL)", "",
           "From 2026-12-10 the Pull Up Jumper's P+D field draws toward the shown ownership (the 12-10 stack, capped at 80) ^ 1.05 "
           "(the owner via the hub, 12-09, over the freeze; battle-royale-research reports/2026/cbb/own_study/2026-12-09_puj_gamma.md); "
           "from 2026-12-08 to 12-09 it drew toward the field file's ownership ^ 1.25 (T3, prereg 8bdf765, amendment 1 512b1f7e). "
           "PREVIOUS draws toward the shown ownership (gamma 1). Per graded Pull Up Jumper slate, the KS distance between the sim's and "
           "the real lineups' summed ownership decides; top-5 and top-10 MAE are reported only (dk_eval.py pdfield, "
           "t3_shadow_eval.csv). The two definitions are counted apart, never pooled: the review is on the new definition's slates "
           "only. Review at %d slates (now %d)%s: revert to gamma 1 if PREVIOUS is closer on KS on 7 or more." % (
               E.T3_REVIEW, n, " — DUE NOW" if due else ""), ""]
    out += ["- **RED** T3 shadow missing for %s %s (real Pull Up Jumper lineups in; run scripts/dk_pd_field.py, then dk_eval.py pdfield --pd-dir)" % k
            for k in missing]

    def line(d, g, m):
        return "- %s %s: KS live %.3f / PREVIOUS %.3f — %s closer; top-5 (sim − real) %+.1f / %+.1f; top-10 MAE %.1f / %.1f" % (
            d, g, m["t3"]["ks"], m["prev"]["ks"], "PREVIOUS" if m["prev"]["ks"] < m["t3"]["ks"] else "live",
            m["t3"]["top5"], m["prev"]["top5"], m["t3"]["top10_mae"], m["prev"]["top10_mae"])
    out += [line(d, g, m) for (d, g), m in new]
    out.append("- Slates: %d of %d (shown ownership ^ 1.05); PREVIOUS closer on KS on %d%s" % (n, E.T3_REVIEW, pc, ("; VERDICT: %s" % (
        "REVERT the Pull Up Jumper target to gamma 1" if pc >= 7 else "keep the shown ownership ^ 1.05")) if due else ""))
    if old:
        out += ["", "The old definition (the field file's ownership ^ 1.25, 2026-12-08 to 12-09), kept apart and not in the review:"]
        out += [line(d, g, m) for (d, g), m in old]
        out.append("- Old definition: %d slate%s; PREVIOUS closer on KS on %d" % (len(old), "" if len(old) == 1 else "s", po))
    return out + [""]

# The gamma dial (the hub, 2026-12-07 item 2; tracking only): battle-royale-research scripts/dk_gamma_dial.py writes, per graded
# night and class, the signed top-5 error and top-10 MAE of the P+D field toward the field file's ownership ^ gamma on T3's grid.
GAMMA_DIAL = os.path.join(E.DK, "gamma_dial.csv")
GAMMA_LIVE = {"main": 1.00, "flagship": 1.25}


def gamma_best(grid):
    """T3's fit rule on {gamma: (|top-5 error|, top-10 MAE)}: the lowest top-5 error within 0.1, then the lowest top-10 MAE, then
    nearest 1."""
    lo = min(v[0] for v in grid.values())
    return min((g for g in grid if grid[g][0] <= lo + 0.1), key=lambda g: (grid[g][1], abs(g - 1.0), g))


def gamma_dial_lines(rows=None):
    rows = (E.read(GAMMA_DIAL) if os.path.exists(GAMMA_DIAL) else []) if rows is None else rows
    by, skip = defaultdict(lambda: defaultdict(dict)), []
    for r in rows:
        if r.get("note"):
            skip.append(r)
        else:
            by[r["cls"]][(r["date"], r["draft_group"])][float(r["gamma"])] = (float(r["top5"]), float(r["top10"]))
    out = ["## Gamma dial (tracking only; the hub 2026-12-07)", "",
           "The best-fit gamma of the P+D field's ownership target (field file's ownership ^ gamma, T3's grid 0.60–1.80, scored as T3 "
           "scored: lowest |top-5 error| within 0.1, then top-10 MAE), per graded night and running over all graded nights "
           "(battle-royale-research scripts/dk_gamma_dial.py, gamma_dial.csv). Nothing live moves on it: at the T3 review (10 Pull "
           "Up Jumper slates) gamma is refitted once per class on top-5 and top-10 MAE together and taken to the hub.", ""]
    if not by and not skip:
        return out + ["- No nights yet (run dk_gamma_dial.py)", ""]
    for cls in ("main", "flagship"):
        ns = by.get(cls) or {}
        if not ns:
            continue
        ks = sorted(ns)
        run = {g: (S.mean(abs(ns[k][g][0]) for k in ks), S.mean(ns[k][g][1] for k in ks)) for g in ns[ks[-1]] if all(g in ns[k] for k in ks)}
        rb = gamma_best(run)
        last = ks[-1]
        nb = gamma_best({g: (abs(v[0]), v[1]) for g, v in ns[last].items()})
        out.append("- %s (live gamma %.2f): last night %s %s best %.2f (top-5 %+.1f, top-10 MAE %.2f); running best %.2f over %d nights "
                   "(|top-5| %.2f, top-10 MAE %.2f; at live gamma %.2f / %.2f)" % (
                       cls.capitalize(), GAMMA_LIVE[cls], last[0], last[1], nb, ns[last][nb][0], ns[last][nb][1], rb, len(ks),
                       run[rb][0], run[rb][1], run[GAMMA_LIVE[cls]][0], run[GAMMA_LIVE[cls]][1]))
    out += ["- No fit for %s %s %s: %s" % (r["date"], r["draft_group"], r["cls"], r["note"]) for r in skip[-5:]]
    return out + [""]


# Flagship best first by its own payout (2026-12-07, the owner via the hub, PROVISIONAL; Jon's deliberate freeze exception): the
# Pull Up Jumper and the small group (on its own draw) fill best first by their own contest's simulated mean payout; PREVIOUS =
# top-half random by the blended value (fill_shadow_flagrand, dk_fill_shadow.js). Per graded PUJ slate from FLAGBEST_FROM: the
# shadow's finish pct minus the entered lineups' (+ = live better; lower finish pct is better). Review beside T3 at
# FLAGBEST_REVIEW PUJ slates: back to random if the shadow is ahead on 7+ of 10, or the mean is negative beyond 2 SE. The small
# group's contests are read at its 30-contest review. A best-first build with graded PUJ / small standings and no shadow is RED.
FLAGBEST_FROM, FLAGBEST_REVIEW = "2026-12-08", 10


def andone_split_lines(rows=None):
    """The And-One split (2026-12-09, Jon's override of the fill freeze): per graded Pull Up Jumper / Full Court Press, the night's
    whole And-One portfolio scored alone into its real standings (andone_in_puj / andone_in_fcp, dk_eval.py andone_arms) beside our
    entries, and the PUJ entries split by source tag (entered_andone / entered_flagship). Read at the flagship review (30 nights)."""
    rows = (E.read(E.FILL_SHADOW_EVAL) if os.path.exists(E.FILL_SHADOW_EVAL) else []) if rows is None else rows
    keep = ("andone_in_puj", "andone_in_fcp", "entered", "entered_andone", "entered_flagship", "entered_small")
    by = defaultdict(dict)
    for r in rows:
        if r.get("who") in keep and re.search(r"pull up jumper|full court press", r.get("contest") or "", re.I):
            by[(r["date"], r["contest_id"], r.get("contest"))][r["who"]] = r
    out = ["## And-One lineups in the Pull Up Jumper / Full Court Press (2026-12-09, Jon's override; shadow, read at the flagship review)", "",
           "Each graded night: the night's whole And-One portfolio, each lineup scored alone into the real standings with the contest's own "
           "payout table (finish pct: 0 first, 1 last; dollars and fees as if entered), beside our real entries and, from 12-09, our entries "
           "split by source (And-One draw / flagship or small-group pick).", ""]
    got = [(k, v) for k, v in sorted(by.items()) if any(w.startswith("andone_in") for w in v)]
    if not got:
        return out + ["- No graded night yet (the first is 2026-12-09, once its standings are in).", ""]
    for (d, cid, nm), v in got:
        cell = lambda w: "%s %d: pct %.3f, $%.2f on $%.2f" % (w, int(v[w]["lineups"]), float(v[w]["finish_pct"]), float(v[w]["dollars"]), float(v[w]["fees"]))
        out.append("- %s %s: " % (d, nm) + "; ".join(cell(w) for w in keep if w in v))
    return out + [""]


def flag_best_lines(rows=None, builds_dir=None, shadow_dir=None, standings_dir=None):
    import dk_cards as C
    import dk_contest_type as CT
    rows = (E.read(E.FILL_SHADOW_EVAL) if os.path.exists(E.FILL_SHADOW_EVAL) else []) if rows is None else rows
    puj = lambda nm: bool(re.search(r"pull up jumper", nm or "", re.I))
    red = []
    for f in sorted(glob.glob(os.path.join(builds_dir or E.BUILDS, "dk_bank_*.json"))):
        try:
            b = json.load(open(f))
        except (OSError, ValueError):
            continue
        if (b.get("day") or "") < FLAGBEST_FROM or (b.get("pick") or {}).get("flagFill") != "best":
            continue
        key = "%s_%s" % (b.get("day"), b.get("draft_group"))
        graded = [c for c, v in (b.get("portfolios") or {}).items() if v and os.path.exists(os.path.join(standings_dir or E.STANDINGS, "contest-standings-%s.csv" % c))]
        sf = os.path.join(shadow_dir or E.FILL_SHADOW, key + ".json")
        try:
            has = os.path.exists(sf) and json.load(open(sf)).get("fill_shadow_flagrand") is not None
        except (OSError, ValueError):
            has = False
        if graded and not has:
            red.append("- **RED** flagship top-half random shadow (fill_shadow_flagrand) missing for %s (standings in for %d contest%s)" % (key, len(graded), "" if len(graded) == 1 else "s"))
    by, sm = defaultdict(dict), defaultdict(dict)
    for r in rows:
        if r["date"] < FLAGBEST_FROM or r.get("who") not in ("entered", "fill_shadow_flagrand"):
            continue
        if puj(r.get("contest")):
            by["%s_%s" % (r["date"], r["draft_group"])].setdefault(r["contest_id"], {})[r["who"]] = r
        elif CT.contest_type(r.get("contest"), int(float(r.get("entries") or 0)), date=r["date"], fee=r.get("fee"), contest_id=r.get("contest_id")) == "small":
            sm[r["contest_id"]][r["who"]] = r
    d, dd, nights = [], [], []
    for k, cs in sorted(by.items()):
        full = [c for c in cs.values() if "entered" in c and "fill_shadow_flagrand" in c]
        if not full:
            continue
        nights.append(k)
        d.append(S.mean(float(c["fill_shadow_flagrand"]["finish_pct"]) - float(c["entered"]["finish_pct"]) for c in full))
        dd.append(sum(num(c["entered"]["dollars"]) - num(c["fill_shadow_flagrand"]["dollars"]) for c in full))
    v = C.review_verdict(d, FLAGBEST_REVIEW)
    out = ["## Flagship best first (own payout) vs top-half random (from 2026-12-08; the owner via the hub, PROVISIONAL)", "",
           "The Pull Up Jumper and the small group (on its own draw) fill best first by their own contest's simulated mean payout (the "
           "cut's per-contest board); PREVIOUS = top-half random by the blended value, re-run nightly (fill_shadow_flagrand). Per graded "
           "Pull Up Jumper slate: the shadow's finish pct minus the entered lineups' (+ = live better). Review at %d slates, beside T3: back "
           "to random if the shadow is ahead on 7+ of %d, or the mean is negative beyond 2 SE. Jon's deliberate freeze exception; no direct "
           "evidence for best first in the flagship (11-27 gate / F3: sim-ranked picks lost to random under the old field). Pull Up Jumper "
           "dollars from 12-08 carry two changes (T3's field and this fill); T3's review reads the field (KS), not the fill." % (FLAGBEST_REVIEW, FLAGBEST_REVIEW), ""]
    out += red
    m, se, n = agg(d)
    out.append("- Slates: %d of %d%s" % (len(nights), FLAGBEST_REVIEW, (" (" + ", ".join(nights) + ")") if nights else ""))
    if nights:
        out.append("- Finish pct, shadow − live: %s, shadow ahead %d; dollars live − shadow %s" % (
            f_ms(m, se, n, fmt="%.3f", signed=True), sum(1 for x in d if x < 0), f_ms(*agg(dd), signed=True)))
        out.append("- Verdict (flagship fill): %s" % ({"revert": "REVERT to top-half random"}.get(v, v) or "not yet").upper())
    sfull = [c for c in sm.values() if "entered" in c and "fill_shadow_flagrand" in c]
    out.append("- Small group (read at its 30-contest review): %d contests graded%s" % (len(sfull), (", finish pct shadow − live %+.3f, dollars live − shadow %+.2f" % (
        S.mean(float(c["fill_shadow_flagrand"]["finish_pct"]) - float(c["entered"]["finish_pct"]) for c in sfull),
        sum(num(c["entered"]["dollars"]) - num(c["fill_shadow_flagrand"]["dollars"]) for c in sfull))) if sfull else ""))
    return out + [""]


# Projection-order fill reopen counter (2026-12-11, the hub; the fill of 8c7e8be, versions.csv fill-2026-12-10-proj-order):
# from the 12-10 slate the mains (every main-class contest outside the small group: And-One, Quarter Jukebox, Dime Time, the
# High Five; dk_contest_type) and the Pull Up Jumper fill best first by projection order; PREVIOUS = sim value order, re-run
# nightly as fill_shadow_valorder. Counted separately per group, on nights whose build has pick.fillRank "proj" and a
# valorder shadow: entered (the build's portfolio, as fill_shadow_eval) against valorder on mean finish pct (rank - 1) /
# (n - 1), rank = 1 + entries scoring more, lineup-weighted over the group's contests, lower is better; won $ (DraftKings'
# tie split) and top-10% count beside it. Reopen: projection order below the shadow on 5+ of its first 8 nights reverts
# that group to Sim value (previous). Hand copies (contests_supplement.json hand_copy) are out. Grading only.
FILLRANK_FROM, FILLRANK_WINDOW, FILLRANK_REOPEN = "2026-12-10", 8, 5
FILLRANK_ARMS = ("entered", "valorder", "page_fill")


def fillrank_group(name, entries, date, fee=None, contest_id=None):
    import dk_contest_type as CT
    if re.search(r"pull up jumper", name or "", re.I):
        return "puj"
    return "mains" if CT.contest_type(name, int(float(entries or 0)), date=date, fee=fee, contest_id=contest_id) == "main" else None


def fillrank_rows(builds_dir=None, shadow_dir=None, standings_dir=None):
    """Per graded contest and arm from FILLRANK_FROM: {date, draft_group, contest_id, contest, entries, fill_rank, who,
    lineups, finish_sum, dollars, top10}; who = entered / valorder / page_fill (the PUJ's entered less its hand slots,
    pick.puj_src tags via dk_eval.puj_tags: Auto top-up seats count as page fill from 2026-12-11). RED lines for a projection-order build with graded standings and no valorder shadow."""
    out, red = [], []
    for f in sorted(glob.glob(os.path.join(builds_dir or E.BUILDS, "dk_bank_*.json"))):
        try:
            b = json.load(open(f))
        except (OSError, ValueError):
            continue
        if (b.get("day") or "") < FILLRANK_FROM:
            continue
        key, rank = "%s_%s" % (b.get("day"), b.get("draft_group")), (b.get("pick") or {}).get("fillRank")
        pf = b.get("portfolios") or {}
        graded = [c for c, v in pf.items() if v and os.path.exists(os.path.join(standings_dir or E.STANDINGS, "contest-standings-%s.csv" % c))]
        sf = os.path.join(shadow_dir or E.FILL_SHADOW, key + ".json")
        try:
            sd = json.load(open(sf)) if os.path.exists(sf) else {}
        except (OSError, ValueError):
            sd = {}
        vo = (sd.get("ids") or {}).get("fill_shadow_valorder")
        if rank == "proj" and graded and not vo:
            red.append("- **RED** sim value shadow (fill_shadow_valorder) missing for %s (standings in for %d contest%s)" % (key, len(graded), "" if len(graded) == 1 else "s"))
        rec = E.read(os.path.join(E.DK, key + ".csv")) if os.path.exists(os.path.join(E.DK, key + ".csv")) else []
        if not vo or not rec:
            continue
        for cid, meta in sorted((sd.get("contests") or {}).items()):
            sp = os.path.join(standings_dir or E.STANDINGS, "contest-standings-%s.csv" % cid)
            if not os.path.exists(sp):
                continue
            entries, players = E.standings(sp)
            if not entries:
                continue
            pts, field = E.night_points(rec, players), sorted((e["points"] for e in entries), reverse=True)
            n, pay = len(field), E.pay_table(meta.get("payouts"))
            hand = set(((b.get("hand_entries") or {}).get(cid) or {}).get("idx") or [])
            mine = [i for i in (pf.get(cid) or []) if i not in hand]
            arms = {"entered": [b["pool"][i] for i in mine], "valorder": vo.get(cid) or []}
            # page fill: the PUJ's entered less its hand seats; Auto top-up seats ("topup", E.puj_tags; 2026-12-11) are the
            # page's own fill and stay in
            tags = E.puj_tags(b, cid)
            if tags and len(tags) == len(pf.get(cid) or []):
                tag = dict(zip(pf[cid], tags))
                arms["page_fill"] = [b["pool"][i] for i in mine if tag.get(i) != "hand"]
            for who, Ls in arms.items():
                if not Ls:
                    continue
                sc = [sum(pts.get(str(i)) or 0 for i in L) for L in Ls]
                ps = [E.placed(s, field) for s in sc]
                out.append({"date": b["day"], "draft_group": str(b.get("draft_group")), "contest_id": cid, "contest": meta.get("name"),
                            "entries": n, "fee": meta.get("fee"), "fill_rank": rank, "who": who, "lineups": len(Ls),
                            "finish_sum": sum((p - 1) / max(1, n - 1) for p in ps),
                            "dollars": sum(E.split_prize(s, field, pay) for s in sc),
                            "top10": sum(1 for p in ps if p <= math.ceil(0.1 * n))})
    return out, red


def fillrank_nights(rows, hand_ids=None):
    """{group: [(night, {arm: {lineups, finish, dollars, top10}})]} over projection-order nights, hand copies out, a contest
    counted when it has both entered and valorder."""
    hand = E.hand_copy_ids() if hand_ids is None else hand_ids
    by = defaultdict(lambda: defaultdict(dict))
    for r in rows:
        if r.get("fill_rank") != "proj" or str(r["contest_id"]) in hand:
            continue
        g = fillrank_group(r.get("contest"), r.get("entries"), r["date"], r.get("fee"), r.get("contest_id"))
        if g:
            by[(g, "%s_%s" % (r["date"], r["draft_group"]))][str(r["contest_id"])][r["who"]] = r
    out = defaultdict(list)
    for (g, k), cs in sorted(by.items()):
        full = [c for c in cs.values() if "entered" in c and "valorder" in c]
        if not full:
            continue
        agg_ = {}
        for a in FILLRANK_ARMS:
            rs = [c[a] for c in full if a in c]
            if not rs:
                continue
            ln = sum(int(r["lineups"]) for r in rs)
            agg_[a] = {"lineups": ln, "finish": sum(float(r["finish_sum"]) for r in rs) / ln,
                       "dollars": sum(float(r["dollars"]) for r in rs), "top10": sum(int(r["top10"]) for r in rs)}
        out[g].append((k, agg_))
    return out


def fillrank_lines(rows=None, red=None, hand_ids=None, builds_dir=None, shadow_dir=None, standings_dir=None):
    if rows is None:
        rows, red = fillrank_rows(builds_dir, shadow_dir, standings_dir)
    nights = fillrank_nights(rows, hand_ids)
    out = ["## Projection-order fill vs sim value order: reopen counter (from %s; the owner via the hub, 8c7e8be)" % FILLRANK_FROM, "",
           "The mains (And-One, Quarter Jukebox, Dime Time, the High Five; the small group out) and the Pull Up Jumper fill best first by "
           "projection order; PREVIOUS = sim value order, re-run nightly as fill_shadow_valorder. Counted separately per group, on nights "
           "whose build has pick.fillRank proj: mean finish pct (rank - 1) / (n - 1), lineup-weighted, lower is better; won $ (ties split); "
           "top-10%% finishes. The two arms can hold different lineup counts (a shadow fills under its own caps), so read the counts. "
           "Below = projection order's mean finish pct worse than the shadow's. Reopen at %d+ below in the first %d nights: that group "
           "goes back to Sim value (previous). Hand copies out." % (FILLRANK_REOPEN, FILLRANK_WINDOW), ""]
    out += red or []
    cell = lambda a: "%d lineups, finish %.4f, $%.2f, top-10%% %d" % (a["lineups"], a["finish"], a["dollars"], a["top10"])
    for g, label in (("mains", "MAINS"), ("puj", "PUJ")):
        ns = nights.get(g, [])
        win = ns[:FILLRANK_WINDOW]
        below = sum(1 for _, a in win if a["entered"]["finish"] > a["valorder"]["finish"])
        out.append("- %s: night %d of %d, below on finish %d%s" % (label, len(win), FILLRANK_WINDOW, below,
                                                                  " (%d later night%s outside the window)" % (len(ns) - len(win), "" if len(ns) - len(win) == 1 else "s") if len(ns) > len(win) else ""))
        if below >= FILLRANK_REOPEN:
            out.append("- **RED** REOPEN: revert %s to Sim value (previous) (below on finish on %d of the first %d nights)" % (label, below, FILLRANK_WINDOW))
        for k, a in ns:
            e, v = a["entered"], a["valorder"]
            out.append("  - %s: entered %s; valorder %s; %s" % (k, cell(e), cell(v), "BELOW" if e["finish"] > v["finish"] else "above" if e["finish"] < v["finish"] else "level"))
            if g == "puj" and "page_fill" in a and a["page_fill"]["lineups"] != e["lineups"]:
                out.append("    - page fill only (hand slots out): %s" % cell(a["page_fill"]))
    return out + [""]


# Small-field rules reopen counter (2026-12-12, Jon's decision; versions.csv fill-2026-12-12-small-rules): the small group's contests
# fill under the small-field rules (dk.html smallRuleFails: no $8K+ player under 25% owned, at most one under 10%, under $300 left,
# two or more 10-20% owned; on projected ownership), best first by projection order; the control, the same fill WITHOUT the rules
# (plain projection order, same caps), is re-run nightly as fill_shadow_small_norules. Per graded small contest, on builds with
# pick.smallFill "rules": entered (the build's portfolio less hand builds) against norules on mean finish pct (rank - 1) / (n - 1),
# lineup-weighted, lower is better; won $ (ties split). The review reads the first SMALLRULES_REVIEW contests: rules-on worse on
# finish in SMALLRULES_REOPEN+ of them reopens the rules (RED). A contest where both arms hold the same lineups counts as level.
SMALLRULES_FROM, SMALLRULES_REVIEW, SMALLRULES_REOPEN = "2026-12-12", 10, 6


def small_rules_rows(builds_dir=None, shadow_dir=None, standings_dir=None):
    """Per graded small contest from SMALLRULES_FROM: {date, draft_group, contest_id, contest, entries, who (entered / norules /
    as_entered), lineups, finish_sum, dollars}. RED lines for a rules build with graded small standings and no norules shadow.
    entered is the build's portfolio AS FILLED; as_entered (2026-12-12, Jon via the hub, the late swap audit) is our own entries
    AS ENTERED in the standings (E.USER's rows: late swaps included, hand copies too), on their real points; absent when the file
    has none of ours."""
    out, red = [], []
    for f in sorted(glob.glob(os.path.join(builds_dir or E.BUILDS, "dk_bank_*.json"))):
        try:
            b = json.load(open(f))
        except (OSError, ValueError):
            continue
        if (b.get("day") or "") < SMALLRULES_FROM or (b.get("pick") or {}).get("smallFill") != "rules":
            continue
        key = "%s_%s" % (b.get("day"), b.get("draft_group"))
        small = set((((b.get("pick") or {}).get("small") or {}).get("contests") or {}).keys())
        pf = b.get("portfolios") or {}
        sf = os.path.join(shadow_dir or E.FILL_SHADOW, key + ".json")
        try:
            sd = json.load(open(sf)) if os.path.exists(sf) else {}
        except (OSError, ValueError):
            sd = {}
        nr = (sd.get("ids") or {}).get("fill_shadow_small_norules")
        graded = [c for c in sorted(small | set(nr or {})) if pf.get(c) and os.path.exists(os.path.join(standings_dir or E.STANDINGS, "contest-standings-%s.csv" % c))]
        if graded and nr is None:
            red.append("- **RED** no-rules shadow (fill_shadow_small_norules) missing for %s (standings in for %d small contest%s)" % (key, len(graded), "" if len(graded) == 1 else "s"))
        rec = E.read(os.path.join(E.DK, key + ".csv")) if os.path.exists(os.path.join(E.DK, key + ".csv")) else []
        if nr is None or not rec:
            continue
        for cid in graded:
            meta = (sd.get("contests") or {}).get(cid) or {}
            entries, players = E.standings(os.path.join(standings_dir or E.STANDINGS, "contest-standings-%s.csv" % cid))
            if not entries:
                continue
            pts, field = E.night_points(rec, players), sorted((e["points"] for e in entries), reverse=True)
            n, pay = len(field), E.pay_table(meta.get("payouts"))
            hand = set(((b.get("hand_entries") or {}).get(cid) or {}).get("idx") or [])
            arms = {"entered": [b["pool"][i] for i in pf.get(cid) or [] if i not in hand], "norules": nr.get(cid) or []}
            ours = [e["points"] for e in entries if (e.get("name") or "").lower().startswith(E.USER)]
            for who, Ls in list(arms.items()) + ([("as_entered", ours)] if ours else []):
                if not Ls:
                    continue
                sc = Ls if who == "as_entered" else [sum(pts.get(str(i)) or 0 for i in L) for L in Ls]
                ps = [E.placed(s, field) for s in sc]
                out.append({"date": b["day"], "draft_group": str(b.get("draft_group")), "contest_id": cid, "contest": meta.get("name"),
                            "entries": n, "who": who, "lineups": len(Ls), "finish_sum": sum((p - 1) / max(1, n - 1) for p in ps),
                            "dollars": sum(E.split_prize(s, field, pay) for s in sc)})
    return out, red


def small_rules_lines(rows=None, red=None, hand_ids=None, builds_dir=None, shadow_dir=None, standings_dir=None):
    if rows is None:
        rows, red = small_rules_rows(builds_dir, shadow_dir, standings_dir)
    hand = E.hand_copy_ids() if hand_ids is None else hand_ids
    by = defaultdict(dict)
    for r in rows:
        if str(r["contest_id"]) not in hand:
            by[(r["date"], str(r["contest_id"]))][r["who"]] = r
    cs = [(k, a) for k, a in sorted(by.items()) if "entered" in a and "norules" in a]
    fin = lambda r: float(r["finish_sum"]) / max(1, int(r["lineups"]))
    out = ["## Small-field rules vs no rules: reopen counter (from %s; Jon's decision, versions.csv fill-2026-12-12-small-rules)" % SMALLRULES_FROM, "",
           "The small group fills under the small-field rules (no $8K+ player under 25%% owned, at most one under 10%%, under $300 left, "
           "two or more 10-20%% owned; cutoffs measured on real ownership, applied to projected), best first by projection order; the "
           "control is the same fill without the rules, re-run nightly as fill_shadow_small_norules. Per graded small contest: mean "
           "finish pct (rank - 1) / (n - 1), lineup-weighted, lower is better; won $ (ties split). Review at %d small contests: rules-on "
           "worse on finish in %d+ of them reopens the rules. Hand copies out." % (SMALLRULES_REVIEW, SMALLRULES_REOPEN), ""]
    out += red or []
    if any("as_entered" in a for _, a in cs):
        out.append("Two grades (2026-12-12, the late swap audit): AS FILLED is the build's portfolio (the reopen counter's); AS ENTERED is our own "
                   "entries in the standings, late swaps included (hand copies too), against the same no-rules control.")
        out.append("")
    win = cs[:SMALLRULES_REVIEW]
    worse = sum(1 for _, a in win if fin(a["entered"]) > fin(a["norules"]))
    better = sum(1 for _, a in win if fin(a["entered"]) < fin(a["norules"]))
    dol = sum(float(a["entered"]["dollars"]) - float(a["norules"]["dollars"]) for _, a in win)
    out.append("- small contests %d of %d: rules-on worse on finish in %d, better in %d, level %d; won $ rules-on − no rules %+.2f%s" % (
        len(win), SMALLRULES_REVIEW, worse, better, len(win) - worse - better, dol,
        " (%d later contest%s outside the window)" % (len(cs) - len(win), "" if len(cs) - len(win) == 1 else "s") if len(cs) > len(win) else ""))
    if len(win) >= SMALLRULES_REVIEW:
        out.append("- **RED** REOPEN: rules-on worse than no rules on finish in %d of the first %d small contests" % (worse, SMALLRULES_REVIEW)
                   if worse >= SMALLRULES_REOPEN else "- REVIEW DUE: %d small contests graded; rules-on worse in %d (reopen at %d+)" % (len(win), worse, SMALLRULES_REOPEN))
    for (d, cid), a in cs:
        e, v = a["entered"], a["norules"]
        out.append("  - %s %s (%s): %s %d lineups, finish %.4f, $%.2f; no rules %d lineups, finish %.4f, $%.2f; %s" % (
            d, cid, e.get("contest") or "", "as filled" if "as_entered" in a else "entered", int(e["lineups"]), fin(e), float(e["dollars"]), int(v["lineups"]), fin(v), float(v["dollars"]),
            "WORSE" if fin(e) > fin(v) else "better" if fin(e) < fin(v) else "level"))
        if "as_entered" in a:
            x = a["as_entered"]
            out.append("    - as entered (standings, late swaps in) %d lineups, finish %.4f, $%.2f; %s than no rules" % (
                int(x["lineups"]), fin(x), float(x["dollars"]), "WORSE" if fin(x) > fin(v) else "better" if fin(x) < fin(v) else "level"))
    ae = [a for _, a in win if "as_entered" in a]
    if ae:
        out.append("- as entered (standings): worse than no rules on finish in %d of %d of these contests, better in %d; won $ as entered − no rules %+.2f" % (
            sum(1 for a in ae if fin(a["as_entered"]) > fin(a["norules"])), len(ae), sum(1 for a in ae if fin(a["as_entered"]) < fin(a["norules"])),
            sum(float(a["as_entered"]["dollars"]) - float(a["norules"]["dollars"]) for a in ae)))
    return out + [""]


# Tier A per night (2026-12-07, display only): each saved build's tier A from its idea board (lineups within the sim's own noise
# of the best, and from how many ideas)
def tier_a_lines(builds_dir=None, last=10):
    rows = {}
    for f in sorted(glob.glob(os.path.join(builds_dir or E.BUILDS, "dk_bank_*.json"))):
        try:
            b = json.load(open(f))
        except (OSError, ValueError):
            continue
        t = (b.get("idea_board") or {}).get("tierA")
        if t and b.get("day"):
            rows["%s_%s" % (b["day"], b.get("draft_group"))] = t
    if not rows:
        return []
    return ["## Tier A per night (display only)", "", "Lineups within the sim's own noise of the night's best (the cut's idea board), and from how many ideas.", ""] + [
        "- %s: %d lineup%s from %d idea%s" % (k, t.get("n", 0), "" if t.get("n") == 1 else "s", t.get("ideas", 0), "" if t.get("ideas") == 1 else "s")
        for k, t in sorted(rows.items())[-last:]] + [""]


# Teammate zero-sum (F8, 2026-12-04; battle-royale-research f8_teammate_zs_2026-12-04.md): the sim's TEAM_ZS (lambda 0.12)
# against PREVIOUS (teamZS off). Each build's cut and fill replayed both ways on the bank as cut, same seeds
# (dk_fill_shadow.js fill_shadow_zs / fill_shadow_nozs); per night, live minus PREVIOUS in dollars over its graded contests.
F8_FROM, F8_REVIEW = "2026-12-04", 10


def f8_shadow_lines(rows=None, builds_dir=None, shadow_dir=None, standings_dir=None):
    import dk_cards as C
    rows = (E.read(E.FILL_SHADOW_EVAL) if os.path.exists(E.FILL_SHADOW_EVAL) else []) if rows is None else rows
    red = []
    for f in sorted(glob.glob(os.path.join(builds_dir or E.BUILDS, "dk_bank_*.json"))):
        try:
            b = json.load(open(f))
        except (OSError, ValueError):
            continue
        if (b.get("day") or "") < F8_FROM or not b.get("cut"):
            continue
        key = "%s_%s" % (b.get("day"), b.get("draft_group"))
        graded = [c for c, v in (b.get("portfolios") or {}).items() if v and os.path.exists(os.path.join(standings_dir or E.STANDINGS, "contest-standings-%s.csv" % c))]
        sf = os.path.join(shadow_dir or E.FILL_SHADOW, key + ".json")
        try:
            has = os.path.exists(sf) and bool(json.load(open(sf)).get("fill_shadow_nozs"))
        except (OSError, ValueError):
            has = False
        if graded and not has:
            red.append("- **RED** teammate zero-sum shadow (fill_shadow_nozs) missing for %s (standings in for %d contest%s)" % (key, len(graded), "" if len(graded) == 1 else "s"))
    by = defaultdict(lambda: defaultdict(dict))
    for r in rows:
        if r["date"] >= F8_FROM and r.get("who") in ("fill_shadow_zs", "fill_shadow_nozs") and r.get("type") != "other":     # the High Five and small group out (2026-12-07)
            by["%s_%s" % (r["date"], r["draft_group"])][r["contest_id"]][r["who"]] = r
    d, nights = [], []
    for k, cs in sorted(by.items()):
        full = [c for c in cs.values() if "fill_shadow_zs" in c and "fill_shadow_nozs" in c]
        if not full:
            continue
        nights.append(k)
        d.append(sum(num(c["fill_shadow_zs"]["dollars"]) - num(c["fill_shadow_nozs"]["dollars"]) for c in full))
    v = C.review_verdict(d, F8_REVIEW)
    out = ["## Teammate zero-sum in the sim vs PREVIOUS (from 2026-12-04; F8, the operator)", "",
           "Each build's cut and fill replayed on the bank as cut with the same seeds, the sim's teammate zero-sum on (live, "
           "lambda 0.12) and off (PREVIOUS); live minus PREVIOUS in dollars per night over its graded contests. Review at %d "
           "nights: back to teamZS off if PREVIOUS is ahead on 7+ of %d, or the mean is negative with its 2-SE range excluding 0."
           % (F8_REVIEW, F8_REVIEW), ""]
    out += red
    m, se, n = agg(d)
    out.append("- Nights: %d of %d%s" % (len(nights), F8_REVIEW, (" (" + ", ".join(nights) + ")") if nights else ""))
    if nights:
        out.append("- live − PREVIOUS: $ %s, PREVIOUS ahead %d" % (f_ms(m, se, n, signed=True), sum(1 for x in d if x < 0)))
        out.append("- Verdict (teammate zero-sum): %s" % ({"revert": "REVERT to teamZS off"}.get(v, v) or "not yet").upper())
    return out + [""]


# The over-trust gauge (2026-11-28, batch item 5): how far our entered lineups finish under what the sim expected of
# them at lock, against the field's lineups on the same slate. The sim's mean of a lineup is its projected points
# (fp_dk at lock, the night record), so the gauge is real minus projected, ours (the saved build's portfolios) and the
# field's (field_lineups.csv: every real lineup in the slate's standings), per night and rolling. The late-swap
# calibration (lateswap_calibration_2026-11-27.md) read -7.5 vs -1.4 at each night's first break.
def over_trust_rows():
    fl = defaultdict(list)
    path = os.path.join(E.DK, "field_lineups.csv")
    for r in (E.read(path) if os.path.exists(path) else []):
        ids = (r.get("lineup") or "").split()
        if len(ids) == 8 and "?" not in ids:
            fl[str(r["draft_group"])].append(ids)
    builds = {}
    for f in sorted(glob.glob(os.path.join(E.BUILDS, "dk_bank_*.json"))):
        b = json.load(open(f))
        g = str(b.get("draft_group"))
        if b.get("pool") and b.get("portfolios") and (g not in builds or (b.get("saved_at") or "") >= (builds[g].get("saved_at") or "")):
            builds[g] = b
    out = []
    for g, b in sorted(builds.items(), key=lambda kv: kv[1]["day"]):
        rec = E.read(os.path.join(E.DK, "%s_%s.csv" % (b["day"], g)))
        if not rec or not fl.get(g):
            continue
        P = {r["dk_id"]: num(r.get("fp_dk")) or 0.0 for r in rec}
        A = {r["dk_id"]: num(r.get("actual_dk")) for r in rec}
        if not any(v is not None for v in A.values()):
            continue
        gap = lambda L: sum(A.get(str(i)) or 0.0 for i in L) - sum(P.get(str(i), 0.0) for i in L)
        ours = [b["pool"][i] for ks in b["portfolios"].values() for i in ks]
        if not ours:
            continue
        o, f = S.mean(gap(L) for L in ours), S.mean(gap(L) for L in fl[g])
        out.append({"slate": "%s_%s" % (b["day"], g), "ours": o, "field": f, "d": o - f, "n": len(ours)})
    return out


def over_trust_lines(rows=None):
    rows = over_trust_rows() if rows is None else rows
    out = ["## Over-trust gauge (batch item 5, 2026-11-28)", "",
           "Our entered lineups' real points minus their projected points (the sim's mean at lock), against the field's real lineups "
           "on the same slate (field_lineups.csv). Negative = under what the sim expected. Cells: mean over nights ± SE (nights).", ""]
    if not rows:
        return out + ["No night with a saved build, a graded record and the field's lineups yet.", ""]
    for lab, part in (("last %d" % min(LAST, len(rows)), rows[-LAST:]), ("season %d" % len(rows), rows)):
        out.append("- %s: ours %s, field %s, ours − field %s" % (lab, f_ms(*agg([r["ours"] for r in part]), fmt="%.1f", signed=True),
                   f_ms(*agg([r["field"] for r in part]), fmt="%.1f", signed=True), f_ms(*agg([r["d"] for r in part]), fmt="%.1f", signed=True)))
    r = rows[-1]
    out.append("- last night (%s, %d entries): ours %+.1f, field %+.1f" % (r["slate"], r["n"], r["ours"], r["field"]))
    return out + [""]


def write(ls):
    with open(SCORECARD, "w", newline="\n") as f:
        f.write("\n".join(ls) + "\n")


def main(a=None):
    """Writes analysis/cbb/dk/results.json and scorecard.md rendered from it (scripts/dk_results.py, 2026-12-02)."""
    import dk_results
    doc = dk_results.build()
    dk_results.write(doc)
    print("\n".join(dk_results.render_md(doc)))
    import dk_contest_type as CT
    CT.report_tally("dk_scorecard (results.json, dk_cards, dk_scorecard):")
