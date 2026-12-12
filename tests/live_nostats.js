// The Live page with no ESPN live stats (2026-12-12, the hub: GT@UF mid-game, plays 0 and every box line empty), on the DK
// college fixture slate (as tests/live_games_bar.js): one live game whose summary has plays [] and a box line with no stats.
// Without standings: the game line reads "no live stats from ESPN" (not 0 / N DK pts), its players "–" (not 0, not DNP).
// With a standings file carrying FPTS (IndexedDB dkswap, as the DK page saves it): the players at their FPTS (0 if not
// listed), the game line "N / M DK pts (standings FPTS: ESPN has no live stats)"; no page errors.
//   node tests/live_nostats.js
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const R = path.join(__dirname, ".."), FIX = R + "/tests/dk_fixture";
const morning = JSON.parse(fs.readFileSync(FIX + "/dk_cbb_morning.json")), sl = morning.slates[0];
const bank = JSON.parse(fs.readFileSync(R + "/analysis/cbb/dk/builds/dk_bank_2026-11-16_156660.json"));
const P = Object.values(sl.players).filter(p => p.event && p.espn).sort((a, b) => (b.fp_dk || 0) - (a.fp_dk || 0))[0];
const mates = Object.values(sl.players).filter(p => p.event === P.event);
const summ = { plays: [], boxscore: { players: [{ team: { abbreviation: "X" }, statistics: [{ keys: [], athletes: [{ athlete: { id: P.espn, displayName: P.name }, stats: [] }] }] }] } };
const board = { events: [{ id: P.event, date: P.game_start, status: { period: 2, displayClock: "18:17", type: { state: "in", name: "STATUS_IN_PROGRESS" } },
  competitions: [{ competitors: [{ homeAway: "home", team: { abbreviation: "AAA" } }, { homeAway: "away", team: { abbreviation: "BBB" } }] }] }] };
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 1200, height: 900 } }), pg = await ctx.newPage();
  const errs = []; pg.on("pageerror", e => errs.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/br-adp-mirror/, r => {
    const u = r.request().url();
    if (/dk_cbb_morning/.test(u)) return r.fulfill({ path: FIX + "/dk_cbb_morning.json", contentType: "application/json" });
    if (/dk_cbb_own_shown/.test(u)) return r.fulfill({ status: 404, body: "" });
    if (/nba_tonight/.test(u)) return r.fulfill({ body: JSON.stringify({ slates: [] }), contentType: "application/json" });
    return r.fulfill({ body: JSON.stringify({ slates: [], players: {} }), contentType: "application/json" });
  });
  await pg.route(/expo\.json|api\.github\.com/, r => r.fulfill({ status: 404, body: "{}" }));
  await pg.route(/dk_bank_/, r => r.fulfill({ path: R + "/analysis/cbb/dk/builds/dk_bank_2026-11-16_156660.json", contentType: "application/json" }));
  await pg.route(/espn\.com/, r => r.fulfill({ body: JSON.stringify(/summary/.test(r.request().url()) ? summ : board), contentType: "application/json" }));
  await pg.clock.setFixedTime(new Date(new Date(sl.start).getTime() + 2 * 3600e3));
  await pg.goto("file://" + R + "/nba_live.html");
  await pg.waitForFunction(() => /Updated/.test(document.getElementById("status").textContent), null, { timeout: 30000 });
  if (await pg.$('#sportBtns [data-sport="cbb"]')) await pg.click('#sportBtns [data-sport="cbb"]');
  await pg.waitForFunction(() => /Updated/.test(document.getElementById("status").textContent));
  await pg.evaluate(d => { state.dkBuilds["156660"] = d; render(); }, bank);
  if (!(await pg.$eval("#gamesBar", e => e.open))) await pg.click("#gamesBar > summary");
  const look = () => pg.evaluate(([game, names]) => {
    const blk = [...document.querySelectorAll("#gamesBar .gb-g")].find(x => x.dataset.game === game);
    const fp = {}; [...document.querySelectorAll("#list .row, #list > div")].forEach(el => { const t = el.textContent, f = el.querySelector(".fp");
      names.forEach(n => { if (f && t.indexOf(n) >= 0 && !(n in fp)) fp[n] = f.textContent; }); });
    return { line: blk ? blk.querySelector(".gb-gl").innerText.replace(/\s+/g, " ") : null, cls: blk ? blk.querySelector(".gb-gl > span:last-child").className : "", fp,
             nostats: state.nostats[Object.keys(state.nostats)[0]] };
  }, [P.game, mates.map(p => p.name)]);
  const a = await look();
  ok(a.nostats === true, "the summary with plays [] and an empty box line marks the game no-stats");
  ok(/no live stats from ESPN$/.test(a.line || "") && /gb-dn/.test(a.cls), "no standings: the game line reads 'no live stats from ESPN' in red, not 0 / N DK pts (" + a.line + ")");
  ok(Object.keys(a.fp).length >= 3 && Object.values(a.fp).every(v => v === "–"), "no standings: its players read '–' (not 0, not DNP) " + JSON.stringify(a.fp));
  // a standings file with FPTS for the game's top player and one more, the rest not listed
  const f1 = 31.5, f2 = 7.25, m2 = mates.find(p => p.name !== P.name);
  const stand = ["Rank,EntryId,EntryName,TimeRemaining,Points,Lineup,,Player,Roster Position,%Drafted,FPTS",
    '1,90000001,user1 (1/1),0,0,"G LOCKED G LOCKED G LOCKED F LOCKED F LOCKED F LOCKED UTIL LOCKED UTIL LOCKED",,"' + P.name + '",G,40.00%,' + f1,
    '2,90000002,user2 (1/1),0,0,"G LOCKED G LOCKED G LOCKED F LOCKED F LOCKED F LOCKED UTIL LOCKED UTIL LOCKED",,"' + m2.name + '",F,10.00%,' + f2].join("\n") + "\n";
  await pg.evaluate(async ([dg, stand]) => {
    await new Promise(ok => { const q = indexedDB.open("dkswap", 1); q.onupgradeneeded = () => q.result.createObjectStore("files", { keyPath: "slate" });
      q.onsuccess = () => { const tx = q.result.transaction("files", "readwrite"); tx.objectStore("files").put({ slate: String(dg), stand: [{ name: "c.csv", text: stand, contest: "CBB $5 Pull Up Jumper" }], saved: Date.now() }); tx.oncomplete = ok; }; });
    state.dkActual = {}; render(); await new Promise(r => setTimeout(r, 400));
  }, [String(sl.draft_group_id), stand]);
  const c = await look();
  ok(c.fp[P.name] === f1.toFixed(1) && c.fp[m2.name] === f2.toFixed(1) && mates.filter(p => p.name !== P.name && p.name !== m2.name && p.name in c.fp).every(p => c.fp[p.name] === "0.0"),
     "with standings: the players at their FPTS, the unlisted at 0 " + JSON.stringify(c.fp));
  ok(new RegExp("^.*" + Math.round(f1 + f2) + " / \\d+ DK pts \\(standings FPTS: ESPN has no live stats\\)$").test(c.line || ""), "with standings: the game line sums the FPTS and says so (" + c.line + ")");
  ok(!errs.length, "no page errors " + errs.join("; "));
  await b.close();
  process.exit(fails ? 1 : 0);
})();
