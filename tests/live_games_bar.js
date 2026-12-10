// The Live page's Games bar (2026-12-09) on the DraftKings college slate: the DK page's fixture slate (tests/dk_fixture),
// its saved build for your lineups and one made-up live ESPN game (as tests/live_dk.js), at phone width.
//   node tests/live_games_bar.js [screenshot.png]      LIVE_GB_SHOTS=<dir>: the bar in each Fld mode, live_<mode>.png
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
             head: [...document.querySelectorAll("#gamesBar .gb-h > span")].map(x => x.textContent), modes: blocks.map(b => (b.querySelector(".gb-md") || {}).textContent || ""),
             foot: document.getElementById("gamesFoot").innerText.replace(/\s+/g, " "), footTitle: document.getElementById("gamesFoot").title, sum: document.getElementById("gamesSum").textContent,
             wide: document.documentElement.scrollWidth };
  });
  const row = g.teams.find(t => t[0] === P.team) || [];
  ok(g.n === new Set(Object.values(sl.players).map(p => p.game)).size, "one block per game (" + g.n + ")");
  ok(g.first === P.game, "the live game with points first (" + g.first + ")");
  ok(/^H2 10:00 45 \/ \d+ DK pts$/.test(g.line), "game line: clock, points so far / projected, labelled DK pts; no Fld label with no Fld (" + g.line + ")");
  // no standings and no projected ownership published: Fld and ± blank for every team, so both columns are hidden
  ok(JSON.stringify(g.head) === JSON.stringify(["Team", "% lineups", "per lu", "DK pts", "Pace"]) && g.teams.every(t => t.length === 5) && g.modes.every(m => m === ""),
     "blank columns hidden: no standings, no projected ownership -> Fld and ± gone, header Team, % lineups, per lu, DK pts, Pace (" + g.head.join(" | ") + ")");
  ok(row[3] === "45/" + Math.round(proj), "team points: 45 so far / " + Math.round(proj) + " projected, every player (" + row[3] + ")");
  ok(row[4] === (44.75 / (proj * 0.75)).toFixed(2), "pace = points / (projection x 30/40 played) (" + row[4] + " vs " + (44.75 / (proj * 0.75)).toFixed(2) + ")");
  ok(row[1] === Math.round(100 * meHit) + "%" && row[2] === meAvg.toFixed(2), "Me split: % lineups (share of your lineups with one) and per lu (players a lineup) (" + row[1] + ", " + row[2] + ")");
  // still to tip: your slots in games whose tip is after the clock (none of those has an ESPN line here)
  const now = new Date(sl.start).getTime() + 2 * 3600e3, tip = {};
  Object.values(sl.players).forEach(p => { if (!tip[p.game] || p.game_start < tip[p.game]) tip[p.game] = p.game_start; });
  const late = new Set(Object.keys(tip).filter(k => Date.parse(tip[k]) >= now && k !== P.game)), slots = L.flat();     // his game is live on ESPN
  const N = slots.filter(id => sl.players[id] && late.has(sl.players[id].game)).length;
  const M = new Set(slots.filter(id => sl.players[id] && late.has(sl.players[id].game)).map(id => sl.players[id].game)).size;
  const nextTip = Object.keys(tip).filter(k => late.has(k)).map(k => tip[k]).sort()[0];
  const wantF = N + " slots (" + Math.round(100 * N / slots.length) + "%) to tip" + (nextTip ? " · next " + new Date(nextTip).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }) + " PT" : "");
  ok(g.foot === wantF && M >= 1, "footer, one line: '" + wantF + "' (" + g.foot + ")");
  ok(/^As of .+ PT · Me: 46 lineups \(the saved build\) · Fld: no contest standings loaded/.test(g.footTitle), "footer hover: the as-of time and the sources (" + g.footTitle + ")");
  ok(g.wide <= 375, "no sideways scroll at 375px (" + g.wide + ")");
  ok(await pg.evaluate(() => state.dkProjOwn === undefined), "no dk_cbb_own_shown.json on the mirror: nothing filled, Fld real-only");
  // the field's %Drafted from a contest's standings loaded for late swap (as the Field column)
  const g2 = await pg.evaluate(async ([dg, name, team]) => {
    const stand = "Rank,EntryId,EntryName,TimeRemaining,Points,Lineup,,Player,Roster Position,%Drafted,FPTS\r\n1,111,someone,0,10,G " + name + ",," + name + ",G,37.5%,10\r\n";
    await new Promise(ok => { const q = indexedDB.open("dkswap", 1); q.onupgradeneeded = () => q.result.createObjectStore("files", { keyPath: "slate" });
      q.onsuccess = () => { const tx = q.result.transaction("files", "readwrite"); tx.objectStore("files").put({ slate: String(dg), stand: [{ name: "c.csv", text: stand, contest: "CBB $5 Pull Up Jumper" }], saved: Date.now() }); tx.oncomplete = ok; }; });
    state.dkActual = {}; render(); await new Promise(r => setTimeout(r, 400));
    const t = [...document.querySelectorAll("#gamesBar .gb-t")].find(x => x.children[0].textContent === team);
    const blocks = [...document.querySelectorAll("#gamesBar .gb-g")];
    return { row: [...t.children].map(c => c.textContent), cls: t.children[4].className, foot: document.getElementById("gamesFoot").title,
             head: [...document.querySelectorAll("#gamesBar .gb-h > span")].map(x => x.textContent),
             modes: Object.fromEntries(blocks.map(b => [b.dataset.game, (b.querySelector(".gb-md") || {}).textContent || ""])),
             line: blocks.find(b => b.querySelector(".gb-t") && [...b.querySelectorAll(".gb-t")].some(x => x.children[0].textContent === team)).querySelector(".gb-gl").innerText.replace(/\s+/g, " ") };
  }, [String(sl.draft_group_id), P.name, P.team]);
  const d = meAvg - 0.375;
  ok(g2.row[3] === "0.38" && g2.row[4] === (d >= 0 ? "+" : "−") + Math.abs(d).toFixed(2), "Fld real 0.38 from the standings' 37.5%, ± = per lu − Fld (" + g2.row.join(" ") + ")");
  ok(g2.cls === (d >= 0.05 ? "gb-up" : d <= -0.05 ? "gb-dn" : ""), "± coloured past 0.05 (" + g2.cls + ")");
  ok(JSON.stringify(g2.head) === JSON.stringify(["Team", "% lineups", "per lu", "Fld", "±", "DK pts", "Pace"]), "with Fld somewhere, Fld and ± come back (" + g2.head.join(" | ") + ")");
  ok(g2.modes[P.game] === "fld real" && / fld real 45 \/ \d+ DK pts$/.test(g2.line) && Object.keys(g2.modes).filter(k => k !== P.game).every(k => g2.modes[k] === ""),
     "Fld real labelled on the revealed game's line; games the standings don't reveal stay blank (no projected ownership tonight) (" + g2.line + ")");
  ok(/Fld: CBB \$5 Pull Up Jumper %Drafted/.test(g2.foot), "footer hover names the standings");
  // the mirror file (battle-royale-research dk_own_shown.py): its players' own fills state.dkProjOwn[dg] at the slate load
  const dgS = String(sl.draft_group_id), sOwn = {};
  Object.keys(sl.players).forEach((id, i) => { sOwn[id] = Math.round(((i * 7) % 23) * 0.9 * 100) / 100; });
  shownDoc = { generated_at: "2026-11-16T22:00:00Z", slates: { ["2026-11-15_999"]: { draft_group: "999", players: { [Object.keys(sl.players)[0]]: { name: "x", team: "y", own: 99 } } } } };
  const g4a = await pg.evaluate(async () => { state.slates = await loadSlates(); render(); return state.dkProjOwn === undefined; });
  ok(g4a, "a file with no entry for tonight's dg leaves Fld real-only");
  shownDoc = { generated_at: "2026-11-16T22:00:00Z", slates: { [sl.day + "_" + dgS]: { draft_group: dgS, model: "VA", version: "own-2026-12-10-va-stack",
    players: Object.fromEntries(Object.keys(sOwn).map(id => [id, { name: sl.players[id].name, team: sl.players[id].team, own: sOwn[id], own_prev: null }])) } } };
  const g4 = await pg.evaluate(async ([dg, own]) => {
    state.slates = await loadSlates(); render(); await new Promise(r => setTimeout(r, 100));
    const got = state.dkProjOwn && state.dkProjOwn[dg], blocks = [...document.querySelectorAll("#gamesBar .gb-g")], out = { same: JSON.stringify(got) === JSON.stringify(own), modes: {}, bad: [] };
    blocks.forEach(b => {
      out.modes[b.dataset.game] = (b.querySelector(".gb-md") || {}).textContent || "";
      if (out.modes[b.dataset.game] !== "fld proj") return;
      [...b.querySelectorAll(".gb-t")].forEach(t => { const tm = t.children[0].textContent;
        const want = Object.keys(state.dkRows).filter(id => state.dkRows[id].game === b.dataset.game && state.dkRows[id].team === tm).reduce((a, id) => a + (own[id] || 0) / 100, 0);
        if (t.children[3].textContent !== want.toFixed(2)) out.bad.push([b.dataset.game, tm, t.children[3].textContent, want.toFixed(2)]); });
    });
    return out;
  }, [dgS, sOwn]);
  ok(g4.same && g4.modes[P.game] === "fld real" && Object.keys(g4.modes).filter(k => k !== P.game).every(k => g4.modes[k] === "fld proj") && !g4.bad.length,
     "mirror dk_cbb_own_shown.json fills FLD proj: state.dkProjOwn[dg] = its own; unrevealed games 'fld proj' = the file's ownership summed /100 (" + JSON.stringify(g4.bad.slice(0, 2)) + ")");
  shownDoc = null; await pg.evaluate(() => { delete state.dkProjOwn; render(); });
  // the proj hook: a projected ownership map in state.dkProjOwn[dg] gives every unrevealed game
  // "fld proj", Fld = its players' projected ownership summed /100; the revealed game stays real
  const g3 = await pg.evaluate(async ([dg, team]) => {
    const own = {}; Object.keys(state.dkRows).forEach((id, i) => { own[id] = (i % 9) * 1.5; });
    state.dkProjOwn = { [dg]: own }; render(); await new Promise(r => setTimeout(r, 100));
    const blocks = [...document.querySelectorAll("#gamesBar .gb-g")], out = { modes: {}, bad: [] };
    blocks.forEach(b => {
      out.modes[b.dataset.game] = (b.querySelector(".gb-md") || {}).textContent || "";
      if (out.modes[b.dataset.game] !== "fld proj") return;
      [...b.querySelectorAll(".gb-t")].forEach(t => { const tm = t.children[0].textContent;
        const want = Object.keys(state.dkRows).filter(id => state.dkRows[id].game === b.dataset.game && state.dkRows[id].team === tm).reduce((a, id) => a + own[id] / 100, 0);
        if (t.children[3].textContent !== want.toFixed(2)) out.bad.push([b.dataset.game, tm, t.children[3].textContent, want.toFixed(2)]); });
    });
    return out;
  }, [String(sl.draft_group_id), P.team]);
  ok(g3.modes[P.game] === "fld real" && Object.keys(g3.modes).filter(k => k !== P.game).every(k => g3.modes[k] === "fld proj") && !g3.bad.length,
     "Fld proj hook: with a projected ownership map, unrevealed games read 'fld proj' = projected ownership summed /100; the revealed game stays real (" + JSON.stringify(g3.bad.slice(0, 2)) + ")");
  // 375px, each Fld state: no sideways scroll, every cell inside the screen, no value clipped; screenshots
  const phone = async (mode, set) => {
    await pg.evaluate(([dg, s]) => { if (s !== "proj") delete state.dkProjOwn; else state.dkProjOwn = { [dg]: Object.fromEntries(Object.keys(state.dkRows).map((id, i) => [id, (i % 9) * 1.5])) };
      if (s === "none") { state.dkActual = { [dg]: null }; } else if (s === "keep") {} render(); document.getElementById("gamesBar").open = true; }, [String(sl.draft_group_id), set]);
    await pg.waitForTimeout(150);
    const x = await pg.evaluate(() => { const bar = document.getElementById("gamesBar");
      const worst = Math.max(...[...bar.querySelectorAll(".gb-t span, .gb-gl span, .gb-f")].map(e => e.getBoundingClientRect().right));
      const over = [...bar.querySelectorAll(".gb-t > span, .gb-gl > span")].filter(e => !e.matches(".gb-t > span:first-child") && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent);
      return { page: document.documentElement.scrollWidth, w: innerWidth, worst, over }; });
    ok(x.page <= 375 && x.worst <= x.w && !x.over.length, "375px, " + mode + ": no sideways scroll, every cell inside the screen, no value clipped (" + JSON.stringify(x) + ")");
    if (process.env.LIVE_GB_SHOTS) await pg.locator("#gamesBar").screenshot({ path: path.join(process.env.LIVE_GB_SHOTS, "live_" + mode + ".png") });
  };
  await phone("proj_hook", "proj");
  await phone("real", null);
  await phone("nostand", "none");
  await pg.evaluate(() => { state.dkActual = {}; render(); });
  // open stays open after a reload
  await pg.reload();
  await pg.waitForFunction(() => /Updated/.test(document.getElementById("status").textContent), null, { timeout: 30000 });
  ok(await pg.$eval("#gamesBar", e => e.open), "open is kept in this browser after a reload");
  ok(!errs.length, "no page errors " + errs.join("; "));
  if (process.argv[2]) { await pg.evaluate(d => { state.dkBuilds["156660"] = d; render(); }, bank); await pg.screenshot({ path: process.argv[2], fullPage: false }); }
  await b.close();
  process.exit(fails ? 1 : 0);
})();
