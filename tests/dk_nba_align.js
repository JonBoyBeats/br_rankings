// DK CBB vs NBA alignment, batch 1 (2026-12-11; the audit's items 1 and 2). No pick changes: these check which file NBA's
// off-lobby recheck reads and the NBA browser-cache clearing (item 7's labels: tests/dk_puj_topup.js).
//   1. NBA mode: the recheck and Check now read dk_nba_latest.json (never dk_cbb_morning.json), take the slate's new
//      contest list from it, and the note gives the real read hours (not "hourly").
//   2. NBA mode: on load, dknba-etr: / dknba-pool: keys of slates the lobby file no longer lists are cleared; the listed
//      slate's keys and every other key stay.
//   node tests/dk_nba_align.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "nba_swap_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "alignb1-")), { viewport: { width: 1440, height: 1000 } });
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
  // item 2's keys, set before the page loads: a slate no longer listed (999000), the listed one (999001), and others
  await ctx.addInitScript(() => {
    if (sessionStorage.getItem("ab1:init")) return;
    sessionStorage.setItem("ab1:init", "1");
    localStorage.setItem("dknba-etr:999000", "old etr"); localStorage.setItem("dknba-pool:999000", "old pool");
    localStorage.setItem("dknba-etr:999001", "live etr"); localStorage.setItem("dknba-pool:999001", "live pool");
    localStorage.setItem("dkcbb-bank:999000", "bank"); localStorage.setItem("dknba:dgs", JSON.stringify({ "999000": 1 }));
  });
  await pg.goto("file://" + path.join(ROOT, "dk.html") + "?sport=nba");
  await pg.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0, null, { timeout: 30000 });

  // item 2
  const ks = await pg.evaluate(() => ["dknba-etr:999000", "dknba-pool:999000", "dknba-etr:999001", "dknba-pool:999001", "dkcbb-bank:999000", "dknba:dgs"].map(k => localStorage.getItem(k)));
  check("item 2: ETR's file and the field pool of a slate no longer listed are cleared on load", ks[0] === null && ks[1] === null, JSON.stringify(ks));
  check("item 2: the listed slate's ETR file and pool stay", ks[2] === "live etr" && ks[3] === "live pool", JSON.stringify(ks));
  check("item 2: other keys stay (the bank goes only with Clear old slates; dknba:dgs)", ks[4] === "bank" && ks[5] != null, JSON.stringify(ks));
  check("item 2: nbaGoneKeys names only unlisted dknba-etr / dknba-pool keys",
        await pg.evaluate(() => { localStorage.setItem("dknba-pool:5", "x"); localStorage.setItem("dknba-poolx:5", "x"); const g = nbaGoneKeys([{ draft_group_id: 999001 }]); localStorage.removeItem("dknba-pool:5"); localStorage.removeItem("dknba-poolx:5"); return JSON.stringify(g); }) === '["dknba-pool:5"]');

  // item 1
  const m0 = hits.cbbMorning;
  lobbyDoc = JSON.parse(JSON.stringify(slateDoc));
  lobbyDoc.generated_at = "2026-12-06T16:20:00Z";
  lobbyDoc.slates[0].contests = [{ id: 777001, name: "NBA $5 Test Contest", entry_fee: 5, size: 500, max_per_user: 20, payouts: [[1, 1, 500]] }];
  lobbyDoc.slates[0].contests_at = "2026-12-06T16:20:00Z";
  const r1 = await pg.evaluate(async () => {
    ENTRIES = { rows: [["1", "NBA $5 Test Contest", "777001"]] };
    const before = unlistedHtml(slate.contests || []);
    await refreshContests();
    return { file: lobbyFile(), before, at: LOBBY_AT, ids: (slate.contests || []).map(c => String(c.id)), after: unlistedHtml((slate.contests || []).filter(c => c.payouts)) };
  });
  check("item 1: NBA mode's lobby file is dk_nba_latest.json", r1.file === "dk_nba_latest.json", r1.file);
  check("item 1: the note names the real read hours, not hourly", /lobby is read \d+ times a day/.test(r1.before) && !/hourly until lock/.test(r1.before) && /Check now/.test(r1.before), r1.before);
  check("item 1: the recheck read dk_nba_latest.json and never dk_cbb_morning.json", hits.nba >= 2 && hits.cbbMorning === m0 && hits.cbbLatest === 0, JSON.stringify(hits));
  check("item 1: the recheck took the slate's new contest list and the lobby's time", r1.ids.includes("777001") && r1.at === "2026-12-06T16:20:00Z" && r1.after === "", JSON.stringify(r1));

  check("no page errors", !errors.length, errors.join(" | "));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
