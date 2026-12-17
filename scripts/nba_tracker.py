"""NBA tracker: ONE page for everything tracked, under test or awaiting a decision (the NBA side's scorecard).

Reads what the nightly job already writes (pod_replay.json, draft_windows*.csv, seat_rules.csv, lineup_traits.csv,
hypotheses.json through nba_hypotheses, dk_br/tests.json) and writes analysis/nba/report/tracker.md. No numbers of its
own: every read comes from the file named in its row.

  python3 scripts/nba_tracker.py
"""
import csv, datetime as dt, io, json, math, os, re, statistics as st, sys
from contextlib import redirect_stdout

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
REP = os.path.join(ROOT, "analysis", "nba", "report")
REV = "analysis/nba/review/review_2026-12-01/"
TODAY = dt.date.today().isoformat()


def rd(name):
    p = os.path.join(REP, name)
    return list(csv.DictReader(open(p))) if os.path.exists(p) else []


def num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def se(v):
    return st.pstdev(v) / math.sqrt(len(v)) if len(v) > 1 else float("nan")


def nights_since(dates, start):
    return len({d for d in dates if d >= start})


def pod_since(rule, w, key):
    """(diff, lo, hi, nights) for a paired pod-replay key since a rule_dates rule, top-1% and top-10%."""
    p = os.path.join(REP, "pod_replay.json")
    if not os.path.exists(p):
        return None
    js = json.load(open(p))
    blk = next((b for b in js.get("since_rules", []) if rule in b.get("rules", [])), None)
    return ((blk or {}).get("paired", {}).get(w, {}) or {}).get(key)


def pr(cell, k, neg=False):
    if not cell or k not in cell or cell[k].get("diff") is None:
        return "no nights yet"
    c = cell[k]; s = -1 if neg else 1
    lo, hi = (s * c["lo"], s * c["hi"]) if c["lo"] is not None else (None, None)
    if neg and lo is not None:
        lo, hi = hi, lo
    return "%+.2f (%s), %d nights" % (s * c["diff"], "%+.2f to %+.2f" % (lo, hi) if lo is not None else "no range", c["nights"])


def hypotheses():
    """{id: (summary line, proposal)} from nba_hypotheses' own functions (its printed report, captured)."""
    import nba_hypotheses as H
    buf = io.StringIO()
    try:
        with redirect_stdout(buf):
            H.main()
    except Exception as e:
        return {}, str(e)
    out, cur = {}, None
    for line in buf.getvalue().splitlines():
        if line.startswith("## H"):
            cur = line[3:].split(":")[0]; out[cur] = {"fwd": "", "prop": ""}
        elif cur and line.startswith("- forward"):
            out[cur]["fwd"] = line[2:]
        elif cur and line.startswith("- ") and not line.startswith("- backtest"):
            out[cur]["prop"] = line[2:]
    return out, None


def build_rows():
    """The tracker's rows: (what, status, since, nights, read, rule, source)."""
    rows = []
    add = lambda *r: rows.append(r)
    # ---- PM default (r) = M1 from 2026-12-03 (prereg_pm_merge.md; operator 2026-12-03); (f) PREVIOUS
    rr = {k: pod_since("pm-etr-round", "pm", k) for k in ("r-f", "r-e", "m2-r", "r-d", "r")}
    n_r = (rr["r-f"] or {}).get("top1", {}).get("nights", 0) if rr["r-f"] else 0
    add("PM default (r) = M1: PM = ETR orders by ETR rounded to whole points, ADP inside ties", "ADOPTED-monitoring", "2026-12-03", "%d of 14" % n_r,
        "(r)−(f) top 1%% %s, top 10%% %s; (r)−(e) %s; (r)−M2 %s; (r)−ADP %s; (r)−(old list) %s" % (
            pr(rr["r-f"], "top1"), pr(rr["r-f"], "top10"), pr(rr["r-e"], "top1"), pr(rr["m2-r"], "top1", neg=True), pr(rr["r-d"], "top1"), pr(rr["r"], "top1", neg=True)),
        "review at 14 PM nights against (f), (e), M2 and ADP, rule 5 tags; PREVIOUS (f): backtest (r)−(f) −0.81 top-1% (−1.41 to −0.26), level on top 10%, 35 nights (selection favours (f))",
        "pod_replay.json (since pm-etr-round); " + REV + "prereg_pm_merge.md, pm_merge_output.txt")
    fr, fe = pod_since("pm-etr-f", "pm", "r-f"), pod_since("pm-etr-f", "pm", "f-e")
    add("(f) ETR-ladder tiers nudged toward ADP: the PM default 2026-12-02 only, PREVIOUS (under More)", "SHADOW", "2026-12-02", "graded nightly",
        "since 12-02: (f)−(r) top 1%% %s; (f)−(e) %s" % (pr(fr, "top1", neg=True), pr(fe, "top1")),
        "replaced 2026-12-03 by (r): the PRICEY / drafted% and VALUE-first layers gave rankings the operator won't draft from, and the board's (f) build drifted from the replay's on 12-02. For the 12-16 review: board and replay (f) differ only through device inputs (Q tags on pool players, the cut at the press, ties at 0.1); no fix applied, (f) is PREVIOUS",
        "pod_replay.json; " + REV + "prereg_pm_etr.md, pm_f_drift_1202.md")
    mix = rd("draft_windows_mix.csv")
    fwd = [m for m in mix if m["date"] >= "2026-12-02" and m.get("pm_takes_untagged") not in ("", None)]
    tk = [int(m["pm_takes_untagged"]) for m in fwd]
    add("Takes off the PM build: your PM moves across whole-number ETR or a tier line (tagged reads apart)", "ADOPTED-monitoring", "2026-12-02",
        "%d" % len(fwd), "untagged takes a night: %s; flagged nights (>5): %d" % ("%.1f" % st.mean(tk) if tk else "–", sum(t > 5 for t in tk)),
        "logged only; PREVIOUS median 22 a night", "draft_windows.md")
    # ---- draft windows
    dw = rd("draft_windows.csv")
    f_all = {}
    for r in dw:
        if r["window"] == "all":
            f_all.setdefault(r["date"], {})[r["who"]] = r
    diff = lambda keep: [num(v["ours"]["fin"]) - num(v["field"]["fin"]) for d, v in f_all.items() if keep(d) and "ours" in v and "field" in v]
    fw, pv = diff(lambda d: d >= "2026-12-01"), diff(lambda d: d < "2026-12-01")
    mx = [m for m in mix if m["date"] >= "2026-12-01"]
    add("Draft windows: UD 45% early / 15% mid / 40% late (5am, 9am auto, 2:45-3:45); DK all late", "FORWARD TEST", "2026-12-01",
        "%d of 10" % len(fw), "ours − field finish %s (PREVIOUS %+.3f ± %.3f, %d slates); nights off the target mix: %d of %d" % (
            "%+.3f ± %.3f, %d of %d better" % (st.mean(fw), se(fw), sum(x < 0 for x in fw), len(fw)) if fw else "no slates yet",
            st.mean(pv), se(pv), len(pv), sum(m["off_target"] == "1" for m in mx), len(mx)),
        "review at 10 slates vs PREVIOUS, rule 5 tags (primary: ours − field finish); DK: no draft times in its exports",
        "draft_windows.md; " + REV + "prereg_draft_windows.md")
    # ---- hypotheses
    H, err = hypotheses()
    for hid, what, status in (("H5", "H5 riser half dose (morning number up for a minutes riser)", "FORWARD TEST"),
                              ("H1", "H1 minutes trend (morning Proj at last-3 minutes when 4+ off usual)", None),
                              ("H3", "H3 underdog bench (+2 for a sub-20-minute player on a 10+ point dog)", None),
                              ("H4", "H4 blowout slide (−1 / −2 for a 30-minute player on a 10+ / 13+ favorite)", None)):
        h = H.get(hid, {})
        prop = h.get("prop", err or "")
        st_ = status or ("AWAITING OPERATOR" if any(w in prop for w in ("adopt?", "reject?", "retire?")) else
                         "ADOPTED-monitoring" if hid in ("H1", "H4") else "FORWARD TEST")
        if hid in ("H1", "H4"):
            prop = (prop + "; " if prop else "") + "adopted 2026-12-02 into the morning Proj; stop-check: retire? when its rolling 14 nights stop beating the base"
        if hid == "H3":
            prop = (prop + "; " if prop else "") + "extended 2026-12-02 by 14 nights: decide 2026-12-16"
        add(what, st_, {"H5": "2026-12-01", "H1": "2026-10-28", "H3": "2026-11-01", "H4": "2026-11-01"}[hid], "14 nights / 40 players",
            h.get("fwd", "–"), (prop + "; " if prop else "") + "bar: 14 nights, 40+ players, 90% range above 0, no single player carrying it",
            "hypotheses.json (scripts/nba_hypotheses.py, the morning report)")
    # ---- seat rules
    sr = [r for r in rd("seat_rules.csv")]
    fs, ps = [r for r in sr if r["date"] >= "2026-12-02"], [r for r in sr if r["date"] < "2026-12-02"]
    m = lambda rs, k: ("%.0f%%" % (100 * st.mean(num(r[k]) for r in rs if num(r[k]) is not None))) if any(num(r[k]) is not None for r in rs) else "–"
    add("Seat rules (estimated seats; hand reaches only): seats 1-3 R1 = board's best, no reaches; seats 4-6 no reach R1-4; R2/R3 = board's best",
        "ADOPTED-monitoring", "2026-12-02", "%d" % len(fs),
        "every rule kept: %s (PREVIOUS %s); R1 best %s (%s); R2-3 best %s (%s)" % (m(fs, "all_rules"), m(ps, "all_rules"), m(fs, "r1_best_early"),
                                                                              m(ps, "r1_best_early"), m(fs, "turn_best"), m(ps, "turn_best")),
        "logged only, against PREVIOUS (28 nights)", "seat_rules.md")
    # ---- lineup avoids
    lt = rd("lineup_traits.csv")
    for k, nm in (("no_center", "no center"), ("stack_nobb", "a 2+ team stack with no bring-back"), ("r1_opp_late", "the R1 pick's opponent in rounds 5-6")):
        f2 = [r for r in lt if r["date"] >= "2026-12-02" and r.get("ours_" + k) not in ("", None)]
        p2 = [r for r in lt if r["date"] < "2026-12-02" and r.get("ours_" + k) not in ("", None)]
        mm = lambda rs, w: "%.0f%%" % (100 * st.mean(num(r[w + k]) for r in rs)) if rs else "–"
        add("Lineup avoid: %s (board shows C pills, opponents, the avoid line)" % nm, "ADOPTED-monitoring", "2026-12-02", "%d" % len(f2),
            "ours %s vs field %s (PREVIOUS ours %s, field %s)" % (mm(f2, "ours_"), mm(f2, "field_"), mm(p2, "ours_"), mm(p2, "field_")),
            "logged only (display, no rule)", "lineup_traits.md")
    # ---- AM 5am button
    am = pod_since("am-button-5am", "am", "d")
    add("AM: the Tiers button's list saved at 5am for the 9am auto-drafts (instead of a hand-built AM list)", "ADOPTED-monitoring", "2026-12-02",
        "%s of 14" % ((am or {}).get("top1", {}).get("nights", 0) if am else 0),
        "his AM list − ADP since: %s (season PREVIOUS: +0.53 top-1%%, +2.51 top-10%%)" % pr(am, "top1", neg=True),
        "review at 14 AM nights: (a)−(d) not below its PREVIOUS beyond noise", "pod_replay.json (since am-button-5am); " + REV + "f_reach_am_output.txt")
    # ---- DK BR tests
    tj = os.path.join(ROOT, "analysis", "nba", "dk_br", "tests.json")
    ns = len(json.load(open(tj)).get("slates", [])) if os.path.exists(tj) else 0
    add("DK BR's three pre-registered tests: (a) 7 live vs 6 vs 5-, (b) G/F-C shape, (c) Q players", "FORWARD TEST", "2026-11-30", "%d of 8" % ns,
        "directional only until the bar", "8 slates, 100+ lineups a group, the same sign on 6 of 8 (no change to the bar)",
        "analysis/nba/dk_br/tests.md; analysis/nba/dk_br/prereg.md")
    # ---- others
    add("Boom peer bump (the board's Boom with the peer-break shift)", "FORWARD TEST", "2026-11-05", "extended 14 nights from 2026-12-02",
        "window 11-05 to 11-30: 49 moved players, Boom 23% with the bump vs 20% without, 18% boomed; Brier 0.1523 vs 0.1497 (over-hot)",
        "operator 2026-12-02: EXTEND; at 2026-12-16, if Brier with the bump is still worse than without, take the bump out",
        "forward_tests.json (scripts/nba_forward.py), the morning report's Field section")
    for what, verdict in (("Turns: the most-owned 1/2 and 2/3 combos (no crowding penalty found)", "keep as is: no fade at the turns"),
                          ("Your teams (breakers, low-drafted picks, turn pairs)", "descriptive; the lineup-traits log covers it"),
                          ("Q tags at Lock AM (played / sat, before vs after noon)", "descriptive; answered by review 10b and the T1/T2 tests"),
                          ("Risers (hourly contest counts)", "DROPPED: never measured; the T2 time-of-day test answered it (NOISE)"),
                          ("Ownership (less-drafted) tiebreak", "not settled on its rule; stays retired with the 11-18 rules")):
        add(what, "CLOSED", "2026-11-05", "window 11-05 to 12-02", verdict, "closed by the operator 2026-12-02", "forward_tests.json (scripts/nba_forward.py)")
    # ---- live sim (section 12; prereg_s12_live.md)
    lc = os.path.join(ROOT, "analysis", "nba", "contests", "live_calibration.json")
    ln = json.load(open(lc)).get("nights", {}) if os.path.exists(lc) else {}
    fwd_n = {d: r for d, r in ln.items() if d >= "2026-12-02"}
    pre = [r["morning"]["3|0"] for r in fwd_n.values() if "3|0" in r.get("morning", {})]
    b = [x for r in pre for x in r["bands"][2:]]                  # lineups the sim put at 2%+ (raw)
    nl, pp, ya = sum(x[0] for x in b), sum(x[1] for x in b), sum(x[2] for x in b)
    add("Live sim: pre-tip chances shown halved, flagged 'Uncalibrated: load ETR' (NBA-UD, no ETR loaded)", "ADOPTED-monitoring", "2026-12-02",
        "%d" % len(pre), "actual / halved predicted, lineups at 2%%+: %s (PREVIOUS 0.51 unhalved, 31 nights)" % (
            "%.2f on %d lineups" % (ya / (0.5 * pp), nl) if pp else "no nights yet"),
        "logged only; flag when outside 0.7-1.3 on 300+ lineups", "live_calibration.json (morning|3|0); " + REV + "prereg_s12_live.md")
    dd = [(r["etr"]["2|0.5"]["ll"] - r["etr"]["1.6|0.5"]["ll"]) / r["etr"]["2|0.5"]["n"] for d, r in sorted(fwd_n.items())
          if "2|0.5" in r.get("etr", {}) and "1.6|0.5" in r.get("etr", {})]
    add("Live sim: K 1.6 at the half with ETR loaded (shadow beside the live K 2.0)", "SHADOW", "2026-12-02", "%d of 14" % len(dd),
        "log loss K 2.0 − K 1.6 per lineup: %s (PREVIOUS +0.0003 ± 0.0003, 19 of 31)" % (
            "%+.4f ± %.4f, K 1.6 better on %d of %d" % (st.mean(dd), se(dd), sum(x > 0 for x in dd), len(dd)) if len(dd) > 1 else
            ("%+.4f, 1 night" % dd[0] if dd else "no nights yet")),
        "decide at 14 nights: adopt K 1.6 if mean − 2 SE > 0, else keep K 2.0 (to the operator either way)",
        "live_calibration.json (etr|1.6|0.5 vs etr|2|0.5); " + REV + "prereg_s12_live.md")
    add("Least-drafted share (ours 38% vs field 25%)", "PARKED", "2026-12-01", "logged nightly", "no rule (follow-up 3: top-1% and payout NOISE)",
        "revisit at the end of the review, or sooner if our least-drafted payout gap turns −2 SE", "lineup_traits.md; review §follow-ups")
    add("ETR 'market wrong' study: when ETR and closing ADP disagree, which one predicts the top-1% better, and does the gap pick out spots where we should follow the market?",
        "PARKED", "2026-12-01", "–", "not started: ETR is the morning projection's target meanwhile", "parked until about 2027-01-02", "operator decision 2026-12-01 (coordinator's chat)")
    return rows


# review dates (the pre-registered decision points) and stop rules, by the start of a row's title
REVIEW = [("PM default (r)", "2026-12-16"), ("Takes off the PM build", None), ("Draft windows", "2026-12-12"), ("H5 ", "2026-12-15"),
          ("H3 ", "2026-12-16"), ("Boom peer bump", "2026-12-16"), ("AM: the Tiers button", "2026-12-16"), ("ETR 'market wrong'", "2027-01-02"), ("Live sim: K 1.6", "2026-12-16")]


def arms(rows):
    """The rows as the shared Results schema's tracker arms (results_schema.md)."""
    out = []
    for i, (what, status, since, nights, read, rule, source) in enumerate(rows):
        rd = next((d for k, d in REVIEW if what.startswith(k)), None)
        a = {"id": "nba-%d" % i, "title": what, "status": status, "since": since if since not in ("?", "–") else None,
             "read": read, "rule": rule, "source": source}
        m = re.match(r"^(\d+) of (\d+)$", str(nights))
        if m:
            a["nights"], a["of"] = int(m.group(1)), int(m.group(2))
            if status in ("ADOPTED-monitoring", "FORWARD TEST"):
                a["chip"] = "settling %s of %s" % (m.group(1), m.group(2)) if status == "FORWARD TEST" else None
        elif nights:
            a["read"] = "%s · %s" % (nights, read)
        if rd:
            a["review_date"] = rd
        if "stop-check" in str(rule):
            a["stop_rule"] = rule
        if status == "PARKED":
            a["chip"] = "PAUSED"
        out.append({k: v for k, v in a.items() if v is not None})
    return out


def main():
    rows = build_rows()
    L = ["# NBA tracker", "",
         "Stopped 2026-12-17 (cut from the nightly): lineup traits, seat rules, the Field forward tests and the shadow no longer "
         "refresh, so their rows read as of their last run; draft windows and the pod replay still update nightly.", "",
         "One page for everything tracked, under test or awaiting a decision. Generated nightly by `scripts/nba_tracker.py` (%s) from the files named in each row; nothing here is computed on its own." % TODAY, "",
         "Statuses: **ADOPTED-monitoring** (live, watched against its PREVIOUS) · **FORWARD TEST** (pre-registered, deciding) · **SHADOW** (graded beside, not live) · **PARKED** · **AWAITING OPERATOR** (a decision is due) · **CLOSED** (decided; kept for the record).", "",
         "| Item | Status | Since | Nights | Current read | Stop-check / decision rule | Source |", "|---|---|---|---|---|---|---|"]
    order = {"AWAITING OPERATOR": 0, "ADOPTED-monitoring": 1, "FORWARD TEST": 2, "SHADOW": 3, "PARKED": 4, "CLOSED": 5}
    for r in sorted(rows, key=lambda r: order.get(r[1], 9)):
        L.append("| " + " | ".join(str(x).replace("|", "/") for x in r) + " |")
    L += ["", "Retired into this page: shadow.md (its candidates ended 11-24), the 'tiers' block of hypotheses.json (all retired or replaced by 11-18). "
          "hypotheses.json, pod_replay, draft_windows, seat_rules, lineup_traits and dk_br/tests stay as the data behind the rows."]
    open(os.path.join(REP, "tracker.md"), "w").write("\n".join(L) + "\n")
    print("\n".join(L))


if __name__ == "__main__":
    main()
