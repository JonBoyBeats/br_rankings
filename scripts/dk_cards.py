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
    return {"id": "proj-minutes-tier", "kind": "scoreboard", "title": "Minutes by tier, per source",
            "read": head, "era_line": comp, "marks": rows, "table": table,
            "mark_rule": "▲ ours' T1–T3 minutes MAE below the better source's that night (by 0.05+), ▼ above it.",
            "details": [["Tiers", "consensus projected minutes (median of ours and the sources): T1 27+, T2 21–26, T3 8–20, T4 <8"],
                        ["Rows", "each source on the players it lists; ours on the same slate's covered players, Out excluded"],
                        ["Source", "battle-royale-research dk_blend.tier_grades (aggregates in the mirror's dk_cbb_source_grades.json)"]]}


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
    return {"id": "proj-ppm", "kind": "scoreboard", "title": "Points per minute, rolling, per source",
            "read": head, "era_line": comp, "marks": rows, "table": tier_table(gs, "ppm", "%.3f", last=5),
            "mark_rule": "▲ ours' T1–T3 ppm MAE below the better source's that night (by 0.005+), ▼ above it.",
            "details": [["Rows", "players with 10+ actual minutes and that projection above 0 minutes"],
                        ["Rolling", "the table is the last 5 graded source slates"],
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


def lock_by_source(doc, last=None):
    """Starters and outs at lock, side by side per source (the hub for Jon, 2026-12-08; tracking only): from the graded
    source slates' lock aggregates (battle-royale-research dk_blend.lock_status; counts only). (i) projected 27+ minutes,
    played under 8; (ii) Out or 0 minutes, played 10+. ★ = the lowest rate that night (ties share it; 2+ sources measured)."""
    gs = [x for x in graded_blend(doc) if x.get("lock")]
    gs = gs[-last:] if last else gs

    def cells(L, a, b):
        rates = {k: L[k][b] / L[k][a] for k, _ in SOURCES if k in L and L[k][a]}
        best = min(rates.values()) if len(rates) >= 2 else None
        return ["%d/%d (%.0f%%)%s" % (L[k][b], L[k][a], 100 * rates[k], " ★" if best is not None and rates[k] <= best + 1e-12 else "")
                if k in rates else "–" for k, _ in SOURCES]
    rows = [[x["slate"]] + cells(x["lock"], "starters", "missed") + cells(x["lock"], "outs", "played") for x in gs]
    tot = {k: {f: sum(x["lock"].get(k, {}).get(f, 0) for x in gs) for f in ("starters", "missed", "outs", "played")} for k, _ in SOURCES}
    if gs:
        rows.append(["all %d" % len(gs)] + cells(tot, "starters", "missed") + cells(tot, "outs", "played"))
    stars = {k: [0, 0] for k, _ in SOURCES}
    for r in rows[:-1]:
        for j, (k, _) in enumerate(SOURCES):
            stars[k][0] += "★" in r[1 + j]
            stars[k][1] += "★" in r[1 + len(SOURCES) + j]
    cols = ["Night"] + ["%s: 27+ under 8" % lab for _, lab in SOURCES] + ["%s: Out/0 played 10+" % lab for _, lab in SOURCES]
    return {"columns": cols, "rows": rows, "totals": tot, "stars": stars,
            "note": ("missed / projected (rate); ★ lowest rate that night. Each source on the players it lists, ours on every "
                     "lock player; games final in the box cache. %d graded source slates." % len(gs)) if gs else None}


def proj_lock_status(recs, today=None, doc=None):
    rows = []
    for k, rs in sorted(recs.items()):
        outs = [r for r in rs if r.get("status") == "Out"]
        false_out = sum(1 for r in outs if (num(r.get("min")) or 0) > 0)
        st = [r for r in rs if r.get("status") != "Out" and (num(r.get("min_proj")) or 0) >= 27]
        miss = sum(1 for r in st if (num(r.get("min")) or 0) < 8)
        rate = miss / len(st) if st else None
        rows.append({"date": slate_date(k), "slate": k, "v": (100 * rate) if rate is not None else None,
                     "outs": len(outs), "false_out": false_out, "starters": len(st), "missed": miss})
    rows = scoreboard_marks(rows, "low", 0.5)
    head, comp = era_lines(rows, "%.1f%%", "projected starters (27+ min) who played under 8", today)
    cur = [r for r in rows if era_of(r["date"]) == current_era(today)] or rows[-5:]
    sub = "Outs at lock that played: %d of %d; starters under 8 minutes: %d of %d (%s)." % (
        sum(r["false_out"] for r in cur), sum(r["outs"] for r in cur), sum(r["missed"] for r in cur), sum(r["starters"] for r in cur),
        "this era" if era_of(cur[-1]["date"]) == current_era(today) else "last 5 slates") if cur else None
    tb = lock_by_source(doc)
    if tb["note"]:
        T, st = tb["totals"], tb["stars"]

        def rate(k, a, b):
            return ("%d/%d (%.1f%%)" % (T[k][b], T[k][a], 100 * T[k][b] / T[k][a])) if T[k][a] else "–"
        sub = (sub + " " if sub else "") + "By source, %s: 27+ under 8 — %s; Out/0 played 10+ — %s." % (
            tb["rows"][-1][0] + " source slates",
            ", ".join("%s %s, best %d" % (lab, rate(k, "starters", "missed"), st[k][0]) for k, lab in SOURCES),
            ", ".join("%s %s, best %d" % (lab, rate(k, "outs", "played"), st[k][1]) for k, lab in SOURCES))
    return {"id": "proj-lock", "kind": "scoreboard", "title": "Starters and outs at lock, by source",
            "read": head, "era_line": comp, "sub": sub, "marks": rows, "table": {k: tb[k] for k in ("columns", "rows", "note")} if tb["note"] else None,
            "mark_rule": "▲ the starters-missed rate below the season median (by 0.5 points), ▼ above.",
            "details": [["Starters", "our lock projection 27+ minutes, not Out; missed = under 8 actual minutes"],
                        ["Outs", "listed Out at lock; played = any actual minutes"],
                        ["By source", "ours, Gajewski, RotoWire side by side (the hub for Jon, 2026-12-08; tracking only): 27+ projected "
                                      "minutes who played under 8, and Out / 0 minutes who played 10+; counts per night, ★ the best rate"],
                        ["Source", "the night records (analysis/cbb/dk/<date>_<group>.csv); by source: battle-royale-research "
                                   "dk_blend.lock_status (aggregates in the mirror's dk_cbb_source_grades.json)"]]}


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


def f1f2_card(recs, today=None):
    rows = []
    for k, rs in sorted(recs.items()):
        if slate_date(k) < "2026-12-03":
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
                        ["Source", "the night records"]]}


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
    names = {r["contest_id"]: (r.get("contest"), num(r.get("entries"))) for r in E.read(E.EVAL)}
    out = []
    for r in E.own_grade_rows():
        if r["n"] < 100:
            continue
        nm, size = names.get(r["contest_id"], (None, None))
        # cls: the contest's class under today's rules (CT.CLASSES_FROM on every night), for the sim-input target
        cls = CT.contest_type(nm, size or r["n"], date=max(r.get("date") or "", CT.CLASSES_FROM))
        out.append(dict(r, type=CT.contest_type(nm, size or r["n"], date=r.get("date")), cls=cls, contest=nm))
    return out


# The sim's field-ownership target by field class (dk.html OWN_GAMMA, T3 live 2026-12-08): the flagship field (the Pull Up
# Jumper, and the small group, fielded as a flagship) draws toward ownTarget(own, 1.25); the mains toward the shown own.
OWN_GAMMA = {"flagship": 1.25}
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
        g_ = OWN_GAMMA.get(field_class(rs[0]))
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
        cards.append(own_miss_log(misses))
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
                        ["Target, flagship", "gamma 1.25 (T3, dk.html OWN_GAMMA / ownTarget): x = own ^ 1.25, scaled so the "
                                             "players sum to 800; any player over 100 set to 100 and the rest rescaled to "
                                             "800 − 100 x capped, repeated until none is over. own = the contest's logged "
                                             "projected ownership (the page applies it to the field file's own). T3 went live "
                                             "2026-12-08: earlier nights ran gamma 1 and are graded against the 1.25 target as it "
                                             "would have been"],
                        ["Target, small group", "the flagship's (gamma 1.25): dk.html profileAuto gives the small group the "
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


def own_miss_log(m):
    rows = [[x.get("name") or "–", x.get("team") or "–", "%+.1f" % x["miss"] if num(x.get("miss")) is not None else "–", x.get("primary") or "–"]
            for x in (m.get("misses") or [])[:5]]
    pc = m.get("primary_counts") or {}
    return {"id": "own-misses", "kind": "scoreboard", "title": "Nightly top-5 ownership misses",
            "read": "%s (slate %s): the five biggest misses, real − projected ownership." % (m.get("date"), m.get("slate")),
            "sub": ("Causes over %d slates: %s." % (m.get("slates", 0), ", ".join("%s %d" % (k, v) for k, v in sorted(pc.items(), key=lambda kv: -kv[1]) if v))) if pc else None,
            "marks": [], "table": {"columns": ["Player", "Team", "Miss", "Primary cause"], "rows": rows},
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
        fin = {n["date"]: n for n in R.finishes(R.my_rows(E.read(E.EVAL))).get("nights", [])}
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


def construction(today=None):
    rs = E.read(os.path.join(E.DK, "field_eval.csv"))
    by = defaultdict(lambda: defaultdict(list))
    for r in rs:
        if (num(r.get("lineups")) or 0) < 100:
            continue
        by["%s_%s" % (r["date"], r["draft_group"])][r["side"]].append(r)
    cols = (("dup_other", "duplicates %", 100.0), ("own_sum", "own-sum", 1.0), ("sal_mean", "salary", 1.0), ("top_own", "top owned %", 1.0))
    marks, table = [], []
    acc = defaultdict(lambda: defaultdict(list))
    for k in sorted(by):
        sides = by[k]
        real = sides.get("real") or []
        sim = [r for s, v in sides.items() if s != "real" for r in v]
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
    return {"id": "field-construction", "kind": "scoreboard", "title": "Field construction, sim vs real", "read": h, "era_line": c,
            "marks": marks, "table": {"columns": ["Era", "Measure", "Sim", "Real", "nights"], "rows": table,
                                      "note": "The P+D field is live from 2026-12-03; earlier nights are the server field."},
            "mark_rule": "▲ the sim's own-sum within 10 points of the real field's that night, ▼ further off.",
            "details": [["Rows", "field_eval.csv, contests of 100+ entries; sim = every non-real side logged that night"],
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
    return {"id": "field-mixture", "kind": "test", "stage": "FORWARD TEST", "title": "Mixture valuation: equal vs weighted",
            "since": "2026-11-28 (backfilled)", "marks": rows, "sub": sub, "backtest": None,
            "decision": {"at": 10, "action": "At 10 source slates: adopt the arm ahead of live on quintile ρ by rule 5 (weighted vs equal reported, not gated); "
                                             "retire both if neither is ahead on most."},
            "mark_rule": "▲ mixed − live quintile ρ > 0 that source slate (equal arm).",
            "details": [["Pre-registered", "equal 4d48bb61; weighted 2d133964"],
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


def bank_draw_card(today=None, data=None, evals=None):
    """The bank's draw (batch item 2, 2026-11-28): plain + projection noise k 0.5 minus the night's Draw-the-9 replay."""
    sl, miss, builds = S.bank_slates(evals) if data is None else data
    rows = [{"date": day, "slate": k, "g": x, "m": mark(x), "phase": "forward", "v": x} for k, day, x in sl]
    return {"id": "bank-draw", "kind": "test", "stage": "FORWARD TEST", "title": "Bank draw: plain + projection noise vs Draw-the-9",
            "since": S.BANK_FROM, "marks": rows, "backtest": None,
            "decision": {"at": S.BANK_REVIEW, "action": "PROVISIONAL; review at %d builds (now %d, batch item 2): the fallback is all plain (k 0)."
                                                       % (S.BANK_REVIEW, len(builds))},
            "mark_rule": "▲ the live bank's lineups ahead of the night's Draw-the-9 replay at lock on mean real finish percentile over the "
                         "slate's graded 100+ contests, ▼ behind.",
            "details": [["Version", "plain with Projection noise k 0.5 (Draw the 1)"],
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
# Every card's visible part is three lines, written here from the card's own stored numbers (its marks, forward count, tag
# and decision), never typed: WHAT it tracks, its STATUS in real units naming which way is better, and what to DO now.
# Codes (tiers, eras, rule-5 tags, ±) stay in the card's details. plain() reads only the finished card, so the same lines
# come out of a full build (dk_results.build) and of a patch of a stored results.json.
TAG_WORDS = {"PROVEN": "proven", "DIRECTIONAL": "likely real but not proven", "NOISE": "no clear difference yet"}
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
SWINGS = 2.0          # an era-to-era change inside 2 x its combined SE reads "within normal night-to-night swings"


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


def is_due(card):
    return str(card.get("trend") or "").startswith("DECISION DUE")


def era_compare(card, fmt, unit, lower_better=True, key="v", today=None):
    """(current mean, prior mean, the comparison in words, worse beyond swings?) from the card's marks by era, the same
    means as its era line."""
    cur = current_era(today)
    names = [e[0] for e in ERAS]
    prior = names[names.index(cur) - 1] if names.index(cur) else None
    be = by_era(card.get("marks") or [], key)
    m1, s1, n1 = mean_se(be.get(cur, []))
    m0, s0, n0 = mean_se(be.get(prior, [])) if prior else (None, None, 0)
    if not n1:
        return None, None, "no graded nights %s yet" % era_span(cur), False
    now = (fmt % m1) + unit
    if not n0:
        return m1, None, "%s %s" % (now, era_span(cur)), False
    a, b = fmt % m1, fmt % m0
    if a == b:
        return m1, m0, "%s %s (the same %s)" % (now, era_span(cur), era_span(prior)), False
    up = m1 > m0
    worse = up if lower_better else not up
    noise = s1 is not None and s0 is not None and abs(m1 - m0) <= SWINGS * math.sqrt(s1 ** 2 + s0 ** 2)
    words = "%s %s (was %s, %s): %s%s" % (now, era_span(cur), b + ("%" if unit == "%" else ""), era_span(prior).replace("since", "from"),
                                          "worse" if worse else "better", ", but within normal night-to-night swings" if noise else "")
    return m1, m0, words, worse and not noise


def forward_gains(card):
    return [m.get("g") for m in card.get("marks") or [] if m.get("phase") == "forward" and m.get("g") is not None]


def test_status(card, better, unit_pos, unit_neg, fmt):
    """'Better than X on a of k nights; on average <gain>; <tag in words>.' from the forward marks (the read line's numbers)."""
    fw = card.get("forward") or {}
    g = forward_gains(card)
    k, a = fw.get("k", 0), fw.get("ahead", 0)
    if not k:
        return "No graded nights yet."
    m = mean_se(g)[0]
    if m is None:
        return "%s on %d of %d nights." % (better, a, k)
    x = fmt % abs(m)
    gain = (unit_pos if m >= 0 else unit_neg) % x
    return "%s on %d of %d nights; on average %s; %s." % (better, a, k, gain, tag_words(card.get("tag")))


def test_do(card, rec=None, today=None):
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


def p_f1f2(c, today=None):
    return {"label": "Bench minutes projected first",
            "what": "Whether projecting bench players' minutes first, before fitting the team's total, makes our points projections more accurate.",
            "status": test_status(c, "Better than the old way", "it misses by %s DraftKings points a player less",
                                  "it misses by %s DraftKings points a player more", "%.2f"),
            "do": test_do(c, majority_rec(c))}


def p_blend(c, today=None):
    at = (c.get("decision") or {}).get("at") or 7
    last = [m["m"] for m in (c.get("marks") or [])[-at:]]
    behind = sum(1 for m in last if m == "-")
    rec = ("flagging it for review (behind on %d of the last %d)" % (behind, len(last)) if behind > len(last) / 2
           else "keeping it (behind on only %d of the last %d)" % (behind, len(last)))
    return {"label": "Blending our projection with Gajewski and RotoWire",
            "what": "Whether the middle value of ours, Gajewski's and RotoWire's projections beats our projection on its own.",
            "status": test_status(c, "Better than ours alone", "the blend misses by %s DraftKings points a player less",
                                  "the blend misses by %s DraftKings points a player more", "%.2f"),
            "do": test_do(c, rec)}


def p_minutes(c, today=None):
    _, _, words, worse = era_compare(c, "%.1f", " minutes a player", True, today=today)
    up, n = sum(1 for m in c.get("marks") or [] if m["m"] == "+"), len(c.get("marks") or [])
    return {"label": "Minutes accuracy, ours against the sources",
            "what": "How far our minutes projections miss for players we project 8 or more minutes, against Gajewski and RotoWire.",
            "status": "Our minutes are off by %s. Lower is better. We beat the better outside source on %d of %d nights." % (words, up, n),
            "do": "Nothing, keep watching.", "worse": worse}


def p_ppm(c, today=None):
    _, _, words, worse = era_compare(c, "%.3f", " points a minute", True, today=today)
    up, n = sum(1 for m in c.get("marks") or [] if m["m"] == "+"), len(c.get("marks") or [])
    return {"label": "Scoring-rate accuracy, ours against the sources",
            "what": "How far our DraftKings points-per-minute projections miss for players who played 10 or more minutes, against Gajewski and RotoWire.",
            "status": "Our scoring rate is off by %s. Lower is better. We beat the better outside source on %d of %d nights." % (words, up, n),
            "do": "Nothing, keep watching.", "worse": worse}


def p_component(c, today=None):
    ms = c.get("marks") or []
    fw = [m["g"] for m in ms if m.get("forward") and m.get("g") is not None]
    back = [m for m in ms if not m.get("forward") and m.get("g") is not None]
    at = c.get("reread_at") or 10
    if fw:
        m = mean_se(fw)[0]
        s = "Since %s the weighted version misses by %.2f DraftKings points a player %s than the live blend, better on %d of %s; %s." % (
            day(c.get("forward_from") or "2026-12-08"), abs(m), "less" if m >= 0 else "more", sum(1 for v in fw if v > 0), nights_word(len(fw)), tag_words(tag(fw)))
    else:
        s = "No graded nights since %s yet." % day(c.get("forward_from") or "2026-12-08")
    if back:
        bm = mean_se([m["g"] for m in back])[0]
        s += " In a replay of %s to %s it was better on %d of %d nights, by about %.2f points a player%s." % (
            day(back[0]["date"]), day(back[-1]["date"]), sum(1 for m in back if m["g"] > 0), len(back), abs(bm), "" if bm >= 0 else " worse")
    return {"label": "Blend method: the middle value against weighted parts",
            "what": "Whether building the blend from each source's minutes and scoring rate, weighted by its past accuracy, would beat the live blend. Shadow only; nothing live changes.",
            "status": s, "do": "Nothing, keep watching; re-read at night %d (%d of %d so far)." % (at, len(fw), at)}


def p_lock(c, today=None):
    _, _, words, worse = era_compare(c, "%.1f", "%", True, today=today)
    cur = [m for m in c.get("marks") or [] if era_of(m["date"]) == current_era(today)]
    outs = (" %d of %d players we listed Out played anyway." % (sum(m.get("false_out", 0) for m in cur), sum(m.get("outs", 0) for m in cur))) if cur else ""
    return {"label": "Starters and outs at lock",
            "what": "How often players we project to start (27 or more minutes) end up playing under 8 minutes, and how often players we list as Out play.",
            "status": "Projected starters who played under 8 minutes: %s. Lower is better.%s" % (words, outs),
            "do": "Nothing, keep watching.", "worse": worse}


PLAIN = {"f1f2": p_f1f2, "blend": p_blend, "proj-minutes-tier": p_minutes, "proj-ppm": p_ppm, "proj-component": p_component,
         "proj-lock": p_lock}
PLAIN_SECTIONS = ("projections",)


def plain(card, today=None):
    """{label, what, status, do, tone} for a card, or None when it has no plain lines (it renders as before)."""
    f = PLAIN.get(card.get("id"))
    if not f or card.get("hidden"):
        return None
    p = f(card, today)
    worse = p.pop("worse", False) or str(card.get("trend") or "").startswith("Trending worse")
    p["tone"] = "due" if is_due(card) else "worse" if worse else ""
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


# ---- the sections ------------------------------------------------------------------------------------------------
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
           "to_build": ["One shared field for And-One / Quarter Jukebox / Dime Time, with per-contest payout curves; "
                        "Pull Up Jumper separate (battle-royale-research contest_classes_2026-12-03.md)."]}
    sl = bank_cover()
    bank = {"id": "bank", "title": "Bank", "scoreboards": [bank_cover_board(sl, today)], "tests": [ap2_card(sl, today), bank_draw_card(today, evals=evals)]}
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
    selc = {"id": "selection", "title": "Contest selection", "scoreboards": [rules_board(sel, today)], "tests": [flagship_card(sel, today)]}
    out = []
    for s in (proj, own, fld, bank, cut, fill, selc):
        s["scoreboards"] = [finish(c, today) for c in s["scoreboards"]]
        s["tests"] = [finish(c, today) for c in s["tests"]]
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
