"""LATE SWAP LS1 / LS2 (2026-12-04, battle-royale-research analysis/cbb/dk/lateswap_prereg_2026-12-04.md; analysis only).

Does the page's late swap earn money, and does a flat haircut on our own entries fix its overconfidence? For every saved
build night with our entries and payout standings, at every tip break (the decision at the next tip, the started games'
DraftKings points so far from ESPN's play-by-play, as scripts/dk_lateswap_calib.py), the page's own proposal for each
of our entries (scripts/dk_ls.js: dk_swap.js propose on the page's board, Nights 1,000, up to 2 swaps, M 6, the chalk
fitted per contest) with the build's own inputs (scripts/dk_ls_inputs.js: the headless page's Proj with the source blend
and the build's marked outs, the field's ownership, the night noise). All our entries in a contest take their proposals
together and are placed among the real final standings: points, finish percentile and payout, swapped minus entered.

  python3 scripts/dk_ls.py run --seed 11 [--hc loo] [--jobs 4] [--only DAY_DG ...]     resumable, one file a night
  python3 scripts/dk_ls.py report                                                         the LS1 / LS2 write-up

Outputs (paid-source data: per-player blended projections and per-swap player ids) go to the private
battle-royale-research repo (--brr): data/dk/cbb/ls_inputs/<key>.json and data/dk/cbb/ls/<arm>_s<seed>/<key>.json. The
report there carries aggregates only. Usernames are read in memory only, to tell our entries apart; no file names a
user or an entry.
"""
import argparse, collections, datetime as dt, glob, json, math, os, random, subprocess, sys, tempfile, time
from concurrent.futures import ProcessPoolExecutor
import statistics as S

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import dk_eval as E                    # noqa: E402
import dk_lateswap_study as L          # noqa: E402
import dk_sit as K                     # noqa: E402

DK = os.path.join(HERE, "..", "analysis", "cbb", "dk")
ERA2 = "2026-11-28"
FLAG, MAINS = ("pull up jumper",), ("and-one", "quarter jukebox", "dime time")
NEWS_FP = 0.5          # "the incoming player's projection changed after lock": his card moved by this much or more


def cls(name):
    n = (name or "").lower()
    return "flagship" if any(x in n for x in FLAG) else "main" if any(x in n for x in MAINS) else "other"


def builds():
    out = []
    for f in sorted(glob.glob(os.path.join(DK, "builds", "dk_bank_*.json"))):
        B = json.load(open(f))
        out.append(("%s_%s" % (B["day"], B["draft_group"]), f, B))
    return out


def inputs(mirror_path, B, bf, brr):
    """The page's inputs at lock for this build (cached in BRR: blended projections are paid-source data)."""
    import dk_fill_shadow as FS
    key = "%s_%s" % (B["day"], B["draft_group"])
    p = os.path.join(brr, "data", "dk", "cbb", "ls_inputs", key + ".json")
    if os.path.exists(p):
        return json.load(open(p))
    night, why = FS.night_files(E.Mirror(mirror_path), B, os.path.join(brr, "data", "dk", "cbb", "sources"))
    if not night:
        return {"err": why}
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as t:
        json.dump(night, t)
    r = subprocess.run(["node", os.path.join(HERE, "dk_ls_inputs.js"), t.name, bf], capture_output=True, text=True, timeout=1800)
    os.unlink(t.name)
    o = json.loads(r.stdout) if not r.returncode and r.stdout.strip() else {"err": r.stderr[-300:]}
    need = [x["source"] for x in (B.get("blend") or {}).get("sources") or []] if (B.get("blend") or {}).get("loaded") else []
    o["sources_needed"], o["sources_found"] = need, [x["name"] for x in night.get("sources") or []]
    if not o.get("err"):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        json.dump(o, open(p, "w"))
    return o


def slate(mirror, key, inp):
    """The study's slate (lock card, tips, actual points, matched standings) with the page's own Proj / own / z."""
    day, g = key.split("_")
    L.SLATES = [(day, g)]
    sl = L.load(mirror)[0]
    P = {p["id"]: p for p in inp["players"]}
    for i, r in sl["R"].items():
        p = P.get(i)
        if p:
            r["proj"], r["status"] = p["proj"], p["status"] or r["status"]
        else:
            r["proj"] = 0.0
    sl["lock_fp"] = {i: (c.get("fp_gate") if c.get("fp_gate") is not None else c.get("fp_dk") or 0) for i, c in K.lock_doc(mirror, "dk_cbb_morning.json", day, g)[0]["players"].items()}
    sl["own"] = {p["id"]: p["own"] for p in inp["players"]}
    sl["z"] = inp["z"]
    return sl


def contests(sl):
    """Contests we entered with a payout table: entries matched to cards (the sim's board; ours flagged in memory), and
    every entry's real points (placement among the real standings, the unmatched included)."""
    R = sl["R"]
    byname = {}
    for i, r in R.items():
        byname.setdefault(r["name"], i)
    out = []
    for c in sl["contests"]:
        table, fee = L.pay_of(c)
        if not table:
            continue
        ent, _ = E.standings(os.path.join(DK, "standings", "contest-standings-%s.csv" % c["id"]))
        ours = [e["name"].split(" (")[0].lower() == E.USER for e in ent]
        if not any(ours):
            continue
        rows, others, bad_ours = [], [], 0
        for e, o in zip(ent, ours):
            s8 = L.lineup_slots(e["lineup"])
            ok = len(s8) == 8 and all(n in byname for _, n in s8)
            if not o:
                others.append(e["points"])
            if not ok:
                bad_ours += o
                continue
            rows.append({"slots": [[s, byname[n]] for s, n in s8], "ours": o, "points": e["points"]})
        out.append({"id": c["id"], "name": (c.get("pay") or {}).get("name") or "", "table": {str(k): v for k, v in table.items()}, "fee": fee,
                    "entries": rows, "others": others, "N": len(ent), "ours_unmatched": bad_ours})
    return out


def realised(L_):
    """A contest's realised ownership: each player's share of its standings lineups, in % (DraftKings' %Drafted)."""
    n = collections.Counter(i for lu in L_ for _, i in lu)
    return {i: 100.0 * v / len(L_) for i, v in n.items()} if L_ else {}


def ls3_sources(sl, cs, a):
    """LS3 (b): each contest's ownership (b2 real, b3 proxy) and field (b4 proxy) in place, from the slate's standings."""
    allc = [c for c in sl["contests"] if c.get("L")]
    name = lambda c: ((c.get("pay") or {}).get("name") or "")
    mains = [c for c in allc if cls(name(c)) == "main"]
    ao = [c for c in mains if "and-one" in name(c).lower()]
    px = max(ao or mains, key=lambda c: len(c["L"])) if (ao or mains) else None
    fl = {c["id"]: c for c in allc if cls(name(c)) == "flagship"}
    own = {c["id"]: realised(c["L"]) for c in allc}
    for c in cs:
        k = cls(c["name"])
        if a.own == "real":
            c["own"] = own.get(c["id"])
        elif a.own == "proxy":
            c["own"] = own.get(c["id"]) if k == "flagship" else (own[px["id"]] if px else None)
            if k == "flagship" and c["id"] not in fl:
                c["own"] = None
        if not c.get("own"):
            c.pop("own", None)
        if a.field == "proxy" and k != "flagship" and px and px["id"] != c["id"]:
            pool = [lu for lu, u in zip(px["L"], px["users"]) if u != E.USER]
            n = sum(1 for e in c["entries"] if not e["ours"])
            rng = random.Random(a.seed * 100003 + int(c["id"]) % 100003)
            pick = rng.sample(pool, min(n, len(pool))) + [rng.choice(pool) for _ in range(max(0, n - len(pool)))]
            c["entries"] = [e for e in c["entries"] if e["ours"]] + [{"slots": [[s_, i] for s_, i in lu], "ours": False, "points": 0.0} for lu in pick]
    return {"proxy": px["id"] if px else None, "proxy_name": name(px) if px else None}


def run_night(args):
    key, bf, a = args
    out = os.path.join(a.brr, "data", "dk", "cbb", "ls", "%s_s%d" % (a.arm, a.seed), key + ".json")
    if os.path.exists(out) and not a.force:
        return key, "done already"
    B = json.load(open(bf))
    inp = inputs(a.mirror, B, bf, a.brr)
    if inp.get("err"):
        return key, "inputs: " + inp["err"]
    sl = slate(a.mirror, key, inp)
    cs = contests(sl)
    if len(sl["tips"]) < 2 or not cs:
        os.makedirs(os.path.dirname(out), exist_ok=True)
        json.dump({"key": key, "skip": "no break" if len(sl["tips"]) < 2 else "no contest of ours with standings and a payout table"}, open(out, "w"))
        return key, "skipped"
    src = ls3_sources(sl, cs, a) if (a.own != "proj" or a.field == "proxy") else None
    hc = 0.0
    if a.arm == "hc":
        hc = json.load(open(os.path.join(a.brr, "data", "dk", "cbb", "ls", "hc_fit_s%d.json" % a.seed)))[key]
    R = sl["R"]
    day, g = key.split("_")
    rows = [{"id": i, "team": r["team"], "game": r["game"], "proj": r["proj"] if r["status"] != "Out" else 0, "miss_dk": r["miss_dk"], "status": r["status"] or ""} for i, r in R.items()]
    cards = {i: {"name": r["name"], "salary": r["salary"], "roster": r["roster"], "game_start": r["tip"], "status": r["status"] or "", "team": r["team"],
                 "game": r["game"], "event": r["event"]} for i, r in R.items()}
    breaks, news = [], {}
    os.makedirs(a.cache, exist_ok=True)
    for k in range(len(sl["tips"]) - 1):
        base, left, summ = L.knowledge(sl, k, a.cache)
        if a.live == "off":          # LS3 (e0): locked players from the projection only (nothing so far, the whole game left)
            base, left = {}, {}
        started = [i for i, r in R.items() if r["tip"] and r["tip"] <= sl["tips"][k]]
        dec = L.iso(sl["tips"][k + 1])
        card, _ = K.lock_doc(a.mirror, "dk_cbb_morning.json", day, g, start=dec)
        P = (card or {}).get("players") or {}
        outs = sorted(i for i in R if R[i]["status"] == "Out" or (P.get(i) or {}).get("status") == "Out")
        fp = {i: (c.get("fp_gate") if c.get("fp_gate") is not None else c.get("fp_dk") or 0) for i, c in P.items()}
        moved = [i for i in R if i in fp and abs(fp[i] - sl["lock_fp"].get(i, fp[i])) >= NEWS_FP]
        news[k + 1] = {"out": outs, "moved": moved}
        breaks.append({"k": k + 1, "at": sl["tips"][k + 1], "started": started, "base": base, "left": left, "outs": outs, "summ": summ})
    if a.late:          # LS3 (f): only the breaks decided after 8 PM ET (EST: 01:00Z the next day)
        cut = dt.datetime.fromisoformat(day + "T00:00:00+00:00") + dt.timedelta(hours=25)
        breaks = [b for b in breaks if L.iso(b["at"]) > cut]
        if not breaks:
            os.makedirs(os.path.dirname(out), exist_ok=True)
            json.dump({"key": key, "date": day, "g": g, "late": [], "contests": [{"id": c["id"], "cls": cls(c["name"])} for c in cs]}, open(out, "w"))
            return key, "no break after 8 PM ET"
    with tempfile.TemporaryDirectory() as d:
        fi, fo = os.path.join(d, "in.json"), os.path.join(d, "out.json")
        json.dump({"late": a.late, "rows": rows, "cards": cards, "own": sl["own"], "z": sl["z"], "S": a.S, "seed": a.seed, "g": int(g), "hc": hc, "check": a.check, "maxSwaps": a.cap,
                   "contests": [dict({"id": c["id"], "table": c["table"], "entries": c["entries"]}, **({"own": c["own"]} if c.get("own") else {}), **({"simField": True} if a.field == "sim" else {})) for c in cs], "breaks": breaks}, open(fi, "w"))
        t0 = time.time()
        r = subprocess.run(["node", "--max-old-space-size=3000", os.path.join(HERE, "dk_ls.js"), fi, fo], capture_output=True, text=True)
        if r.returncode:
            return key, "node failed: " + r.stderr[-400:]
        res = json.load(open(fo))
        secs = time.time() - t0
    if a.late:
        doc = {"key": key, "date": day, "g": g, "seed": a.seed, "secs": secs, "late": grade_late(cs, res, breaks, sl["actual"]),
               "contests": [{"id": c["id"], "cls": cls(c["name"])} for c in cs]}
        os.makedirs(os.path.dirname(out), exist_ok=True)
        json.dump(doc, open(out, "w"))
        return key, "%d late breaks" % len(doc["late"])
    chk = None
    if a.check:
        chk, res = {"checked": res["checked"], "mismatch": res["mismatch"]}, res["rows"]
    graded = grade(sl, cs, res, news, [1, 2, 3, 4, a.cap] if a.cap > 2 else [a.cap])
    doc = {"key": key, "date": day, "g": g, "hc": hc, "seed": a.seed, "S": a.S, "W": len(sl["tips"]), "check": chk, "secs": secs, "cap": a.cap,
           "own": a.own, "field": a.field, "live": a.live, "src": src,
           "blend": inp.get("blend"), "own_model": inp.get("own_model"), "sources_needed": inp.get("sources_needed"), "sources_found": inp.get("sources_found"),
           "contests": [{"id": c["id"], "cls": cls(c["name"]), "N": c["N"], "fee": c["fee"], "ours": sum(e["ours"] for e in c["entries"]),
                         "ours_unmatched": c["ours_unmatched"]} for c in cs],
           "breaks": [{"k": b["k"], "at": b["at"], "summ": b["summ"], "outs_new": len(news[b["k"]]["out"])} for b in breaks], "rows": graded}
    os.makedirs(os.path.dirname(out), exist_ok=True)
    json.dump(doc, open(out, "w"))
    return key, "%d rows" % len(graded)


def placed(x, others, table):
    """Payout and finish percentile of a total x among the other totals: DraftKings splits tied places' prizes."""
    above = sum(1 for y in others if y > x)
    tied = sum(1 for y in others if y == x)
    pay = S.mean(table.get(str(p), 0.0) for p in range(above + 1, above + tied + 2))
    n = len(others)
    pct = 100.0 * (n - above - 0.5 * tied) / n if n else 0.0       # share of the field beaten (ties half)
    return pay, pct


def grade(sl, cs, res, news, caps=(2,)):
    act = sl["actual"]
    meta = {c["id"]: c for c in cs}
    by = collections.defaultdict(list)
    for r in res:
        by[(r["cid"], r["k"])].append(r)
    out = []
    for (cid, k), rs in by.items():
        c = meta[cid]
        table = c["table"]
        real0 = {r["e"]: c["entries"][r["e"]]["points"] for r in rs}
        R1 = {cap: {r["e"]: real0[r["e"]] + sum(act.get(i_, 0.0) - act.get(o_, 0.0) for o_, i_ in r["steps"][:cap]) for r in rs} for cap in set(caps) | {2}}
        real1 = R1[2]
        # our entries not on the board (an unmatched name) stay as entered among the others
        for r in rs:
            e = r["e"]
            oth0 = c["others"] + [real0[x] for x in real0 if x != e]
            oth1 = c["others"] + [real1[x] for x in real1 if x != e]
            p0, f0 = placed(real0[e], oth0, table)
            p1, f1 = placed(real1[e], oth1, table)
            nw = news.get(k, {"out": [], "moved": []})
            sw = [{"out": o_, "in": i_, "news": o_ in nw["out"] or i_ in nw["moved"], "dpts": act.get(i_, 0.0) - act.get(o_, 0.0)} for o_, i_ in r["steps"]]
            cp = {}
            for cap in caps:
                o1 = c["others"] + [R1[cap][x] for x in R1[cap] if x != e]
                pc, fc = placed(R1[cap][e], o1, table)
                cp[str(cap)] = {"pts1": R1[cap][e], "pay1": pc, "pct1": fc, "n_sw": min(cap, len(r["steps"]))}
            sw = sw[:2]
            out.append({"cid": cid, "k": k, "e": e, "n_sw": len(sw), "swaps": sw, "caps": cp, "pts0": real0[e], "pts1": real1[e], "pay0": p0, "pay1": p1,
                        "pct0": f0, "pct1": f1, "ev0": r["cur"]["ev"], "ev1": r["after"]["ev"], "sim_mean": r["sim_mean"], "sim_sd": r["sim_sd"], "pit": r["pit"]})
    return out


def grade_late(cs, res, breaks, act):
    """LS3 (f): at each late break, the night's best 1 / 2 single swaps across all our entries (distinct entries, positive
    gain), by top-heavy equity (th) and by expected payout (evb); each set applied alone (everything else as entered) and
    placed among the real standings: payout and top-10 finishes, swapped minus entered."""
    meta = {c["id"]: c for c in cs}
    out = []
    for j, b in enumerate(breaks):
        rs = [r for r in res if r["k"] == b["k"]]
        base = {}
        for c in cs:
            base[c["id"]] = {i: e["points"] for i, e in enumerate(c["entries"]) if e["ours"]}

        def apply(picks):
            dpay, d10 = 0.0, 0
            for cid in {r["cid"] for r in picks}:
                c = meta[cid]
                now = dict(base[cid])
                for r in picks:
                    if r["cid"] == cid:
                        o_, i_ = r["pick"]["swap"]
                        now[r["e"]] += act.get(i_, 0.0) - act.get(o_, 0.0)
                for e in base[cid]:
                    o0 = c["others"] + [v for x, v in base[cid].items() if x != e]
                    o1 = c["others"] + [v for x, v in now.items() if x != e]
                    p0, _ = placed(base[cid][e], o0, c["table"])
                    p1, _ = placed(now[e], o1, c["table"])
                    dpay += p1 - p0
                    d10 += (sum(1 for y in o1 if y > now[e]) < 10) - (sum(1 for y in o0 if y > base[cid][e]) < 10)
            return dpay, d10

        res_b = {"k": b["k"], "order": j + 1, "at": b["at"]}
        for nm, key, gain in (("th", "th", "d10"), ("ev", "evb", "dev")):
            cand = sorted([dict(r, pick=r[key]) for r in rs if r.get(key) and r[key][gain] > 1e-9], key=lambda r: -r[key][gain])
            for n in (1, 2):
                dp, d10 = apply(cand[:n])
                res_b["%s%d" % (nm, n)] = {"dpay": dp, "d10": d10, "n": len(cand[:n]), "gain": sum(r[key][gain] for r in cand[:n])}
            res_b[nm + "_top"] = [(r["cid"], r["e"], r[key]["swap"]) for r in cand[:2]]
        res_b["differ_best"] = res_b["th_top"][:1] != res_b["ev_top"][:1]
        res_b["entry_differ"] = sum(1 for r in rs if r.get("th") and r.get("evb") and r["th"]["swap"] != r["evb"]["swap"] and (r["th"]["d10"] > 1e-9 or r["evb"]["dev"] > 1e-9))
        res_b["entries"] = len(rs)
        out.append(res_b)
    return out


def fit_hc(brr, seed):
    """LS2's h per night, leave-one-night-out: the mean first-break miss (simulated mean minus real final) of our entries
    on the other nights (each night weighted by its entry-breaks, as one pool of entries)."""
    docs = load(brr, "ls1", seed)
    miss = {d["key"]: [r["sim_mean"] - r["pts0"] for r in d["rows"] if r["k"] == 1] for d in docs}
    out = {}
    for k in miss:
        x = [v for kk, m in miss.items() if kk != k for v in m]
        out[k] = S.mean(x) if x else 0.0
    json.dump(out, open(os.path.join(brr, "data", "dk", "cbb", "ls", "hc_fit_s%d.json" % seed), "w"), indent=0)
    return out


def load(brr, arm, seed):
    fs = sorted(glob.glob(os.path.join(brr, "data", "dk", "cbb", "ls", "%s_s%d" % (arm, seed), "*.json")))
    return [d for d in (json.load(open(f)) for f in fs) if not d.get("skip")]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["run", "fit", "report"])
    ap.add_argument("--mirror", default=os.path.join(HERE, "..", "..", "br-adp-mirror"))
    ap.add_argument("--brr", default=os.path.join(HERE, "..", "..", "battle-royale-research"))
    ap.add_argument("--seed", type=int, default=11)
    ap.add_argument("--arm", default="ls1")
    ap.add_argument("--own", default="proj", choices=["proj", "real", "proxy"])
    ap.add_argument("--field", default="own", choices=["own", "proxy", "sim"])
    ap.add_argument("--cap", type=int, default=2)
    ap.add_argument("--live", default="on", choices=["on", "off"])
    ap.add_argument("--late", action="store_true", help="LS3 (f): the best single swaps at the breaks after 8 PM ET")
    ap.add_argument("--S", type=int, default=1000)
    ap.add_argument("--jobs", type=int, default=4)
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--check", type=int, default=0, help="compare the first N of our entries a contest-break with DKSwap.board / propose (hc 0)")
    ap.add_argument("--cache", default=os.path.join(tempfile.gettempdir(), "dk_ls_pbp"))
    a = ap.parse_args()
    if a.cmd == "fit":
        print(json.dumps(fit_hc(a.brr, a.seed), indent=1))
        return
    if a.cmd == "report":
        import dk_ls_report
        dk_ls_report.main(a)
        return
    todo = [(k, f, a) for k, f, B in builds() if not a.only or k in a.only]
    with ProcessPoolExecutor(a.jobs) as ex:
        for key, msg in ex.map(run_night, todo):
            print("%s s%d %s: %s" % (a.arm, a.seed, key, msg), flush=True)


if __name__ == "__main__":
    main()
