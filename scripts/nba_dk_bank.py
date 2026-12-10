"""NBA DK builds banked beside CBB's (2026-12-10, the hub: record only; a hand-run morning step, no workflow).

The DK page's NBA mode (dk.html?sport=nba) auto-saves each slate's build to the sync repo exactly as CBB does
(JonBoyBeats/dk-sync builds/dk_bank_<day>_<draft group>.json). CBB's builds are copied from there into
analysis/cbb/dk/builds by the college morning report; this copies the NBA ones into analysis/nba/dk/builds.

A draft group is NBA only when battle-royale-research holds its NBA lobby (data/dk/nba/<day>_<group>_lobby.json, written
by scripts/dk_cbb.py nba) and no CBB lobby of the same group; anything else is left alone, so a CBB build never lands in
the NBA folder and an NBA build never in CBB's.

br_rankings is public. A build is copied unchanged only when it passes the privacy check (privacy()): no DraftKings entry
ID, e-mail address or account name, and nothing derived from ETR's paid file (the build's nba block, whose field_own is
the field's shares drawn on ETR's Own, and the cut board's per-idea ownership). A build that fails is held and listed
with the reason; it is never trimmed or rewritten here.

  python3 scripts/nba_dk_bank.py [--sync ../dk-sync] [--brr ../battle-royale-research] [--write]
Without --write it only lists what it would copy and what it holds.
"""
import argparse
import glob
import json
import os
import re
import shutil
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "analysis", "nba", "dk", "builds")
NAME = re.compile(r"^dk_bank_(\d{4}-\d{2}-\d{2})_(\d+)\.json$")
ENTRY_ID = re.compile(r"(?<!\d)[34]\d{9}(?!\d)")          # DraftKings entry IDs: ten digits (player ids are eight)
EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
ACCOUNT = re.compile(r"jonboy", re.I)


def lobby_groups(brr, sport):
    """{draft group: day} of the lobbies battle-royale-research saved for the sport."""
    out = {}
    for f in glob.glob(os.path.join(brr, "data", "dk", sport, "*_lobby.json")):
        p = os.path.basename(f).split("_")
        if len(p) >= 3:
            out[p[1]] = p[0]
    return out


def nba_builds(sync, brr):
    """[(path, day, group)] of the sync repo's builds whose draft group is NBA (an NBA lobby, no CBB lobby)."""
    nba, cbb = lobby_groups(brr, "nba"), lobby_groups(brr, "cbb")
    out = []
    for f in sorted(glob.glob(os.path.join(sync, "builds", "dk_bank_*.json"))):
        m = NAME.match(os.path.basename(f))
        if m and m.group(2) in nba and m.group(2) not in cbb:
            out.append((f, m.group(1), m.group(2)))
    return out


def privacy(text):
    """[reasons] the build can't go in the public repo unchanged; [] when it can."""
    why = []
    if ENTRY_ID.search(text):
        why.append("DraftKings entry IDs")
    if EMAIL.search(text):
        why.append("an e-mail address")
    if ACCOUNT.search(text):
        why.append("an account name")
    try:
        d = json.loads(text)
    except ValueError:
        return why + ["not readable JSON"]
    if d.get("nba"):
        why.append("the nba block (field_own: the field's shares drawn on ETR's Own)")
    rows = (((d.get("cut_state") or {}).get("board") or {}).get("rows") or []) + ((d.get("idea_board") or {}).get("rows") or [])
    if any(isinstance(r, dict) and r.get("own") is not None for r in rows):
        why.append("the cut board's per-idea ownership (ETR's Own in NBA)")
    return why


def run(sync, brr, write=False, out=None):
    out = out or OUT
    done, held = [], []
    for f, day, g in nba_builds(sync, brr):
        text = open(f, encoding="utf-8").read()
        why = privacy(text)
        dst = os.path.join(out, os.path.basename(f))
        if why:
            held.append((os.path.basename(f), why))
            print("  held %s: %s" % (os.path.basename(f), "; ".join(why)))
            continue
        if os.path.exists(dst) and open(dst, encoding="utf-8").read() == text:
            continue
        if write:
            os.makedirs(out, exist_ok=True)
            shutil.copyfile(f, dst)
        done.append(os.path.basename(f))
        print("  %s %s" % ("copied" if write else "would copy", os.path.basename(f)))
    print("  nba_dk_bank: %d %s, %d held" % (len(done), "copied" if write else "to copy", len(held)))
    return done, held


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--sync", default=os.path.join(os.path.dirname(ROOT), "dk-sync"), help="a clone of the sync repo")
    p.add_argument("--brr", default=os.path.join(os.path.dirname(ROOT), "battle-royale-research"))
    p.add_argument("--out", help="write here instead of analysis/nba/dk/builds (tests)")
    p.add_argument("--write", action="store_true")
    a = p.parse_args(argv)
    if not os.path.isdir(os.path.join(a.sync, "builds")):
        sys.exit("no sync clone at %s (git clone https://github.com/JonBoyBeats/dk-sync)" % a.sync)
    run(a.sync, a.brr, a.write, a.out)


if __name__ == "__main__":
    main()
