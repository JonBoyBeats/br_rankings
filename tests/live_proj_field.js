// The Live page's Field column on the DraftKings college slate (2026-12-10): our projected ownership (the mirror's
// dk_cbb_own_shown.json, state.dkProjOwn) in italics until the loaded standings reveal a player's game, then the real
// %Drafted in normal type. Same fixture as tests/live_games_bar.js, at 375px.
//   node tests/live_proj_field.js [dir]     screenshots live_field_<state>.png into dir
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
let fails = 0, shownDoc = null;     // shownDoc: the mirror's dk_cbb_own_shown.json when set, else missing (404)
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 375, height: 800 } }), pg = await ctx.newPage();
  const errs = []; pg.on("pageerror", e => errs.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/br-adp-mirror/, r => {
    const u = r.request().url();
    if (/dk_cbb_morning/.test(u)) return r.fulfill({ path: FIX + "/dk_cbb_morning.json", contentType: "application/json" });
    if (/dk_cbb_own_shown/.test(u)) return shownDoc ? r.fulfill({ body: JSON.stringify(shownDoc), contentType: "application/json" }) : r.fulfill({ status: 404, body: "" });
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
  await pg.click('#sportBtns [data-sport="cbb"]');
  await pg.waitForFunction(() => /Updated/.test(document.getElementById("status").textContent));
  await pg.evaluate(d => { state.dkBuilds["156660"] = d; render(); }, bank);
  const dg = String(sl.draft_group_id), own = {};
  Object.keys(sl.players).forEach((id, i) => { own[id] = Math.round(((i * 7) % 23) * 3.1 * 100) / 100; });
  const read = () => pg.evaluate(() => [...document.querySelectorAll("#list .row")].map(r => { const f = r.querySelector(".fld");
    return { name: r.querySelector(".name").firstChild.textContent, text: f.textContent, proj: f.classList.contains("proj"), style: getComputedStyle(f).fontStyle, title: f.title }; }));
  const byName = {}, dup = {}; Object.keys(sl.players).forEach(id => { const n = sl.players[id].name; if (n in byName) dup[n] = 1; byName[n] = id; });
  const uniq = rows => rows.filter(r => !dup[r.name]);       // the fixture has a few shared names: those rows can't be tied to one id
  const fit = () => pg.evaluate(() => ({ page: document.documentElement.scrollWidth, over: [...document.querySelectorAll("#list .row .fld")].filter(e => e.scrollWidth > e.clientWidth + 1).length }));
  const shot = async n => { if (process.argv[2]) await pg.screenshot({ path: path.join(process.argv[2], "live_field_" + n + ".png") }); };
  // 1. no projections, no standings: as before ("–", normal type), no legend note
  let RR = await read();
  ok(RR.length > 0 && RR.every(r => r.text === "–" && !r.proj && r.style === "normal"), "no file, no standings: Field '–' in normal type, as before (" + RR.length + " rows)");
  ok(!/italic = projected/.test(await pg.$eval("#legend", e => e.textContent)), "no legend note without projections");
  // 2. the mirror file, no standings: every row italic, ours rounded
  shownDoc = { generated_at: "2026-11-16T22:00:00Z", slates: { [sl.day + "_" + dg]: { draft_group: dg, locked: true,
    players: Object.fromEntries(Object.keys(own).map(id => [id, { name: sl.players[id].name, team: sl.players[id].team, own: own[id], own_prev: null }])) } } };
  await pg.evaluate(async () => { state.slates = await loadSlates(); render(); });
  await pg.waitForTimeout(150);
  RR = await read();
  const bad2 = uniq(RR).filter(r => !(r.proj && r.style === "italic" && r.text === Math.round(own[byName[r.name]]) + "%" && /italic = projected/.test(r.title)));
  ok(RR.length > 0 && !bad2.length, "projections, no standings: every Field cell italic = our projected ownership, rounded, hover says 'italic = projected' (" + JSON.stringify(bad2.slice(0, 2)) + ")");
  ok(/Field: italic = projected/.test(await pg.$eval("#legend", e => e.textContent)), "legend: 'Field: italic = projected'");
  ok(/italic = projected/.test(await pg.$eval("#list .head span:nth-child(2)", e => e.title)), "Field header hover mentions 'italic = projected'");
  let F = await fit(); ok(F.page <= 375 && !F.over, "375px, projected: no sideways scroll, no Field value clipped (" + JSON.stringify(F) + ")");
  await shot("proj");
  // 3. standings partly revealed: his game listed (him 37.5%) -> that game's players real, normal type (unlisted 0%); the rest italic proj
  await pg.evaluate(async ([dg, name]) => {
    const stand = "Rank,EntryId,EntryName,TimeRemaining,Points,Lineup,,Player,Roster Position,%Drafted,FPTS\r\n1,111,someone,0,10,G " + name + ",," + name + ",G,37.5%,10\r\n";
    await new Promise(ok => { const q = indexedDB.open("dkswap", 1); q.onupgradeneeded = () => q.result.createObjectStore("files", { keyPath: "slate" });
      q.onsuccess = () => { const tx = q.result.transaction("files", "readwrite"); tx.objectStore("files").put({ slate: String(dg), stand: [{ name: "c.csv", text: stand, contest: "CBB $5 Pull Up Jumper" }], saved: Date.now() }); tx.oncomplete = ok; }; });
    state.dkActual = {}; render(); await new Promise(r => setTimeout(r, 400));
  }, [dg, P.name]);
  RR = await read();
  const inG = r => sl.players[byName[r.name]].game === P.game;
  const bad3 = uniq(RR).filter(r => inG(r) ? !(!r.proj && r.style === "normal" && r.text === (r.name === P.name ? "38%" : "0%") && /drafted in CBB \$5 Pull Up Jumper/.test(r.title))
                                     : !(r.proj && r.style === "italic" && r.text === Math.round(own[byName[r.name]]) + "%"));
  ok(RR.some(inG) && RR.some(r => !inG(r)) && !bad3.length, "standings revealing his game: its players real in normal type (him 38%, unlisted 0%), other games italic projected (" +
     RR.filter(inG).length + " real, " + RR.filter(r => !inG(r)).length + " proj; " + JSON.stringify(bad3.slice(0, 2)) + ")");
  F = await fit(); ok(F.page <= 375 && !F.over, "375px, partly revealed: no sideways scroll, no Field value clipped (" + JSON.stringify(F) + ")");
  await shot("partial");
  // 4. standings, no projections: as before (listed real, everyone else 0%, normal type), no legend note
  shownDoc = null;
  await pg.evaluate(async () => { delete state.dkProjOwn; render(); });
  RR = await read();
  ok(RR.every(r => !r.proj && r.style === "normal" && r.text === (r.name === P.name ? "38%" : "0%")), "standings, no projections: as before (him 38%, the rest 0%, normal type)");
  ok(!/italic = projected/.test(await pg.$eval("#legend", e => e.textContent)), "no legend note once projections are gone");
  ok(!errs.length, "no page errors " + errs.join("; "));
  await b.close();
  process.exit(fails ? 1 : 0);
})();
