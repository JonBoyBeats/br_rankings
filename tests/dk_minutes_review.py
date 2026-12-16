"""The minutes-miss review's classifier (scripts/dk_minutes_review.py): the tag split, the cause mapping and precedence,
the derived causes, the knowable-at-lock rules and the summary, on made-up rows and made-up mirror evidence.
   python3 tests/dk_minutes_review.py"""
import datetime as dt, os, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import dk_eval as E  # noqa: E402
import dk_minutes_review as R  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    if cond:
        ok += 1
        print("PASS " + name)
    else:
        bad += 1
        print("FAIL %s %s" % (name, info))


UTC = dt.timezone.utc
LOCK = dt.datetime(2026, 12, 10, 0, 0, tzinfo=UTC)
G = "900001"


def ev(**kw):
    e = R.Evidence(None, "", "")
    e.start[G] = LOCK
    for k, v in kw.items():
        setattr(e, k, v)
    return e


def slate_row(name, team="AAA", **kw):
    r = {"name": name, "team": team, "dk_id": "id-" + name, "status": "", "min_proj": "20", "min": "20", "min_avg": "20", "spread": "-4", "game": "AAA@BBB"}
    r.update({k: str(v) for k, v in kw.items()})
    return r


def miss(name, tags, proj, played, team="AAA"):
    return {"date": "2026-12-09", "draft_group": G, "lens": "minutes", "subject": name, "team": team, "miss": str(played - proj),
            "detail": "%d projected, %d played" % (proj, played), "tags": tags}


# the tag split (the 2026-12-16 fix, at the source reader too)
check("split_tags: spacing never makes two tags", E.split_tags("blowout; Q status") == E.split_tags(" blowout ;Q status;") == ["blowout", "Q status"])
check("split_tags: empty cell", E.split_tags("") == [] and E.split_tags(None) == [])
check("every dk_eval MISS_TAGS tag has a cause mapping", all(t in R.TAG_CAUSE for t in E.MISS_TAGS), [t for t in E.MISS_TAGS if t not in R.TAG_CAUSE])
check("every mapped cause is a category", all(c is None or c in R.CAUSES for c in R.TAG_CAUSE.values()))
check("precedence: every cause but unexplained, once", R.PRECEDENCE == [c for c in R.CAUSES if c != "unexplained"] and len(set(R.PRECEDENCE)) == len(R.PRECEDENCE))

e0 = ev()
rows = [slate_row("P")]
c = lambda tags, proj=30, played=10, rws=None, e=None: R.classify(miss("P", tags, proj, played), rws or rows, e or e0)
check("one tag: its cause", c("blowout")["cause"] == "blowout" and c("Q status")["cause"] == "Q" and c("teammate out")["cause"] == "rotation change"
      and c("minutes role change")["cause"] == "rotation change" and c("newcomer / few games")["cause"] == "newcomer / few games")
check("mix: scratch beats blowout, Q and newcomer", c("late news / scratch; blowout; Q status; newcomer / few games", played=0)["cause"] == "late news / scratch")
check("mix: rotation change beats blowout; blowout beats Q; Q beats newcomer",
      c("blowout; teammate out")["cause"] == "rotation change" and c("Q status; blowout")["cause"] == "blowout" and c("newcomer / few games; Q status")["cause"] == "Q")
x = c(" blowout;teammate out ")
check("mix: the candidates in precedence order, the rule names the winning tag", x["candidates"] == ["rotation change", "blowout"] and x["cause_rule"] == "tag: teammate out", x)
check("no minutes tag (stale DK avg only, or unexplained): unexplained", c("stale DK avg")["cause"] == "unexplained" and c("unexplained")["cause"] == "unexplained")
x = c("newcomer / few games", proj=12, played=0)
check("played 0 without dk_eval's scratch tag (projected under 15): late news / scratch, from the box score", x["cause"] == "late news / scratch" and x["cause_rule"] == "played 0", x)
try:
    c("a tag nobody mapped")
    check("an unmapped tag stops the build", False)
except SystemExit:
    check("an unmapped tag stops the build", True)

# foul trouble / injury in game: played, 8+ under, then OUT or Q before his next DraftKings game
nxt = dt.datetime(2026, 12, 13, 0, 0, tzinfo=UTC)
hurt = ev(byname={("P", "AAA"): [(nxt - dt.timedelta(hours=5), "900002", nxt, "OUT")]})
x = c("blowout", proj=30, played=12, e=hurt)
check("hurt in the game: OUT before his next game -> foul trouble / injury in game, over blowout; knowable no",
      x["cause"] == "foul trouble / injury in game" and x["knowable"] == "no" and "next game (12-13)" in x["cause_rule"], x)
check("not when he was only 5 under", c("blowout", proj=30, played=25, e=hurt)["cause"] == "blowout")
later = ev(byname={("P", "AAA"): [(nxt, "900002", nxt, None), (nxt + dt.timedelta(days=2), "900003", nxt + dt.timedelta(days=3), "OUT")]})
check("only his NEXT game counts (OUT two games later is not this game's injury)", c("blowout", proj=30, played=12, e=later)["cause"] == "blowout")
far = ev(byname={("P", "AAA"): [(LOCK + dt.timedelta(days=9), "900002", LOCK + dt.timedelta(days=10), "OUT")]})
check("not past INJ_DAYS", c("blowout", proj=30, played=12, e=far)["cause"] == "blowout")

# knowable: the scratch rules
K = ("G", "id-P")
sc = lambda e, rws=None: c("late news / scratch", played=0, rws=rws, e=e)
e1 = ev(status={(G, "id-P"): [(LOCK - dt.timedelta(hours=3), "OUT")]})
check("scratch: OUT on DraftKings before his game -> yes", sc(e1)["knowable"] == "yes" and "3h 00m before" in sc(e1)["knowable_basis"], sc(e1))
e2 = ev(status={(G, "id-P"): [(LOCK - dt.timedelta(hours=3), None), (LOCK + dt.timedelta(hours=1), "OUT")]})
check("scratch: first OUT after his game started -> no", sc(e2)["knowable"] == "no", sc(e2))
e3 = ev(news=[(LOCK - dt.timedelta(hours=2), set(), "aaa - p is out tonight")])
check("scratch: a news item naming him before his game -> yes", sc(e3)["knowable"] == "yes", sc(e3))
e3b = ev(news=[(LOCK + dt.timedelta(hours=2), {"id-P"}, "")])
check("scratch: the news only after -> no", sc(e3b)["knowable"] == "no", sc(e3b))
e4 = ev(lockq={("2026-12-09_" + G, "id-P"): {"US": 30, "GJ": 0.0, "RW": "not listed"}})
check("scratch: Gajewski at 0 at lock -> yes", sc(e4)["knowable"] == "yes" and "Gajewski" in sc(e4)["knowable_basis"], sc(e4))
e5 = ev(lockq={("2026-12-09_" + G, "id-P"): {"US": 30, "GJ": 28.0, "RW": 27.0}})
check("scratch: Gajewski and RotoWire both had him playing -> no", sc(e5)["knowable"] == "no", sc(e5))
check("scratch: Q at lock -> unsure", sc(e0, [slate_row("P", status="Questionable")])["knowable"] == "unsure")
check("scratch: nothing on file -> unsure", sc(e0)["knowable"] == "unsure" and "nothing on file" in sc(e0)["knowable_basis"])
e6 = ev(game={(G, "id-P"): LOCK + dt.timedelta(hours=4)}, status={(G, "id-P"): [(LOCK + dt.timedelta(hours=1), "OUT")]})
check("lock is his own game's start (late swap): OUT after the first tip but before his game -> yes", sc(e6)["knowable"] == "yes", sc(e6))

# knowable: the other causes
check("Q -> unsure; newcomer -> unsure; unexplained -> unsure",
      c("Q status")["knowable"] == c("newcomer / few games")["knowable"] == c("unexplained")["knowable"] == "unsure")
check("blowout: a 15+ line -> unsure, else no", c("blowout", rws=[slate_row("P", spread="-18.5")])["knowable"] == "unsure"
      and c("blowout", rws=[slate_row("P", spread="3.5")])["knowable"] == "no")
mate_out = [slate_row("P"), slate_row("Q2", status="Out", min_avg="31")]
check("rotation change: a 20+ minute teammate Out at lock -> yes", c("teammate out", rws=mate_out)["knowable"] == "yes")
check("rotation change: a role change on file -> yes", c("minutes role change")["knowable"] == "yes")
mate_sat = [slate_row("P"), slate_row("S2", min_proj="25", min="0")]
e7 = ev(status={(G, "id-S2"): [(LOCK + dt.timedelta(hours=1), "OUT")]})
x = c("teammate out", proj=10, played=30, rws=mate_sat, e=e7)
check("rotation change: a teammate's scratch takes that scratch's call", x["knowable"] == "no" and x["knowable_basis"].startswith("teammate S2 sat:"), x)

# summary and the precedence check
rs = [{"date": "d1", "slate": "a", "miss": -30, "cause": "late news / scratch", "knowable": "yes", "candidates": ["late news / scratch"]},
      {"date": "d1", "slate": "a", "miss": 10, "cause": "blowout", "knowable": "no", "candidates": ["blowout"]},
      {"date": "d2", "slate": "b", "miss": -10, "cause": "unexplained", "knowable": "unsure", "candidates": []}]
s = R.summary(rs)
bc = {x["cause"]: x for x in s["by_cause"]}
check("summary: counts and error shares by cause (sum |miss| / total)", s["n"] == 3 and s["nights"] == 2 and s["abs_min"] == 50
      and bc["late news / scratch"]["err_share"] == 0.6 and bc["blowout"]["err_share"] == 0.2 and bc["Q"]["n"] == 0, s)
check("summary: every cause and every knowable listed, the shares add to 1",
      [x["cause"] for x in s["by_cause"]] == R.CAUSES and [x["knowable"] for x in s["by_knowable"]] == R.KNOWABLE
      and abs(sum(x["err_share"] for x in s["by_knowable"]) - 1) < 1e-9)
pc = R.precedence_check([dict(rs[0], miss=m, candidates=[cz]) for cz, m in (("late news / scratch", 20),) * 5 + (("rotation change", 25),) * 5])
check("precedence check: a measured cause out of order is reported", not pc["agrees"] and pc["out_of_order"] == [("late news / scratch", "rotation change")], pc)
check("precedence check: pinned causes are not ordered by their mean", next(x for x in pc["rows"] if x["cause"] == "Q")["placed"].startswith("by mechanism"))

print("\n%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
