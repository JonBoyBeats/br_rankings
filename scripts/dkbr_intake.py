"""DraftKings NBA Battle Royale: take in a night's final standings in one step (2026-12-09), so the BR tests and the
Results tab's DK P&L keep up without hand filing.

  python3 scripts/dkbr_intake.py FILE [FILE ...] [--fee CID=USD ...] [--raw DIR]

FILE is DK's standings export as DraftKings names it (contest-standings-<id>.csv, or the .zip it downloads as). For each:
  1. DK's contest details (the payout json, fetched by scripts/dk_payouts.py when not on file; the id goes in ids.txt)
     give the contest's name and start: the night is the start's US Eastern date, the label its name in short
     ("NBA Battle Royale $8K Zone [$2K to 1st]" -> 8K-Zone).
  2. Final when every entry's TimeRemaining is 0, pretip when no entry has points yet; anything else (mid-night) is
     refused.
  3. Copied to the raw folder (battle-royale-research nba/inputs/dk_br/standings) as <date>_<id>_<label>_<stage>.csv.
  4. The lobby fee goes in payouts/fees.json (the P&L reads it): --fee when given, else estimated as prizes / max
     entries / 0.85 to the nearest lobby fee (DK kept 15% on every BR contest to 12-08) and listed under "_estimated"
     there until a lobby fee replaces it.
Then scripts/dkbr_standings.py ingest and tests run over the whole raw folder, and each contest's P&L for ME prints
(fees, won at DK's rank on DK's tiers: the same rule as nba_results_json.dk_entries). Needs ../jonboybeats/br-adp-mirror
(with history) for positions and the Q feed, as dkbr_standings does: without it older nights' outputs shift.
"""
import argparse, csv, datetime as dt, io, json, math, os, re, sys, zipfile
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dk_payouts as P          # noqa: E402
import dkbr_standings as S      # noqa: E402

FEES = os.path.join(P.OUT, "fees.json")
LOBBY = [0.25, 0.5, 1, 2, 3, 4, 5, 8, 10, 12, 15, 20, 25, 33, 50, 100, 150, 250, 500, 1000]   # as nba_live.html DK_FEES


def read_export(path):
    """(contest id, text) from a DK standings .csv or the .zip it comes in."""
    if path.lower().endswith(".zip"):
        z = zipfile.ZipFile(path)
        name = next(n for n in z.namelist() if n.lower().endswith(".csv"))
        text = z.read(name).decode("utf-8-sig")
    else:
        name, text = path, open(path, encoding="utf-8-sig").read()
    m = re.search(r"(\d{6,})", os.path.basename(name)) or re.search(r"(\d{6,})", os.path.basename(path))
    if not m:
        sys.exit("%s: no contest id in the file name" % path)
    return m.group(1), text


def stage_of(text):
    rows = [r for r in csv.DictReader(io.StringIO(text)) if r.get("EntryId")]
    if not rows:
        return None, 0
    if all((r.get("TimeRemaining") or "0").strip() in ("0", "") for r in rows):
        return "final", len(rows)
    if all(float(r.get("Points") or 0) == 0 for r in rows):
        return "pretip", len(rows)
    return None, len(rows)


def contest(cid):
    path = os.path.join(P.OUT, "%s.json" % cid)
    if not os.path.exists(path):
        P.main([cid])
    if not os.path.exists(path):
        sys.exit("%s: no payout json (DK didn't answer); run again, or save DK's contest json as %s" % (cid, path))
    ids = open(P.IDS).read() if os.path.exists(P.IDS) else ""
    d = json.load(open(path)); c = d.get("contestDetail", d)
    if not re.search(r"^%s\b" % cid, ids, re.M):
        with open(P.IDS, "a") as f:
            f.write("%s  # %s %s\n" % (cid, night(c), c.get("name", "")))
    return c


def night(c):
    st = dt.datetime.fromisoformat(re.sub(r"\.\d+Z$", "+00:00", c["contestStartTime"]).replace("Z", "+00:00"))
    return st.astimezone(ZoneInfo("America/New_York")).date().isoformat()


def label(name):
    s = re.sub(r"^NBA Battle Royale\s*", "", name or "")
    s = re.sub(r"\s*\[.*?\]", "", s).replace("$", "").strip()
    return re.sub(r"\s+", "-", s) or "BR"


def tiers(c):
    out = []
    for t in c.get("payoutSummary", []):
        v = sum(x.get("value") or 0 for x in t.get("payoutDescriptions", []))
        if not v:
            v = float(str((t.get("tierPayoutDescriptions") or {}).get("Cash", "0")).replace("$", "").replace(",", "") or 0)
        out.append((int(t["minPosition"]), int(t["maxPosition"]), float(v)))
    return out


def fee_estimate(c):
    prize = sum(v * (hi - lo + 1) for lo, hi, v in tiers(c)); n = c.get("maximumEntries") or 0
    if not (prize and n):
        return None
    raw = prize / n / 0.85
    return min(LOBBY, key=lambda f: abs(math.log(f / raw)))


def main(a):
    fees = json.load(open(FEES)) if os.path.exists(FEES) else {}
    given = dict(x.split("=", 1) for x in a.fee)
    done = []
    for path in a.files:
        cid, text = read_export(path)
        stage, n = stage_of(text)
        if not stage:
            print("  %s: %s" % (cid, "no entries" if not n else "in progress (some TimeRemaining not 0): take it in once it's final")); continue
        c = contest(cid)
        date, lab = night(c), label(c.get("name"))
        dest = os.path.join(a.raw, "%s_%s_%s_%s.csv" % (date, cid, lab, stage))
        for old in os.listdir(a.raw):         # one raw file per contest and stage, whatever its label
            if re.match(r"\d{4}-\d{2}-\d{2}_%s_.+_%s\.csv$" % (cid, stage), old) and os.path.join(a.raw, old) != dest:
                os.remove(os.path.join(a.raw, old))
        with open(dest, "w", encoding="utf-8", newline="") as f:
            f.write(text)
        if cid in given:
            fees[cid] = float(given[cid]) if float(given[cid]) % 1 else int(float(given[cid]))
            if cid in fees.get("_estimated", []):
                fees["_estimated"].remove(cid)
        elif cid not in fees:
            est = fee_estimate(c)
            if est is not None:
                fees[cid] = est; fees.setdefault("_estimated", []).append(cid)
        print("  %s %s %s %s: %d lineups -> %s; fee %s%s" % (date, cid, lab, stage, n, os.path.relpath(dest, S.ROOT), fees.get(cid),
              " (estimated)" if cid in fees.get("_estimated", []) else ""))
        done.append((date, cid, lab, stage, c))
    if fees.get("_estimated") == []:
        del fees["_estimated"]
    with open(FEES, "w") as f:
        json.dump(fees, f, indent=1); f.write("\n")
    if not done:
        return
    S.ingest(a.raw)
    S.tests(a.raw)
    print("P&L (%s):" % S.ME)
    for date, cid, lab, stage, c in done:
        if stage != "final":
            continue
        rows = [r for r in csv.DictReader(io.StringIO(open(os.path.join(a.raw, "%s_%s_%s_final.csv" % (date, cid, lab)), encoding="utf-8").read()))
                if r.get("EntryId") and re.match(r"%s \(|%s$" % (S.ME, S.ME), r.get("EntryName") or "", re.I)]
        tt, fee = tiers(c), float(fees.get(cid) or 0)
        won = sum(next((v for lo, hi, v in tt if lo <= int(r["Rank"]) <= hi), 0.0) for r in rows)
        print("  %s %s %-16s %3d entries x $%g = $%g, won $%g, net %+g%s" % (date, cid, lab, len(rows), fee, fee * len(rows), won,
              won - fee * len(rows), " (fee estimated)" if cid in fees.get("_estimated", []) else ""))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("files", nargs="+")
    ap.add_argument("--fee", action="append", default=[], help="CID=USD, the lobby fee (wins over an estimate)")
    ap.add_argument("--raw", default=S.RAW)
    main(ap.parse_args())
