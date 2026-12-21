"""The CBB Results page's cards (2026-12-03, the operator's redesign; process.md "Tracked items: one lifecycle").

Every tracked item is a card. A test card has a stage (BACKTEST / FORWARD TEST / ADOPTED / RETIRED; RETIRED cards are
removed, never drawn), its backtest verdict (n, result), its forward count (k of N), its decision (when, and the
pre-registered action) and one mark per night; a scoreboard card (a standing grade, not a test) has the same look and
no stage. Each card's one-line trend sentence is written by trend() from its marks, by the rules below, so no sentence
is typed by hand. The cards are written into results.json as "sections" (results_schema.md) and drawn by results.js.

  marks     one per night: "+" ahead, "-" behind, "0" a tie / no reading. A test's mark is its paired gain that night
            (positive = the change ahead). A scoreboard's mark is that night against the card's own season median (better
            than the median by more than the card's tolerance: "+", worse: "-").
  tag()     rule 5's tiers on a test's forward gains (process.md): PROVEN = ahead on most nights and mean > 2 x SE;
            DIRECTIONAL = ahead on 60%+ of nights and mean > 0 (the mechanism and cost checks are the write-up's, not
            computed here); NOISE = otherwise. Under 3 nights: no tag.
  trend()   the first rule that applies:
            1 DECISION DUE: a test whose forward count has reached its decision count.
            2 Trending worse / better: 8+ nights, and the share of "+" over the last 5 is 40+ points below / above the
              earlier nights'.
            3 Noisy: a test with 3+ forward nights tagged NOISE ("Noisy on all n nights, no signal.").
            4 A test: its backtest in a word (PROVEN: strong, DIRECTIONAL: directional, otherwise: weak; none: "No
              backtest") and its forward nights ("first k forward nights all ahead" / "all behind" / "ahead on a of k").
            5 A scoreboard: its "+" count, season and last 5 ("▲ on 12 of 21 nights, 3 of the last 5."). A scoreboard
              is a standing grade, not a test, so it carries no rule 5 tag.
  eras      ERAS below. A card grades within the current era; its era line compares with the prior era. A new era is
            declared by the coordinator or the operator (process.md), never by this code.

Public: aggregates only. The paid sources' numbers reach this file only as the mirror's aggregates."""
import datetime as dt
import glob
import json
import math
import os
import statistics as St
from collections import defaultdict

import dk_contest_type as CT
import dk_eval as E
import dk_scorecard as S

num = S.num
ERAS = [("Era 1", "2026-11-16", "2026-11-27", "no sources loaded"),
        ("Era 2", "2026-11-28", "2026-12-02", "Gajewski / RotoWire loaded"),
        ("Era 3", "2026-12-03", None, "F1+F2, ownership VA + game total, P+D field")]
TIERS = ("T1", "T2", "T3", "T4")
TIER_LABEL = {"T1": "T1 27+", "T2": "T2 21–26", "T3": "T3 8–20", "T4": "T4 <8"}
SOURCES = (("US", "ours"), ("GJ", "Gajewski"), ("RW", "RotoWire"))
MARK = {"+": "▲", "-": "▼", "0": "·"}


# ---- the rules -----------------------------------------------------------------------------------------------------
def era_of(date):
    for name, lo, hi, _ in ERAS:
        if date >= lo and (hi is None or date <= hi):
            return name
    return ERAS[0][0]


def current_era(today=None):
    return era_of(today or dt.date.today().isoformat())


def mean_se(xs):
    xs = [x for x in xs if x is not None]
    if not xs:
        return None, None, 0
    return St.mean(xs), (St.stdev(xs) / math.sqrt(len(xs)) if len(xs) > 1 else None), len(xs)


def tag(gains):
    """Rule 5's tier on per-night gains (positive = ahead)."""
    g = [x for x in gains if x is not None]
    if len(g) < 3:
        return None
    m, se, n = mean_se(g)
    ahead = sum(1 for x in g if x > 0)
    if ahead > n / 2 and se is not None and m > 2 * se:
        return "PROVEN"
    if ahead >= 0.6 * n and m > 0:
        return "DIRECTIONAL"
    return "NOISE"


def mark(gain, tol=0.0):
    if gain is None:
        return "0"
    return "+" if gain > tol else "-" if gain < -tol else "0"


def trend(card):
    """The card's one-line sentence (rules in the module docstring)."""
    ms = [m["m"] for m in card.get("marks", [])]
    fw, dec = card.get("forward"), card.get("decision") or {}
    d = decided(card) if card.get("id") in TO_SCOREBOARD else None
    if d:               # a closed test, now a scoreboard: its decision, then its marks as a scoreboard counts them
        return "%s %s; ▲ on %d of %d nights, %d of the last %d." % (d[1].capitalize(), d[0], sum(1 for x in ms if x == "+"), len(ms),
                                                                    sum(1 for x in ms[-5:] if x == "+"), min(5, len(ms)))
    if card.get("kind") == "test" and fw and dec.get("at") and fw["k"] >= dec["at"]:
        return "DECISION DUE: %d of %d in, ahead %d." % (fw["k"], dec["at"], fw.get("ahead", 0))
    if len(ms) >= 8:
        early, last = ms[:-5], ms[-5:]
        r = lambda xs: sum(1 for x in xs if x == "+") / len(xs)
        if r(last) <= r(early) - 0.4:
            return "Trending worse over the last 5 nights."
        if r(last) >= r(early) + 0.4:
            return "Trending better over the last 5 nights."
    t = card.get("tag")
    if card.get("kind") == "test" and t == "NOISE" and (fw or {}).get("k", 0) >= 3:
        return "Noisy on all %d nights, no signal." % fw["k"]
    if card.get("kind") == "test":
        bt = card.get("backtest")
        word = {"PROVEN": "strong", "DIRECTIONAL": "directional"}.get((bt or {}).get("tag"), "weak")
        head = ("Backtested %s on %d nights" % (word, bt["n"])) if bt and bt.get("n") else "No backtest"
        k, a = (fw or {}).get("k", 0), (fw or {}).get("ahead", 0)
        if not k:
            tail = "no forward nights yet."
        elif a == k:
            tail = "first %d forward night%s all ahead." % (k, "" if k == 1 else "s") if k > 1 else "first forward night ahead."
        elif a == 0:
            tail = "first %d forward night%s all behind." % (k, "" if k == 1 else "s") if k > 1 else "first forward night behind."
        else:
            tail = "ahead on %d of the first %d forward nights." % (a, k)
        return "%s; %s" % (head, tail)
    if not ms:
        return card.get("still") or "A standing table, no nightly mark."
    up, l5 = sum(1 for x in ms if x == "+"), sum(1 for x in ms[-5:] if x == "+")
    return "▲ on %d of %d nights, %d of the last %d." % (up, len(ms), l5, min(5, len(ms)))


def finish(card, today=None):
    """Adds tag, era lines and trend to a card built by one of the builders."""
    cur = current_era(today)
    if card.get("kind") == "test":
        fw = [m for m in card.get("marks", []) if m.get("phase") == "forward"]
        card["forward"] = {"k": len(fw), "ahead": sum(1 for m in fw if m["m"] == "+"), "of": (card.get("decision") or {}).get("at")}
        card["tag"] = tag([m.get("g") for m in fw]) if fw else None
        m_, se, k = mean_se([m.get("g") for m in fw])
        if k:
            card.setdefault("read", "Forward: gain %s over %d night%s (%s)." % (
                ("%+.3f" % m_) + ((" ± %.3f" % se) if se is not None else ""), k, "" if k == 1 else "s", card["tag"] or "too few nights to tag"))
        else:
            card.setdefault("read", "Forward: no graded nights yet.")
    else:
        card["tag"] = None
    for m in card.get("marks", []):
        m["era"] = era_of(m["date"])
    card["trend"] = trend(card)
    card["era"] = cur
    return card


# ---- data --------------------------------------------------------------------------------------------------------
def night_records():
    """{slate: rows} for every night record with box scores (analysis/cbb/dk/<date>_<group>.csv)."""
    out = {}
    for f in sorted(glob.glob(os.path.join(E.DK, "????-??-??_*.csv"))):
        k = os.path.basename(f)[:-4]
        rows = E.read(f)
        if any(num(r.get("min")) is not None for r in rows):
            out[k] = rows
    return out


def slate_date(k):
    return k[:10]


def by_era(marks, key="v"):
    """{era: [values]} of a card's marks."""
    out = defaultdict(list)
    for m in marks:
        if m.get(key) is not None:
            out[era_of(m["date"])].append(m[key])
    return out


def era_lines(marks, fmt, better, today=None, key="v"):
    """The headline in the current era and one comparison line to the prior era."""
    cur = current_era(today)
    names = [e[0] for e in ERAS]
    prior = names[names.index(cur) - 1] if names.index(cur) else None
    be = by_era(marks, key)

    def cell(e):
        m, se, n = mean_se(be.get(e, []))
        if not n:
            return None
        return "%s %s over %d night%s" % (e, (fmt % m) + ((" ± " + fmt.replace("+", "") % se) if se is not None else ""), n, "" if n == 1 else "s")
    head = cell(cur) or "%s: no graded nights yet" % cur
    comp = cell(prior) if prior else None
    return head, ("Prior era: " + comp + " (" + better + ")") if comp else None


def scoreboard_marks(rows, better="low", tol=0.0):
    """rows [{date, slate, v}] -> marks against the season median (better = "low" or "high")."""
    vs = [r["v"] for r in rows if r.get("v") is not None]
    med = St.median(vs) if vs else None
    out = []
    for r in rows:
        if r.get("v") is None or med is None:
            out.append(dict(r, m="0", g=None))
            continue
        g = (med - r["v"]) if better == "low" else (r["v"] - med)
        out.append(dict(r, m=mark(g, tol), g=g))
    return out


# ---- PROJECTIONS -------------------------------------------------------------------------------------------------
def graded_blend(doc):
    return [x for x in ((doc or {}).get("blend") or {}).get("slates", []) if x.get("status") == "graded"]


def proj_minutes_tier(doc, today=None):
    gs = [x for x in graded_blend(doc) if x.get("tiers")]
    rows = []
    for x in gs:
        T = x["tiers"]
        mine = [T[t]["min"].get("US") for t in ("T1", "T2", "T3") if t in T and T[t]["min"].get("US")]
        n = sum(z["n"] for z in mine)
        ours = sum(z["mae"] * z["n"] for z in mine) / n if n else None
        best = []
        for k in ("GJ", "RW"):
            zs = [T[t]["min"].get(k) for t in ("T1", "T2", "T3") if t in T and T[t]["min"].get(k)]
            nk = sum(z["n"] for z in zs)
            if nk:
                best.append(sum(z["mae"] * z["n"] for z in zs) / nk)
        g = (min(best) - ours) if best and ours is not None else None
        rows.append({"date": slate_date(x["slate"]), "slate": x["slate"], "v": ours, "g": g, "m": mark(g, 0.05)})
    table = tier_table(gs, "min", "%.2f")
    head, comp = era_lines(rows, "%.2f", "ours, T1–T3 minutes MAE", today)
    reads = tier_reads(gs, "min")
    return {"id": "proj-minutes-tier", "kind": "scoreboard", "title": "Minutes by tier, per source",
            "read": head, "era_line": comp, "marks": rows, "table": table, "tier_reads": reads,
            "mark_rule": "▲ ours' T1–T3 minutes MAE below the better source's that night (by 0.05+), ▼ above it.",
            "details": [["Tiers", "consensus projected minutes (median of ours and the sources): T1 27+, T2 21–26, T3 8–20, T4 <8"],
                        ["Rows", "each source on the players it lists; ours on the same slate's covered players, Out excluded"],
                        ["Status words", TIER_WORDS], ["Consistency", TIER_CONSIST], ["Tier reads", tier_status(reads, "%.2f")[1]],
                        ["Source", "battle-royale-research dk_blend.tier_grades (aggregates in the mirror's dk_cbb_source_grades.json)"]]}


# Per-tier reads (the owner via the hub, Results-tab review 2026-12-09): each tier's three sources (ours, Gajewski,
# RotoWire) ordered by their average miss over the graded nights on which all three were graded in that tier.
# Size, from the relative gap between neighbours in that order, (worse - better) / better: under 2% "level", under 5%
# "slightly", under 10% "clearly", 10% or more "much". Consistency, from the order's non-level pairs (e.g. "Gajewski
# better than us", "us better than RotoWire"): a night holds when every one of them holds that night. "consistent": it
# holds on 60%+ of the nights and on at least half of the last 6; else "emerging" when it holds on 4+ of the last 6;
# else "mixed". All three level: no order, no consistency word.
TIER_SIZE = ((0.02, "level"), (0.05, "slightly"), (0.10, "clearly"), (float("inf"), "much"))
TIER_CONSISTENT, TIER_LAST, TIER_LAST_HALF, TIER_EMERGING = 0.6, 6, 0.5, 4
TIER_WORDS = ("size from the relative gap between neighbours' average miss, (worse − better) / better: under 2% level, "
              "2–5% slightly, 5–10% clearly, 10%+ much; on the nights all three were graded in the tier")
TIER_CONSIST = ("a night holds when every non-level pair of the order holds that night; consistent: holds on 60%+ of the "
                "nights and at least half of the last 6; emerging: holds on 4+ of the last 6; else mixed")
SUBJ = {"US": "ours", "GJ": "Gajewski", "RW": "RotoWire"}
OBJ = {"US": "us", "GJ": "Gajewski", "RW": "RotoWire"}


def tier_size(better, worse):
    g = (worse - better) / better if better > 0 else (0.0 if worse == better else float("inf"))
    return next(w for lim, w in TIER_SIZE if g < lim)


def tier_read(nights):
    """nights: [{source: mae}] (all three present), oldest first -> {words, pairs, held, n, last_held, last_n, means}."""
    ks = [k for k, _ in SOURCES]
    means = {k: St.mean(n[k] for n in nights) for k in ks}
    a, b, c = sorted(ks, key=lambda k: means[k])
    w1, w2, w13 = tier_size(means[a], means[b]), tier_size(means[b], means[c]), tier_size(means[a], means[c])
    if w1 == "level" and w2 == "level":
        if w13 == "level":
            words, pairs = "all three level", []
        else:
            words, pairs = "all three close; %s %s better than %s" % (SUBJ[a], w13, OBJ[c]), [(a, c)]
    elif w1 == "level":
        words, pairs = "%s and %s level, both %s better than %s" % (SUBJ[a], OBJ[b], w2, OBJ[c]), [(a, c), (b, c)]
    elif w2 == "level":
        words, pairs = "%s %s better than %s and %s, who are level" % (SUBJ[a], w1, OBJ[b], OBJ[c]), [(a, b), (a, c)]
    else:
        words, pairs = "%s %s better than %s, both %s better than %s" % (SUBJ[a], w1, OBJ[b], w2, OBJ[c]), [(a, b), (a, c), (b, c)]
    hold = [all(n[x] < n[y] for x, y in pairs) for n in nights] if pairs else []
    last = hold[-TIER_LAST:]
    out = {"words": words, "pairs": pairs, "n": len(nights), "held": sum(hold), "last_n": len(last), "last_held": sum(last),
           "means": means}
    if pairs:
        share = sum(hold) / len(hold)
        if share >= TIER_CONSISTENT and sum(last) >= TIER_LAST_HALF * len(last):
            out["consistency"] = "consistent"
        elif sum(last) >= TIER_EMERGING:
            out["consistency"] = "emerging over the last %d nights" % TIER_LAST
        else:
            out["consistency"] = "mixed"
    return out


def tier_reads(gs, key):
    """[{tier, ...tier_read}] for each tier with 3+ nights graded for all three sources."""
    out = []
    for t in TIERS:
        ns = [{k: x["tiers"][t][key][k]["mae"] for k, _ in SOURCES} for x in gs
              if t in x["tiers"] and all(x["tiers"][t][key].get(k) for k, _ in SOURCES)]
        if len(ns) >= 3:
            out.append(dict(tier_read(ns), tier=t))
    return out


def tier_status(reads, fmt):
    """The plain Status line from the per-tier reads, and the Details line with the counts behind it."""
    if not reads:
        return "Too few nights with all three sources graded yet.", None
    name = lambda t: "Tier %s" % t[1:]
    st = " ".join("%s: %s%s." % (name(r["tier"]), r["words"], ("; " + r["consistency"]) if r.get("consistency") else "") for r in reads)
    det = "; ".join("%s: %s, holds on %d of %d nights, %d of the last %d (ours %s, Gajewski %s, RotoWire %s)" % (
        name(r["tier"]), r.get("consistency") or "no order", r["held"], r["n"], r["last_held"], r["last_n"],
        *(fmt % r["means"][k] for k, _ in SOURCES)) if r["pairs"] else "%s: all three level over %d nights (ours %s, Gajewski %s, RotoWire %s)" % (
        name(r["tier"]), r["n"], *(fmt % r["means"][k] for k, _ in SOURCES)) for r in reads)
    return "Lower miss is better. " + st, det


def tier_table(gs, key, fmt, last=None):
    gs = gs[-last:] if last else gs
    cur = current_era()
    cols = ["Tier"] + [lab for _, lab in SOURCES] + ["slates"]
    rows = []
    for t in TIERS:
        cells = []
        for k, _ in SOURCES:
            v = [x["tiers"][t][key][k]["mae"] for x in gs if t in x["tiers"] and x["tiers"][t][key].get(k)]
            cells.append((fmt % St.mean(v)) if v else "–")
        rows.append([TIER_LABEL[t]] + cells + [str(sum(1 for x in gs if t in x["tiers"]))])
    return {"columns": cols, "rows": rows, "note": "MAE, mean over %s graded source slates%s." % (
        len(gs), " (the last %d)" % last if last else "") if gs else None}


def proj_ppm(doc, today=None):
    gs = [x for x in graded_blend(doc) if x.get("tiers")]
    rows = []
    for x in gs:
        T = x["tiers"]

        def pooled(k):
            zs = [T[t]["ppm"].get(k) for t in ("T1", "T2", "T3") if t in T and T[t]["ppm"].get(k)]
            n = sum(z["n"] for z in zs)
            return sum(z["mae"] * z["n"] for z in zs) / n if n else None
        ours = pooled("US")
        best = [v for v in (pooled("GJ"), pooled("RW")) if v is not None]
        g = (min(best) - ours) if best and ours is not None else None
        rows.append({"date": slate_date(x["slate"]), "slate": x["slate"], "v": ours, "g": g, "m": mark(g, 0.005)})
    head, comp = era_lines(rows, "%.3f", "ours, T1–T3 DK points-per-minute MAE", today)
    reads = tier_reads(gs, "ppm")
    return {"id": "proj-ppm", "kind": "scoreboard", "title": "Points per minute, rolling, per source",
            "read": head, "era_line": comp, "marks": rows, "table": tier_table(gs, "ppm", "%.3f", last=5), "tier_reads": reads,
            "mark_rule": "▲ ours' T1–T3 ppm MAE below the better source's that night (by 0.005+), ▼ above it.",
            "details": [["Rows", "players with 10+ actual minutes and that projection above 0 minutes"],
                        ["Rolling", "the table is the last 5 graded source slates; the status's per-tier read is every graded night"],
                        ["Status words", TIER_WORDS], ["Consistency", TIER_CONSIST], ["Tier reads", tier_status(reads, "%.3f")[1]],
                        ["Source", "battle-royale-research dk_blend.tier_grades"]]}


def proj_component(doc, today=None):
    """Median blend vs component blend (the hub for Jon, 2026-12-08; shadow only, nothing live): the live median blend (a)
    against the mechanical component blend (f) of battle-royale-research dk_component (prereg
    analysis/cbb/dk/component_blend_prereg_2026-12-08.md there): DK points MAE on T1-T3 per graded source slate.
    Re-read at 10 forward slates from 2026-12-08; if (f) is ever PROVEN ahead forward, it goes to the hub for Jon."""
    C = (doc or {}).get("component") or {}
    xs = [x for x in C.get("slates", []) if x.get("mae_blend") is not None and x.get("mae_comp") is not None]
    rows = []
    for x in xs:
        g = x["mae_blend"] - x["mae_comp"]
        rows.append({"date": slate_date(x["slate"]), "slate": x["slate"], "v": x["mae_comp"], "g": g, "m": mark(g, 0.02),
                     "forward": bool(x.get("forward"))})
    fw = [r["g"] for r in rows if r["forward"]]
    back = [r["g"] for r in rows if not r["forward"]]
    at = C.get("reread_at") or 10

    def line(g, what):
        m, se, n = mean_se(g)
        if not n:
            return None
        return "%s: median − component points MAE %+.3f%s (▲ component better), ahead on %d of %d" % (
            what, m, (" ± %.3f" % se) if se is not None else "", sum(1 for v in g if v > 0), n)
    head = (line(fw, "Forward") + (" (%s); re-read at %d" % (tag(fw) or "too few", at))) if fw else \
        "Forward from %s: no graded slates yet; re-read at %d" % (C.get("forward_from") or "2026-12-08", at)
    W = C.get("weights") or {}
    table = None
    if W:
        table = {"columns": ["Tier", "minutes weights (ours / Gajewski / RotoWire)", "PPM weights (ours / Gajewski / RotoWire)"],
                 "rows": [[TIER_LABEL[t]] + [" / ".join("%.2f" % W[t][x].get(k, 0) for k, _ in SOURCES) for x in ("min", "ppm")]
                          for t in TIERS if t in W],
                 "note": "(f)'s current weights: 1 / MAE over the graded source slates so far, normalised."}
    return {"id": "proj-component", "kind": "scoreboard", "title": "Median blend vs component blend",
            "read": head, "era_line": line(back, "Backfill 2026-11-27 to 2026-12-07 (prereg replay, context only)"),
            "marks": rows, "table": table, "reread_at": at, "forward_from": C.get("forward_from") or "2026-12-08",
            "mark_rule": "▲ the component blend's T1–T3 DK points MAE below the median blend's that night (by 0.02+), ▼ above it.",
            "details": [["Median blend", "the live projection: median of ours / Gajewski / RotoWire DK points"],
                        ["Component blend", "per tier, each source's minutes and points per minute weighted by 1 / its MAE over "
                                            "earlier graded slates (equal until 3 slates), team minutes rescaled to 200, "
                                            "points = minutes × PPM; in/out splits keep the live value"],
                        ["Status", "shadow only, tracking; nothing live changes from this card"],
                        ["Source", "battle-royale-research dk_component (aggregates in the mirror's dk_cbb_source_grades.json component)"]]}


# The lock card's three measures (by source, from battle-royale-research dk_blend.lock_status): (key, denominator,
# numerator, plain name, short name). The third (2026-12-09, the owner via the hub): projected under 8, not Out / 0, played 15+.
LOCK_MEASURES = (("st", "starters", "missed", "Starters (27+ min) who played under 8", "starters"),
                 ("out", "outs", "played", "Outs/0-minute players who played 10+", "outs"),
                 ("low", "low", "low_played", "Players projected under 8 minutes who played 15+", "under 8"))
LOCK_TIE = ("each measure that night (ours and at least one source with 10+ players in it; a source with fewer is left out "
            "of that measure) is a win when ours is strictly the "
            "lowest rate, a loss when any source's rate is below ours, and neither when ours ties for the lowest; ▲ more wins "
            "than losses, ▼ more losses than wins, · equal (or nothing measured)")


LOCK_MIN_N = 10      # a nightly mark reads a source's rate on a measure only with 10+ players in it (one player is 0% or 33%)


def lock_rates(L, min_n=1):
    """{measure: {source: rate % or None}} from one slate's (or the summed) lock counts; None under min_n players."""
    return {m: {k: (100.0 * L[k][b] / L[k][a]) if k in L and (L[k].get(a) or 0) >= min_n else None for k, _ in SOURCES}
            for m, a, b, _, _ in LOCK_MEASURES}


def lock_mark(R):
    """The night's mark against the sources (LOCK_TIE) and its (wins, losses)."""
    win = loss = 0
    for m in R:
        us, oth = R[m]["US"], [v for k, v in R[m].items() if k != "US" and v is not None]
        if us is None or not oth:
            continue
        loss += any(v < us - 1e-9 for v in oth)
        win += all(us < v - 1e-9 for v in oth)
    return ("+" if win > loss else "-" if loss > win else "0"), win, loss


def lock_by_source(doc, last=None):
    """Starters and outs at lock, side by side per source (the hub for Jon, 2026-12-08; tracking only): from the graded
    source slates' lock aggregates (battle-royale-research dk_blend.lock_status; counts only). (i) projected 27+ minutes,
    played under 8; (ii) Out or 0 minutes, played 10+; (iii) under 8, not Out / 0, played 15+. ★ = the lowest rate that
    night (ties share it; 2+ sources measured)."""
    gs = [x for x in graded_blend(doc) if x.get("lock")]
    gs = gs[-last:] if last else gs

    def cells(L, a, b):
        rates = {k: L[k][b] / L[k][a] for k, _ in SOURCES if k in L and L[k].get(a)}
        best = min(rates.values()) if len(rates) >= 2 else None
        return ["%d/%d (%.0f%%)%s" % (L[k][b], L[k][a], 100 * rates[k], " ★" if best is not None and rates[k] <= best + 1e-12 else "")
                if k in rates else "–" for k, _ in SOURCES]
    rows = [[x["slate"]] + [c for _, a, b, _, _ in LOCK_MEASURES for c in cells(x["lock"], a, b)] for x in gs]
    fields = [f for _, a, b, _, _ in LOCK_MEASURES for f in (a, b)]
    tot = {k: {f: sum(x["lock"].get(k, {}).get(f, 0) for x in gs) for f in fields} for k, _ in SOURCES}
    if gs:
        rows.append(["all %d" % len(gs)] + [c for _, a, b, _, _ in LOCK_MEASURES for c in cells(tot, a, b)])
    same = {}
    for x in gs:
        L = x.get("lock_same") or {}
        for f in ("n", "played"):
            same[f] = same.get(f, 0) + L.get(f, 0)
        for k, _ in SOURCES:
            for f, v in (L.get(k) or {}).items():
                same.setdefault(k, {}).setdefault(f, 0)
                same[k][f] += v
    cols = ["Night"] + ["%s: %s" % (lab, h) for _, _, _, _, h in LOCK_MEASURES for _, lab in SOURCES]
    return {"columns": cols, "rows": rows, "totals": tot, "same": same if same.get("n") else None,
            "same_slates": sum(1 for x in gs if x.get("lock_same")),
            "marks": [dict(zip(("m", "wins", "losses"), lock_mark(lock_rates(x["lock"], LOCK_MIN_N))), date=slate_date(x["slate"]),
                           slate=x["slate"], rates=lock_rates(x["lock"], LOCK_MIN_N), g=None) for x in gs],
            "note": ("count/players (rate) per source and measure; ★ lowest rate that night. Each source on the players it lists, "
                     "ours on every lock player; games final in the box cache. %d graded source slates." % len(gs)) if gs else None}


def proj_lock_status(recs, today=None, doc=None):
    """Starters and outs at lock, graded against Gajewski and RotoWire (the owner via the hub, Results-tab review 2026-12-09):
    one mark a graded source slate (LOCK_TIE); the status from the summed counts. The night records' own reading (our
    starters under 8 and our Outs who played, every night since 11-16) stays behind the tap as before."""
    rows = []
    for k, rs in sorted(recs.items()):
        outs = [r for r in rs if r.get("status") == "Out"]
        false_out = sum(1 for r in outs if (num(r.get("min")) or 0) > 0)
        st = [r for r in rs if r.get("status") != "Out" and (num(r.get("min_proj")) or 0) >= 27]
        miss = sum(1 for r in st if (num(r.get("min")) or 0) < 8)
        rate = miss / len(st) if st else None
        rows.append({"date": slate_date(k), "slate": k, "v": (100 * rate) if rate is not None else None,
                     "outs": len(outs), "false_out": false_out, "starters": len(st), "missed": miss})
    head, comp = era_lines(rows, "%.1f%%", "projected starters (27+ min) who played under 8, night records", today)
    sub = "Night records, every graded night: outs at lock that played %d of %d; starters under 8 minutes %d of %d." % (
        sum(r["false_out"] for r in rows), sum(r["outs"] for r in rows), sum(r["missed"] for r in rows), sum(r["starters"] for r in rows)) if rows else None
    tb = lock_by_source(doc)
    return {"id": "proj-lock", "kind": "scoreboard", "title": "Starters and outs at lock, by source",
            "read": head, "era_line": comp, "sub": sub, "marks": tb["marks"], "lock_totals": tb["totals"], "lock_same": tb["same"],
            "lock_same_slates": tb["same_slates"],
            "table": {k: tb[k] for k in ("columns", "rows", "note")} if tb["note"] else None,
            "mark_rule": LOCK_TIE,
            "details": [["Starters", "projected 27+ minutes (ours: and not Out); missed = under 8 actual minutes"],
                        ["Outs", "ours: Out in the lock file or 0 projected minutes; Gajewski / RotoWire: 0 minutes in their file; "
                                 "played = 10+ actual minutes. A player missing from a source's file is not counted for it"],
                        ["Under 8", "projected under 8 minutes and not Out / 0; played = 15+ actual minutes"],
                        ["Same players", "every player any source had Out or at 0 minutes, each source scored on all of them; "
                                         "a source that doesn't list him is 'not listed', not 0"],
                        ["Ours' Out", "the lock file (battle-royale-research data/dk/cbb/<slate>_proj.json, written by scripts/cbb_nightly.py "
                                      "before the first tip): Out when DraftKings tags him OUT or Doubtful, Underdog tags him out, or the "
                                      "outs file lists him Out / Doubtful. The DK page's X (not in my pool, manual or by default) and its "
                                      "Mark out change only the page and never reach that file, so no X is counted as Out"],
                        ["Gajewski", "the page's own Out rule on review slates (Out if all three have 0 or Gajewski has 0) leans on "
                                     "Gajewski, so it is not an independent call; the graded ours here is the lock file's, built without "
                                     "the source files, so it does not lean on Gajewski"],
                        ["Marks", LOCK_TIE],
                        ["Source", "battle-royale-research dk_blend.lock_status and lock_same (aggregates in the mirror's "
                                   "dk_cbb_source_grades.json); the night records for the night-record line"]]}


def proj_team_totals(recs, today=None):
    rows = []
    for k, rs in sorted(recs.items()):
        t = defaultdict(lambda: {"pts": 0.0, "dk": 0.0, "proj": 0.0, "spread": None, "ou": None})
        for r in rs:
            x = t[r.get("team")]
            x["pts"] += num(r.get("pts")) or 0.0
            x["dk"] += num(r.get("actual_dk")) or 0.0
            if r.get("status") != "Out":
                x["proj"] += num(r.get("fp_dk")) or 0.0
            if num(r.get("spread")) is not None and num(r.get("ou")) is not None:
                x["spread"], x["ou"] = num(r["spread"]), num(r["ou"])
        tl = [x for x in t.values() if x["ou"] is not None and x["pts"] > 0]
        if not tl:
            continue
        imp = [(x["ou"] / 2 - x["spread"] / 2, x["pts"]) for x in tl]
        rows.append({"date": slate_date(k), "slate": k, "v": St.mean(abs(a - b) for a, b in imp),
                     "bias": St.mean(b - a for a, b in imp), "teams": len(tl),
                     "dk_mae": St.mean(abs(x["proj"] - x["dk"]) for x in tl)})
    rows = scoreboard_marks(rows, "low", 0.25)
    head, comp = era_lines(rows, "%.1f", "Vegas implied team total vs actual points, MAE", today)
    b, se, n = mean_se([r["bias"] for r in rows])
    d, dse, _ = mean_se([r["dk_mae"] for r in rows])
    sub = ("Season: bias (actual − implied) %+.1f ± %.1f points over %d nights; our team DK points vs actual, MAE %.1f ± %.1f."
           % (b, se or 0, n, d, dse or 0)) if n else None
    # hidden: off the Results tab's Projections board (the hub for Jon, 2026-12-08); still computed and stored here to explain a bad night
    return {"id": "proj-team-totals", "kind": "scoreboard", "title": "Team totals vs Vegas", "hidden": True,
            "read": head, "era_line": comp, "sub": sub, "marks": rows,
            "mark_rule": "▲ that night's Vegas MAE below the season median (by 0.25), ▼ above: how readable the lines were.",
            "details": [["Implied total", "over/under / 2 − spread / 2, from the lines saved in the night record at lock"],
                        ["Actual", "the sum of the team's players' box-score points"],
                        ["Ours", "the sum of our lock DK points (Out = 0) against the team's actual DK points"],
                        ["Source", "the night records (analysis/cbb/dk/<date>_<group>.csv)"]]}


F1F2_TO = "2026-12-15"   # its separate review ends here: the source rules' tracking replaces it (Jon, 2026-12-15); the projection stays


def f1f2_card(recs, today=None):
    rows = []
    for k, rs in sorted(recs.items()):
        if not "2026-12-03" <= slate_date(k) < F1F2_TO:
            continue
        xs = [r for r in rs if r.get("status") != "Out" and num(r.get("old_fp")) is not None and num(r.get("fp_dk")) is not None
              and num(r.get("actual_dk")) is not None and (num(r.get("min_proj")) or 0) >= 8]
        if not xs:
            continue
        g = St.mean(abs(num(r["old_fp"]) - num(r["actual_dk"])) for r in xs) - St.mean(abs(num(r["fp_dk"]) - num(r["actual_dk"])) for r in xs)
        rows.append({"date": slate_date(k), "slate": k, "g": g, "m": mark(g), "phase": "forward", "v": g})
    return {"id": "f1f2", "kind": "test", "stage": "ADOPTED", "title": "F1+F2: bench refit before the team fit",
            "since": "2026-12-03", "marks": rows,
            "backtest": {"n": 6, "tag": "DIRECTIONAL", "ref": "battle-royale-research f9de02f6 (f1f2_gate_2026-12-03.md)",
                         "result": "T1–T3 blend points MAE gain +0.030 ± 0.019 per player (ahead 4 of 6, DIRECTIONAL); "
                                   "+0.060 ± 0.027 points-weighted (5 of 6, PROVEN). PASS."},
            "decision": {"at": 7, "action": "Keep if ahead on most of the first 7 forward nights; revert to PREVIOUS "
                                            "(min_old / old_fp, logged nightly) if behind on most."},
            "mark_rule": "▲ PREVIOUS (old_fp) − LIVE (fp_dk) DK points MAE > 0 on T1–T3 (our 8+ minutes, not Out).",
            "details": [["Version", "proj-2026-12-03-f1f2 (versions.csv)"], ["PREVIOUS", "old_fp / min_old in the night record"],
                        ["Source", "the night records"],
                        ["Ended", "marked to 2026-12-14; from 2026-12-15 the source rules' tracking replaces this review (the projection stays)"]]}


def blend_card(doc, loaded=None, today=None):
    loaded = S.blend_loaded() if loaded is None else loaded
    rows = []
    for x in graded_blend(doc):
        if not loaded.get(x["slate"]) or x["slate"] < S.STR_COUNTED_FROM:
            continue
        a = x.get("all") or {}
        if a.get("mae_us") is None:
            continue
        g = a["mae_us"] - a["mae_blend"]
        rows.append({"date": slate_date(x["slate"]), "slate": x["slate"], "g": g, "m": mark(g), "phase": "forward", "v": g})
    return {"id": "blend", "kind": "test", "stage": "ADOPTED", "title": "Source blend: median of ours / Gajewski / RotoWire",
            "since": "2026-11-28", "marks": rows,
            "backtest": {"n": 10, "tag": "PROVEN", "ref": "versions.csv blend-2026-12-07-review-adopted (br_rankings cbdb1f8)",
                         "result": "7-slate review read at 10 counted slates: ours − blend points MAE +0.214 ± 0.098, blend ahead on 8 of 10 "
                                   "(PROVEN). Strengths candidates vs the blend: MEAN_PPM +0.058 ± 0.030 (8 of 10, DIRECTIONAL), "
                                   "MEDIAN_PPM +0.053 ± 0.034 (6 of 10, DIRECTIONAL), S1 +0.031 ± 0.038 (6 of 10, NOISE): none clears "
                                   "rule 5, the live blend stays and the candidates are retired."},
            "decision": {"at": 7, "action": "Monitoring (ADOPTED 2026-12-08, Jon override of the 12-07 freeze): flag for review if the "
                                            "blend is behind ours on most of the last 7 counted slates; revert to ours only by the operator."},
            "mark_rule": "▲ ours − blend DK points MAE > 0 on the covered players (a counted slate: files loaded on the page).",
            "details": [["Version", "proj-2026-11-28-blend, ADOPTED 2026-12-08 (proj-2026-12-08-blend-adopted; Jon override of the 12-07 freeze)"],
                        ["Counted", "slates whose saved build had the files loaded, from %s" % S.STR_COUNTED_FROM],
                        ["Source", "battle-royale-research dk_blend.run (the mirror's dk_cbb_source_grades.json)"]]}


# ---- OWNERSHIP ---------------------------------------------------------------------------------------------------
def own_rows():
    """[{date, group, contest_id, type, p, a, n}] over contests of 100+ entries."""
    names = {r["contest_id"]: (r.get("contest"), num(r.get("entries")), r.get("fee")) for r in E.read(E.EVAL)}
    out = []
    for r in E.own_grade_rows():
        if r["n"] < 100:
            continue
        nm, size, fee = names.get(r["contest_id"], (None, None, None))
        # cls: the contest's class under today's rules (CT.CLASSES_FROM on every night), for the sim-input target
        cls = CT.contest_type(nm, size or r["n"], date=max(r.get("date") or "", CT.CLASSES_FROM), fee=fee, contest_id=r["contest_id"])
        out.append(dict(r, type=CT.contest_type(nm, size or r["n"], date=r.get("date"), fee=fee, contest_id=r["contest_id"]), cls=cls, contest=nm))
    return out


# The sim's field-ownership target by field class (dk.html OWN_GAMMA, T3 live 2026-12-08): the flagship field (the Pull Up
# Jumper, and the small group, fielded as a flagship) draws toward ownTarget(own, gamma); the mains toward the shown own.
# gamma 1.25 on nights before OWN_GAMMA_FROM (T3 as of 12-07: the field file's own), 1.05 from it (T3 redefined, 2026-12-10:
# the shown own, i.e. the 12-10 stack capped at 80; dk.html OWN_GAMMA / OWN_GAMMA_PREV, pujNewLive).
OWN_GAMMA = {"flagship": 1.05}
OWN_GAMMA_PREV = {"flagship": 1.25}
OWN_GAMMA_FROM = "2026-12-10"
OWN_GAMMA_STEP = {"from": "2026-12-22", "flagship": 1.10}      # dk.html OWN_GAMMA_STEP (Jon, 2026-12-21): 1.05 -> 1.10 from the 12-22 slate


def own_gamma(cls, date):
    """The flagship-class gamma the page drew toward on that night (None for a class with no gamma)."""
    if (date or "") >= OWN_GAMMA_STEP["from"] and cls in OWN_GAMMA_STEP and cls in OWN_GAMMA:
        return OWN_GAMMA_STEP[cls]
    return (OWN_GAMMA if (date or "") >= OWN_GAMMA_FROM else OWN_GAMMA_PREV).get(cls)
MAIN_NAMES = ("and-one", "quarter jukebox", "dime time", "high five")


def own_target(base, g):
    """Mirrors dk.html ownTarget(base, g) exactly (read-only there): base ^ g scaled to 800; a player over 100 is set to
    100 and the rest rescaled, until none is over (100 passes at most)."""
    x = {k: (float(v) ** g if (v or 0) > 0 else 0.0) for k, v in (base or {}).items()}
    cap, out = set(), {}
    for _ in range(100):
        free = sum(v for k, v in x.items() if k not in cap)
        nc = len(cap)
        s = (800 - 100 * nc) / free if free > 0 else 0
        out = {k: (100 if k in cap else v * s) for k, v in x.items()}
        over = [k for k, v in out.items() if v > 100 + 1e-9]
        cap |= set(over)
        if not over:
            break
    return out


def field_class(r):
    """The contest's field class as dk.html fieldClass reads it: main by name (And-One, Quarter Jukebox, Dime Time, the
    High Five), the Pull Up Jumper flagship; otherwise its class, the small group fielded as a flagship."""
    nm = (r.get("contest") or "").lower()
    if "pull up jumper" in nm:
        return "flagship"
    if any(x in nm for x in MAIN_NAMES):
        return "main"
    return "main" if top8_class(r) == "main" else "flagship"


def top8_class(r):
    c = r.get("cls") or r.get("type")
    return "small" if c == "qualifier" else c


def own_by_contest(rows):
    by = defaultdict(list)
    for r in rows:
        by[(r["date"], str(r["draft_group"]), r["contest_id"])].append(r)
    return by


def chalk_mae(rs):
    band = [r for r in rs if max(r["a"], r["p"]) >= E.CHALK_OWN]
    return St.mean(abs(r["a"] - r["p"]) for r in band) if band else None


def own_scoreboards(rows, misses=None, today=None):
    by = own_by_contest(rows)
    per = defaultdict(lambda: {"chalk": [], "top8": [], "top3": []})
    top8_sim = defaultdict(lambda: defaultdict(list))      # {class: {slate: [signed per contest]}}
    for (d, g, c), rs in by.items():
        k = "%s_%s" % (d, g)
        cm = chalk_mae(rs)
        if cm is not None:
            per[k]["chalk"].append(cm)
        sa = sorted(rs, key=lambda r: -r["a"])
        sp = sorted(rs, key=lambda r: -r["p"])
        per[k]["top8"].append(sum(r["a"] for r in sa[:8]) - sum(r["p"] for r in sp[:8]))
        g_ = own_gamma(field_class(rs[0]), d)
        tgt = own_target({r["dk_id"]: r["p"] for r in rs}, g_) if g_ else {r["dk_id"]: r["p"] for r in rs}
        top8_sim[top8_class(rs[0])][k].append(sum(r["a"] for r in sa[:8]) - sum(sorted(tgt.values(), reverse=True)[:8]))
        per[k]["top3"].append(len({r["dk_id"] for r in sa[:3]} & {r["dk_id"] for r in sp[:3]}) / 3)
    slates = sorted(per)

    def series(key, better, tol, scale=1.0):
        return scoreboard_marks([{"date": slate_date(k), "slate": k, "v": scale * St.mean(per[k][key]) if per[k][key] else None} for k in slates], better, tol)
    chalk = series("chalk", "low", 0.25)
    h, c = era_lines(chalk, "%.2f", "chalk-band MAE", today)
    # hidden: off the Results tab (the hub for Jon, 2026-12-08), display only; the chalk-band MAE is still computed and stored (the
    # VA + T ownership test is scored on it)
    cards = [{"id": "own-chalk", "kind": "scoreboard", "title": "Chalk miss", "hidden": True, "read": h, "era_line": c, "marks": chalk,
              "mark_rule": "▲ that night's chalk-band MAE below the season median (by 0.25), ▼ above.",
              "details": [["Band", "max(projected, actual) %d%%+, contests of 100+ entries, mean over the night's contests" % E.CHALK_OWN],
                          ["Source", "own_eval.csv (live projected ownership vs the standings)"]]}]
    cards.append(top8_card(per, top8_sim, slates, today))
    top3 = series("top3", "high", 0.02, 100.0)
    h, c = era_lines(top3, "%.0f%%", "of the real top 3 we had in our top 3", today)
    cards.append({"id": "own-top3", "kind": "scoreboard", "title": "Top-3 chalk hit rate", "read": h, "era_line": c, "marks": top3,
                  "mark_rule": "▲ the night's hit rate above the season median (by 2 points), ▼ below.",
                  "details": [["Measure", "per contest, how many of the 3 most-owned players were in our 3 most-projected, / 3"],
                              ["Source", "own_eval.csv"]]})
    cards.append(own_grid(rows, today))
    cards.append(own_by_type(rows, today))
    if misses:
        cards.append(own_miss_log(misses, max((r.get("date") or "" for r in rows), default=None)))
    return cards


TOP8_CLASSES = (("main", "Mains"), ("flagship", "Flagship"), ("small", "Small group"))


def top8_card(per, sim, slates, today=None):
    """Top-8 concentration graded on the sim's input (2026-12-08, the owner via the hub; display / tracking only): per
    contest, signed = the real top-8 ownership sum − the top-8 sum of the ownership target the field sim draws toward
    (the contest's field class), by class; a night is the mean over its contests of that class."""
    lines, rows, ms = {}, [], {}
    for c, lab in TOP8_CLASSES:
        ks = sorted(sim.get(c, {}))
        sg = {k: St.mean(sim[c][k]) for k in ks}
        ms[c] = scoreboard_marks([{"date": slate_date(k), "slate": k, "v": abs(sg[k]), "signed": sg[k]} for k in ks], "low", 1.0)
        if not ks:
            lines[c] = "%s: no graded nights" % lab
            rows.append([lab, "0", "–", "–", "–", ""])
            continue
        ms_, ma, up = St.mean(sg.values()), St.mean(abs(v) for v in sg.values()), sum(1 for v in sg.values() if v > 0)
        lines[c] = "%s: signed %+.1f, |miss| %.1f; we under-project concentration on %d of %d nights" % (lab, ms_, ma, up, len(ks))
        rows.append([lab, str(len(ks)), "%+.1f" % ms_, "%.1f" % ma, "%d of %d" % (up, len(ks)), "".join(MARK[m["m"]] for m in ms[c])])
    old = [abs(St.mean(per[k]["top8"])) for k in slates if per[k]["top8"]]
    olds = [St.mean(per[k]["top8"]) for k in slates if per[k]["top8"]]
    return {"id": "own-top8", "kind": "scoreboard", "title": "Top-8 concentration",
            "read": lines["main"] + ".", "marks": ms["main"],
            "sub": lines["flagship"] + ". " + lines["small"] + ". Positive = the real field chalkier than we fed the sim.",
            "mark_rule": "▲ the night's |top-8 miss| below its class's season median (by 1 point), ▼ above; the strip is the mains, "
                         "the table has every class's.",
            "table": {"columns": ["Class", "nights", "mean signed", "mean |miss|", "under-projected", "marks"], "rows": rows,
                      "note": "A night = the mean over that night's contests of the class; signed and |miss| are means over nights. "
                              "Under-projected = nights with mean signed > 0."},
            "details": [["Measure", "per contest, signed = the field's 8 most-owned players' real ownership sum − the 8 highest "
                                    "values of the ownership target the sim's field draws toward (the contest's field class); "
                                    "positive = the real field more concentrated than the sim's input"],
                        ["Classes", "today's rules (scripts/dk_contest_type.py, the 2026-12-07 classes) on every night: mains = "
                                    "And-One, Quarter Jukebox, Dime Time, the High Five, 800+ by size; flagship = the Pull Up "
                                    "Jumper, 100-799 by size; small = qualifiers / satellites, the Big Five, the Full Court Press, "
                                    "under 100 (contests of 100+ entries graded)"],
                        ["Target, mains", "gamma 1: the projected ownership as logged (own_eval.csv own_proj)"],
                        ["Target, flagship", "T3 (dk.html OWN_GAMMA / ownTarget): x = own ^ gamma, scaled so the "
                                             "players sum to 800; any player over 100 set to 100 and the rest rescaled to "
                                             "800 − 100 x capped, repeated until none is over. own = the contest's logged "
                                             "projected ownership. gamma 1.05 from 2026-12-10 (the page applies it to the shown "
                                             "ownership, the 12-10 stack capped at 80, so the logged own is its input); 1.25 "
                                             "before (the page applied it to the field file's own). T3 went live 2026-12-08: "
                                             "earlier nights ran gamma 1 and are graded against the 1.25 target as it would "
                                             "have been"],
                        ["Target, small group", "the flagship's (its gamma): dk.html profileAuto gives the small group the "
                                                "flagship profile and fieldClass serves it the flagship field, except a contest "
                                                "named And-One / Quarter Jukebox / Dime Time / High Five, which gets the main field"],
                        ["Old measure", "|real top-8 − projected top-8| (gamma 1, every contest, night mean): %s over %d nights; "
                                        "signed %+.1f (continuity with the card before 2026-12-08)"
                                        % (("%.1f" % St.mean(old)) if old else "–", len(old), St.mean(olds) if olds else 0.0)],
                        ["Source", "own_eval.csv, eval.csv (contest names)"]]}


def band(v):
    return "<5" if v < 5 else "5–20" if v < 20 else "20+"


def own_grid(rows, today=None):
    cur = current_era(today)
    use = [r for r in rows if era_of(r["date"]) == cur] or [r for r in rows if era_of(r["date"]) == "Era 2"]
    lab = era_of(use[0]["date"]) if use else cur
    cells = defaultdict(int)
    for r in use:
        cells[(band(r["p"]), band(r["a"]))] += 1
    B = ("<5", "5–20", "20+")
    rws = []
    for b in B:
        tot = sum(cells[(b, x)] for x in B)
        rws.append(["projected " + b] + ["%d (%.0f%%)" % (cells[(b, x)], 100 * cells[(b, x)] / tot) if tot else "–" for x in B] + [str(tot)])
    hit = sum(cells[(b, b)] for b in B) / max(1, sum(cells.values()))
    return {"id": "own-grid", "kind": "scoreboard", "title": "Ownership grid by PREDICTED band",
            "read": "%s: %.0f%% of player-contests land in their predicted band (%d player-contests)." % (lab, 100 * hit, sum(cells.values())),
            "marks": [], "table": {"columns": ["", "real <5", "real 5–20", "real 20+", "n"], "rows": rws,
                                   "note": "Row share = of the players we projected in that band; contests of 100+ entries."},
            "details": [["Source", "own_eval.csv"], ["Era", lab + (" (no graded nights in %s yet)" % cur if lab != cur else "")]]}


def own_by_type(rows, today=None):
    cur = current_era(today)
    out = []
    for t in ("main", "flagship", "qualifier"):
        for e in (cur, "Era 2", "Era 1"):
            rs = [r for r in rows if r["type"] == t and era_of(r["date"]) == e]
            by = own_by_contest(rs)
            ms = [chalk_mae(v) for v in by.values()]
            ms = [m for m in ms if m is not None]
            out.append([t, e, ("%.2f" % St.mean(ms)) if ms else "–", str(len(ms))])
    return {"id": "own-type", "kind": "scoreboard", "title": "Chalk miss by contest type",
            "read": "Chalk-band MAE per contest, by type and era.", "marks": [],
            "table": {"columns": ["Type", "Era", "Chalk MAE", "contests"], "rows": [r for r in out if r[3] != "0"]},
            "details": [["Types", "scripts/dk_contest_type.py (Dime Time counted as main)"], ["Source", "own_eval.csv, eval.csv"]]}


def own_miss_log(m, graded=None):
    """graded: the latest night with graded ownership here (own_eval.csv). The misses come from battle-royale-research
    dk_own_misslog, run in that repo's heavy runs (11, 14, 16, 22, 23 UTC) on this repo's own_eval.csv, so a night graded
    here shows in the card only after the next heavy run and the next build of results.json (item 8, 2026-12-09)."""
    rows = [[x.get("name") or "–", x.get("team") or "–", "%+.1f" % x["miss"] if num(x.get("miss")) is not None else "–", x.get("primary") or "–"]
            for x in (m.get("misses") or [])[:5]]
    pc = m.get("primary_counts") or {}
    return {"id": "own-misses", "kind": "scoreboard", "title": "Nightly top-5 ownership misses",
            "read": "%s (slate %s): the five biggest misses, real − projected ownership." % (m.get("date"), m.get("slate")),
            "sub": ("Causes over %d slates: %s." % (m.get("slates", 0), ", ".join("%s %d" % (k, v) for k, v in sorted(pc.items(), key=lambda kv: -kv[1]) if v))) if pc else None,
            "marks": [], "table": {"columns": ["Player", "Team", "Miss", "Primary cause"], "rows": rows},
            "lag": graded if graded and m.get("date") and graded > m["date"] else None,
            "details": [["Source", "battle-royale-research dk_own_misslog (pre-registered b9a8c78f): names and tags only"]]}


def own_va_card(doc, today=None):
    va = (doc or {}).get("own_va") or {}
    rows = []
    for g, x in sorted((va.get("per_night") or {}).items(), key=lambda kv: kv[0]):
        if not (x.get("V0") and x.get("VA")):
            continue
        gain = x["V0"]["mae"] - x["VA"]["mae"]
        d = next((s[:10] for s in S.blend_loaded() if s.endswith("_" + g)), None) or next(
            (os.path.basename(f)[:10] for f in glob.glob(os.path.join(E.DK, "????-??-??_%s.csv" % g))), "")
        rows.append({"date": d, "slate": "%s_%s" % (d, g), "g": gain, "m": mark(gain), "phase": "forward", "v": gain})
    rows.sort(key=lambda r: r["slate"])
    return {"id": "own-va", "kind": "test", "stage": "ADOPTED", "title": "Ownership: Gajewski value + game total (VA + T)",
            "since": "2026-12-01 (VA); 2026-12-03 (game-total term)", "marks": rows,
            "backtest": {"n": 6, "tag": "PROVEN", "ref": "versions.csv own-2026-12-03-va-total; battle-royale-research own_ship 43d97cb0",
                         "result": "VA vs V0 chalk MAE +1.09 ± 0.13 (6 of 6); the game-total term on VA +0.173 ± 0.068 (5 of 6, PROVEN), "
                                   "off-10+ +0.031 ± 0.010 (6 of 6), top-8 not worse."},
            "decision": {"at": va.get("review_at", 10), "action": "Keep if ahead of V0 on most Gajewski nights by rule 5; "
                                                                  "revert to V0 (game term: to VA) if behind on most."},
            "mark_rule": "▲ V0 − live chalk-band MAE > 0 that Gajewski night (the live ownership ahead of the old model).",
            "details": [["Merged", "own_va (VA vs V0) and own-2026-12-03-va-total (the game-total term) are one card"],
                        ["PREVIOUS", "V0 without a Gajewski file; VA without the term, rebuilt nightly (dk_own_va.grade)"],
                        ["Source", "battle-royale-research dk_own_va.grade (the mirror's dk_cbb_source_grades.json own_va)"]]}


# ---- FIELD SIMULATION --------------------------------------------------------------------------------------------
def field_scoreboards(evals, doc, today=None):
    ot = S.over_trust_rows()
    rows = [{"date": slate_date(r["slate"]), "slate": r["slate"], "v": r["d"], "g": r["d"], "m": mark(r["d"], 1.0)} for r in ot]
    h, c = era_lines(rows, "%+.1f", "ours − field, real − projected points", today)
    cards = [{"id": "field-overtrust", "kind": "scoreboard", "title": "Over-trust gauge", "read": h, "era_line": c, "marks": rows,
              "mark_rule": "▲ our lineups' (real − projected) at or above the field's (by 1 point), ▼ below: the sim over-trusted ours.",
              "details": [["Measure", "our entered lineups' real − projected points, minus the field's real lineups' on the same slate"],
                          ["Source", "the saved builds and field_lineups.csv (dk_scorecard.over_trust_rows)"]]}]
    cards.append(calibration(doc, today))
    cards += score_bars(evals, today)
    cards.append(construction(today))
    return cards


def calibration(doc, today=None):
    mx = (doc or {}).get("mixture") or {}
    rows = []
    for p in mx.get("per_slate") or []:
        if p.get("live_rho") is None:
            continue
        rows.append({"date": slate_date(p["slate"]) if "_" in p["slate"] else p["slate"][:10], "slate": p["slate"], "v": p["live_rho"],
                     "g": p["live_rho"], "m": mark(p["live_rho"], 0.1)})
    h, c = era_lines(rows, "%+.2f", "quintile monotonicity of the live valuation", today)
    pc = p_calibration()
    return {"id": "field-calib", "kind": "scoreboard", "title": "Calibration", "read": h, "era_line": c, "marks": rows,
            "sub": pc or "Predicted top-1% / cash (saved in builds from 2026-12-03) against realised: no graded build yet.",
            "mark_rule": "▲ the kept pool's value quintiles rank realised ROI the right way (Spearman > 0.1), ▼ the wrong way.",
            "details": [["Quintiles", "the kept pool ranked by sim value in fifths; Spearman of quintile vs realised ROI (the mixture shadow's live arm)"],
                        ["p_top1 / p_cash", "each entered lineup's predicted probability (the build's idea board) against our realised top-1% and cash rates"],
                        ["Predicted vs real ROI", "not logged in this repo; read through p_top1 / p_cash from 2026-12-03"],
                        ["Source", "battle-royale-research dk_mixture (per_slate live_rho); the saved builds; the standings"]]}


def p_calibration():
    """Mean predicted p_top1 / p_cash of the entered lineups vs our realised rates, over builds that carry them."""
    pred = []
    for f in sorted(glob.glob(os.path.join(E.BUILDS, "dk_bank_*.json"))):
        try:
            b = json.load(open(f))
        except Exception:
            continue
        ib = b.get("idea_board") or {}
        if not ib.get("p_top1") or not b.get("final"):
            continue
        pos = {k: i for i, k in enumerate(b["final"])}
        ks = [pos[k] for v in (b.get("portfolios") or {}).values() for k in v if k in pos]
        if ks:
            pred.append((b.get("day"), St.mean(ib["p_top1"][i] for i in ks), St.mean(ib["p_cash"][i] for i in ks), len(ks)))
    if not pred:
        return None
    try:
        import dk_results as R
        fin = {n["date"]: n for n in R.finishes(R.my_rows(E.without_hand_copies(E.read(E.EVAL)))).get("nights", [])}   # the build's fill only
    except Exception:
        fin = {}
    got = [(d, t1, c, n, fin[d]) for d, t1, c, n in pred if d in fin]
    if not got:
        return "Predicted top-1% / cash saved on %d build%s; none graded yet." % (len(pred), "" if len(pred) == 1 else "s")
    w = sum(x[3] for x in got)
    return "Predicted vs realised over %d graded build%s: top 1%% %.2f%% vs %.2f%%; cash %.1f%% vs %.1f%%." % (
        len(got), "" if len(got) == 1 else "s", 100 * sum(x[1] * x[3] for x in got) / w, 100 * sum(x[4]["top1"] * x[3] for x in got) / w,
        100 * sum(x[2] * x[3] for x in got) / w, 100 * sum(x[4]["cash"] * x[3] for x in got) / w)


def score_bars(evals, today=None):
    by = defaultdict(list)
    for r in evals:
        if (num(r.get("entries")) or 0) >= 100 and num(r.get("sim_cash")) is not None and num(r.get("field_cash")) is not None:
            by["%s_%s" % (r["date"], r["draft_group"])].append(r)
    out = []
    rows = {"cash": [], "top10": []}
    for k in sorted(by):
        cs = {r["contest_id"]: r for r in by[k]}.values()
        for key, sim, real in (("cash", "sim_cash", "field_cash"), ("top10", "sim_top10", "field_top10")):
            v = [num(r[sim]) - num(r[real]) for r in cs if num(r.get(sim)) is not None and num(r.get(real)) is not None]
            if v:
                d = St.mean(v)
                rows[key].append({"date": slate_date(k), "slate": k, "v": d, "g": -abs(d), "m": mark(1.5 - abs(d))})
    for key, title in (("cash", "Score bar: cash line"), ("top10", "Score bar: top 10%")):
        h, c = era_lines(rows[key], "%+.1f", "sim − real points", today)
        out.append({"id": "field-bar-" + key, "kind": "scoreboard", "title": title, "read": h, "era_line": c, "marks": rows[key],
                    "mark_rule": "▲ the sim's line within 1.5 points of the real one that night, ▼ further off.",
                    "details": [["Rows", "graded contests of 100+ entries, mean over the night's contests"],
                                ["Top 1%", "the real top-1% line is not logged in eval.csv (only the winning score, top 10% and cash)"],
                                ["Source", "eval.csv (sim_* vs field_*)"]]})
    return out


CONSTRUCTION_SIDES = {"sim": "Sim field", "bank": "Bank", "cut": "Kept (after the cut)"}


def construction(today=None):
    rs = E.read(os.path.join(E.DK, "field_eval.csv"))
    by = defaultdict(lambda: defaultdict(list))
    for r in rs:
        if (num(r.get("lineups")) or 0) < 100:
            continue
        by["%s_%s" % (r["date"], r["draft_group"])][r["side"]].append(r)
    cols = (("dup_other", "duplicates %", 100.0), ("own_sum", "own-sum", 1.0), ("sal_mean", "salary", 1.0), ("top_own", "top owned %", 1.0))
    marks, table, other = [], [], defaultdict(list)
    acc = defaultdict(lambda: defaultdict(list))
    for k in sorted(by):
        sides = by[k]
        real = sides.get("real") or []
        sim = sides.get("sim") or []         # the simulated field only (2026-12-09): the bank, cut, entered and users sides apart
        for side in CONSTRUCTION_SIDES:
            a = [num(r.get("own_sum")) for r in real if num(r.get("own_sum")) is not None]
            b = [num(r.get("own_sum")) for r in sides.get(side) or [] if num(r.get("own_sum")) is not None]
            if a and b:
                other[side].append((slate_date(k), St.mean(b) - St.mean(a)))
        if not real or not sim:
            continue
        for c, _, sc in cols:
            a = [num(r.get(c)) for r in real if num(r.get(c)) is not None]
            b = [num(r.get(c)) for r in sim if num(r.get(c)) is not None]
            if a and b:
                acc[era_of(slate_date(k))][c].append((sc * St.mean(b), sc * St.mean(a)))
        a = [num(r.get("own_sum")) for r in real if num(r.get("own_sum")) is not None]
        b = [num(r.get("own_sum")) for r in sim if num(r.get("own_sum")) is not None]
        if a and b:
            g = -abs(St.mean(b) - St.mean(a))
            marks.append({"date": slate_date(k), "slate": k, "v": St.mean(b) - St.mean(a), "g": g, "m": mark(10 + g)})
    for e in [x[0] for x in ERAS][::-1]:
        if not acc.get(e):
            continue
        for c, lab, _ in cols:
            p = acc[e][c]
            if p:
                table.append([e, lab, "%.1f" % St.mean(x[0] for x in p), "%.1f" % St.mean(x[1] for x in p), str(len(p))])
    h, c = era_lines(marks, "%+.1f", "sim − real own-sum", today)
    cur = current_era(today)
    sides = {}
    for side, xs in other.items():
        vs = [v for d, v in xs if era_of(d) == cur]
        if vs:
            sides[side] = {"mean": St.mean(vs), "n": len(vs), "near": sum(1 for v in vs if abs(v) <= 10)}
    return {"id": "field-construction", "kind": "scoreboard", "title": "Field construction, sim vs real", "read": h, "era_line": c,
            "sides": sides,
            "marks": marks, "table": {"columns": ["Era", "Measure", "Sim", "Real", "nights"], "rows": table,
                                      "note": "The P+D field is live from 2026-12-03; earlier nights are the server field."},
            "mark_rule": "▲ the sim's own-sum within 10 points of the real field's that night, ▼ further off.",
            "details": [["Rows", "field_eval.csv, contests of 100+ entries; sim = the simulated field (side sim) only; until "
                                 "2026-12-09 the bank, cut, entered and user sides were pooled into it"]]
                       + [["%s − real own-sum" % CONSTRUCTION_SIDES[k], "%+.1f points since %s, within 10 on %d of %d nights" % (
                           v["mean"], day([e[1] for e in ERAS if e[0] == cur][0]), v["near"], v["n"])] for k, v in sides.items() if k != "sim"]
                       + [
                        ["Rows (sides)", "each side's mean own-sum minus the real field's, per night (contests of 100+ entries)"],
                        ["Top-10 share", "not in field_eval.csv yet; the P+D card carries the gate's top-10 / top-25 share"],
                        ["Source", "field_eval.csv"]]}


def pd_card(today=None):
    rows = []
    for r in E.read(E.VAPD_EVAL) if os.path.exists(E.VAPD_EVAL) else []:
        g = 1.0 if str(r.get("ahead")) == "1" else -1.0
        rows.append({"date": r["date"], "slate": "%s_%s" % (r["date"], r["draft_group"]), "g": g, "m": mark(g), "phase": "forward", "v": g})
    return {"id": "field-pd", "kind": "test", "stage": "ADOPTED", "title": "P+D field: pool draw + chalk core + same-user copies",
            "since": "2026-12-03", "marks": rows,
            "backtest": {"n": 5, "tag": "PROVEN", "ref": "battle-royale-research 7b193e73 (vapd_gate_2026-12-03.md)",
                         "result": "Main (5 slates): duplicates 60.5% → 26.3% vs real 24.7% (+31.3 ± 2.4, 5 of 5), top-10 share +1.6 ± 1.9 (3 of 5), "
                                   "own-sum +3.2 ± 1.7 (4 of 5), chalk MAE within noise, calibration +0.122 ± 0.068 (4 of 5). "
                                   "Flagship (2 slates): FAILED top-10 −1.3 ± 0.5 and own-sum −2.1 ± 0.3 (0 of 2); adopted by the operator."},
            "decision": {"at": E.VAPD_REVIEW, "action": "Monitoring. Flagship: at 5 flagship slates, revert flagship to PREVIOUS (vaReweight) if behind on most. "
                                            "Main: revert if duplicates, top-10 share or calibration fall behind PREVIOUS on most nights."},
            "mark_rule": "▲ the flagship re-gate's slate: P+D closer to the real flagship field than PREVIOUS (vaReweight) on 2+ of "
                         "duplicated share, top-10 share and own-sum (dk_eval.py vapd, vapd_eval.csv).",
            "details": [["Version", "field P+D, main and flagship (operator override for flagship, Option B, 2026-12-03); qualifier keeps qualField"],
                        ["Flagship", "full-fit r .10 / q .06 / K 5; the re-gate grades it nightly as flagship slates accrue"],
                        ["Source", "battle-royale-research vapd_gate_2026-12-03"]]}


def mixture_card(doc, today=None):
    mx = (doc or {}).get("mixture") or {}
    rows = []
    for p in mx.get("per_slate") or []:
        g = p.get("rho")
        rows.append({"date": p["slate"][:10], "slate": p["slate"], "g": g, "m": mark(g), "phase": "forward", "v": g,
                     "w": p.get("w_rho")})
    wl = [r["w"] for r in rows if r.get("w") is not None]
    sub = ("Weighted (GJ .50 / ours .30 / RW .20) − live quintile ρ: %+.3f ± %.3f, ahead on %d of %d; marks show the equal arm." % (
        mean_se(wl)[0], mean_se(wl)[1] or 0, sum(1 for x in wl if x > 0), len(wl))) if wl else None
    rc = mx.get("rw_cover") or {}
    # the switch (2026-12-09, Jon's override): the equal mix is the live lineup value; the old one is graded as old_live
    sw = mx.get("since_switch") or {}
    ss = (sw.get("summary") or {}).get("d_net") or {}
    swl = ("Since the switch (the equal mix live from 12-09): new live (equal mix) − old live on real net $ %s over %d slate%s, ahead on %d; "
           "reopen if it trails on most of its first 10 live nights: %s." % (
               ("%+.0f" % ss["mean"]) if ss.get("n") else "–", sw.get("n", 0), "" if sw.get("n", 0) == 1 else "s", ss.get("pos", 0),
               sw.get("reopen") or "–")) if sw else "The equal mix goes live from the 12-09 slate; from then it is graded against the old live valuation (old live)."
    return {"id": "field-mixture", "kind": "test", "stage": "FORWARD TEST", "title": "Mixture valuation: equal vs weighted",
            "since": "2026-11-28 (backfilled)", "marks": rows, "sub": sub, "backtest": None,
            "decision": {"at": 10, "action": "At 10 source slates: adopt the arm ahead of live on quintile ρ by rule 5 (weighted vs equal reported, not gated); "
                                             "retire both if neither is ahead on most."},
            "mark_rule": "▲ mixed − live quintile ρ > 0 that source slate (equal arm).",
            "details": [["Pre-registered", "equal 4d48bb61; weighted 2d133964"],
                        ["New live vs old live", swl],
                        ["RotoWire coverage", ("mean %.0f%%, lowest %.0f%% over %d slates" % (100 * rc["mean"], 100 * rc["min"], rc["slates"])) if rc.get("slates") else "–"],
                        ["Source", "battle-royale-research dk_mixture (the mirror's dk_cbb_source_grades.json mixture)"]]}


# ---- BANK ---------------------------------------------------------------------------------------------------------
AP2_FROM = "2026-12-03"      # Autopilot v2 live (br_rankings 4cc3031)
AP2_REVIEW = 10


def bank_cover(rows=None):
    rows = (E.read(E.BANK_COVER) if os.path.exists(E.BANK_COVER) else []) if rows is None else rows
    return E.bank_cover_slates(rows)


def bank_cover_board(sl, today=None):
    rows = [{"date": x["date"], "slate": x["slate"], "v": x["lift6"]} for x in sl]
    marks = scoreboard_marks(rows, better="high")
    h, c = era_lines(marks, "%+.1f", "higher is better", today)
    return {"id": "bank-cover", "kind": "scoreboard", "title": "Top-100 coverage lift: bank vs the field", "read": h, "era_line": c, "marks": marks,
            "mark_rule": "▲ that slate's lift above the season median, ▼ below.",
            "details": [["Lift", "share of each 200+ contest's real top 100 that the bank holds or comes within 2 players of (6/8), "
                                 "minus a same-size random sample of that contest's field; contests pooled per slate"],
                        ["Within 1", ("%+.1f mean over %d slates" % (St.mean(x["lift7"] for x in sl), len(sl))) if sl else "–"],
                        ["Source", "bank_cover.csv (dk_eval.py bankcover, nightly); battle-royale-research bank_b1_2026-12-03 is the same measure"]]}


AP2_PAIRED = os.path.join(os.path.dirname(E.BANK_COVER), "ap2_paired.csv")


def ap2_paired(rows=None):
    """The paired v2 test (the operator, 2026-12-03): per v2 slate after standings, the bake-off generator
    builds a v2 bank and an Autopilot (previous) bank on the slate's saved inputs (2 seeds, sizes as entered); d1 / d2 =
    v2 minus previous in real top-100 coverage within 1 / within 2 (points, mean over seeds)."""
    rows = (E.read(AP2_PAIRED) if os.path.exists(AP2_PAIRED) else []) if rows is None else rows
    return [{"date": r["date"], "slate": r["slate"], "d1": float(r["d1"]), "d2": float(r["d2"])} for r in rows]


def review_verdict(d, at):
    """At `at` paired slates (d = live minus PREVIOUS, oldest first): revert if PREVIOUS is ahead on 7+ of 10 (the same share
    of `at`), or the mean paired difference is negative with its 2-SE range excluding 0; else keep. None before `at`."""
    d = d[:at]
    if len(d) < at:
        return None
    m, se = St.mean(d), St.stdev(d) / len(d) ** 0.5
    return "revert" if sum(1 for v in d if v < 0) >= 0.7 * at or (m < 0 and m + 2 * se < 0) else "keep"


def ap2_verdict(pr):
    """At AP2_REVIEW slates: revert if previous is ahead on within 1 on 7+ of 10, or the mean paired within-1 difference
    is negative with its 2-SE range excluding 0; else keep."""
    return review_verdict([x["d1"] for x in pr], AP2_REVIEW)


def ap2_card(sl, today=None, paired=None):
    pr = sorted(ap2_paired() if paired is None else paired, key=lambda x: x["date"])
    rows = [{"date": x["date"], "slate": x["slate"], "g": x["d1"], "m": mark(x["d1"]), "phase": "forward", "v": x["d1"]} for x in pr]
    live = [x["lift6"] for x in sl if x["date"] >= AP2_FROM]
    v = ap2_verdict(pr)
    return {"id": "bank-ap2", "kind": "test", "stage": "ADOPTED", "title": "Autopilot v2: base + chalk busts + minutes shocks",
            "since": AP2_FROM, "marks": rows,
            "backtest": {"n": 19, "tag": "PROVEN", "ref": "battle-royale-research 987ec435 (autopilot_v2_2026-12-03.md)",
                         "result": "19 slates × 3 seeds, paired: 10k vs the previous noise, lift within 1 +0.131 ± 0.050 (15/3) and top-100 "
                                   "coverage within 1 +2.48 pts (17/2), PROVEN; 5k vs plain base +0.080 ± 0.055 (15/3), DIRECTIONAL."},
            "decision": {"at": AP2_REVIEW, "action": ("Review at %d v2 slates (paired; the operator, 2026-12-03): keep v2 unless Autopilot (previous) "
                                                    "is ahead on within 1 on 7+ of %d, or the mean paired within-1 difference is negative with its 2-SE "
                                                    "range excluding 0; either reverts to Autopilot (previous), still selectable." % (AP2_REVIEW, AP2_REVIEW)) +
                                                   (" Verdict: %s." % v.upper() if v else "")},
            "mark_rule": "▲ v2 ahead of Autopilot (previous) on that slate's real top-100 coverage within 1, both banks rebuilt on its saved "
                         "inputs (2 seeds, sizes as entered), ▼ behind.",
            "details": [["Version", "bank-2026-12-03-apv2: clean pool, noise 0.20 / 0.5; 3,500 + 1,000 + 500 on 3 or fewer games, 8,500 + 1,000 + 500 on 4+"],
                        ["PREVIOUS", "Autopilot (previous): scan + floors, base, per-game stacks / greens, slate greens / blues"],
                        ["Live lift (display, not the test)", ("%+.1f over %d v2 slates (within 2, vs a random field sample; bank_cover.csv)" % (St.mean(live), len(live))) if live else "–"],
                        ["Paired source", "ap2_paired.csv: the bake-off generator (battle-royale-research autopilot_v2 gen.js) per v2 slate after standings"],
                        ["Per tag", "AP2 base / bust / shock graded nightly in the scorecard's Autopilot step yield (ap_yield.csv)"]]}


CUT_FROM = "2026-12-04"       # the cut ranks by sim cash % (the operator, 2026-12-04; br_rankings 576e791)
CUT_REVIEW = 10


def cut_shadow(rows=None):
    rows = (E.read(E.CUT_SHADOW_EVAL) if os.path.exists(E.CUT_SHADOW_EVAL) else []) if rows is None else rows
    return E.cut_shadow_slates(rows)


def cut_verdict(sl):
    """At CUT_REVIEW slates: back to board value if the shadow is ahead on within 2 on 7+ of 10, or the mean paired
    within-2 difference is negative with its 2-SE range excluding 0; else keep cash %."""
    return review_verdict([x["d6"] for x in sorted(sl, key=lambda x: x["date"])], CUT_REVIEW)


def cut_card(sl=None, today=None, missing=None):
    sl = sorted(cut_shadow() if sl is None else sl, key=lambda x: x["date"])
    missing = E.cut_shadow_missing() if missing is None else missing
    rows = [{"date": x["date"], "slate": x["slate"], "g": x["d6"], "m": mark(x["d6"]), "phase": "forward", "v": x["d6"]} for x in sl]
    v = cut_verdict(sl)
    return {"id": "bank-cut-rank", "kind": "test", "stage": "ADOPTED", "title": "Cut rank: cash %",
            "since": CUT_FROM, "marks": rows,
            "backtest": {"n": 19, "tag": "PROVEN", "ref": "battle-royale-research C3 (94c81aa8 / final) and C6 3fa7d783",
                         "result": "C3, 19 slates x 2 seeds, the page's cut re-run at today's keep, cash % minus board value on real top-100 "
                                   "coverage: within 2 +3.5 ± 1.1 (14/19) on the pre-v2 bank and +4.2 ± 1.3 (16/19) on the v2 bank, within 1 "
                                   "+1.2 / +1.4, all PROVEN; C6 (14 slates, ranking within the contest) within 2 +8.5 ± 2.1 (12/14), PROVEN."},
            "decision": {"at": CUT_REVIEW, "action": ("Review at %d slates (paired; the operator, 2026-12-04): keep cash %% unless the board-value "
                                                    "shadow is ahead on within 2 on 7+ of %d, or the mean paired within-2 difference is negative "
                                                    "with its 2-SE range excluding 0; either goes back to Cut rank: Board value (previous), "
                                                    "still selectable." % (CUT_REVIEW, CUT_REVIEW)) + (" Verdict: %s." % v.upper() if v else "")},
            "mark_rule": "▲ the live cash-% cut ahead of the board-value shadow (the same bank re-cut nightly) on that slate's real top-100 "
                         "coverage within 2 (6 of 8 players), 200+ contests pooled, ▼ behind.",
            "details": [["Version", "cut-2026-12-04-cash: each round ranks by sim cash % (nights in a paid place), weighted by your entries in each contest"],
                        ["PREVIOUS", "Cut rank: Board value (previous): each lineup's best rank by mean payout across the contests"],
                        ["Within 1", ("%+.1f mean over %d slates (live minus shadow)" % (St.mean(x["d7"] for x in sl), len(sl))) if sl else "–"],
                        ["Missing shadows", ("RED: " + "; ".join("%s (%s)" % (k, w) for k, _, w in missing)) if missing else "none"],
                        ["Source", "cut_shadow_eval.csv (dk_eval.py cutshadow, nightly) from the shadow files' cut_shadow_board (dk_fill_shadow.py)"]]}


def keep_card(sl=None, today=None, missing=None):
    """Keep 2,000 (the operator, 2026-12-04): the live cut minus its keep-1,000 shadow on real top-100 within 2, per slate."""
    sl = sorted(E.cut_shadow_slates(E.read(E.KEEP_SHADOW_EVAL) if os.path.exists(E.KEEP_SHADOW_EVAL) else []) if sl is None else sl, key=lambda x: x["date"])
    missing = E.cut_shadow_missing(arm="cut_shadow_keep") if missing is None else missing
    rows = [{"date": x["date"], "slate": x["slate"], "g": x["d6"], "m": mark(x["d6"]), "phase": "forward", "v": x["d6"]} for x in sl]
    v = review_verdict([x["d6"] for x in sl], CUT_REVIEW)
    return {"id": "cut-keep", "kind": "test", "stage": "ADOPTED", "title": "Keep 2,000", "since": CUT_FROM, "marks": rows, "backtest": None,
            "decision": {"at": CUT_REVIEW, "action": ("Review at %d slates (paired; the operator, 2026-12-04): keep 2,000 unless the keep-1,000 "
                                                    "shadow is ahead on within 2 on 7+ of %d, or the mean paired within-2 difference is negative "
                                                    "with its 2-SE range excluding 0; either goes back to keep 1,000." % (CUT_REVIEW, CUT_REVIEW))
                                                   + (" Verdict: %s." % v.upper() if v else "")},
            "mark_rule": "▲ the live cut (keep 2,000) ahead of the same bank re-cut by cash % at keep 1,000 on that slate's real top-100 "
                         "coverage within 2, 200+ contests pooled, ▼ behind.",
            "details": [["PREVIOUS", "keep 1,000 (cut_shadow_keep), the same bank and cut rank"],
                        ["Within 1", ("%+.1f mean over %d slates (live minus shadow)" % (St.mean(x["d7"] for x in sl), len(sl))) if sl else "–"],
                        ["Missing shadows", ("RED: " + "; ".join("%s (%s)" % (k, w) for k, _, w in missing)) if missing else "none"],
                        ["Source", "keep_shadow_eval.csv (dk_eval.py keepshadow, nightly)"]]}


def arm_board(slates, arm, key, cid, title, fmt, what, source, today=None):
    """A scoreboard from a scorecard arm's per-slate value (dk_scorecard.collect), marked against its season median, higher better."""
    rows = [{"date": x["date"], "slate": x["slate"], "v": (x["arms"].get(arm) or {}).get(key)} for x in slates
            if (x["arms"].get(arm) or {}).get(key) is not None]
    marks = scoreboard_marks(rows, better="high")
    h, c = era_lines(marks, fmt, "higher is better", today)
    return {"id": cid, "kind": "scoreboard", "title": title, "read": h, "era_line": c, "marks": marks,
            "mark_rule": "▲ that slate above the season median, ▼ below.", "details": [["Measure", what], ["Source", source]]}


def main_best_card(today=None, data=None):
    """Mains best first (the operator, 2026-12-04; F3 / C4): entered minus the top-half random shadow, dollars, per night."""
    nights, d, red = S.main_best_data() if data is None else data
    dl = d["fill_shadow_rand"]["dollars"]
    rows = [{"date": k[:10], "slate": k, "g": g, "m": mark(g), "phase": "forward", "v": g} for k, g in zip(nights, dl)]
    v = review_verdict(dl, S.MAIN_REVIEW)
    return {"id": "fill-main-best", "kind": "test", "stage": "ADOPTED", "title": "Mains fill: best first by board value", "since": "2026-12-04",
            "marks": rows, "backtest": None,
            "decision": {"at": S.MAIN_REVIEW, "action": ("Review at %d nights (paired; the operator, 2026-12-04): keep best first unless top-half "
                                                       "random is ahead on dollars on 7+ of %d, or the mean paired difference is negative with its "
                                                       "2-SE range excluding 0; either goes back to top-half random." % (S.MAIN_REVIEW, S.MAIN_REVIEW))
                                                      + (" Verdict: %s." % v.upper() if v else "")},
            "mark_rule": "▲ the entered mains fill ahead of the top-half random shadow from the same build on dollars (the shadow scaled to "
                         "the entered count), main contests only, ▼ behind.",
            "details": [["PREVIOUS", "mains top-half random, re-run on every build as the nightly shadow (fill_shadow_rand)"],
                        ["Before adoption", "the mains review's four arms (Research: Mains review, four arms), entered minus fill_shadow_bf"],
                        ["Missing shadows", ("RED: " + "; ".join(x.split("missing for ", 1)[-1] for x in red)) if red else "none"],
                        ["Source", "fill_shadow_eval.csv (dk_eval.py fillshadow, nightly); Max ROI and caps off beside it in Research"]]}


def draw_of(slate):
    """The draw that built a night's bank, from its saved build (builds/dk_bank_<slate>.json): no Autopilot record -> Draw the 1
    (plain + projection noise), an Autopilot record with ver v2 -> Autopilot v2, else Autopilot v1; no build -> None."""
    try:
        b = json.load(open(os.path.join(E.BUILDS, "dk_bank_%s.json" % slate)))
    except (OSError, ValueError):
        return None
    a = b.get("autopilot")
    if not isinstance(a, dict):
        return "Draw the 1"
    return "Autopilot v2" if (a.get("sizes") or {}).get("ver") == "v2" else "Autopilot v1"


def bank_draw_card(today=None, data=None, evals=None, draws=None):
    """The bank's draw (batch item 2, 2026-11-28): plain + projection noise k 0.5 minus the night's Draw-the-9 replay. Each
    mark carries the draw that built that night's bank (draw_of; 2026-12-09, the owner via the hub)."""
    sl, miss, builds = S.bank_slates(evals) if data is None else data
    draws = draws or draw_of
    rows = [{"date": day, "slate": k, "g": x, "m": mark(x), "phase": "forward", "v": x, "draw": draws(k)} for k, day, x in sl]
    per = defaultdict(list)
    for r in rows:
        per[r["draw"] or "no build"].append(r["g"])
    by_draw = "; ".join("%s %+.1f over %s (ahead on %d)" % (d, St.mean(v), nights_word(len(v)), sum(1 for x in v if x > 0))
                        for d, v in per.items()) or "none"
    return {"id": "bank-draw", "kind": "test", "stage": "FORWARD TEST", "title": "Bank draw: plain + projection noise vs Draw-the-9",
            "since": S.BANK_FROM, "marks": rows, "backtest": None,
            "decision": {"at": S.BANK_REVIEW, "action": "PROVISIONAL; review at %d builds (now %d, batch item 2): the fallback is all plain (k 0)."
                                                       % (S.BANK_REVIEW, len(builds))},
            "mark_rule": "▲ the live bank's lineups ahead of the night's Draw-the-9 replay at lock on mean real finish percentile over the "
                         "slate's graded 100+ contests, ▼ behind.",
            "details": [["Version", "plain with Projection noise k 0.5 (Draw the 1)"],
                        ["Which bank", "since 2026-12-02 the nightly bank is an Autopilot bank (v1 on 12-02, v2 from 12-03), so this "
                                       "card grades Autopilot banks against the Draw-the-9 replay; keeping plain + noise only matters "
                                       "when Draw the 1 is pressed by hand. Each night's mark names its draw"],
                        ["By draw", "mean live − Draw-the-9 finish percentile: " + by_draw],
                        ["PREVIOUS", "the night's Draw-the-9 replay at lock (bank_prev/)"],
                        ["No replay yet", ", ".join(miss) if miss else "none"],
                        ["Source", "dk_eval.py bankprev (nightly) and the scorecard's Bank section"]]}


def flagship_card(sel, today=None):
    """Flagships small (contest-selection rule 3): per flagship slate, our flagship finish pct against our mains' that slate."""
    f = (sel or {}).get("flagship") or {}
    rows = []
    for x in f.get("slates", []):
        a, b = x["flagship"], x["mains"]
        g = None if a is None or b is None else 100 * (b - a)
        rows.append({"date": x["date"], "slate": x["slate"], "g": g, "m": mark(g), "phase": "forward", "v": g})
    lr = f.get("luck_removed") or {}
    pc = lambda x: "–" if x is None else "%.2f" % x
    return {"id": "sel-flagship", "kind": "test", "stage": "FORWARD TEST", "title": "Flagships small: about %s entries a night" % f.get("target", "–"),
            "since": rows[0]["date"] if rows else None, "marks": rows, "backtest": None,
            "decision": {"at": f.get("review_at"), "action": "Review at %s flagship nights (contest-selection rules, 5d1d430): size up, hold or quit "
                                                             "on luck-removed ROI and finish pct against mains." % f.get("review_at")},
            "mark_rule": "▲ our flagship entries' mean finish percentile better than our mains' on that slate (lower is better; points), ▼ worse; "
                         "· no mains that slate.",
            "details": [["Realized ROI", "–" if f.get("roi") is None else "%+.0f%% on $%.2f fees" % (100 * f["roi"], f.get("fees") or 0)],
                        ["Luck-removed ROI", "–" if lr.get("roi") is None else "%+.0f%% (80%%: %s) over %s nights at %s, not re-run nightly" % (
                            lr["roi"], "–" if not lr.get("lr80") else "%+.0f to %+.0f" % tuple(lr["lr80"]), lr.get("nights"), lr.get("as_of"))],
                        ["Finish pct, season", "flagships %s (%d entries) vs mains %s (%d); field 0.50, lower is better" % (
                            pc((f.get("flagship") or {}).get("finish_pct")), (f.get("flagship") or {}).get("entries", 0),
                            pc((f.get("mains") or {}).get("finish_pct")), (f.get("mains") or {}).get("entries", 0))],
                        ["Source", "eval.csv and the standings; luck-removed from contest_selection_2026-12-02/cs.json"]]}


def andone_puj_card(sel=None, today=None, rows=None):
    """The And-One split in the Pull Up Jumper (2026-12-09, the owner's override of the fill freeze; the free nightly shadow
    andone_in_puj, dk_eval.py andone_arms): per graded PUJ night, every lineup of the night's And-One portfolio scored alone into
    the real PUJ standings with its payout table, against the PUJ's flagship-filled entries (entered_flagship; before the split,
    every PUJ entry: entered). Read at the flagship review (30 flagship nights)."""
    if rows is None:
        rows = E.read(E.FILL_SHADOW_EVAL) if os.path.exists(E.FILL_SHADOW_EVAL) else []
    f = (sel or {}).get("flagship") or {}
    by = defaultdict(dict)
    for r in rows:
        if "pull up jumper" in (r.get("contest") or "").lower() and r.get("who") in ("andone_in_puj", "entered_flagship", "entered_andone", "entered"):
            by[(r["date"], r["draft_group"])].setdefault(r["contest_id"], {})[r["who"]] = r
    marks, ao_d, ao_f, fl_d, fl_f, nA, nF = [], 0.0, 0.0, 0.0, 0.0, 0, 0
    for (d, g), cs in sorted(by.items()):
        pairs = [(c["andone_in_puj"], c.get("entered_flagship") or c.get("entered")) for c in cs.values() if "andone_in_puj" in c and (c.get("entered_flagship") or c.get("entered"))]
        if not pairs:
            continue
        gain = 100 * St.mean(float(b["finish_pct"]) - float(a["finish_pct"]) for a, b in pairs)       # + = the And-One lineups finished better
        marks.append({"date": d, "slate": "%s_%s" % (d, g), "g": gain, "m": mark(gain), "phase": "forward", "v": gain})
        for a, b in pairs:
            ao_d += float(a["dollars"]); ao_f += float(a["fees"]); nA += int(a["lineups"])
            fl_d += float(b["dollars"]); fl_f += float(b["fees"]); nF += int(b["lineups"])
    roi = lambda d, fe: "–" if not fe else "%+.0f%%" % (100 * (d - fe) / fe)
    # the Full Court Press (2026-12-09, the owner's second override): the same And-One portfolio in its standings, beside our entries
    fc = defaultdict(dict)
    for r in rows:
        if "full court press" in (r.get("contest") or "").lower() and r.get("who") in ("andone_in_fcp", "entered"):
            fc[r["contest_id"]][r["who"]] = r
    fcs = [c for c in fc.values() if "andone_in_fcp" in c and "entered" in c]
    fx = lambda w, k: sum(float(c[w][k]) for c in fcs)
    fcp_line = ("%d contest%s: the And-One lineups would finish at %.2f on average and win $%.2f on $%.2f; our entries finished at %.2f and won $%.2f on $%.2f "
                "(finish 0 = first, 1 = last)" % (len(fcs), "" if len(fcs) == 1 else "s", St.mean(float(c["andone_in_fcp"]["finish_pct"]) for c in fcs),
                                                  fx("andone_in_fcp", "dollars"), fx("andone_in_fcp", "fees"), St.mean(float(c["entered"]["finish_pct"]) for c in fcs),
                                                  fx("entered", "dollars"), fx("entered", "fees"))) if fcs else "none graded yet"
    return {"id": "sel-andone-puj", "kind": "test", "stage": "FORWARD TEST", "title": "Pull Up Jumper: And-One lineups against the flagship's own picks",
            "since": marks[0]["date"] if marks else "2026-12-09", "marks": marks, "backtest": None,
            "flag_nights": f.get("nights"), "flag_review": f.get("review_at"),
            "money": {"andone": [round(ao_d, 2), round(ao_f, 2), nA], "flagship": [round(fl_d, 2), round(fl_f, 2), nF]},
            "decision": {"at": f.get("review_at") or 30, "action": "Read at the flagship review (%s flagship nights, now %s): keep half the Pull Up Jumper from the "
                                                               "And-One portfolio, go back to the flagship's own fill, or go all And-One." % (f.get("review_at") or 30, f.get("nights", "–"))},
            "mark_rule": "▲ the night's And-One portfolio, each lineup scored alone in the real Pull Up Jumper, finished better on average than our "
                         "flagship-filled Pull Up Jumper entries (percentile points; before 12-09 all our entries), ▼ worse.",
            "details": [["And-One lineups in the PUJ", "$%.2f back on $%.2f of PUJ fees if entered (%s ROI), %d lineups" % (ao_d, ao_f, roi(ao_d, ao_f), nA)],
                        ["Flagship picks in the PUJ", "$%.2f back on $%.2f (%s ROI), %d entries" % (fl_d, fl_f, roi(fl_d, fl_f), nF)],
                        ["Full Court Press", fcp_line],
                        ["PREVIOUS", "Fill settings → Flagship fill → Best first, own payout (the 12-07 fill); Small fill → Small-group pick"],
                        ["Source", "fill_shadow_eval.csv: andone_in_puj, andone_in_fcp, entered_andone, entered_flagship (dk_eval.py fillshadow)"]]}


def R_cap_text(c):
    return ("%s; $%.0f of fees across them" % (", ".join("%d %s" % (v, k) for k, v in c["entries"].items()), c["fees"])) if c else "not set"


def rules_board(sel, today=None):
    """The contest mix against the operator's rules, per checked night: ▲ no flag, ▼ any flag."""
    sel = sel or {}
    rows = [{"date": n["date"], "slate": n["date"], "v": len(n["flags"]), "m": "-" if n["flags"] else "+", "g": None,
             "note": "; ".join(n["flags"]) or "ok"} for n in sel.get("nights", []) if n.get("checked")]
    ok = sum(1 for r in rows if r["m"] == "+")
    q, sm = sel.get("qualifier") or {}, sel.get("small") or {}
    return {"id": "sel-rules", "kind": "scoreboard", "title": "Contest mix vs the rules", "marks": rows,
            "read": ("%d of %d checked nights with no flag" % (ok, len(rows))) if rows else "no checked night yet", "era_line": None,
            "mark_rule": "▲ a night with no flag, ▼ a night with any (a qualifier or small-field contest entered in the 12-02 to 12-06 pause, "
                         "the nightly cap broken from 12-07, flagships or Pull Up Jumper sized up, or no flagship).",
            "details": [["Paused", "qualifiers / satellites and small field (under 100 entries) from %s until %s; entered then: %d and %d contests" % (
                            q.get("paused_from", "–"), q.get("paused_to", "–"), q.get("contests_since", 0), q.get("small_since", 0))],
                        ["Small group", "a capped data-gathering bet from %s (the owner via the hub): %d contests of %d for the review; nightly cap: %s" % (
                            sm.get("since", "–"), sm.get("contests", 0), sm.get("review_at", 30), R_cap_text(sm.get("cap")))],
                        ["Nightly table", "Research: Contest selection vs the rules (fees by class, shares, flags)"],
                        ["Rules", "br_rankings 5d1d430 and the operator, 2026-12-02/03"]]}


# ---- plain English (2026-12-09, the owner via the hub; display only) --------------------------------------------------
# Every card's visible part is three lines, written here from the card's own stored numbers (its marks, forward count, tag,
# decision, table and its generated read / sub lines), never typed: WHAT it tracks, its STATUS in real units naming which way
# is better, and what to DO now. Codes (tiers, eras, rule-5 tags, ±) stay in the card's details. plain() reads only the
# finished card, so the same lines come out of a full build (dk_results.build) and of a patch of a stored results.json.
# Tones: "due" (amber: a decision is waiting on the owner), "worse" (red: the measure is getting worse), "" (neither).
import csv as _csv
import re as _re

TAG_WORDS = {"PROVEN": "proven", "DIRECTIONAL": "likely real but not proven", "NOISE": "no clear difference yet"}
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
SWINGS = 2.0          # an era-to-era change inside 2 x its combined SE reads "within normal night-to-night swings"
# A test already decided in versions.csv is not "decision due" whatever its forward count says: card id -> (the versions.csv
# row that decided it, the monitoring rule that would reopen it). The date is read from versions.csv, not typed.
DECIDED = {"blend": ("proj-2026-12-08-blend-adopted", "adopted"),
           "field-pd": ("diag-2026-12-09-flagship-pd-regate-read", "read"),
           "f1f2": ("proj-2026-12-09-f1f2-kept", "kept"),
           "bank-draw": ("bank-2026-12-09-draw-kept", "kept")}
# A closed test leaves its section's open tests for the scoreboards once its decision is in versions.csv (the owner via the
# hub, Results-tab review 2026-12-09). The ownership model (own-va) joins them only once its night-10 read is recorded here
# (a DECIDED row); at 10 of 10 it is a decision due (dk_results CARDED_UNTIL_DUE), never moved by the count alone.
TO_SCOREBOARD = ("blend", "f1f2", "bank-draw", "own-va")


def version_date(tag):
    try:
        with open(os.path.join(E.DK, "versions.csv"), newline="") as f:
            for r in _csv.DictReader(f):
                if r.get("version") == tag:
                    return r["date"]
    except OSError:
        pass
    return None


def day(d):
    y, m, dd = d[:10].split("-")
    return "%s %d" % (MONTHS[int(m) - 1], int(dd))


def era_span(name):
    """An era as dates: 'since Dec 3' (open) or 'Nov 28 to Dec 2'."""
    for n, lo, hi, _ in ERAS:
        if n == name:
            return ("since " + day(lo)) if hi is None else "%s to %s" % (day(lo), day(hi))
    return name


def tag_words(t):
    return TAG_WORDS.get(t, "too few nights to tell")


def nights_word(n):
    return "%d night%s" % (n, "" if n == 1 else "s")


def decided(card):
    d = DECIDED.get(card.get("id"))
    return (version_date(d[0]), d[1]) if d and version_date(d[0]) else None


def is_due(card):
    return str(card.get("trend") or "").startswith("DECISION DUE") and not decided(card)


def era_compare(card, fmt, unit="", better="low", key="v", today=None):
    """(the current period's value against the prior period's, in words; worse beyond normal swings?) from the card's marks by
    era: the same means as its era line. fmt: a % format or a function of the value; better: low / high / zero (closer to 0)."""
    show = fmt if callable(fmt) else (lambda v: fmt % v)
    cur = current_era(today)
    names = [e[0] for e in ERAS]
    prior = names[names.index(cur) - 1] if names.index(cur) else None
    be = by_era(card.get("marks") or [], key)
    m1, s1, n1 = mean_se(be.get(cur, []))
    m0, s0, n0 = mean_se(be.get(prior, [])) if prior else (None, None, 0)
    if not n1:
        return "no graded nights %s yet" % era_span(cur), False
    now = show(m1) + unit
    if not n0:
        return "%s %s" % (now, era_span(cur)), False
    a, b = show(m1), show(m0)
    pspan = era_span(prior).replace("since", "from")
    if a == b:
        return "%s %s (the same %s)" % (now, era_span(cur), pspan), False
    lo = {"low": m1 < m0, "high": m1 > m0, "zero": abs(m1) < abs(m0)}[better]
    noise = s1 is not None and s0 is not None and abs(m1 - m0) <= SWINGS * math.sqrt(s1 ** 2 + s0 ** 2)
    words = "%s %s (was %s, %s): %s%s" % (now, era_span(cur), b + ("%" if unit == "%" else ""), pspan,
                                          "better" if lo else "worse", ", but within normal night-to-night swings" if noise else "")
    return words, (not lo) and not noise


def signed(fmt, pos, neg, zero=None):
    """A value as size and side: signed("%.1f points", "above", "below")(-2.0) -> '2.0 points below'."""
    def f(v):
        if zero and fmt % abs(v) == fmt % 0:
            return zero
        return "%s %s" % (fmt % abs(v), pos if v >= 0 else neg)
    return f


def forward_gains(card):
    return [m.get("g") for m in card.get("marks") or [] if m.get("phase") == "forward" and m.get("g") is not None]


def reverse_proven(g):
    """Rule 5's PROVEN turned round: behind on most nights and the mean below -2 x SE (reliably worse)."""
    m, se, n = mean_se(g)
    return n >= 3 and se is not None and sum(1 for x in g if x < 0) > n / 2 and m < -2 * se


def test_status(card, better, unit_pos, unit_neg, fmt):
    """'Better than X on a of k nights; on average <gain>; <tag in words>.' from the forward marks (the read line's numbers)."""
    fw = card.get("forward") or {}
    g = forward_gains(card)
    k, a = fw.get("k", 0), fw.get("ahead", 0)
    if not k or not g:
        return "No graded nights yet."
    m = mean_se(g)[0]
    of = ("%d of %d nights" % (a, k)) if len(g) == k else ("%d of %d nights with a comparison" % (a, len(g)))
    gain = (unit_pos if m >= 0 else unit_neg) % (fmt % abs(m))
    words = "worse, beyond normal night-to-night swings" if reverse_proven(g) else tag_words(card.get("tag"))
    return "%s on %s; on average %s; %s." % (better, of, gain, words)


def test_do(card, rec=None):
    """The DO line of a test. Due: the recommendation (rec) and the owner decides. Otherwise: keep watching, re-read at
    the decision's date or night."""
    dec, fw = card.get("decision") or {}, card.get("forward") or {}
    if is_due(card):
        return "Decision due: we recommend %s. Your call." % (rec or "you review it")
    when = ("re-read on %s" % day(dec["date"])) if dec.get("date") else ("re-read at night %d (%d of %d so far)" % (
        dec["at"], fw.get("k", 0), dec["at"])) if dec.get("at") else "keep watching"
    return "Nothing, keep watching; %s." % when


def majority_rec(card):
    """Keep if ahead on most forward nights, revert if behind on most (the pre-registered 'most' rule)."""
    fw = card.get("forward") or {}
    k, a = fw.get("k", 0), fw.get("ahead", 0)
    return "keeping it (better on %d of %d)" % (a, k) if a > k / 2 else "reverting it (better on only %d of %d)" % (a, k)


def verdict_rec(card):
    """The paired review rule (review_verdict) on the forward gains, oldest first, at the decision count."""
    v = review_verdict(forward_gains(card), (card.get("decision") or {}).get("at") or 10)
    return {"keep": "keeping it", "revert": "reverting it"}.get(v)


def ups(card):
    ms = card.get("marks") or []
    return sum(1 for m in ms if m["m"] == "+"), len(ms)


def watch(**k):
    return dict({"do": "Nothing, keep watching."}, **k)


def closed_lines(c, status, behind_what, rec=None):
    """A test's Status and Do once decided in versions.csv (DECIDED): the decision and its date lead the status; the Do
    keeps it and says what would reopen it: behind <behind_what> on most of the last <decision.at> nights flags it for
    review (red). Not decided: the status as is and the test's own Do (test_do with rec)."""
    at = (c.get("decision") or {}).get("at") or 7
    last = [m["m"] for m in (c.get("marks") or [])[-at:]]
    behind = sum(1 for m in last if m == "-")
    d = decided(c)
    trips = bool(last) and behind > len(last) / 2
    if trips:
        do = "Flag it for review: behind %s on %d of the last %d nights. Your call." % (behind_what, behind, len(last))
    elif d:
        do = "Keep it (%s %s). Nothing to decide unless it falls behind %s on most of the last %d nights (behind on %d now)." % (
            d[1], day(d[0]), behind_what, at, behind)
    else:
        do = test_do(c, rec)
    if d:
        status = "%s on %s. %s" % (d[1].capitalize(), day(d[0]), status)
    return {"status": status, "do": do, "worse": trips}


# ---- PROJECTIONS
def p_f1f2(c, today=None):
    return dict({"label": "Bench minutes projected first",
                 "what": "Whether projecting bench players' minutes first, before fitting the team's total, makes our points projections more accurate."},
                **closed_lines(c, test_status(c, "Better than the old way", "it misses by %s DraftKings points a player less",
                                              "it misses by %s DraftKings points a player more", "%.2f"), "the old way", majority_rec(c)))


def p_blend(c, today=None):
    at = (c.get("decision") or {}).get("at") or 7
    last = [m["m"] for m in (c.get("marks") or [])[-at:]]
    behind = sum(1 for m in last if m == "-")
    return dict({"label": "Blending our projection with Gajewski and RotoWire",
                 "what": "Whether the middle value of ours, Gajewski's and RotoWire's projections beats our projection on its own."},
                **closed_lines(c, test_status(c, "Better than ours alone", "the blend misses by %s DraftKings points a player less",
                                              "the blend misses by %s DraftKings points a player more", "%.2f"), "ours",
                               "keeping it (behind on only %d of the last %d)" % (behind, len(last))))


TIER_WHAT = " Tiers by projected minutes: Tier 1 27 or more, Tier 2 21 to 26, Tier 3 8 to 20, Tier 4 under 8."


def p_minutes(c, today=None):
    words, worse = era_compare(c, "%.1f", " minutes a player", "low", today=today)
    return watch(label="Minutes accuracy, ours against the sources",
                 what="How far each source's minutes projections miss, tier by tier: ours, Gajewski and RotoWire." + TIER_WHAT,
                 status=tier_status(c.get("tier_reads") or [], "%.2f")[0], worse=worse)


def p_ppm(c, today=None):
    words, worse = era_compare(c, "%.3f", " points a minute", "low", today=today)
    return watch(label="Scoring-rate accuracy, ours against the sources",
                 what="How far each source's DraftKings points-per-minute projections miss for players who played 10 or more minutes, tier by tier: ours, Gajewski and RotoWire." + TIER_WHAT,
                 status=tier_status(c.get("tier_reads") or [], "%.3f")[0], worse=worse)


def p_component(c, today=None):
    ms = c.get("marks") or []
    fw = [m["g"] for m in ms if m.get("forward") and m.get("g") is not None]
    back = [m for m in ms if not m.get("forward") and m.get("g") is not None]
    at = c.get("reread_at") or 10
    if fw:
        m = mean_se(fw)[0]
        s = "Since %s the weighted version misses by %.2f DraftKings points a player %s than the live blend, better on %d of %s; %s." % (
            day(c.get("forward_from") or "2026-12-08"), abs(m), "less" if m >= 0 else "more", sum(1 for v in fw if v > 0), nights_word(len(fw)),
            tag_words(tag(fw)))
    else:
        s = "No graded nights since %s yet." % day(c.get("forward_from") or "2026-12-08")
    if back:
        bm = mean_se([m["g"] for m in back])[0]
        s += " In a replay of %s to %s it was better on %d of %d nights, by about %.2f points a player%s." % (
            day(back[0]["date"]), day(back[-1]["date"]), sum(1 for m in back if m["g"] > 0), len(back), abs(bm), "" if bm >= 0 else " worse")
    return {"label": "Blend method: the middle value against weighted parts",
            "what": "Whether building the blend from each source's minutes and scoring rate, weighted by its past accuracy, would beat the live blend. Shadow only; nothing live changes.",
            "status": s, "do": "Nothing, keep watching; re-read at night %d (%d of %d so far)." % (at, len(fw), at)}


def lock_who(ks):
    names = [OBJ[k] for k in ks]
    return names[0] if len(names) == 1 else " and ".join(names) + " (tied)"


def p_lock(c, today=None):
    T, S = c.get("lock_totals") or {}, c.get("lock_same")
    if not T:
        return watch(label="Starters and outs at lock",
                     what="How often players each source projects to start end up barely playing, and how often players it has out play.",
                     status="No graded source nights yet.")
    R = lock_rates(T)
    parts, low_all, lows = [], True, []
    for m, a, b, name, short in LOCK_MEASURES:
        r = R[m]
        if r["US"] is None:
            continue
        parts.append("%s: ours %.1f%% (%d of %d), %s." % (name, r["US"], T["US"][b], T["US"][a], ", ".join(
            "%s %.1f%%" % (lab, r[k]) for k, lab in SOURCES[1:] if r[k] is not None)))
        best = min(v for v in r.values() if v is not None)
        who = [k for k, _ in SOURCES if r[k] is not None and r[k] <= best + 1e-9]
        lows.append((short, who))
        low_all &= "US" in who
    if low_all:
        tail = "We're lowest on all %d." % len(lows) if len(lows) > 2 else "We're lowest on both."
    else:
        tail = "Lowest: " + "; ".join("%s %s" % (short, lock_who(w)) for short, w in lows) + "."
    s = " ".join(parts) + " " + tail
    if S:
        s += (" Same players (the %d any source had Out or at 0 minutes; %d played 10+): ours had %d of those %d Out or at 0, %s; "
              "not listed: %s." % (S["n"], S["played"], S["US"]["out_played"], S["played"],
                                   ", ".join("%s %d" % (lab, S[k]["out_played"]) for k, lab in SOURCES[1:]),
                                   ", ".join("%s %d" % (lab, S[k]["nl_played"]) for k, lab in SOURCES)))
    return watch(label="Starters and outs at lock",
                 what="How often players each source projects to start end up barely playing, how often players it has out or at 0 minutes "
                      "play, and how often players it projects under 8 minutes play a lot: ours against Gajewski and RotoWire.",
                 status=s)


# ---- OWNERSHIP
def p_own_va(c, today=None):
    return {"label": "Ownership model: Gajewski's values plus game totals",
            "what": "Whether projecting ownership from Gajewski's player values and the game's betting total beats our old ownership model.",
            "status": test_status(c, "Better than the old model", "it misses popular players' ownership by %s percentage points less",
                                  "it misses popular players' ownership by %s percentage points more", "%.1f"),
            "do": test_do(c, majority_rec(c))}


def p_top8(c, today=None):
    rows = {r[0]: r for r in ((c.get("table") or {}).get("rows") or [])}
    parts = []
    for lab, name in (("Mains", "main contests"), ("Flagship", "flagships"), ("Small group", "the small group")):
        r = rows.get(lab)
        if r and r[1] != "0":
            parts.append("%s off by %s (too low on %s)" % (name, r[3], r[4]))
    up, n = ups(c)
    return watch(label="How concentrated the field's top 8 players are",
                 what="How far the simulated field's ownership of the 8 most-owned players is from the real field's, by contest type.",
                 status="Combined ownership of the top 8, in percentage points a night: %s. Lower is better. Main contests better than usual on %d of %d nights." % (
                     "; ".join(parts) or "no graded nights", up, n))


def p_top3(c, today=None):
    words, worse = era_compare(c, "%.0f", "%", "high", today=today)
    return watch(label="Finding the 3 most popular players",
                 what="How many of each contest's 3 most-owned players were also in our own top 3.",
                 status="We had %s. Higher is better." % words, worse=worse)


def p_grid(c, today=None):
    rows = (c.get("table") or {}).get("rows") or []
    cnt = lambda s: int(s.split(" ")[0]) if s and s[0].isdigit() else 0
    tot = sum(int(r[4]) for r in rows if r[4].isdigit())
    hit = sum(cnt(r[1 + i]) for i, r in enumerate(rows))
    era = dict(c.get("details") or []).get("Era", "").split(" (")[0]
    top = rows[-1] if rows else None
    s = ("%.0f%% of players landed in the ownership band we predicted (under 5%%, 5 to 20%%, over 20%%), over %s player-contests %s." % (
        100 * hit / tot, "{:,}".format(tot), era_span(era))) if tot else "No graded contests yet."
    if top and top[4].isdigit() and int(top[4]):
        s += " Of the players we put over 20%%, %s were." % top[3].split("(")[-1].rstrip(")")
    return watch(label="Ownership bands: predicted against real",
                 what="Whether players land in the ownership band we predicted: under 5%, 5 to 20%, or over 20%.", status=s + " Higher is better.")


def p_type(c, today=None):
    rows = (c.get("table") or {}).get("rows") or []
    names = {"main": "main contests", "flagship": "flagships", "qualifier": "qualifiers"}
    cur = current_era(today)
    names_e = [e[0] for e in ERAS]
    prior = names_e[names_e.index(cur) - 1] if names_e.index(cur) else None
    parts = []
    for t in ("main", "flagship", "qualifier"):
        v = {r[1]: r[2] for r in rows if r[0] == t}
        if v.get(cur):
            parts.append("%s %s%s" % (names[t], v[cur], (" (was %s)" % v[prior]) if prior and v.get(prior) else ""))
    return watch(label="Ownership miss by contest type",
                 what="How far our ownership projections miss for the popular players, contest by contest, by contest type.",
                 status="Average miss in percentage points %s (before: %s): %s. Lower is better." % (
                     era_span(cur), era_span(prior).replace("since", "from") if prior else "–", "; ".join(parts) or "no graded contests"))


def p_misses(c, today=None):
    rows = (c.get("table") or {}).get("rows") or []
    m = _re.match(r"(\d{4}-\d\d-\d\d)", c.get("read") or "")
    big = ", ".join("%s %s points %s owned than we projected" % (r[0], r[2].lstrip("+-"), "more" if r[2].startswith("+") else "less")
                    for r in rows[:2])
    sub = _re.search(r"Causes over (\d+) slates: (.*?)\.$", c.get("sub") or "")
    causes = (" Most common causes over %s nights: %s." % (sub.group(1), ", ".join(sub.group(2).split(", ")[:3]))) if sub else ""
    lag = (" %s is graded; its misses arrive with the next mirror grade run (11, 14, 16, 22 or 23 UTC) and the next results build." % day(c["lag"])) if c.get("lag") else ""
    return watch(label="Biggest ownership misses, last graded night",
                 what="The five players whose real ownership was furthest from our projection on the last graded night, and why.",
                 status=(("Biggest on %s: %s.%s" % (day(m.group(1)), big, causes)) if m and rows else "No graded night yet.") + lag)


# ---- FIELD SIMULATION
def p_pd(c, today=None):
    fw = c.get("forward") or {}
    d = decided(c)
    s = "The new field was closer to the real flagship field than the previous one on %d of %d nights; %s." % (
        fw.get("ahead", 0), fw.get("k", 0), tag_words(c.get("tag")))
    if d:
        do = ("Keep it. Its flagship check was read on %s and recorded only (its rule said go back to the previous flagship field; "
              "the newer flagship ownership target replaced that step). Nothing to decide." % day(d[0]))
    else:
        do = test_do(c, majority_rec(c))
    return {"label": "Simulated field: drawn from the player pool, with a popular core and copied lineups",
            "what": "Whether the way we simulate the other entrants' lineups looks more like the real field than the previous way.",
            "status": s, "do": do}


def p_mixture(c, today=None):
    w = [m["w"] for m in c.get("marks") or [] if m.get("w") is not None]
    s = test_status(c, "The equal mix ranked real results better than the live valuation", "%s better on a ranking score from -1 to 1",
                    "%s worse on a ranking score from -1 to 1", "%.2f")
    if w:
        s += " The weighted mix: better on %d of %d, %.2f %s on average." % (sum(1 for x in w if x > 0), len(w), abs(mean_se(w)[0]),
                                                                            "better" if mean_se(w)[0] >= 0 else "worse")
    return {"label": "Lineup values: mixing the sources' projections",
            "what": "Whether valuing lineups on a mix of ours, Gajewski's and RotoWire's projections (equal or weighted) orders real results better than the live valuation.",
            "status": s, "do": test_do(c, majority_rec(c))}


def p_overtrust(c, today=None):
    words, worse = era_compare(c, signed("%.1f points", "above", "below", "level"), "", "high", today=today)
    return watch(label="Does the sim trust our lineups too much?",
                 what="How our lineups scored against their projections, compared with how the field's lineups scored against theirs.",
                 status="Our lineups' score against their projections, compared with the field's: %s. Higher is better; below means the sim trusted ours too much." % words,
                 worse=worse)


def p_calib(c, today=None):
    cur = current_era(today)
    ms = c.get("marks") or []
    now = [m for m in ms if era_of(m["date"]) == cur]
    up_ = sum(1 for m in ms if m["m"] == "+")
    s = ("Our lineup values ranked real results in the right order on %d of %d nights %s." % (sum(1 for m in now if m["m"] == "+"), len(now), era_span(cur))
         if now else "No graded nights %s yet; before that, in the right order on %d of %d nights." % (era_span(cur), up_, len(ms)))
    p = _re.search(r"over (\d+) graded builds?: top 1% ([\d.]+)% vs ([\d.]+)%; cash ([\d.]+)% vs ([\d.]+)%", c.get("sub") or "")
    if p:
        hi = float(p.group(2)) > float(p.group(3)) and float(p.group(4)) > float(p.group(5))
        s += " Over %s builds our entries were predicted to finish top 1%% %s%% of the time and did %s%%; to cash %s%%, and did %s%%%s." % (
            p.group(1), p.group(2), p.group(3), p.group(4), p.group(5), ": the sim is too optimistic" if hi else "")
    return watch(label="Do the sim's lineup values match real results?",
                 what="Whether the lineups the sim values most really do better, and whether its predicted top-1% and cash rates come true.", status=s)


def p_bar(which):
    def f(c, today=None):
        words, worse = era_compare(c, signed("%.1f points", "above", "below"), "", "zero", today=today)
        near = sum(1 for m in c.get("marks") or [] if m["m"] == "+")
        return watch(label="Simulated %s against the real one" % which,
                     what="How close the score the sim says it takes to reach the %s is to the real contests' score." % which,
                     status="The simulated %s compared with the real one: %s. Closer is better: within 1.5 points on %d of %d nights." % (
                         which, words, near, len(c.get("marks") or [])), worse=worse)
    return f


def p_construction(c, today=None):
    words, worse = era_compare(c, signed("%.1f points", "more", "less"), "", "zero", today=today)
    near, n = ups(c)
    return watch(label="Simulated field's ownership against the real field",
                 what="How much total ownership the simulated field's lineups carry compared with the real field's lineups.",
                 status="Total ownership of the simulated field's lineups compared with the real ones: %s. Closer is better: within 10 points on %d of %d nights%s. Our bank and kept lineups are in the details." % (
                     words, near, n, era_near(c, today)), worse=worse)


def era_near(c, today=None):
    cur = [m for m in c.get("marks") or [] if era_of(m["date"]) == current_era(today)]
    return (" (%d of %d %s)" % (sum(1 for m in cur if m["m"] == "+"), len(cur), era_span(current_era(today)))) if cur else ""


# ---- BANK, CUT, FILL, SELECTION
def p_ap2(c, today=None):
    return {"label": "Autopilot, second version",
            "what": "Whether the newer Autopilot bank (a base draw plus popular-player busts and minutes surprises) holds more of each contest's real top 100 than the previous Autopilot.",
            "status": test_status(c, "Better than the previous Autopilot", "%s percentage points more of the real top 100 within one player",
                                  "%s percentage points less of the real top 100 within one player", "%.1f"),
            "do": test_do(c, verdict_rec(c))}


def p_draw(c, today=None):
    return dict({"label": "How the bank draws lineups",
                 "what": "Whether drawing the bank plainly, with a little noise on the projections, beats the old nine-way draw on real finishes."},
                **closed_lines(c, test_status(c, "Better than the old draw", "our lineups finish %s percentile points higher",
                                              "our lineups finish %s percentile points lower", "%.1f"), "the old draw", majority_rec(c)))


def p_cover(c, today=None):
    words, worse = era_compare(c, signed("%.1f points", "more", "less"), "", "high", today=today)
    return watch(label="Does the bank hold the lineups that win?",
                 what="How much of each big contest's real top 100 our bank holds or comes within 2 players of, against a random sample of the field.",
                 status="Share of each real top 100 our bank came close to, compared with a random sample of the field: %s. Higher is better." % words, worse=worse)


def p_cut(c, today=None):
    return {"label": "Cutting by how often a lineup cashes",
            "what": "Whether ranking the bank by how often each lineup cashes in the sim keeps better lineups than ranking by its value.",
            "status": test_status(c, "Better than ranking by value", "the kept lineups come close to %s percentage points more of the real top 100",
                                  "the kept lineups come close to %s percentage points less of the real top 100", "%.1f"),
            "do": test_do(c, verdict_rec(c))}


def p_keep(c, today=None):
    return {"label": "Keeping 2,000 lineups after the cut",
            "what": "Whether keeping 2,000 lineups after the cut, instead of 1,000, keeps more of the lineups that finish near the top.",
            "status": test_status(c, "Better than keeping 1,000", "the kept lineups come close to %s percentage points more of the real top 100",
                                  "the kept lineups come close to %s percentage points less of the real top 100", "%.1f"),
            "do": test_do(c, verdict_rec(c))}


def p_pool(c, today=None):
    words, worse = era_compare(c, signed("%.1f percentile points", "better", "worse"), "", "high", today=today)
    return watch(label="Kept lineups against the whole bank",
                 what="Whether the lineups we keep after the cut finish better than the whole bank they came from.",
                 status="Finish of the kept lineups compared with the whole bank: %s. Higher is better." % words, worse=worse)


def p_mains(c, today=None):
    return {"label": "Main contests: entering the best lineups first",
            "what": "Whether filling main contests with the best lineups by value first earns more than a random pick from the top half.",
            "status": test_status(c, "Better than a random top-half fill", "it wins $%s a night more", "it wins $%s a night less", "%.2f"),
            "do": test_do(c, verdict_rec(c))}


def p_fill(c, today=None):
    words, worse = era_compare(c, signed("$%.2f", "more", "less"), "", "high", today=today)
    return watch(label="Entered lineups against random picks",
                 what="Whether the lineups we enter win more than random lineups picked from the same kept pool.",
                 status="Winnings of our entered lineups compared with random picks, a night: %s. Higher is better." % words, worse=worse)


def p_flagship(c, today=None):
    return {"label": "Flagship contests kept small",
            "what": "Whether our few flagship entries a night finish as well as our main-contest entries.",
            "status": test_status(c, "Flagships finished better than our main entries", "%s percentile points better",
                                  "%s percentile points worse", "%.1f"),
            "do": test_do(c, majority_rec(c))}


def p_andone_puj(c, today=None):
    m = c.get("money") or {}
    a, f = m.get("andone") or [0, 0, 0], m.get("flagship") or [0, 0, 0]
    money = (" Money so far: the And-One lineups would have won $%.2f on $%.2f of fees; our flagship picks won $%.2f on $%.2f." % (a[0], a[1], f[0], f[1])) if a[2] and f[2] else ""
    return {"label": "Pull Up Jumper: lineups from the And-One",
            "what": "Whether lineups taken at random from the night's And-One entries finish as well in the Pull Up Jumper as the flagship's own picks.",
            "status": test_status(c, "The And-One lineups finished better", "%s percentile points better", "%s percentile points worse", "%.1f") + money,
            "do": "Nothing, keep watching; read it at the flagship review at %s flagship nights (%s so far)." % (c.get("flag_review") or 30, c.get("flag_nights", "–"))
                  if not is_due(c) else test_do(c, majority_rec(c))}


def p_rules(c, today=None):
    ms = c.get("marks") or []
    ok = sum(1 for m in ms if m["m"] == "+")
    last = ms[-1] if ms else None
    tail = (" The last checked night, %s, %s." % (day(last["date"]), "kept to the rules" if last["m"] == "+" else "was flagged: " + last.get("note", "")) if last else "")
    return watch(label="Contest mix against the rules",
                 what="Whether each night's contests and entries kept to the contest-selection rules and caps.",
                 status="%d of %d checked nights kept to the rules.%s" % (ok, len(ms), tail))


PLAIN = {"f1f2": p_f1f2, "blend": p_blend, "proj-minutes-tier": p_minutes, "proj-ppm": p_ppm, "proj-component": p_component,
         "proj-lock": p_lock,
         "own-va": p_own_va, "own-top8": p_top8, "own-top3": p_top3, "own-grid": p_grid, "own-type": p_type, "own-misses": p_misses,
         "field-pd": p_pd, "field-mixture": p_mixture, "field-overtrust": p_overtrust, "field-calib": p_calib,
         "field-bar-cash": p_bar("cash line"), "field-bar-top10": p_bar("top-10% line"), "field-construction": p_construction,
         "bank-ap2": p_ap2, "bank-draw": p_draw, "bank-cover": p_cover, "bank-cut-rank": p_cut, "cut-keep": p_keep, "cut-pool": p_pool,
         "fill-main-best": p_mains, "fill-vs-random": p_fill, "sel-flagship": p_flagship, "sel-rules": p_rules,
         "sel-andone-puj": p_andone_puj}
PLAIN_SECTIONS = None          # every card section (phase 2, 2026-12-09)


def plain(card, today=None):
    """{label, what, status, do, tone} for a card, or None when it has no plain lines (it renders as before)."""
    f = PLAIN.get(card.get("id"))
    if not f or card.get("hidden"):
        return None
    p = f(card, today)
    worse = p.pop("worse", False) or str(card.get("trend") or "").startswith("Trending worse") or reverse_proven(
        forward_gains(card) if card.get("kind") == "test" else [])
    p["tone"] = "worse" if worse else "due" if is_due(card) else ""
    return p


def add_plain(cards_doc, today=None, only=PLAIN_SECTIONS):
    """Writes each card's plain lines into it (sections in `only`; None = all). Returns the ids written."""
    done = []
    for s in (cards_doc or {}).get("sections", []):
        if only is not None and s["id"] not in only:
            continue
        for c in s.get("tests", []) + s.get("scoreboards", []):
            p = plain(c, today)
            if p:
                c.update(p)
                done.append(c["id"])
    return done


# ---- the tracker rows (Decisions due and Tracker): the same three lines ------------------------------------------------
# id -> (plain name, what it tracks, the unit of its count). The counts, reads and dates are the row's own (dk_results).
ARM_PLAIN = {
    "bank": ("How the bank draws lineups", "Whether drawing the bank plainly, with a little noise on the projections, beats the old nine-way draw.", "builds"),
    "green_core": ("Popular-core shadow on main contests", "Whether building main-contest lineups around the five most popular cores beats the page's own pick, on dollars and finish.", "main nights"),
    "flagship_pd_regate": ("Flagship check of the simulated field", "Whether the new simulated field matched the real flagship field better than the previous one over its first nights.", "flagship nights"),
    "mixture": ("Lineup values: mixing the sources' projections", "Whether valuing lineups on a mix of the sources' projections orders real results better than the live valuation.", "nights"),
    "autopilot": ("Autopilot step sizes", "How each step of the Autopilot bank (base, popular-player busts, minutes surprises) does against the base on finish and top-1% rate.", "builds"),
    "f8": ("Teammates sharing points in the sim", "Whether making teammates share a fixed pool of points in the sim beats the previous sim.", "nights"),
    "f6": ("Flagship field settings refit", "Whether the refitted flagship field settings match the real field's duplicate lineups better than the previous settings.", "nights"),
    "small_group": ("Small contests: a capped bet to gather data", "How our entries do in qualifiers, satellites, the Big Five, the Full Court Press and contests under 100 entries, under a nightly cap.", "small contests"),
    "t3": ("Flagship field leaning harder on popular players", "Whether the flagship (Pull Up Jumper) field drawn toward a steeper ownership target matches the real field better than before.", "nights"),
    "flag_best": ("Flagship contests: entering the best lineups first", "Whether filling flagships with the best lineups by their own payout beats a random pick from the top half.", "nights"),
    "fill_main": ("Random fill kept beside the best-first fill", "A random top-half fill re-run every night as the yardstick for entering the best lineups first in main contests.", None),
    "main_best": ("Main contests: entering the best lineups first", "Whether filling main contests with the best lineups first earns more than a random top-half pick.", "nights"),
    "keep2000": ("Keeping 2,000 lineups after the cut", "Whether keeping 2,000 lineups after the cut beats keeping 1,000.", "nights"),
    "cut_rank": ("Cutting by how often a lineup cashes", "Whether ranking by cash rate keeps better lineups than ranking by value.", "nights"),
    "ap2_paired": ("Autopilot, second version", "Whether the newer Autopilot bank beats the previous one, night by night.", "nights"),
    "own_va": ("Ownership model: Gajewski's values plus game totals", "Whether projecting ownership from Gajewski's player values and the game's betting total beats our old ownership model.", "Gajewski nights"),
    "flagship_review": ("Flagship contests kept small", "Whether our few flagship entries a night finish as well as our main entries.", "flagship nights"),
    "tiers": ("Projection groups re-check", "A scheduled re-check, after 20 nights, of the projected-minutes groups the cards grade by.", None),
    "f9_rerun": ("Salary in the ownership model, re-run", "Whether adding a salary term to the ownership model helps, re-run with 10 more nights per contest type.", None),
    "arm-minutes": ("Minutes accuracy, rotation players", "How far our minutes projections miss for rotation players (10 to 25 projected points).", None),
    "arm-per-minute": ("Points accuracy, stars", "How far our points projections miss for stars (25 or more projected points).", None),
    "arm-ownership": ("Ownership accuracy, popular players", "How far our ownership projections miss for the popular players.", None),
    "arm-field": ("Simulated score lines against real", "How far the sim's cash line and top-10% line sit from the real contests'.", None),
    "arm-results": ("Results: money", "Our net winnings a night over the last week of nights.", None),
}
ARM_CARD = {"bank": "bank-draw", "mixture": "field-mixture", "flagship_pd_regate": "field-pd", "main_best": "fill-main-best",
            "keep2000": "cut-keep", "cut_rank": "bank-cut-rank", "ap2_paired": "bank-ap2", "flagship_review": "sel-flagship",
            "own_va": "own-va"}
_CELL = r"([+-]?[\d.]+) ± ([\d.]+) \((\d+)\)"


def _vs(m, se, lower_better, what):
    """'0.03 better than <what>' / 'worse' / 'about the same as <what> (within noise)' from a paired mean and its SE."""
    if abs(m) <= 2 * se:
        return "about the same as %s (within noise)" % what
    good = (m < 0) == lower_better
    return "%.2f %s than %s" % (abs(m), "better" if good else "worse", what)


def arm_status(a, cards):
    aid, rd = a.get("id"), a.get("read") or ""
    c = cards.get(ARM_CARD.get(aid))
    if c and c.get("status"):
        return c["status"], c
    m = _re.match(r"last (\d+): " + _CELL + "(?: \\(([\\d.]+)%\\))?; LIVE − PREV " + _CELL + "; LIVE − RULER " + _CELL, rd.replace("LIVE ", "", 1)) \
        if aid in ("arm-minutes", "arm-per-minute", "arm-ownership") else None
    if m:
        unit = {"arm-minutes": "minutes a player", "arm-per-minute": "DraftKings points a player", "arm-ownership": "percentage points"}[aid]
        return ("Off by %s %s over the last %s nights; %s and %s. Lower is better." % (
            m.group(2), unit, m.group(1), _vs(float(m.group(6)), float(m.group(7)), True, "the previous version"),
            _vs(float(m.group(9)), float(m.group(10)), True, "the fixed benchmark"))), None
    m = _re.match(r"last (\d+): " + _CELL + r" \(" + _CELL + r"\)", rd) if aid == "arm-field" else None
    if m:
        f = signed("%.1f points", "above", "below")
        return ("Over the last %s nights the sim's cash line sat %s the real one and its top-10%% line %s. Closer is better." % (
            m.group(1), f(float(m.group(2))), f(float(m.group(5))))), None
    m = _re.match(r"last (\d+): " + _CELL + r" \(([+-]?[\d.]+)%\)", rd) if aid == "arm-results" else None
    if m:
        v = float(m.group(2))
        return "%s $%.2f a night over the last %s nights (return %s%%). Higher is better." % ("Won" if v >= 0 else "Lost", abs(v), m.group(1), m.group(5)), None
    m = _re.search(r"ahead on both \$ and finish pct on (\d+) so far \(need (\d+) of (\d+)\)", rd)
    if m:
        return "Ahead on both dollars and finish on %s of %s main nights; it needs %s of %s to pass." % (
            m.group(1), a.get("nights"), m.group(2), m.group(3)), None
    if a.get("nights") is not None and a.get("of"):
        return "%d of %d %s in so far; the review comes at %d." % (a["nights"], a["of"], ARM_PLAIN[aid][2] or "nights", a["of"]), None
    if a.get("review_date"):
        return "A scheduled review on %s." % day(a["review_date"]), None
    if a.get("status") == "SHADOW":
        return "Re-run on every build as the comparison for the best-first fill.", None
    return "Tracked; no count yet.", None


def arm_plain(a, cards):
    """{label, what, status, do, tone} for a tracker / decisions row, or None (it renders as before)."""
    aid = a.get("id")
    if aid not in ARM_PLAIN:
        return None
    label, what, _ = ARM_PLAIN[aid]
    status, c = arm_status(a, cards)
    due = a.get("status") == "AWAITING OPERATOR"
    if c is not None and c.get("do"):
        do = c["do"]
        if due and not decided(c) and not do.startswith("Decision due"):
            do = "Decision due on %s: re-read its card then and decide. Your call." % (day(a["review_date"]) if a.get("review_date") else "its count")
        tone = c.get("tone") or ("due" if due and not decided(c) else "")
    elif due:
        m = _re.search(r"on (\d+) so far \(need (\d+) of (\d+)\)", a.get("read") or "")
        rec = ("closing the test (ahead on both on only %s of %s; it needed %s)" % (m.group(1), m.group(3), m.group(2))
               if m and int(m.group(1)) < int(m.group(2)) else "keeping it" if m else None)
        do, tone = "Decision due: we recommend %s. Your call." % (rec or "reviewing it"), "due"
    elif a.get("review_date"):
        do, tone = "Nothing, keep watching; re-read on %s." % day(a["review_date"]), ""
    elif a.get("nights") is not None and a.get("of"):
        do, tone = "Nothing, keep watching; re-read at %d %s (%d of %d so far)." % (a["of"], ARM_PLAIN[aid][2] or "nights", a["nights"], a["of"]), ""
    else:
        do, tone = "Nothing, keep watching.", ""
    # a row's own "status" is its lifecycle (AWAITING OPERATOR, FORWARD TEST, ...), so the plain line is "plain_status"
    return {"label": label, "what": what, "plain_status": status, "do": do, "tone": tone}


def add_arm_plain(doc):
    """Writes the plain lines into every Decisions due and Tracker row it knows. Returns the ids written."""
    cards = {c["id"]: c for s in (doc.get("cards") or {}).get("sections", []) for c in s.get("tests", []) + s.get("scoreboards", [])}
    done = []
    for a in list(doc.get("decisions") or []) + list((doc.get("tracker") or {}).get("arms") or []):
        p = arm_plain(a, cards)
        if p:
            a.update(p)
            done.append(a["id"])
    return done


# ---- the sections ------------------------------------------------------------------------------------------------
def close(c):
    """A decided test (TO_SCOREBOARD, DECIDED) as a scoreboard: ADOPTED, its decision recorded with the versions.csv row, its
    marks still graded nightly as before."""
    d, tag_ = decided(c), DECIDED[c["id"]][0]
    c["stage"] = "ADOPTED"
    c["closed"] = {"date": d[0], "how": d[1], "version": tag_}
    dec = c.get("decision") or {}
    if not str(dec.get("action") or "").startswith("Closed"):
        c["decision"] = dict(dec, action="Closed: %s %s (versions.csv %s); flag for review if behind on most of the last %s nights. "
                                         "The test's rule was: %s" % (d[1], d[0], tag_, dec.get("at") or 7, dec.get("action")))
    return c


def sections(today=None, doc=None, recs=None, evals=None, slates=None, sel=None):
    doc = S.source_grades() if doc is None else doc
    slates = S.collect() if slates is None else slates
    recs = night_records() if recs is None else recs
    evals = E.read(E.EVAL) if evals is None else evals
    orows = own_rows()
    proj = {"id": "projections", "title": "Projections",
            "scoreboards": [proj_minutes_tier(doc, today), proj_ppm(doc, today), proj_component(doc, today), proj_lock_status(recs, today, doc), proj_team_totals(recs, today)],
            "tests": [f1f2_card(recs, today), blend_card(doc, today=today)]}
    own = {"id": "ownership", "title": "Ownership",
           "scoreboards": own_scoreboards(orows, (doc or {}).get("own_misses"), today),
           "tests": [own_va_card(doc, today)]}
    fld = {"id": "field", "title": "Field simulation",
           "scoreboards": field_scoreboards(evals, doc, today),
           "tests": [pd_card(today), mixture_card(doc, today)],
           "to_build": ["Still to build (not a test): simulate one shared field for the three cheap contests (And-One, Quarter "
                        "Jukebox, Dime Time), since their fields look alike, but score each with its own prize table, because "
                        "And-One pays much more to its top 1%. The Pull Up Jumper keeps its own field. The page already does this "
                        "(one main field for those contests, each contest scored on its own payout table), so only the graders "
                        "remain to be built."]}
    sl = bank_cover()
    bank = {"id": "bank", "title": "Bank", "scoreboards": [bank_cover_board(sl, today)], "tests": [ap2_card(sl, today), bank_draw_card(today, evals=E.without_hand_copies(evals))]}
    # cut, fill and selection as cards (the operator, 2026-12-04, item 6); the tracker no longer repeats them
    cut = {"id": "cut", "title": "Cut and keep",
           "scoreboards": [arm_board(slates, "pool", "diff", "cut-pool", "Kept minus bank, finish pct", "%+.1f",
                                     "the kept pool's mean real finish percentile minus the whole bank's, per slate (points)",
                                     "the scorecard's pool arm (dk_scorecard.py)", today)],
           "tests": [cut_card(today=today), keep_card(today=today)]}
    fill = {"id": "fill", "title": "Fill",
            "scoreboards": [arm_board(slates, "fill", "dollars", "fill-vs-random", "Entered minus random fills, $", "%+.2f",
                                      "our entered lineups' dollars minus random fills from the same kept pool, per slate",
                                      "the scorecard's fill arm (dk_scorecard.py)", today)],
            "tests": [main_best_card(today)]}
    selc = {"id": "selection", "title": "Contest selection", "scoreboards": [rules_board(sel, today)], "tests": [flagship_card(sel, today), andone_puj_card(sel, today)]}
    out = []
    for s in (proj, own, fld, bank, cut, fill, selc):
        s["scoreboards"] = [finish(c, today) for c in s["scoreboards"]]
        s["tests"] = [finish(c, today) for c in s["tests"]]
        closed = [close(c) for c in s["tests"] if c["id"] in TO_SCOREBOARD and decided(c)]
        s["tests"] = [c for c in s["tests"] if c not in closed]
        s["scoreboards"] = closed + s["scoreboards"]
        assert len(s["tests"]) <= 3, "process.md: at most 3 open tests per section (%s)" % s["id"]
        for c in s["tests"]:
            assert (c.get("decision") or {}).get("action"), "process.md: every test names the decision it drives (%s)" % c["id"]
        for c in s["scoreboards"] + s["tests"]:
            for m in c.get("marks", []):
                m["mark"] = MARK[m["m"]]
        out.append(s)
    return {"eras": [{"name": n, "from": lo, "to": hi, "what": w} for n, lo, hi, w in ERAS], "current_era": current_era(today), "sections": out}


def md_lines(doc):
    """The tracker.md body from the same cards."""
    out = []
    for s in doc["sections"]:
        out += ["## %s" % s["title"], ""]
        for kind, cs in (("Open tests", s["tests"]), ("Scoreboards", s["scoreboards"])):
            out += ["### " + kind, ""]
            for c in cs:
                head = "**%s**" % c["title"] + (" · %s" % c["stage"] if c.get("stage") else "") + (" · since %s" % c["since"] if c.get("since") else "")
                out.append("- " + head)
                out.append("  - " + c["trend"])
                strip = "".join(m["mark"] for m in c.get("marks", []))
                if strip:
                    out.append("  - Nights: %s" % strip)
                if c.get("read"):
                    out.append("  - " + c["read"] + ("; " + c["era_line"] if c.get("era_line") else ""))
                if c.get("sub"):
                    out.append("  - " + c["sub"])
                bt = c.get("backtest")
                if c.get("kind") == "test":
                    out.append("  - Backtest: %s" % (("n %d: %s (%s)" % (bt["n"], bt["result"], bt["ref"])) if bt else "none (forward test only)"))
                    fw, dec = c["forward"], c.get("decision") or {}
                    out.append("  - Forward: %d of %s; decision: %s" % (fw["k"], dec.get("at") or "–", dec.get("action")))
        if s.get("to_build"):
            out += ["", "### To build (not a test)", ""] + ["- " + x for x in s["to_build"]]
        out.append("")
    return out
