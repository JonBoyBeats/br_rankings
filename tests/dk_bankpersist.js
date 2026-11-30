// The bank survives a reload (2026-11-30 fix). From 2026-11-28 the bank's saved tag settings carried projSigma, a
// function, so IndexedDB refused every bank write (DataCloneError) while the cut (no function) saved: a refresh lost the
// bank and dropped the cut with it. Checks, in a persistent browser profile: a bank drawn with Projection noise on is in
// IndexedDB and back after a reload with its cut; a smaller bank from another tab never overwrites a bigger saved one
// (red banner instead), a deliberate Clear does; a bank that can't be packed shows the banner; source files of slates no
// longer listed are pruned; a bank or cut save queues the sync checkpoint (Restore from sync).
//
//   node tests/dk_bankpersist.js
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.join(__dirname, ".."), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }

async function open(ctx) {
  const pg = await ctx.newPage(), errors = []; pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|bank_noise|api\.github/, r => r.fulfill({ status: 404, body: "" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector(".row");
  return { pg, errors };
}
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "bankpersist-")), { viewport: { width: 1280, height: 900 } });
  let { pg, errors } = await open(ctx);
  // a stale source key of a slate not in the doc, and a sync token so saves queue the checkpoint
  await pg.evaluate(() => { localStorage.setItem("dkcbb-src:999999", "[]"); localStorage.setItem("dkcbb-srcprev:999999", "{}"); localStorage.setItem("dkcbb:sync", JSON.stringify({ repo: "x/y", token: "t" })); });
  const r1 = await pg.evaluate(async () => {
    const has = !!drawRules().projSigma;
    const ids = rows.slice(0, 30).map(r => r.id), L = [];
    for (let i = 0; i < 12; i++) L.push({ ids: ids.slice(i, i + 8), slots: ids.slice(i, i + 8) });
    bankAdd(L, "noise idea");
    CUT = { keep: [0, 1, 2], rounds: [], settings: {}, bankN: BANK.lineups.length }; cutSave();
    await new Promise(r => setTimeout(r, 600));
    const got = await idbGet(bankKey());
    return { has, n: BANK.lineups.length, stored: got && got.lineups ? got.lineups.length : 0, fn: JSON.stringify(BANK.tagRules["noise idea"]).indexOf("projSigma") >= 0,
             failed: bankSaveFailed, banner: !$("storeBanner").hidden, timer: !!SYNC.timers.build };
  });
  check("the draw's rules carry Projection noise (the trigger)", r1.has);
  check("bank with noise on: stored in IndexedDB", r1.stored === 12 && !r1.failed, JSON.stringify(r1));
  check("no banner when saved", !r1.banner);
  check("a bank / cut save queues the sync checkpoint", r1.timer);
  await pg.reload(); await pg.waitForSelector(".row"); await wait(500);
  const r2 = await pg.evaluate(() => ({ n: BANK.lineups.length, cut: CUT && CUT.keep ? CUT.keep.length : 0, src: localStorage.getItem("dkcbb-src:999999"), prev: localStorage.getItem("dkcbb-srcprev:999999") }));
  check("after reload: the bank is back", r2.n === 12, JSON.stringify(r2));
  check("after reload: the cut is back", r2.cut === 3, JSON.stringify(r2));
  check("source files of an unlisted slate pruned", r2.src === null && r2.prev === null, JSON.stringify(r2));
  // a second tab with a stale, smaller bank: its save never replaces the bigger stored one
  const t2 = await open(ctx);
  const r3 = await t2.pg.evaluate(async () => {
    const ids = rows.slice(0, 8).map(r => r.id);
    CUT = null; BANK = { lineups: [{ ids, slots: ids }], tags: [["stale"]], tagRules: {}, groups: {} }; bankSaveState();
    await new Promise(r => setTimeout(r, 600));
    const got = await idbGet(bankKey());
    return { stored: got && got.lineups ? got.lineups.length : 0, banner: !$("storeBanner").hidden, txt: $("storeBanner").textContent };
  });
  check("stale smaller bank: not written over the bigger one", r3.stored === 12, JSON.stringify(r3));
  check("stale smaller bank: red banner says so", r3.banner && /bigger bank/.test(r3.txt), r3.txt);
  const r4 = await t2.pg.evaluate(async () => {
    BANK = { lineups: [], tags: [], tagRules: {}, groups: {} }; bankSaveState(true);
    await new Promise(r => setTimeout(r, 600));
    const got = await idbGet(bankKey());
    return { stored: got && got.lineups ? got.lineups.length : -1 };
  });
  check("a deliberate clear (intent) does write", r4.stored === 0, JSON.stringify(r4));
  const r5 = await t2.pg.evaluate(() => {
    BANK = { lineups: [{ ids: ["a"], slots: null }], tags: [null], tagRules: {}, groups: {} }; bankSaveState();
    return { failed: bankSaveFailed, banner: !$("storeBanner").hidden, txt: $("storeBanner").textContent };
  });
  check("a bank that can't be packed: save failed, banner up", r5.failed && r5.banner && /NOT saved/.test(r5.txt), JSON.stringify(r5));
  check("no page errors", !errors.length && !t2.errors.length, errors.concat(t2.errors).join(" | "));
  await ctx.close();
  console.log(passes.map(p => "ok   " + p).concat(fails.map(f => "FAIL " + f)).join("\n"));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
