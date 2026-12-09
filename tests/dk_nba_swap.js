// NBA late swap A (2026-12-08): live NBA points in dk.html?sport=nba, on a saved past night of public ESPN data
// (tests/nba_swap_fixture: the 2026-12-06 scoreboard, PHX@HOU and LAL@OKC trimmed summaries, a slate of their box-score
// players plus one fictional game ESPN doesn't have). Checks: the NBA endpoints, each row given its game's ESPN event by
// team, the started game with no event named in red, players matched by the box-score name fallback, and the final live
// points against DraftKings' scoring of the box scores.
//   node tests/dk_nba_swap.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "nba_swap_fixture");
const BOX = JSON.parse(fs.readFileSync(path.join(FIX, "box_dk_points.json"), "utf8"));
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "nbaswap-")), { viewport: { width: 1440, height: 1000 } });
  const pg = await ctx.newPage(), errors = [], espn = [];
  await pg.clock.setFixedTime(new Date("2026-12-06T18:00:00Z"));     // the fixture night, before its first tip: its slate is the page's
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/raw\.githubusercontent|api\.github\.com|dk_cbb|cbb_news|gate\.json|own_watch|field_fit|lab\.json|bank_noise|nba_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
  // (Playwright tries the last route first: the fixture routes below win over the 404s above)
  await pg.route(/dk_nba_latest/, r => r.fulfill({ path: path.join(FIX, "dk_nba_slate.json"), contentType: "application/json" }));
  await pg.route(/site\.api\.espn\.com/, r => {
    const u = r.request().url(); espn.push(u);
    const m = /scoreboard\?dates=(\d{8})/.exec(u) || /summary\?event=(\d+)/.exec(u);
    const f = m && path.join(FIX, (u.includes("scoreboard") ? "scoreboard_" : "summary_") + m[1] + ".json");
    return f && fs.existsSync(f) ? r.fulfill({ path: f, contentType: "application/json" }) : r.fulfill({ status: 404, body: "" });
  });
  await pg.goto("file://" + path.join(ROOT, "dk.html") + "?sport=nba");
  await pg.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0, null, { timeout: 30000 });

  const res = await pg.evaluate(async () => {
    const at = Date.parse("2026-12-07T06:00Z");      // after both finals
    const noev = await swapNbaEvents(at);
    const by = {}; rows.forEach(r => { by[r.id] = r; });
    const evs = [...new Set(rows.filter(r => r.event).map(r => r.event))].sort();
    const plays = {}, roster = {};
    for (const ev of evs) { const d = await (await fetch(ESPN_SUMMARY + ev)).json(); plays[ev] = d.plays; roster[ev] = DKSwap.athletes(d); }
    const ls = DKSwap.liveState(by, plays, at, roster);
    // mid-game: LAL@OKC at 01:00Z, the share of its 48 minutes still to play
    const mid = DKSwap.liveState(by, plays, Date.parse("2026-12-07T01:00Z"), roster), lal = rows.find(r => r.game === "LAL@OKC");
    SWAP.noev = noev; SWAP.nolive = ls.nolive;
    return { cbb: CBB_ONLY, summary: ESPN_SUMMARY, noev, evs, byGame: Object.fromEntries(rows.map(r => [r.game, r.event || null])),
             pts: ls.pts, left: ls.left, nolive: ls.nolive, unknown: ls.unknown, midLeft: mid.left[lal.id], html: swapNoLiveHtml() };
  });
  check("NBA mode: the summary endpoint is ESPN's NBA one", !res.cbb && /\/basketball\/nba\/summary\?event=$/.test(res.summary), res.summary);
  check("the scoreboard read for the slate's day (20261206)", espn.some(u => /\/nba\/scoreboard\?dates=20261206$/.test(u)), JSON.stringify(espn));
  check("each DK game gets its ESPN event by team (PHO -> PHX)", res.byGame["PHO@HOU"] === "401937096" && res.byGame["LAL@OKC"] === "401937101" &&
        JSON.stringify(res.evs) === JSON.stringify(["401937096", "401937101"]), JSON.stringify(res.byGame));
  check("a started game with no ESPN event is named in red", JSON.stringify(res.noev) === JSON.stringify(["ZZA@ZZB"]) && res.byGame["ZZA@ZZB"] === null &&
        /class="bad" id="swapNoEvent">no ESPN game found: ZZA@ZZB/.test(res.html), JSON.stringify([res.noev, res.html]));
  check("every player matched by the box-score name fallback (none without a live score)", res.nolive.length === 0 && res.unknown.length === 0, JSON.stringify([res.nolive, res.unknown]));
  const ids = Object.keys(BOX), diff = ids.map(id => [id, (res.pts[id] || 0) - BOX[id]]);
  const exact = diff.filter(d => Math.abs(d[1]) < 1e-9).length, worst = Math.max(...diff.map(d => Math.abs(d[1])));
  check("final live points = DraftKings' scoring of the box score: " + exact + " of " + ids.length + " exact, worst off " + worst,
        exact >= Math.ceil(0.9 * ids.length) && worst <= 2.5, JSON.stringify(diff.filter(d => Math.abs(d[1]) > 1e-9)));
  check("after the finals no share left; mid-game (01:00Z) a share of 48 minutes left", ids.every(id => res.left[id] === 0) && res.midLeft > 0 && res.midLeft < 1,
        JSON.stringify([res.midLeft]));
  // the Games bar (2026-12-09) is CBB only: NBA mode's Swap step has none showing, its content empty
  const gb = await pg.evaluate(() => { showStep("swap"); renderGamesBar(); const b = document.getElementById("gamesBar"); return { hidden: !!b && b.hidden, body: document.getElementById("gamesBody").innerHTML }; });
  check("NBA mode: the Games bar (CBB only) stays hidden and empty on the Swap step", gb.hidden && gb.body === "", JSON.stringify(gb));
  check("no page errors", errors.length === 0, JSON.stringify(errors));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
