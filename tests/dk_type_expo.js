// A type's Max exposure as a count (2026-12-16, the hub; the FILL RULES test's side finding): typeExpoLimit rounds as Auto top-up
// does (DKSim.expoLimit: up at N <= 5, down above), never under 1. Before, it floored at every N: 70% of 2 flagship entries was 1,
// so the two lineups could share no player and the flagship ran short.
//   node tests/dk_type_expo.js [root dir]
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
    const cases = [[70, 1], [70, 2], [70, 3], [70, 5], [70, 6], [70, 10], [75, 60], [10, 2], [100, 4]];
    const mk = n => Array.from({ length: n }, (_, i) => ({ bi: i, ids: ["P1", "X" + i, "Y" + i], room: 1 }));
    const two = typeFillPlan(mk(5), [2], typeU("flagship", [2]), { limit: typeExpoLimit(70, 2), minUnique: 1, deal: typeDeal("flagship") });
    return { lim: cases.map(([x, n]) => typeExpoLimit(x, n)), top: cases.map(([x, n]) => DKSim.expoLimit(x / 100, n)), none: typeExpoLimit(null, 2), two: two.into[0].length };
  });
  check("70% of 1, 2, 3, 5 -> 1, 2, 3, 4 (rounded up at N <= 5; was 0->1, 1, 2, 3)", r.lim.slice(0, 4).join() === "1,2,3,4", r.lim);
  check("above 5 unchanged: 70% of 6 -> 4, of 10 -> 7, 75% of 60 -> 45", r.lim.slice(4, 7).join() === "4,7,45", r.lim);
  check("never under 1: 10% of 2 -> 1; 100% of 4 -> 4", r.lim[7] === 1 && r.lim[8] === 4, r.lim);
  check("matches Auto top-up's DKSim.expoLimit wherever that is 1 or more", r.lim.every((v, i) => v === Math.max(1, r.top[i])), [r.lim, r.top]);
  check("no Max exposure -> no limit", r.none === Infinity, r.none);
  check("2-seat flagship, every lineup shares P1, 70%: both seats fill (was 1)", r.two === 2, r.two);
  check("no page errors", !errors.length, errors.join("; "));
  await b.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
