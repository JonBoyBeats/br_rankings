"""The NBA Results tab's data: analysis/nba/report/results.json in the shared schema (results_schema.md), read by
nba_results.html through results.js. Totals and rates only (the site is public). Also rewrites tracker.md from the same rows.

  python3 scripts/nba_results_json.py
"""
import collections, csv, datetime as dt, glob, gzip, json, math, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_contests as NC        # noqa: E402
import nba_money as M            # noqa: E402
import nba_review_s10 as S10     # noqa: E402
import nba_tracker as TR         # noqa: E402
from nba_swaps import snake      # noqa: E402

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
REP = os.path.join(ROOT, "analysis", "nba", "report")
DK = os.path.join(ROOT, "analysis", "nba", "dk_br")
ME_UD, ME_DK = "jonboybeats", "jonboyjackson"


def week_of(d):
    x = dt.date.fromisoformat(d)
    return (x - dt.timedelta(days=x.weekday())).isoformat()


def ud_entries():
    """Our Underdog entries: one dict per team (date, contest, type, fee, pod, payout, place, n, cash line, seat)."""
    out, skill = [], []
    for date in sorted({c["date"] for c in NC.load_contests()}):
        cs, teams = NC.load_night(date)
        for c in cs:
            ts = teams.get(c["contest_id"]) or []
            mine = [t for t in ts if t.get("username") == ME_UD]
            if not mine:
                continue
            fee, n = M.fee_of(c, ts), len(ts)
            paid = sum(1 for t in ts if float(t.get("payout") or 0) > 0)
            curve, last, pay = [], 0.0, {}
            for t in sorted(ts, key=lambda t: int(t["place"])):
                pay.setdefault(int(t["place"]), float(t.get("payout") or 0))
            for p in range(1, n + 1):
                last = pay.get(p, last if p > 1 else 0.0); curve.append(last)
            seats = {}
            if str(c["pod_size"]) == "6":
                pods = collections.defaultdict(list)
                for t in ts:
                    pods[t["draft_id"]].append(t)
                for t in mine:
                    pt = pods.get(t["draft_id"]) or []
                    if len(pt) == 6:
                        st6 = S10.seats(pt)
                        seats[id(t)] = st6[pt.index(t)][0]
            title = c["title"].strip()
            for t in mine:
                out.append({"date": date, "platform": "UD", "type": title if title in M.FEES else "Flagships", "fee": fee, "pod": int(c["pod_size"]),
                            "payout": float(t.get("payout") or 0), "place": int(t["place"]), "n": n, "paid": paid, "seat": seats.get(id(t)), "curve": curve})
                skill.append((int(t["place"]) - 1) / max(1, n - 1))
    return out, skill


def dk_entries():
    """Our DraftKings Battle Royale entries from the final standings on file, with DK's payout tiers and the lobby fee."""
    fees = json.load(open(os.path.join(DK, "payouts", "fees.json"))) if os.path.exists(os.path.join(DK, "payouts", "fees.json")) else {}
    out = []
    for path in sorted(glob.glob(os.path.join(DK, "standings", "*_final.csv.gz"))):
        base = os.path.basename(path)
        date, cid = base[:10], base.split("_")[1]
        pj = os.path.join(DK, "payouts", cid + ".json")
        if cid not in fees or not os.path.exists(pj):
            continue
        d = json.load(open(pj)); c = d.get("contestDetail", d)
        tiers = [(t["minPosition"], t["maxPosition"], sum(x.get("value") or 0 for x in t.get("payoutDescriptions", []))) for t in c.get("payoutSummary", [])]
        rows = list(csv.DictReader(gzip.open(path, "rt")))
        n = len(rows)
        paid = max((t[1] for t in tiers), default=0)
        for r in rows:
            if (r.get("user") or "").lower() != ME_DK:
                continue
            rk = int(r["rank"])
            pay = next((t[2] for t in tiers if t[0] <= rk <= t[1]), 0.0)
            out.append({"date": date, "platform": "DK", "type": "DK Battle Royale", "fee": float(fees[cid]), "pod": 6, "payout": pay,
                        "place": rk, "n": n, "paid": paid, "seat": None, "curve": None})
    return out


def group(rows, key, label=None, luck=None):
    g = collections.OrderedDict()
    for r in sorted(rows, key=lambda r: str(r[key])):
        g.setdefault(r[key], []).append(r)
    out = []
    for k, xs in g.items():
        fees = sum(x["fee"] for x in xs); won = sum(x["payout"] for x in xs)
        d = {"label": label(k) if label else str(k), "entries": len(xs), "fees": round(fees, 2), "won": round(won, 2), "net": round(won - fees, 2),
             "roi": round(won / fees - 1, 4) if fees else None, "n_nights": len({x["date"] for x in xs})}
        if luck:
            lr = luck(xs)
            if lr is not None:
                d["roi_luck_removed"] = round(lr, 4)
        out.append(d)
    return out


def finish_group(rows, key, label=None, estimated=False):
    g = collections.OrderedDict()
    for r in sorted((r for r in rows if r[key] is not None), key=lambda r: r[key]):
        g.setdefault(r[key], []).append(r)
    return [dict({"label": label(k) if label else str(k), "teams": len(xs),
                  "top1": round(sum(x["place"] <= math.ceil(0.01 * x["n"]) for x in xs) / len(xs), 4),
                  "top10": round(sum(x["place"] <= math.ceil(0.10 * x["n"]) for x in xs) / len(xs), 4),
                  "cash": round(sum(x["payout"] > 0 for x in xs) / len(xs), 4)}, **({"estimated": True} if estimated else {})) for k, xs in g.items()]


def main():
    ud, skill = ud_entries()
    dk = dk_entries()
    allr = ud + dk
    def luck(xs):        # section 11's luck-removed ROI: our season finish sample through each contest's payout curve
        ys = [x for x in xs if x["curve"]]
        if not ys or not skill:
            return None
        fees = sum(x["fee"] for x in ys)
        ev = sum(sum(x["curve"][min(x["n"] - 1, int(round(u * (x["n"] - 1))))] for u in skill) / len(skill) for x in ys)
        return ev / fees - 1
    fees = sum(x["fee"] for x in allr); won = sum(x["payout"] for x in allr)
    series, cum = [], 0.0
    for d in sorted({x["date"] for x in allr}):
        xs = [x for x in allr if x["date"] == d]
        f_, w_ = sum(x["fee"] for x in xs), sum(x["payout"] for x in xs)
        cum += w_ - f_
        series.append({"date": d, "fees": round(f_, 2), "won": round(w_, 2), "net_cum": round(cum, 2)})
    nights = []
    for d in sorted({x["date"] for x in allr}):
        for plat in ("UD", "DK"):
            xs = [x for x in allr if x["date"] == d and x["platform"] == plat]
            if not xs:
                continue
            nights.append({"date": d, "platform": plat, "teams": len(xs), "pod": xs[0]["pod"],
                           "top1": round(sum(x["place"] <= math.ceil(0.01 * x["n"]) for x in xs) / len(xs), 4),
                           "top10": round(sum(x["place"] <= math.ceil(0.10 * x["n"]) for x in xs) / len(xs), 4),
                           "cash": round(sum(x["payout"] > 0 for x in xs) / len(xs), 4),
                           "exp_cash": round(sum(x["paid"] / x["n"] for x in xs) / len(xs), 4)})
    n = len(allr)
    season = {"teams": n, "top1": round(sum(x["place"] <= math.ceil(0.01 * x["n"]) for x in allr) / n, 4),
              "top10": round(sum(x["place"] <= math.ceil(0.10 * x["n"]) for x in allr) / n, 4),
              "cash": round(sum(x["payout"] > 0 for x in allr) / n, 4), "exp_top1": 0.01, "exp_top10": 0.10,
              "exp_cash": round(sum(x["paid"] / x["n"] for x in allr) / n, 4)}
    # by draft window (Underdog, inferred draft times: draft_windows.csv)
    by_window = []
    dw = [r for r in csv.DictReader(open(os.path.join(REP, "draft_windows.csv")))] if os.path.exists(os.path.join(REP, "draft_windows.csv")) else []
    for w, nm in (("early", "early (8h+ before lock)"), ("mid", "mid (3-8h)"), ("late", "late (under 3h)")):
        xs = [r for r in dw if r["window"] == w and r["who"] == "ours"]
        t = sum(int(r["teams"]) for r in xs)
        if t:
            by_window.append({"label": nm, "teams": t, "top1": round(sum(float(r["top1"]) * int(r["teams"]) for r in xs) / t, 4),
                              "top10": None, "note": "inferred draft times"})
    rows = TR.build_rows()
    arms = TR.arms(rows)
    # shadows: the pod replay's PM lists, graded beside your list (season, paired, top 1%)
    shadows = []
    pj = os.path.join(REP, "pod_replay.json")
    if os.path.exists(pj):
        P = json.load(open(pj)).get("paired", {}).get("pm", {})
        for key, nm in (("r", "(r) ETR rounded, ADP ties: the PM default from 12-03"), ("f", "(f) ETR tiers nudged to ADP: PREVIOUS (12-02)"), ("e", "(e) ETR straight"),
                        ("m2", "(m2) average of ETR rank and ADP rank"), ("v", "(v) ADP tiers, ETR rounded inside")):
            c = (P.get(key) or {}).get("top1")
            if c and c.get("diff") is not None:
                shadows.append({"id": "shadow-" + key, "title": nm, "status": "SHADOW",
                                "read": "this list minus your PM list, top 1%%: %+.2f pts over %d nights" % (-c["diff"], c["nights"]),
                                "lo": round(-c["hi"], 2), "hi": round(-c["lo"], 2), "range_kind": "80%", "source": "pod_replay.json"})
    research = [{"title": "Tier grades and the full pod replay (the previous Results page)", "note": "The per-tier order grades and pod-replay charts, unchanged.",
                 "link": {"href": "nba_results_detail.html", "text": "Open the detail page"}},
                {"title": "The full review (2026-12-01)", "note": "Sections 1-13, follow-ups and the pre-registrations.",
                 "link": {"href": "analysis/nba/review/review_2026-12-01.md", "text": "review_2026-12-01.md"}}]
    out = {"meta": {"sport": "nba", "title": "NBA results", "generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                    "through": max(x["date"] for x in allr), "nights": len({x["date"] for x in allr}), "platforms": sorted({x["platform"] for x in allr}),
                    "note": "Underdog Battle Royale (main slates) and DraftKings Battle Royale. Seats are estimated; draft windows inferred."},
           "decisions": [],
           "money": {"totals": {"entries": n, "fees": round(fees, 2), "won": round(won, 2), "net": round(won - fees, 2), "roi": round(won / fees - 1, 4),
                                "roi_luck_removed": round(luck(ud), 4) if luck(ud) is not None else None},
                     "series": series,
                     "by_platform": group(allr, "platform"),
                     "by_type": group(allr, "type", luck=luck),
                     "by_fee": group(allr, "fee", label=lambda f: "$%g" % f),
                     "by_pod": group(allr, "pod", label=lambda p: "%d-drafter" % p),
                     "by_week": group(allr, "date", label=None)[:0] or [dict(g, label="week of " + g["label"]) for g in group([dict(x, wk=week_of(x["date"])) for x in allr], "wk")]},
           "finishes": {"season": season, "nights": nights,
                        "by_platform": finish_group(allr, "platform"),
                        "by_pod": finish_group(allr, "pod", label=lambda p: "%d-drafter" % p),
                        "by_seat": finish_group(ud, "seat", label=lambda s: "seat %d" % s, estimated=True),
                        "by_window": by_window},
           "tracker": {"arms": arms, "shadows": shadows},
           "research": research}
    json.dump(out, open(os.path.join(REP, "results.json"), "w"), separators=(",", ":"))
    TR.main()          # tracker.md from the same rows
    print("results.json: %d entries (%d UD, %d DK), net %+.0f, %d tracker arms, %d shadows" % (n, len(ud), len(dk), won - fees, len(arms), len(shadows)), file=sys.stderr)


if __name__ == "__main__":
    main()
