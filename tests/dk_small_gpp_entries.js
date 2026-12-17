// A GPP under 20 seats with an entry fee of $3+ (2026-12-17, Jon via the hub: the $265 Fadeaway, 6 seats, $50, single entry,
// was missing from the fill). battle-royale-research scripts/dk_cbb.py now fetches its payout table; the page is unchanged and
// lists any contest that has a table. On the CBB fixture slate:
//   the Fadeaway with its table is in the entries table, auto Sharp, and takes an entry (its Build button shows);
//   a $1 5-Player with no table (the lobby read leaves $1-$2 3- and 5-player contests out) is not listed.
//   node tests/dk_small_gpp_entries.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 800))); }

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "smallgpp-")), { viewport: { width: 1440, height: 1000 } });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  pg.on("dialog", d => d.accept());
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  const r = await pg.evaluate(() => {
    const fade = { id: 198916539, name: "CBB $265 Fadeaway [Single Entry]", entry_fee: 50, size: 6, entries: 4, prizes: 265, max_per_user: 1, payouts: [[1, 1, 165], [2, 2, 100]] };
    const five = { id: 198916673, name: "CBB $1 5-Player", entry_fee: 1, size: 5, entries: 4, prizes: 4.5, max_per_user: 1 };
    slate.contests.push(fade, five); renderEntries();
    const row = id => { const i = document.querySelector('#entriesBox input[data-cid="' + id + '"]'); return i && i.closest("tr"); };
    const out = { fade: !!row(fade.id), five: !!row(five.id) };
    out.type = row(fade.id) && row(fade.id).querySelector(".ctype") ? row(fade.id).querySelector(".ctype").textContent : null;
    const i = document.querySelector('#entriesBox input[data-cid="' + fade.id + '"]');
    i.value = 1; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true }));
    renderEntries();
    out.entered = entriesN()[String(fade.id)] || 0;
    out.build = !!(row(fade.id) && row(fade.id).querySelector('button[data-review="' + fade.id + '"]'));
    return out;
  });
  check("the Fadeaway (6 seats, $50, with its table) is in the entries table", r.fade, JSON.stringify(r));
  check("... auto Sharp", /Sharp/.test(r.type || ""), r.type);
  check("... takes an entry and offers Build", r.entered === 1 && r.build, JSON.stringify(r));
  check("a $1 5-Player with no table is not listed", !r.five, JSON.stringify(r));
  check("no page errors", !errors.length, errors.join(" | "));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
