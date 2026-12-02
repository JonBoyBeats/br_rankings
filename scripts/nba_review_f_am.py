"""(f) x section-10 reaches, and an (f)-style morning board: pre-registered in
analysis/nba/review/review_2026-12-01/prereg_f_reach_am.md. Built on the pod replay (nba_pod_replay: the night's real
pods, the estimated snake order, Underdog's swap scoring, real standings); this script's own replay adds pick numbers
and the reach guard, and otherwise drafts exactly as nba_pod_replay.replay does.

  python3 scripts/nba_review_f_am.py --mirror ../jonboybeats/br-adp-mirror
"""
import argparse, collections, glob, json, math, os, statistics as st, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nba_money as M            # noqa: E402
import nba_pod_replay as P       # noqa: E402
import nba_tier_history as T     # noqa: E402

num = M.num
PM_LISTS = ["a", "e", "r", "f", "fg"]
AM_LISTS = ["A", "B", "C", "D"]


def breaks(adp, q, pick_no, r, seat):
    """The section-10 reach rule: no reach (6+ before ADP) in rounds 1-4 from any seat, none in any round from seats 1-3."""
    a = adp.get(q)
    return a is not None and a - pick_no >= 6 and (r <= 4 or seat <= 3)


def replay(plans, seq, s, L, by_adp, u, adp, seat, guard=False):
    taken, mine, i_a, broke = set(), [], 0, False
    for pick_no, (r, i) in enumerate(seq, 1):
        if i == s:
            cands = [q for q in L if q not in taken][:60]
            if guard:
                ok = [q for q in cands if not breaks(adp, q, pick_no, r, seat)]
                cands = ok or cands
            p = cands[0] if r < 6 else cands[min(u, len(cands) - 1)]
            broke = broke or breaks(adp, p, pick_no, r, seat)
            mine.append(p)
            taken.add(p)
        else:
            q = plans[i][r - 1]
            if q is None:
                continue
            if q in taken:
                while by_adp[i_a] in taken:
                    i_a += 1
                q = by_adp[i_a]
            taken.add(q)
    return mine, taken, broke


def am_heads(rec, date):
    """(B) the 11-18 AM button, (C) the 11-13 button on our morning projection's ladder, (D) our projection rounded, ADP ties."""
    path = glob.glob(os.path.join(M.NBA, "daily", "%s_*_main.csv" % date))
    rows = list(rec.values())
    if not path or not rows:
        return {}
    meta = (json.load(open(P.META)) if os.path.exists(P.META) else {}).get(os.path.basename(path[0]), {})
    by_built = lambda o: [x["player_id"] for x in sorted(o, key=lambda x: x["built"])]
    out = {}
    b, _ = T.build(rows, date, rows[0]["slate"], "am", meta, base="v3")
    c, _ = T.build(rows, date, rows[0]["slate"], "am", meta, base="etr")
    if b:
        out["B"] = by_built(b)
    if c:
        out["C"] = by_built(c)
    pj = {p: next((num(r.get(k)) for k in ("ours_am", "ours_raw") if num(r.get(k)) is not None), None) for p, r in rec.items()}
    adp = {p: num(r.get("adp_am")) if num(r.get("adp_am")) is not None else num(r.get("adp_close")) for p, r in rec.items()}
    out["D"] = sorted((p for p in pj if pj[p] is not None), key=lambda p: (-int(pj[p] + 0.5), adp[p] if adp[p] is not None else 999, p))
    return out


def night(n):
    rec, sw = n["rec"], n["swaps"] or {}
    actual, _, _, _ = P.ud_points(n)
    actual = {p: v or 0.0 for p, v in actual.items()}
    team_of = {p: r.get("team") for p, r in rec.items()}
    tip, out, kept, swaps_of = sw.get("tip") or {}, sw.get("out") or {}, sw.get("kept") or collections.Counter(), sw.get("swaps") or {}
    scratched = {o for o in out if len(swaps_of.get(o, [])) >= kept.get(o, 0)}
    sat = {p for p, r in rec.items() if r.get("min") == "0.0"}
    when = collections.defaultdict(list)
    for x in sw.get("credited", []):
        tt = tip.get(team_of.get(x["swap"]))
        if tt:
            when[x["out"]].append(tt)
    swap_time = {o: min(when[o]) if when[o] else tip.get(team_of.get(o)) for o in scratched}

    def score(team, L, taken):                       # nba_pod_replay.night's score, unchanged
        pts, used = 0.0, set(team)
        for p in team:
            if p not in scratched:
                pts += actual.get(p, 0.0)
                continue
            stt = swap_time.get(p)
            tgt = next((q for q in L if q not in taken and q not in used and q not in sat and q not in scratched
                        and (stt is None or (tip.get(team_of.get(q)) and tip[team_of[q]] >= stt))), None)
            if tgt:
                used.add(tgt)
                pts += actual.get(tgt, 0.0)
        return pts

    lists = {"pm": P.lists_for(rec, "pm", P.button_heads(rec, n["date"])), "am": P.lists_for(rec, "am")}
    if lists["am"]:
        d = lists["am"]["d"]
        dset = set(d)
        for k, head in am_heads(rec, n["date"]).items():
            h = [p for p in head if p in dset]
            seen = set(h)
            lists["am"][k] = h + [p for p in d if p not in seen]
        lists["am"]["A"] = lists["am"]["a"]
    if lists["pm"] and "f" in lists["pm"]:
        lists["pm"]["fg"] = lists["pm"]["f"]
    adp = {w: {p: num(r.get("adp_" + w)) if num(r.get("adp_" + w)) is not None else num(r.get("adp_close")) for p, r in rec.items()} for w in ("am", "pm")}
    res = collections.defaultdict(lambda: [0, 0, 0])               # (w, list) -> [n, top1, top10]
    reach = collections.defaultdict(lambda: [0, 0, 0])             # (w, list, group, broke) -> [n, top1, top10]
    for c in n["contests"]:
        pod, nn = c["pod_size"], len(n["teams"][c["contest_id"]])
        pods = collections.defaultdict(list)
        for t in n["teams"][c["contest_id"]]:
            pods[t["draft_id"]].append(t)
        for did, ts in pods.items():
            if len(ts) != pod:
                continue
            w = collections.Counter(t["window"] for t in ts).most_common(1)[0][0]
            Lw = lists.get(w)
            names = PM_LISTS if w == "pm" else AM_LISTS
            if not Lw or not all(k in Lw for k in names):
                continue
            plans, seq = P.pod_plan(ts, pod)
            first = [i for r, i in seq if r == 1]
            for s, t in enumerate(ts):
                seat = first.index(s) + 1
                grp = "1-3" if seat <= 3 else "4-6"
                u = P.draw(n["date"], c["contest_id"], did, s)
                for name in names:
                    team, taken, broke = replay(plans, seq, s, Lw[name], Lw["d"], u, adp[w], seat, guard=(name == "fg"))
                    place, _ = M.place_and_pay(c, t, score(team, Lw[name], taken))
                    t1, t10 = place <= math.ceil(nn / 100), place <= math.ceil(nn / 10)
                    for acc in (res[(w, name)], reach[(w, name, grp if pod == 6 else "4-pod", broke)]):
                        acc[0] += 1; acc[1] += t1; acc[2] += t10
    return {"date": n["date"], "res": dict(res), "reach": dict(reach)}


def paired(nights, w, x, y, k):
    """(x) - (y) pooled over nights where both ran, in points; 80% and 90% ranges from resampling nights; nights ahead/behind."""
    cells = [n for n in nights if (w, x) in n["res"] and (w, y) in n["res"] and n["res"][(w, x)][0]]
    if not cells:
        return None
    fn = lambda ns: (sum(n["res"][(w, x)][k] - n["res"][(w, y)][k] for n in ns) / sum(n["res"][(w, x)][0] for n in ns)) if ns else None
    per = [fn([n]) for n in cells]
    return {"v": 100 * fn(cells), "r80": M.boot_range(cells, fn), "r90": M.boot_range(cells, fn, 0.9), "up": sum(d > 1e-12 for d in per),
            "down": sum(d < -1e-12 for d in per), "n": len(cells)}


def tag(p):
    if not p or not p["r80"]:
        return "NOISE"
    if p["r90"] and (p["r90"][0] > 0 or p["r90"][1] < 0):
        return "PROVEN"
    nt = p["up"] + p["down"]
    same = p["up"] if p["v"] > 0 else p["down"]          # nights on the pooled difference's side
    if p["r80"][0] > 0 or p["r80"][1] < 0 or (nt and same >= 0.6 * nt):
        return "DIRECTIONAL"
    return "NOISE"


def fmt(p):
    if not p:
        return "– | – | –"
    r = p["r80"] or (float("nan"), float("nan"))
    return "%+.2f (%+.2f to %+.2f) | %d / %d of %d | %s" % (p["v"], 100 * r[0], 100 * r[1], p["up"], p["down"], p["n"], tag(p))


def main(mirror):
    T.MIRROR = mirror
    N = M.load(mirror)
    out = []
    for n in N:
        r = night(n)
        if r["res"]:
            out.append(r)
        print("night %s done" % n["date"], file=sys.stderr, flush=True)
    L = ["(f) x reaches and the morning board: %d nights (%s to %s)" % (len(out), out[0]["date"], out[-1]["date"]), ""]
    for w, names, title in (("pm", PM_LISTS, "PM lists"), ("am", AM_LISTS, "AM lists")):
        L += ["## %s" % title, "", "| list | seats | top 1% | top 10% |", "|---|---|---|---|"]
        for nm in names:
            nn = sum(x["res"].get((w, nm), [0])[0] for x in out)
            if nn:
                L.append("| %s | %d | %.2f%% | %.2f%% |" % (nm, nn, 100 * sum(x["res"][(w, nm)][1] for x in out if (w, nm) in x["res"]) / nn,
                                                       100 * sum(x["res"][(w, nm)][2] for x in out if (w, nm) in x["res"]) / nn))
        L += ["", "Paired differences, points (80% range) | nights ahead / behind | tag:", "", "| difference | top 1% | | | top 10% | | |", "|---|---|---|---|---|---|---|"]
        pairs = [("fg", "f"), ("f", "a"), ("f", "r"), ("f", "e")] if w == "pm" else [("C", "A"), ("C", "B"), ("A", "B"), ("D", "A"), ("C", "D"), ("B", "D")]
        for x, y in pairs:
            L.append("| (%s) − (%s) | %s | %s |" % (x, y, fmt(paired(out, w, x, y, 1)), fmt(paired(out, w, x, y, 2))))
        L += ["", "Reach check (the section-10 rule: no 6+ reach in rounds 1-4, none at all from seats 1-3):", "",
              "| list | seats | share breaking it | top 1%: broke / kept (per-night mean ± SE, nights broke lower) | top 10%: broke / kept |", "|---|---|---|---|---|"]
        for nm in names:
            for grp in ("1-3", "4-6"):
                tot = [sum(x["reach"].get((w, nm, grp, b), [0])[0] for x in out) for b in (True, False)]
                if not sum(tot):
                    continue
                d1, d10 = [], []
                for x in out:
                    bk, kp = x["reach"].get((w, nm, grp, True)), x["reach"].get((w, nm, grp, False))
                    if bk and kp and bk[0] and kp[0]:
                        d1.append(bk[1] / bk[0] - kp[1] / kp[0]); d10.append(bk[2] / bk[0] - kp[2] / kp[0])
                se = lambda v: st.pstdev(v) / math.sqrt(len(v)) if len(v) > 1 else float("nan")
                L.append("| %s | %s | %.1f%% of %d | %s | %s |" % (nm, grp, 100 * tot[0] / sum(tot), sum(tot),
                         "%+.2f ± %.2f pts (%d of %d lower)" % (100 * st.mean(d1), 100 * se(d1), sum(v < 0 for v in d1), len(d1)) if d1 else "–",
                         "%+.2f ± %.2f pts" % (100 * st.mean(d10), 100 * se(d10)) if d10 else "–"))
        L.append("")
    print("\n".join(L))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--mirror", required=True)
    main(ap.parse_args().mirror)
