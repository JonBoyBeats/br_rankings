"""The DraftKings hours have one copy (2026-12-11, alignment audit item 5): python3 tests/dk_heavy_hours.py [BRR dir]

dk_hours.js holds DK_HEAVY_UTC (the heavy runs; battle-royale-research scripts/dk_own_shown.py HEAVY_UTC reads it) and
DK_LOBBY_ONLY_UTC (the lobby-only read, 21 UTC from 2026-12-11); the DK page's lobby note (dk.html LOBBY_HOURS_UTC) reads
DK_LOBBY_UTC, their union. The runs are scheduled by battle-royale-research .github/workflows/nba_adp_poll.yml, its Plan
step (case "$h" in 11|14|16|22|23) heavy=true and case "$h" in 21) lobby=true); that file is read here, never written.
Checks: the lists are sorted UTC hours and the lobby-only hours are not heavy ones; dk.html loads dk_hours.js before its
own script, its LOBBY_HOURS_UTC is DK_LOBBY_UTC and it keeps no literal list; and, with a battle-royale-research checkout
(the argument, $BRR, or ../battle-royale-research beside this repo), the workflow's two case lines list exactly these
hours, so moving an hour in one place alone fails here."""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


def hours_js(path, name):
    m = re.search(r"^var %s = (\[[0-9, ]*\]);$" % name, open(path).read(), re.M)
    return json.loads(m.group(1)) if m else None


def workflow_hours(path):
    """(heavy hours, lobby-only hours) from the workflow's Plan step, parsed from the YAML (read only)."""
    text = open(path).read()
    try:
        import yaml
        steps = yaml.safe_load(text)["jobs"]["poll"]["steps"]
        run = next(s["run"] for s in steps if s.get("name") == "Plan")
    except ImportError:
        run = text.split("- name: Plan", 1)[1].split("\n      - ", 1)[0]
    out = []
    for flag in ("heavy", "lobby"):
        m = re.search(r'case "\$h" in ([0-9|]+)\) %s=true' % flag, run)
        out.append(sorted(int(x) for x in m.group(1).split("|")) if m else None)
    return out


JS = os.path.join(ROOT, "dk_hours.js")
H, L1 = hours_js(JS, "DK_HEAVY_UTC"), hours_js(JS, "DK_LOBBY_ONLY_UTC")
ok_list = lambda x: isinstance(x, list) and x == sorted(set(x)) and all(0 <= h < 24 for h in x)
check("dk_hours.js: DK_HEAVY_UTC and DK_LOBBY_ONLY_UTC are sorted lists of distinct UTC hours, none in both",
      ok_list(H) and H and ok_list(L1) and not set(H) & set(L1), (H, L1))
check("dk_hours.js: DK_LOBBY_UTC is their union, sorted", "var DK_LOBBY_UTC = DK_HEAVY_UTC.concat(DK_LOBBY_ONLY_UTC).sort(function (a, b) { return a - b; });" in open(JS).read())
page = open(os.path.join(ROOT, "dk.html")).read()
i_js, i_inline = page.find('<script src="dk_hours.js"></script>'), page.find("var LOBBY_HOURS_UTC")
check("dk.html loads dk_hours.js before its own script, and LOBBY_HOURS_UTC is read from DK_LOBBY_UTC",
      0 <= i_js < i_inline and re.search(r"var LOBBY_HOURS_UTC = \(typeof DK_LOBBY_UTC !== \"undefined\" \? DK_LOBBY_UTC : \[\]\)\.slice\(\)", page) is not None)
check("dk.html keeps no literal copy of the hours", "[11, 14, 16, 22, 23]" not in page and "11|14|16|22|23" not in page and "[11, 14, 16, 21, 22, 23]" not in page)

brr = next((d for d in [sys.argv[1] if len(sys.argv) > 1 else None, os.environ.get("BRR"), os.path.join(os.path.dirname(ROOT), "battle-royale-research")]
            if d and os.path.exists(os.path.join(d, ".github", "workflows", "nba_adp_poll.yml"))), None)
if brr:
    WH, WL = workflow_hours(os.path.join(brr, ".github", "workflows", "nba_adp_poll.yml"))
    check("the workflow's heavy case line lists exactly DK_HEAVY_UTC (%s)" % brr, WH == H, (WH, H))
    check("the workflow's lobby-only case line lists exactly DK_LOBBY_ONLY_UTC (%s)" % brr, WL == L1, (WL, L1))
else:
    print("SKIP the workflow check: no battle-royale-research checkout (pass its path, or set BRR)")

print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
