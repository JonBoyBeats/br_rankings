// Stars (2026-12-01, the operator): a yellow star on every player list to shortlist players while reviewing, and a
// ★ (n) filter beside Q (n), the same filter on the game view's lists. Per slate in the marks (state.stars): kept across a
// reload, sent with marks.json, saved in the build (stars: ids). Display only. Screenshots when a directory is given.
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

  check("a star on every row of the Players list", await pg.evaluate(() => {
    const rs = document.querySelectorAll("#players .row"); return rs.length > 0 && Array.from(rs).every(r => r.querySelector(".starb")); }));
  check("the ★ filter sits beside Q, always shown (0 stars)", await pg.evaluate(() => $("starOnly") && $("starOnly").previousElementSibling.id === "qOnly" && !$("starOnly").hidden && $("starOnly").textContent === "★ (0)"));

  const ids = await pg.evaluate(() => Array.from(document.querySelectorAll("#players .row")).filter(r => byId(r.dataset.id).status !== "Out").slice(0, 3).map(r => r.dataset.id));
  for (const id of ids) await pg.click(`#players .row[data-id="${id}"] .starb`);
  const s1 = await pg.evaluate(ids => ({ n: $("starOnly").textContent, st: Object.keys(state.stars).sort(), on: ids.every(id => { const b = document.querySelector('#players .row[data-id="' + id + '"] .starb'); return b.getAttribute("aria-pressed") === "true" && b.textContent === "★" && b.closest(".row").classList.contains("starred"); }) }), ids);
  check("tap: three stars on, filled, row highlighted, counted", s1.on && s1.n === "★ (3)" && s1.st.join() === ids.slice().sort().join(), JSON.stringify(s1));
  await pg.click(`#players .row[data-id="${ids[2]}"] .starb`);
  check("tap again: star off", await pg.evaluate(id => !state.stars[id] && $("starOnly").textContent === "★ (2)", ids[2]));
  await pg.click(`#players .row[data-id="${ids[2]}"] .starb`);

  await pg.click("#starOnly");
  const f1 = await pg.evaluate(() => ({ rows: Array.from(document.querySelectorAll("#players .row")).map(r => r.dataset.id).sort(), p: $("starOnly").getAttribute("aria-pressed") }));
  check("★ filter: only the starred players listed", f1.rows.join() === ids.slice().sort().join() && f1.p === "true", JSON.stringify(f1));
  if (SHOTS) { await pg.evaluate(() => window.scrollTo(0, $("playersSec").offsetTop - 10)); await pg.screenshot({ path: path.join(SHOTS, "stars.png") }); }
  await pg.click("#starOnly");
  check("★ filter off: the whole list back", await pg.evaluate(() => document.querySelectorAll("#players .row").length > 3));

  // the game view: its lists carry the star and the same filter
  const team = await pg.evaluate(id => byId(id).team, ids[0]);
  await pg.evaluate(t => { view.panel = t; view.pside = t; renderPlayers(); renderTeamPanel(); }, team);
  const g0 = await pg.evaluate(() => ({ rows: document.querySelectorAll("#teamPanel .plist .row").length, stars: document.querySelectorAll("#teamPanel .plist .row .starb").length, flt: !!document.querySelector("#teamPanel .starflt") }));
  check("game view: a star on each row, the ★ filter shown", g0.rows > 0 && g0.rows === g0.stars && g0.flt, JSON.stringify(g0));
  await pg.click("#teamPanel .starflt");
  const g1 = await pg.evaluate(() => Array.from(document.querySelectorAll("#teamPanel .plist .row")).map(r => r.dataset.id));
  const want = await pg.evaluate(t => Object.keys(state.stars).filter(id => byId(id).team === t || byId(id).team === oppOf(t)).sort(), team);
  check("game view ★ filter: only its starred players", g1.slice().sort().join() === want.join() && g1.length >= 1, JSON.stringify([g1, want]));
  if (SHOTS) { await pg.evaluate(() => window.scrollTo(0, $("teamPanel").offsetTop - 10)); await pg.screenshot({ path: path.join(SHOTS, "stars_game.png") }); }
  const tgl = ids.find(id => g1.indexOf(id) >= 0);
  await pg.click(`#teamPanel .row[data-id="${tgl}"] .starb`);
  check("game view: a star tapped there turns off everywhere", await pg.evaluate(id => !state.stars[id], tgl));
  await pg.click(`#players .row[data-id="${tgl}"] .starb`).catch(() => {});
  await pg.evaluate(() => { view.starOnly = false; view.panel = null; renderPlayers(); renderTeamPanel(); });
  if (!(await pg.evaluate(id => !!state.stars[id], tgl))) await pg.evaluate(id => starToggle(id), tgl);

  // the build carries them; the marks sync sends them
  const bd = await pg.evaluate(() => (BANK = BANK || { lineups: [], tags: [], tagRules: {} }, buildDoc().stars.slice().sort()));
  check("Save build: stars in the build", bd.join() === ids.slice().sort().join(), JSON.stringify(bd));
  const sent = await pg.evaluate(async () => {
    let got = null; window.syncOn = () => true; window.syncPut = (p, t) => { if (/marks\.json$/.test(p)) got = JSON.parse(t); };
    SYNC.marks = null; syncMarks(); await new Promise(r => setTimeout(r, 3400)); return got && got.stars ? Object.keys(got.stars).sort() : null; });
  check("sync: marks.json carries the stars", sent && sent.join() === ids.slice().sort().join(), JSON.stringify(sent));

  // a reload keeps them
  await pg.reload(); await pg.waitForSelector("#players .row"); await wait(300);
  const r2 = await pg.evaluate(ids => ({ st: Object.keys(state.stars || {}).sort(), n: $("starOnly").textContent, on: ids.every(id => document.querySelector('#players .row[data-id="' + id + '"] .starb').getAttribute("aria-pressed") === "true") }), ids);
  check("after a reload: the stars are kept", r2.st.join() === ids.slice().sort().join() && r2.on && r2.n === "★ (3)", JSON.stringify(r2));
  check("no page errors", errors.length === 0, errors.join(" | "));

  await ctx.close();
  passes.forEach(p => console.log("ok   " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
