#!/usr/bin/env python3
"""RotoWire college news for the DraftKings tag watcher (owner's ask, 2026-12-30): a morning roll-up of every tagged
player on the slate with RotoWire's latest line on him, phone alerts on new availability or starter news through the
day, and each team's last real starting five for the starters reminder. Reads RotoWire's free pages only (the news feed,
player pages, the injury table, team rosters and last-five-starters tables), lightly: one read a second, the feed every
10 minutes, tagged players' pages every 30. RotoWire's words go to the phone only: never to a file, a log or the state.
Quiet on failure: a read that fails is skipped and tried again later; the DraftKings alerts don't depend on any of it.

RotoWire answers 403 to Python's own fetcher and serves curl, so reads go through curl under its own name."""
import base64, datetime, difflib, hashlib, html, json, os, re, subprocess, sys, time, urllib.request
from zoneinfo import ZoneInfo

RW = "https://www.rotowire.com"
PT, ET = ZoneInfo("America/Los_Angeles"), ZoneInfo("America/New_York")
FEED_EVERY, PAGES_EVERY, SETUP_EVERY = 600, 1800, 1800   # seconds
SWEEPS = [("6 AM", 6), ("11 AM", 11), ("1 PM", 13)]        # Pacific, on the slate's day (Jon): the first is the full
                                                         # morning roll-up, the rest say what is new; one more an hour
                                                         # before lock when none of these falls within 45 minutes of it
MAX_PAGES = 30                                           # player pages a refresh, dearest salaries first
SWEEP_PAGES, SWEEP_MINUTES = 170, 15                     # for a roll-up: every player projected 15+ minutes too, so an
                                                         # injury RotoWire has and DraftKings doesn't is found (Jon)
TEAMS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "rw_teams.json")
ALIAS = {"uconn": "connecticut", "olemiss": "mississippi", "ncstate": "northcarolinastate",
         "smu": "southernmethodist", "tcu": "texaschristian", "ucf": "centralflorida", "byu": "brighamyoung",
         "lsu": "louisianastate", "vcu": "virginiacommonwealth", "unlv": "nevadalasvegas", "pitt": "pittsburgh",
         "umass": "massachusetts", "stjohns": "stjohnsny", "miami": "miamifl", "saintmarys": "stmarysca"}
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
VERDICTS = [   # first match wins; the order matters ("isn't in the starting lineup" before "starting lineup")
    ("BENCH", r"(isn't|is not|not|won't be) in the starting (lineup|five)|com(e|ing) off the bench|return(s|ing)? to (the )?bench|will not start|won't start"),
    ("SAT", r"did not play|didn't play|sat out|did not dress|didn't dress|was held out|missed (mon|tues|wednes|thurs|fri|satur|sun)day"),
    ("OUT", r"won't play|will not play|is out\b|ruled out|remains out|isn't dressed|not dressed|is not dressed|will miss|will be sidelined|is sidelined|out indefinitely|out for the (season|year)|won't return|will not return|unavailable|not expected to play|is not available|isn't available"),
    ("DOUBTFUL", r"doubtful|unlikely to play"),
    ("Q", r"questionable|game-time decision|gametime decision|may be available|could return|uncertain|day-to-day|might play|status is unclear|is in question"),
    ("START", r"will start|is starting|in the starting (lineup|five)|gets? the start|draws? the start"),
    ("IN", r"is available|will be available|will play|will return|is expected to play|has been cleared|is good to go|will suit up|is active|available (for|against|to play)"),
]
LABEL = {"OUT": "OUT", "DOUBTFUL": "DOUBTFUL", "Q": "QUESTIONABLE", "IN": "AVAILABLE", "BENCH": "NOT STARTING",
         "START": "STARTING", "SAT": "SAT LAST GAME", None: "NEWS"}
TEXT = {}   # blurb key -> (headline, text): this run's memory only
PUB_BRANCH, PUB_DIR = "rw-data", "cbb_rw"   # the minutes sheet's file: <PUB_DIR>/<day>_<draft group>.json on this branch


def fetch(path):
    try:
        r = subprocess.run(["curl", "-s", "-f", "-m", "25", RW + path], capture_output=True, timeout=40)
        time.sleep(1)
        return r.stdout.decode("utf-8", "ignore") if r.returncode == 0 and r.stdout else None
    except Exception:
        return None


def table(path):
    try:
        d = json.loads(fetch(path) or "null")
        return d if isinstance(d, list) else None
    except Exception:
        return None


def norm(s):
    s = re.sub(r"\b(jr|sr|ii|iii|iv|v)\b\.?", "", (s or "").lower().replace("&", "and"))
    return re.sub(r"[^a-z0-9]", "", s.replace("saint ", "st "))


def clean(x):
    return html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", x or ""))).strip()


def blurbs(page, url=None):
    """News items on a feed or player page: {url, id, date, headline, text}. The subscribers' analysis is left out."""
    out = []
    for b in re.split(r'<div class="news-update[ "]', page or "")[1:]:
        b = b[:8000]
        g = lambda k: (lambda m: clean(m.group(1)) if m else "")(re.search(r"news-update__" + k + r"[^>]*>(.*?)</div>", b, re.S))
        u = re.search(r'href="(/cbasketball/player/[a-z0-9-]+)"', b)
        u = u.group(1) if u else url
        try:
            d = datetime.datetime.strptime(g("timestamp"), "%B %d, %Y").date()
        except Exception:
            continue
        if u and g("headline"):
            out.append({"url": u, "id": u.rsplit("-", 1)[-1], "date": d, "headline": g("headline"), "text": g("news")})
    return out


def key(b):
    return hashlib.sha1(("%s|%s|%s" % (b["id"], b["date"], b["headline"])).encode()).hexdigest()[:12]


def verdict(b):
    t = (b["headline"] + ". " + b["text"]).lower()
    for v, rx in VERDICTS:
        if re.search(rx, t):
            return v
    return None


def recap(b):
    return bool(re.search(r"\d+ points|\(\d+-\d+ fg|\d+ rebounds|\d+ minutes", b["text"].lower())) and verdict(b) in (None, "START", "BENCH")


def applies(b, tip, now):
    """Is this blurb about tonight's game? A named weekday must be the game's; with none named it must be a day old at most."""
    age = (now.astimezone(PT).date() - b["date"]).days
    days = [d for d in WEEKDAYS if d.lower() in (b["headline"] + " " + b["text"]).lower()]
    if verdict(b) == "SAT" or age < 0:
        return False
    if days:
        return WEEKDAYS[tip.astimezone(ET).weekday()] in days and age <= 5
    return age <= 1


def match_team(abbr, city, names, teams):
    """RotoWire's team id for a DraftKings team: closest names first, proven by the roster sharing 4+ players."""
    want = {norm(city), norm(abbr), ALIAS.get(norm(abbr), ""), ALIAS.get(norm(city), "")} - {""}
    ranked = sorted(teams.items(), key=lambda kv: -max(difflib.SequenceMatcher(None, x, norm(kv[1][0])).ratio() for x in want))
    for tid, _ in ranked[:3]:
        roster = table("/cbasketball/tables/team-roster.php?team=" + tid)
        if roster and len({norm(r.get("firstname", "") + r.get("lastname", "")) for r in roster} & names) >= 4:
            return tid, roster
    return None, None


def setup(S, r):
    """Once a slate: each team's RotoWire id, its roster (player -> page) and its last real starting five."""
    try:
        teams = json.load(open(TEAMS))
    except Exception:
        return
    for abbr, city in S["teams"].items():
        if abbr in r["teams"]:
            continue
        mine = {pid: p for pid, p in S["P"].items() if p["team"] == abbr}
        tid, roster = match_team(abbr, city, {norm(p["name"]) for p in mine.values()}, teams)
        r["teams"][abbr] = tid or ""
        if not tid:
            print("rw: no team match for %s" % abbr)
            continue
        by = {norm(x.get("firstname", "") + x.get("lastname", "")): x for x in roster}
        for pid, p in mine.items():
            x = by.get(norm(p["name"])) or {}
            if x.get("playerURL"):
                r["players"][str(pid)] = x["playerURL"]
                r.setdefault("pos", {})[str(pid)] = (x.get("position") or "")[:1].upper()   # G, F or C, for the starters list
        last = table("/cbasketball/tables/starters-last-five.php?team=" + tid)
        if last:
            g = last[0]
            r["starters"][abbr] = {"date": g.get("date", ""), "opp": g.get("opp", ""),
                                   "five": [norm(g.get("starter%d" % i, "")) for i in range(1, 6)],
                                   "games": [{"date": x.get("date", ""), "opp": x.get("opp", ""),
                                              "five": [x.get("starter%d" % i, "") for i in range(1, 6)]} for x in last[:5]]}


def step(S, st, now, push, context, matters):
    """One pass for one slate. S is the watcher's slate, st its saved state for the slate."""
    day = S["lock"].astimezone(PT).date()
    slot = {n: datetime.datetime.combine(day, datetime.time(h), PT) for n, h in SWEEPS}
    pre = S["lock"] - datetime.timedelta(minutes=60)
    if all(abs((pre - t).total_seconds()) >= 45 * 60 for t in slot.values()):
        slot["before lock"] = pre
    if now < slot["6 AM"] or now >= S["last"]:
        return
    r = st.setdefault("rw", {"teams": {}, "players": {}, "starters": {}, "seen": [], "verdict": {}, "based": False,
                             "setup_at": 0, "feed_at": 0, "pages_at": 0, "rollup": []})
    S["rw"] = r
    ts = now.timestamp()
    if set(S["teams"]) - set(r["teams"]) and ts - r["setup_at"] >= SETUP_EVERY:
        r["setup_at"] = ts
        setup(S, r)
    if not r["players"]:
        return
    by_url = {u: S["P"][int(pid)] for pid, u in r["players"].items() if int(pid) in S["P"]}
    pid_of = {u: pid for pid, u in r["players"].items()}
    found = []
    due = sorted((n for n, t in slot.items() if now >= t and n not in r["rollup"]), key=lambda n: slot[n])
    due_rollup = bool(due)
    if ts - r["pages_at"] >= PAGES_EVERY or due_rollup:
        r["pages_at"] = ts
        inj = table("/cbasketball/tables/injury-report.php?team=ALL&pos=ALL") or []
        listed = {x.get("playerURL"): x for x in inj}
        watch = [u for u, p in by_url.items() if p["status"] not in (None, "", "None") or u in listed or r["verdict"].get(pid_of[u])]
        if due_rollup:
            watch += [u for u, p in by_url.items() if u not in watch and p["status"] != "OUT" and
                      (p["min"] >= SWEEP_MINUTES if p["min"] is not None else p["salary"] >= 4500)]
        watch.sort(key=lambda u: -by_url[u]["salary"])
        for u in watch[:SWEEP_PAGES if due_rollup else MAX_PAGES]:
            found += blurbs(fetch(u), u)[:3]
        for u, x in listed.items():
            if u in by_url:
                r["verdict"].setdefault(pid_of[u], ["Q" if "decision" in (x.get("status") or "").lower() else "OUT", "", "report"])
    if ts - r["feed_at"] >= FEED_EVERY:
        r["feed_at"] = ts
        found += [b for b in blurbs(fetch("/cbasketball/news.php")) if b["url"] in by_url]
    latest = {}
    for b in found:
        if b["url"] not in latest or b["date"] > latest[b["url"]]["date"]:
            latest[b["url"]] = b
    for b in sorted(found, key=lambda b: b["date"]):
        k, p, pid = key(b), by_url[b["url"]], pid_of[b["url"]]
        TEXT[k] = (b["headline"], b["text"])
        v, on = verdict(b), applies(b, p["tip"], now)
        had = r["verdict"].get(pid) or [None, "", ""]
        if latest[b["url"]] is b and (b["date"].isoformat() > had[1] or k == had[2] or (b["date"].isoformat() == had[1] and k not in r["seen"])):
            r.setdefault("head", {})[pid] = b["headline"]
            r["verdict"][pid] = [v if on else ("SAT" if v == "SAT" else None), b["date"].isoformat(), k, on]   # never to an older blurb: RotoWire sometimes serves a stale copy of a page
        if k in r["seen"]:
            continue
        r["seen"].append(k)
        if not r["based"] or recap(b) or not on or p["tip"] <= now or not matters(p, S):
            continue
        print("rw item player=%s verdict=%s minutes_to_tip=%d" % (b["id"], v, (p["tip"] - now).total_seconds() / 60))
        body = [b["headline"] + ". " + b["text"], "DraftKings tag: %s." % ("none" if p["status"] in (None, "", "None") else p["status"])]
        push("RotoWire %s: %s (%s)" % (LABEL[v], p["name"], p["team"]), "\n".join(body + context(p, S, now)),
             click=RW + b["url"], high=v in ("OUT", "DOUBTFUL", "BENCH") and (p["n"] > 0 or now < S["lock"]))
    if found or r["pages_at"] == ts:
        r["based"] = True
    r["seen"] = r["seen"][-600:]
    if due_rollup and r["pages_at"] == ts:
        rollup(S, r, now, push, by_url, pid_of, due)
    publish(S, r, now)


def publish(S, r, now):
    """The minutes sheet's file (Jon, 2026-12-30; display only): per DraftKings id the live DK tag, RotoWire's status,
    the date and headline of his latest RotoWire item and the link to it, and each team's last five starting fives.
    Headlines and links only, never RotoWire's write-ups: the repo is public. Written when something changed."""
    players = {}
    for pid, p in S["P"].items():
        v, d, k, on = ((r["verdict"].get(str(pid)) or [None, "", ""]) + [False])[:4]
        dk = None if p["status"] in (None, "", "None") else p["status"]
        url = r["players"].get(str(pid))
        if not (dk or url):
            continue
        row = {"dk": dk, "rw": v, "on": bool(on), "date": d or None, "headline": (r.get("head") or {}).get(str(pid)),
               "url": RW + url if url else None, "pos": (r.get("pos") or {}).get(str(pid))}
        for i in p.get("ids") or []:
            players[i] = row
    doc = {"kind": "rw", "slate": S.get("slate"), "source": "rotowire.com (headlines and links)", "players": players,
           "starters": {t: x.get("games") or [] for t, x in r["starters"].items()}}
    sig = hashlib.sha1(json.dumps(doc, sort_keys=True).encode()).hexdigest()
    if sig == r.get("pub") or not S.get("slate"):
        return
    doc["at"] = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    body = json.dumps(doc, indent=1) + "\n"
    out = os.environ.get("RW_OUT")
    if out:                                                    # a test run: to a local folder
        open(os.path.join(out, S["slate"] + ".json"), "w").write(body)
        r["pub"] = sig
        return
    tok, repo = os.environ.get("GH_TOKEN"), os.environ.get("GITHUB_REPOSITORY")
    if not (tok and repo):
        return
    api = "https://api.github.com/repos/%s/contents/%s/%s.json" % (repo, PUB_DIR, S["slate"])
    hd = {"Authorization": "Bearer " + tok, "Accept": "application/vnd.github+json"}
    try:
        try:
            sha = json.loads(urllib.request.urlopen(urllib.request.Request(api + "?ref=" + PUB_BRANCH, headers=hd), timeout=20).read())["sha"]
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
            sha = None
        data = {"message": "RotoWire status: " + S["slate"], "branch": PUB_BRANCH, "content": base64.b64encode(body.encode()).decode()}
        if sha:
            data["sha"] = sha
        urllib.request.urlopen(urllib.request.Request(api, data=json.dumps(data).encode(), headers=hd, method="PUT"), timeout=30).read()
        r["pub"] = sig
        print("rw file written: %d players" % len(players))
    except Exception as e:
        print("rw file not written: %s" % type(e).__name__)


def rollup(S, r, now, push, by_url, pid_of, due):
    """The morning roll-up (everything flagged, by game in tip order) or a later sweep (only what changed since).
    Jon's layout: "XAV v GU @ 5pm PST", then per player a line of our numbers and a line of RotoWire's. A game that
    has tipped is dropped."""
    first = "rows" not in r
    was, cur, rows, gone = r.get("rows") or {}, {}, [], []
    for u, p in by_url.items():
        pid = pid_of[u]
        v, d, k, on = ((r["verdict"].get(pid) or [None, "", ""]) + [False])[:4]
        dk = None if p["status"] in (None, "", "None") else p["status"]
        if p["tip"] <= now or (not dk and v not in ("OUT", "DOUBTFUL", "Q", "BENCH")):
            continue
        cur[pid] = [dk, v, k, "%s %s" % (p["name"], p["team"])]
        if not first and was.get(pid, [0])[:3] == cur[pid][:3]:
            continue
        old = bool(d) and (now.astimezone(PT).date() - datetime.date.fromisoformat(d)).days > 21
        if first and dk == "OUT" and not p["min"] and (old or k not in TEXT or v in (None, "OUT", "SAT")):
            gone.append("%s %s" % (p["name"], p["team"]))      # long-term outs we already project at zero: one line
            continue
        clash = (v in ("OUT", "DOUBTFUL") and dk != "OUT") or (v in ("IN", "START") and dk) or not dk
        nums = (["%g min" % p["min"]] if p["min"] is not None else []) + \
               (["%.2f value" % (p["fp"] / p["salary"] * 1000)] if p["fp"] else []) + (["%g%% own" % p["own"]] if p["own"] is not None else [])
        head = "%s%s %s (%s)%s" % ("!! " if clash else "", "DK " + dk if dk else "RW only", p["name"], p["team"], " - " + ", ".join(nums) if nums else "")
        if not first and pid in was and was[pid][0] != dk:
            head += " (was %s)" % ("DK " + was[pid][0] if was[pid][0] else "no DK tag")
        if k in TEXT and on:
            note = "RW %s%s: %s" % (d[5:], " " + LABEL[v].lower() if v else "", TEXT[k][1] if clash else TEXT[k][0])
        elif k in TEXT and not old:      # about an earlier game: said so, never passed off as this game's news (Jon)
            note = "No RotoWire news for this game (last, %s: %s)" % (d[5:], TEXT[k][0])
        elif k != "report":
            note = "No RotoWire news for this game"
        else:
            note = "RW injury report: %s" % LABEL[v].lower()
        rows.append((p["tip"], p["game_name"], not clash, -(p["min"] or 0), head, note))
    rows.sort()
    cleared = [x[3] for pid, x in was.items() if pid not in cur and int(pid) in S["P"] and S["P"][int(pid)]["tip"] > now]
    games = sorted({(p["tip"], p["game_name"]) for p in S["P"].values()})
    line = lambda g: "%s @ %s %s" % (g[1].replace(" @ ", " v "), g[0].astimezone(PT).strftime("%-I:%M%p").lower().replace(":00", ""), g[0].astimezone(PT).strftime("%Z"))
    blocks = []
    for g in games:
        mine = [x for x in rows if x[:2] == g]
        if mine:
            blocks.append([line(g)] + [ln for x in mine for ln in x[4:6]])
    if gone:
        blocks.append(["DK OUT, already projected 0:", ", ".join(sorted(gone))])
    if cleared:
        blocks.append(["No longer flagged:", ", ".join(sorted(cleared))])
    if first:
        title = "Morning injuries: %d to check (%s)" % (len(rows), st_day(S))
        blocks = blocks or [["No live tags and no RotoWire injury news on this slate."]]
        left = [(i, g) for i, g in enumerate(games) if g[0] > now]
        if left:
            blocks.append(["Game order (for StatBroadcast links):"] + ["%d) %s" % (i + 1, line(g)) for i, g in left])
    else:
        title = "%s sweep: %s (%s)" % (due[-1][0].upper() + due[-1][1:], "%d new" % (len(rows) + len(cleared)) if rows or cleared else "nothing new", st_day(S))
        blocks = blocks or [["No new tags or RotoWire injury news since the last roll-up."]]
    if any(x[4].startswith("!!") for x in rows):
        blocks.append(["!! = RotoWire differs from DraftKings' tag."])
    chunks = [[]]
    for bl in blocks:
        if chunks[-1] and sum(len(x) + 1 for b2 in chunks[-1] for x in b2) + sum(len(x) + 1 for x in bl) > 3300:
            chunks.append([])
        chunks[-1].append(bl)
    ok = all([push(title + (" %d/%d" % (i + 1, len(chunks)) if len(chunks) > 1 else ""), "\n\n".join("\n".join(bl) for bl in c))
              for i, c in enumerate(chunks)])
    if ok:
        r["rollup"] += due
        r["rows"] = cur


def st_day(S):
    return S["lock"].astimezone(PT).strftime("%a %b %-d")


def starters_line(team, five, S):
    """For the starters reminder: mark the players we project to start who didn't start the team's last game."""
    last = ((S.get("rw") or {}).get("starters") or {}).get(team)
    if not last:
        return None, set()
    return "last start %s vs %s" % (last["date"], last["opp"]), {p["name"] for p in five if norm(p["name"]) not in last["five"]}


if __name__ == "__main__" and "--probe" in sys.argv:   # can this machine read RotoWire? Prints sizes only.
    for path in ("/cbasketball/news.php", "/cbasketball/tables/team-roster.php?team=1715", "/cbasketball/player/kalek-house-28234"):
        page = fetch(path)
        print(path, "ok %d bytes, %d news items" % (len(page), len(blurbs(page, path))) if page else "FAILED")
