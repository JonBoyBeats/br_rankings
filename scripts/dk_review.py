"""A finished slate's review file, for the minutes sheet's Review mode (cbb_minutes_shadow.html; Jon, 2026-12-22). Review
only: nothing here touches a projection or a pick.

For a DraftKings college slate whose games are all final in the battle-royale-research box cache
(data/cbb/box/<season>/<event>.json): per team that night's game (opponent, home, final score, the pregame line, overtimes)
and every player who was on the slate or played: whether he started, his minutes, his DraftKings points (dk_team_games
dk_points, the same formula as battle-royale-research dk_source.dk_actual), his stints that game (dk_team_stints' cache
and reader: battle-royale-research data/cbb/stints, a game not there fetched once from ESPN's public summary), and what we
had before lock (the lock rows, battle-royale-research data/dk/cbb/<slate>_proj.json / _own.json: salary, our minutes, our
projection, our projected ownership, status; a slate with no lock rows falls back to the mirror's dk_cbb_morning.json).
From the night's main contests' standings (And-One, Quarter Jukebox, Dime Time: battle-royale-research
data/dk_contests/cbb/<date>/*_cbb_main_*_final.zip|csv and this repo's analysis/cbb/dk/standings with eval.csv for the
names; only the contests whose lineups are this slate's players): each player's real ownership (Jon's entries left out of
the field) and, for Jon and the benchmark users (USERS), entries, distinct lineups, the share of entries in the top 10%
and each player's share of the user's distinct lineups. No standings yet: the file is written without them and rebuilt
when they land.

Never a paid source's per-player number: Gajewski's minutes and projections are not in this file (the page shows them
from Jon's own saved sheet or his browser).

  python3 scripts/dk_review.py --brr ../battle-royale-research [--mirror ../br-adp-mirror] [--slate 2026-12-21_158516] [--all]
writes analysis/cbb/dk/review/<date>_<draft group>.json for the named slate (default: the slates of the last DAYS days;
--all: every slate with lock rows) and index.json (every review file there), and prints a line each.
"""
import argparse, csv, datetime as dt, glob, io, json, os, re, zipfile
from collections import defaultdict

import dk_team_games as TG
import dk_team_stints as TS

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
DKDIR = os.path.join(ROOT, "analysis", "cbb", "dk")
OUT = os.path.join(DKDIR, "review")
ME = "jonboyjackson"
USERS = ("dbaggot3", "zachj7", "bulldog0202")
MAIN_RE = re.compile(r"and-one|jukebox|dime time", re.I)
POS_RE = re.compile(r"(?:^| )(?:F|G|UTIL) ")
DAYS = 4


def read_standings(text):
    """[(user, rank, [names])] of one raw DraftKings standings file."""
    ents = []
    for r in csv.reader(io.StringIO(text.lstrip("\ufeff"))):
        if not r or r[0] == "Rank" or len(r) < 6 or not (r[0].strip() and r[1].strip() and r[5].strip()):
            continue
        try:
            ents.append((re.sub(r"\s*\(.*", "", r[2]).strip().lower(), int(float(r[0])), [x.strip() for x in POS_RE.split(r[5]) if x.strip()]))
        except ValueError:
            pass
    return ents


def main_standings(brr, day):
    """{contest id: text} of the day's main contests: this repo's standings (names from eval.csv), then the finals in brr."""
    out, names = {}, {}
    ev = os.path.join(DKDIR, "eval.csv")
    if os.path.exists(ev):
        for r in csv.DictReader(open(ev, newline="")):
            if r["date"] == day and MAIN_RE.search(r["contest"]):
                names[r["contest_id"]] = 1
    for cid in names:
        f = os.path.join(DKDIR, "standings", "contest-standings-%s.csv" % cid)
        if os.path.exists(f):
            out[cid] = open(f, encoding="utf-8-sig").read()
    for f in glob.glob(os.path.join(brr, "data", "dk_contests", "cbb", day, "*_cbb_main_*_final.*")):
        m = re.search(r"_cbb_main_(\d+)_final\.(zip|csv)$", f)
        if not m or m.group(1) in out:
            continue
        try:
            if m.group(2) == "zip":
                z = zipfile.ZipFile(f)
                out[m.group(1)] = z.read(z.namelist()[0]).decode("utf-8-sig")
            else:
                out[m.group(1)] = open(f, encoding="utf-8-sig").read()
        except Exception as e:
            print("  standings %s unreadable (%r)" % (os.path.basename(f), e))
    return out


def field(P, files):
    """The slate's mains: {"contests", "entries" (Jon's left out), "own": {dk id: %}, "users": {user: {"entries",
    "lineups", "top10", "x": {dk id: % of his distinct lineups}}}}, or None with no contest of this slate's players."""
    by_name = {}
    for i, p in P.items():
        by_name.setdefault((p.get("name") or "").strip(), str(i))
    n_c, n_f, cnt = [], 0, defaultdict(int)
    U = {u: {"n": 0, "top": 0, "lus": set()} for u in (ME,) + USERS}
    for cid, text in sorted(files.items()):
        ents = read_standings(text)
        seen = [n for e in ents[:200] for n in e[2]]
        if len(ents) < 50 or not seen or sum(n in by_name for n in seen) / len(seen) < 0.9:
            continue                                   # too small, or the day's other slate
        n_c.append(cid)
        for user, rank, names in ents:
            ids = [by_name[n] for n in names if n in by_name]
            if user in U:
                U[user]["n"] += 1
                U[user]["top"] += (rank - 0.5) / len(ents) < 0.10
                U[user]["lus"].add(frozenset(ids))
            if user != ME:
                n_f += 1
                for i in ids:
                    cnt[i] += 1
    if not n_c or not n_f:
        return None
    users = {}
    for u, v in U.items():
        if not v["n"]:
            continue
        x = defaultdict(int)
        for lu in v["lus"]:
            for i in lu:
                x[i] += 1
        users[u] = {"entries": v["n"], "lineups": len(v["lus"]), "top10": round(100.0 * v["top"] / v["n"], 1),
                    "x": {i: round(100.0 * k / len(v["lus"]), 1) for i, k in sorted(x.items())}}
    return {"contests": n_c, "entries": n_f, "own": {i: round(100.0 * k / n_f, 1) for i, k in cnt.items()}, "users": users}


def lock_rows(brr, name, morning):
    """({dk id: row}, {dk id: our projected ownership}) at lock; the mirror's slate when brr has no lock rows."""
    pj, oj = (os.path.join(brr, "data", "dk", "cbb", "%s_%s.json" % (name, k)) for k in ("proj", "own"))
    if os.path.exists(pj):
        return json.load(open(pj)), (json.load(open(oj)) if os.path.exists(oj) else {})
    for s in (morning or {}).get("slates", []):
        if "%s_%s" % (s["day"], s["draft_group_id"]) == name:
            return s["players"], {}
    return {}, {}


def review(brr, name, P, O):
    """The slate's review doc, or (None, why) when a game isn't final in the box cache."""
    events = sorted({str(p["event"]) for p in P.values() if p.get("event")})
    box = {}
    for e in events:
        f = glob.glob(os.path.join(brr, "data", "cbb", "box", "*", e + ".json"))
        if not f:
            return None, "game %s not final in the box cache" % e
        box[e] = json.load(open(f[0], encoding="utf-8"))
    if not events:
        return None, "no games on the lock rows"
    fl = field(P, main_standings(brr, name.split("_")[0]))
    num = lambda v: None if v in (None, "") else round(float(v), 1)
    by_team, stats, teams, starts = defaultdict(list), defaultdict(int), {}, []
    for i, p in P.items():
        by_team[p["team"]].append(str(i))
    for t, ids in sorted(by_team.items()):
        me = max(ids, key=lambda i: P[i].get("salary") or 0)
        ev = max({str(P[i].get("event")) for i in ids if P[i].get("event")} or {""}, key=lambda e: sum(str(P[i].get("event")) == e for i in ids))
        b = box.get(ev)
        if not b:
            continue
        tid = max({str(P[i].get("espn_team")) for i in ids if P[i].get("espn_team")}, key=lambda x: sum(str(P[i].get("espn_team")) == x for i in ids))
        opp = next((o for o in b["teams"] if o != tid), None)
        rec = TS.cached(brr, ev, stats) or {"pbp": False, "nOT": 0, "players": {}}
        espn_dk = {str(P[i]["espn"]): i for i in ids if P[i].get("espn")}
        rows = []
        for a in sorted(set(espn_dk) | {a for a, x in b["p"].items() if x.get("t") == tid}):
            i, x, r = espn_dk.get(a), b["p"].get(a), rec["players"].get(a) or {}
            p = P.get(i) or {}
            if x and x.get("t") != tid:
                x = None
            mn = (x or {}).get("min") or 0
            if not i and mn <= 0:
                continue
            row = {"id": i, "espn": a, "name": p.get("name") or r.get("sn") or "ESPN " + a, "pos": (p.get("position") or r.get("pos") or "")[:1],
                   "st": bool((x or {}).get("st")), "min": mn, "dk": TG.dk_points(x) if x and mn > 0 else 0}
            if rec["pbp"] and r and mn > 0:
                row.update(stints=r["stints"], recon=r["recon"], ft=r.get("ft", []))
            if i:
                row.update(sal=p.get("salary"), ours=num(p.get("min")), fp=num(p.get("fp_dk")), ownp=num(O.get(i)), status=p.get("status") or None)
                if fl:
                    row["own"] = fl["own"].get(i, 0.0)
            rows.append(row)
        for i in ids:                                  # on the slate with no ESPN id: his pre-slate numbers, no box line
            if not P[i].get("espn"):
                p = P[i]
                rows.append({"id": i, "espn": None, "name": p.get("name"), "pos": (p.get("position") or "")[:1], "st": False, "min": None, "dk": None,
                             "sal": p.get("salary"), "ours": num(p.get("min")), "fp": num(p.get("fp_dk")), "ownp": num(O.get(i)), "status": p.get("status") or None,
                             "own": fl["own"].get(i, 0.0) if fl else None})
        m = P[me]
        starts.append(m.get("game_start") or "")
        teams[t] = {"opp": m.get("opp") or "?", "home": bool(b["teams"][tid].get("home")), "game": m.get("game"), "game_start": m.get("game_start"),
                    "event": ev, "score": b["teams"][tid].get("score"), "opp_score": (b["teams"].get(opp) or {}).get("score"),
                    "spread": num(m.get("spread")), "ou": num(m.get("ou")), "nOT": rec.get("nOT", 0), "pbp": bool(rec["pbp"]), "players": rows}
    doc = {"kind": "dk-cbb-review", "slate": name, "start": min([s for s in starts if s] or [""]), "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
           "me": ME, "bench": list(USERS),
           "field": {"contests": fl["contests"], "entries": fl["entries"]} if fl else None, "users": fl["users"] if fl else {}, "teams": teams}
    return doc, "stints fetched %d, cached %d, errors %d" % (stats["fetched"], stats["cached"], stats["errors"])


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--brr", required=True)
    a.add_argument("--mirror")
    a.add_argument("--slate")
    a.add_argument("--all", action="store_true")
    a = a.parse_args()
    mp = os.path.join(a.mirror, "dk_cbb_morning.json") if a.mirror else ""
    morning = json.load(open(mp, encoding="utf-8")) if mp and os.path.exists(mp) else None
    names = {os.path.basename(f)[:-len("_proj.json")] for f in glob.glob(os.path.join(a.brr, "data", "dk", "cbb", "*_proj.json"))}
    names |= {"%s_%s" % (s["day"], s["draft_group_id"]) for s in (morning or {}).get("slates", [])}
    since = (dt.datetime.now(dt.timezone.utc).date() - dt.timedelta(days=DAYS)).isoformat()
    todo = sorted(n for n in names if (n == a.slate if a.slate else a.all or n[:10] >= since))
    os.makedirs(OUT, exist_ok=True)
    for n in todo:
        P, O = lock_rows(a.brr, n, morning)
        doc, why = review(a.brr, n, P, O)
        if not doc:
            print("%s: no review (%s)" % (n, why))
            continue
        p = os.path.join(OUT, n + ".json")
        with open(p, "w") as fh:
            json.dump(doc, fh, separators=(",", ":"))
        pl = [r for t in doc["teams"].values() for r in t["players"]]
        print("%s: %d teams (%d with play-by-play), %d players (%d played); %s; mains %s; %s; %d bytes" % (
            n, len(doc["teams"]), sum(t["pbp"] for t in doc["teams"].values()), len(pl), sum((r["min"] or 0) > 0 for r in pl), why,
            "%d contests, %d entries" % (len(doc["field"]["contests"]), doc["field"]["entries"]) if doc["field"] else "no standings yet",
            ", ".join("%s %d entries / %d lineups / top 10%% %.1f%%" % (u, v["entries"], v["lineups"], v["top10"]) for u, v in doc["users"].items()) or "no tracked users",
            os.path.getsize(p)))
    idx = []
    for f in sorted(glob.glob(os.path.join(OUT, "*_*.json"))):
        d = json.load(open(f, encoding="utf-8"))
        idx.append({"slate": d["slate"], "start": d["start"], "games": len(d["teams"]) // 2, "standings": bool(d["field"])})
    with open(os.path.join(OUT, "index.json"), "w") as fh:
        json.dump({"kind": "dk-cbb-review-index", "slates": idx}, fh, separators=(",", ":"))


if __name__ == "__main__":
    main()
