// Python grading types = the page's types (2026-12-12, the coordinator: grading must type contests as the page filled them).
// scripts/dk_contest_type.py page_type mirrors dk.html contestTypeAuto; this checks them equal on every contest of the 12-12
// lobbies (157993, 157995: tests/dk_fixture/lobby_1212.json, from the mirror) plus made-up ones: a second, smaller PUJ, a PUJ tied
// with the main one on seats, a PUJ outside the lobby, a $1-$3 fee, and no fee (the previous rule). Then the grading side:
// contest_type's three-way class from the stored rows, the lobby and fee-only, nights before FEE_CLASSES_FROM unchanged on every
// eval.csv row, and contest_types.csv append only, one row per contest_id.
//   node tests/dk_contest_type_parity.js [root dir]
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 1500))); }

const LOBBY = JSON.parse(fs.readFileSync(path.join(FIX, "lobby_1212.json"), "utf8")).slates;
const MADE_UP = {
  "157995": [
    { id: 900000001, name: "CBB $3K Pull Up Jumper [made-up]", size: 300, entry_fee: 15, max_per_user: 5 },      // a second, smaller PUJ: small
    { id: 900000002, name: "CBB $100 PUJ Mini [made-up]", size: 50, entry_fee: 15, max_per_user: 1 },            // smaller still: sharp
    { id: 900000003, name: "CBB $12K Pull-Up Twin [made-up]", size: 941, entry_fee: 15, max_per_user: 28 },      // tied on seats, later: not the main
    { id: 900000004, name: "CBB $40 Two Dollar Thing [made-up]", size: 400, entry_fee: 2, max_per_user: 2 },     // $1-$3: mains
    { id: 900000005, name: "CBB $200 Big Five [no fee, made-up]", size: 47, entry_fee: null, max_per_user: 3 },  // no fee: previous rule
    { id: 900000006, name: "CBB Pull Up Jumper [no fee, made-up]", size: 400, entry_fee: "", max_per_user: 5 }],
  "157993": [{ id: 900000011, name: "CBB $2K Pull Up Jumper [made-up]", size: 200, entry_fee: 15, max_per_user: 5 }]
};
const OUTSIDE = [{ id: 900000021, name: "CBB $50K Pull Up Jumper [not listed]", size: 5000, entry_fee: 15 },       // more seats than any listed PUJ
                 { id: 900000022, name: "CBB $1K Pull Up Jumper [not listed]", size: 100, entry_fee: 15 }];
const SLATES = Object.fromEntries(Object.entries(LOBBY).map(([g, cs]) => [g, cs.concat(MADE_UP[g] || [])]));

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "ctparity-")), { viewport: { width: 1280, height: 900 } });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  const page = await pg.evaluate(([S, O]) => {
    const keep = slate.contests, out = {};
    try {
      Object.keys(S).forEach(g => {
        slate.contests = S[g].map(c => Object.assign({}, c));      // isMainPUJ reads the draft group's lobby here
        out[g] = {}; slate.contests.forEach(c => { out[g][String(c.id)] = contestTypeAuto(c); });
        out[g + ":outside"] = {}; O.forEach(c => { out[g + ":outside"][String(c.id)] = contestTypeAuto(Object.assign({}, c)); });
      });
    } finally { slate.contests = keep; }
    return { types: out, cbb: CBB_ONLY, rule: smallCutRule() };
  }, [SLATES, OUTSIDE]);
  await ctx.close();
  check("the page: college, the fee rule (fee3)", page.cbb && page.rule === "fee3", JSON.stringify([page.cbb, page.rule]));

  const py = JSON.parse(execFileSync("python3", ["-c", `
import json, sys
sys.path.insert(0, ${JSON.stringify(path.join(ROOT, "scripts"))})
import dk_contest_type as CT
S, O = json.loads(sys.stdin.read())
out = {}
for g, cs in S.items():
    out[g] = {str(c["id"]): CT.page_type(c, cs) for c in cs}
    out[g + ":outside"] = {str(c["id"]): CT.page_type(dict(c), cs) for c in O}
print(json.dumps(out))
`], { input: JSON.stringify([SLATES, OUTSIDE]) }).toString());

  for (const g of Object.keys(page.types)) {
    const a = page.types[g], b = py[g] || {}, ks = Object.keys(a), bad = ks.filter(k => a[k] !== b[k]);
    check(`parity ${g}: page_type equals contestTypeAuto on all ${ks.length} contests`, ks.length > 0 && bad.length === 0 && Object.keys(b).length === ks.length,
          bad.slice(0, 10).map(k => k + " page " + a[k] + " py " + b[k]).join("; "));
  }
  const t5 = page.types["157995"], t3 = page.types["157993"];
  check("12-12 157995: the $12K PUJ Flagship, the Slam Jam and the FCP Sharp, the High Five and the Big Five Small, the And-One / QJ / Dime Mains",
        t5["198717085"] === "flagship" && t5["198716902"] === "sharp" && t5["198717089"] === "sharp" && t5["198717091"] === "small" && t5["198717086"] === "small" &&
        ["198717087", "198717088", "198717212"].every(k => t5[k] === "mains"), JSON.stringify(t5).slice(0, 300));
  check("the largest PUJ only: 157993's $4K PUJ (313 seats) Flagship; its $1K (78) and $500 (39) and a made-up $2K (200) PUJ are not",
        t3["198695023"] === "flagship" && ["198719298", "198723124", "900000011"].every(k => t3[k] && t3[k] !== "flagship"),
        JSON.stringify(["198695023", "198719298", "198723124", "900000011"].map(k => t3[k])));
  check("made-up PUJs: a smaller one Small (300 seats) or Sharp (50), one tied on seats not the main, a $2 fee Mains, no fee the previous rule",
        t5["900000001"] === "small" && t5["900000002"] === "sharp" && t5["900000003"] === "small" && t5["900000004"] === "mains" &&
        t5["900000005"] === "sharp" && t5["900000006"] === "flagship", JSON.stringify(["900000001", "900000002", "900000003", "900000004", "900000005", "900000006"].map(k => t5[k])));
  check("a PUJ outside the lobby: the main one when no listed PUJ has as many seats",
        page.types["157995:outside"]["900000021"] === "flagship" && page.types["157995:outside"]["900000022"] !== "flagship", JSON.stringify(page.types["157995:outside"]));

  // the grading side, in Python
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cttypes-"));
  const g = JSON.parse(execFileSync("python3", ["-c", `
import csv, json, os, sys
sys.path.insert(0, ${JSON.stringify(path.join(ROOT, "scripts"))})
import dk_contest_type as CT, dk_eval as E
S = json.loads(sys.stdin.read())
out = {}
# contest_types.csv in a temp dir: append only, one row per contest_id
p = os.path.join(${JSON.stringify(tmp)}, "contest_types.csv")
rows = [CT.type_row(c, S["157995"], "2026-12-12", 157995) for c in S["157995"]]
a1, a2 = CT.append_types(rows[:5], p), CT.append_types(rows, p)
before = open(p).read().splitlines()[:6]
a3 = CT.append_types([dict(rows[0], type="mains", **{"class": "main"})], p)
R = list(csv.DictReader(open(p)))
out["append"] = [a1, a2, a3, len(R), len({r["contest_id"] for r in R}), open(p).read().splitlines()[:6] == before, R[0]["type"]]
# the class: stored, the lobby, fee-only, no fee; the tally
CT._STORED = {r["contest_id"]: r for r in R}
for k in CT.TALLY: CT.TALLY[k].clear()
nm = lambda i: next(c for c in S["157995"] if str(c["id"]) == i)
st = CT.contest_type("x", 1, date="2026-12-12", fee=15, contest_id="900000001")                      # stored: small
lb = CT.contest_type("CBB $3K Pull Up Jumper [made-up]", 300, date="2026-12-12", fee=15, contest_id="nope", lobby=S["157995"])
fo = CT.contest_type("CBB $3K Pull Up Jumper [made-up]", 300, date="2026-12-12", fee=15, contest_id="nope2")   # fee-only: every PUJ flagship
nf = CT.contest_type("CBB $750 High Five [Single Entry]", 178, date="2026-12-12", contest_id="nope3")          # no fee: the 12-07 rule
out["class"] = [st, lb, fo, nf, CT.tally_line()]
# the stored file in the repo: every 157995 row's class is its page_type's
stored = CT.stored_types(reload=True)
out["repo"] = [len([1 for c in S["157995"] if str(c["id"]) in stored]), sum(1 for c in S["157995"] if str(c["id"]) in stored and stored[str(c["id"])]["type"] == CT.page_type(c, S["157995"]))]
# nights before FEE_CLASSES_FROM: the class with fee and contest_id equals the class without, on every eval.csv row
ev = [r for r in E.read(E.EVAL) if r["date"] < CT.FEE_CLASSES_FROM]
num = lambda x: int(float(x or 0))
out["before"] = [len(ev), sum(CT.contest_type(r["contest"], num(r.get("entries")), date=r["date"]) != CT.contest_type(r["contest"], num(r.get("entries")), date=r["date"], fee=r.get("fee"), contest_id=r["contest_id"]) for r in ev)]
print(json.dumps(out))
`], { input: JSON.stringify({ "157995": SLATES["157995"] }) }).toString());
  check("contest_types.csv: append only, one row per contest_id (a re-run adds nothing, a changed row never rewrites)",
        JSON.stringify(g.append) === JSON.stringify([5, SLATES["157995"].length - 5, 0, SLATES["157995"].length, SLATES["157995"].length, true, "sharp"]), JSON.stringify(g.append));
  check("contest_type from 12-12: the stored row, else the lobby (exact), else fee-only (every PUJ flagship), else the 12-07 rule; each tallied",
        JSON.stringify(g.class.slice(0, 4)) === JSON.stringify(["small", "small", "flagship", "main"]) &&
        /1 stored, 1 from the lobby, 1 fee-only \(contest_id nope2\), 1 no fee \(the 12-07 rule\) \(contest_id nope3\)/.test(g.class[4]), JSON.stringify(g.class));
  check("the repo's contest_types.csv: all 157995 lobby contests stored, each the page's type", g.repo[0] === LOBBY["157995"].length && g.repo[1] === g.repo[0], JSON.stringify(g.repo));
  check("nights before 2026-12-12: no eval.csv row changes class with fee and contest_id passed", g.before[0] > 1000 && g.before[1] === 0, JSON.stringify(g.before));
  check("no page errors", !errors.length, errors.join(" | "));
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
