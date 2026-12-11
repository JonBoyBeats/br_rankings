// The PUJ seat labels (2026-12-11, alignment batch 1 item 7, a label fix; no pick changes), on the NBA fixture slate (the
// functions are the same in both sports): an Auto top-up seat in a split contest is tagged "topup" (the contest line says
// "Auto top-up"); a Quick lineup hand build stays "hand"; the tags survive the build round trip (pujPick -> pujFromBuild).
//   node tests/dk_puj_topup.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "nba_swap_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "pujtopup-")), { viewport: { width: 1440, height: 1000 } });
  const pg = await ctx.newPage(), errors = [], hits = { nba: 0, cbbMorning: 0, cbbLatest: 0 };
  await pg.clock.setFixedTime(new Date("2026-12-06T18:00:00Z"));
  pg.on("pageerror", e => errors.push(e.message));
  const slateDoc = JSON.parse(fs.readFileSync(path.join(FIX, "dk_nba_slate.json"), "utf8"));
  let lobbyDoc = slateDoc;
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/raw\.githubusercontent|api\.github\.com|cbb_news|gate\.json|own_watch|field_fit|lab\.json|bank_noise|noise\.json|triangulation|own_va|espn/, r => r.fulfill({ status: 404, body: "" }));
  await pg.route(/dk_cbb_morning/, r => { hits.cbbMorning++; r.fulfill({ status: 404, body: "" }); });
  await pg.route(/dk_cbb_latest/, r => { hits.cbbLatest++; r.fulfill({ status: 404, body: "" }); });
  await pg.route(/dk_nba_latest/, r => { hits.nba++; r.fulfill({ body: JSON.stringify(lobbyDoc), contentType: "application/json" }); });
  await pg.goto("file://" + path.join(ROOT, "dk.html") + "?sport=nba");
  await pg.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0, null, { timeout: 30000 });

  // item 7 (the page's labels; the same functions in both sports)
  const r7 = await pg.evaluate(() => {
    const ids = rows.slice(0, 8).map(r => r.id);
    BANK = { lineups: [0, 1, 2, 3, 4].map(() => ({ ids: ids, slots: ids })), tags: [["AP2 base"], ["AP2 base"], ["AP2 bust"], [QB_TAG], ["AP2 base"]], tagRules: {}, groups: {} };
    PF = { c1: [0, 1, 3] };
    PUJ_SRC = { c1: { kind: "puj", rest: "flagship", src: { 0: "flagship", 1: "andone" }, rank: { 0: 1, 1: 1 }, got_andone: 1, got_flagship: 1, n: 4 } };
    const seats = [2]; renderEntries = function () {};      // the contest table is not under test here
    nbContests = function () { return [{ c: { id: "c1", name: "NBA $6K Pull Up Jumper" }, n: 4 }]; };
    strandFor = function () { return { best: seats.length ? { bi: seats.shift(), over: [] } : null }; };
    const note = autoTopUp();
    const tags = pujTags("c1", PF.c1), html = pujSplitHtml("c1");
    const pick = pujPick().puj_src.c1, back = pujFromBuild({ pick: { puj_src: { c1: pick } } }, PF).c1;
    return { note, tags, html, pickTags: pick.tags, backSrc: back.src, ranks: pujRanks("c1", PF.c1) };
  });
  check("item 7: an Auto top-up seat reads topup; a Quick lineup hand build stays hand", JSON.stringify(r7.tags) === '["flagship","andone","hand","topup"]', JSON.stringify(r7));
  check("item 7: the contest line counts it apart (1 Auto top-up, 1 by hand)", /1 Auto top-up/.test(r7.html) && /1 by hand/.test(r7.html), r7.html);
  check("item 7: the build's tags carry topup and a reload keeps it (pujFromBuild)", JSON.stringify(r7.pickTags) === JSON.stringify(r7.tags) && r7.backSrc[2] === "topup" && r7.backSrc[3] === undefined, JSON.stringify(r7));
  check("item 7: a topup seat has no source rank", JSON.stringify(r7.ranks) === "[1,1,null,null]", JSON.stringify(r7.ranks));
  check("no page errors", !errors.length, errors.join(" | "));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
