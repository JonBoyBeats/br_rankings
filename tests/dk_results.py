"""The CBB Results data (scripts/dk_results.py): python3 tests/dk_results.py

results.json in the shared shape (results_schema.md), nothing private in it (no username, no entry id, no paid
source's per-player number), the decisions list, and scorecard.md rendered from the same document."""
import json, os, re, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import dk_eval as E  # noqa: E402
import dk_results as R  # noqa: E402

ok = bad = 0


def check(name, cond, info=""):
    global ok, bad
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not info else "  " + str(info)))
    ok += bool(cond)
    bad += not cond


path = R.RESULTS
check("results.json exists", os.path.exists(path))
doc = json.load(open(path))
text = open(path).read()

# 1. shape
for k in ("meta", "decisions", "money", "finishes", "tracker", "research"):
    check("top-level " + k, k in doc)
check("meta fields", all(k in doc["meta"] for k in ("sport", "title", "generated", "through", "nights")))
check("money totals fields", all(k in doc["money"]["totals"] for k in ("entries", "fees", "won", "net", "roi")))
check("money series: date / fees / won / net_cum", all(set(("date", "fees", "won", "net_cum")) <= set(r) for r in doc["money"]["series"]))
check("money series cumulative", abs(doc["money"]["series"][-1]["net_cum"] - doc["money"]["totals"]["net"]) < 0.05 if doc["money"]["series"] else True)
for g in ("by_type", "by_fee", "by_week"):
    check("money %s GROUP labels" % g, all("label" in x and "net" in x for x in doc["money"][g]))
check("by_week labelled by Monday", all(__import__("datetime").date.fromisoformat(x["label"]).weekday() == 0 for x in doc["money"]["by_week"]))
check("by_type qualifier noted PAUSED", any(x["label"] == "qualifier" and "PAUSED" in (x.get("note") or "") for x in doc["money"]["by_type"]) or
      not any(x["label"] == "qualifier" for x in doc["money"]["by_type"]))
s = doc["finishes"]["season"]
check("finishes season rates are fractions", all(0 <= (s[k] or 0) <= 1 for k in ("top1", "top10", "cash", "exp_top1", "exp_top10", "exp_cash")))
check("finishes nights have teams", all("teams" in n and "date" in n for n in doc["finishes"]["nights"]))
STAT = {"AWAITING OPERATOR", "ADOPTED-monitoring", "FORWARD TEST", "SHADOW", "PARKED", "CLOSED"}
arms = doc["tracker"]["arms"] + doc["tracker"]["shadows"] + doc["decisions"]
check("every ARM has id / title / status in the schema's set", all(a.get("id") and a.get("title") and a.get("status") in STAT for a in arms),
      [a.get("status") for a in arms if a.get("status") not in STAT][:3])

# 2. decisions: every review listed once, the qualifier PAUSED
ids = [a["id"] for a in doc["decisions"] + doc["tracker"]["arms"]]
for k in ("blend", "own_va", "green_core", "fill_main", "bank", "pair_rerun", "value_own", "qualifier"):
    check("review listed: " + k, ids.count(k) == 1, ids)
q = [a for a in doc["tracker"]["arms"] + doc["decisions"] if a["id"] == "qualifier"]
check("qualifier arm PARKED / PAUSED", q and q[0]["status"] == "PARKED" and "PAUSED" in (q[0].get("chip") or ""))
check("DUE items are AWAITING OPERATOR", all(a["status"] == "AWAITING OPERATOR" for a in doc["decisions"]))

# 3. privacy
check("no username", E.USER not in text.lower())
check("no entry id (10-digit 5xxxxxxxxx)", not re.search(r"\b5\d{9}\b", text))
check("no email", not re.search(r"[\w.]+@[\w-]+\.\w+", text))
check("no raw source columns", not any(w in text for w in ("FPTs", "TTL Min", "FTP/MIN")))


def keys(o, out):
    if isinstance(o, dict):
        for k, v in o.items():
            out.add(k)
            keys(v, out)
    elif isinstance(o, list):
        for v in o:
            keys(v, out)
    return out
ks = keys(doc, set())
check("no per-player source keys", not ks & {"src_fp", "src_min", "gj_fp", "rw_fp", "gj_min", "rw_min", "blend_fp", "per_player"}, ks & {"src_fp", "src_min", "gj_fp", "rw_fp"})

# 4. the md rendered from the document
md = "\n".join(R.render_md(doc)) + "\n"
check("scorecard.md is rendered from results.json", md == open(E.os.path.join(E.DK, "scorecard.md")).read())
check("md keeps the arm table", "| Arm | Headline |" in md and "Same-night-pair check" in md)

print("%d passed, %d failed" % (ok, bad))
sys.exit(1 if bad else 0)
