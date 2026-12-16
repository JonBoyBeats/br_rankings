"""The CBB Results data (2026-12-02, the operator's Results tab): one generated file, analysis/cbb/dk/results.json,
that the Results page reads, and that scorecard.md is rendered from (render_md), so the page and the md can't disagree.

  python3 scripts/dk_eval.py results      (writes results.json and scorecard.md; the nightly runs it via scorecard)

Sections (aggregates only; the site is public, dollars are fine; no per-player paid-source value, no username, no
entry id; our entries are "us"):
  meta        generated_at, graded slates, first / last slate
  decisions   every review with its trigger, count, status chip (DUE / SETTLING / PAUSED / DIRECTIONAL / PROVEN),
              review_date / stop_rule where known
  money       totals (fees, won, net, ROI), series (per night, cumulative net), by_type (main / flagship / qualifier,
              dk_contest_type; qualifier PAUSED from 2026-12-01), by_fee band, by_entries (1 / 2-19 / 20+ entries in a
              contest), by_week (ISO week), hand builds apart from the page's picks; selection: the contest mix per night
              against the operator's contest-selection rules (2026-12-02, 5d1d430), the flagships' realized and
              luck-removed ROI and finish pct vs mains (REVIEW at 30 flagship nights), the qualifier pause
  finishes    top-1% / top-10% / cash rate per entry against the field's expectation (1% / 10% / the contest's paid
              places over entries), per night and season; entered minus random kept fills (the fill arm's baseline)
  tracker     arms (the scorecard table as fields: LIVE / PREVIOUS / RULER mean, se, n per window; version, status,
              settling k of 7, the PREVIOUS-logged chip) and shadows (each scorecard section: title, status, headline,
              next review, and its md lines as collapsible research detail)

Our rows: eval.csv who=mine (money: dollars_back, fees per contest), the standings files (ranks, for finishes) and
eval.csv who=hand_entries (hand builds). The arm and shadow numbers are dk_scorecard.py's own computations."""
import csv, datetime as dt, glob, json, math, os, re, statistics as St
from collections import defaultdict

import dk_arms
import dk_cards
import dk_contest_type as CT
import dk_eval as E
import dk_scorecard as S

RESULTS = os.path.join(E.DK, "results.json")
TRACKER = os.path.join(E.DK, "tracker.md")
CARDED = {"blend"}     # decisions now drawn as cards (dk_cards.py); the tracker no longer repeats them
# own_va (2026-12-09, the owner via the hub): carded until due like the rows below; at its review count (10 Gajewski nights)
# it is listed under Decisions due; once its read is in versions.csv (dk_cards.DECIDED) it leaves for the scoreboards
PAUSED_TYPES = {"qualifier": "2026-12-01", "small": "2026-12-01"}      # the operator's hard pause on small-field contests
# The small group (the owner via the hub, 2026-12-07): qualifiers / satellites, the Big Five, the Full Court Press and
# anything under 100, back from PAUSED as a CAPPED data-gathering bet from SMALL_FROM (dk_contest_type.CLASSES_FROM; the
# pause ends the day before). SMALL_CAP: the owner's nightly cap (the hub, 2026-12-07 17:47Z), the one setting: each night
# at most 1 qualifier / satellite entry, 1 Full Court Press, 3 Big Five and 1 High Five entries (and, from 2026-12-09, 2 entries
# in a small, under-100 Quarter Jukebox: Jon via the hub), $73 of fees across the
# four (the High Five is graded with the mains but counted here). Any other small contest has no allowance, so it is over.
# The selection check flags a night over the fees or past any count; small play itself is not flagged. Graded apart from
# the mains and the Pull Up Jumper: finish percentile (primary), top-10% and dollars; reviewed at SMALL_REVIEW_AT small
# contests (qualifiers, Full Court Press, Big Five; by contest), when a small-field gamma can be fitted too.
SMALL_FROM = CT.CLASSES_FROM
SMALL_CAP = {"fees": 73.0, "entries": {"qualifier": 1, "full court press": 1, "big five": 3, "high five": 1, "quarter jukebox": 2}}
SMALL_REVIEW_AT = 30
KLASSES = ["main", "flagship", "qualifier", "small"]


def klass(r):
    """The Results tab's contest class (operator, 2026-12-04): dk_contest_type's three types, with its "qualifier" split
    into true qualifiers / satellites (by name) and small fields (any other contest under 100 entries). From 2026-12-07
    dk_contest_type calls the whole small group "small"; a qualifier / satellite in it is still labelled "qualifier"."""
    if r["type"] in ("qualifier", "small"):
        return "qualifier" if re.search(r"qualifier|satellite", r.get("contest") or "", re.I) else "small"
    return r["type"]
# The operator's contest-selection rules (2026-12-02; the study at br_rankings 5d1d430, contest_selection_2026-12-02.md)
RULES_FROM = "2026-12-02"
FLAGSHIP_TARGET, FLAGSHIP_MAX = 3, 4             # "about 3 entries a night": 5+ is sizing up, 0 is quitting
# Pull Up Jumper's own standard (operator, 2026-12-03): about 10 entries a night, no special tracking; its entries are
# checked against PUJ_MAX and left out of the other flagships' FLAGSHIP_MAX count
PUJ_TARGET, PUJ_MAX = 10, 12
PUJ = re.compile(r"pull up jumper", re.I)
FLAGSHIP_REVIEW_AT = 30                          # flagship nights
CS_JSON = os.path.join(E.DK, "contest_selection_2026-12-02", "cs.json")


# The scheduled reviews (the operator, 2026-12-04). COUNTED: (key, title, the scorecard line giving "k of N", the rule);
# reviews already drawn as cards (cash cut, Autopilot v2) are listed only once due. DATED: (key, date, title, card id or None).
COUNTED = [
    ("main_best", "Mains best first vs top-half random", r"## Mains best first.*?\n- Nights: (?P<n>\d+) of (?P<at>\d+)",
     "back to top-half random if it is ahead on dollars on 7+ of 10, or the mean is negative beyond 2 SE"),
    ("keep2000", "Keep 2,000 vs the keep-1,000 shadow", r"## Keep 2,000.*?\n- Slates: (?P<n>\d+) of (?P<at>\d+)",
     "back to keep 1,000 if the shadow is ahead on within 2 on 7+ of 10, or the mean is negative beyond 2 SE"),
    ("cut_rank", "Cut rank: cash % vs the board-value shadow", r"## Cut rank: cash %.*?\n- Slates: (?P<n>\d+) of (?P<at>\d+)",
     "back to board value if the shadow is ahead on within 2 on 7+ of 10, or the mean is negative beyond 2 SE"),
    ("f6", "F6: flagship P+D refit vs its previous constants", r"F6, the operator\)\n\n.*?Review at (?P<at>\d+) slates \(now (?P<n>\d+)\)",
     "revert to r 0.10, q 0.06 if PREVIOUS is closer on dup on 7 or more of 10"),
    ("t3", "T3: Pull Up Jumper field target (shown own ^ 1.05 from 12-10) vs PREVIOUS", r"## Pull Up Jumper field target.*?\n- Slates: (?P<n>\d+) of (?P<at>\d+)",
     "back to gamma 1 if PREVIOUS is closer on KS on 7 or more of 10, counting only nights from 12-10 (the new definition; PROVISIONAL)"),
    ("flag_best", "Flagship best first (own payout) vs top-half random", r"## Flagship best first.*?\n- Slates: (?P<n>\d+) of (?P<at>\d+)",
     "back to top-half random if the shadow is ahead on finish pct on 7+ of 10, or the mean is negative beyond 2 SE (PROVISIONAL)"),
    ("f8", "F8: teammate zero-sum in the sim vs PREVIOUS", r"F8, the operator\)\n\n.*?\n- Nights: (?P<n>\d+) of (?P<at>\d+)",
     "teamZS off if PREVIOUS is ahead on 7+ of 10, or the mean is negative beyond 2 SE"),
]
CARDED_UNTIL_DUE = {"cut_rank": "bank-cut-rank", "ap2_paired": "bank-ap2", "bank": "bank-draw", "keep2000": "cut-keep",
                    "main_best": "fill-main-best", "flagship_review": "sel-flagship", "own_va": "own-va"}
CARDED_ARMS = {"pool": "cut-pool", "fill": "fill-vs-random"}      # scorecard arms drawn as scoreboard cards (item 6, 2026-12-04)
# the blend's dated review (2026-12-05) is decided: ADOPTED 2026-12-08, Jon override of the 12-07 freeze (versions.csv)
DATED = [("flagship_pd_regate", "2026-12-09", "Flagship P+D re-gate (the first 5 P+D nights; read only: its revert to the redraw is superseded by T3, the hub 12-07)", "field-pd"),
         ("mixture", "2026-12-10", "Mixture valuation: equal vs weighted", "field-mixture"),
         ("tiers", "2026-12-16", "Tiers re-check (20 nights)", None),
         ("f9_rerun", "2026-12-16", "F9 rerun: salary-tier term in VA ownership (10 more nights a class)", None)]


def r2(x, k=2):
    return None if x is None else round(x, k)


def ms(vals):
    m, se, n = S.agg(vals)
    return {"mean": r2(m, 3), "se": r2(se, 3), "n": n}


# ---- money and finishes ------------------------------------------------------------------------------------------
def fee_band(fee):
    for lim, lab in ((0.25, "$0.25 or less"), (1, "$0.26-$1"), (5, "$1.01-$5"), (20, "$5.01-$20")):
        if fee <= lim + 1e-9:
            return lab
    return "over $20"


def entries_band(n):
    return "1 entry" if n <= 1 else "2-19 entries" if n < 20 else "20+ entries"


def roll(rows):
    fees = sum(r["fees"] for r in rows)
    won = sum(r["won"] for r in rows)
    return {"contests": len(rows), "entries": sum(r["lineups"] for r in rows), "fees": r2(fees), "won": r2(won),
            "net": r2(won - fees), "roi": r2((won - fees) / fees, 4) if fees else None}


def my_rows(evals):
    """One row per contest we entered: date, slate, type, fee, entries, lineups, fees, won (dollars back)."""
    out = []
    for r in evals:
        if r.get("who") != "mine" or not S.num(r.get("fees")):
            continue
        n, fee = int(S.num(r.get("entries")) or 0), S.num(r.get("fee")) or 0
        out.append({"date": r["date"], "slate": "%s_%s" % (r["date"], r["draft_group"]), "contest_id": r["contest_id"],
                    "contest": r["contest"], "type": CT.contest_type(r["contest"], n, date=r["date"], fee=r.get("fee"), contest_id=r["contest_id"]), "fee": fee, "size": n,
                    "lineups": int(S.num(r.get("lineups")) or 0), "fees": S.num(r["fees"]), "won": S.num(r.get("dollars_back")) or 0.0,
                    "field_cash": S.num(r.get("field_cash"))})
    return sorted(out, key=lambda r: (r["date"], r["slate"], r["contest_id"]))


def hand_rows(evals):
    return [{"slate": "%s_%s" % (r["date"], r["draft_group"]), "lineups": int(S.num(r.get("lineups")) or 0),
             "fees": S.num(r.get("fees")) or 0.0, "won": S.num(r.get("dollars_back")) or 0.0}
            for r in evals if r.get("who") == "hand_entries"]


def money(mine, hand):
    series, cum = [], 0.0
    by_slate = defaultdict(list)
    for r in mine:
        by_slate[r["slate"]].append(r)
    for sl in sorted(by_slate):
        x = roll(by_slate[sl])
        cum += x["net"]
        series.append(dict(x, slate=sl, date=sl.split("_")[0], cum_net=r2(cum)))

    def group(key, order=None, extra=None):
        g = defaultdict(list)
        for r in mine:
            g[key(r)].append(r)
        ks = order or sorted(g)
        return [dict(roll(g[k]), key=k, **(extra(k) if extra else {})) for k in ks if k in g]
    by_type = group(klass, KLASSES,
                    lambda k: {"paused": False, "paused_from": PAUSED_TYPES.get(k)} if k not in ("small", "qualifier") else
                    {"capped": True, "capped_from": SMALL_FROM, "paused_from": PAUSED_TYPES[k]})
    by_fee = group(lambda r: fee_band(r["fee"]), ["$0.25 or less", "$0.26-$1", "$1.01-$5", "$5.01-$20", "over $20"])
    by_entries = group(lambda r: entries_band(r["lineups"]), ["1 entry", "2-19 entries", "20+ entries"])
    by_week = group(lambda r: "%d-W%02d" % dt.date.fromisoformat(r["date"]).isocalendar()[:2])
    hf, hw = sum(h["fees"] for h in hand), sum(h["won"] for h in hand)
    hand_s = {"lineups": sum(h["lineups"] for h in hand), "fees": r2(hf), "won": r2(hw), "net": r2(hw - hf),
              "roi": r2((hw - hf) / hf, 4) if hf else None, "note": "Quick lineup hand builds, graded apart from the page's picks (also inside the totals)"}
    return {"totals": roll(mine), "series": series, "by_type": by_type, "by_fee": by_fee, "by_entries": by_entries,
            "by_week": by_week, "hand": hand_s}


def standings_files():
    files = {}
    for p in glob.glob(os.path.join(E.STANDINGS, "*.csv")):
        m = re.search(r"(\d{6,})", os.path.basename(p))
        if m:
            files[m.group(1)] = p
    return files


def finishes(mine):
    """Per contest from its standings: our entries' ranks against 1% / 10% / paid places of the field."""
    files = standings_files()
    per = defaultdict(lambda: defaultdict(float))
    per_type, per_date = defaultdict(lambda: defaultdict(float)), defaultdict(lambda: defaultdict(float))
    for r in mine:
        p = files.get(str(r["contest_id"]))
        if not p:
            continue
        entries, _ = E.standings(p)
        n = len(entries)
        if not n:
            continue
        ours = [e for e in entries if e["name"].lower().startswith(E.USER)]
        if not ours:
            continue
        paid = sum(1 for e in entries if r["field_cash"] is not None and e["points"] >= r["field_cash"])
        t1, t10 = math.ceil(0.01 * n), math.ceil(0.1 * n)
        for d in (per[r["slate"]], per_type[klass(r)], per_date[r["date"]]):
            d["entries"] += len(ours)
            d["top1"] += sum(e["rank"] <= t1 for e in ours)
            d["top10"] += sum(e["rank"] <= t10 for e in ours)
            d["cash"] += sum(e["rank"] <= paid for e in ours) if paid else 0
            d["exp_top1"] += len(ours) * t1 / n
            d["exp_top10"] += len(ours) * t10 / n
            d["exp_cash"] += len(ours) * (paid / n if paid else 0)
    fill = S.fill_arm()
    nights, tot = [], defaultdict(float)
    for sl in sorted(per):
        d = per[sl]
        e = d["entries"]
        for k, v in d.items():
            tot[k] += v
        g = sl.split("_")[1]
        fr = fill.get(g) or {}
        nights.append({"slate": sl, "date": sl.split("_")[0], "entries": int(e),
                       **{k: r2(d[k] / e, 4) for k in ("top1", "top10", "cash", "exp_top1", "exp_top10", "exp_cash")},
                       "vs_random_dollars": r2(fr.get("dollars")), "vs_random_pct": r2(fr.get("pct"), 1)})
    e = tot["entries"] or 1
    season = {"entries": int(tot["entries"]), **{k: r2(tot[k] / e, 4) for k in ("top1", "top10", "cash", "exp_top1", "exp_top10", "exp_cash")},
              "vs_random_dollars": ms([n["vs_random_dollars"] for n in nights]),
              "note": "rates per entry; exp = the field's rate (1% / 10% / paid places over entries); vs_random = entered minus random fills from the kept pool, $ per slate"}
    rates = lambda d: {"entries": int(d["entries"]), **{k: r2(d[k] / d["entries"], 4) for k in ("top1", "top10", "cash", "exp_top1", "exp_top10", "exp_cash")}}
    return {"season": season, "nights": nights, "by_type": {k: rates(v) for k, v in per_type.items()},
            "by_date": {k: rates(v) for k, v in per_date.items()}}


# ---- contest selection vs the rules ------------------------------------------------------------------------------
def finish_pcts(mine):
    """Per contest of ours: our entries' finish percentiles, (rank - 1) / (n - 1) on its standings (lower = better;
    the field's mean 0.50), the contest_selection study's finish pct."""
    files, out = standings_files(), {}
    for r in mine:
        p = files.get(str(r["contest_id"]))
        if not p:
            continue
        entries, _ = E.standings(p)
        n = len(entries)
        out[str(r["contest_id"])] = [(e["rank"] - 1) / max(1, n - 1) for e in entries if e["name"].lower().startswith(E.USER)]
    return out


def selection(mine, pcts, cs=None):
    """The contest mix against the operator's rules per night (fees by type, flagship entries, the shares of fees in
    mains / 1,000+ fields / 20+-entry contests / $0.26-$1 fees; nights from RULES_FROM flagged), the flagships'
    realized ROI, luck-removed ROI (the study's season figure, cs.json: cs.py needs the mirror's payout tables, so it
    is not re-run nightly) and finish pct against mains, and the qualifier pause."""
    if cs is None:
        cs = json.load(open(CS_JSON)) if os.path.exists(CS_JSON) else {}
    by = defaultdict(list)
    for r in mine:
        by[r["date"]].append(r)
    nights = []
    for d in sorted(by):
        rs = by[d]
        fees = sum(r["fees"] for r in rs)

        def share(f):
            return r2(sum(r["fees"] for r in rs if f(r)) / fees, 3) if fees else None
        ft = {t: r2(sum(r["fees"] for r in rs if klass(r) == t)) for t in KLASSES}
        fl = sum(r["lineups"] for r in rs if r["type"] == "flagship")
        puj = sum(r["lineups"] for r in rs if r["type"] == "flagship" and PUJ.search(r.get("contest") or ""))
        flags = []
        if RULES_FROM <= d < SMALL_FROM:      # the pause, 2026-12-01 to 2026-12-06
            if ft["qualifier"]:
                flags.append("qualifier entered (paused)")
            if ft["small"]:
                flags.append("small field entered (paused)")
        if d >= SMALL_FROM and SMALL_CAP:      # capped from 2026-12-07
            flags += cap_flags(rs)
        if d >= RULES_FROM:
            if fl - puj > FLAGSHIP_MAX:
                flags.append("flagship sized up (%d entries)" % (fl - puj))
            if puj > PUJ_MAX:
                flags.append("Pull Up Jumper sized up (%d entries)" % puj)
            if not fl:
                flags.append("no flagship (don't quit)")
        nights.append({"date": d, "fees": r2(fees), "fees_by_type": ft, "flagship_entries": fl, "puj_entries": puj,
                       "share_main": share(lambda r: r["type"] == "main"), "share_1000": share(lambda r: r["size"] >= 1000),
                       "share_20": share(lambda r: r["lineups"] >= 20), "share_low_fee": share(lambda r: fee_band(r["fee"]) == "$0.26-$1"),
                       "checked": d >= RULES_FROM, "flags": flags})

    def fp(rs):
        xs = [u for r in rs for u in pcts.get(str(r["contest_id"]), [])]
        return {"finish_pct": r2(St.mean(xs), 3) if xs else None, "entries": len(xs)}
    fls, mns = [r for r in mine if r["type"] == "flagship"], [r for r in mine if r["type"] == "main"]
    per = [{"slate": k, "date": k[:10], "flagship": fp([r for r in fls if r["slate"] == k])["finish_pct"],
            "mains": fp([r for r in mns if r["slate"] == k])["finish_pct"]} for k in sorted({r["slate"] for r in fls})]
    c = ((cs.get("cuts") or {}).get("type") or {}).get("flagship") or {}
    flagship = dict(roll(fls), nights=len({r["slate"] for r in fls}), review_at=FLAGSHIP_REVIEW_AT, target=FLAGSHIP_TARGET,
                    luck_removed={"roi": c.get("lr_roi"), "lr80": c.get("lr80"), "nights": c.get("nights"), "as_of": "5d1d430"},
                    flagship=fp(fls), mains=fp(mns), slates=per)
    qs = [r for r in mine if klass(r) == "qualifier" and PAUSED_TYPES["qualifier"] <= r["date"] < SMALL_FROM]
    sm = [r for r in mine if klass(r) == "small" and PAUSED_TYPES["small"] <= r["date"] < SMALL_FROM]
    qual = {"paused_from": PAUSED_TYPES["qualifier"], "paused_to": SMALL_FROM, "contests_since": len(qs), "fees_since": r2(sum(r["fees"] for r in qs)),
            "small_since": len(sm), "small_fees_since": r2(sum(r["fees"] for r in sm))}
    return {"rules_from": RULES_FROM, "nights": nights, "flagship": flagship, "qualifier": qual, "small": small_group(mine, pcts)}


def cap_kind(r):
    """The cap's bucket for a contest of ours from SMALL_FROM: qualifier / full court press / big five / high five, "other"
    for any other small contest, None outside the cap (mains, flagships)."""
    nm = (r.get("contest") or "").lower()
    if CT.HIGH_FIVE.search(nm):
        return "high five"
    if klass(r) not in ("small", "qualifier"):
        return None
    for k in ("full court press", "big five", "quarter jukebox"):
        if k in nm:
            return k
    return "qualifier" if re.search(r"qualifier|satellite", nm) else "other"


def cap_flags(rs):
    """A night's flags against SMALL_CAP: past any count, any other small contest, or the fees across them over the cap."""
    n, fees, out = defaultdict(int), 0.0, []
    for r in rs:
        k = cap_kind(r)
        if k:
            n[k] += r["lineups"]
            fees += r["fees"]
    for k, lim in SMALL_CAP["entries"].items():
        if n[k] > lim:
            out.append("%s past the cap (%d entries of %d)" % (k, n[k], lim))
    if n["other"]:
        out.append("small contest outside the cap list (%d entries)" % n["other"])
    if fees > SMALL_CAP["fees"] + 1e-9:
        out.append("small group and High Five over the cap ($%.2f of $%.2f)" % (fees, SMALL_CAP["fees"]))
    return out


def small_group(mine, pcts):
    """The small group from SMALL_FROM (the capped bet), graded apart: finish percentile (primary; lower = better, the
    field's 0.50), the top-10% rate against the field's, and dollars; the review count toward SMALL_REVIEW_AT contests."""
    rs = [r for r in mine if klass(r) in ("small", "qualifier") and r["date"] >= SMALL_FROM]
    files, top10, exp10, n_e = standings_files(), 0, 0.0, 0
    for r in rs:
        p = files.get(str(r["contest_id"]))
        if not p:
            continue
        entries, _ = E.standings(p)
        n = len(entries)
        ours = [e for e in entries if e["name"].lower().startswith(E.USER)]
        if not n or not ours:
            continue
        t10 = math.ceil(0.1 * n)
        top10 += sum(e["rank"] <= t10 for e in ours)
        exp10 += len(ours) * t10 / n
        n_e += len(ours)
    xs = [u for r in rs for u in pcts.get(str(r["contest_id"]), [])]
    return dict(roll(rs), since=SMALL_FROM, cap=SMALL_CAP, review_at=SMALL_REVIEW_AT, nights=len({r["date"] for r in rs}),
                finish_pct=r2(St.mean(xs), 3) if xs else None, graded_entries=n_e,
                top10=r2(top10 / n_e, 4) if n_e else None, exp_top10=r2(exp10 / n_e, 4) if n_e else None)


def cap_text():
    c = SMALL_CAP
    return ("%s; $%.0f of fees across them (the owner, 2026-12-07; the High Five graded with the mains, counted here; any other small contest is over)" % (
        ", ".join("%d %s" % (v, k) for k, v in c["entries"].items()), c["fees"])) if c else "not set"


def small_swap_line(rows=None):
    """The small group's late swap (2026-12-07, logging only; dk_eval.py smallswap, small_swap.csv)."""
    rows = (E.read(E.SMALL_SWAP) if os.path.exists(E.SMALL_SWAP) else []) if rows is None else rows
    g = [r for r in rows if r.get("entered_finish") not in (None, "") and r.get("noswap_finish") not in (None, "")]
    if not rows:
        return "- Small-group late swap (logged from 2026-12-07; dk_eval.py smallswap): none logged yet."
    d = [float(r["entered_finish"]) - float(r["noswap_finish"]) for r in g]
    return ("- Small-group late swap (logged from 2026-12-07; dk_eval.py smallswap): %d contests logged (%d with standings loaded, %d swap steps "
            "accepted), %d graded: entered minus no swap, finish pct %s, $%s." % (
                len(rows), sum(1 for r in rows if str(r.get("standings_loaded")) == "1"), sum(int(r.get("swaps") or 0) for r in rows), len(g),
                "%+.3f" % St.mean(d) if d else "–", "%+.2f" % sum(float(r["entered_dollars"]) - float(r["noswap_dollars"]) for r in g) if g else "–"))


def selection_lines(sel):
    if not sel or not sel["nights"]:
        return []
    f, q, sm = sel["flagship"], sel["qualifier"], sel["small"]
    lr = f["luck_removed"]
    pc = lambda x: "–" if x is None else "%+.0f%%" % (100 * x)
    out = ["## Contest selection vs the rules (operator, 2026-12-02)", "",
           "- Flagships: %d nights; REVIEW at %d flagship nights (now %d). Realized ROI %s on $%.0f fees; luck-removed %s (80%%: %s) "
           "at 5d1d430 over %s nights (contest_selection_2026-12-02/cs.json, not re-run nightly). Finish pct (lower = better; field 0.50): "
           "flagships %s (%d entries) vs mains %s (%d)." % (
               f["nights"], f["review_at"], f["nights"], pc(f["roi"]), f["fees"] or 0,
               "–" if lr["roi"] is None else "%+.0f%%" % lr["roi"],
               "–" if not lr["lr80"] else "%+.0f to %+.0f" % tuple(lr["lr80"]), lr["nights"] if lr["nights"] is not None else "–",
               "–" if f["flagship"]["finish_pct"] is None else "%.2f" % f["flagship"]["finish_pct"], f["flagship"]["entries"],
               "–" if f["mains"]["finish_pct"] is None else "%.2f" % f["mains"]["finish_pct"], f["mains"]["entries"]),
           "- Small group (qualifiers / satellites, the Big Five, the Full Court Press and anything under 100): a CAPPED data-gathering bet "
           "from %s (the owner via the hub, 2026-12-07; paused from %s until %s: %d qualifiers and %d other small entered, $%.2f). Since %s: %d contests "
           "of %d for the review (when a small-field gamma can be fitted too), %d nights, $%.2f fees, $%.2f won (net %s); finish pct %s "
           "(primary; %d graded entries, field 0.50); top-10%% %s vs the field's %s. Nightly cap: %s." % (
               sm["since"], q["paused_from"], SMALL_FROM, q["contests_since"], q.get("small_since", 0), (q["fees_since"] or 0) + (q.get("small_fees_since") or 0),
               sm["since"], sm["contests"], sm["review_at"], sm["nights"], sm["fees"] or 0, sm["won"] or 0, "–" if sm["net"] is None else "%+.2f" % sm["net"],
               "–" if sm["finish_pct"] is None else "%.2f" % sm["finish_pct"], sm["graded_entries"],
               "–" if sm["top10"] is None else "%.0f%%" % (100 * sm["top10"]), "–" if sm["exp_top10"] is None else "%.0f%%" % (100 * sm["exp_top10"]),
               cap_text()), "",
           small_swap_line(), "",
           E.swap_money_line(), "",
           "The rules (br_rankings 5d1d430; rule 1 revised 2026-12-07): 1 the small group (qualifiers included) is a capped data-gathering bet, graded apart; 2 marginal volume to mains / 1,000+ fields / 20+-entry "
           "contests / $0.26-$1 fees; 3 flagships small, about %d entries a night (don't size up, don't quit), Pull Up Jumper about %d "
           "(operator, 2026-12-03); 4 watch the flagship finish pct against mains; 5 lean into And-One, especially its larger-field "
           "versions (its top-1%% share of the pool steepens with size; our mains top-1%% rate is about 2.3x the field's, DIRECTIONAL; "
           "operator, 2026-12-03, BRR contest_classes_2026-12-03.md). Nights from %s are checked; a flag is a qualifier "
           "or small-field contest entered (12-02 to 12-06, the pause), the nightly cap broken (from 2026-12-07: a count past 1 qualifier / 1 Full Court Press / 3 Big Five / 1 High Five / 2 small Quarter Jukebox entries, any other small contest, or over $73 across them), other flagship entries over %d, Pull Up Jumper entries over %d, or no flagship. Fees $ by type; shares are of "
           "the night's fees; flagship entries include Pull Up Jumper's (in brackets)." % (
               FLAGSHIP_TARGET, PUJ_TARGET, sel["rules_from"], FLAGSHIP_MAX, PUJ_MAX), "",
           "| Night | Main $ | Flagship $ | Qualifier $ | Small field $ | Flagship entries | Mains | 1,000+ | 20+ entries | $0.26-$1 | Check |",
           "|---|---|---|---|---|---|---|---|---|---|---|"]
    for n in sel["nights"]:
        t = n["fees_by_type"]
        out.append("| %s | %.2f | %.2f | %.2f | %.2f | %d (%d) | %s | %s | %s | %s | %s |" % (
            n["date"], t["main"] or 0, t["flagship"] or 0, t["qualifier"] or 0, t.get("small") or 0, n["flagship_entries"], n.get("puj_entries", 0),
            *("–" if n[k] is None else "%.0f%%" % (100 * n[k]) for k in ("share_main", "share_1000", "share_20", "share_low_fee")),
            "; ".join(n["flags"]) or "ok" if n["checked"] else "before the rules"))
    return out


# ---- tracker -----------------------------------------------------------------------------------------------------
def window_fields(name, part):
    xs = [x for x in (s["arms"].get(name) for s in part) if x]
    if name in ("minutes", "per-minute", "ownership"):
        o = {k: ms([x[k] for x in xs]) for k in ("live", "prev", "ruler", "d_prev", "d_ruler")}
        if name == "ownership":
            o.update({k: ms([x.get(k) for x in xs]) for k in ("live_off", "prev_off", "ruler_off")})
        o["ruler_backfilled"] = any(x.get("backfilled") for x in xs)
        return o
    if name == "field":
        return {"cash": ms([x["cash"] for x in xs]), "top10": ms([x["top10"] for x in xs])}
    if name == "pool":
        return {"diff": ms([x["diff"] for x in xs])}
    if name == "fill":
        return {"dollars": ms([x["dollars"] for x in xs]), "pct": ms([x["pct"] for x in xs]), "fee_pct": ms([x.get("fee") for x in xs])}
    if name == "results":
        return {"net": ms([x["net"] for x in xs]), "roi": ms([x["roi"] for x in xs])}
    return {}


def arms_rows(slates, arms, today):
    last = slates[-S.LAST:]
    out = []
    for name, arm in S.ARM_OF.items():
        v, since, k, status = S.settling(arm, slates, arms, today)
        chk = S.pair_check(name, arm, slates, arms, today)
        wins = []
        for wname, part in (("last %d" % len(last), last), ("season %d" % len(slates), slates)):
            wins.append({"window": wname, "cells": S.window_cells(name, part), "fields": window_fields(name, part)})
        out.append({"arm": name, "headline": S.HEAD[name], "version": v["tag"] if v else None, "since": since,
                    "status": status, "settled_k": k, "settle_n": S.LAST, "windows": wins, "prev_check": chk,
                    "prev_chip": (None if not chk else "no PREVIOUS column" if "no PREVIOUS column" in chk
                                  else re.search(r"PREVIOUS logged on (\d+ of \d+)", chk).group(1) + " PREV logged" if "PREVIOUS logged on" in chk
                                  else "PREVIOUS due")})
    return out


def split_sections(lines, area):
    """Section dicts from md lines: a new one at each ## / ### heading (text before the first heading: its own)."""
    secs, cur = [], None
    for ln in lines:
        if ln.startswith("## ") or ln.startswith("### "):
            cur = {"area": area, "title": ln.lstrip("#").strip(), "level": 2 if ln.startswith("## ") else 3, "md": [ln]}
            secs.append(cur)
        else:
            if cur is None:
                cur = {"area": area, "title": None, "level": 0, "md": []}
                secs.append(cur)
            cur["md"].append(ln)
    return secs


def first_line(md):
    for ln in md[1:]:
        if ln.strip() and not ln.startswith("|"):
            return ln.strip()
    return None


# ---- decisions ---------------------------------------------------------------------------------------------------
def chip(n, at, status=None):
    if status and "PAUSED" in status.upper():
        return "PAUSED"
    if status == "SHADOW":
        return "SHADOW"
    if n is None or at is None:
        return status or "SETTLING"
    return "DUE" if n >= at else "SETTLING"


def find(md_all, pat):
    m = re.search(pat, md_all)
    return m


def decisions(md_all, srcdoc, sel=None):
    out = []

    def add(key, title, n, at, trigger, status=None, stop_rule=None, review_date=None):
        out.append({"key": key, "title": title, "n": n, "of": at, "trigger": trigger, "chip": chip(n, at, status),
                    "status": status, "stop_rule": stop_rule, "review_date": review_date})
    m = find(md_all, r"review at (\d+) counted slates \(now (\d+)\)")
    if m:
        add("blend", "Source blend: 7-slate review (candidates: live blend, S1, MEAN_PPM, MEDIAN_PPM)", int(m.group(2)), int(m.group(1)),
            "counted source slates (files loaded on the page)", stop_rule="reverted if the blend is behind on most; the strengths candidate ahead by rule 5 becomes the projection candidate")
    va = (srcdoc or {}).get("own_va") or {}
    if va:
        add("own_va", "Ownership VA (+ Gajewski value) vs V0", va.get("n", 0), va.get("review_at", 10),
            "Gajewski slates with real ownership", stop_rule="rule 5 on chalk MAE; VB / VC head to head")
    m = find(md_all, r"(\d+) of (\d+) \(need 7 of 10\)")
    if m:
        add("green_core", "Green-core shadow (mains): top-5 green cores vs the page's pick", int(m.group(2)), 10,
            "counted main slates; ahead on both $ and finish pct on %s so far (need 7 of 10)" % m.group(1),
            stop_rule="PROVEN needs ahead on both on 7 of 10")
    m = find(md_all, r"review on dollars at (\d+) graded main slates \(now (\d+)\)")
    if m:
        # retired as a forward test 2026-12-04 (the operator): mains fill best first; top-half random is its nightly shadow
        add("fill_main", "Previous: mains top-half random, nightly shadow of best-first", None, None,
            "re-run on every build (fill_shadow_rand) and graded in 'Mains best first vs top-half random'", status="SHADOW",
            stop_rule="graded against best first: back to top-half random if it is ahead on dollars on 7+ of 10 nights")
    m = find(md_all, r"live bank .*?review at (\d+) builds \(now (\d+)\)")
    if m:
        add("bank", "Bank: plain + projection noise vs Draw-the-9", int(m.group(2)), int(m.group(1)), "graded builds",
            stop_rule="fallback all plain (k 0)")
    m = find(md_all, r"Review the step sizes at (\d+) nights \(now (\d+)\)")
    if m:
        add("autopilot", "Autopilot step yield", int(m.group(2)), int(m.group(1)), "graded autopilot builds",
            stop_rule="each step's size reviewed against base on finish pct and top-1%")
    if sel:
        f = sel["flagship"]
        add("flagship_review", "Flagships small (about %d a night): luck-removed ROI and finish pct vs mains" % FLAGSHIP_TARGET,
            f["nights"], f["review_at"], "flagship nights (season)",
            stop_rule="REVIEW at %d flagship nights: size up, hold or quit on luck-removed ROI and finish pct vs mains "
                      "(contest-selection rules, 5d1d430)" % f["review_at"])
        sm = sel["small"]
        add("small_group", "Small group (qualifiers / satellites, Big Five, Full Court Press, under 100): capped data-gathering bet",
            sm["contests"], sm["review_at"], "small contests since %s" % sm["since"],
            stop_rule="REVIEW at %d small contests on finish pct (primary), top-10%% and dollars; a small-field gamma fitted then; "
                      "nightly cap: %s" % (sm["review_at"], cap_text()))
    # the reviews with a count (the operator, 2026-12-04): DUE when the count reaches its review, so the Due section fires
    for key, title, pat, rule in COUNTED:
        m = re.search(pat, md_all, re.S)
        if m:
            add(key, title, int(m.group("n")), int(m.group("at")), "graded nights toward the review", stop_rule=rule)
    order = {"DUE": 0, "SETTLING": 1, "PAUSED": 3, "SHADOW": 2}
    return sorted(out, key=lambda d: (order.get(d["chip"], 2), -(d["n"] or 0) / (d["of"] or 1)))


# ---- the document ------------------------------------------------------------------------------------------------
# ---- NBA (2026-12-11, the owner's batch 2 item 2.4) --------------------------------------------------------------
# DK_SPORT=nba python3 scripts/dk_eval.py results: analysis/nba/dk/results.json and scorecard.md, from NBA's own eval.csv
# (dk_eval.py nightly), fill_shadow_eval.csv (fillshadow), swap_grades.csv (swaps) and own_eval.csv. Aggregates only, as
# CBB's: money (P&L), finishes, the fill shadow (entered vs the value-order replay and the projection-order shadow arm),
# late swap, and the ownership chalk band. No arms table, decisions or cards: NBA has no versioned arms yet.
NBA_FILL_ARMS = ("fill_shadow_valorder", "fill_shadow_projorder")
# Partial builds (2026-12-15, the hub): analysis/nba/dk/partial_builds.json, {"<date>_<group>": why}, nights entered
# without the normal build. Their money counts; they are kept out of the finishes, the fill shadow, late swap, the
# ownership band and the hand steps here, and out of nba_dk_classic's own grade and noise fit.
NBA_PARTIAL_FILE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "analysis", "nba", "dk", "partial_builds.json")
NBA_PARTIAL = json.load(open(NBA_PARTIAL_FILE)) if os.path.exists(NBA_PARTIAL_FILE) else {}


def nba_fill_shadow(rows=None):
    """Per night, entered against each NBA fill arm on the real standings, every contest both were graded in: dollars
    (the arm scaled to the entered count) and mean finish pct (lower = better); the projection-order arm's counter."""
    rows = (E.read(E.FILL_SHADOW_EVAL) if os.path.exists(E.FILL_SHADOW_EVAL) else []) if rows is None else rows
    by = defaultdict(lambda: defaultdict(dict))
    for r in rows:
        by["%s_%s" % (r["date"], r["draft_group"])][r["contest_id"]][r["who"]] = r
    nights = []
    for k, cs in sorted(by.items()):
        n = {"slate": k}
        for a in NBA_FILL_ARMS:
            full = [c for c in cs.values() if "entered" in c and a in c]
            if not full:
                n[a] = None
                continue
            sc = lambda c: S.num(c["entered"]["lineups"]) / S.num(c[a]["lineups"]) if S.num(c[a]["lineups"]) else 1
            w = sum(S.num(c["entered"]["lineups"]) for c in full)
            n[a] = {"contests": len(full), "lineups": int(w),
                    "entered_dollars": r2(sum(S.num(c["entered"]["dollars"]) for c in full)),
                    "arm_dollars": r2(sum(S.num(c[a]["dollars"]) * sc(c) for c in full)),
                    "entered_finish": r2(sum(S.num(c["entered"]["finish_pct"]) * S.num(c["entered"]["lineups"]) for c in full) / w, 4),
                    "arm_finish": r2(sum(S.num(c[a]["finish_pct"]) * S.num(c["entered"]["lineups"]) for c in full) / w, 4)}
            n[a]["arm_minus_entered"] = r2(n[a]["arm_dollars"] - n[a]["entered_dollars"])
        nights.append(n)
    po = [n["fill_shadow_projorder"] for n in nights if n.get("fill_shadow_projorder")]
    return {"nights": nights, "projorder": {"nights": len(po), "ahead": sum(1 for x in po if x["arm_minus_entered"] > 0),
                                            "behind": sum(1 for x in po if x["arm_minus_entered"] < 0),
                                            "dollars": ms([x["arm_minus_entered"] for x in po]),
                                            "finish": ms([x["arm_finish"] - x["entered_finish"] for x in po])}}


def nba_swaps(rows=None):
    """Late swap graded (swap_grades.csv): per night and in all, accepted and not-taken swaps, the player in minus the
    player out in DraftKings points."""
    rows = (E.read(E.SWAP_GRADES) if os.path.exists(E.SWAP_GRADES) else []) if rows is None else rows
    def agg(rs):
        g = [S.num(r["gain_actual"]) for r in rs if S.num(r.get("gain_actual")) is not None]
        return {"swaps": len(g), "in_won": sum(1 for x in g if x > 0), "gain": ms(g)}
    out = {"season": {}, "nights": []}
    for lab, v in (("accepted", "1"), ("not_taken", "0")):
        out["season"][lab] = agg([r for r in rows if r.get("accepted") == v])
    for sl in sorted({"%s_%s" % (r["date"], r["draft_group"]) for r in rows}):
        rs = [r for r in rows if "%s_%s" % (r["date"], r["draft_group"]) == sl]
        out["nights"].append({"slate": sl, **{lab: agg([r for r in rs if r.get("accepted") == v]) for lab, v in (("accepted", "1"), ("not_taken", "0"))}})
    return out


def nba_own(rows=None):
    """The ownership grade's chalk band (dk_eval CHALK_OWN, the CBB headline): players with max(projected, actual) at or
    over 15%, MAE in points, the share off by CHALK_OFF+ and the bias (actual minus projected), per night and in all."""
    rows = (E.read(E.OWN_EVAL) if os.path.exists(E.OWN_EVAL) else []) if rows is None else rows
    def band(rs):
        b = [(S.num(r["own_proj"]), S.num(r["own_actual"])) for r in rs if S.num(r.get("own_proj")) is not None and S.num(r.get("own_actual")) is not None]
        b = [(p, a) for p, a in b if max(p, a) >= E.CHALK_OWN]
        if not b:
            return {"n": 0, "mae": None, "off": None, "bias": None}
        return {"n": len(b), "mae": r2(St.mean(abs(a - p) for p, a in b)), "off": r2(sum(1 for p, a in b if abs(a - p) >= E.CHALK_OFF) / len(b), 4),
                "bias": r2(St.mean(a - p for p, a in b))}
    nights = defaultdict(list)
    for r in rows:
        nights["%s_%s" % (r["date"], r["draft_group"])].append(r)
    return {"season": band(rows), "nights": [dict(band(v), slate=k) for k, v in sorted(nights.items())]}


# The NBA hand steps (2026-12-11, the hub: no BRR_TOKEN, so the bank, ETR's own grade, the noise fit and the fill shadow run
# in the NBA morning report, not the nightly workflow). A graded night missing one of them is a RED line with its reason,
# as CBB's graded build without its shadow is.
def nba_hand_red(slates, dk=None):
    dk = dk or E.DK
    cl = os.path.join(dk, "..", "dk_classic")
    on = lambda f: {"%s_%s" % (r["date"], r["draft_group"]) for r in E.read(os.path.join(cl, f))}
    own, fit = on("own_grade.csv"), on("noise_fit.csv")
    red = []
    for sl in slates:
        bank = os.path.exists(os.path.join(dk, "builds", "dk_bank_%s.json" % sl))
        if not bank:
            red.append({"slate": sl, "step": "bank", "why": "no banked build (python3 scripts/nba_dk_bank.py --write)"})
        if sl not in own:
            red.append({"slate": sl, "step": "own", "why": "ETR's Own not graded (python3 scripts/nba_dk_classic.py own)"})
        if sl not in fit:
            red.append({"slate": sl, "step": "fit", "why": "the noise fit not run (python3 scripts/nba_dk_classic.py fit)"})
        if not os.path.exists(os.path.join(dk, "fill_shadow", sl + ".json")):
            red.append({"slate": sl, "step": "fill_shadow", "why": "graded build without its fill shadow (DK_SPORT=nba python3 scripts/dk_fill_shadow.py)"
                        if bank else "no fill shadow: no banked build to replay"})
    return red


def build_nba(today=None):
    evals = E.read(E.EVAL) if os.path.exists(E.EVAL) else []
    mine = my_rows(evals)
    slates = sorted({r["slate"] for r in mine})
    meta = {"sport": "nba", "title": "NBA DraftKings results", "generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            "nights": len(slates), "first": slates[0] if slates else None, "last": slates[-1] if slates else None}
    sl = lambda r: "%s_%s" % (r["date"], r["draft_group"])
    full = lambda path: [r for r in (E.read(path) if os.path.exists(path) else []) if sl(r) not in NBA_PARTIAL]
    return {"meta": meta, "money": money(mine, hand_rows(evals)), "finishes": finishes([r for r in mine if r["slate"] not in NBA_PARTIAL]),
            "fill_shadow": nba_fill_shadow(full(E.FILL_SHADOW_EVAL)), "swaps": nba_swaps(full(E.SWAP_GRADES)), "ownership": nba_own(full(E.OWN_EVAL)),
            "hand_steps": nba_hand_red([x for x in slates if x not in NBA_PARTIAL]),
            "partial": [{"slate": x, "why": NBA_PARTIAL[x]} for x in slates if x in NBA_PARTIAL]}


def f_money(x):
    return "-" if x is None else ("-$%.2f" % -x if x < 0 else "$%.2f" % x)


def nba_md(doc):
    m, f, fs, sw, ow = doc["meta"], doc["money"], doc["finishes"], doc["swaps"], doc["ownership"]
    t = f["totals"]
    out = ["# DraftKings NBA scorecard", "",
           "%d graded nights (%s to %s). Generated by `DK_SPORT=nba python3 scripts/dk_eval.py results` with results.json; "
           "do not edit by hand." % (m["nights"], m["first"] or "-", m["last"] or "-"), "",
           "## Hand steps", "",
           "The NBA morning report's hand steps for each graded night: bank, ETR's Own graded (own), the noise fit (fit) and "
           "the fill shadow. A missing one is RED with its reason.", ""]
    red = doc.get("hand_steps") or []
    out += ["- **RED** %s %s: %s" % (r["slate"], r["step"], r["why"]) for r in red] or ["- All in for the %d graded nights%s." % (m["nights"] - len(doc.get("partial") or []), " (partial builds aside)" if doc.get("partial") else "")]
    out += ["", "## Money", "",
           "- Season: %d contests, %d entries, fees %s, won %s, net %s, ROI %s" % (t["contests"], t["entries"], f_money(t["fees"]), f_money(t["won"]),
                                                                                f_money(t["net"]), "-" if t["roi"] is None else "%+.1f%%" % (100 * t["roi"])), ""]
    if f["series"]:
        out += ["| Night | Contests | Entries | Fees | Won | Net | Cumulative |", "|---|---|---|---|---|---|---|"]
        out += ["| %s | %d | %d | %s | %s | %s | %s |" % (r["slate"], r["contests"], r["entries"], f_money(r["fees"]), f_money(r["won"]), f_money(r["net"]), f_money(r["cum_net"]))
                for r in f["series"]]
        out.append("")
    out += ["- Partial build %s (money only; out of every section below and the hand steps): %s" % (p["slate"], p["why"]) for p in doc.get("partial") or []]
    if doc.get("partial"):
        out.append("")
    s = fs["season"]
    out += ["## Finishes", "", "- Per entry: top 1%% %s (field %s), top 10%% %s (field %s), cash %s (field %s); %d entries" % (
        s.get("top1"), s.get("exp_top1"), s.get("top10"), s.get("exp_top10"), s.get("cash"), s.get("exp_cash"), s.get("entries") or 0), ""]
    out += ["## Fill: projection order (shadow) and the value-order replay", "",
            "Entered (the live NBA fill, sim value order) against fill_shadow_projorder (the same fill, the mains best first by "
            "projection order, CBB's FILL_PROJ; a shadow, not live) and fill_shadow_valorder (the replay of the live fill: equal to "
            "entered when the page's state was rebuilt exactly). Dollars: the arm scaled to the entered count; finish pct: lower is better.", ""]
    po = doc["fill_shadow"]["projorder"]
    out.append("- Projection order minus entered: %d nights, ahead %d, behind %d; $ %s a night; finish pct %s" % (
        po["nights"], po["ahead"], po["behind"], fms(po["dollars"]), fms(po["finish"], 4)))
    for n in doc["fill_shadow"]["nights"]:
        for a in NBA_FILL_ARMS:
            x = n.get(a)
            if x:
                out.append("- %s %s: %d contests, %d lineups; entered %s, arm %s (%s); finish %.4f vs %.4f" % (
                    n["slate"], a, x["contests"], x["lineups"], f_money(x["entered_dollars"]), f_money(x["arm_dollars"]),
                    f_money(x["arm_minus_entered"]), x["entered_finish"], x["arm_finish"]))
    out.append("")
    out += ["## Late swap", ""]
    for lab in ("accepted", "not_taken"):
        x = sw["season"][lab]
        out.append("- %s: %d swaps graded, the player in outscored the player out on %d; %s DK points a swap" % (
            lab.replace("_", " "), x["swaps"], x["in_won"], fms(x["gain"])))
    out.append("")
    o = ow["season"]
    out += ["## Ownership: the chalk band", "",
            "- Players at 15%%+ projected or actual: n %d, MAE %s points, off by 10+ %s, bias (actual − projected) %s" % (
                o["n"], o["mae"], o["off"], o["bias"]), ""]
    return out


def fms(x, k=2):
    """A ms() summary as text: mean ± SE (n)."""
    if not x or x.get("n", 0) == 0 or x.get("mean") is None:
        return "-"
    return ("%+." + str(k) + "f ± %s (n %d)") % (x["mean"], "-" if x.get("se") is None else ("%." + str(k) + "f") % x["se"], x["n"])


def build(slates=None, arms=None, today=None):
    if E.NBA:
        return build_nba(today)
    slates = S.collect() if slates is None else slates
    arms = arms or dk_arms.load()
    today = today or dt.datetime.now(dt.timezone.utc).date().isoformat()
    if not slates:
        return {"meta": {"sport": "cbb", "title": "CBB DraftKings results", "generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "nights": 0},
                "decisions": [], "tracker": {"arms": [], "shadows": []}, "scorecard": {"head": ["Scorecard: no graded slates yet"], "arms": []}}
    last = slates[-S.LAST:]
    head = ["# DraftKings CBB scorecard", "",
            "%d graded slates (%s to %s); last %d: %s to %s. LIVE = what ran that night; PREVIOUS = the arm's version before "
            "its last change, logged the same nights; RULER = %s (frozen). Cells: mean over slates ± SE (slates). "
            "PREVIOUS and RULER: their own level on the slates that logged them; LIVE − X: paired per slate on the rows both "
            "logged, the comparison to read (negative = LIVE better for the MAE arms). Version: live today, with its last-changed date; "
            "status counts the graded slates under it. "
            "* = ruler backfilled (157021, 157024, 157026: the live model was the ruler's). Generated by "
            "`python3 scripts/dk_eval.py scorecard`." % (len(slates), slates[0]["slate"], slates[-1]["slate"], len(last),
                                                        last[0]["slate"], last[-1]["slate"], S.RULER), ""]
    arm_list = arms_rows(slates, arms, today)
    srcdoc = S.source_grades()
    evals = E.read(E.EVAL)
    mine = my_rows(evals)
    # hand copies (contests_supplement.json hand_copy, e.g. 2026-12-09 198662106): in the money and fees, out of the
    # finish-pct reviews (flagships vs mains), which judge the page's fills
    sel = selection(mine, finish_pcts(E.without_hand_copies(mine)))
    # fill_shadow / main_best / cut / keep / wucap (2026-12-04 tidy-up): written by dk_scorecard but missing here, so their
    # sections and RED lines never reached scorecard.md or the Results tab
    parts = [("standings", S.unlisted_standings_lines()), ("sources", S.source_lines()), ("over_trust", S.over_trust_lines()), ("fill", S.fill_type_lines()), ("fill_shadow", S.fill_shadow_lines()),
             ("main_best", S.main_best_lines()), ("cut", S.cut_shadow_lines()), ("keep", S.keep_shadow_lines()), ("e2", S.e2_shadow_lines()),
             ("vapd", S.vapd_lines()), ("f6", S.f6_shadow_lines()), ("t3", S.t3_shadow_lines()), ("gamma", S.gamma_dial_lines()), ("flag_best", S.flag_best_lines()), ("fillrank", S.fillrank_lines()), ("small_rules", S.small_rules_lines()), ("andone_split", S.andone_split_lines()), ("tier_a", S.tier_a_lines()), ("f8", S.f8_shadow_lines()), ("pd_field", S.pd_field_lines()),
             ("bank", S.bank_lines()), ("wucap", S.wucap_lines()), ("autopilot", S.autopilot_lines()), ("core_shadow", S.core_shadow_lines()), ("selection", selection_lines(sel))]
    notes = ("Notes: the field arm's top-1% line is not logged (eval.csv keeps the winning score, top 10% and cash); "
             "the field, pool and fill arms read LIVE only in the table (fill and bank PREVIOUS: their own sections below/above). Results: read over 20+ nights only.")
    shadows = []
    for area, ls in parts:
        for sec in split_sections(ls, area):
            if sec["title"] is None and not any(x.strip() for x in sec["md"]):
                continue
            sec["headline"] = first_line(sec["md"]) if sec["title"] else (next((x for x in sec["md"] if x.strip()), None))
            sec["research_detail"] = area in ("research", "sources") or sec["level"] == 3
            shadows.append(sec)
    md_all = "\n".join(x for _, ls in parts for x in ls)
    sc = {"head": head, "arms": arm_list, "sections": shadows, "notes": notes}
    dec = decisions(md_all, srcdoc, sel)
    mon, fin = money(mine, hand_rows(evals)), finishes(mine)
    mon["selection"] = sel
    pr = dk_cards.ap2_paired()
    dec.append({"key": "ap2_paired", "title": "Autopilot v2 vs Autopilot (previous), paired", "n": len(pr), "of": dk_cards.AP2_REVIEW,
                "trigger": "paired v2 slates (ap2_paired.csv)", "chip": chip(len(pr), dk_cards.AP2_REVIEW), "status": None,
                "stop_rule": "keep v2 unless previous is ahead on within 1 on 7+ of 10, or the mean is negative beyond 2 SE", "review_date": None})
    dec = [d for d in dec if d["key"] not in CARDED_UNTIL_DUE or d["chip"] == "DUE"]       # the card shows it until then
    doc = conform(sc, dec, mon, fin, slates, last)
    doc["cards"] = dk_cards.sections(today=today, doc=srcdoc, evals=evals, slates=slates, sel=sel)
    reviews_dated(doc, today)
    drop_decided(doc)
    dk_cards.add_plain(doc["cards"], today)          # the plain-English lines, after the dated reviews (display only)
    dk_cards.add_arm_plain(doc)                      # and on the Decisions due / Tracker rows
    return doc


def drop_decided(doc):
    """A Decisions due row whose card is already decided in versions.csv (dk_cards.DECIDED: the bank draw and bench minutes
    first, kept 2026-12-09) leaves the list: the card itself sits in its section's scoreboards. Returns the ids dropped."""
    cards = {c["id"]: c for s in (doc.get("cards") or {}).get("sections", []) for c in s.get("tests", []) + s.get("scoreboards", [])}
    gone = [a["id"] for a in doc.get("decisions") or [] if CARDED_UNTIL_DUE.get(a["id"]) in cards and dk_cards.decided(cards[CARDED_UNTIL_DUE[a["id"]]])]
    doc["decisions"] = [a for a in doc.get("decisions") or [] if a["id"] not in gone]
    return gone


def reviews_dated(doc, today):
    """The dated reviews (the operator, 2026-12-04). A carded item gets the date on its card's decision and joins the Due list
    from 2 days before; any other is a tracker row with its review_date (the page pins it as due from 2 days before)."""
    cards = {c["id"]: c for sec in (doc.get("cards") or {}).get("sections", []) for c in sec.get("tests", [])}
    for key, date, title, cid in DATED:
        a = {"id": key, "title": title, "status": "FORWARD TEST", "chip": "review " + date, "read": "scheduled review",
             "review_date": date, "source": "the operator's review schedule (2026-12-04)"}
        if cid and cid in cards:
            cards[cid].setdefault("decision", {})["date"] = date
            days = (dt.date.fromisoformat(date) - dt.date.fromisoformat(today)).days
            read = dk_cards.decided(cards[cid])
            if read:            # already read and recorded in versions.csv (2026-12-09, the hub): a tracker row, not a decision
                doc["tracker"]["arms"].append(dict(a, status="ADOPTED-monitoring", chip="read " + read[0], review_date=None,
                                                   read="see its card: " + cards[cid]["title"]))
            elif days <= 2:
                doc["decisions"].append(dict(a, status="AWAITING OPERATOR", chip="DUE " + date, read="see its card: " + cards[cid]["title"]))
        else:
            doc["tracker"]["arms"].append(a)


# ---- the shared schema (results_schema.md, c2d1617) ---------------------------------------------------------------
STATUS_OF = {"DUE": "AWAITING OPERATOR", "SETTLING": "FORWARD TEST", "PAUSED": "PARKED", "SHADOW": "SHADOW"}


def week_monday(d):
    x = dt.date.fromisoformat(d)
    return (x - dt.timedelta(days=x.weekday())).isoformat()


def group(g, label=None):
    return {"label": label or g["key"], "entries": g["entries"], "fees": g["fees"], "won": g["won"], "net": g["net"], "roi": g["roi"],
            **({"note": "PAUSED from %s" % g["paused_from"]} if g.get("paused") else
               {"note": "CAPPED from %s (PAUSED from %s until then)" % (g["capped_from"], g["paused_from"])} if g.get("capped") else {})}


CLASS_LABEL = {"main": "Mains", "flagship": "Flagship", "qualifier": "Qualifiers / satellites", "small": "Small field"}
CLASS_WHAT = {"main": "And-One, Quarter Jukebox, Dime Time; the High Five from %s" % SMALL_FROM,
              "flagship": "Pull Up Jumper (to %s also the Big Five and High Five of 100+)" % SMALL_FROM,
              "qualifier": "contests named qualifier or satellite, paused from %s; from %s in the small group and its cap, labelled apart" % (PAUSED_TYPES["qualifier"], SMALL_FROM),
              "small": "the rest of the small group from %s (qualifiers / satellites are labelled apart, inside the same cap): the Big Five, the Full Court Press, anything under 100; a capped "
                       "data-gathering bet, graded apart (finish pct, top-10%%, dollars; review at %d contests). Before: any other contest "
                       "under 100, paused from %s" % (SMALL_FROM, SMALL_REVIEW_AT, PAUSED_TYPES["small"])}
# The Results tab's order (operator, 2026-12-04): season P&L, then by contest class, then nightly, then the rest
LAYOUT = ["season", "classes", "nightly", "decisions", "cards", "tracker", "research"]


def classes(mon, fin):
    """Money and finishes per contest class (mains / flagship / other), the same rows as the season totals."""
    ft, out = fin.get("by_type") or {}, []
    for g in mon.get("by_type", []):
        f = ft.get(g["key"]) or {}
        out.append({"label": CLASS_LABEL.get(g["key"], g["key"]), "what": CLASS_WHAT.get(g["key"]), "contests": g["contests"],
                    "entries": g["entries"], "fees": g["fees"], "won": g["won"], "net": g["net"], "roi": g["roi"],
                    **{k: f.get(k) for k in ("top1", "top10", "cash", "exp_top1", "exp_top10", "exp_cash")},
                    **({"note": "PAUSED from %s" % g["paused_from"]} if g.get("paused") else
                       {"note": "CAPPED from %s (PAUSED from %s until then)" % (g["capped_from"], g["paused_from"])} if g.get("capped") else {})})
    return out


def nights_table(mon, fin, series):
    """One row per night (every slate that date together): contests, entries, fees, won, net, running net, finishes,
    and the contest-selection check from 2026-12-02."""
    cnt = defaultdict(lambda: [0, 0])
    for r in mon.get("series", []):
        cnt[r["date"]][0] += r["contests"]
        cnt[r["date"]][1] += r["entries"]
    fd = fin.get("by_date") or {}
    flags = {n["date"]: ("; ".join(n["flags"]) or "ok") if n["checked"] else None for n in (mon.get("selection") or {}).get("nights", [])}
    out = []
    for s in series:
        d, f = s["date"], fd.get(s["date"]) or {}
        out.append({"date": d, "contests": cnt[d][0], "entries": cnt[d][1], "fees": s["fees"], "won": s["won"],
                    "net": r2(s["won"] - s["fees"]), "net_cum": s["net_cum"],
                    **{k: f.get(k) for k in ("top1", "top10", "cash", "exp_cash")}, "check": flags.get(d)})
    return out


def md_table(lines):
    rows = [[c.strip() for c in ln.strip().strip("|").split("|")] for ln in lines if ln.startswith("|")]
    rows = [r for r in rows if not all(set(c) <= set("-: ") for c in r)]
    return (rows[0], rows[1:]) if rows else (None, None)


def arm_read(a):
    """One line for an arm: its LIVE (last window) and the paired LIVE − PREVIOUS / LIVE − RULER where logged."""
    w = a["windows"][0]
    cells = w["cells"]
    if a["arm"] in ("minutes", "per-minute", "ownership"):
        return "%s: LIVE %s; LIVE − PREV %s; LIVE − RULER %s" % (w["window"], cells[0], cells[3], cells[4])
    return "%s: %s" % (w["window"], cells[0])


# Research fold headings that carry a code get a plain name first, the code in brackets (2026-12-09, the hub; display only):
# (the heading's start, the plain name, the code). The full heading follows in the fold's note.
RESEARCH_PLAIN = (("Flagship P+D refit vs its previous constants", "Flagship field fit", "F6"),
                  ("Pull Up Jumper field target", "Pull Up Jumper field leaning harder on popular players", "T3"),
                  ("Teammate zero-sum in the sim", "Teammates sharing points in the sim", "F8"))


def research_title(title):
    for start, name, code in RESEARCH_PLAIN:
        if title.startswith(start) and code in title:
            return "%s (%s)" % (name, code)
    return title


def conform(sc, dec, mon, fin, slates, last):
    days = defaultdict(lambda: {"fees": 0.0, "won": 0.0})
    for r in mon.get("series", []):
        days[r["date"]]["fees"] += r["fees"] or 0
        days[r["date"]]["won"] += r["won"] or 0
    series, cum = [], 0.0
    for d in sorted(days):
        cum += days[d]["won"] - days[d]["fees"]
        series.append({"date": d, "fees": r2(days[d]["fees"]), "won": r2(days[d]["won"]), "net_cum": r2(cum)})
    wk = defaultdict(list)
    for r in mon.get("series", []):
        wk[week_monday(r["date"])].append(r)
    by_week = []
    for k in sorted(wk):
        f, w = sum(x["fees"] for x in wk[k]), sum(x["won"] for x in wk[k])
        by_week.append({"label": k, "entries": sum(x["entries"] for x in wk[k]), "fees": r2(f), "won": r2(w), "net": r2(w - f),
                        "roi": r2((w - f) / f, 4) if f else None, "n_nights": len(wk[k])})
    t = mon.get("totals") or {}
    money_s = {"totals": {k: t.get(k) for k in ("entries", "fees", "won", "net", "roi")}, "series": series,
               "by_type": [group(g, CLASS_LABEL.get(g["key"])) for g in mon.get("by_type", [])], "by_fee": [group(g) for g in mon.get("by_fee", [])],
               "by_week": by_week,
               "classes": classes(mon, fin),                                         # optional (CBB): money and finishes by class
               "nights": nights_table(mon, fin, series),                             # optional (CBB): money and finishes per night
               "by_entries": [group(g) for g in mon.get("by_entries", [])],          # optional (CBB)
               "hand": mon.get("hand"),                                              # optional (CBB)
               "selection": mon.get("selection")}                                    # optional (CBB): contest mix vs the rules
    s = fin.get("season") or {}
    fin_s = {"season": {"teams": s.get("entries"), **{k: s.get(k) for k in ("top1", "top10", "cash", "exp_top1", "exp_top10", "exp_cash")},
                        "vs_random": s.get("vs_random_dollars")},                      # vs_random optional (CBB)
             "nights": [{"date": n["date"], "slate": n["slate"], "teams": n["entries"], **{k: n[k] for k in ("top1", "top10", "cash", "exp_top1", "exp_top10", "exp_cash")},
                         "vs_random_dollars": n["vs_random_dollars"]} for n in fin.get("nights", [])]}
    arms_s, decisions_s = [], []
    for d in dec:
        if d["key"] in CARDED:
            continue
        a = {"id": d["key"], "title": d["title"], "status": STATUS_OF.get(d["chip"], "FORWARD TEST"),
             "chip": (d["status"].split(":")[0] if d["chip"] == "PAUSED" else "DUE" if d["chip"] == "DUE" else "nightly shadow" if d["chip"] == "SHADOW"
                      else "settling %s of %s" % (d["n"], d["of"]) if d["n"] is not None else "settling"),
             "nights": d["n"], "of": d["of"], "read": d["trigger"], "stop_rule": d.get("stop_rule"),
             "review_date": d.get("review_date"), "source": "scorecard.md"}
        (decisions_s if d["chip"] == "DUE" else arms_s).append(a)
    for a in sc["arms"]:
        if a["arm"] in CARDED_ARMS:
            continue
        arms_s.append({"id": "arm-" + a["arm"], "title": "%s: %s" % (a["arm"], a["headline"]),
                       "status": "ADOPTED-monitoring" if a["status"] in ("settled", "-") else "FORWARD TEST",
                       "chip": a["status"] if a["status"] != "-" else None, "since": a["since"], "tag": a["version"],
                       "read": arm_read(a), "rule": a.get("prev_chip"), "source": "scorecard.md (LIVE / PREVIOUS / RULER)"})
    shadows_s, research, parent = [], [], None
    for i, sec in enumerate(sc["sections"]):
        title = sec["title"] or (sec["headline"] or "")[:80]
        if not title:
            continue
        full, title = title, research_title(title)
        if sec["level"] == 2:
            parent = (sec["area"], title)
        elif sec["level"] == 3 and parent and parent[0] == sec["area"]:
            title = "%s: %s" % (parent[1], title)          # a sub-heading says which section it belongs to
        # the shadows list repeated these same sections as one-liners; the Research folds carry them once (2026-12-04 tidy-up)
        cols, rows = md_table(sec["md"])
        note = " ".join(x.strip() for x in sec["md"][1 if sec["title"] else 0:] if x.strip() and not x.startswith("|"))
        if research_title(full) != full:
            note = "Full heading: %s. %s" % (full, note)
        research.append({"title": title, "note": note[:4000] or None, **({"columns": cols, "rows": rows} if cols else {})})
    return {"meta": {"sport": "cbb", "title": "CBB DraftKings results", "generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                     "through": slates[-1]["date"], "nights": len({s["date"] for s in slates}),
                     "note": "%d nights (%d slates), %s to %s. Totals and rates only; qualifiers and small fields paused from 2026-12-01." % (
                         len({s["date"] for s in slates}), len(slates), slates[0]["date"], slates[-1]["date"])},
            "layout": LAYOUT,                                                      # optional (CBB): section order
            "decisions": decisions_s, "money": money_s, "finishes": fin_s,
            "tracker": {"arms": arms_s, "shadows": shadows_s}, "research": research,
            "scorecard": sc}                                                       # optional (CBB): the md's own source


def render_md(doc):
    """scorecard.md from the document (the same text the scorecard always wrote)."""
    if (doc.get("meta") or {}).get("sport") == "nba":
        return nba_md(doc)
    t = doc["scorecard"]
    out = list(t["head"])
    if not t["arms"]:
        return out
    out += ["| Arm | Headline | Version (last changed) | Status | Window | LIVE | PREVIOUS | RULER | LIVE − PREV | LIVE − RULER |",
            "|---|---|---|---|---|---|---|---|---|---|"]
    checks = []
    for a in t["arms"]:
        ver = "%s (%s)" % (a["version"], a["since"]) if a["version"] else "-"
        for w in a["windows"]:
            out.append("| %s | %s | %s | %s | %s | %s |" % (a["arm"], a["headline"], ver, a["status"], w["window"], " | ".join(w["cells"])))
        if a["prev_check"]:
            checks.append("- %s: %s" % (a["arm"], a["prev_check"]))
    out += ["", "Same-night-pair check (process.md: after a change, PREVIOUS logged on each of the first %d slates):" % S.LAST, ""] + checks
    area_prev = None
    for sec in t["sections"]:
        if sec["area"] != area_prev:
            out.append("")
            area_prev = sec["area"]
        out += sec["md"]
    out += ["", t["notes"]]
    return out


def write(doc):
    with open(RESULTS, "w", newline="\n") as f:
        json.dump(doc, f, indent=1, ensure_ascii=False)
        f.write("\n")
    S.write(render_md(doc))
    if doc.get("cards"):
        with open(TRACKER, "w", newline="\n") as f:
            f.write("\n".join(tracker_md(doc)) + "\n")


def tracker_md(doc):
    """tracker.md: the Results page's card sections as text (generated; process.md "Tracked items")."""
    c = doc["cards"]
    return (["# DraftKings CBB tracker", "",
             "Generated by `python3 scripts/dk_eval.py results` with results.json (scripts/dk_cards.py); do not edit by hand. "
             "One lifecycle per tracked item (process.md): BACKTEST / FORWARD TEST / ADOPTED (monitoring) / RETIRED (removed; git history "
             "is the archive). At most 3 open tests per section; every test names its decision. Marks: ▲ ahead / better, ▼ behind / worse, "
             "· tie or no reading, one per night.", "",
             "Eras: " + "; ".join("%s %s%s (%s)" % (e["name"], e["from"], (" to " + e["to"]) if e["to"] else " on", e["what"]) for e in c["eras"]) +
             ". Cards grade within %s, with one line on the prior era." % c["current_era"], "",
             "Bank, cut, fill and contest selection have their cards (2026-12-04) and keep their scorecard.md sections as the full write-up; money is the Results tab's season P&L.", ""] + dk_cards.md_lines(c))


def main(a=None):
    doc = build()
    write(doc)
    if E.NBA:
        print("NBA results.json: %d nights of money, %d nights of finishes, %d fill-shadow nights, %d swap nights" % (
            len(doc["money"]["series"]), len(doc["finishes"]["nights"]), len(doc["fill_shadow"]["nights"]), len(doc["swaps"]["nights"])))
        return doc
    print("results.json: %d decisions due, %d nights of money, %d nights of finishes, %d tracker rows, %d shadows" % (
        len(doc["decisions"]), len((doc.get("money") or {}).get("series", [])), len((doc.get("finishes") or {}).get("nights", [])),
        len(doc["tracker"]["arms"]), len(doc["tracker"]["shadows"])))
    CT.report_tally("dk_results (with dk_cards, dk_scorecard):")
    return doc
