"""DraftKings Battle Royale payout tables, for the Live page's NBA-DK P&L (a browser may not be allowed to call DK).

  python3 scripts/dk_payouts.py [contest ids...]

With no ids: every id in analysis/nba/dk_br/payouts/ids.txt (one per line, # comments; the owner or the
coordinator appends to it) and in analysis/nba/dk_br/standings/contests.csv that has no table yet. Each goes to
analysis/nba/dk_br/payouts/<id>.json as DK's API returns it. Contest details are public; nothing about any entrant
is fetched. Ids already saved are skipped, so a run with nothing new costs seconds.
"""
import csv, json, os, re, sys, urllib.request

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "analysis", "nba", "dk_br", "payouts")
IDS = os.path.join(OUT, "ids.txt")
INDEX = os.path.join(ROOT, "analysis", "nba", "dk_br", "standings", "contests.csv")
API = "https://api.draftkings.com/contests/v1/contests/%s?format=json"


def wanted():
    ids = set()
    if os.path.exists(IDS):
        for line in open(IDS):
            m = re.match(r"\s*(\d{6,})", line.split("#")[0])
            if m:
                ids.add(m.group(1))
    if os.path.exists(INDEX):
        ids |= {r["contest_id"] for r in csv.DictReader(open(INDEX)) if r.get("contest_id")}
    return sorted(ids)


def main(args):
    os.makedirs(OUT, exist_ok=True)
    force = bool(args)
    for cid in args or wanted():
        path = os.path.join(OUT, "%s.json" % cid)
        if os.path.exists(path) and not force:
            continue
        try:
            req = urllib.request.Request(API % cid, headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=30) as r:
                d = json.load(r)
        except Exception as e:
            print("  %s: %s" % (cid, e)); continue
        c = d.get("contestDetail", d)
        if not c.get("payoutSummary"):
            print("  %s: no payout table in DK's answer" % cid); continue
        json.dump(d, open(path, "w"), indent=1)
        print("  %s %s: %d payout tiers" % (cid, c.get("name"), len(c["payoutSummary"])))


if __name__ == "__main__":
    main(sys.argv[1:])
