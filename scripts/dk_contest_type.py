"""The one contest-type definition (2026-11-28, the operator via the coordinator): the DK page's contest profile,
mirrored exactly from dk.html profileAuto (and ticketTables, which marks a qualifier / satellite with prizes as a
ticket). Everything that assigns a contest type imports this; nothing restates the rule.

  profile(name, size, prizes=0)  the page's profile: flagship / lab / main / qualifier
      flagship   Pull Up Jumper; by size, 100-799 entries (the High Five, a late add)
      lab        Dime Time
      main       And-One, Quarter Jukebox; by size, 800+ entries
      qualifier  a qualifier / satellite (ticket); by size, under 100 entries
  contest_type(name, size, prizes=0)  the three-way type the grading reports: the profile, with lab counted as main
      (the page fills Dime Time Max ROI, as a main)

size is the contest's size as the page reads it (the lobby's c.size, its maximum entries).

The classes of 2026-12-07 (the owner via the hub, 17:37Z), for slates dated CLASSES_FROM on (pass date=; without a date,
or before it, the rule above, unchanged, so every grade written before keeps its type):
      main       And-One, Quarter Jukebox, Dime Time, and the High Five (single entry, about 60-120 users); 800+ by size
      flagship   Pull Up Jumper; by size, 100-799 entries (a late add)
      small      qualifiers / satellites, the Big Five (max 3, about 45 users), the Full Court Press (2-entry max, about
                 30), and by size any contest under 100 whatever its name (a sub-100 And-One too: the 2026-12-07 bug fix;
                 the Pull Up Jumper stays flagship; a size of 0, i.e. unknown, keeps the name rules). The page fields and fills it as a flagship (its profile
                 flagship, the Pull Up Jumper's field, gamma 1.25 included): no small-field model yet.
  review_type(name, size, prizes=0, date=None)  the type the scheduled reviews filter on: the rule above (the old main set
      And-One / Quarter Jukebox / Dime Time, flagship by name or size), with the High Five and the small group left out
      (None) from CLASSES_FROM, so they never enter the 12-04 reviews or the T3 review; before it, exactly the rule above."""
import csv
import os
import re

CLASSES_FROM = "2026-12-07"
# The fee classification (2026-12-12, Jon's decision via the hub; battle-royale-research 39626db families.py; dk.html SMALL_CUT
# "fee3", its default): for slates dated FEE_CLASSES_FROM on, when the caller passes fee: any Pull-Up / Pull Up Jumper / PUJ by name
# is flagship; an entry fee of $3+ is small (the High Five moves from main to small); the rest is main ($1 or less at any size;
# $1-$3 is not covered by the research and counts as main). Without fee (the callers before 12-12 pass none) the 12-07 rule below.
# The page makes only the slate's main PUJ (the most seats in the draft group) flagship and sends a smaller PUJ through the fee rule;
# profile() sees one contest at a time, so every PUJ by name stays flagship here (the "fee-only" fallback). The exact type is
# page_type() below, with the draft group's lobby; contest_type() uses it (via contest_types.csv or the lobby) from FEE_CLASSES_FROM.
FEE_CLASSES_FROM, FEE_SMALL = "2026-12-12", 3
PUJ_NAME = re.compile(r"pull[\s-]?up|\bpuj\b", re.I)
HIGH_FIVE = re.compile(r"high five", re.I)
SMALL_NAMES = re.compile(r"qualifier|satellite|big five|full court press", re.I)


def profile(name, size, prizes=0, date=None, fee=None):
    nm, n = name or "", int(size or 0)
    if date is not None and date >= FEE_CLASSES_FROM and fee is not None and fee != "":
        return "flagship" if PUJ_NAME.search(nm) else "small" if float(fee) >= FEE_SMALL else "main"
    if re.search(r"pull up jumper", nm, re.I):
        return "flagship"
    if date is not None and date >= CLASSES_FROM and 0 < n < 100:      # under 100 whatever the name (2026-12-07 bug fix)
        return "small"
    if re.search(r"dime time", nm, re.I):
        return "lab"
    if re.search(r"and-one|quarter jukebox", nm, re.I):
        return "main"
    if date is not None and date >= CLASSES_FROM:
        if HIGH_FIVE.search(nm):
            return "main"
        if SMALL_NAMES.search(nm) or n < 100:
            return "small"
        return "flagship" if n < 800 else "main"
    if re.search(r"qualifier|satellite", nm, re.I):      # c.ticket (prizes > 0 and this name) is a subset of it
        return "qualifier"
    return "qualifier" if n < 100 else "flagship" if n < 800 else "main"


# ---- the page's four types (2026-12-12, the coordinator: grading must type contests as the page filled them) ----------
# page_type mirrors dk.html contestTypeAuto exactly (SMALL_CUT "fee3", SMALL_SHARP, isMainPUJ, isSmallCPrev): from the lobby's
# name, entry_fee and size (seats; never the standings count), and the draft group's lobby for the slate's main PUJ. A hand-set
# type (the page's Contest types picker, browser storage) is not visible here. max_per_user does not enter the page's rule.
SHARP_MAX_USERS, PER_SEAT_OTHER = 60, 0.6
PER_SEAT = [(PUJ_NAME, 0.45), (re.compile(r"high five", re.I), 1.0), (re.compile(r"full court press", re.I), 0.69),
            (re.compile(r"satellite|qualifier", re.I), 0.62), (re.compile(r"big five", re.I), 0.56)]
TYPE3 = {"mains": "main", "flagship": "flagship", "small": "small", "sharp": "small"}


def _num(x):
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return v if v == v and v not in (float("inf"), float("-inf")) else None


def users_per_seat(name):
    return next((v for rx, v in PER_SEAT if rx.search(name or "")), PER_SEAT_OTHER)


def expected_users(c):
    return (_num(c.get("size")) or 0) * users_per_seat(c.get("name"))


def has_fee(c):
    return c is not None and c.get("entry_fee") is not None and c.get("entry_fee") != "" and _num(c.get("entry_fee")) is not None


def is_main_puj(c, lobby):
    """The slate's main PUJ (isMainPUJ): the PUJ with the most seats in the draft group's lobby, the first of a tie; a contest
    not in the lobby is the main PUJ when no listed PUJ has as many seats."""
    cs = [x for x in (lobby or []) if PUJ_NAME.search(x.get("name") or "")]
    sz = lambda x: _num(x.get("size")) or 0
    me = next((x for x in cs if x is c or (c.get("id") is not None and str(x.get("id")) == str(c.get("id")))), None)
    if me is None:
        return not any(sz(x) >= sz(c) for x in cs)
    best = None
    for x in cs:
        if best is None or sz(x) > sz(best):
            best = x
    return best is me


def _small_prev(c):
    nm, n = c.get("name") or "", _num(c.get("size")) or 0
    if re.search(r"pull up jumper", nm, re.I):
        return False
    if 0 < n < 100:
        return True
    if re.search(r"and-one|quarter jukebox|dime time|high five", nm, re.I):
        return False
    return bool(c.get("ticket") or re.search(r"qualifier|satellite|big five|full court press", nm, re.I) or n < 100)


def page_type(c, lobby=None):
    """dk.html contestTypeAuto: mains / flagship / small / sharp. c a lobby record {id, name, size, entry_fee}; lobby the draft
    group's contests (the slate's main PUJ)."""
    sharp = lambda: (_num(c.get("size")) or 0) > 0 and expected_users(c) <= SHARP_MAX_USERS + 1e-9
    if has_fee(c):
        fee = _num(c.get("entry_fee"))
        if PUJ_NAME.search(c.get("name") or "") and is_main_puj(c, lobby):
            return "flagship"
        if fee >= FEE_SMALL:
            return "sharp" if sharp() else "small"
        return "mains"
    if _small_prev(c):
        return "sharp" if sharp() else "small"
    return "flagship" if re.search(r"pull up jumper", c.get("name") or "", re.I) else "mains"


# analysis/cbb/dk/contest_types.csv: one row per graded contest from FEE_CLASSES_FROM, written by dk_eval nightly from the
# mirror's lobby (append only, one row per contest_id); the offline graders read the type from it
TYPES_CSV = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "analysis", "cbb", "dk", "contest_types.csv")
TYPES_COLS = ["date", "draft_group", "contest_id", "contest", "fee", "seats", "max_per_user", "type", "class", "rule"]
_STORED = None
TALLY = {"stored": set(), "lobby": set(), "fee_only": set(), "no_fee": set()}


def stored_types(path=None, reload=False):
    global _STORED
    if path is not None:
        return {r["contest_id"]: r for r in _read(path)}
    if _STORED is None or reload:
        _STORED = {r["contest_id"]: r for r in _read(TYPES_CSV)}
    return _STORED


def _read(path):
    if not os.path.exists(path):
        return []
    with open(path, newline="") as f:
        return list(csv.DictReader(f))


def page_type_of(c, lobby=None):
    """The page's four-way type (mains / flagship / small / sharp) for a lobby record c: its stored row in contest_types.csv
    (the type column) when there is one, else page_type on the lobby (2026-12-12, the late swap audit: Small and Sharp graded apart)."""
    k = None if c is None or c.get("id") is None else str(c.get("id"))
    st = stored_types().get(k) if k else None
    return st["type"] if st and st.get("type") else page_type(c, lobby)


def type_row(c, lobby, date, draft_group):
    t = page_type(c, lobby)
    return {"date": date, "draft_group": str(draft_group), "contest_id": str(c.get("id")), "contest": c.get("name") or "",
            "fee": "" if not has_fee(c) else c.get("entry_fee"), "seats": c.get("size") if c.get("size") is not None else "",
            "max_per_user": c.get("max_per_user") if c.get("max_per_user") is not None else "", "type": t, "class": TYPE3[t],
            "rule": "fee" if has_fee(c) else "prev"}


def append_types(rows, path=None):
    """Appends the rows whose contest_id the file lacks; never rewrites a row. Returns the number added."""
    global _STORED
    path = path or TYPES_CSV
    have = {r["contest_id"] for r in _read(path)}
    new, seen = [], set()
    for r in rows:
        k = str(r["contest_id"])
        if k in have or k in seen:
            continue
        seen.add(k)
        new.append(r)
    if not new:
        return 0
    os.makedirs(os.path.dirname(path), exist_ok=True)
    head = not os.path.exists(path) or os.path.getsize(path) == 0
    with open(path, "a", newline="") as f:
        w = csv.DictWriter(f, fieldnames=TYPES_COLS, lineterminator="\n")
        if head:
            w.writeheader()
        for r in new:
            w.writerow({k: r.get(k, "") for k in TYPES_COLS})
    if path == TYPES_CSV:
        _STORED = None
    return len(new)


def tally_line():
    """The type sources this run used on nights from FEE_CLASSES_FROM ('' when none): stored / lobby / fee-only / no fee."""
    T = TALLY
    if not any(T.values()):
        return ""
    ids = lambda s: " (contest_id %s)" % ", ".join(sorted(s)) if s else ""
    return "types: %d stored, %d from the lobby, %d fee-only%s, %d no fee (the 12-07 rule)%s" % (
        len(T["stored"]), len(T["lobby"]), len(T["fee_only"]), ids(T["fee_only"]), len(T["no_fee"]), ids(T["no_fee"]))


def report_tally(who):
    """Prints the tally line (stdout and stderr: the workflow sends the graders' stdout to /dev/null)."""
    import sys
    t = tally_line()
    if t:
        print("%s %s" % (who, t))
        print("%s %s" % (who, t), file=sys.stderr)
    return t


def contest_type(name, size, prizes=0, date=None, fee=None, contest_id=None, lobby=None):
    """The three-way type (main / flagship / small). From FEE_CLASSES_FROM, the page's own type: the stored row of
    contest_types.csv for contest_id, else page_type on the lobby when given, else the fee-only rule (every PUJ flagship;
    tallied as fee-only), else (no fee) the 12-07 rule. Before it, unchanged."""
    if date is not None and date >= FEE_CLASSES_FROM:
        k = None if contest_id is None else str(contest_id)
        st = stored_types().get(k) if k else None
        if st and st.get("class"):
            TALLY["stored"].add(k)
            return st["class"]
        if lobby is not None and fee is not None and fee != "":
            c = next((x for x in lobby if k and str(x.get("id")) == k), None) or {"id": k, "name": name, "size": size, "entry_fee": fee}
            TALLY["lobby"].add(k or name or "")
            return TYPE3[page_type(c, lobby)]
        TALLY["fee_only" if fee is not None and fee != "" else "no_fee"].add(k or name or "")
    p = profile(name, size, prizes, date, fee)
    return "main" if p == "lab" else p


def review_type(name, size, prizes=0, date=None):
    t = contest_type(name, size, prizes)
    if date is None or date >= CLASSES_FROM:
        if HIGH_FIVE.search(name or "") or contest_type(name, size, prizes, CLASSES_FROM) == "small":
            return None
    return t
