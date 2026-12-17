"""The fill shadows (2026-12-03, battle-royale-research cutfill_prereg amendment 2; logging and grading only).

For every saved build with a cut and entries, the page's own fill run twice offline from the build's kept pool on the
slate as it stood at lock (scripts/dk_fill_shadow.js, headless dk.html): fill_prev (Max ROI mains, the flagships' joint
top-1%: the fill before 2026-11-28, which Save build stores only when the operator presses it) and fill_shadow_bf (the
same caps and relax steps, each flagship / main taking lineups best first by the cut's board value). One file per build
in analysis/cbb/dk/fill_shadow/<day>_<dg>.json (bank indexes and DraftKings player ids; no entry ids, no paid data), and
one row per attempt in fill_shadow_log.csv (ok / failed / skipped and why), which the scorecard shows: a build graded without its
shadow is a red line, not a silent gap. dk_eval.py nightly grades both arms (who = fill_prev_offline, fill_shadow_bf).
The cut shadow (2026-12-04): a build cut by sim cash % (cut.rank "cash") is also re-cut by board value, the previous
ranking (cut_shadow_board in the same file); dk_eval.py cutshadow grades it against the live cut.
Caps off (2026-12-04, amendment 5): fill_shadow_capsoff, the page's fill with each main contest's Max exposure and night
cap removed, main contests only. A file made before it gets the arm added on the next run (no --force needed) only when
the rerun's fill_prev and fill_shadow_bf equal the stored ones; the stored arms are never rewritten that way.
Teammate zero-sum (F8, 2026-12-04; battle-royale-research f8_teammate_zs_2026-12-04.md): builds from 2026-12-04 also get the
build's cut and fill replayed twice on the bank as cut with the same seeds, fill_shadow_zs (TEAM_ZS, live) and
fill_shadow_nozs (teamZS off, PREVIOUS); dk_eval.py grades the pair (zs_pair: bank_at, kept, secs).

  python3 scripts/dk_fill_shadow.py --mirror ../br-adp-mirror [--force] [--only DAY_DG]

NBA (2026-12-11, the owner's batch 2 item 2.4; logging and grading only, the NBA fill unchanged):
  DK_SPORT=nba python3 scripts/dk_fill_shadow.py --mirror ../br-adp-mirror --brr ../battle-royale-research
reads analysis/nba/dk/builds and writes analysis/nba/dk/fill_shadow/<day>_<dg>.json. The page is dk.html?sport=nba on the
mirror's dk_nba_latest.json as it stood at lock (or the build's save, if earlier), with ETR's file as the build had it
(battle-royale-research data/dk/nba/sources/etr, private: the last one banked before the save) loaded, so the page builds
the same seeded NBA field. Two arms from the build's kept pool: fill_shadow_valorder (the live NBA fill, sim value order:
the replay, against which entered is checked) and fill_shadow_projorder (the same fill with the mains best first by
projection order, CBB's FILL_PROJ; the NBA shadow arm, not live). dk_eval.py fillshadow grades both with entered.
"""
import argparse, csv, datetime as dt, glob, json, os, subprocess, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dk_eval as E                  # noqa: E402
import dk_core_shadow as CS          # noqa: E402

OUT = os.path.join(E.DK, "fill_shadow")
LOG = os.path.join(E.DK, "fill_shadow_log.csv")
LOG_COLS = ["at", "date", "draft_group", "status", "why", "fill_prev", "fill_shadow_bf", "blend"]


def wanted(B):
    """A build the shadows apply to: a cut (board values) and entries."""
    cs = B.get("cut_state") or {}
    ent = {k: v for k, v in (B.get("entries_n") or {}).items() if v}
    return bool(ent) and bool(((cs.get("board") or {}).get("values")) or (B.get("idea_board") or {}).get("values"))


def added_before(f, saved_at):
    """When the file was first committed (its repo's git log, epoch seconds), if that is before saved_at; else 0."""
    r = subprocess.run(["git", "-C", os.path.dirname(f), "log", "--diff-filter=A", "--format=%ct", "--", os.path.basename(f)],
                       capture_output=True, text=True)
    t = int((r.stdout.split() or ["0"])[-1])
    if saved_at and t > dt.datetime.fromisoformat(saved_at.replace("Z", "+00:00")).timestamp():
        return 0
    return t


def source_files(src_dir, B):
    """The paid source files the build blended (battle-royale-research data/dk/cbb/sources, private): for each source the
    build's blend summary lists, the day's file (this slate's own or the all-slates one, any re-upload) whose row count
    equals the one the build recorded, else the nearest. [{name, text}]; [] when the build blended nothing."""
    out = []
    bl = B.get("blend") or {}
    if not src_dir or not os.path.isdir(src_dir) or not bl.get("loaded"):
        return out
    day, g = B.get("day"), str(B.get("draft_group"))
    for s in bl.get("sources") or []:
        fs = [f for f in glob.glob(os.path.join(src_dir, s["source"], day + "_*")) if os.path.basename(f).split(".")[0].split("_")[1] in (g, "all")]
        rows = lambda f: sum(1 for ln in open(f, encoding="utf-8", errors="replace") if ln.strip()) - 1
        # ties on rows (a re-upload of the same size, 2026-12-05_all / _all_2): the file added last before the build was saved
        fs.sort(key=lambda f: (abs(rows(f) - (s.get("rows") or 0)), -added_before(f, B.get("saved_at")), f))
        if fs:
            # the source in the name: two sources' files can share one (2026-12-05_all.csv), and the page labels a file by its name
            out.append({"name": s["source"] + "_" + os.path.basename(fs[0]), "text": open(fs[0], encoding="utf-8", errors="replace").read(), "rows_match": rows(fs[0]) == s.get("rows")})
    return out


def night_files(mirror, B, src_dir=None):
    slate, start, why = CS.night_for(mirror, B)
    if not slate:
        return None, why
    g = str(B["draft_group"])
    d = {"dg": g}
    # the files as the page had them when the build was saved (its fill and Save build's fill_prev ran on those), not
    # later than lock
    sv = B.get("saved_at")
    if sv:
        t = dt.datetime.fromisoformat(sv.replace("Z", "+00:00"))
        st0 = start if start.tzinfo else start.replace(tzinfo=dt.timezone.utc)
        start = min(st0, t) if start.tzinfo else min(st0, t).replace(tzinfo=None)
    for k, f, by in (("morning", "dk_cbb_morning.json", None), ("field", "dk_cbb_field.json", g), ("own_va", "dk_cbb_own_va.json", None),
                     ("teams", "dk_cbb_teams.json", None), ("news", "cbb_news.json", None)):
        d[k] = E.at_lock(mirror, f, start, by)
    if not any(str(x.get("draft_group_id")) == g for x in (d["morning"] or {}).get("slates") or []):
        return None, "no morning file with the slate before lock"
    d["sources"] = source_files(src_dir, B)
    return d, None


def nba_night(mirror, B, brr):
    """night_files for an NBA build: {sport, dg, slates (dk_nba_latest.json at lock with the slate), etr {name, text}}."""
    import nba_dk_classic as NC
    import nba_dk_record as NR
    g, day = str(B["draft_group"]), B.get("day")
    start, slate = NR.slate_at_lock(mirror, day, g)
    if not slate:
        return None, "no dk_nba_latest.json with the slate before lock"
    sv = B.get("saved_at")
    t = min(start, dt.datetime.fromisoformat(sv.replace("Z", "+00:00"))) if sv else start
    doc = None
    for _, sha in reversed(mirror.versions("dk_nba_latest.json", t - dt.timedelta(days=2), t)):
        d = mirror.show(sha, "dk_nba_latest.json")
        if any(str(x.get("draft_group_id")) == g for x in (d or {}).get("slates") or []):
            doc = d
            break
    if not doc:
        return None, "no dk_nba_latest.json with the slate before the save"
    if not brr:
        return None, "ETR's file is in battle-royale-research (--brr)"
    fs = [f for f in NC.etr_files(brr, day, g) if added_before(f, sv) or not sv]
    if not fs:
        return None, "no ETR file banked for %s_%s before the save" % (day, g)
    return {"sport": "nba", "dg": g, "at": (t - dt.timedelta(minutes=1)).strftime("%Y-%m-%dT%H:%M:%SZ"), "slates": doc, "etr": {"name": os.path.basename(fs[-1]), "text": open(fs[-1], encoding="utf-8").read()}}, None


def run_nba(mirror, force=False, only=None, builds=None, brr=None):
    """run() for NBA builds: the two NBA arms (fill_shadow_valorder, fill_shadow_projorder), one file per build."""
    os.makedirs(OUT, exist_ok=True)
    done = []
    for bf in sorted(glob.glob(os.path.join(builds or E.BUILDS, "dk_bank_*.json"))):
        B = json.load(open(bf))
        day, g = B.get("day"), str(B.get("draft_group"))
        key = "%s_%s" % (day, g)
        of = os.path.join(OUT, key + ".json")
        if (only and key not in only) or not wanted(B) or (os.path.exists(of) and not force):
            continue
        base = {"at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "date": day, "draft_group": g}
        night, why = nba_night(mirror, B, brr)
        if not night:             # an input not here (no --brr, no ETR file, no slate at lock): informational, not a failure;
            log(dict(base, status="skipped", why=why))      # the scorecard's hand-step RED line names a graded night left without one
            print("  fill shadow %s: skipped (%s)" % (key, why))
            continue
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as t:
            json.dump(night, t)
            nf = t.name
        r = subprocess.run(["node", os.path.join(os.path.dirname(os.path.abspath(__file__)), "dk_fill_shadow.js"), nf, bf],
                           capture_output=True, text=True, timeout=3600)
        os.unlink(nf)
        try:
            o = json.loads(r.stdout) if not r.returncode else None
        except ValueError:
            o = None
        if not o or o.get("err") or not o.get("fill_shadow_valorder") or o.get("fill_shadow_projorder") is None:
            why = (o or {}).get("err") or (r.stderr.strip()[-300:] if r.returncode else "") or "an empty fill"
            log(dict(base, status="failed", why=why))
            print("  fill shadow %s: FAILED %s" % (key, why))
            continue
        pf = B.get("portfolios") or {}
        hand = lambda c: set(((B.get("hand_entries") or {}).get(c) or {}).get("idx") or [])
        same = {cid: sorted(v) == sorted(i for i in pf.get(cid) or [] if i not in hand(cid)) for cid, v in o["fill_shadow_valorder"].items()}
        doc = {"date": day, "draft_group": g, "sport": "nba", "saved_at": B.get("saved_at"), "made_at": base["at"], "bank_n": len(B["pool"]),
               "etr": night["etr"]["name"], "fill_shadow_valorder": o["fill_shadow_valorder"], "fill_shadow_projorder": o["fill_shadow_projorder"],
               # the replay check: per contest, whether the value-order replay is the entered portfolio (hand builds out)
               "replay_same": same, "main_fill": (B.get("pick") or {}).get("mainFill") or "random", "ids": o["ids"],
               "profiles": o.get("profiles"), "contests": o.get("contests"), "entries": o.get("entries"), "msgs": o.get("msgs"),
               "field": o.get("field"), "page_errors": o.get("errors") or []}
        json.dump(doc, open(of, "w"), indent=0)
        n = lambda a: sum(len(v) for v in o[a].values())
        log(dict(base, status="ok", why="nba: replay = entered in %d of %d contests" % (sum(same.values()), len(same))))
        print("  fill shadow %s: value order %d (= entered in %d of %d contests), projection order %d" % (
            key, n("fill_shadow_valorder"), sum(same.values()), len(same), n("fill_shadow_projorder")))
        done.append(key)
    return done


def log(row):
    new = not os.path.exists(LOG)
    with open(LOG, "a", newline="") as f:
        w = csv.DictWriter(f, LOG_COLS)
        if new:
            w.writeheader()
        w.writerow(row)


def run(mirror, force=False, only=None, builds=None, sources=None):
    os.makedirs(OUT, exist_ok=True)
    done = []
    for bf in sorted(glob.glob(os.path.join(builds or E.BUILDS, "dk_bank_*.json"))):
        B = json.load(open(bf))
        day, g = B.get("day"), str(B.get("draft_group"))
        key = "%s_%s" % (day, g)
        if only and key not in only:
            continue
        of = os.path.join(OUT, key + ".json")
        old = json.load(open(of)) if os.path.exists(of) and not force else None
        if not wanted(B) or (old is not None and "fill_shadow_capsoff" in old):
            continue
        base = {"at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "date": day, "draft_group": g}
        night, why = night_files(mirror, B, sources)
        need = [x["source"] for x in (B.get("blend") or {}).get("sources") or []] if (B.get("blend") or {}).get("loaded") else []
        if night and len(night.get("sources") or []) < len(need):
            # without the private source files (nba_daily's CBB morning step, which can't read battle-royale-research): an
            # expected skip, logged "skipped", not a failure; the CBB morning report runs it by hand with --sources (2026-12-11)
            log(dict(base, status="skipped", why="blended private sources (%s); run by hand in the morning report" % "+".join(need)))
            print("  fill shadow: skipped %s (blended private sources; run by hand in the morning report)" % key)
            continue
        if not night:
            log(dict(base, status="pending" if why == "no night record yet" else "failed", why=why))
            print("  fill shadow %s: %s" % (key, why))
            continue
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as t:
            json.dump(night, t)
            nf = t.name
        r = subprocess.run(["node", os.path.join(os.path.dirname(os.path.abspath(__file__)), "dk_fill_shadow.js"), nf, bf],
                           capture_output=True, text=True, timeout=3600)
        os.unlink(nf)
        o = None
        if not r.returncode:
            try:
                o = json.loads(r.stdout)
            except ValueError:
                o = None
        # the CBB freeze (2026-12-16, versions.csv shadow-2026-12-16-freeze-stops): fill_prev / best first / caps off are off, so a
        # new night is saved when fill_shadow_cv (Results 7c) came back; PREVIOUS: all three of those arms required (still so for
        # the caps-off backfill of a stored file below)
        missing = bool(o) and ((not o.get("fill_shadow_cv")) if old is None else (not o.get("fill_prev") or not o.get("fill_shadow_bf") or o.get("fill_shadow_capsoff") is None))
        if not o or o.get("err") or missing:
            why = (o or {}).get("err") or (r.stderr.strip()[-300:] if r.returncode else "") or "an empty fill"
            log(dict(base, status="failed", why=why))
            print("  fill shadow %s: FAILED %s" % (key, why))
            continue
        if old is not None:          # the caps-off backfill: the stored arms stay as they are; the rerun must reproduce them
            same = all(o[a] == old.get(a) and o["ids"].get(a) == (old.get("ids") or {}).get(a) for a in ("fill_prev", "fill_shadow_bf"))
            if not same:
                log(dict(base, status="failed", why="caps off: the rerun's fill_prev / fill_shadow_bf differ from the stored ones"))
                print("  fill shadow %s: caps off FAILED, the stored arms not reproduced" % key)
                continue
            old["fill_shadow_capsoff"] = o["fill_shadow_capsoff"]
            old["ids"]["fill_shadow_capsoff"] = o["ids"]["fill_shadow_capsoff"]
            old.setdefault("msgs", {})["fill_shadow_capsoff"] = (o.get("msgs") or {}).get("fill_shadow_capsoff")
            old["capsoff_made_at"] = base["at"]
            json.dump(old, open(of, "w"), indent=0)
            log(dict(base, status="ok", why="caps off added (%d lineups); fill_prev and fill_shadow_bf reproduced" % sum(len(v) for v in o["fill_shadow_capsoff"].values())))
            print("  fill shadow %s: caps off %d (stored arms reproduced)" % (key, sum(len(v) for v in o["fill_shadow_capsoff"].values())))
            done.append(key)
            continue
        doc = {"date": day, "draft_group": g, "saved_at": B.get("saved_at"), "made_at": base["at"], "bank_n": len(B["pool"]),
               "fill_prev": o.get("fill_prev"), "fill_shadow_bf": o.get("fill_shadow_bf"), "fill_shadow_capsoff": o.get("fill_shadow_capsoff"), "fill_shadow_rand": o.get("fill_shadow_rand"), "fill_shadow_flagrand": o.get("fill_shadow_flagrand"),
               "fill_shadow_valorder": o.get("fill_shadow_valorder"), "fill_rank": (B.get("pick") or {}).get("fillRank") or "value",
               # contest value (2026-12-16, FILL_CV): a build filled by contest value, re-filled by projection order (its PREVIOUS)
               "fill_shadow_projorder": o.get("fill_shadow_projorder"),
               # the reverse (2026-12-16): a build filled by projection order, re-filled by contest value (FILL_CV on), logging only
               "fill_shadow_cv": o.get("fill_shadow_cv"),
               # the small-field rules (2026-12-12): the small group filled without rules (a)-(d), graded against what was entered
               "fill_shadow_small_norules": o.get("fill_shadow_small_norules"), "small_fill": (B.get("pick") or {}).get("smallFill") or "pick", "small": o.get("small"),
               # the flagship rule (2026-12-12): the main PUJ's old fill (the 6/4 split, no rules), and the build's flagship flags
               "fill_shadow_pujsplit": o.get("fill_shadow_pujsplit"), "fill_shadow_mains_norules": o.get("fill_shadow_mains_norules"),
               # the deal (2026-12-16): mains and sharp filled by the previous U rule and cycle
               "fill_shadow_deal_prev": o.get("fill_shadow_deal_prev"), "flagship_flags": (B.get("pick") or {}).get("flagship_flags"),
               "fill_shadow_zs": o.get("fill_shadow_zs"), "fill_shadow_nozs": o.get("fill_shadow_nozs"), "zs_pair": o.get("zs_pair"),
               "main_fill": (B.get("pick") or {}).get("mainFill") or "random", "ids": o["ids"], "profiles": o.get("profiles"), "contests": o.get("contests"),
               "entries": o.get("entries"), "msgs": o.get("msgs"), "blend": o.get("blend"), "sources": [x["name"] for x in night.get("sources") or []], "page_errors": o.get("errors") or [],
               # the cut shadow (2026-12-04): a cash-ranked cut re-cut by board value (the previous ranking), kept bank indexes
               "cut_rank": (B.get("cut") or {}).get("rank") or "board", "cut_shadow_board": o.get("cut_shadow_board"),
               # the keep shadow (2026-12-04): a cash cut above keep_prev re-cut by cash % at keep_prev (1,000, the PREVIOUS keep)
               "cut_shadow_keep": o.get("cut_shadow_keep")}
        json.dump(doc, open(of, "w"), indent=0)
        n = lambda a: sum(len(v) for v in (o.get(a) or {}).values())
        log(dict(base, status="ok", why="", fill_prev=n("fill_prev"), fill_shadow_bf=n("fill_shadow_bf"), blend=int(bool(o.get("blend")))))
        print("  fill shadow %s: contest value %d, fill_prev %d, best first %d, caps off %d" % (key, n("fill_shadow_cv"), n("fill_prev"), n("fill_shadow_bf"), n("fill_shadow_capsoff")))
        done.append(key)
    return done


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--mirror", required=True)
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--builds")
    ap.add_argument("--sources", help="battle-royale-research data/dk/cbb/sources (private): blend the paid files as the page could")
    ap.add_argument("--brr", help="NBA (DK_SPORT=nba): the battle-royale-research checkout, for ETR's banked file")
    a = ap.parse_args(argv)
    if E.NBA:
        return run_nba(E.Mirror(a.mirror), a.force, set(a.only) if a.only else None, a.builds, a.brr)
    run(E.Mirror(a.mirror), a.force, set(a.only) if a.only else None, a.builds, a.sources)


if __name__ == "__main__":
    main()
