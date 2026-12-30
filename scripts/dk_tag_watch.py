#!/usr/bin/env python3
"""DraftKings college tag watcher: phone alerts (ntfy) when a player's injury tag changes, and a starters reminder
20 minutes before each tip (owner's ask, 2026-12-23). Alerts only: reads DraftKings' public feed, the public mirror's
slate file and the board's synced files; writes nothing but its own state file. Fails quietly: a read that fails sends
nothing and is tried again on the next pass.

Env: NTFY_TOPIC (secret; unset = dry run, messages printed), STATE (state file path), RUN_MINUTES (how long to loop,
with or without a slate on; 0 = one pass), TEST=1 (send one test message and stop)."""
import datetime, json, os, re, sys, time, urllib.request
from zoneinfo import ZoneInfo
import dk_rw_news as rw

DK = "https://api.draftkings.com/draftgroups/v1/draftgroups/%s/draftables"
MIRROR = "https://raw.githubusercontent.com/JonBoyBeats/br-adp-mirror/main/"
SYNC = "https://raw.githubusercontent.com/JonBoyBeats/dk-sync/main/cbb/%s/%s"
STARTERS = "https://www.statbroadcast.com/events/index.php"
PT = ZoneInfo("America/Los_Angeles")
EVERY = 120            # seconds between passes while a slate has a game to tip
IDLE = 600             # and between looks for a new slate when none has
MIN_MINUTES = 15       # a player "matters" from this many projected minutes
REMIND = (20, 6)       # the starters reminder goes out between 20 and 6 minutes before a tip
HOME_HOUR = 17         # from 5 PM Pacific the alert names swaps instead of pointing at the late swap screen
TOPIC = os.environ.get("NTFY_TOPIC", "").strip()
STATE = os.environ.get("STATE", "dk_tag_state.json")


def get(url):
    try:
        req = urllib.request.Request(url)   # Python's own User-Agent: DK's edge answers 403 to a browser string
        with urllib.request.urlopen(req, timeout=25) as r:
            return json.loads(r.read().decode("utf-8"))
    except Exception:
        return None


def push(title, body, click=None, high=False):
    if not TOPIC:
        print("DRY RUN | %s | %s" % (title, body.replace("\n", " / ")))
        return True
    try:
        h = {"Title": title.encode("utf-8"), "Priority": "high" if high else "default"}
        if click:
            h["Click"] = click
        req = urllib.request.Request("https://ntfy.sh/" + TOPIC, data=body.encode("utf-8"), headers=h)
        urllib.request.urlopen(req, timeout=20).read()
        print("sent: " + title)
        return True
    except Exception as e:
        print("send failed: %s" % type(e).__name__)
        return False


def read_links(S, st, state):
    """StatBroadcast links the owner types into his ntfy topic in the morning: a message of links (or bare game ids) is
    taken in the order the games tip; a line that starts with a team ("XAV 682280") goes to that team's game. Saved per
    game for the starters reminder, and read back to him once so a wrong order shows."""
    if not TOPIC:
        return
    try:
        req = urllib.request.Request("https://ntfy.sh/%s/json?poll=1&since=%s" % (TOPIC, state.get("_since", "12h")))
        events = [json.loads(x) for x in urllib.request.urlopen(req, timeout=20).read().decode("utf-8").splitlines() if x.strip()]
    except Exception:
        return
    games = [(t, g, n) for t, n, g in sorted({(p["tip"], p["game_name"], p["game"]) for p in S["P"].values()})]
    teams = {p["team"].upper(): p["game"] for p in S["P"].values()}   # the roll-up's numbering: tip time, then name
    links, got = st.setdefault("links", {}), False
    for e in events:
        state["_since"] = e.get("id") or state.get("_since", "12h")
        if e.get("event") != "message" or e.get("title"):
            continue                                   # the watcher's own messages all carry a title; his don't
        order = [g for g in games]
        for line in (e.get("message") or "").splitlines():
            m = re.search(r"id=(\d{5,8})", line) or re.search(r"\b(\d{5,8})\b", line)
            if not m:
                continue
            team = next((w for w in re.findall(r"[A-Za-z']+", line.upper()) if w in teams), None)
            game = teams[team] if team else (order.pop(0)[1] if order else None)
            if game is not None:
                links[str(game)] = "https://stats.statbroadcast.com/mobile/?id=" + m.group(1)
                got = True
    if got:
        push("StatBroadcast links saved: %d of %d games" % (sum(1 for g in games if str(g[1]) in links), len(games)),
             "\n".join("%d) %s  %s: %s" % (i + 1, clock(g[0]), g[2], links.get(str(g[1]), "none")[-12:].split("=")[-1])
                        for i, g in enumerate(games)))


def when(s):
    return datetime.datetime.fromisoformat(s[:19]).replace(tzinfo=datetime.timezone.utc)


def clock(t):
    return t.astimezone(PT).strftime("%-I:%M %p")


def tag(s):
    return "no tag" if s in (None, "", "None") else s


def read_slate(dg, proj):
    """One slate from DraftKings plus the board's synced files. None when DraftKings can't be read."""
    d = get(DK % dg)
    if not d or not d.get("draftables"):
        return None
    P, by_dk = {}, {}
    teams = {t["abbreviation"]: t.get("city") or t.get("teamName") or "" for c in d.get("competitions") or []
             for t in (c.get("homeTeam") or {}, c.get("awayTeam") or {}) if t.get("abbreviation")}
    for x in d["draftables"]:
        c = x.get("competition") or {}
        if not c.get("startTime"):
            continue
        p = P.setdefault(x["playerId"], {"name": x["displayName"], "team": x["teamAbbreviation"], "pos": x["position"],
                                         "salary": x["salary"], "status": x.get("status"), "game": c["competitionId"],
                                         "game_name": c.get("name", ""), "tip": when(c["startTime"]), "n": 0,
                                         "min": None, "fp": None, "own": None, "pid": x["playerId"]})
        by_dk[str(x["draftableId"])] = p
        p.setdefault("ids", []).append(str(x["draftableId"]))
    sheet = (get(SYNC % (dg, "sheet.json")) or {}).get("players") or {}
    own = (get(SYNC % (dg, "own.json")) or {}).get("players") or {}
    lus = (get(SYNC % (dg, "mylu.json")) or {}).get("lineups") or []
    for k, p in by_dk.items():
        m, s = proj.get(k) or {}, sheet.get(k) or {}
        if s.get("min") is not None:
            p["min"] = s["min"]
        elif p["min"] is None and m.get("min") is not None:
            p["min"] = m["min"]
        if m.get("fp_dk") is not None:
            p["fp"] = m["fp_dk"]
        if own.get(k) is not None:
            p["own"] = own[k]
    for lu in lus:
        for p in {id(by_dk[i]): by_dk[i] for i in lu if i in by_dk}.values():
            p["n"] += 1
    return {"P": P, "teams": teams, "lineups": len(lus), "sheet": bool(sheet), "lock": min(p["tip"] for p in P.values()),
            "last": max(p["tip"] for p in P.values())}


def matters(p, S):
    proj = p["min"] if p["min"] is not None else (MIN_MINUTES if p["salary"] >= 4500 else 0)
    if not S["lineups"]:
        return proj >= MIN_MINUTES
    held = {q["team"] for q in S["P"].values() if q["n"]}
    return p["n"] > 0 or (p["team"] in held and proj >= MIN_MINUTES)


def context(p, S, now):
    """The lines under an alert, by the step of the day: before our minutes, after them, after lock, after 5 PM Pacific."""
    L, nums = [], []
    if p["min"] is not None:
        nums.append("Proj %g mins" % p["min"])
    if p["fp"]:
        nums.append("%.1f pts, %.2f value" % (p["fp"], p["fp"] / p["salary"] * 1000))
    if p["own"] is not None:
        nums.append("%g%% own" % p["own"])
    if nums and S["sheet"]:
        L.append(", ".join(nums) + ".")
    if now < S["lock"]:
        if S["sheet"]:
            L.append("Before lock: rebuild the minutes page.")
        return L
    if S["lineups"]:
        L.append("In %d of your %d lineups." % (p["n"], S["lineups"]))
        mates = sorted((q for q in S["P"].values() if q["team"] == p["team"] and q is not p and q["n"]), key=lambda q: -q["n"])
        if mates:
            L.append("Teammates you hold: " + ", ".join("%s %d" % (q["name"], q["n"]) for q in mates[:5]) + ".")
    if now.astimezone(PT).hour < HOME_HOUR:
        L.append("Late swap screen: set his projection, then re-project his teammates.")
    elif p["status"] == "OUT":
        pos = set(p["pos"].split("/"))
        c = [q for q in S["P"].values() if q["tip"] > now and q["status"] != "OUT" and q["fp"] and q is not p
             and q["salary"] <= p["salary"] and pos & set(q["pos"].split("/"))]
        c.sort(key=lambda q: -q["fp"])
        if c:
            L.append("Best swaps at his salary or less: " + "; ".join(
                "%s %s $%d %.1f%s" % (q["name"], q["team"], q["salary"], q["fp"], " (teammate, likely up)" if q["team"] == p["team"] else "")
                for q in c[:3]) + ".")
    return L


def tag_alert(p, old, S, now):
    title = "%s: %s (%s)" % (tag(p["status"]).upper(), p["name"], p["team"])
    return title, "\n".join(["Was %s. Tips %s." % (tag(old), clock(p["tip"]))] + context(p, S, now))


def game_line(name, tip):
    """ "XAV v GU @ 5pm PST" (Jon's layout)."""
    t = tip.astimezone(PT)
    return "%s @ %s %s" % (name.replace(" @ ", " v "), t.strftime("%-I:%M%p").lower().replace(":00", ""), t.strftime("%Z"))


def starters_alert(game, S, now, link=STARTERS):
    """Jon's layout: the game, the link, then each team's projected five listed guards, forwards, centre."""
    ps = [p for p in S["P"].values() if p["game"] == game]
    tip, name = ps[0]["tip"], ps[0]["game_name"]
    pos = (S.get("rw") or {}).get("pos") or {}
    spot = lambda p: (pos.get(str(p["pid"])) or p["pos"].split("/")[0] or "F")[:1]
    L, star = [game_line(name, tip), link], False
    teams = [t for t in name.split(" @ ") if any(p["team"] == t for p in ps)] or sorted({p["team"] for p in ps})
    for team in teams:
        five = sorted((p for p in ps if p["team"] == team and p["status"] != "OUT" and p["min"]), key=lambda p: -p["min"])[:5]
        if not five:
            continue
        last, sat = rw.starters_line(team, five, S)
        L += ["", "%s Proj Starters" % team]
        for p in sorted(five, key=lambda p: ("GFC".find(spot(p)) % 9, -p["min"])):
            extra = ["%g min" % p["min"]] + (["yours %d/%d" % (p["n"], S["lineups"])] if p["n"] else []) + \
                    ([p["status"]] if tag(p["status"]) != "no tag" else [])
            L.append("%s %s%s - %s" % (spot(p), p["name"], "*" if p["name"] in sat else "", ", ".join(extra)))
        star = star or bool(sat)
        bench = sorted((p for p in ps if p["team"] == team and p not in five and (p["n"] or (tag(p["status"]) != "no tag" and (p["min"] or 0) >= MIN_MINUTES))),
                       key=lambda p: -(p["min"] or 0))
        if bench:
            L.append("Also: " + ", ".join("%s%s%s" % (p["name"], " %s" % p["status"] if tag(p["status"]) != "no tag" else "",
                                                     " yours %d/%d" % (p["n"], S["lineups"]) if p["n"] else "") for p in bench[:5]))
    if len(L) == 2:
        L.append("No minutes for this game yet.")
    if star:
        L += ["", "* didn't start his team's last game (RotoWire)."]
    return "Check starters: " + game_line(name, tip), "\n".join(L)


def one_pass(state, now):
    """Returns True while a slate still has a game to tip."""
    latest = get(MIRROR + "dk_cbb_latest.json")
    if not latest:
        return True                                    # can't tell; try again
    morning = get(MIRROR + "dk_cbb_morning.json") or {}
    proj = {str(s.get("draft_group_id")): s.get("players") or {} for s in morning.get("slates", [])}
    live, posted = False, False
    for sl in latest.get("slates", []):
        dg = str(sl.get("draft_group_id"))
        st = state.setdefault(dg, {"tags": {}, "reminded": [], "hello": False, "day": sl.get("day")})
        if st.get("done"):
            continue
        S = read_slate(dg, proj.get(dg) if isinstance(proj.get(dg), dict) else {})
        if not S:
            live = True
            continue
        if now >= S["last"]:
            st["done"] = True
            continue
        live = True
        games = sorted({(p["tip"], p["game"]) for p in S["P"].values()})
        if not st["hello"]:
            st["hello"] = push("Watching %s: %d games" % (sl.get("day", "tonight"), len(games)),
                               "Lock %s, last tip %s. %s" % (clock(S["lock"]), clock(S["last"]),
                               "%d lineups." % S["lineups"] if S["lineups"] else "No lineups synced yet."))
        first = not st["tags"]
        for pid, p in S["P"].items():
            old = st["tags"].get(str(pid))
            if not first and old is not None and old != p["status"] and p["tip"] > now and matters(p, S):
                title, body = tag_alert(p, old, S, now)
                if not push(title, body, high=p["n"] > 0 or now < S["lock"]):
                    continue                           # keep the old tag so the next pass tries again
            st["tags"][str(pid)] = p["status"]
        if not posted:                                 # his links go to the first slate still on
            posted = True
            read_links(S, st, state)
        S["slate"] = "%s_%s" % (sl.get("day"), dg)
        try:
            rw.step(S, st, now, push, context, matters)
        except Exception as e:                         # RotoWire is extra: its trouble never stops the DK alerts
            print("rw failed: %s" % type(e).__name__)
        for tip, game in games:
            left = (tip - now).total_seconds() / 60
            if REMIND[1] <= left <= REMIND[0] and game not in st["reminded"]:
                link = (st.get("links") or {}).get(str(game), STARTERS)
                title, body = starters_alert(game, S, now, link)
                if push(title, body, click=link):
                    st["reminded"].append(game)
    for dg in [k for k, v in state.items() if isinstance(v, dict) and v.get("done") and k not in {str(s.get("draft_group_id")) for s in latest.get("slates", [])}]:
        del state[dg]
    return live


def main():
    if os.environ.get("TEST") == "1":
        sys.exit(0 if push("Test: late swap alerts", "If you can read this, alerts reach your phone.", click=STARTERS) else 1)
    try:
        state = json.load(open(STATE))
    except Exception:
        state = {}
    end = time.time() + 60 * float(os.environ.get("RUN_MINUTES", "0"))
    while True:
        try:
            live = one_pass(state, datetime.datetime.now(datetime.timezone.utc))
        except Exception as e:                         # quiet: never a crash loop, never an alert about itself
            print("pass failed: %s" % type(e).__name__)
            live = True
        with open(STATE, "w") as f:
            json.dump(state, f)
        wait = EVERY if live else IDLE
        if time.time() + wait > end:
            break
        time.sleep(wait)


if __name__ == "__main__":
    main()
