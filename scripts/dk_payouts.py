"""DraftKings Battle Royale payout tables, for the Live page's NBA-DK P&L (a browser may not be allowed to call DK).

  python3 scripts/dk_payouts.py [contest ids...]

With no ids: every id in analysis/nba/dk_br/payouts/ids.txt (one per line, # comments; the owner or the
coordinator appends to it), in analysis/nba/dk_br/standings/contests.csv, and in the Live page's synced NBA-DK index
(br_dklive.json in the board's secret gist, GIST_ID: every contest uploaded on any device) that has no table yet. Each goes to
analysis/nba/dk_br/payouts/<id>.json as DK's API returns it. Contest details are public; nothing about any entrant
is fetched. Ids already saved are skipped, so a run with nothing new costs seconds.
"""
import csv, json, os, re, sys, urllib.error, urllib.request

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
    ids |= synced_ids()
    return sorted(ids)


def synced_ids():
    """Contest ids in the Live page's synced index (br_dklive.json in the board's secret gist; readable by its id)."""
    gid = os.environ.get("GIST_ID")
    if not gid:
        return set()
    try:
        with urllib.request.urlopen(urllib.request.Request("https://api.github.com/gists/" + gid,
                                                           headers={"Accept": "application/vnd.github+json"}), timeout=30) as r:
            f = (json.load(r).get("files") or {}).get("br_dklive.json")
        if not f:
            return set()
        text = f.get("content") or ""
        if f.get("truncated"):
            with urllib.request.urlopen(f["raw_url"], timeout=30) as r:
                text = r.read().decode()
        return {str(m["cid"]) for m in json.loads(text).get("idx") or [] if re.match(r"^\d{6,}$", str(m.get("cid", "")))}
    except Exception as e:
        print("  synced index: %s" % e)
        return set()


def main(args):
    os.makedirs(OUT, exist_ok=True)
    force, refused = bool(args), []
    for cid in args or wanted():
        path = os.path.join(OUT, "%s.json" % cid)
        if os.path.exists(path) and not force:
            continue
        try:
            # Python's own User-Agent: DK's edge answers 403 to a bare browser string ("Mozilla/5.0"), 2026-12-02
            req = urllib.request.Request(API % cid, headers={"Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=30) as r:
                d = json.load(r)
        except urllib.error.HTTPError as e:
            print("  %s: %s" % (cid, e))
            if e.code in (401, 403, 429):
                refused.append(cid)
            continue
        except Exception as e:
            print("  %s: %s" % (cid, e)); continue
        c = d.get("contestDetail", d)
        if not c.get("payoutSummary"):
            print("  %s: no payout table in DK's answer" % cid); continue
        json.dump(d, open(path, "w"), indent=1)
        print("  %s %s: %d payout tiers" % (cid, c.get("name"), len(c["payoutSummary"])))
    if refused:          # DK refusing us is a failure to fix, not a quiet "nothing new"
        sys.exit("DK refused %d contest(s): %s" % (len(refused), " ".join(refused)))


if __name__ == "__main__":
    main(sys.argv[1:])
