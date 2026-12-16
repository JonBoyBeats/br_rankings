"""The minutes-miss review (2026-12-16, the owner via the hub). Review / research only: nothing here touches a
projection, a pick, the sim or the fill.

Every minutes miss in analysis/cbb/dk/misses.csv (lens "minutes", from SINCE on; dk_eval.py misses writes the file,
the 5 biggest |real - projected| minutes per graded slate) with ONE primary cause, a "knowable at lock" call, an empty
jon_comment, and a summary: counts and the minutes-error share (sum of |miss| per group / the total) by cause and by
knowable. The CBB Results page's Minutes-miss review card (minutes_review.js) reads the JSON; Jon's comments and cause
overrides are saved by the page to minutes_reviews.json in his sync repo, never here.

  python3 scripts/dk_minutes_review.py build --mirror ../br-adp-mirror [--since 2026-11-20]

writes analysis/cbb/dk/minutes_review.csv (one row per miss, jon_comment empty), minutes_review.json (the page's data:
rows, the baseline summary and the latest night's) and minutes_review.md (the summary). Run it after dk_eval.py misses;
the latest night is the newest date in the file, so the morning run is the previous night's view.

CAUSE: each misses.csv tag maps to one cause category (TAG_CAUSE; a tag that says nothing about minutes maps to none).
Two causes are added from the box score and the mirror: "late news / scratch" when he played 0 (dk_eval tags a scratch
only when projected 15+), and "foul trouble / injury in game" when he played but INJ_MIN+ under projection and
DraftKings listed him OUT or Q before his team's next DraftKings game within INJ_DAYS days while he was not Q or OUT for
this one (he got hurt in the game; his next DraftKings game, the first later slate he is on). Foul trouble itself is not measurable: the box scores on file have no fouls column.
A miss with several causes takes the one first in PRECEDENCE, the bigger-effect rule: causes are ordered by how much of a
minutes gap each explains when it is the only cause, the mean |miss| of the misses where it is the only cause, measured on
the 2026-11-20 to 12-14 baseline (scratch 24.1 > rotation change 18.5 > blowout 14.8, each on 8+ single-cause misses).
Causes with too few single-cause misses to measure (PREC_MIN_N) sit by mechanism (PINNED): an in-game injury cuts the
night short, second only to a scratch (the whole projection); a Q is the known risk, played through, after blowout; few
games is uncertainty, not a mechanism, so it is last. Every build re-measures the means and says whether the order still
agrees (the precedence check), so a drift shows; changing the order is a decision, not automatic. No cause: "unexplained".

KNOWABLE AT LOCK (yes / no / unsure; lock = his game's start, when late swap stops: the slate's first tip when his game
is unknown). The evidence, all timestamped, from the mirror's history:
  DK status  dk_cbb_latest.json's DraftKings status (OUT / Q) in every snapshot, against his game's start;
  news       cbb_news.json's items naming him (by DraftKings id or full name), against his game's start (the feed has
             been off since 2026-11-23, so it only speaks for the first nights);
  sources    dk_cbb_lock_queue.json (from 2026-12-10, the players it lists): Gajewski's and RotoWire's minutes at lock.
Rules by primary cause:
  late news / scratch    yes: OUT on DraftKings, a news item, or Gajewski / RotoWire at 0 minutes, before his game;
                         unsure: only a Q before his game, or nothing on file either way;
                         no: the first OUT or news item came after his game started, or Gajewski and RotoWire both had him
                         playing (the sources missed it too).
  Q                      unsure: the risk was on file at lock, the minutes were not.
  foul trouble / injury  no: it happened in the game.
  blowout                unsure when the line was BLOWOUT_SPREAD+ (a lopsided game was on file); else no.
  rotation change        yes when the evidence was there before lock: a teammate (season 20+ minutes) Out at lock, or a
                         role change (dk_eval's "minutes role change" is pre-game evidence by construction); a teammate's
                         scratch takes that scratch's call (the scratch rules above).
  newcomer / few games   unsure: the lack of history was known, his minutes were not.
  unexplained            unsure.
The GitHub runner keeps 7 days of mirror history: a row whose slate the mirror no longer covers (its snapshots must start
COVER_H+ hours before the first tip) keeps the cause and knowable call of the previous build (minutes_review.json), so
the baseline does not decay. An in-game injury shows only once his next game is listed, so the newest nights can still
gain that cause on later builds.
"""
import argparse, csv, datetime as dt, json, os, re, subprocess, sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dk_eval as E  # noqa: E402  (split_tags, BLOWOUT, the misses file)

DK = E.DK
OUT_CSV, OUT_JSON, OUT_MD = (os.path.join(DK, "minutes_review." + x) for x in ("csv", "json", "md"))
SINCE = "2026-11-20"
CAUSES = ["late news / scratch", "foul trouble / injury in game", "rotation change", "blowout", "Q", "newcomer / few games", "unexplained"]
PRECEDENCE = CAUSES[:-1]                 # the first that applies wins; "unexplained" only when none does
PINNED = {"foul trouble / injury in game": "by mechanism (a night cut short)", "Q": "by mechanism (the known risk, played through)",
          "newcomer / few games": "last: uncertainty, not a mechanism"}   # placed by mechanism, not by the measured mean
PREC_MIN_N = 5                           # single-cause misses a cause needs before its measured mean orders it
TAG_CAUSE = {"late news / scratch": "late news / scratch", "Q status": "Q", "blowout": "blowout", "teammate out": "rotation change",
             "minutes role change": "rotation change", "newcomer / few games": "newcomer / few games", "unexplained": None,
             "stale DK avg": None, "salary-value spot": None, "chalk concentration": None}     # None: says nothing about minutes
KNOWABLE = ["yes", "no", "unsure"]
INJ_MIN, INJ_DAYS, BLOWOUT_SPREAD, OUT_AVG, COVER_H = 8.0, 8, 15.0, 20.0, 12
CSV_COLS = ["date", "draft_group", "subject", "team", "projected", "played", "miss", "tags", "cause", "cause_rule", "knowable",
            "knowable_basis", "jon_comment"]


def num(v):
    return E.num(v)


def iso(s):
    if not s:
        return None
    s = s.replace("Z", "+00:00")
    if re.match(r".*T\d\d:\d\d\+", s):
        s = s.replace("+", ":00+", 1)
    return dt.datetime.fromisoformat(s)


def hm(td):
    m = int(abs(td.total_seconds()) // 60)
    return "%dh %02dm" % (m // 60, m % 60)


# ---------------------------------------------------------------- the mirror's history
class Evidence:
    """The timestamped facts from the mirror: DraftKings status per snapshot, news items, the lock queue's sources."""

    def __init__(self, mirror, since, until):
        self.status = defaultdict(list)       # (draft_group, dk_id) -> [(snapshot time, status)]
        self.game = {}                        # (draft_group, dk_id) -> his game's start
        self.start = {}                       # draft_group -> the slate's first tip
        self.byname = defaultdict(list)       # (name, team) -> [(snapshot time, draft_group, game start, status)]
        self.news = []                        # [(time, {dk ids}, text lower)]
        self.lockq = {}                       # (slate, dk_id) -> {"GJ": minutes or str, "RW": ...}
        self.seen = {}                        # draft_group -> its first snapshot time
        self.covered = set()                  # draft groups whose history starts COVER_H+ hours before the first tip
        if not mirror:
            return
        for sha in self._versions(mirror, "dk_cbb_latest.json", since, until):
            d = self._show(mirror, sha, "dk_cbb_latest.json")
            t = iso(d.get("generated_at"))
            for s in d.get("slates", []):
                g = str(s["draft_group_id"])
                self.seen.setdefault(g, t)
                self.start[g] = iso(s.get("start"))
                for p in s.get("players", []):
                    k = (g, str(p["dk_id"]))
                    self.status[k].append((t, p.get("status")))
                    if p.get("game_start"):
                        self.game[k] = iso(p["game_start"])
                    self.byname[(p.get("name"), p.get("team"))].append((t, g, iso(p.get("game_start")) or self.start[g], p.get("status")))
        self.covered = {g for g, t in self.seen.items() if t and self.start.get(g) and t <= self.start[g] - dt.timedelta(hours=COVER_H)}
        seen = set()
        for sha in self._versions(mirror, "cbb_news.json", since, until):
            d = self._show(mirror, sha, "cbb_news.json")
            for part in ("items", "analyst", "unsourced"):
                for it in d.get(part) or []:
                    if not isinstance(it, dict):
                        continue
                    key = it.get("id") or (it.get("at"), it.get("text"))
                    if key in seen or not it.get("at"):
                        continue
                    seen.add(key)
                    ids = set(re.findall(r"\d{6,}", str(it.get("players") or "")))
                    self.news.append((iso(it["at"]), ids, str(it.get("text") or "").lower()))
        for sha in reversed(self._versions(mirror, "dk_cbb_lock_queue.json", since, until)):     # newest first: its numbers win
            d = self._show(mirror, sha, "dk_cbb_lock_queue.json")
            for s in d.get("slates", []):
                for p in s.get("players", []):
                    self.lockq.setdefault((s["slate"], str(p["dk_id"])), p.get("proj") or {})

    @staticmethod
    def _versions(mirror, f, since, until):
        out = subprocess.run(["git", "-C", mirror, "log", "--format=%H", "--since=" + since, "--until=" + until, "--", f],
                             capture_output=True, text=True, check=True).stdout.split()
        return list(reversed(out))             # oldest first

    @staticmethod
    def _show(mirror, sha, f):
        try:
            return json.loads(subprocess.run(["git", "-C", mirror, "show", sha + ":" + f], capture_output=True, text=True, check=True).stdout)
        except (subprocess.CalledProcessError, ValueError):
            return {}

    def lock(self, g, dk_id):
        return self.game.get((g, dk_id)) or self.start.get(g)

    def first(self, g, dk_id, statuses):
        """The first snapshot time with one of the statuses, or None."""
        return min((t for t, s in self.status.get((g, dk_id), []) if s in statuses and t), default=None)

    def news_first(self, name, dk_id, after):
        nm = (name or "").lower()
        ts = [t for t, ids, text in self.news if t and t >= after - dt.timedelta(days=2) and (dk_id in ids or (nm and nm in text))]
        return min(ts, default=None)

    def hurt_next(self, name, team, g, after):
        """His next DraftKings game (the first later one he is listed for) within INJ_DAYS days, if DraftKings listed him
        OUT or Q before it: (that game's start, status); else None."""
        later = [(gs, g2) for t, g2, gs, s in self.byname.get((name, team), []) if g2 != g and gs and after < gs <= after + dt.timedelta(days=INJ_DAYS)]
        if not later:
            return None
        gs, g2 = min(later)
        st = [s for t, g3, gs3, s in self.byname[(name, team)] if g3 == g2 and gs3 == gs and t and t < gs and s in ("OUT", "Q")]
        return (gs, "OUT" if "OUT" in st else st[0]) if st else None


# ---------------------------------------------------------------- per miss
def scratch_call(ev, slate, g, dk_id, name, status_at_lock):
    """(knowable, basis) for a player who sat: the scratch rules."""
    lk = ev.lock(g, dk_id)
    out_t, q_t = ev.first(g, dk_id, ("OUT",)), ev.first(g, dk_id, ("Q",))
    nw = ev.news_first(name, dk_id, lk) if lk else None
    src = ev.lockq.get((slate, dk_id)) or {}
    zero = [k for k in ("GJ", "RW") if isinstance(src.get(k), (int, float)) and src[k] == 0]
    playing = [k for k in ("GJ", "RW") if isinstance(src.get(k), (int, float)) and src[k] > 0]
    who = {"GJ": "Gajewski", "RW": "RotoWire"}
    if lk and out_t and out_t < lk:
        return "yes", "OUT on DraftKings %s before his game" % hm(lk - out_t)
    if lk and nw and nw < lk:
        return "yes", "a news item named him %s before his game" % hm(lk - nw)
    if zero:
        return "yes", "%s had him at 0 minutes at lock" % " and ".join(who[k] for k in zero)
    if lk and q_t and q_t < lk or status_at_lock == "Questionable":
        return "unsure", "Q at lock, not ruled out before his game"
    if lk and out_t:
        return "no", "first OUT on DraftKings %s after his game started" % hm(out_t - lk)
    if lk and nw:
        return "no", "first news item %s after his game started" % hm(nw - lk)
    if len(playing) == 2:
        return "no", "Gajewski and RotoWire both had him playing at lock"
    return "unsure", "nothing on file either way (no DraftKings status, no news item)"


def classify(m, slate_rows, ev):
    """One minutes miss -> dict: candidates, cause, cause_rule, knowable, knowable_basis."""
    g, slate = str(m["draft_group"]), "%s_%s" % (m["date"], m["draft_group"])
    tags = E.split_tags(m["tags"])
    me = next((r for r in slate_rows if r["name"] == m["subject"] and r["team"] == m["team"]), None)
    dk_id = me["dk_id"] if me else ""
    mm = re.match(r"\s*(-?[\d.]+) projected, (-?[\d.]+) played", m["detail"] or "")
    proj, played = (float(mm.group(1)), float(mm.group(2))) if mm else (None, None)
    miss = num(m["miss"]) or 0.0
    why = {}
    for t in tags:
        c = TAG_CAUSE.get(t, "?")
        if c == "?":
            raise SystemExit("minutes review: tag %r has no cause mapping (TAG_CAUSE)" % t)
        if c and c not in why:
            why[c] = "tag: " + t
    if played == 0 and "late news / scratch" not in why:
        why["late news / scratch"] = "played 0"
    lk = ev.lock(g, dk_id) if dk_id else None
    status = (me or {}).get("status") or ""
    if played and miss <= -INJ_MIN and lk and status != "Questionable" and ev.first(g, dk_id, ("OUT", "Q")) is None:
        h = ev.hurt_next(m["subject"], m["team"], g, lk)
        if h:
            why["foul trouble / injury in game"] = "%s on DraftKings before his next game (%s)" % (h[1], h[0].strftime("%m-%d"))
    cause = next((c for c in PRECEDENCE if c in why), "unexplained")
    rule = why.get(cause, "no tag explains minutes" if tags else "no tags")
    # knowable
    if cause == "late news / scratch":
        kn, basis = scratch_call(ev, slate, g, dk_id, m["subject"], status) if dk_id else ("unsure", "not found in the slate file")
    elif cause == "Q":
        kn, basis = "unsure", "Q at lock: the risk was on file, his minutes were not"
    elif cause == "foul trouble / injury in game":
        kn, basis = "no", "happened in the game"
    elif cause == "blowout":
        sp = num((me or {}).get("spread"))
        kn, basis = ("unsure", "the line was %.1f at lock" % abs(sp)) if sp is not None and abs(sp) >= BLOWOUT_SPREAD else \
            ("no", "the line was %s at lock; the margin came in the game" % ("%.1f" % abs(sp) if sp is not None else "not on file"))
    elif cause == "rotation change":
        kn, basis = rotation_call(m, me, slate_rows, ev, slate, g, tags)
    elif cause == "newcomer / few games":
        kn, basis = "unsure", "few games on file: the lack of history was known, his minutes were not"
    else:
        kn, basis = "unsure", "no cause on file"
    return {"dk_id": dk_id, "proj": proj, "played": played, "miss": miss, "tags": tags, "candidates": sorted(why, key=PRECEDENCE.index),
            "cause": cause, "cause_rule": rule, "knowable": kn, "knowable_basis": basis, "game": (me or {}).get("game", "")}


def rotation_call(m, me, slate_rows, ev, slate, g, tags):
    mates = [r for r in slate_rows if r["team"] == m["team"] and r["name"] != m["subject"]]
    outs = [r for r in mates if r.get("status") == "Out" and (num(r.get("min_avg")) or 0) >= OUT_AVG]
    if outs:
        return "yes", "teammate Out at lock (%s)" % ", ".join(r["name"] for r in outs[:2])
    if "minutes role change" in tags:
        return "yes", "role change in his recent minutes, on file before lock"
    sat = [r for r in mates if r.get("status") != "Out" and (num(r.get("min_proj")) or 0) >= 15 and not (num(r.get("min")) or 0)]
    calls = [(r["name"],) + scratch_call(ev, slate, g, r["dk_id"], r["name"], r.get("status")) for r in sat]
    for want in ("yes", "no", "unsure"):
        for n, k, b in calls:
            if k == want:
                return k, "teammate %s sat: %s" % (n, b)
    return "unsure", "teammate out, the evidence not found"


# ---------------------------------------------------------------- summary
def summary(rows):
    tot = sum(abs(r["miss"]) for r in rows)

    def by(key, order):
        out = []
        for k in order:
            sub = [r for r in rows if r[key] == k]
            s = sum(abs(r["miss"]) for r in sub)
            out.append({key: k, "n": len(sub), "n_share": round(len(sub) / len(rows), 3) if rows else 0,
                        "abs_min": round(s, 1), "err_share": round(s / tot, 3) if tot else 0})
        return out
    return {"n": len(rows), "nights": len({r["date"] for r in rows}), "slates": len({r["slate"] for r in rows}), "abs_min": round(tot, 1),
            "by_cause": by("cause", CAUSES), "by_knowable": by("knowable", KNOWABLE)}


def precedence_check(rows):
    """The single-cause misses' mean |miss| per cause, the evidence the precedence order stands on, and whether the
    measured causes (PREC_MIN_N+ single-cause misses, not PINNED) still fall in PRECEDENCE's order."""
    out = []
    for c in CAUSES:
        sub = [abs(r["miss"]) for r in rows if (r["candidates"] == [c]) or (c == "unexplained" and not r["candidates"])]
        out.append({"cause": c, "n": len(sub), "mean_abs": round(sum(sub) / len(sub), 1) if sub else None,
                    "placed": PINNED.get(c) or ("none applies" if c == "unexplained" else "measured" if len(sub) >= PREC_MIN_N else "measured, too few to order")})
    meas = [x for x in out if x["placed"] == "measured"]
    bad = [(a["cause"], b["cause"]) for a, b in zip(meas, meas[1:]) if a["mean_abs"] < b["mean_abs"]]
    return {"rows": out, "agrees": not bad, "out_of_order": bad}


def table(title, s, key):
    lab = {"cause": "Cause", "knowable": "Knowable at lock"}[key]
    out = ["%s (%d misses, %d nights, %.1f minutes missed in all)" % (title, s["n"], s["nights"], s["abs_min"]), "",
           "| %s | Misses | Share of misses | Sum of abs. miss (min) | Share of minutes error |" % lab, "|---|---|---|---|---|"]
    for x in s["by_" + key]:
        out.append("| %s | %d | %.1f%% | %.1f | %.1f%% |" % (x[key], x["n"], 100 * x["n_share"], x["abs_min"], 100 * x["err_share"]))
    return out + [""]


def markdown(doc):
    b, l = doc["baseline"], doc["latest"]
    out = ["# Minutes-miss review: the baseline", "",
           "Generated by `python3 scripts/dk_minutes_review.py build` (%s). Every number below is computed by that script from "
           "analysis/cbb/dk/misses.csv (lens minutes, from %s) and the mirror's history; the rules are in the script's docstring. "
           "Review only: no projection, pick, sim or fill change. Jon's comments and cause overrides live in his sync repo "
           "(minutes_reviews.json), not here." % (doc["generated_at"], doc["since"]), "",
           "Minutes-error share = the sum of |real - projected minutes| of a group's misses / the sum over all misses.", ""]
    out += ["## Baseline, %s to %s" % (doc["since"], b["last"]), ""] + table("By primary cause", b, "cause") + table("By knowable at lock", b, "knowable")
    out += ["## Latest night, %s" % l["date"], ""] + table("By primary cause", l, "cause") + table("By knowable at lock", l, "knowable")
    out += ["## Precedence check", "",
            "A miss with several causes takes the first in this order: %s. The order stands on how much of a gap each cause "
            "explains alone: the mean |miss| of the misses where it is the only cause (below, this build)." % " > ".join(PRECEDENCE), "",
            "| Cause | Single-cause misses | Mean abs. miss (min) | Placed |", "|---|---|---|---|"]
    pc = doc["precedence_check"]
    for x in pc["rows"]:
        out.append("| %s | %d | %s | %s |" % (x["cause"], x["n"], "%.1f" % x["mean_abs"] if x["mean_abs"] is not None else "-", x["placed"]))
    out += ["", "The measured causes %s." % ("still fall in the order" if pc["agrees"] else "are now out of order: " + "; ".join(
        "%s below %s" % (a, b) for a, b in pc["out_of_order"]) + " (a decision for the review, the order is not changed automatically)")]
    out += ["", "## Cause mapping", "", "| misses.csv tag | Cause |", "|---|---|"]
    out += ["| %s | %s |" % (t, c or ("unexplained (when no other tag applies)" if t == "unexplained" else "(none: not a minutes cause)")) for t, c in TAG_CAUSE.items()]
    out += ["| (box score) played 0 | late news / scratch |",
            "| (mirror) played, %.0f+ under, then OUT or Q before his next DraftKings game within %d days | foul trouble / injury in game |" % (INJ_MIN, INJ_DAYS), ""]
    return "\n".join(out) + "\n"


def build(a):
    rows_all = E.read(E.MISSES)
    ms = [r for r in rows_all if r["lens"] == "minutes" and r["date"] >= a.since]
    if not ms:
        sys.exit("minutes review: no minutes misses since %s" % a.since)
    d0, d1 = min(r["date"] for r in ms), max(r["date"] for r in ms)
    since = (dt.date.fromisoformat(d0) - dt.timedelta(days=3)).isoformat()
    until = (dt.date.fromisoformat(d1) + dt.timedelta(days=INJ_DAYS + 2)).isoformat()
    ev = Evidence(a.mirror, since, until)
    prev = {}
    if os.path.exists(OUT_JSON):
        for r in json.load(open(OUT_JSON)).get("rows", []):
            prev[(r["slate"], r["subject"], r["team"])] = r
    slates, rows = {}, []
    for m in ms:
        f = os.path.join(DK, "%s_%s.csv" % (m["date"], m["draft_group"]))
        if f not in slates:
            slates[f] = E.read(f)
        c = classify(m, slates[f], ev)
        slate = "%s_%s" % (m["date"], m["draft_group"])
        r = {"slate": slate, "date": m["date"], "draft_group": str(m["draft_group"]), "subject": m["subject"], "team": m["team"], **c}
        p = prev.get((slate, m["subject"], m["team"]))
        if str(m["draft_group"]) not in ev.covered and p:      # the mirror no longer covers this slate: keep the earlier call
            for k in ("candidates", "cause", "cause_rule", "knowable", "knowable_basis"):
                r[k] = p[k]
        r["jon_comment"] = ""
        rows.append(r)
    rows.sort(key=lambda r: (-abs(r["miss"]), r["date"], r["subject"]))
    last = max(r["date"] for r in rows)
    doc = {"kind": "dk-cbb-minutes-review", "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "since": a.since,
           "causes": CAUSES, "precedence": PRECEDENCE, "knowable": KNOWABLE,
           "baseline": dict(summary(rows), last=last), "latest": dict(summary([r for r in rows if r["date"] == last]), date=last),
           "precedence_check": precedence_check(rows), "rows": rows}
    with open(OUT_JSON, "w") as fh:
        json.dump(doc, fh, indent=1)
    with open(OUT_CSV, "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=CSV_COLS)
        w.writeheader()
        for r in rows:
            w.writerow({"date": r["date"], "draft_group": r["draft_group"], "subject": r["subject"], "team": r["team"],
                        "projected": "" if r["proj"] is None else "%g" % r["proj"], "played": "" if r["played"] is None else "%g" % r["played"],
                        "miss": "%g" % r["miss"], "tags": "; ".join(r["tags"]), "cause": r["cause"], "cause_rule": r["cause_rule"],
                        "knowable": r["knowable"], "knowable_basis": r["knowable_basis"], "jon_comment": ""})
    md = markdown(doc)
    with open(OUT_MD, "w") as fh:
        fh.write(md)
    print(md)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build")
    b.add_argument("--mirror", default=None, help="a clone of br-adp-mirror (its git history is the evidence)")
    b.add_argument("--since", default=SINCE)
    a = ap.parse_args()
    build(a)


if __name__ == "__main__":
    main()
