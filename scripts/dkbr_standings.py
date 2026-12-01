"""DraftKings NBA Battle Royale standings: ingest the owner's contest exports and run the pre-registered tests
(analysis/nba/dk_br/prereg.md). DK only: nothing here reads or writes Underdog contest data.

  ingest  every export in --raw (default ../battle-royale-research/nba/inputs/dk_br/standings), named
          <date>_<contest id>_<label>_<stage>.csv with stage pretip (the drafted field, kept as that record) or final.
          Writes analysis/nba/dk_br/standings/<date>_<contest id>_<stage>.csv.gz, one row per lineup:
            rank, entry_id, user, entry_k, entry_n, points, g1 g2 fc1 fc2 u1 u2 bench, g, fc, shape
          plus <date>_<contest id>_<stage>_players.csv (player, pos, drafted_pct, fpts) and the index contests.csv.
  tests   for every contest with a final export: the three pre-registered tests, per contest, per slate and pooled,
          written to analysis/nba/dk_br/tests.md and tests.json.

  python3 scripts/dkbr_standings.py ingest|tests [--raw DIR]

Definitions:
  finish   percentile of rank within the contest, (rank - 1) / (lineups - 1): 0 is first, 1 is last.
  played   minutes > 0 in our box score for the night (analysis/nba/daily/<date>_*_main.csv); a player not there
           counts as played when his final DK points are not 0.
  shape    G count - F/C count among the seven, positions from the export's Roster Position column (DK eligibility).
  known    out at lock: zero or absent in ETR's at-lock full-day file (<date>_ETR_NBA_Full_Day_Projections_lock.csv,
           beside the standings folder; the owner's rule: absent means ruled out, a projection means in). A dead player
           who was known out at lock could have been avoided; one who wasn't is a surprise (a late scratch).
  Q        tagged Questionable or Doubtful in any of our day's snapshots (morning, afternoon, at lock) in the daily
           record: the tag a drafter could have seen when his pod filled.
"""
import argparse, csv, glob, gzip, json, os, re, sys
from collections import defaultdict

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "analysis", "nba", "dk_br")
STAND = os.path.join(OUT, "standings")
DAILY = os.path.join(ROOT, "analysis", "nba", "daily")
RAW = os.path.join(ROOT, "..", "battle-royale-research", "nba", "inputs", "dk_br", "standings")
ME = "JonBoyJackson"
SLOTS = ["g1", "g2", "fc1", "fc2", "u1", "u2", "bench"]
LINE_COLS = ["rank", "entry_id", "user", "entry_k", "entry_n", "points"] + SLOTS + ["g", "fc", "shape"]
# the pre-registered bar (prereg.md): no conclusion before it is met
BAR = {"slates": 8, "per_group": 100, "same_sign": 6}


ALIAS = {"alexandre sarr": "alex sarr", "cameron johnson": "cam johnson", "herbert jones": "herb jones"}   # DK name -> ours


def norm(s):
    s = re.sub(r"[.'’]", "", (s or "").lower()).replace("-", " ")
    s = re.sub(r"\b(jr|sr|ii|iii|iv)\b", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    return ALIAS.get(s, s)


def parse_lineup(text):
    """'G a G b F/C c F/C d UTIL e UTIL f BENCH g' -> the seven names in slot order ([] when not drafted yet)."""
    parts = re.findall(r"(?:^| )(G|F/C|UTIL|BENCH) (.+?)(?= (?:G|F/C|UTIL|BENCH) |$)", (text or "").strip())
    return [name.strip() for _, name in parts] if len(parts) == 7 else []


def positions(body, raw):
    """DK eligibility (G or F/C) for every drafted player: from the G and F/C slots he filled in any lineup; for a
    player only ever used at UTIL or bench, DK's pre-draft rankings files banked beside the standings, then our
    model's position (the mirror's nba_morning.json: G is G, anything else F/C)."""
    pos = {}
    for r in body:
        if r and r[1]:
            for slot, name in re.findall(r"(?:^| )(G|F/C|UTIL|BENCH) (.+?)(?= (?:G|F/C|UTIL|BENCH) |$)", (r[5] or "").strip()):
                if slot in ("G", "F/C"):
                    pos[name.strip()] = slot
    for f in glob.glob(os.path.join(raw, "..", "*DkPreDraftRankings*.csv")):
        for r in csv.DictReader(open(f, encoding="utf-8-sig")):
            if r.get("Name") and r["Name"] not in pos:
                pos[r["Name"]] = "G" if r.get("Position") == "G" else "F/C"
    morning = os.path.join(ROOT, "..", "jonboybeats", "br-adp-mirror", "nba_morning.json")
    if os.path.exists(morning):
        by = {norm(p["name"]): p.get("pos") for p in json.load(open(morning)).get("players", [])}
        for r in body:
            for name in parse_lineup(r[5] if len(r) > 5 else ""):
                if name not in pos and norm(name) in by:
                    pos[name] = "G" if by[norm(name)] == "G" else "F/C"
    return pos


def ingest(raw):
    os.makedirs(STAND, exist_ok=True)
    index = []
    for path in sorted(glob.glob(os.path.join(raw, "*.csv"))):
        m = re.match(r"(\d{4}-\d{2}-\d{2})_(\d+)_(.+)_(pretip|final)\.csv$", os.path.basename(path))
        if not m:
            print("  skipped (name not <date>_<id>_<label>_<stage>.csv):", os.path.basename(path)); continue
        date, cid, label, stage = m.groups()
        rows = list(csv.reader(open(path, encoding="utf-8-sig")))
        head, body = rows[0], rows[1:]
        # the player block's "Roster Position" is the slot he filled (one row per player and slot), not his eligibility
        players = []
        for r in body:
            if len(r) > 10 and r[7]:
                players.append({"player": r[7], "slot": r[8], "drafted_pct": r[9].rstrip("%"), "fpts": r[10]})
        pos = positions(body, raw)
        lines = []
        for r in body:
            if not r or not r[0] or not r[1]:
                continue
            names = parse_lineup(r[5])
            um = re.match(r"(.+?) \((\d+)/(\d+)\)$", r[2])
            user, k, n = (um.group(1), um.group(2), um.group(3)) if um else (r[2], "1", "1")
            g = sum(1 for x in names if pos.get(x) == "G")
            fc = len(names) - g
            lines.append([r[0], r[1], user, k, n, r[4]] + (names or [""] * 7) + [g if names else "", fc if names else "",
                         "%d-%d" % (g, fc) if names else ""])
        base = os.path.join(STAND, "%s_%s_%s" % (date, cid, stage))
        with gzip.open(base + ".csv.gz", "wt", newline="") as f:
            w = csv.writer(f); w.writerow(LINE_COLS); w.writerows(lines)
        with open(base + "_players.csv", "w", newline="") as f:
            w = csv.DictWriter(f, ["player", "slot", "pos", "drafted_pct", "fpts"]); w.writeheader()
            w.writerows([dict(x, pos=pos.get(x["player"], "")) for x in players])
        users = defaultdict(int)
        for l in lines:
            users[l[2]] += 1
        unknown = sorted({x for l in lines for x in l[6:13] if x and x not in pos})
        index.append({"date": date, "contest_id": cid, "label": label, "stage": stage, "lineups": len(lines),
                      "users": len(users), "max_per_user": max(users.values()) if users else 0,
                      "mine": users.get(ME, 0), "source": os.path.basename(path)})
        print("  %s %s %-12s %-6s %5d lineups, %4d users (max %d, mine %d)%s" % (
            date, cid, label, stage, len(lines), len(users), index[-1]["max_per_user"], index[-1]["mine"],
            "; positions unknown for " + ", ".join(unknown) if unknown else ""))
    with open(os.path.join(STAND, "contests.csv"), "w", newline="") as f:
        w = csv.DictWriter(f, ["date", "contest_id", "label", "stage", "lineups", "users", "max_per_user", "mine", "source"])
        w.writeheader(); w.writerows(index)
    return index


def day_record(date):
    """{normalized name: (minutes or None, tagged Q/D at any snapshot)} from the night's daily record(s)."""
    out = {}
    for path in glob.glob(os.path.join(DAILY, date + "_*_main.csv")):
        for r in csv.DictReader(open(path)):
            mins = r.get("min")
            tags = {(r.get(c) or "").strip() for c in ("injury_am", "injury_pm", "injury")}
            out[norm(r.get("name"))] = (float(mins) if mins not in (None, "") else 0.0, bool(tags & {"Questionable", "Doubtful"}))
    return out


MIRROR = os.path.join(ROOT, "..", "jonboybeats", "br-adp-mirror")
BOX = os.path.join(OUT, "box")
ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba"


def espn_minutes(date):
    """{normalized name: minutes} for every player in the night's ESPN box scores (0 for a DNP), cached in
    analysis/nba/dk_br/box/<date>.json once every game is final. The daily record covers only Underdog's pool, so a deep
    DK player needs this to be judged by minutes rather than by DK points."""
    import urllib.request
    path = os.path.join(BOX, date + ".json")
    if os.path.exists(path):
        return json.load(open(path))
    get = lambda u: json.load(urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"}), timeout=30))
    try:
        sb = get(ESPN + "/scoreboard?dates=" + date.replace("-", ""))
    except Exception as e:
        print("  ESPN scoreboard for %s: %s" % (date, e)); return {}
    out, final = {}, True
    for ev in sb.get("events", []):
        final = final and ev["status"]["type"]["state"] == "post"
        try:
            summ = get(ESPN + "/summary?event=" + ev["id"])
        except Exception as e:
            print("  ESPN box %s: %s" % (ev["id"], e)); final = False; continue
        for t in (summ.get("boxscore") or {}).get("players", []):
            st = (t.get("statistics") or [{}])[0]
            keys = st.get("keys") or st.get("labels") or []
            for a in st.get("athletes", []):
                mins = 0.0
                if not a.get("didNotPlay") and a.get("stats"):
                    k = keys.index("minutes") if "minutes" in keys else keys.index("MIN") if "MIN" in keys else -1
                    try:
                        mins = float(str(a["stats"][k]).split(":")[0]) if k >= 0 else 0.0
                    except ValueError:
                        mins = 0.0
                out[norm(a["athlete"]["displayName"])] = mins
    if out and final:
        os.makedirs(BOX, exist_ok=True)
        json.dump(out, open(path, "w"), indent=0, sort_keys=True)
    return out


def sit_q(date, before):
    """Names our injury feed tagged Questionable or Doubtful in any snapshot from the morning of <date> up to <before>
    (the contest's start, UTC ISO): the mirror's nba_sit.json history. Beside the daily record's Underdog tags, so a
    DK-only player the board's feed flagged counts too (added 2026-12-01; see prereg.md)."""
    import subprocess
    if not os.path.isdir(os.path.join(MIRROR, ".git")):
        return set()
    try:
        log = subprocess.run(["git", "-C", MIRROR, "log", "--since=%sT08:00:00Z" % date, "--until=%s" % before, "--format=%H", "--", "nba_sit.json"],
                             capture_output=True, text=True, check=True).stdout.split()
    except Exception:
        return set()
    names = set()
    for h in log:
        try:
            d = json.loads(subprocess.run(["git", "-C", MIRROR, "show", "%s:nba_sit.json" % h], capture_output=True, text=True, check=True).stdout)
        except Exception:
            continue
        for k, v in (d.get("players") or {}).items():
            if str(v.get("situation", "")).startswith("Q") or v.get("situation") == "D":
                names.add(norm(v.get("name") or k))
    return names


def contest_start(cid):
    p = os.path.join(OUT, "payouts", "%s.json" % cid)
    if not os.path.exists(p):
        return None
    d = json.load(open(p)); c = d.get("contestDetail", d)
    return (c.get("contestStartTime") or "")[:19] + "Z" if c.get("contestStartTime") else None


def lock_in(date, raw):
    """{normalized name: True if in at lock} from ETR's at-lock file, or None when there is none for the date."""
    path = os.path.join(raw, "..", date + "_ETR_NBA_Full_Day_Projections_lock.csv")
    if not os.path.exists(path):
        return None
    out = {}
    for r in csv.DictReader(open(path, encoding="utf-8-sig")):
        try:
            out[norm(r.get("Player"))] = float(r.get("DK Proj") or 0) > 0
        except ValueError:
            out[norm(r.get("Player"))] = False
    return out


def mean(xs):
    return sum(xs) / len(xs) if xs else None


def tests(raw=RAW):
    idx = list(csv.DictReader(open(os.path.join(STAND, "contests.csv")))) if os.path.exists(os.path.join(STAND, "contests.csv")) else []
    finals = [c for c in idx if c["stage"] == "final"]
    res = {"bar": BAR, "contests": [], "pooled": {}}
    groups = {"d": ["all 7 played", "dead, all known out at lock", "dead, a surprise"], "a": ["7 live", "6 live", "5 or fewer"], "b": ["4-3/3-4", "5-2/2-5", "6-1 or worse"],
              "c": ["no Q", "Q played", "Q sat"]}
    pooled = {t: {g: [] for g in gs} for t, gs in groups.items()}
    by_slate = defaultdict(lambda: {t: {g: [] for g in gs} for t, gs in groups.items()})
    for c in finals:
        rec = day_record(c["date"]); lock = lock_in(c["date"], raw); box = espn_minutes(c["date"])
        start = contest_start(c["contest_id"]) or c["date"] + "T23:59:59Z"
        qfeed = sit_q(c["date"], start)
        if not rec:
            print("  %s %s: no daily record for %s yet, skipped" % (c["contest_id"], c["label"], c["date"])); continue
        fp = {r["player"]: float(r["fpts"] or 0) for r in csv.DictReader(open(os.path.join(STAND, "%s_%s_final_players.csv" % (c["date"], c["contest_id"]))))}
        lines = [r for r in csv.DictReader(gzip.open(os.path.join(STAND, "%s_%s_final.csv.gz" % (c["date"], c["contest_id"])), "rt")) if r["g1"]]
        n = len(lines)
        missing = set()
        cg = {t: {g: [] for g in gs} for t, gs in groups.items()}
        for l in lines:
            finish = (int(l["rank"]) - 1) / max(1, n - 1)
            names = [l[s] for s in SLOTS]
            played, q_any, q_played, surprise = 0, False, False, False
            for x in names:
                r, k = rec.get(norm(x)), norm(x)
                if r is not None:
                    on = r[0] > 0; q = r[1]
                elif k in box:
                    on = box[k] > 0; q = False
                else:
                    missing.add(x); on = fp.get(x, 0) != 0; q = False
                q = q or k in qfeed
                played += on
                if not on and (lock is None or lock.get(norm(x), False)):
                    surprise = True         # dead but in at lock (or no lock file to say otherwise)
                if q:
                    q_any = True; q_played = q_played or on
            ga = "7 live" if played == 7 else "6 live" if played == 6 else "5 or fewer"
            g = int(l["g"]); gb = "4-3/3-4" if g in (3, 4) else "5-2/2-5" if g in (2, 5) else "6-1 or worse"
            gc = "no Q" if not q_any else "Q played" if q_played else "Q sat"
            gd = "all 7 played" if played == 7 else "dead, a surprise" if surprise else "dead, all known out at lock"
            for t, k in (("d", gd), ("a", ga), ("b", gb), ("c", gc)):
                cg[t][k].append(finish); pooled[t][k].append(finish); by_slate[c["date"]][t][k].append(finish)
        res["contests"].append({"date": c["date"], "contest_id": c["contest_id"], "label": c["label"], "lineups": n, "lock_file": lock is not None,
                                "not_in_box": sorted(missing),
                                "groups": {t: {k: {"n": len(v), "finish": mean(v)} for k, v in gs.items()} for t, gs in cg.items()}})
    res["pooled"] = {t: {k: {"n": len(v), "finish": mean(v)} for k, v in gs.items()} for t, gs in pooled.items()}
    # the bar: per slate, does the hypothesised group finish better (lower percentile) than the comparison?
    pairs = {"a": [("7 live", "6 live"), ("6 live", "5 or fewer")], "b": [("4-3/3-4", "5-2/2-5")], "c": [("Q played", "Q sat"), ("Q sat", "no Q")]}
    res["slates"] = sorted(by_slate)
    res["signs"] = {}
    for t, prs in pairs.items():
        for a, b in prs:
            wins = sum(1 for d in by_slate if by_slate[d][t][a] and by_slate[d][t][b] and mean(by_slate[d][t][a]) < mean(by_slate[d][t][b]))
            have = sum(1 for d in by_slate if by_slate[d][t][a] and by_slate[d][t][b])
            enough = have >= BAR["slates"] and len(pooled[t][a]) >= BAR["per_group"] and len(pooled[t][b]) >= BAR["per_group"]
            res["signs"]["%s: %s vs %s" % (t, a, b)] = {"better_slates": wins, "slates": have, "meets_bar": enough and wins >= BAR["same_sign"]}
    json.dump(res, open(os.path.join(OUT, "tests.json"), "w"), indent=1)
    write_md(res, groups)
    return res


def write_md(res, groups):
    names = {"d": "Dead players: known out at lock vs a surprise (descriptive, beside test a)", "a": "(a) Live players: finish by how many of the seven played", "b": "(b) Shape: finish by G/F-C split",
             "c": "(c) Q players: lineups with a Q/Doubtful, by whether he played"}
    f1 = lambda x: "" if x is None else "%.3f" % x
    L = ["# DK Battle Royale: the pre-registered tests", "",
         "Finish = percentile of rank in the contest (0 first, 1 last; lower is better). DK only. "
         "No conclusion before %d slates, %d+ lineups a group pooled, and the same sign on %d of %d slates (prereg.md); "
         "until then every line here is directional only." % (BAR["slates"], BAR["per_group"], BAR["same_sign"], BAR["slates"]), "",
         "Slates graded: %d (%s)" % (len(res["slates"]), ", ".join(res["slates"]) or "none yet: waiting for a final-score export"), ""]
    for t in ("a", "d", "b", "c"):
        L += ["## " + names[t], "", "| group | pooled n | pooled finish |" + "".join(" %s %s |" % (c["date"], c["label"]) for c in res["contests"]),
              "|---|---|---|" + "---|" * len(res["contests"])]
        for g in groups[t]:
            p = res["pooled"][t][g]
            L.append("| %s | %d | %s |" % (g, p["n"], f1(p["finish"])) +
                     "".join(" %s (%d) |" % (f1(c["groups"][t][g]["finish"]), c["groups"][t][g]["n"]) for c in res["contests"]))
        L.append("")
    L += ["## Against the bar", "", "| comparison | slates better | slates with both | meets the bar |", "|---|---|---|---|"]
    for k, v in res["signs"].items():
        L.append("| %s | %d | %d | %s |" % (k, v["better_slates"], v["slates"], "yes" if v["meets_bar"] else "not yet"))
    for c in res["contests"]:
        if c["not_in_box"]:
            L += ["", "%s %s: not in our box score (played = DK points not 0): %s" % (c["date"], c["label"], ", ".join(c["not_in_box"]))]
    open(os.path.join(OUT, "tests.md"), "w").write("\n".join(L) + "\n")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["ingest", "tests"])
    ap.add_argument("--raw", default=RAW)
    a = ap.parse_args()
    if a.cmd == "ingest":
        ingest(a.raw)
    else:
        r = tests(a.raw)
        print(open(os.path.join(OUT, "tests.md")).read())
