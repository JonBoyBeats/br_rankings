"""Contest library (2026-12-15): every contest DraftKings' lobby has shown, from the mirror's history of the lobby
files (br-adp-mirror dk_cbb_latest.json / dk_nba_latest.json), keyed by name without " (Early)"/" (Night)" and fee,
holding the latest read's size, max per user, prizes and payout table (none for the contests the lobby run doesn't
read one for: double ups, 50-50s, small ones; the page builds those from the type). A key that named two sizes on one
read is marked ambiguous and the page doesn't use it. dk.html fills an entries-file contest that
isn't on today's list from it ("from history").

  python scripts/dk_contest_library.py <br-adp-mirror checkout> [cbb|nba]
writes analysis/<sport>/dk/contest_library.json. Reads git history only (git log / git show on origin/main)."""
import json, re, subprocess, sys, os

def key(name, fee):
    n = re.sub(r"\s*\((early|night)\)\s*", " ", str(name or ""), flags=re.I)
    return re.sub(r"\s+", " ", n).strip().lower() + "|" + ("%.2f" % float(fee or 0))

def build(mirror, sport):
    f = "dk_cbb_latest.json" if sport == "cbb" else "dk_nba_latest.json"
    git = lambda *a: subprocess.run(["git", "-C", mirror] + list(a), capture_output=True, text=True, check=True).stdout
    lib = {}
    for sha in reversed(git("log", "--format=%H", "origin/main", "--", f).split()):   # oldest first: later reads win
        try: d = json.loads(git("show", sha + ":" + f))
        except Exception: continue
        at = d.get("generated_at")
        for s in d.get("slates") or []:
            seen = {}
            for c in s.get("contests") or []:      # one name and fee, two sizes on one list (a $50 Double Up of 11 and of 22): ambiguous
                seen.setdefault(key(c.get("name"), c.get("entry_fee")), set()).add(c.get("size"))
            for c in s.get("contests") or []:
                if not c.get("size"): continue
                k = key(c.get("name"), c.get("entry_fee"))
                lib[k] = {"ambiguous": len(seen[k]) > 1,
                    "name": c.get("name"), "entry_fee": c.get("entry_fee"), "size": c.get("size"),
                    "max_per_user": c.get("max_per_user"), "prizes": c.get("prizes"), "payouts": c.get("payouts"),
                    "seen_id": c.get("id"), "seen_dg": s.get("draft_group_id"), "seen_at": s.get("contests_at") or at}
    return {"generated_from": f, "contests": dict(sorted(lib.items()))}

if __name__ == "__main__":
    mirror, sport = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else "cbb")
    out = os.path.join("analysis", sport, "dk", "contest_library.json")
    lib = build(mirror, sport)
    with open(out, "w") as fh: json.dump(lib, fh, separators=(",", ":"))
    print(out, len(lib["contests"]), "contests")
