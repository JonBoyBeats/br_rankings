// The Live page's NBA-DK tab picks the newest uploaded contest (2026-12-09 bug fix): it stayed on last night's
// contest because the last-viewed one was kept forever.
//   node tests/live_dkbr_newest.js
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const R = path.join(__dirname, ".."), ST = R + "/analysis/cbb/dk/standings/";
const OLD = "198601917", NEW = "198604889";
const txt = id => fs.readFileSync(ST + "contest-standings-" + id + ".csv", "utf8");
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
async function run(seed) {
  const b = await chromium.launch(), pg = await b.newPage();
  const errs = []; pg.on("pageerror", e => errs.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/^https?:/, r => r.fulfill({ body: JSON.stringify({ slates: [], players: {} }), contentType: "application/json" }));
  await pg.addInitScript(s => { if (!sessionStorage.getItem("seeded")) { Object.keys(s).forEach(k => localStorage.setItem(k, s[k])); sessionStorage.setItem("seeded", "1"); } }, seed);
  await pg.goto("file://" + R + "/nba_live.html");
  await pg.waitForTimeout(2500);
  await pg.evaluate(() => { const b = document.querySelector('button[data-sport="nbadk"]'); if (b) b.click(); });
  await pg.waitForTimeout(800);
  const shown = await pg.evaluate(() => state.slate && state.slate.label);
  await b.close();
  return { shown, errs };
}
(async () => {
  const now = Date.now(), day = 864e5;
  const base = { ["dklive:c:" + OLD]: JSON.stringify(txt(OLD)), ["dklive:c:" + NEW]: JSON.stringify(txt(NEW)),
    "dklive:contests": JSON.stringify([{ cid: OLD, file: "contest-standings-" + OLD + ".csv", label: "DK " + OLD, at: now - day },
                                       { cid: NEW, file: "contest-standings-" + NEW + ".csv", label: "DK " + NEW, at: now - 3600e3 }]) };
  // last viewed: yesterday's contest, viewed before today's arrived
  let r = await run(Object.assign({}, base, { "brr:live:slate:nbadk": JSON.stringify("dkbr_" + OLD), "brr:live:slate_at:nbadk": JSON.stringify(now - day + 60e3) }));
  ok(r.shown === "dkbr_" + NEW, "newest contest shown when the kept one is older (" + r.shown + ")");
  ok(!r.errs.length, "no page errors " + r.errs.join("; "));
  process.exit(fails ? 1 : 0);
})();
