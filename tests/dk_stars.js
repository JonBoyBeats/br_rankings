// Stars (2026-12-01, the operator; the star and its ★ (n) filter left the page 2026-12-11, Jon's desktop batch item 4):
// no star or filter on the page; stars a slate already holds stay in its marks (state.stars): kept across a reload,
// sent with marks.json, saved in the build (stars: ids). Display only.
//
//   node tests/dk_stars.js [screenshot dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");

const ROOT = path.join(__dirname, ".."), FIX = path.join(__dirname, "dk_fixture"), SHOTS = process.argv[2] || null;
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const wait = ms => new Promise(r => setTimeout(r, ms));

async function routes(pg) {
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
}

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "stars-")),
    { viewport: { width: 1440, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await routes(pg);
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");

  // 2026-12-11 (Jon's desktop batch item 4 / 4b): the star and the ★ (n) filter left the player table (and the game view's
  // own lists left the page); stars a slate already holds stay in its marks, the build and the sync (data unchanged)
  const gone = await pg.evaluate(() => ({ rowStars: document.querySelectorAll("#players .row .starb").length, filter: !!$("starOnly"),
    scanFilter: !!document.querySelector("#scanTable .starflt, #teamPanel .starflt"), rows: document.querySelectorAll("#players .row").length }));
  check("no star on the rows and no ★ filter (2026-12-11)", gone.rows > 0 && gone.rowStars === 0 && !gone.filter && !gone.scanFilter, JSON.stringify(gone));
  const ids = await pg.evaluate(() => rows.filter(r => r.status !== "Out").slice(0, 3).map(r => r.id));
  for (const id of ids) await pg.evaluate(x => { if (!state.stars || !state.stars[x]) starToggle(x); }, id);
  const listed = await pg.evaluate(() => document.querySelectorAll("#players .row").length);
  check("stars held in the marks no longer filter the list", listed === gone.rows, JSON.stringify([listed, gone.rows]));
  // the build carries them; the marks sync sends them
  const bd = await pg.evaluate(() => (BANK = BANK || { lineups: [], tags: [], tagRules: {} }, buildDoc().stars.slice().sort()));
  check("Save build: stars in the build", bd.join() === ids.slice().sort().join(), JSON.stringify(bd));
  const sent = await pg.evaluate(async () => {
    let got = null; window.syncOn = () => true; window.syncPut = (p, t) => { if (/marks\.json$/.test(p)) got = JSON.parse(t); };
    SYNC.marks = null; syncMarks(); await new Promise(r => setTimeout(r, 3400)); return got && got.stars ? Object.keys(got.stars).sort() : null; });
  check("sync: marks.json carries the stars", sent && sent.join() === ids.slice().sort().join(), JSON.stringify(sent));

  // a reload keeps them
  await pg.reload(); await pg.waitForSelector("#players .row"); await wait(300);
  const r2 = await pg.evaluate(() => ({ st: Object.keys(state.stars || {}).sort() }));
  check("after a reload: the stars are kept in the marks", r2.st.join() === ids.slice().sort().join(), JSON.stringify(r2));
  check("no page errors", errors.length === 0, errors.join(" | "));

  await ctx.close();
  passes.forEach(p => console.log("ok   " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
