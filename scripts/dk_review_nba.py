"""The NBA DraftKings slate review's data (2026-12-22, Jon: "set up the bones for reviewing the slate similar to CBB ...
only comparing mins, ownership and proj to ETR"). One file per finished NBA Classic slate the DK page was used on,
analysis/nba/dk/review/<date>_<draft group>.json, plus index.json; nba_review.html reads them. The NBA twin of
scripts/dk_review.py (college), kept separate so the college output cannot move.

A slate is reviewed when ETR's file for it is banked (battle-royale-research data/dk/nba/sources/etr/<date>_<group>[_k].csv,
the last one), the day's contest standings are on file (data/dk_contests/nba/<date>/*_final.zip) and the day's box
(nba/box/<season>/<date>.json) is complete. Per team and player:

  before  salary and status (DraftKings' export, data/dk/nba/<date>_<group>.csv); ETR's projection, ceiling and projected
          ownership (public by the owner's override of 2026-12-11, as in analysis/nba/dk/<date>_<group>.csv); the page's
          simulated field's share (data/dk/nba/field); avg_min: his average minutes in the games he played before that day
          this season (ETR's file carries no minutes)
  after   minutes, started, DraftKings points (cbb_daily.dk_points: NBA Classic scoring) from the box; real ownership: the
          share of the night's entries on this slate that had him, every contest on file pooled, Jon's entries left out
  users   Jon and the provisional cohort (COHORT): entries, distinct lineups, top-10% rate, and each player's share of the
          user's distinct lineups. The page marks a core at CORE_AT%+ and a fade when the field has FADE_FIELD%+ and the
          user FADE_USER% or less (the college rule).
  marks   Jon's own Core / Fade marks when the saved build carries them (analysis/nba/dk/builds/dk_bank_<slate>.json:
          stars -> core, fades -> fade), else none (the page falls back to what his lineups imply).

  python3 scripts/dk_review_nba.py --brr ../battle-royale-research [--slate 2026-12-21_158630] [--out DIR]
"""
import argparse
import csv
import glob
import io
import json
import os
import re
import sys
import unicodedata
import zipfile
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cbb_daily as C  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "analysis", "nba", "dk", "review")
ME = "jonboyjackson"
# The provisional cohort (2026-12-22, 7 slates: nobody is separable from luck yet; see the session's report). Reviewed at 20 slates.
COHORT = [["shanemoore27", "SM"], ["younggodaka", "YG"], ["spocker14", "SP"], ["chfen07", "CF"]]
POS = re.compile(r"(?:^| )(?:PG|SG|SF|PF|C|G|F|UTIL) ")
ON_SLATE = 0.99        # a contest is on this slate when this share of its drafted lineup slots are the slate's players


def norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z ]", "", s.replace("-", " "))
    return " ".join(w for w in s.split() if w not in ("jr", "sr", "ii", "iii", "iv", "v"))


def num(x):
    try:
        v = float(str(x).replace("$", "").replace(",", "").replace("%", ""))
        return v if v == v else None
    except ValueError:
        return None


def slates(brr):
    """{(date, group): ETR's last banked file}."""
    out = {}
    for f in sorted(glob.glob(os.path.join(brr, "data", "dk", "nba", "sources", "etr", "*.csv"))):
        m = re.match(r"(\d{4}-\d{2}-\d{2})_(\d+)(?:_(\d+))?\.csv$", os.path.basename(f))
        if m:
            out[(m.group(1), m.group(2))] = f
    return out


def season(date):
    y = int(date[:4]) - (1 if int(date[5:7]) < 8 else 0)
    return "%d-%02d" % (y, (y + 1) % 100)


def boxes(brr, date):
    """(the day's box or None, {(team, norm name): average minutes before that day})."""
    d = os.path.join(brr, "nba", "box", season(date))
    day, tot = None, {}
    for f in sorted(glob.glob(os.path.join(d, "*.json"))):
        dd = os.path.basename(f)[:10]
        if dd > date:
            break
        b = json.load(open(f))
        if dd == date:
            day = b
            break
        for p in b.get("players", []):
            if (p.get("min") or 0) > 0:
                k = norm(p["name"])
                t = tot.setdefault(k, [0.0, 0])
                t[0] += p["min"]
                t[1] += 1
    return day, {k: v[0] / v[1] for k, v in tot.items()}


def standings(brr, date):
    """[(contest id, [(user, rank, entries, frozenset of player names)])] for the day's files."""
    out = []
    for f in sorted(glob.glob(os.path.join(brr, "data", "dk_contests", "nba", date, "*_final.zip"))):
        cid = re.search(r"_(\d+)_final", f).group(1)
        z = zipfile.ZipFile(f)
        rows = list(csv.reader(io.StringIO(z.read(z.namelist()[0]).decode("utf-8-sig"))))
        h = rows[0]
        ir, iu, il = h.index("Rank"), h.index("EntryName"), h.index("Lineup")
        ent = [r for r in rows[1:] if len(r) > il and r[iu]]
        n = len(ent)
        out.append((cid, [(re.sub(r"\s*\(.*", "", r[iu]).lower(), int(float(r[ir])), n,
                           frozenset(t.strip() for t in POS.split(r[il]) if t.strip())) for r in ent]))
    return out


def contest_names(brr, date):
    out = {}
    for f in glob.glob(os.path.join(brr, "data", "dk", "nba", date + "_*_lobby.json")):
        for c in json.load(open(f)).get("contests", []):
            out[str(c["id"])] = {"name": c.get("name"), "fee": c.get("entry_fee")}
    return out


def build(brr, date, g, etr_file):
    pool_f = os.path.join(brr, "data", "dk", "nba", "%s_%s.csv" % (date, g))
    if not os.path.exists(pool_f):
        return None, "no DraftKings export for the slate"
    box, avg = boxes(brr, date)
    if not box or not box.get("complete"):
        return None, "the day's box isn't complete"
    st = standings(brr, date)
    if not st:
        return None, "no contest standings"
    pool = list(csv.DictReader(open(pool_f, encoding="utf-8-sig")))
    by_name = {p["Name"].strip(): p for p in pool}
    E = {}
    for r in csv.DictReader(open(etr_file, encoding="utf-8-sig")):
        if r.get("DKSlateID") and num(r.get("FPTS")) is not None:
            E[str(r["DKSlateID"]).split(".")[0]] = {"fp": num(r["FPTS"]), "own": num(r.get("ProjOwn")), "ceil": num(r.get("Ceiling"))}
    ff = os.path.join(brr, "data", "dk", "nba", "field", "%s_%s.json" % (date, g))
    sim = (json.load(open(ff)).get("own_field") or {}) if os.path.exists(ff) else {}
    bx, last = {}, {}
    for p in box["players"]:
        bx[(p["team"], norm(p["name"]))] = p
        last.setdefault((p["team"], norm(p["name"]).split(" ")[-1]), []).append(p)
    names = contest_names(brr, date)
    # the contests on this slate, pooled; Jon's entries out of the field
    on, field, users = [], Counter(), {}
    nf = 0
    for cid, ent in st:
        slots = sum(len(l) for _, _, _, l in ent)
        hit = sum(1 for _, _, _, l in ent for p in l if p in by_name)
        if not slots or hit / slots < ON_SLATE:
            continue
        on.append({"id": cid, "name": (names.get(cid) or {}).get("name"), "fee": (names.get(cid) or {}).get("fee"), "entries": len(ent)})
        for u, rank, n, l in ent:
            if u != ME:
                nf += 1
                field.update(l)
            if u == ME or any(u == c[0] for c in COHORT):
                x = users.setdefault(u, {"ent": 0, "t10": 0, "lu": set()})
                x["ent"] += 1
                x["t10"] += (rank - 0.5) / n < 0.10
                x["lu"].add(l)
    if not on:
        return None, "no contest on this slate in the day's standings"
    U = {}
    for u, x in users.items():
        c = Counter(p for l in x["lu"] for p in l)
        U[u] = {"entries": x["ent"], "lineups": len(x["lu"]), "top10": round(100.0 * x["t10"] / x["ent"], 1),
                "x": {by_name[p]["ID"]: round(100.0 * v / len(x["lu"]), 1) for p, v in c.items() if p in by_name}}
    teams = {}
    for p in pool:
        pid, t = p["ID"], p["TeamAbbrev"]
        gm = (p.get("Game Info") or "").split(" ")[0]
        b = bx.get((t, norm(p["Name"])))        # the box carries DraftKings' team codes
        if not b:        # a first-name variant (Alexandre / Alex): the team's only player with that last name
            c = last.get((t, norm(p["Name"]).split(" ")[-1])) or []
            b = c[0] if len(c) == 1 and (t, norm(c[0]["name"])) not in {(q["TeamAbbrev"], norm(q["Name"])) for q in pool} else None
        e = E.get(pid) or {}
        T = teams.setdefault(t, {"game": gm, "players": []})
        a = {k: (b or {}).get(k) or 0 for k in ("pts", "reb", "ast", "stl", "blk", "tov")}
        a["tpm"] = (b or {}).get("fg3m") or 0
        T["players"].append({
            "id": pid, "espn": (b or {}).get("id"), "name": p["Name"].strip(), "pos": p.get("Position"), "sal": int(num(p["Salary"]) or 0),
            "status": p.get("Status") or "", "etr": e.get("fp"), "etr_own": e.get("own"), "ceil": e.get("ceil"),
            "sim_own": sim.get(pid), "avg_min": None if norm(p["Name"]) not in avg else round(avg[norm(p["Name"])], 1),
            "min": (b or {}).get("min") or 0, "st": bool((b or {}).get("starter")), "dk": C.dk_points(a) if b else 0,
            "own": round(100.0 * field.get(p["Name"].strip(), 0) / nf, 1) if nf else None})
    for T in teams.values():
        T["players"].sort(key=lambda r: (-(r["etr"] or 0), r["id"]))
    marks = None
    bf = os.path.join(ROOT, "analysis", "nba", "dk", "builds", "dk_bank_%s_%s.json" % (date, g))
    if os.path.exists(bf):
        bd = json.load(open(bf))
        core, fade = [str(i) for i in (bd.get("stars") or [])], [str(i) for i in (bd.get("fades") or [])]
        if core or fade:
            marks = {"core": core, "fade": fade}
    return {"kind": "dk-nba-review", "slate": "%s_%s" % (date, g), "day": date, "draft_group": g, "me": ME, "cohort": COHORT,
            "rule": {"core_at": 50, "fade_field": 20, "fade_user": 5},
            "field": {"contests": on, "entries": nf}, "users": U, "marks": marks, "teams": teams}, None


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--brr", default=os.path.join(os.path.dirname(ROOT), "battle-royale-research"))
    p.add_argument("--slate", help="<date>_<draft group>: only this slate")
    p.add_argument("--out", default=OUT)
    a = p.parse_args(argv)
    os.makedirs(a.out, exist_ok=True)
    for (date, g), f in sorted(slates(a.brr).items()):
        name = "%s_%s" % (date, g)
        if a.slate and a.slate != name:
            continue
        if not os.path.isdir(os.path.join(a.brr, "data", "dk_contests", "nba", date)):
            continue
        d, why = build(a.brr, date, g, f)
        if not d:
            print("%s: no review (%s)" % (name, why))
            continue
        json.dump(d, open(os.path.join(a.out, name + ".json"), "w"), separators=(",", ":"))
        pl = [r for T in d["teams"].values() for r in T["players"]]
        print("%s: %d teams, %d players (%d played, %d with ETR); %d contests, %d entries; %s" % (
            name, len(d["teams"]), len(pl), sum(r["min"] > 0 for r in pl), sum(r["etr"] is not None for r in pl), len(d["field"]["contests"]),
            d["field"]["entries"], ", ".join("%s %d/%d" % (u, x["entries"], x["lineups"]) for u, x in sorted(d["users"].items()))))
    idx = []
    for f in sorted(glob.glob(os.path.join(a.out, "2*.json"))):
        d = json.load(open(f))
        idx.append({"slate": d["slate"], "day": d["day"], "draft_group": d["draft_group"], "games": len(set(T["game"] for T in d["teams"].values())),
                    "entries": d["field"]["entries"]})
    json.dump({"kind": "dk-nba-review-index", "slates": idx}, open(os.path.join(a.out, "index.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
