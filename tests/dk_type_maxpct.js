// A hand Max% in the per-type fill (2026-12-16, the hub; the CUT test's side finding): typeCapCount turns a player's Max% into
// a count of the type's N entries, never below 1 while Max% > 0, and Max% 0 still excludes him. On live (cca29b4) a 1-seat
// Sharp type floored every Max% under 100 to 0, so a pool whose lineups all held a capped player left the seat empty.
//   node tests/dk_type_maxpct.js [root dir]
const { chromium } = require("playwright");
const path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }

(async () => {
  const b = await chromium.launch(), pg = await b.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va|contest_library/, r => r.fulfill({ status: 404, body: "" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  const r = await pg.evaluate(() => {
    const c = (v, N) => typeCapCount(v, N);
    const mk = (n, pre) => Array.from({ length: n }, (_, i) => ({ bi: i, ids: (pre || []).concat(["X" + i, "Y" + i]), room: 1 }));
    const plan = (cands, sizes, caps) => typeFillPlan(cands, sizes, typeU("sharp", sizes), { limit: typeExpoLimit(null, sizes.reduce((a, b) => a + b, 0)),
      minUnique: 1, deal: typeDeal("sharp"), capOf: id => c(caps[id], sizes.reduce((a, b) => a + b, 0)) });
    return {
      topup: [DKSim.expoLimit(0.5, 1), DKSim.expoLimit(0.99, 1), DKSim.expoLimit(0.5, 3)],
      counts: [c("50", 1), c("99", 1), c("5", 10), c("0", 1), c("0", 10), c("", 1), c(undefined, 1), c("50", 10), c("75", 8), c("100", 1)],
      one50: plan(mk(5, ["P1"]), [1], { P1: "50" }).into[0].length,
      one0: plan(mk(5, ["P1"]), [1], { P1: "0" }).into[0].length,
      one0mixed: plan(mk(5, ["P1"]).concat(mk(3).map((x, i) => Object.assign(x, { bi: 10 + i }))), [1], { P1: "0" }).into[0].map(bi => bi),
      ten50: (() => { const p = plan(mk(30, ["P1"]).concat(mk(30).map((x, i) => Object.assign(x, { bi: 100 + i }))), [5, 5], { P1: "50" });
        return p.into.flat().filter(bi => bi < 100).length; })(),
    };
  });
  check("Max% 50 / 99 at N=1 -> 1 (was 0)", r.counts[0] === 1 && r.counts[1] === 1, r.counts);
  check("Max% 5 at N=10 -> 1 (was 0)", r.counts[2] === 1, r.counts);
  check("Max% 0 -> 0 (excluded) at N=1 and N=10", r.counts[3] === 0 && r.counts[4] === 0, r.counts);
  check("no Max% -> no cap", r.counts[5] === Infinity && r.counts[6] === Infinity, r.counts);
  check("unchanged above 1: 50% of 10 -> 5, 75% of 8 -> 6, 100% of 1 -> 1", r.counts[7] === 5 && r.counts[8] === 6 && r.counts[9] === 1, r.counts);
  check("1-seat Sharp, every lineup holds a 50% player: the seat fills (was empty)", r.one50 === 1, r.one50);
  check("1-seat Sharp, every lineup holds a 0% player: still empty", r.one0 === 0, r.one0);
  check("1-seat Sharp, a 0% player: filled from the lineups without him", r.one0mixed.length === 1 && r.one0mixed[0] >= 10, r.one0mixed);
  check("2 contests x 5: a 50% player in at most 5 of 10", r.ten50 <= 5 && r.ten50 > 0, r.ten50);
  check("Auto top-up's cap (strandFor: DKSim.expoLimit, rounds up at N <= 5): 50% / 99% of 1 -> 1, 50% of 3 -> 2", r.topup.join() === "1,1,2", r.topup);
  check("no page errors", !errors.length, errors.join("; "));
  await b.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
