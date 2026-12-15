// ETR files stored before their bank marker (2026-12-15, the hub: the CBB page's line said "4 not backed up", all four
// dknba-etr: copies parsed before the marker existed). On the NBA page (dk.html?sport=nba, the NBA fixture slate), the
// private repo stubbed: storeHouse reads data/dk/nba/sources/etr/ once and records the group's file (the highest _n) as
// bank {path, sha, by: "path"}; the >3-days cleanup then removes the copy; a group with no file there stays counted;
// no token, or the repo erroring: nothing marked. The CBB page (dk.html) doesn't count dknba-etr: at all.
//   node tests/dk_etr_mark.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "nba_swap_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const PRIV = "T/priv", DIR = "data/dk/nba/sources/etr";

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "etrmark-")), { viewport: { width: 1440, height: 1000 } });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/raw\.githubusercontent|dk_cbb|cbb_news|gate\.json|own_watch|field_fit|lab\.json|bank_noise|nba_noise|noise\.json|triangulation|own_va|espn/, r => r.fulfill({ status: 404, body: "" }));
  await pg.route(/dk_nba_latest/, r => r.fulfill({ path: path.join(FIX, "dk_nba_slate.json"), contentType: "application/json" }));
  const files = { "2026-12-04_900101.csv": "s1", "2026-12-04_900101_2.csv": "s2", "2026-12-07_900109.csv": "s9" }, GH = { dirFail: false, dirReads: 0, live: false };
  await pg.route(/api\.github\.com/, async r => {
    const u = new URL(r.request().url()), p = decodeURIComponent(u.pathname), j = (s, o) => r.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(o) });
    if (!GH.live) return j(404, {});
    if (p === "/repos/" + PRIV + "/contents/" + DIR) { GH.dirReads++; return GH.dirFail ? j(500, {}) : j(200, Object.keys(files).map(n => ({ name: n, path: DIR + "/" + n, sha: files[n], type: "file" }))); }
    const m = new RegExp("^/repos/" + PRIV + "/contents/" + DIR + "/(.+)$").exec(p);
    if (m) return files[m[1]] ? j(200, { sha: files[m[1]] }) : j(404, {});
    return j(404, {});
  });
  await pg.goto("file://" + path.join(ROOT, "dk.html") + "?sport=nba");
  await pg.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0 && !HOUSE.busy, null, { timeout: 30000 });
  const old = new Date(Date.now() - 10 * 86400000).toISOString();
  await pg.evaluate(async old => {
    await idbPut("dknba-etr:900101", { at: old, name: "etr.csv", rows: 3, by: { "1": { fp: 10 } } });     // two versions in the repo
    await idbPut("dknba-etr:900102", { at: old, name: "etr.csv", rows: 3, by: { "1": { fp: 11 } } });     // none in the repo
  }, old);
  const line = () => pg.evaluate(async () => { await storeLine(); return { t: $("storeLine").textContent, title: $("storeLine").title }; });
  const get = () => pg.evaluate(async () => ({ a: await bigGet("dknba-etr:900101"), b: await bigGet("dknba-etr:900102") }));

  let l = await line();
  check("before: both ETR copies count as not backed up on the NBA page", / 2 not backed up$/.test(l.t) && /ETR \(900101\)/.test(l.title) && /ETR \(900102\)/.test(l.title), JSON.stringify(l));
  // no token: nothing read, nothing marked
  GH.live = true;
  await pg.evaluate(async () => { localStorage.removeItem("dkcbb:srcbank"); localStorage.removeItem("dkcbb:sync"); await storeHouse(); });
  let g = await get();
  check("no token: the repo isn't read, nothing marked or cleaned", GH.dirReads === 0 && g.a && !g.a.bank && g.b && !g.b.bank, JSON.stringify([GH.dirReads, g]));
  // the repo erroring: nothing marked
  GH.dirFail = true;
  await pg.evaluate(async () => { localStorage.setItem("dkcbb:srcbank", JSON.stringify({ repo: "T/priv", token: "t" })); await storeHouse(); });
  g = await get();
  check("the repo's folder erroring: nothing marked or cleaned", GH.dirReads === 1 && g.a && !g.a.bank && g.b && !g.b.bank, JSON.stringify([GH.dirReads, g]));
  // marked by path (the highest _n), then the old copy cleaned once confirmed; the one with no file stays, counted
  GH.dirFail = false;
  const marked = await pg.evaluate(async () => { await etrRepoMark(); return await bigGet("dknba-etr:900101"); });
  check("marked: the group's file with the highest _n, the repo's sha, by path", marked && JSON.stringify(marked.bank) === JSON.stringify({ path: "data/dk/nba/sources/etr/2026-12-04_900101_2.csv", sha: "s2", by: "path" }), JSON.stringify(marked && marked.bank));
  await pg.evaluate(async () => { await storeHouse(); });
  g = await get(); l = await line();
  check("the marked copy, 10 days past, cleaned once the repo confirms that path and sha", g.a === null, JSON.stringify(g.a));
  check("a copy with no file in the repo: kept, unmarked", g.b && !g.b.bank, JSON.stringify(g.b));
  check("the line: 1 not backed up (the one with no file)", / 1 not backed up$/.test(l.t) && /ETR \(900102\)/.test(l.title) && !/900101/.test(l.title), JSON.stringify(l));
  // the CBB page, same browser storage: the remaining NBA copy isn't on its line
  const cbb = await ctx.newPage();
  cbb.on("pageerror", e => errors.push("cbb: " + e.message));
  await cbb.goto("file://" + path.join(ROOT, "dk.html"));
  await cbb.waitForFunction(() => typeof IDB !== "undefined" && IDB && typeof storeLine === "function", null, { timeout: 30000 });
  const c = await cbb.evaluate(async () => { const n = (await bigAll("dknba-etr:")).length; await storeLine(); return { n, t: $("storeLine").textContent, title: $("storeLine").title }; });
  check("the CBB page: the NBA ETR copy exists but isn't counted", c.n === 1 && !/ETR/.test(c.title) && / 0 not backed up$/.test(c.t), JSON.stringify(c));
  check("no page errors", !errors.length, JSON.stringify(errors));
  await ctx.close();
  passes.forEach(p => console.log("ok   " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed"); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
