// The Live page's Games bar (2026-12-09) on the DraftKings college slate: the DK page's fixture slate (tests/dk_fixture),
// its saved build for your lineups and one made-up live ESPN game (as tests/live_dk.js), at phone width.
//   node tests/live_games_bar.js [screenshot.png]
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const R = path.join(__dirname, ".."), FIX = R + "/tests/dk_fixture";
const morning = JSON.parse(fs.readFileSync(FIX + "/dk_cbb_morning.json")), sl = morning.slates[0];
const bank = JSON.parse(fs.readFileSync(R + "/analysis/cbb/dk/builds/dk_bank_2026-11-16_156660.json"));
const L = []; Object.values(bank.portfolios).forEach(a => a.forEach(k => L.push(bank.pool[k])));
const cnt = {}; L.forEach(l => l.forEach(id => cnt[id] = (cnt[id] || 0) + 1));
const top = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0], P = sl.players[top];
const team = Object.keys(sl.players).filter(id => sl.players[id].team === P.team && sl.players[id].game === P.game);
const proj = team.reduce((a, id) => a + (sl.players[id].status === "Out" ? 0 : sl.players[id].fp_dk || 0), 0);
const meHit = L.filter(l => l.some(id => team.includes(id))).length / L.length, meAvg = L.reduce((a, l) => a + l.filter(id => team.includes(id)).length, 0) / L.length;
// his live game: 22 pts (4-7 3PT), 11 reb, 3 ast, 1 stl, 2 TO -> 44.75 DK; 10:00 left in the 2nd half: 30 of 40 minutes played
const box = { boxscore: { players: [{ team: { abbreviation: "X" }, statistics: [{ keys: ["MIN", "FG", "3PT", "FT", "REB", "AST", "STL", "BLK", "TO", "PTS"],
  athletes: [{ athlete: { id: P.espn, displayName: P.name }, stats: ["30", "8-14", "4-7", "2-2", "11", "3", "1", "0", "2", "22"] }] }] }] } };
const board = { events: [{ id: P.event, date: P.game_start, status: { period: 2, displayClock: "10:00", type: { state: "in", name: "STATUS_IN_PROGRESS" } },
  competitions: [{ competitors: [{ homeAway: "home", team: { abbreviation: "AAA" } }, { homeAway: "away", team: { abbreviation: "BBB" } }] }] }] };
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 375, height: 800 } }), pg = await ctx.newPage();
  const errs = []; pg.on("pageerror", e => errs.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/br-adp-mirror/, r => {
    const u = r.request().url();
    if (/dk_cbb_morning/.test(u)) return r.fulfill({ path: FIX + "/dk_cbb_morning.json", contentType: "application/json" });
    if (/nba_tonight/.test(u)) return r.fulfill({ body: JSON.stringify({ slates: [{ slate_id: "nba1", label: "nba_mon_main", title: "Main Slate", sport: "nba", cutoff: sl.start,
      players: [{ player_id: "p1", appearance_id: "a1", first_name: "Test", last_name: "Guard", team: "LAL", adp: 1.5 }] }] }), contentType: "application/json" });
    return r.fulfill({ body: JSON.stringify({ slates: [], players: {} }), contentType: "application/json" });
  });
  await pg.route(/expo\.json|api\.github\.com/, r => r.fulfill({ status: 404, body: "{}" }));
  await pg.route(/dk_bank_/, r => r.fulfill({ path: R + "/analysis/cbb/dk/builds/dk_bank_2026-11-16_156660.json", contentType: "application/json" }));
  await pg.route(/espn\.com/, r => r.fulfill({ body: JSON.stringify(/summary/.test(r.request().url()) ? box : board), contentType: "application/json" }));
  await pg.clock.setFixedTime(new Date(new Date(sl.start).getTime() + 2 * 3600e3));
  await pg.goto("file://" + R + "/nba_live.html");
  await pg.waitForFunction(() => /Updated/.test(document.getElementById("status").textContent), null, { timeout: 30000 });
  // the NBA slate: no bar
  await pg.click('#sportBtns [data-sport="nba"]');
  ok(await pg.$eval("#gamesBar", e => e.hidden), "NBA slate: no Games bar");
  await pg.click('#sportBtns [data-sport="cbb"]');
  await pg.waitForFunction(() => /Updated/.test(document.getElementById("status").textContent));
  await pg.evaluate(d => { state.dkBuilds["156660"] = d; render(); }, bank);
  ok(await pg.$eval("#gamesBar", e => !e.hidden && !e.open), "DK college slate: the bar is there, closed by default");
  await pg.click("#gamesBar > summary");
  const g = await pg.evaluate(() => {
    const blocks = [...document.querySelectorAll("#gamesBar .gb-g")];
    return { n: blocks.length, first: blocks[0].dataset.game, line: blocks[0].querySelector(".gb-gl").innerText.replace(/\s+/g, " "),
             teams: [...blocks[0].querySelectorAll(".gb-t")].map(t => [...t.children].map(c => c.textContent)),
             foot: document.getElementById("gamesFoot").innerText.replace(/\s+/g, " "), sum: document.getElementById("gamesSum").textContent,
             wide: document.documentElement.scrollWidth };
  });
  const row = g.teams.find(t => t[0] === P.team) || [];
  ok(g.n === new Set(Object.values(sl.players).map(p => p.game)).size, "one block per game (" + g.n + ")");
  ok(g.first === P.game, "the live game with points first (" + g.first + ")");
  ok(/^H2 10:00 45 \/ \d+ pts$/.test(g.line), "game line: clock, points so far / projected (" + g.line + ")");
  ok(row[4] === "45/" + Math.round(proj), "team points: 45 so far / " + Math.round(proj) + " projected, every player (" + row[4] + ")");
  ok(row[5] === (44.75 / (proj * 0.75)).toFixed(2), "pace = points / (projection x 30/40 played) (" + row[5] + " vs " + (44.75 / (proj * 0.75)).toFixed(2) + ")");
  ok(row[1] === Math.round(100 * meHit) + "% " + meAvg.toFixed(2), "Me: share of your lineups with one, and players a lineup (" + row[1] + ")");
  ok(row[2] === "–" && row[3] === "–", "Field and ± blank with no standings loaded");
  // still to tip: your slots in games whose tip is after the clock (none of those has an ESPN line here)
  const now = new Date(sl.start).getTime() + 2 * 3600e3, tip = {};
  Object.values(sl.players).forEach(p => { if (!tip[p.game] || p.game_start < tip[p.game]) tip[p.game] = p.game_start; });
  const late = new Set(Object.keys(tip).filter(k => Date.parse(tip[k]) >= now && k !== P.game)), slots = L.flat();     // his game is live on ESPN
  const N = slots.filter(id => sl.players[id] && late.has(sl.players[id].game)).length;
  const M = new Set(slots.filter(id => sl.players[id] && late.has(sl.players[id].game)).map(id => sl.players[id].game)).size;
  ok(g.foot.startsWith("Still to tip: " + N + " of your player slots (" + Math.round(100 * N / slots.length) + "%) across " + M + " game" + (M === 1 ? "" : "s")) &&
     /Me: 46 lineups \(the saved build\)/.test(g.foot), "footer (" + g.foot + ")");
  ok(g.wide <= 375, "no sideways scroll at 375px (" + g.wide + ")");
  // the field's %Drafted from a contest's standings loaded for late swap (as the Field column)
  const g2 = await pg.evaluate(async ([dg, name, team]) => {
    const stand = "Rank,EntryId,EntryName,TimeRemaining,Points,Lineup,,Player,Roster Position,%Drafted,FPTS\r\n1,111,someone,0,10,G " + name + ",," + name + ",G,37.5%,10\r\n";
    await new Promise(ok => { const q = indexedDB.open("dkswap", 1); q.onupgradeneeded = () => q.result.createObjectStore("files", { keyPath: "slate" });
      q.onsuccess = () => { const tx = q.result.transaction("files", "readwrite"); tx.objectStore("files").put({ slate: String(dg), stand: [{ name: "c.csv", text: stand, contest: "CBB $5 Pull Up Jumper" }], saved: Date.now() }); tx.oncomplete = ok; }; });
    state.dkActual = {}; render(); await new Promise(r => setTimeout(r, 400));
    const t = [...document.querySelectorAll("#gamesBar .gb-t")].find(x => x.children[0].textContent === team);
    return { row: [...t.children].map(c => c.textContent), cls: t.children[3].className, foot: document.getElementById("gamesFoot").innerText };
  }, [String(sl.draft_group_id), P.name, P.team]);
  const d = meAvg - 0.375;
  ok(g2.row[2] === "0.38" && g2.row[3] === (d >= 0 ? "+" : "−") + Math.abs(d).toFixed(2), "Field 0.38 from the standings' 37.5%, ± = Me − Field (" + g2.row.join(" ") + ")");
  ok(g2.cls === (d >= 0.05 ? "gb-up" : d <= -0.05 ? "gb-dn" : ""), "± coloured past 0.05 (" + g2.cls + ")");
  ok(/Field: CBB \$5 Pull Up Jumper %Drafted/.test(g2.foot), "footer names the standings");
  // open stays open after a reload
  await pg.reload();
  await pg.waitForFunction(() => /Updated/.test(document.getElementById("status").textContent), null, { timeout: 30000 });
  ok(await pg.$eval("#gamesBar", e => e.open), "open is kept in this browser after a reload");
  ok(!errs.length, "no page errors " + errs.join("; "));
  if (process.argv[2]) { await pg.evaluate(d => { state.dkBuilds["156660"] = d; render(); }, bank); await pg.screenshot({ path: process.argv[2], fullPage: false }); }
  await b.close();
  process.exit(fails ? 1 : 0);
})();
