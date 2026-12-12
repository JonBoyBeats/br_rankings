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
import re

CLASSES_FROM = "2026-12-07"
# The fee classification (2026-12-12, Jon's decision via the hub; battle-royale-research 39626db families.py; dk.html SMALL_CUT
# "fee3", its default): for slates dated FEE_CLASSES_FROM on, when the caller passes fee: any Pull-Up / Pull Up Jumper / PUJ by name
# is flagship; an entry fee of $3+ is small (the High Five moves from main to small); the rest is main ($1 or less at any size;
# $1-$3 is not covered by the research and counts as main). Without fee (the callers before 12-12 pass none) the 12-07 rule below.
# The page makes only the slate's main PUJ (the most seats in the draft group) flagship and sends a smaller PUJ through the fee rule;
# this mirror sees one contest at a time, so every PUJ by name stays flagship here.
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


def contest_type(name, size, prizes=0, date=None, fee=None):
    p = profile(name, size, prizes, date, fee)
    return "main" if p == "lab" else p


def review_type(name, size, prizes=0, date=None):
    t = contest_type(name, size, prizes)
    if date is None or date >= CLASSES_FROM:
        if HIGH_FIVE.search(name or "") or contest_type(name, size, prizes, CLASSES_FROM) == "small":
            return None
    return t
