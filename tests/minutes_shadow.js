// The shadow minutes page (cbb_minutes_shadow.html; Jon via the hub, 2026-12-18) on the 12-14 slate (158001: the mirror's
// lock-time dk_cbb_morning.json trimmed, its team_games file and Jon's saved Mark outs, in tests/shadow_fixture/), served
// over a local http server, at 390 px and 1280 px:
//   Ours is the final minutes the minutes card has (df2a63a: Gavalyugov 0 with the J tag, Ellis 0 Out, STC refit);
//   each team starts at 200 (+-0.5, the rounding to 0.1); an edit moves the total and marks the row; Fit rest brings it back to 200;
//   the 5 / 7 / 10 selector sets the bars; starters are marked, a game a player missed shows DNP;
//   tapping a player opens his games and the Why ours line; marks come from this browser or, if none, the synced marks;
//   Save before lock writes the CSV (slate, player, dk_id, team, ours, gj, jon, changed, out_by, late, saved_at) with
//   changed = 1 on the edited row and late = 0; after lock it's marked late; no horizontal overflow; no page errors.
// Range (Jon via the hub, 2026-12-18): the tapped row shows low / high inputs; one side alone mirrors around his number;
//   the compact "lo–hi" shows under his number; the team total doesn't move; Save appends jon_lo, jon_hi (blank when none).
// V2 (play-by-play timelines; tests/shadow_fixture/team_stints.json, STC's second game turned to no play-by-play here):
//   each team toggles Bars | Game | Player; Game shows a game's players, starters first, on 40-minute timelines, an
//   off-by-more-than-1-minute player-game as "≈" with no timeline, the arrows move between games and a game with no
//   play-by-play says so; Player shows his last N games and follows the picker; tonight's rows are unchanged in every view.
// V2.1 (Jon via the hub, 2026-12-18; ASU's games): Game view toggles Lanes | Players, Lanes the default where the game's
//   lanes are clean: 5 lanes, each filled end to end (5 on court), the first chain as the file has it, the ≈ segments marked,
//   a tap shows the player's full name and time; a game whose lanes aren't clean (STC's latest) shows Players and says so;
//   an F2 (red marker, bench gap tinted) and an F5 (marker, the rest hatched) in Players and Player views; no overflow.
// V3 (Jon via the hub, 2026-12-18): one team at a time behind team tabs (each with its total); Game > Players the default:
//   the game's players in its lanes (each starter heading the lane he started in, an outline per lane, ≈ on a guessed lane,
//   a G / F / C chip), each row with Sal, Ours, GJ, You, Lo, Hi inline; tonight's players not in that game at the bottom;
//   what he types stays when he pages games and is the same in every view; the old checks run through the tabs.
// V3.2 (Jon via the hub, 2026-12-18): a row per (lane, player) with that lane's stints and minutes only, by first stint;
//   each lane's header shows its total (red unless the game length); his inputs on his most-minutes lane, other rows greyed
//   with an "nL" chip; every fixture game's lanes checked in the page, and tonight's file checked offline (V3.3: a k-for-k
//   pairs by whole-game complement, ≈ only where that isn't decisive; some ≈ still show over the fixture); a tapped name
//   stacks his last games under the view (× removes, a new tab clears); "Ours · You x / 200 (±d)", amber under, red over.
// 2026-12-19 (Jon via the hub): Like tonight, on by default: this season's games where everyone Out tonight (ours or his
//   Mark) also missed, "k of n games match tonight" per team, a ! on the DNP of a player active tonight; hide and the
//   average still work on it; 5 / 7 / 10 turn it off. Tonight's tags: OUT (ours or his Mark), "bench 0" (active, 0
//   projected). The total green at 200, red otherwise (no amber). A per-team Save: that team must add up to 200, and it
//   writes the slate's whole file to the grader's path. The older checks run with Like tonight off.
//   node tests/minutes_shadow.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), http = require("http"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "shadow_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 600))); }
const CARD = JSON.parse(fs.readFileSync(path.join(ROOT, "analysis/cbb/dk/minutes_card.json"))).slates.find(s => s.slate === "2026-12-14_158001");
const MARKS = JSON.parse(fs.readFileSync(path.join(FIX, "marks.json")));

const srv = http.createServer((q, r) => {
  const p = path.join(ROOT, decodeURIComponent(q.url.split("?")[0]));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "Content-Type": p.endsWith(".html") ? "text/html" : p.endsWith(".js") ? "text/javascript" : "application/json" });
  fs.createReadStream(p).pipe(r);
});

async function open(browser, width, opts) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } }), pg = await ctx.newPage(), errors = [], puts = [];
  pg.on("pageerror", e => errors.push(e.message));
  if (opts.time) await pg.clock.install({ time: new Date(opts.time) });
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/br-adp-mirror\/main\/dk_cbb_morning/, r => opts.morning ? r.fulfill({ body: JSON.stringify(opts.morning), contentType: "application/json" }) : r.fulfill({ path: path.join(FIX, "dk_cbb_morning.json"), contentType: "application/json" }));
  // the mirror's cbb_shadow/ (2026-12-21): nothing there unless opts.mirror, which serves the fixture's games and stints
  // only from the mirror (this site's 404), every fetch logged in shadowGets
  const shadowGets = [];
  await pg.route(/br-adp-mirror\/main\/cbb_shadow\//, r => { shadowGets.push(r.request().url());
    return opts.mirrorLines && /team_lines\.json/.test(r.request().url()) ? r.fulfill({ body: JSON.stringify(opts.mirrorLines), contentType: "application/json" }) : r.fulfill({ status: 404, body: "" }); });
  const mirrorOnly = (r, f) => { const m = /br-adp-mirror/.test(r.request().url()); if (m) shadowGets.push(r.request().url()); return !!opts.mirror !== m ? r.fulfill({ status: 404, body: "" }) : f(); };
  await pg.route(/team_games\/2026-12-14_158001\.json/, r => mirrorOnly(r, () => r.fulfill({ path: path.join(FIX, "team_games.json"), contentType: "application/json" })));
  await pg.route(/team_stints\/2026-12-14_158001\.json/, r => mirrorOnly(r, () => {
    const d = JSON.parse(fs.readFileSync(path.join(FIX, "team_stints.json")));
    Object.assign(d.teams.STC.games[1], { pbp: false, p: {} });
    return r.fulfill({ body: JSON.stringify(d), contentType: "application/json" });
  }));
  await pg.route(/dk-sync\/main\/cbb\/158001\/marks\.json/, r => opts.synced ? r.fulfill({ body: JSON.stringify(MARKS), contentType: "application/json" }) : r.fulfill({ status: 404, body: "" }));
  // the sync repo: minutes PUTs land in puts (as before); shadow_lanes/ is a small stateful store (opts.store), its PUTs in
  // lanePuts; opts.lanePutStatus makes every lane PUT fail with that status
  const store = opts.store || {}, lanePuts = [];
  await pg.route(/api\.github\.com/, r => {
    const q = r.request(), m = q.url().match(/contents\/(shadow_lanes\/[^?]+)/);
    if (m && q.method() === "PUT") {
      const b = JSON.parse(q.postData()); lanePuts.push({ path: m[1], body: b, doc: JSON.parse(Buffer.from(b.content, "base64").toString("utf8")) });
      if (opts.lanePutStatus) return r.fulfill({ status: opts.lanePutStatus, body: "{}" });
      store[m[1]] = b.content; return r.fulfill({ status: 200, body: JSON.stringify({ content: { sha: "s" + lanePuts.length } }) });
    }
    if (m) return store[m[1]] ? r.fulfill({ status: 200, body: JSON.stringify({ content: store[m[1]], sha: "s0" }) }) : r.fulfill({ status: 404, body: "{}" });
    if (q.method() === "PUT") { puts.push(Object.assign(JSON.parse(q.postData()), { _url: q.url() })); return r.fulfill({ status: 201, body: JSON.stringify({ content: { sha: "x" } }) }); }
    return r.fulfill({ status: 404, body: "{}" });
  });
  await pg.addInitScript(o => {
    if (o.local) localStorage.setItem("dkcbb:158001", JSON.stringify({ outs: o.outs }));
    localStorage.setItem("dkcbb:sync", JSON.stringify({ repo: "JonBoyBeats/dk-sync", token: "test" }));
    if (!o.like) localStorage.setItem("dkshadow:like", "false");        // the checks before Like tonight run on the last N
    if (!o.like && !localStorage.getItem("dkshadow:showhid"))        // ... and with Show hidden off, as they were written
      localStorage.setItem("dkshadow:showhid", JSON.stringify({ ASU: false, BEL: false, COFC: false, MCNE: false, ORST: false, STC: false }));
    if (o.drafts && !sessionStorage.getItem("seeded")) { Object.keys(o.drafts).forEach(k => localStorage.setItem(k, JSON.stringify(o.drafts[k]))); sessionStorage.setItem("seeded", "1"); }
  }, { local: !!opts.local, outs: MARKS.outs, drafts: opts.drafts || null, like: !!opts.like });
  await pg.goto("http://127.0.0.1:" + srv.address().port + "/cbb_minutes_shadow.html" + (opts.noSlate ? "" : "?slate=158001"));
  await pg.waitForSelector(".team [data-j]");
  return { ctx, pg, errors, puts, lanePuts, store, shadowGets };
}
const rowsHere = pg => pg.evaluate(() => [...document.querySelectorAll(".team tr")].filter(tr => tr.querySelector("[data-j]")).map(tr => ({
  team: tr.closest(".team").dataset.team, name: tr.querySelector(".pl").lastChild.textContent,
  tags: [...tr.querySelectorAll(".tag")].map(t => t.textContent), ours: tr.querySelector(".ours").textContent, jon: tr.querySelector("[data-j]").value })));
const tab = (pg, t) => pg.click('[data-tab="' + t + '"]');
async function rowsOf(pg) {        // V3: one team at a time; every tab's rows, then back to the tab that was on
  const tabs = await pg.evaluate(() => [...document.querySelectorAll("[data-tab]")].map(b => [b.dataset.tab, b.classList.contains("on")]));
  let out = [];
  for (const [t] of tabs) { await tab(pg, t); out = out.concat(await rowsHere(pg)); }
  await tab(pg, (tabs.find(x => x[1]) || tabs[0])[0]);
  return out;
}
const totals = pg => pg.evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-tot]")].map(e => [e.dataset.tot, [e.textContent, e.className]])));

(async () => {
  await new Promise(res => srv.listen(0, "127.0.0.1", res));
  const browser = await chromium.launch();
  for (const width of [390, 1280]) {
    const W = width + " px: ";
    const { ctx, pg, errors, puts } = await open(browser, width, { local: true, time: "2026-12-14T20:00:00Z" });
    const rows = await rowsOf(pg), by = Object.fromEntries(rows.map(r => [r.name, r]));
    const card = {}; CARD.teams.forEach(t => t.players.forEach(p => { card[p.name] = p.ours; }));
    const diff = rows.filter(r => card[r.name] != null && Math.abs(parseFloat(r.ours) - card[r.name]) > 0.051).map(r => r.name + " " + r.ours + " vs " + card[r.name]);
    check(W + "Ours = the minutes card's final for every player on both (" + rows.filter(r => card[r.name] != null).length + ")", !diff.length, diff.join("; "));
    check(W + "Gavalyugov 0 with the J tag; Ellis 0 Out", by["Sash Gavalyugov"].ours === "0" && by["Sash Gavalyugov"].tags.includes("J") && by["Eli Ellis"].ours === "0" && by["Eli Ellis"].tags.includes("OUT"),
          JSON.stringify([by["Sash Gavalyugov"], by["Eli Ellis"]]));
    check(W + "STC refit: Mahi 23.9", by["Elijah Mahi"].ours === "23.9", by["Elijah Mahi"].ours);
    let tot = await totals(pg);
    check(W + "every team starts at 200 (+-0.5: rounding to 0.1)", Object.values(tot).every(([t, c]) => Math.abs(parseFloat(t) - 200) <= 0.5 && /ok/.test(c)), JSON.stringify(tot));
    const src = await pg.textContent("#srcLine");
    check(W + "the source line names the marks' source and the missing GJ file", /this browser's DK page/.test(src) && /no Gajewski file/.test(src), src);
    // V3: team tabs, one team shown, Game > Players by default
    const tb = await pg.evaluate(() => ({ tabs: [...document.querySelectorAll("[data-tab]")].map(b => b.dataset.tab), teams: document.querySelectorAll(".team").length }));
    check(W + "every slate team is a tab (6), one team shown", tb.tabs.length === 6 && tb.teams === 1 && new Set(tb.tabs).size === 6, JSON.stringify(tb));
    await tab(pg, "STC");
    check(W + "a tab shows its team", await pg.evaluate(() => document.querySelector(".team").dataset.team === "STC" && document.querySelector('[data-tab="STC"]').classList.contains("on")));
    // V2: the view toggle
    const vals = () => pg.evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-j]")].map(i => [i.dataset.j, i.value])));
    const v1 = await vals();
    const vw = await pg.evaluate(() => [...document.querySelectorAll('[data-vw="STC"] button')].map(b => b.textContent + (b.classList.contains("on") ? "*" : "")).join("|"));
    check(W + "the team has Bars | Game | Player, Game on (V3)", vw === "Bars|Game*|Player", vw);
    await pg.click('[data-vw="STC"] [data-v="game"]');
    const gv = await pg.evaluate(() => { const t = document.querySelector('.team[data-team="STC"]'), all = [...t.querySelectorAll(".it tbody tr")];
      const hd = all.findIndex(r => r.classList.contains("hd")), rows = (hd < 0 ? all : all.slice(0, hd)).filter(r => r.querySelector(".nt"));
      return { head: t.querySelector(".gnav .gt").textContent, n: rows.length, s: rows.map(r => !!r.querySelector('.tag[title="started this game"]')), tl: t.querySelectorAll(".it .tl").length,
               seg: t.querySelectorAll(".it .tl i").length, approx: rows.filter(r => /≈ play-by-play/.test(r.textContent)).map(r => r.querySelector(".pl").textContent),
               bars: !!t.querySelector(".bars"), players: t.querySelector('[data-gm="players"]').classList.contains("on") }; });
    const sFirst = gv.s.indexOf(false) < 0 || gv.s.slice(gv.s.indexOf(false)).every(x => !x);
    check(W + "Game: the newest game (12/12 @ MUR, its line +4.5 and the result), Players on, starters first, timelines with stints, no bars", /12-12 @ MUR \+4\.5 · L -18 \(1 of 7\)/.test(gv.head) && gv.players && gv.n >= 12 && gv.s.filter(Boolean).length === 5 && sFirst && gv.tl >= 10 && gv.seg > 20 && !gv.bars, JSON.stringify(gv));
    check(W + "Game: Tadjo's player-game off by 7.5 min is ≈ with no timeline", gv.approx.length === 1 && /Chris Tadjo/.test(gv.approx[0]) && gv.tl === gv.n - 1, JSON.stringify(gv.approx));
    await pg.click('[data-gi="STC"][data-d="1"]');
    const g2 = await pg.evaluate(() => { const t = document.querySelector('.team[data-team="STC"]'); return [t.querySelector(".gnav .gt").textContent, (t.querySelector(".note") || {}).textContent]; });
    check(W + "Game: ◀ goes to the older game; no play-by-play says so", /\(2 of 7\)/.test(g2[0]) && /No play-by-play for this game/.test(g2[1] || ""), JSON.stringify(g2));
    await pg.click('[data-vw="STC"] [data-v="player"]');
    const pv1 = await pg.evaluate(() => { const t = document.querySelector('.team[data-team="STC"]'); const rows = [...t.querySelectorAll(".tlt tbody tr")];
      return { sel: t.querySelector("[data-pp]").selectedOptions[0].textContent, n: rows.length, nopbp: rows.filter(r => /no play-by-play/.test(r.textContent)).length, tl: t.querySelectorAll(".tlt .tl").length }; });
    check(W + "Player: his last 7 games, the no play-by-play game said, the rest timelines", pv1.sel === "Jake Ensminger" && pv1.n === 7 && pv1.nopbp === 1 && pv1.tl === 6, JSON.stringify(pv1));
    await pg.selectOption('[data-pp="STC"]', { label: "KJ Cochran" });
    const pv2 = await pg.evaluate(() => { const t = document.querySelector('.team[data-team="STC"]'); return [t.querySelector("[data-pp]").selectedOptions[0].textContent, [...t.querySelectorAll(".tlt tbody tr")].map(r => r.lastChild.textContent).join(",")]; });
    check(W + "Player: the picker switches to KJ Cochran (28 in the newest game)", pv2[0] === "KJ Cochran" && pv2[1].split(",")[0] === "28", JSON.stringify(pv2));
    const v1b = await vals(), inBoth = Object.keys(v1).filter(k => k in v1b);
    check(W + "tonight's values the same in every view", inBoth.length >= 10 && inBoth.every(k => v1[k] === v1b[k]), JSON.stringify([inBoth.length]));
    const ovv = await pg.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    check(W + "no horizontal overflow in Player and Game views", ovv[0] <= ovv[1], ovv);
    // V2.1 lanes and fouls (ASU's games in the fixture)
    const SD = JSON.parse(fs.readFileSync(path.join(FIX, "team_stints.json"))), A0 = SD.teams.ASU.games[0];
    await pg.click('[data-vw="STC"] [data-v="game"]');
    await pg.evaluate(() => { S.gi.STC = 0; render(); });            // back to STC's latest (the arrows above moved it)
    check(W + "STC's latest (lanes not clean): Players, with the note", await pg.evaluate(() => { const t = document.querySelector('.team[data-team="STC"]');
      return /Lanes unavailable/.test(t.textContent) && t.querySelector('[data-gm="lanes"]').disabled && t.querySelector('[data-gm="players"]').classList.contains("on"); }));
    // V3: ASU's latest (lanes clean) in Game > Players: lane groups, chips, inline inputs, the rest at the bottom
    await tab(pg, "ASU");
    const it = await pg.evaluate(() => { const t = document.querySelector('.team[data-team="ASU"]'), all = [...t.querySelectorAll(".it tbody tr")];
      const hd = all.findIndex(r => r.classList.contains("hd")), game = all.slice(0, hd < 0 ? all.length : hd).filter(r => r.querySelector(".nt"));
      const name = r => r.querySelector(".pl").lastChild.textContent;
      return { players: t.querySelector('[data-gm="players"]').classList.contains("on"), groups: t.querySelectorAll("tr.lg.gt").length, ends: t.querySelectorAll("tr.lg.gb").length,
        heads: [...t.querySelectorAll("tr.lg.gt")].map(r => [name(r), !!r.querySelector('.tag[title="started this game"]')]), names: game.map(name),
        pos: game.map(r => (r.querySelector(".pc") || {}).textContent || ""), amb: game.filter(r => r.querySelector(".ax")).map(name),
        inline: game.filter(r => r.querySelector("[data-j]")).every(r => r.querySelector("[data-lo]") && r.querySelector("[data-hi]") && r.querySelector(".sal") && r.querySelector(".gj")),
        rest: hd < 0 ? [] : all.slice(hd + 1).map(name), restNote: hd < 0 ? "" : all[hd].textContent }; });
    const MOR = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_morning.json"))).slates.find(x => String(x.draft_group_id) === "158001").players;
    const heads = A0.lanes.map(l => l[0][0] ? MOR[l[0][0]].name : l[0][1]);
    check(W + "V3: Game > Players by default, 5 outlined lane groups, each headed by its starter in lane order", it.players && it.groups === 5 && it.ends === 5 &&
      JSON.stringify(it.heads.map(h => h[0])) === JSON.stringify(heads) && it.heads.every(h => h[1]), JSON.stringify([it.heads, heads]));
    const inGame = Object.keys(A0.p).map(k => MOR[k].name), nonDk = [...new Set(A0.lanes.flat().filter(x => !x[0]).map(x => x[1]))];
    // V3.2: a row per (lane, player), that lane's minutes only, by first stint; inputs on his most-minutes lane; an nL chip on every row of a 2+ lane player
    const lm = {}; A0.lanes.forEach((l, li) => l.forEach(x => { const k = x[0] || "n:" + x[1]; (lm[k] = lm[k] || [0, 0, 0, 0, 0])[li] += x[3] - x[2]; }));
    const mainL = {}; Object.keys(lm).forEach(k => { mainL[k] = lm[k].indexOf(Math.max(...lm[k])); });
    const nm2 = k => k.startsWith("n:") ? k.slice(2) : MOR[k].name;
    const nL = k => lm[k].filter(m => m > 0).length;
    const wantRows = A0.lanes.flatMap((l, li) => [...new Set(l.map(x => x[0] || "n:" + x[1]))].map(k => [nm2(k), li, li !== mainL[k], nL(k)]));
    const got3 = await pg.evaluate(() => { let g = -1; return [...document.querySelectorAll('.team[data-team="ASU"] .it tbody tr')].filter(r => r.classList.contains("lg")).map(r => {
      if (r.classList.contains("gt")) g++; const c = r.querySelector(".lc2");
      return [r.querySelector(".pl").lastChild.textContent, g, r.classList.contains("cp"), c ? +c.textContent.replace("L", "") : 1, !!r.querySelector("[data-j]"), parseFloat(r.querySelector(".mn").textContent) || 0]; }); });
    const key = r => r.slice(0, 4).join("|");
    check(W + "V3.2: a row per player per lane he played in, in first-stint order (" + wantRows.length + " rows, " + wantRows.filter(r => r[2]).length + " greyed), the nL chip on every row of a split player",
      JSON.stringify(got3.map(key)) === JSON.stringify(wantRows.map(r => r.join("|"))) && got3.every(r => r[2] ? !r[4] : (MOR[Object.keys(MOR).find(k => MOR[k].name === r[0])] ? r[4] : true)),
      JSON.stringify([got3.map(key), wantRows.map(r => r.join("|"))]));
    check(W + "V3.2: one input row per player (" + inGame.length + "), so the total and the save are unchanged",
      await pg.evaluate(() => { const ids = [...document.querySelectorAll('.team[data-team="ASU"] .it [data-j]')].map(i => i.dataset.j); return new Set(ids).size === ids.length; }) && got3.filter(r => r[4]).length + it.rest.length === new Set(got3.filter(r => r[4]).map(r => r[0]).concat(it.rest)).size);
    const keyOf = n => Object.keys(lm).find(k => nm2(k) === n);
    check(W + "V3.2: each row shows his minutes in that lane only", got3.every(r => Math.abs(r[5] - lm[keyOf(r[0])][r[1]] / 60) <= 0.051), JSON.stringify(got3));
    const perP = {}; got3.forEach(r => { perP[r[0]] = (perP[r[0]] || 0) + r[5]; });
    check(W + "V3.2: each player's lane rows add up to his minutes in that game", Object.keys(lm).every(k => Math.abs(perP[nm2(k)] - lm[k].reduce((a, b) => a + b, 0) / 60) <= 0.051 * nL(k)) &&
      Object.keys(A0.p).every(k => Math.abs(perP[MOR[k].name] - A0.p[k][1]) <= 1), JSON.stringify(perP));
    const G = (2400 + 300 * (A0.nOT || 0)) / 60, lh = await pg.evaluate(() => [...document.querySelectorAll('.team[data-team="ASU"] .it tr.lh:not(.bench)')].map(r => [r.querySelector(".lt").textContent, r.classList.contains("bad")]));
    check(W + "V3.2: 5 lane headers, each " + G.toFixed(1) + " and none red", lh.length === 5 && lh.every(x => x[0] === G.toFixed(1) && !x[1]), JSON.stringify(lh));
    const sumBy = [0, 1, 2, 3, 4].map(li => got3.filter(r => r[1] === li).reduce((a, r) => a + r[5], 0));
    check(W + "V3.2: each lane's rows add up to the game length (row rounding)", sumBy.every(v => Math.abs(v - G) <= 0.051 * got3.length / 5 + 0.001), JSON.stringify(sumBy));
    const ambWant = wantRows.filter(([n, li]) => A0.lanes[li].some(x => (x[0] ? MOR[x[0]].name : x[1]) === n && x[4])).map(r => r[0]).sort();
    check(W + "V3: ≈ on each lane row whose pairing is a guess (" + ambWant.length + ")", JSON.stringify(it.amb.slice().sort()) === JSON.stringify(ambWant), JSON.stringify([it.amb, ambWant]));
    check(W + "V3: a G / F / C chip on every row of the game, ESPN's position", it.pos.every(p => /^[GFC]$/.test(p)) && it.pos.length === it.names.length, JSON.stringify(it.pos));
    // the counter: Ours and You against 200, the over / under explicit
    const hdr = await pg.evaluate(() => document.querySelector('.team[data-team="ASU"] .thd').textContent);
    check(W + "V3: the header reads Ours … · You x / 200 (±d)", /Ours [\d.]+ · You [\d.]+ \/ 200 \((0|[+−][\d.]+)\)/.test(hdr), hdr);
    check(W + "V3: the header stays on screen (sticky)", await pg.evaluate(() => getComputedStyle(document.querySelector(".team .thd")).position === "sticky"));
    // the stack: two taps, in order; × removes; a new tab clears it
    const nms = await pg.evaluate(() => [...document.querySelectorAll('.team[data-team="ASU"] .it .pl[data-sel]')].slice(0, 2).map(e => [e.dataset.sel, e.lastChild.textContent]));
    await pg.click('.team[data-team="ASU"] .it .pl[data-sel="' + nms[1][0] + '"]');
    await pg.click('.team[data-team="ASU"] .it .pl[data-sel="' + nms[0][0] + '"]');
    const st1 = await pg.evaluate(() => [...document.querySelectorAll(".selp")].map(d => [d.querySelector(".selh b").textContent, d.querySelectorAll(".tlt tbody tr").length, /Why ours/.test(d.textContent)]));
    check(W + "V3: two taps stack two logs in tap order, each his last 7 games and Why ours", JSON.stringify(st1.map(x => x[0])) === JSON.stringify([nms[1][1], nms[0][1]]) && st1.every(x => x[1] === 7 && x[2]), JSON.stringify(st1));
    const pin = await pg.evaluate(() => { const T = document.querySelector('.team[data-team="ASU"]'), its = [...T.querySelectorAll("table.it")], st = T.querySelector(".sels"), r = st.getBoundingClientRect();
      return [its.length, !!(its[0].compareDocumentPosition(st) & 4), its[1] ? !!(st.compareDocumentPosition(its[1]) & 4) && /not in this game/.test(its[1].textContent) : false,
        getComputedStyle(st).position, r.top < innerHeight && r.bottom <= innerHeight + 1 && r.height > 60]; });
    check(W + "V3.2: the stack sits right under the game's lanes, above tonight's others, docked on screen on the first tap (no scrolling)", pin[0] === 2 && pin[1] && pin[2] && pin[3] === "sticky" && pin[4], JSON.stringify(pin));
    await pg.click('[data-unsel="' + nms[1][0] + '"]');
    const st2 = await pg.evaluate(() => [...document.querySelectorAll(".selp .selh b")].map(b => b.textContent));
    check(W + "V3: × removes one", JSON.stringify(st2) === JSON.stringify([nms[0][1]]), JSON.stringify(st2));
    const ovs = await pg.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    check(W + "V3: no horizontal overflow with the stack", ovs[0] <= ovs[1], ovs);
    await tab(pg, "ORST"); await tab(pg, "ASU");
    check(W + "V3: another tab clears the stack", await pg.evaluate(() => !document.querySelector(".selp")));
    check(W + "V3: Sal, Ours, GJ, You, Lo, Hi inline on each row (no expanding row)", it.inline);
    const restWant = (await rowsHere(pg)).filter(r => !inGame.includes(r.name)).map(r => r.name);
    check(W + "V3: tonight's players not in that game at the bottom (" + restWant.join(", ") + ")", /not in this game/.test(it.restNote) && JSON.stringify(it.rest) === JSON.stringify(restWant) && restWant.length > 0, JSON.stringify([it.rest, restWant]));
    // typing: the total, the tab's total, and the values stay when he pages games
    const first = '.team[data-team="ASU"] .it input[data-j]', firstId = await pg.evaluate(s => document.querySelector(s).dataset.j, first);
    const was = await pg.evaluate(s => document.querySelector(s).value, first);
    await pg.fill(first, "31");
    await pg.fill('.team[data-team="ASU"] .it input[data-lo="' + firstId + '"]', "27");
    const t1 = await totals(pg), tabTot = await pg.textContent('[data-tab="ASU"] .tot');
    const dev = await pg.evaluate(() => [document.querySelector('[data-dev="ASU"]').textContent, document.querySelector('[data-dev="ASU"]').className]);
    const over = parseFloat(t1.ASU[0]) > 200;
    check(W + "an edit moves the team total, the tab's total and the over / under, red off 200 (2026-12-19: no amber)", /bad/.test(t1.ASU[1]) && tabTot !== "200" &&
      tabTot === t1.ASU[0].split(" ")[0] && (over ? /^\(\+/ : /^\(−/).test(dev[0]) && dev[1].includes("bad"), JSON.stringify([t1.ASU, tabTot, dev]));
    await pg.click('.team[data-team="ASU"] [data-gi="ASU"][data-d="1"]');
    const kept2 = await pg.evaluate(id => [document.querySelector('[data-j="' + id + '"]').value, document.querySelector('[data-lo="' + id + '"]').value, document.querySelector(".gnav .gt").textContent], firstId);
    check(W + "V3: paging to the older game keeps his 31 and low 27", kept2[0] === "31" && kept2[1] === "27" && /\(2 of 7\)/.test(kept2[2]), JSON.stringify(kept2));
    await pg.click('.team[data-team="ASU"] [data-gi="ASU"][data-d="-1"]');
    await pg.fill('.team[data-team="ASU"] .it input[data-j="' + firstId + '"]', was);
    await pg.fill('.team[data-team="ASU"] .it input[data-lo="' + firstId + '"]', "");
    check(W + "V3: back to 200 after the undo", (await totals(pg)).ASU[1].includes("ok"));
    const ov3 = await pg.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    check(W + "V3: no horizontal overflow in Game > Players", ov3[0] <= ov3[1], ov3);
    await pg.click('.team[data-team="ASU"] [data-gm="lanes"]');
    const ln = await pg.evaluate(() => { const t = document.querySelector('.team[data-team="ASU"]'), L = [...t.querySelectorAll(".tl.ln")];
      return { on: t.querySelector('[data-gm="lanes"]').classList.contains("on"), n: L.length, pos: [...t.querySelectorAll("td.lc")].map(x => x.textContent),
        fill: L.map(l => [...l.querySelectorAll("i")].reduce((a, i) => a + parseFloat(i.style.width), 0)),
        first: [...L[0].querySelectorAll("i")].slice(0, 2).map(i => i.textContent), amb: [...t.querySelectorAll(".tl.ln i.amb")].map(i => i.textContent) }; });
    const stPos = A0.lanes.map(l => (A0.p[l[0][0]] || [])[4] || "").join("");
    check(W + "ASU's latest: Lanes on the toggle, 5 lanes, starters G before F before C (" + stPos + ": three guards started)",
      ln.on && ln.n === 5 && ln.pos.join("") === stPos && ln.pos.join("") === ln.pos.slice().sort((a, b) => "GFC".indexOf(a) - "GFC".indexOf(b)).join(""), JSON.stringify(ln.pos));
    check(W + "every lane filled end to end (5 on court at every second)", ln.fill.every(f => Math.abs(f - 100) < 0.1), JSON.stringify(ln.fill));
    const ambN = A0.lanes.reduce((a, l) => a + l.filter(x => x[4]).length, 0);
    check(W + "the ≈ segments marked as the file has them (" + ambN + "), each labelled ≈", ln.amb.length === ambN && ln.amb.every(x => /^≈/.test(x)), JSON.stringify(ln.amb.slice(0, 4)));
    const ch0 = A0.lanes[0].slice(0, 2).map(x => !!x[4]);
    check(W + "the G lane's first chain is the file's (" + A0.lanes[0].slice(0, 2).map(x => x[0] || x[1]).join(" -> ") + ")",
      ln.first.length === 2 && ln.first.every((x, i) => ch0[i] ? /^≈/.test(x) : !/^≈/.test(x)) && ln.first[0] !== ln.first[1], JSON.stringify(ln.first));
    await pg.click('.team[data-team="ASU"] .tl.ln i[data-k="0:1"]');
    const sl = await pg.textContent('[data-segline="ASU"]'), x01 = A0.lanes[0][1];
    check(W + "a tap on a segment: full name, its time and minutes", /→/.test(sl) && sl.includes(((x01[3] - x01[2]) / 60).toFixed(1).replace(/\.0$/, "") + " min") && !/Tap a segment/.test(sl), sl);
    const ovl = await pg.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    check(W + "no horizontal overflow in Lanes", ovl[0] <= ovl[1], ovl);
    // fouls in Players: ASU's latest has an F2; ASU's 4th game an F5
    await pg.click('.team[data-team="ASU"] [data-gm="players"]');
    const f2 = await pg.evaluate(() => { const t = document.querySelector('.team[data-team="ASU"]');
      return { lanesOff: !t.querySelector(".tl.ln"), k: [...t.querySelectorAll(".it em.fk")].map(e => e.textContent), fb: t.querySelectorAll(".it u.fb").length }; });
    const kinds0 = Object.values(A0.p).flatMap(x => x[6].map(f => f.kind)).sort();
    check(W + "Players: the F2 (and the file's other flags) as red markers, bench gaps tinted", f2.lanesOff && f2.k.includes("F2") && f2.k.slice().sort().join() === kinds0.join() && f2.fb === kinds0.length, JSON.stringify([f2, kinds0]));
    for (let i = 0; i < 3; i++) await pg.click('.team[data-team="ASU"] [data-gi="ASU"][data-d="1"]');
    const f5 = await pg.evaluate(() => { const t = document.querySelector('.team[data-team="ASU"]'); const e = [...t.querySelectorAll(".it em.fk")].find(e => e.textContent === "F5");
      return { k: !!e, fo: t.querySelectorAll(".it u.fo").length, w: t.querySelector(".it u.fo") && t.querySelector(".it u.fo").style }; });
    const g3 = SD.teams.ASU.games[3], f5x = Object.values(g3.p).flatMap(x => x[6]).find(f => f.kind === "F5"), T3 = 2400 + 300 * g3.nOT;
    check(W + "Players, 4th game: the F5 marker and the rest of his game hatched", f5.k && f5.fo === 1 && Math.abs(parseFloat(f5.w.left) + parseFloat(f5.w.width) - 100) < 0.05 &&
      Math.abs(parseFloat(f5.w.left) - 100 * f5x.t / T3) < 0.05, JSON.stringify([f5, f5x]));
    for (let i = 0; i < 3; i++) await pg.click('.team[data-team="ASU"] [data-gi="ASU"][data-d="-1"]');
    await pg.click('.team[data-team="ASU"] [data-gm="lanes"]');
    check(W + "the toggle goes back to Lanes", await pg.evaluate(() => document.querySelectorAll('.team[data-team="ASU"] .tl.ln').length === 5));
    await pg.click('[data-vw="ASU"] [data-v="bars"]');
    await tab(pg, "STC");
    await pg.click('[data-vw="STC"] [data-v="bars"]');
    // bars: the selector, starters, DNP
    const nb = async n => { await pg.click('#nSeg button[data-n="' + n + '"]'); return pg.evaluate(() => document.querySelector('.team[data-team="STC"] .bars thead th.g') && document.querySelectorAll('.team[data-team="STC"] .bars thead th.g').length); };
    const n5 = await nb(5), n10 = await nb(10), n7 = await nb(7);
    check(W + "5 / 7 / 10 games", n5 === 5 && n10 === 10 && n7 === 7, [n5, n7, n10]);
    const bars = await pg.evaluate(() => ({ s: document.querySelectorAll(".bars .b.s").length, dnp: document.querySelectorAll(".bars .dnp").length, b: document.querySelectorAll(".bars .b").length }));
    check(W + "bars with starters marked and DNP cells", bars.b > 50 && bars.s > 20 && bars.dnp > 0, JSON.stringify(bars));
    // player view and why
    await pg.click('.team[data-team="STC"] .tonight .pl[data-p]');
    const pv = await pg.evaluate(() => { const v = document.querySelector(".pv"); return v && { rows: v.querySelectorAll(".row").length, why: v.parentElement.querySelector(".why").textContent }; });
    check(W + "a tap opens his last 7 games and Why ours", pv && pv.rows === 7 && /quality time .* fit to 200/.test(pv.why), JSON.stringify(pv));
    // edit, total, Fit rest
    const inp = '.team[data-team="STC"] input[data-j]';
    await pg.fill(inp, "30");
    tot = await totals(pg);
    const edited = await pg.evaluate(s => document.querySelector(s).className, inp);
    check(W + "an edit moves the total off 200 and marks the row", tot.STC[0] !== "200 / 200" && /bad/.test(tot.STC[1]) && /ch/.test(edited), JSON.stringify([tot.STC, edited]));
    await pg.click("#save");
    const refused = await pg.textContent("#saveLine");
    check(W + "Save refuses a team off 200", /STC don't add up to 200/.test(refused) && !puts.length, refused);
    await pg.click('[data-fit="STC"]');
    tot = await totals(pg);
    check(W + "Fit rest brings STC back to 200", tot.STC[0] === "200 / 200" && /ok/.test(tot.STC[1]), JSON.stringify(tot.STC));
    const kept = await pg.evaluate(s => document.querySelector(s).value, inp);
    check(W + "Fit rest keeps the edited player's 30", kept === "30", kept);
    // range: low only mirrors around 30, then both; the total stays 200; the compact text follows
    const rgOf = () => pg.evaluate(() => { const i = document.querySelector('.team[data-team="STC"] input[data-j]'); return i.parentElement.querySelector(".rg").textContent; });
    check(W + "the tapped row shows the range inputs, blank by default", await pg.evaluate(() => { const lo = document.querySelector('.team[data-team="STC"] [data-lo]'), hi = document.querySelector('.team[data-team="STC"] [data-hi]');
      return !!lo && !!hi && lo.value === "" && hi.value === ""; }) && (await rgOf()) === "");
    await pg.fill('.team[data-team="STC"] [data-lo]', "24");
    const mir = await rgOf();
    await pg.fill('.team[data-team="STC"] [data-hi]', "34");
    const both = await rgOf();
    tot = await totals(pg);
    check(W + "low only mirrors around his 30 (24–36), then both (24–34)", mir === "24–36" && both === "24–34", [mir, both]);
    check(W + "the range doesn't move the team total", tot.STC[0] === "200 / 200", tot.STC[0]);
    const ovr = await pg.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    check(W + "no horizontal overflow with the range open", ovr[0] <= ovr[1], ovr);
    // save before lock
    await pg.click("#save");
    await pg.waitForFunction(() => /Saved|Not saved/.test(document.querySelector("#saveLine").textContent));
    const line = await pg.textContent("#saveLine"), put = puts[0];
    const csv = put ? Buffer.from(put.content, "base64").toString("utf8").trim().split("\n") : [];
    const head = (csv[0] || "").split(","), rec = csv.slice(1).map(l => Object.fromEntries(l.split(",").map((v, i) => [head[i], v])));
    const ch = rec.filter(r => r.changed === "1");
    check(W + "Save writes the CSV before lock", /^Saved /.test(line) && head.join(",") === "slate,player,dk_id,team,ours,gj,jon,changed,out_by,late,saved_at,jon_lo,jon_hi,jon_blind" && rec.length > 40, line + " | " + csv[0]);
    check(W + "... the edited player changed = 1 with jon 30, ours snapshotted, late 0", ch.some(r => r.jon === "30" && r.team === "STC") && rec.every(r => r.late === "0") && rec.find(r => r.player === "Sash Gavalyugov").out_by === "jon" &&
          rec.find(r => r.player === "Elijah Mahi").ours === "23.9", JSON.stringify(ch.slice(0, 3)));
    const withR = rec.filter(r => r.jon_lo !== "" || r.jon_hi !== "");
    check(W + "... jon_lo 24, jon_hi 34 on the edited row, blank on every other", withR.length === 1 && withR[0].jon === "30" && withR[0].jon_lo === "24" && withR[0].jon_hi === "34", JSON.stringify(withR));
    check(W + "... to shadow_minutes/2026-12-14_158001 in the sync repo", put && /shadow minutes: 2026-12-14_158001$/.test(put.message), put && put.message);
    const ov = await pg.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    check(W + "no horizontal overflow", ov[0] <= ov[1], ov);
    check(W + "no page errors", !errors.length, errors.join(" | "));
    await ctx.close();
  }
  // synced marks (none in this browser), and a save after lock
  const late = await open(browser, 390, { synced: true, time: "2026-12-15T01:00:00Z" });
  const lr = await rowsOf(late.pg), lb = Object.fromEntries(lr.map(r => [r.name, r]));
  const src = await late.pg.textContent("#srcLine");
  check("synced marks when this browser has none: Gavalyugov 0, J", /your synced marks/.test(src) && lb["Sash Gavalyugov"].ours === "0" && lb["Sash Gavalyugov"].tags.includes("J"), src);
  check("after lock the header says so", /locked/.test(await late.pg.textContent("#lockLine")));
  await late.pg.click("#save");
  await late.pg.waitForFunction(() => /Saved|Not saved/.test(document.querySelector("#saveLine").textContent));
  const ll = await late.pg.textContent("#saveLine"), lp = late.puts[0];
  const lcsv = lp ? Buffer.from(lp.content, "base64").toString("utf8").trim().split("\n") : [];
  check("a save after lock is marked late (late = 1, the message says not graded)", /LATE/.test(ll) && lcsv.length > 1 && lcsv.slice(1).every(l => l.split(",")[9] === "1") && /\(late\)$/.test(lp.message), ll);
  check("no page errors (late)", !late.errors.length, late.errors.join(" | "));
  await late.ctx.close();
  // V3.2: every fixture game's lanes in the page (Game > Players, every tab, every game): 5 headers at the game length,
  // none red, one input per player; then the lane invariants offline on the fixture and on tonight's file
  const SD2 = JSON.parse(fs.readFileSync(path.join(FIX, "team_stints.json")));
  const all = await open(browser, 1280, {}), seen = [];
  for (const t of Object.keys(SD2.teams)) {
    await tab(all.pg, t);
    for (let gi = 0; gi < 40; gi++) {
      seen.push(await all.pg.evaluate(t => { const T = document.querySelector('.team[data-team="' + t + '"]');
        const ids = [...T.querySelectorAll(".it [data-j]")].map(i => i.dataset.j);
        return [t + " " + (T.querySelector(".gnav .gt") || {}).textContent, [...T.querySelectorAll(".it tr.lh")].map(r => [r.querySelector(".lt").textContent, r.classList.contains("bad")]),
          new Set(ids).size === ids.length, /Lanes unavailable|No play-by-play/.test(T.textContent), T.querySelectorAll(".it .ax").length]; }, t));
      const nx = '.team[data-team="' + t + '"] [data-gi][data-d="1"]';
      if (await all.pg.evaluate(s => !document.querySelector(s) || document.querySelector(s).disabled, nx)) break;
      await all.pg.click(nx);
    }
  }
  const okG = ([, lh, one, fb]) => one && (fb ? !lh.length : lh.length === 5 && lh.every(x => x[0] === lh[0][0] && !x[1] && ["40.0", "45.0", "50.0", "55.0"].includes(x[0])));
  const cl = seen.filter(x => !x[3]);
  check("V3.2: every fixture game in the page (" + seen.length + ", " + cl.length + " with clean lanes): 5 lane headers at the game length (" + [...new Set(cl.map(x => x[1][0][0]))].join(", ") + "), none red, one input row per player; the rest no lanes",
    cl.length > 20 && seen.every(okG), JSON.stringify(seen.filter(x => !okG(x)).slice(0, 3)));
  const axN = cl.reduce((a, x) => a + x[4], 0), axF = Object.values(SD2.teams).reduce((a, v) => a + v.games.filter(g => g.five_ok).reduce((b, g) => b + g.lanes.flat().filter(x => x[4]).length, 0), 0);
  check("V3.3: the guessed pairings still show: " + axN + " ≈ rows over the clean games paged (the file has " + axF + " ≈ segments)", axN > 0 && axF > 0, [axN, axF]);
  check("no page errors (all games)", !all.errors.length, all.errors.join(" | "));
  await all.ctx.close();
  // The lane editor (Jon via the hub, 2026-12-18; manual build), ASU's latest fixture game
  {
    const LE = require(path.join(ROOT, "scripts/dk_lane_edit.js")), G0 = SD2.teams.ASU.games[0], TT = LE.len(G0.nOT), ev = G0.event, DK = "dkshadow:lanes:ASU:" + ev;
    const T = '.team[data-team="ASU"]', seed = LE.seed(G0), benchKeys = new Set(seed[5].map(LE.key));
    const laneOf = x => G0.lanes.findIndex(l => l.some(y => LE.key(y) === LE.key(x) && y[2] === x[2] && y[3] === x[3]));
    const store = {}, E = await open(browser, 1280, { store }), pg = E.pg;
    const st = p => p.evaluate(() => { const T = document.querySelector('.team[data-team="ASU"]'), lk = T.querySelector("[data-elock]"), bh = T.querySelector("tr.lh.bench");
      return { on: !!T.querySelector(".edbar.on"), editBtn: !!T.querySelector("[data-edit]"), lock: lk ? !lk.disabled : null, amb: T.querySelectorAll("tr.lh.amb").length, red: T.querySelectorAll("tr.lh.bad").length,
        ov: T.querySelectorAll(".tl s.ov").length, bench: bh ? bh.textContent : null, drag: T.querySelectorAll("tr[data-drag]").length, unlock: !!T.querySelector("[data-eunlock]"),
        chip: [...T.querySelectorAll(".gnav .lk")].map(e => e.textContent).join(","), gst: [...T.querySelectorAll(".gst button")].map(e => e.className + "|" + e.textContent),
        why: (T.querySelector(".edbar") || {}).textContent || "", pick: !!T.querySelector(".pick"), msg: (T.querySelector("[data-lanesave]") || {}).textContent || "" }; });
    const laneRows = p => p.evaluate(() => [...document.querySelectorAll('.team[data-team="ASU"] .it tr')].filter(r => r.classList.contains("lh") || r.classList.contains("lg"))
      .map(r => r.classList.contains("lh") ? "|" + r.dataset.lane : r.querySelector(".pl").lastChild.textContent + " " + r.querySelector(".mn").textContent).join(","));
    const perLane = p => p.evaluate(() => [0, 1, 2, 3, 4, 5].map(li => document.querySelectorAll('.team[data-team="ASU"] tr[data-drag][data-drop="' + li + '"]').length));
    await tab(pg, "ASU");
    // 0. the editor is off by default: Game > Players shows the automatic lanes (≈ and all), "Edit lanes" opens the builder
    const off = await st(pg);
    check("lane editor: off by default: the automatic lanes (5 at the game length, no bench, no game statuses), an Edit lanes button",
      !off.on && off.editBtn && off.bench === null && !off.gst.length && off.amb === 0 && off.red === 0 && off.drag === 0, JSON.stringify(off));
    await pg.click('[data-edit="ASU"]'); await pg.waitForSelector(T + " .edbar.on");
    // 1. a fresh game: starters in lanes 1-5, the rest on the bench, always in edit, Lock off
    const s0 = await st(pg), pl0 = await perLane(pg);
    check("lane editor: opened, a fresh game: the 5 starters, one per lane, everyone else on Bench, unassigned (" + benchKeys.size + "), no chip",
      s0.on && s0.editBtn && pl0.slice(0, 5).every(n => n === 1) && pl0[5] === benchKeys.size && new RegExp("Bench, unassigned · " + benchKeys.size + " players").test(s0.bench) && s0.chip === "", JSON.stringify([s0, pl0]));
    check("lane editor: fresh, every lane amber (time open), none red, Lock disabled; the game nav marks it blank", s0.amb === 5 && s0.red === 0 && s0.lock === false && /lane 1: [\d.]+ min open/.test(await pg.textContent(T + " tr.lh[data-lane='0']")) && /blank on/.test(s0.gst[0]), JSON.stringify(s0));
    // 2. build by hand: tap each bench segment, then its lane (the file's lanes are one complete build)
    let cur = seed, steps = 0;
    const place = async (n) => { for (let i = 0; i < n && cur[5].length; i++) { const li = laneOf(cur[5][0]); await pg.click(T + ' [data-stint="5:0"]'); await pg.click(T + ' .pick [data-mvs="' + li + '"]'); cur = LE.moveStint(cur, 5, 0, li); steps++; } };
    await place(Math.floor(seed[5].length / 2));
    const s1 = await st(pg);
    check("lane editor: half built (" + steps + " stints placed): Lock still disabled, a draft chip, the nav marks it draft, saved in this browser", s1.lock === false && /draft/.test(s1.chip) && /draft on/.test(s1.gst[0]) && (await pg.evaluate(k => localStorage.getItem(k) != null, DK)), JSON.stringify(s1));
    // drag: a bench row (his whole remaining game) into lane 1 overlaps; Undo; one placed bar dragged back to Bench
    const bk = await pg.evaluate(() => (document.querySelector('.team[data-team="ASU"] tr[data-drag][data-drop="5"]') || {}).dataset.drag);
    const half = await laneRows(pg);
    await pg.dragAndDrop(T + ' tr[data-drag="' + bk + '"][data-drop="5"]', T + ' tr.lh[data-lane="0"]');
    const s2 = await st(pg);
    check("lane editor: dragging a bench row into a lane moves his whole bench game there (that lane red, overlap hatched)", s2.red >= 1 && s2.ov > 0 && !(await pg.$(T + ' tr[data-drag="' + bk + '"][data-drop="5"]')), JSON.stringify(s2));
    await pg.click('[data-eundo="ASU"]');
    check("lane editor: Undo puts it back", (await laneRows(pg)) === half);
    const placed = await pg.evaluate(() => { const b = [...document.querySelectorAll('.team[data-team="ASU"] tr[data-drag]:not([data-drop="5"]) [data-stint]')].find(i => !i.closest("tr").querySelector(".tag")); return b ? b.dataset.stint : null; });
    await pg.dragAndDrop(T + ' [data-stint="' + placed + '"]', T + ' tr.lh.bench');
    const s3 = await st(pg);
    check("lane editor: dragging one placed bar back to Bench takes just that stint out (its lane open again)", s3.amb >= s1.amb && (await laneRows(pg)) !== half, JSON.stringify(s3));
    await pg.click('[data-eundo="ASU"]');
    // 3. the draft survives switching games and a reload
    await pg.click(T + ' .gst [data-i="1"]');
    const s4 = await st(pg);
    check("lane editor: another game opens fresh (its own blank build), the first still marked draft in the nav", /blank on/.test(s4.gst[1]) && /draft/.test(s4.gst[0]) && s4.chip === "", JSON.stringify(s4.gst));
    await pg.click(T + ' .gst [data-i="0"]');
    check("lane editor: back to the first game: the half build as he left it", (await laneRows(pg)) === half);
    await pg.reload(); await pg.waitForSelector(".team [data-j]"); await tab(pg, "ASU"); await pg.click('[data-edit="ASU"]'); await pg.waitForSelector(T + " .edbar.on");
    check("lane editor: after a reload: the same half build, still a draft", (await laneRows(pg)) === half && /draft/.test((await st(pg)).chip));
    // 4. finish, then Lock
    await place(cur[5].length);
    const s5 = await st(pg);
    check("lane editor: the full manual build (" + steps + " stints): every lane the game length, nothing red or amber, bench empty, Lock enabled",
      s5.lock === true && s5.red === 0 && s5.amb === 0 && /Bench, unassigned · empty/.test(s5.bench) && /ready to lock/.test(s5.why) && LE.ready(cur, TT) && LE.check(cur.slice(0, 5), TT).ok, JSON.stringify(s5));
    const built = await laneRows(pg);
    await pg.click('[data-elock="ASU"]');
    await pg.waitForFunction(() => /saved|not saved/.test((document.querySelector('[data-lanesave="ASU"]') || {}).textContent || ""));
    const s6 = await st(pg), lp = E.lanePuts[0];
    check("lane editor: Lock it in writes shadow_lanes/ASU.json with that game's lanes as built (5 lanes, the invariant holds)", E.lanePuts.length === 1 && lp.path === "shadow_lanes/ASU.json" && lp.doc.team === "ASU" &&
      lp.doc.games[ev].lanes.length === 5 && LE.check(LE.unpack(lp.doc.games[ev].lanes), TT).ok && LE.same(LE.unpack(lp.doc.games[ev].lanes), cur.slice(0, 5)) && /^shadow lanes: ASU lock/.test(lp.body.message), lp && JSON.stringify(lp.doc).slice(0, 300));
    check("lane editor: locked: read-only (no drag, no edit bar, Unlock only), a locked chip, the nav marks it locked, the draft cleared",
      /locked/.test(s6.chip) && !s6.on && s6.drag === 0 && s6.unlock && /locked/.test(s6.gst[0]) && (await pg.evaluate(k => localStorage.getItem(k) == null, DK)), JSON.stringify(s6));
    check("lane editor: locking wrote nothing else (no minutes save, the save line untouched)", E.puts.length === 0 && (await pg.textContent("#saveLine")) === "");
    // 5. a new page on the same sync repo: the lock reads back; Unlock brings it back as the draft
    const E2 = await open(browser, 1280, { store });
    await tab(E2.pg, "ASU"); await E2.pg.click('[data-edit="ASU"]'); await E2.pg.waitForSelector(T + " .gnav .lk");
    const r2 = await st(E2.pg);
    check("lane editor: reopened, the locked game reads back read-only with his lanes", /locked/.test(r2.chip) && r2.drag === 0 && r2.unlock, JSON.stringify(r2));
    const nx = await E2.pg.evaluate(() => (document.querySelector('.team[data-team="ASU"] [data-enext]') || {}).dataset);
    await E2.pg.click('[data-eunlock="ASU"]');
    await E2.pg.waitForFunction(() => /saved/.test((document.querySelector('[data-lanesave="ASU"]') || {}).textContent || ""));
    const r3 = await st(E2.pg);
    check("lane editor: Unlock writes the file without that game and brings his build back as the draft (editable, complete, Lock enabled)",
      E2.lanePuts.length === 1 && !(ev in E2.lanePuts[0].doc.games) && r3.on && r3.lock === true && /draft/.test(r3.chip) && (await laneRows(E2.pg)) === built, JSON.stringify(r3));
    await E2.pg.click('[data-enext="ASU"]');
    check("lane editor: Next unlocked game jumps to the next game with lanes and no lock", /on/.test((await st(E2.pg)).gst[1] || ""), (await st(E2.pg)).gst);
    check("no page errors (lane editor)", !E.errors.length && !E2.errors.length, E.errors.concat(E2.errors).join(" | "));
    await E.ctx.close(); await E2.ctx.close();
    // a failed lane save never touches the minutes save (a complete draft in this browser, so Lock is on)
    const csvOf = p => Buffer.from(p.content, "base64").toString("utf8").trim().split("\n").map(l => l.split(",").filter((_, i) => i !== 10).join(","));
    const C = await open(browser, 1280, {});
    await C.pg.click("#save"); await C.pg.waitForFunction(() => /Saved|Not saved/.test(document.querySelector("#saveLine").textContent));
    const F = await open(browser, 1280, { lanePutStatus: 500, drafts: { [DK]: LE.pack(G0.lanes.concat([[]])) } });
    await tab(F.pg, "ASU"); await F.pg.click('[data-edit="ASU"]'); await F.pg.click('[data-elock="ASU"]');
    await F.pg.waitForFunction(() => /not saved/.test((document.querySelector('[data-lanesave="ASU"]') || {}).textContent || ""));
    const fm = await F.pg.textContent('[data-lanesave="ASU"]'), stillEd = await F.pg.evaluate(() => !!document.querySelector('.team[data-team="ASU"] .edbar.on'));
    await F.pg.click("#save"); await F.pg.waitForFunction(() => /Saved|Not saved/.test(document.querySelector("#saveLine").textContent));
    check("lane editor: a lane save that fails says so (minutes unaffected) and keeps his edits open", /not saved: save failed \(500\)\. Your minutes are unaffected/.test(fm) && stillEd, fm);
    check("... and the minutes save after it goes through, the same CSV as a page that never touched the lanes", F.puts.length === 1 && C.puts.length === 1 && /^Saved /.test(await F.pg.textContent("#saveLine")) &&
      JSON.stringify(csvOf(F.puts[0])) === JSON.stringify(csvOf(C.puts[0])) && F.puts[0].message === C.puts[0].message, [F.puts.length, await F.pg.textContent("#saveLine")]);
    await C.ctx.close(); await F.ctx.close();
    for (const w of [390, 1280]) {
      const O = await open(browser, w, {});
      await tab(O.pg, "ASU"); await O.pg.click('[data-edit="ASU"]'); await O.pg.click(T + ' [data-stint="5:0"]');
      const o = await O.pg.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth, !!document.querySelector(".pick"), !!document.querySelector(".gst")]);
      check(w + " px: lane editor (bar, game statuses, bench, stint picker open): no horizontal overflow", o[0] <= o[1] && o[2] && o[3], o);
      await O.ctx.close();
    }
  }
  // Jon via the hub, 2026-12-18 evening: starts in the last 10, the tonight table sorted by Ours / GJ, halftime and OT dividers
  {
    const TG = JSON.parse(fs.readFileSync(path.join(FIX, "team_games.json"))), ST = JSON.parse(fs.readFileSync(path.join(FIX, "team_stints.json")));
    const want = id => { let n = 0, m = 0; TG.teams.ASU.games.slice(0, 10).forEach(g => { const p = g.p[id]; if (p && p[0] > 0) { m++; if (p[1]) n++; } }); return m ? n + "/" + m : ""; };
    const K = await open(browser, 1280, { local: true }), pg = K.pg, T = '.team[data-team="ASU"]';
    await tab(pg, "ASU");
    // starts: every S chip in Game > Players carries his N/M; the tonight table (Player view) has the chip on every name; the picked player's once
    const gs = await pg.evaluate(t => [...document.querySelectorAll(t + ' .it .tag[title="started this game"]')].map(x => { const r = x.closest("tr"), id = (r.querySelector("[data-sel]") || {}).dataset; return [id ? id.sel : null, (x.nextElementSibling || {}).textContent || ""]; }), T);
    check("starts: every S chip in Game > Players shows his starts in the last 10 (" + gs.length + " chips, e.g. " + (gs[0] || [])[1] + ")", gs.length >= 5 && gs.every(([id, tx]) => !id || tx === want(id)), JSON.stringify(gs));
    await pg.click(T + ' [data-v="player"]');
    const tn = await pg.evaluate(t => [...document.querySelectorAll(t + " table.tonight tbody tr")].filter(r => r.querySelector("[data-j]")).map(r => { const c = r.querySelector("[data-starts]");
      return [r.querySelector("[data-j]").dataset.j, c ? c.textContent : "", r.classList.contains("out"), +r.querySelector(".ours").textContent || 0, +r.querySelector(".gj").textContent || 0]; }), T);
    check("starts: the tonight table shows S N/M on every name he has games for (" + tn.filter(r => r[1]).length + " of " + tn.length + "; N/M when under 10 games)",
      tn.length >= 8 && tn.every(([id, tx]) => tx === (want(id) ? "S " + want(id) : "")) && tn.some(r => /\/(\d)$/.test(r[1])) && tn.some(r => /\/10$/.test(r[1])), JSON.stringify(tn.map(r => r.slice(0, 2))));
    const pk = await pg.evaluate(t => [document.querySelector(t + " [data-pp]").value, document.querySelectorAll(t + " .gnav [data-starts]").length, (document.querySelector(t + " .gnav [data-starts]") || {}).textContent], T);
    check("starts: once beside the picked player's name in Player view (" + pk[2] + ")", pk[1] === 1 && pk[2] === "S " + want(pk[0]), JSON.stringify(pk));
    // sort: Ours desc by default, Out at the bottom; Ours again = asc; GJ = GJ desc; remembered after a reload
    const ord = rows => { const live = rows.filter(r => !r[2]), out = rows.filter(r => r[2]); return { live, outLast: rows.slice(live.length).every(r => r[2]) && out.length === rows.length - live.length }; };
    const tnow = () => pg.evaluate(t => [...document.querySelectorAll(t + " table.tonight tbody tr")].filter(r => r.querySelector("[data-j]")).map(r =>
      [r.querySelector("[data-j]").dataset.j, "", r.classList.contains("out"), +r.querySelector(".ours").textContent || 0, +(r.querySelector(".gj").textContent) || 0]), T);
    const mono = (a, i, d) => a.every((r, j) => !j || (r[i] - a[j - 1][i]) * d >= 0);
    const o0 = ord(await tnow()), hdr0 = await pg.textContent(T + " table.tonight thead");
    check("sort: default Ours ▼ (high to low), Out rows at the bottom", mono(o0.live, 3, -1) && o0.outLast && /Ours▼/.test(hdr0) && (await tnow()).some(r => r[2]), hdr0);
    await pg.click(T + ' th[data-sort="ours"]');
    const o1 = ord(await tnow());
    check("sort: Ours again flips it to ▲ (low to high), Out still at the bottom", mono(o1.live, 3, 1) && o1.outLast && /Ours▲/.test(await pg.textContent(T + " table.tonight thead")));
    // GJ: give the fixture's players a GJ number so the order is visible (the page reads GJ from his stored source file)
    await pg.evaluate(() => { S.rows.forEach((r, i) => { S.gj[r.id] = (i * 7) % 23; }); render(); });
    await pg.click(T + ' [data-reveal="ASU"]');        // GJ blind (2026-12-21): the GJ column shows after the reveal
    await pg.click(T + ' th[data-sort="gj"]');
    const o2 = ord(await tnow());
    check("sort: GJ ▼ orders by GJ, high to low; Out still at the bottom", mono(o2.live, 4, -1) && o2.outLast && /GJ▼/.test(await pg.textContent(T + " table.tonight thead")) && new Set(o2.live.map(r => r[4])).size > 3, JSON.stringify(o2.live.map(r => r[4])));
    await pg.reload(); await pg.waitForSelector(".team [data-j]"); await tab(pg, "ASU"); await pg.click(T + ' [data-v="player"]');
    check("sort: remembered in this browser after a reload (GJ ▼)", /GJ▼/.test(await pg.textContent(T + " table.tonight thead")) && (await pg.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem("dkshadow:sort"))))) === '{"k":"gj","d":-1}');
    // dividers: Player view rows share one scale (halftime at one x), OT starts marked, labels on the first timeline only
    const nOTs = ST.teams.ASU.games.slice(0, 7).filter(g => g.pbp).map(g => g.nOT || 0), Tsc = Math.max(...nOTs.map(n => 2400 + 300 * n));
    const dv = await pg.evaluate(t => { const tb = document.querySelector(t + " table.tlt"), tls = [...tb.querySelectorAll(".tl")];
      return { h: tls.map(x => (x.querySelector("b.h") || {}).style ? x.querySelector("b.h").style.left : null), ot: tb.querySelectorAll("b.ot").length, lab: tls.map(x => x.classList.contains("lab")),
        l1: [...tls[0].querySelectorAll("b")].map(b => b.dataset.l), w: getComputedStyle(tls[0].querySelector("b.h")).width, after: getComputedStyle(tls[0].querySelector("b.h"), "::after").content }; }, T);
    const hx = (1200 / Tsc * 100);
    check("dividers: Player view: a halftime line on every row at one x (" + hx.toFixed(2) + "%, the longest game's scale), " + nOTs.reduce((a, n) => a + n, 0) + " OT line(s), 2 px",
      dv.h.length === nOTs.length && dv.h.every(x => Math.abs(parseFloat(x) - hx) < 0.01) && dv.ot === nOTs.reduce((a, n) => a + n, 0) && dv.w === "2px", JSON.stringify(dv));
    check("dividers: the H / OT labels on the first row only", dv.lab[0] && dv.lab.slice(1).every(x => !x) && dv.l1[0] === "H" && /"H"/.test(dv.after), JSON.stringify(dv));
    await pg.click(T + ' [data-v="game"]');
    const otG = ST.teams.ASU.games.findIndex(g => g.nOT && g.five_ok);
    await pg.evaluate(([t, i]) => { S.gi[t] = i; render(); }, ["ASU", otG]);
    const dg = await pg.evaluate(t => { const tb = document.querySelector(t + " table.it"), tls = [...tb.querySelectorAll(".tl")]; return [tls.length, tls.every(x => x.querySelector("b.h") && x.querySelector("b.ot")), tls[0].classList.contains("lab"), tls.filter(x => x.classList.contains("lab")).length]; }, T);
    check("dividers: Game > Players (an OT game): every row has the halftime and OT lines, labels on the first", dg[0] > 5 && dg[1] && dg[2] && dg[3] === 1, JSON.stringify(dg));
    const sel1 = await pg.evaluate(t => document.querySelector(t + " .it .pl[data-sel]").dataset.sel, T);
    await pg.click(T + ' .it .pl[data-sel="' + sel1 + '"]');
    const ds = await pg.evaluate(() => { const p = document.querySelector(".selp"), tls = [...p.querySelectorAll(".tl")]; return [tls.length, tls.every(x => x.querySelector("b.h")), tls[0].classList.contains("lab"), !!p.querySelector(".selh [data-starts]")]; });
    check("dividers: the stacked log too (halftime on every row, labels on its first); its header shows his starts", ds[0] > 3 && ds[1] && ds[2] && ds[3], JSON.stringify(ds));
    // position chips (Jon via the hub, 20:49Z): ESPN's position from his latest game on file, else DK's; the tonight table, the picker, the stack header
    const espnPos = id => { for (const g of ST.teams.ASU.games) { const p = g.p && g.p[id]; if (p && p[4]) return p[4]; } return null; };
    const MORp = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_morning.json"))).slates.find(x => String(x.draft_group_id) === "158001").players;
    const wantPos = id => espnPos(id) || ((MORp[id] || {}).position || "").charAt(0);
    await pg.click(T + ' [data-v="player"]');
    const pc = await pg.evaluate(t => [...document.querySelectorAll(t + " table.tonight tbody tr")].filter(r => r.querySelector("[data-j]")).map(r => {
      const c = r.querySelector("td.pl [data-pos]"); return [r.querySelector("[data-j]").dataset.j, c ? c.textContent : "", c ? c.previousSibling && c.previousSibling.nodeType === 3 : false]; }), T);
    check("position: every tonight-table name has its G/F/C chip right after the name (ESPN's, else DK's)", pc.length >= 8 && pc.every(([id, p, afterName]) => p === wantPos(id) && /^[GFC]$/.test(p) && afterName), JSON.stringify(pc));
    const pp = await pg.evaluate(t => { const g = document.querySelector(t + " .gnav"); return [g.querySelector("[data-pp]").value, (g.querySelector("[data-pos]") || {}).textContent, !!(g.querySelector("[data-starts]") && g.querySelector("[data-starts]").nextElementSibling === g.querySelector("[data-pos]"))]; }, T);
    check("position: the Player-view picker shows his chip beside the starts chip (" + pp[1] + ")", pp[1] === wantPos(pp[0]) && pp[2], JSON.stringify(pp));
    await pg.click(T + ' [data-v="game"]');
    const sp = await pg.evaluate(() => [...document.querySelectorAll(".selp")].map(d => [d.dataset.selp, (d.querySelector(".selh [data-pos]") || {}).textContent]));
    check("position: each stacked log's header shows his chip", sp.length >= 1 && sp.every(([id, p]) => p === wantPos(id)), JSON.stringify(sp));
    // lines (Jon via the hub, 21:00Z): tonight's line in the team header (the slate file's spread / total); each past game row
    // with its pregame spread from the team's side (analysis/cbb/dk/team_lines.json, the minutes card's source), the result
    // green / red / grey by the cover, "–" with no line
    const LN = JSON.parse(fs.readFileSync(path.join(ROOT, "analysis/cbb/dk/team_lines.json"))).teams;
    const fmt = x => x == null ? "–" : x === 0 ? "PK" : (x > 0 ? "+" : "−") + Math.abs(x);
    const h0 = await pg.evaluate(t => (document.querySelector(t + " .thd [data-line]") || {}).textContent || "", T);
    await pg.evaluate(() => { S.rows.forEach(r => { if (r.team === "ASU") { r.spread = -3.5; r.ou = 150.5; } }); render(); });
    const h1 = await pg.evaluate(t => (document.querySelector(t + " .thd [data-line]") || {}).textContent || "", T);
    check("lines: the team header shows tonight's line from the slate file (" + h1 + "), nothing when the file has none", h0 === "" && h1 === "· ASU −3.5 · O/U 150.5 · implied 77", JSON.stringify([h0, h1]));
    await pg.click(T + ' [data-v="player"]');
    const gsA = ST.teams.ASU.games.slice(0, 7), lineOf = g => (LN.ASU || []).find(x => x[0] === g.date);
    const want7 = gsA.map(g => { const l = lineOf(g), mg = g.score - g.opp_score; return [fmt(l ? l[2] : null), l ? (mg + l[2] > 0 ? "cv" : mg + l[2] < 0 ? "nc" : "push") : "", (mg > 0 ? "W +" : "L −") + Math.abs(mg)]; });
    const got7 = await pg.evaluate(t => [...document.querySelectorAll(t + " table.tlt tbody tr")].map(tr => { const r = tr.querySelector("td.fin .res");
      return [tr.querySelector("td.sp").firstChild.textContent, r ? r.className.replace("res", "").trim() : null, r ? r.textContent : null]; }), T);
    check("lines: each past game row in Player view: its spread (" + want7.filter(w => w[0] !== "–").length + " of " + want7.length + " on file, the rest –), the result coloured by the cover",
      JSON.stringify(got7) === JSON.stringify(want7) && want7.some(w => w[1] === "cv" || w[1] === "nc") && want7.some(w => w[0] === "–"), JSON.stringify([got7, want7]));
    await pg.click(T + ' [data-v="game"]');
    const gi1 = gsA.findIndex(g => lineOf(g));
    await pg.evaluate(([t, i]) => { S.gi[t] = i; render(); }, ["ASU", gi1]);
    const gh = await pg.evaluate(t => { const e = document.querySelector(t + " .gnav .gt"); return [e.textContent, (e.querySelector(".res") || {}).className]; }, T);
    const lg = lineOf(gsA[gi1]), mg1 = gsA[gi1].score - gsA[gi1].opp_score;
    check("lines: the Game view's game header shows the spread and the coloured result (" + gh[0].split(" (")[0] + ")", gh[0].includes(" " + fmt(lg[2]) + " · ") && gh[1] === "res " + (mg1 + lg[2] > 0 ? "cv" : mg1 + lg[2] < 0 ? "nc" : "push"), JSON.stringify(gh));
    const sk = await pg.evaluate(() => [...document.querySelectorAll(".selp tbody tr")].map(tr => [tr.querySelector("td.sp").textContent, tr.querySelector("td.fin").textContent]));
    check("lines: the stacked log rows carry the spreads too", sk.length >= 1 && sk.some(x => /^[+−]\d/.test(x[0]) && /^[WL] /.test(x[1])), JSON.stringify(sk.slice(0, 3)));
    // ESPN lines (the hub, 22:40Z): a game on none of our slates takes ESPN's DraftKings line, marked with a small "e"
    const gE = gsA.find(g => !lineOf(g)), mgE = gE.score - gE.opp_score;
    await pg.click(T + ' [data-v="player"]');
    await pg.evaluate(([d]) => { S.lines0 = S.lines.ASU; S.lines.ASU = (S.lines.ASU || []).concat([[d, "x", -2.5, 150.5, "espn"]]); render(); }, [gE.date]);
    const e1 = await pg.evaluate(([t, ev]) => { const tr = document.querySelector(t + ' table.tlt [data-ev="' + ev + '"]').closest("tr"), sp = tr.querySelector("td.sp");
      return [sp.textContent, !!sp.querySelector("sup.e"), (tr.querySelector("td.fin .res") || {}).className, tr.title, document.querySelectorAll(t + " table.tlt sup.e:not(.o)").length, [...document.querySelectorAll(t + " table.tlt tbody td.sp")].map(c => Math.round(c.firstChild.nodeType === 3 ? (() => { const r = document.createRange(); r.selectNodeContents(c.firstChild); return r.getBoundingClientRect().right; })() : 0))]; }, [T, gE.event]);
    check("lines: an ESPN line shows its spread with the small e (" + e1[0] + "), the cover from it, (ESPN) in the row's title; DK lines carry no e and their numbers end on the same edge",
      e1[0] === "−2.5e" && e1[1] && e1[2] === "res " + (mgE - 2.5 > 0 ? "cv" : mgE - 2.5 < 0 ? "nc" : "push") && / −2\.5 \(ESPN\)/.test(e1[3]) && e1[4] === 1 && e1[5].every(x => x === e1[5][0]), JSON.stringify(e1));
    await pg.evaluate(() => { S.lines.ASU = S.lines0; render(); });
    // columns, hidden games, average (Jon via the hub, 21:04Z)
    await pg.click(T + ' [data-v="player"]');
    const cols = await pg.evaluate(t => { const tb = document.querySelector(t + " table.tlt"), rows = [...tb.querySelectorAll("tbody tr")];
      const rt = sel => rows.map(r => Math.round(r.querySelector(sel).getBoundingClientRect().right));
      return { th: [...tb.querySelectorAll("thead th")].map(x => x.textContent), td: rows.map(r => r.children.length), sp: rt("td.sp"), fin: rt("td.fin"), min: rows.map(r => Math.round(r.lastChild.getBoundingClientRect().right)),
        al: ["td.sp", "td.fin"].map(s => getComputedStyle(rows[0].querySelector(s)).textAlign).concat(getComputedStyle(rows[0].lastChild).textAlign) }; }, T);
    const same = a => a.every(x => x === a[0]);
    check("columns: Player view's past games under the headers Date | Opp | Spread | Final | (timeline) | Min, every row 7 cells, Spread / Final / Min right-aligned on one edge",
      JSON.stringify(cols.th) === JSON.stringify(["", "Date", "Opp", "Spread", "Final", "", "Min"]) && cols.td.every(n => n === 7) && same(cols.sp) && same(cols.fin) && same(cols.min) && cols.al.every(a => a === "right"), JSON.stringify(cols));
    const pid = await pg.evaluate(t => document.querySelector(t + " [data-pp]").value, T);
    const f1 = x => Math.abs(x - Math.round(x)) < 0.05 ? String(Math.round(x)) : x.toFixed(1);
    const avgWant = hid => { const all = TG.teams.ASU.games.slice(0, 7), vis = all.filter(g => !hid.includes(g.event)), pl = vis.filter(g => g.p[pid] && g.p[pid][0] > 0);
      const m = pl.reduce((a, g) => a + g.p[pid][0], 0), s = pl.filter(g => g.p[pid][1]).length;
      return (pl.length ? "avg " + f1(m / pl.length) + " min · S " + s + "/" + pl.length + " · " : "") + pl.length + " game" + (pl.length === 1 ? "" : "s") + (all.length - vis.length ? " (" + (all.length - vis.length) + " hidden)" : ""); };
    const av0 = await pg.evaluate(t => document.querySelector(t + " [data-avg]").textContent, T);
    check("average: under the name, his average over the games he played, his starts among them (" + av0 + ")", av0 === avgWant([]) && /^avg \d+\.\d min · S \d+\/\d+ · \d+ games$/.test(av0), JSON.stringify([av0, avgWant([])]));
    const ev1 = await pg.evaluate(t => document.querySelector(t + " table.tlt tbody [data-hide]").dataset.ev, T);
    const csvNow = () => pg.evaluate(() => csv().replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "")), csv0 = await csvNow();
    const nBars = async () => { await pg.click(T + ' [data-v="bars"]'); const n = await pg.evaluate(t => document.querySelectorAll(t + " table.bars thead th.g").length, T); await pg.click(T + ' [data-v="player"]'); return n; };
    const b0 = await nBars();
    await pg.click(T + ' table.tlt tbody [data-hide][data-ev="' + ev1 + '"]');
    const hd1 = await pg.evaluate(([t, ev]) => ({ n: document.querySelectorAll(t + " table.tlt tbody tr").length, there: !!document.querySelector(t + ' table.tlt [data-ev="' + ev + '"]'), ls: localStorage.getItem("dkshadow:hide:ASU"),
      avg: document.querySelector(t + " [data-avg]").textContent, btn: (document.querySelector(t + " [data-showhid]") || {}).textContent }), [T, ev1]);
    check("hide: × drops that game from Player view (7 → 6 rows), stored per team and game, the average redone without it (" + hd1.avg + "), Show hidden (1)",
      hd1.n === 6 && !hd1.there && hd1.ls === JSON.stringify({ [ev1]: 1 }) && hd1.avg === avgWant([ev1]) && / \(1 hidden\)$/.test(hd1.avg) && hd1.btn === "Show hidden (1)", JSON.stringify([hd1, avgWant([ev1])]));
    const b1 = await nBars();
    await pg.click(T + ' [data-v="game"]');
    const gv1 = await pg.evaluate(t => document.querySelector(t + " .gnav .gt").textContent, T);
    const sk1 = await pg.evaluate(ev => [...document.querySelectorAll(".selp")].map(d => [d.querySelectorAll("tbody tr").length, !!d.querySelector('[data-ev="' + ev + '"]'), / \(1 hidden\)/.test(d.querySelector(".selh [data-avg]").textContent)]), ev1);
    check("hide: gone from Bars (" + b0 + " → " + b1 + " columns), the Game view's list (of 6) and the stacked logs, whose headers carry the average",
      b0 === 7 && b1 === 6 && /of 6\)/.test(gv1) && sk1.length >= 1 && sk1.every(x => x[0] === 6 && !x[1] && x[2]), JSON.stringify([b0, b1, gv1, sk1]));
    check("hide: no effect on the CSV (its save time aside)", (await csvNow()) === csv0 && csv0.split("\n").length > 10);
    await pg.reload(); await pg.waitForSelector(".team [data-j]"); await tab(pg, "ASU"); await pg.click(T + ' [data-v="player"]');
    check("hide: remembered after a reload", (await pg.evaluate(t => document.querySelectorAll(t + " table.tlt tbody tr").length, T)) === 6);
    await pg.click(T + " [data-showhid]");
    const sh = await pg.evaluate(([t, ev]) => { const r = document.querySelector(t + ' table.tlt [data-ev="' + ev + '"]'); return { n: document.querySelectorAll(t + " table.tlt tbody tr").length, hid: r && r.closest("tr").classList.contains("hid"), op: r && getComputedStyle(r.closest("tr").querySelector("td")).opacity, b: r && r.textContent, btn: document.querySelector(t + " [data-showhid]").textContent, avg: document.querySelector(t + " [data-avg]").textContent }; }, [T, ev1]);
    const b2 = await nBars();
    check("hide: Show hidden brings it back greyed with unhide (↺); the average still leaves it out", sh.n === 7 && sh.hid && +sh.op < 1 && sh.b === "↺" && sh.btn === "Showing hidden (1)" && sh.avg === avgWant([ev1]) && b2 === 7, JSON.stringify([sh, b2]));
    await pg.click(T + ' table.tlt [data-ev="' + ev1 + '"]');
    const un = await pg.evaluate(t => ({ btn: !!document.querySelector(t + " [data-showhid]"), ls: localStorage.getItem("dkshadow:hide:ASU"), avg: document.querySelector(t + " [data-avg]").textContent, hid: document.querySelectorAll(t + " tr.hid").length }), T);
    check("hide: unhide restores it (no hidden left, the toggle gone, the average back)", !un.btn && un.ls === "{}" && un.avg === avgWant([]) && !un.hid, JSON.stringify(un));
    for (const w of [390, 1280]) {
      await pg.setViewportSize({ width: w, height: 900 });
      const ov = await pg.evaluate(t => { const tb = document.querySelector(t + " table.tlt"); return [document.documentElement.scrollWidth <= innerWidth, tb.getBoundingClientRect().right <= innerWidth, Math.round(tb.querySelector("tbody tr .tl").getBoundingClientRect().width)]; }, T);
      check("columns: no overflow at " + w + " px (timeline " + ov[2] + " px)", ov[0] && ov[1] && ov[2] >= 80, JSON.stringify(ov));
    }
    // every chip on the page, every team tab and view, is G, F or C (the hub, 21:09Z: a chip read as "6" on Jon's phone)
    const chips = [], tabsAll = await pg.evaluate(() => [...document.querySelectorAll("[data-tab]")].map(b => b.dataset.tab));
    for (const tb of tabsAll) { await tab(pg, tb); for (const v of ["bars", "game", "player"]) { await pg.click('.team[data-team="' + tb + '"] [data-v="' + v + '"]');
      chips.push(...await pg.evaluate(() => [...document.querySelectorAll("[data-pos]")].map(c => c.textContent))); } }
    check("position: every chip on every tab and view is G, F or C (" + chips.length + " chips, " + tabsAll.length + " teams)", chips.length > 50 && chips.every(c => /^[GFC]$/.test(c)), JSON.stringify(chips.filter(c => !/^[GFC]$/.test(c))));
    check("no page errors (starts / sort / dividers)", !K.errors.length, K.errors.join(" | "));
    await K.ctx.close();
  }
  // Like tonight, tags, the 200 total, per-team Save (Jon via the hub, 2026-12-19)
  {
    const L = await open(browser, 1280, { local: true, like: true, time: "2026-12-14T20:00:00Z" }), pg = L.pg;
    const TG = JSON.parse(fs.readFileSync(path.join(FIX, "team_games.json")));
    const st = await pg.evaluate(() => ({ outBy: S.outBy, final: S.final, team: Object.fromEntries(S.rows.map(r => [r.id, r.team])) }));
    const outs = t => Object.keys(st.outBy).filter(i => st.team[i] === t && st.outBy[i] !== "none");
    const missed = (g, i) => !(g.p[i] && g.p[i][0] > 0);
    const like = t => TG.teams[t].games.filter(g => outs(t).every(i => missed(g, i)));
    check("like: on by default (the selector's Like tonight on, 5 / 7 / 10 off)", await pg.evaluate(() => [...document.querySelectorAll("#nSeg button")].map(b => b.dataset.n + (b.classList.contains("on") ? "*" : "")).join(" ")) === "like* 5 7 10");
    const teams = Object.keys(TG.teams), seen = [];
    for (const t of teams) {
      await tab(pg, t); await pg.click('.team[data-team="' + t + '"] [data-v="bars"]');
      // Show hidden is on by default (2026-12-21): the season's games all in the bars, the filtered dimmed; off for the checks below
      const on0 = await pg.evaluate(t => { const T = document.querySelector('.team[data-team="' + t + '"]'), b = T.querySelector("[data-showhid]");
        return { b: b && b.textContent, on: b && b.classList.contains("on"), cols: T.querySelectorAll(".bars thead th.g").length, flt: T.querySelectorAll(".bars thead th.g.flt").length, head: T.querySelector(".bars thead th.l").textContent }; }, t);
      const nf0 = TG.teams[t].games.length - like(t).length;
      check("show hidden " + t + ": on by default (" + on0.b + "): all " + TG.teams[t].games.length + " games in the bars, the " + nf0 + " filtered dimmed, the header counting " + like(t).length,
        nf0 === 0 ? !on0.b : (on0.on && /^Showing hidden \(0\) · filtered \(\d+\)$/.test(on0.b) && on0.cols === TG.teams[t].games.length && on0.flt === nf0 && on0.head === "Like tonight " + like(t).length), JSON.stringify(on0));
      if (on0.b) await pg.click('.team[data-team="' + t + '"] [data-showhid]');
      const k = like(t), want = k.length + " of " + TG.teams[t].games.length + " games match tonight" + (outs(t).length ? "" : " (no one Out tonight)");
      const got = await pg.evaluate(t => { const T = document.querySelector('.team[data-team="' + t + '"]');
        const rows = [...T.querySelectorAll(".bars tbody tr")].map(tr => [tr.querySelector("[data-p]").dataset.p, [...tr.querySelectorAll("td.g")].map(td => !!td.querySelector(".dnp"), ), [...tr.querySelectorAll("td.g")].map(td => !!td.querySelector(".fl"))]);
        return { line: (T.querySelector("[data-like]") || {}).textContent, head: (T.querySelector(".bars thead th.l") || {}).textContent, cols: T.querySelectorAll(".bars thead th.g").length, rows }; }, t);
      const games = k.slice().reverse();        // the bars run oldest to newest
      const flagWant = got.rows.map(([id]) => games.map(g => st.outBy[id] === "none" && missed(g, id)));
      const dnpWant = got.rows.map(([id]) => games.map(g => missed(g, id)));
      seen.push([t, outs(t).length, k.length, TG.teams[t].games.length, flagWant.flat().filter(Boolean).length]);
      check("like " + t + ": \"" + want + "\", the bars those games (\"Like tonight " + k.length + "\")", got.line === want && got.head === "Like tonight " + k.length && got.cols === k.length, JSON.stringify([got.line, got.head, got.cols, want]));
      check("like " + t + ": every DNP where he missed, a ! exactly on a player active tonight (" + flagWant.flat().filter(Boolean).length + " flags)",
        JSON.stringify(got.rows.map(r => r[1])) === JSON.stringify(dnpWant) && JSON.stringify(got.rows.map(r => r[2])) === JSON.stringify(flagWant), JSON.stringify([got.rows.slice(0, 3), flagWant.slice(0, 3)]));
    }
    console.log("REPORT like tonight on the fixture [team, outs, matching games, games, flags]: " + JSON.stringify(seen));
    check("like: on the fixture the Outs cut games (every team has an Out; none keeps all 10)", seen.some(x => x[1] && x[2] < x[3]), JSON.stringify(seen));
    // the Player view and the average on the matching games; a hidden game leaves both
    const T0 = seen.find(x => x[1] && x[2] < x[3])[0], TS = '.team[data-team="' + T0 + '"]';
    await tab(pg, T0); await pg.click(TS + ' [data-v="player"]');
    const pid = await pg.evaluate(t => document.querySelector(t + " [data-pp]").value, TS);
    const f1 = x => Math.abs(x - Math.round(x)) < 0.05 ? String(Math.round(x)) : x.toFixed(1);
    const avgWant = hid => { const all = like(T0), vis = all.filter(g => !hid.includes(g.event)), pl = vis.filter(g => g.p[pid] && g.p[pid][0] > 0);
      const m = pl.reduce((a, g) => a + g.p[pid][0], 0), s = pl.filter(g => g.p[pid][1]).length;
      return (pl.length ? "avg " + f1(m / pl.length) + " min · S " + s + "/" + pl.length + " · " : "") + pl.length + " game" + (pl.length === 1 ? "" : "s") + (all.length - vis.length ? " (" + (all.length - vis.length) + " hidden)" : ""); };
    const pv = () => pg.evaluate(t => ({ n: document.querySelectorAll(t + " table.tlt tbody tr").length, dates: [...document.querySelectorAll(t + " table.tlt tbody td.dt")].map(x => x.textContent), avg: document.querySelector(t + " [data-avg]").textContent }), TS);
    const p0 = await pv(), dWant = like(T0).map(g => g.date.slice(5).replace("-", "/"));
    check("like " + T0 + ": Player view lists the matching games newest first, the average over them (" + p0.avg + ")", p0.n === like(T0).length && JSON.stringify(p0.dates) === JSON.stringify(dWant) && p0.avg === avgWant([]), JSON.stringify([p0, dWant, avgWant([])]));
    const ev = like(T0)[0].event;
    await pg.click(TS + ' table.tlt [data-hide][data-ev="' + ev + '"]');
    const p1 = await pv();
    check("like " + T0 + ": hiding one leaves the list and the average (" + p1.avg + ")", p1.n === like(T0).length - 1 && p1.avg === avgWant([ev]), JSON.stringify([p1, avgWant([ev])]));
    await pg.click(TS + ' table.tlt [data-showhid], ' + TS + ' [data-showhid]'); await pg.click(TS + ' table.tlt [data-hide][data-ev="' + ev + '"]'); await pg.click(TS + ' [data-showhid]').catch(() => {});
    // filtered games (Jon via the hub, 2026-12-21): out by default like hidden ones; Show hidden brings them back dimmed with a
    // "filtered" tag and a +; + adds one (stored "in" with the hide state), the average and the count line take it; − undoes it
    const nf = TG.teams[T0].games.length - like(T0).length;
    const sh0 = await pg.evaluate(t => (document.querySelector(t + " [data-showhid]") || {}).textContent, TS);
    check("filtered: out of the list by default; the toggle counts them (" + sh0 + ")", sh0 === "Show hidden (0) · filtered (" + nf + ")", sh0);
    await pg.click(TS + " [data-showhid]");
    const fv = await pg.evaluate(t => { const rows = [...document.querySelectorAll(t + " table.tlt tbody tr")];
      return { n: rows.length, flt: rows.filter(r => r.classList.contains("flt")).length, tag: rows.filter(r => r.classList.contains("flt") && /filtered/.test(r.querySelector("td.op").textContent) && r.querySelector("[data-incl]")).length,
        op: rows.filter(r => r.classList.contains("flt")).map(r => getComputedStyle(r.querySelector("td")).opacity)[0], hid: rows.filter(r => r.classList.contains("hid")).length, avg: document.querySelector(t + " [data-avg]").textContent }; }, TS);
    check("filtered: Show hidden lists the whole season, the " + nf + " filtered dimmed with the tag and a +; the average still leaves them out",
      fv.n === TG.teams[T0].games.length && fv.flt === nf && fv.tag === nf && +fv.op < 1 && fv.hid === 0 && fv.avg === avgWant([]), JSON.stringify(fv));
    const addG = TG.teams[T0].games.find(g => !like(T0).includes(g) && g.p[pid] && g.p[pid][0] > 0);
    await pg.click(TS + ' [data-incl][data-ev="' + addG.event + '"]');
    const avgAdd = (() => { const all = like(T0).concat([addG]), pl = all.filter(g => g.p[pid] && g.p[pid][0] > 0), m = pl.reduce((x, g) => x + g.p[pid][0], 0), st = pl.filter(g => g.p[pid][1]).length;
      return "avg " + f1(m / pl.length) + " min · S " + st + "/" + pl.length + " · " + pl.length + " games"; })();
    const ad = await pg.evaluate(([t, tm, ev]) => ({ avg: document.querySelector(t + " [data-avg]").textContent, line: document.querySelector("[data-like]").textContent, ls: JSON.parse(localStorage.getItem("dkshadow:hide:" + tm))[ev],
      row: (() => { const b = document.querySelector(t + ' [data-unincl][data-ev="' + ev + '"]'), r = b && b.closest("tr"); return r ? [r.className, r.querySelector("td.op .tag.ad") ? 1 : 0] : null; })(), sh: document.querySelector(t + " [data-showhid]").textContent }), [TS, T0, addG.event]);
    check("filtered: + adds the " + addG.date + " game: the average takes it (" + ad.avg + "), the line says +1 added, stored \"in\", the row undimmed with − to undo",
      ad.avg === avgAdd && ad.line === like(T0).length + " of " + TG.teams[T0].games.length + " games match tonight +1 added" && ad.ls === "in" && ad.row && ad.row[0] === "" && ad.row[1] === 1 && /filtered \(/.test(ad.sh) && ad.sh.includes("(" + (nf - 1) + ")"), JSON.stringify([ad, avgAdd]));
    await pg.click(TS + " [data-showhid]");
    const ad2 = await pg.evaluate(t => [document.querySelectorAll(t + " table.tlt tbody tr").length, document.querySelector(t + " [data-avg]").textContent], TS);
    check("filtered: with Show hidden off the added game stays in the list (" + ad2[0] + " rows)", ad2[0] === like(T0).length + 1 && ad2[1] === avgAdd, JSON.stringify(ad2));
    await pg.click(TS + " [data-showhid]"); await pg.click(TS + ' [data-unincl][data-ev="' + addG.event + '"]'); await pg.click(TS + " [data-showhid]");
    const ad3 = await pg.evaluate(([t, tm]) => [document.querySelector(t + " [data-avg]").textContent, document.querySelector("[data-like]").textContent, localStorage.getItem("dkshadow:hide:" + tm)], [TS, T0]);
    check("filtered: − takes it out again (average, line and the stored state back)", ad3[0] === avgWant([]) && !/added/.test(ad3[1]) && ad3[2] === "{}", JSON.stringify(ad3));
    // Clear (Jon via the hub, 2026-12-21): a confirm; cancel does nothing; OK sets every player on the team to 0, red, others untouched
    const before = await pg.evaluate(() => JSON.stringify(S.jon));
    pg.once("dialog", d => d.dismiss()); await pg.click('[data-clear="' + T0 + '"]');
    const cl0 = await pg.evaluate(() => JSON.stringify(S.jon));
    pg.once("dialog", d => d.accept()); await pg.click('[data-clear="' + T0 + '"]');
    const cl = await pg.evaluate(t => { const ids = S.rows.filter(r => r.team === t).map(r => r.id), others = S.rows.filter(r => r.team !== t);
      return { zero: ids.every(i => S.jon[i] === 0), inputs: [...document.querySelectorAll('.team[data-team="' + t + '"] input[data-j]')].map(x => x.value), tot: document.querySelector('.thd [data-tot="' + t + '"]').textContent,
        cls: document.querySelector('.thd [data-tot="' + t + '"]').className, tab: document.querySelector('[data-tab="' + t + '"] .tot').className, others: others.map(r => S.jon[r.id]), stored: JSON.parse(localStorage.getItem("dkshadow:" + S.slate.draft_group_id)).jon[ids[0]] }; }, T0);
    const othersBefore = JSON.parse(before), othersWant = await pg.evaluate(t => S.rows.filter(r => r.team !== t).map(r => r.id), T0);
    check("clear: cancel leaves every number as it was", cl0 === before);
    check("clear: OK sets every " + T0 + " player to 0 (" + cl.inputs.length + " inputs), the total 0 / 200 in red on the header and the tab, stored; other teams untouched",
      cl.zero && cl.inputs.length > 0 && cl.inputs.every(v => v === "0") && cl.tot === "0 / 200" && / bad$/.test(cl.cls) && / bad$/.test(cl.tab) && cl.stored === 0 &&
      JSON.stringify(cl.others) === JSON.stringify(othersWant.map(i => othersBefore[i])), JSON.stringify(cl).slice(0, 400));
    await pg.evaluate(o => { S.jon = o; render(); }, othersBefore);
    // 5 / 7 / 10 turn it off, remembered; Like tonight turns it back on
    await pg.click('#nSeg button[data-n="7"]');
    const off = await pg.evaluate(t => ({ like: !!document.querySelector(t + " [data-like]"), fl: document.querySelectorAll("#games .fl").length, ls: localStorage.getItem("dkshadow:like"), n: document.querySelectorAll(t + " table.tlt tbody tr").length }), TS);
    check("like: 7 turns it off (no count line, no flags, the last 7, stored)", !off.like && off.fl === 0 && off.ls === "false" && off.n === Math.min(7, TG.teams[T0].games.length), JSON.stringify(off));
    await pg.reload(); await pg.waitForSelector(".team [data-j]");
    const rl = await pg.evaluate(() => [...document.querySelectorAll("#nSeg button.on")].map(b => b.dataset.n).join());
    await pg.click('#nSeg button[data-n="like"]');
    const on2 = await pg.evaluate(() => [localStorage.getItem("dkshadow:like"), [...document.querySelectorAll("#nSeg button.on")].map(b => b.dataset.n).join()]);
    check("like: off is remembered after a reload; Like tonight turns it back on", rl === "7" && on2[0] === "true" && on2[1] === "like", JSON.stringify([rl, on2]));
    const shr = await pg.evaluate(() => JSON.parse(localStorage.getItem("dkshadow:showhid") || "{}"));
    check("show hidden: turned off per team and remembered across the reload (" + JSON.stringify(shr) + ")", seen.filter(x => x[2] < x[3]).every(x => shr[x[0]] === false), JSON.stringify(shr));
    // tonight's tags: OUT exactly on Out tonight, bench 0 exactly on an active player at 0 projected
    const rows = await rowsOf(pg), idOf = await pg.evaluate(() => Object.fromEntries(S.rows.map(r => [r.team + "|" + r.name, r.id])));
    const tagBad = rows.filter(r => { const i = idOf[r.team + "|" + r.name], out = st.outBy[i] !== "none";
      return r.tags.includes("OUT") !== out || r.tags.includes("bench 0") !== (!out && Math.round(10 * (st.final[i] || 0)) === 0) || r.tags.includes("Out"); });
    const nOut = rows.filter(r => r.tags.includes("OUT")).length, nB0 = rows.filter(r => r.tags.includes("bench 0")).length;
    check("tags: OUT on every player Out tonight (ours or his Mark: " + nOut + "), bench 0 on every active one at 0 projected (" + nB0 + "), nowhere else", !tagBad.length && nOut >= 2, JSON.stringify(tagBad.slice(0, 4)));
    // bench 0 and "no one Out" on a staged case: an active ASU player set to 0 projected, ASU's Outs cleared
    const stg = await pg.evaluate(() => { const rs = S.rows.filter(r => r.team === "ASU"), a = rs.find(r => S.outBy[r.id] === "none" && S.final[r.id] > 5);
      const keep = [S.final[a.id], Object.fromEntries(rs.map(r => [r.id, S.outBy[r.id]]))]; S.final[a.id] = 0; rs.forEach(r => { S.outBy[r.id] = "none"; }); S.team = "ASU"; S.view.ASU = "bars"; render();
      const tr = document.querySelector('.team[data-team="ASU"] .tonight [data-p="' + a.id + '"]'), out = [tr ? [...tr.querySelectorAll(".tag")].map(t => t.textContent) : null, document.querySelector('[data-like="ASU"]').textContent, document.querySelectorAll('.team[data-team="ASU"] .bars thead th.g').length];
      S.final[a.id] = keep[0]; Object.assign(S.outBy, keep[1]); render(); return out; });
    check("tags: an active player at 0 projected shows bench 0, not OUT; a team with no one Out keeps every game (" + stg[1] + ")",
      stg[0] && stg[0].includes("bench 0") && !stg[0].includes("OUT") && stg[1] === TG.teams.ASU.games.length + " of " + TG.teams.ASU.games.length + " games match tonight (no one Out tonight)" && stg[2] === TG.teams.ASU.games.length, JSON.stringify(stg));
    // the total: green at 200, red under and over
    await tab(pg, "ASU"); await pg.click('.team[data-team="ASU"] [data-v="bars"]');
    const inp = '.team[data-team="ASU"] .tonight input[data-j]', v0 = await pg.inputValue(inp), cls = () => pg.evaluate(() => [document.querySelector('.thd [data-tot="ASU"]').className, document.querySelector('[data-tab="ASU"] .tot').className, document.querySelector('[data-dev="ASU"]').className]);
    const c200 = await cls(); await pg.fill(inp, String(+v0 - 3)); const cU = await cls(); await pg.fill(inp, String(+v0 + 3)); const cO = await cls(); await pg.fill(inp, v0);
    check("total: green at 200, red under, red over, the tab and the (±d) the same", c200.every(c => / ok$/.test(c)) && cU.every(c => / bad$/.test(c)) && cO.every(c => / bad$/.test(c)) && !(await pg.evaluate(() => document.querySelector(".under"))), JSON.stringify([c200, cU, cO]));
    // per-team Save: ASU at 200 saves the slate's whole file to the grader's path while STC is off; STC's own Save refuses
    await tab(pg, "STC"); await pg.click('.team[data-team="STC"] [data-v="bars"]');
    const sIn = '.team[data-team="STC"] .tonight input[data-j]', s0 = await pg.inputValue(sIn); await pg.fill(sIn, String(+s0 + 4));
    await pg.click('[data-tsave="STC"]');
    const ref = await pg.textContent('[data-tsl="STC"]');
    await tab(pg, "ASU");
    const btn = await pg.evaluate(() => { const b = document.querySelector('[data-tsave="ASU"]'), r = b.getBoundingClientRect(); return [b.textContent, r.right <= innerWidth]; });
    await pg.click('[data-tsave="ASU"]');
    await pg.waitForFunction(() => /Saved|Not saved/.test(document.querySelector('[data-tsl="ASU"]').textContent));
    const put = L.puts[0], text = put ? Buffer.from(put.content, "base64").toString("utf8") : "", teamsIn = new Set(text.trim().split("\n").slice(1).map(l => l.split(",")[3]));
    check("save: STC's Save refuses STC off 200 and writes nothing (" + ref + ")", /^Not saved: STC don't add up to 200/.test(ref) && L.puts.length <= 1, ref);
    check("save: \"Save ASU\" in ASU's header writes shadow_minutes/2026-12-14_158001.csv, every team's rows (" + teamsIn.size + "), the line under it says Saved",
      btn[0] === "Save ASU" && btn[1] && L.puts.length === 1 && /\/contents\/shadow_minutes\/2026-12-14_158001\.csv$/.test(put._url) && teamsIn.size === teams.length &&
      /^Saved .*\(the whole slate's file\)$/.test(await pg.textContent('[data-tsl="ASU"]')) && /^Saved /.test(await pg.textContent("#saveLine")), JSON.stringify([btn, put && put._url, [...teamsIn]]));
    await pg.click("#save");
    check("save: the global Save still checks every team (STC off)", /^Not saved: STC don't add up to 200/.test(await pg.textContent("#saveLine")) && L.puts.length === 1, await pg.textContent("#saveLine"));
    for (const w of [390, 1280]) { await pg.setViewportSize({ width: w, height: 900 }); check("like: no overflow at " + w + " px", await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); }
    check("like: no page errors", !L.errors.length, L.errors.join(" | "));
    await L.ctx.close();
  }
  // GJ blind (Jon via the hub, 2026-12-21): with GJ loaded, each team's GJ hidden until Reveal GJ, ours without GJ (Rule 7
  // off) until then, his minutes at the reveal kept as jon_blind. GJ is injected the way pick() sets it (S.gj, S.gjOff) on a
  // rules day, so Rule 7 is live: his two STC Marks (Sash Gavalyugov, 24.8 ours, and Brayde Kuykendall) with GJ under 6.
  {
    const B = await open(browser, 1280, { local: true, time: "2026-12-14T20:00:00Z" }), pg = B.pg, T = '.team[data-team="STC"]';
    const inject = () => pg.evaluate(() => {
      S.slate.day = "2026-12-21";
      S.rows.forEach((r, i) => { S.gj[r.id] = 10 + (i % 9); });
      S.gjOff = {}; S.rule = {};        // both his STC Marks with GJ under 6, so Rule 7 leaves STC unrefit
      S.rows.filter(r => r.team === "STC" && S.outs[r.id]).forEach(r => { S.gj[r.id] = 3; S.gjOff[r.id] = 1; S.rule[r.id] = "x"; });
      const ghost = S.rows.find(r => r.team === "STC" && !shown(r)); if (ghost) S.gj[ghost.id] = 25;
      computeFinal(); render(); return ghost ? ghost.name : null;
    });
    await tab(pg, "STC");
    const stc = () => pg.evaluate(t => Object.fromEntries([...document.querySelectorAll(t + " tr")].filter(r => r.querySelector("[data-j]")).map(r => [r.querySelector("[data-j]").dataset.j, r.querySelector(".ours").textContent])), T);
    const before = await stc();        // no GJ: the refit for his Mark (the page as it was)
    const ghost = await inject();
    await pg.evaluate(() => { localStorage.setItem("dkshadow:sort", JSON.stringify({ k: "gj", d: -1 })); S.sort = { k: "gj", d: -1 }; render(); });
    const seen = async () => pg.evaluate(t => { const el = document.querySelector(t), txt = el.innerText.replace(/Reveal GJ/g, "");
      return { gjCells: el.querySelectorAll(".gj").length, gjHead: el.querySelectorAll('th[data-sort="gj"]').length + [...el.querySelectorAll("th")].filter(h => h.textContent === "GJ").length,
        gjText: /GJ/.test(txt), rule7: /Rule 7|source rule/.test(txt), btn: !!el.querySelector('[data-reveal="STC"]'), names: [...el.querySelectorAll(".pl")].map(x => x.textContent) }; }, T);
    for (const v of ["game", "player", "bars"]) {
      await pg.click(T + ' [data-v="' + v + '"]');
      await pg.evaluate(t => document.querySelectorAll(t + " table.tonight [data-p]").forEach(x => S.open[x.dataset.p] = true), T); await pg.evaluate(() => render());
      const z = await seen();
      check("GJ blind (" + v + " view): no GJ column, number, sort, Rule 7 or source-rule note before the reveal; Reveal GJ shows", z.gjCells === 0 && z.gjHead === 0 && !z.gjText && !z.rule7 && z.btn, JSON.stringify(z).slice(0, 300));
      if (ghost) check("GJ blind (" + v + " view): a player only GJ lists stays off the rows (" + ghost + ")", !z.names.some(n => n.indexOf(ghost) >= 0));
    }
    await pg.click(T + ' [data-v="game"]');
    const blind = await stc();
    check("GJ blind: ours before the reveal is ours without GJ (his Mark's refit, as with no GJ file)", JSON.stringify(blind) === JSON.stringify(before) && Object.keys(blind).length > 5, JSON.stringify([before, blind]));
    const asuBtn = await pg.evaluate(() => { S.team = "ASU"; render(); const b = !!document.querySelector('[data-reveal="ASU"]'); S.team = "STC"; render(); return b; });
    // the reveal: his minutes then kept; GJ, the sort and Rule 7 back; ours the blended (Rule 7: no teammate refit)
    const jon0 = await pg.evaluate(() => Object.fromEntries(S.rows.filter(r => r.team === "STC").map(r => [r.id, r1(+S.jon[r.id] || 0)])));
    await pg.click(T + ' [data-reveal="STC"]');
    const z1 = await seen(), after = await stc(), rv = await pg.evaluate(() => JSON.parse(localStorage.getItem("dkshadow:gjrev:158001")));
    const want = await pg.evaluate(() => Object.fromEntries(S.rows.filter(r => r.team === "STC" && S.outBy[r.id] === "none").map(r => [r.id, f1(r.min || 0)])));
    check("Reveal GJ: the GJ column and numbers show, the button goes", z1.gjCells > 5 && z1.gjHead > 0 && /GJ \d|GJ/.test(await pg.innerText(T)) && !z1.btn, JSON.stringify(z1).slice(0, 200));
    check("Reveal GJ: ours now the blended (Rule 7: GJ under 6, no teammate refit, so each active STC player at his own minutes)", Object.keys(want).every(i => after[i] == null || after[i] === want[i]) && JSON.stringify(after) !== JSON.stringify(blind), JSON.stringify([want, after]));
    await pg.click(T + ' [data-v="player"]');
    check("Reveal GJ: the sort by GJ works again (GJ▼)", /GJ▼/.test(await pg.textContent(T + " table.tonight thead")));
    if (ghost) check("Reveal GJ: the GJ-only player shows", (await seen()).names.some(n => n.indexOf(ghost) >= 0));
    check("Reveal GJ: per team, ASU still blind (its button there)", asuBtn && rv && rv.STC && !rv.ASU);
    check("Reveal GJ: his minutes at the reveal stored as jon_blind (" + Object.keys(rv.STC.jon).length + " players)", JSON.stringify(rv.STC.jon) === JSON.stringify(jon0) && /^\d{4}-/.test(rv.STC.at), JSON.stringify(rv));
    // after the reveal he moves two players (+2 / −2: still 200); Save STC; jon_blind is the reveal-time number on STC, his minutes now elsewhere
    const ids = await pg.evaluate(() => S.rows.filter(r => r.team === "STC" && (+S.jon[r.id] || 0) >= 10).slice(0, 2).map(r => r.id));
    await pg.evaluate(ids => { S.jon[ids[0]] = r1(+S.jon[ids[0]] + 2); S.jon[ids[1]] = r1(+S.jon[ids[1]] - 2); render(); }, ids);
    await pg.click('[data-tsave="STC"]');
    await pg.waitForFunction(() => document.querySelector('[data-tsl="STC"]') && /Saved|Not saved/.test(document.querySelector('[data-tsl="STC"]').textContent) || /Saved|Not saved/.test(document.querySelector("#saveLine").textContent));
    const put = B.puts[B.puts.length - 1], csv = put ? Buffer.from(put.content, "base64").toString("utf8").trim().split("\n") : [];
    const head = (csv[0] || "").split(","), rec = csv.slice(1).map(l => Object.fromEntries(l.split(",").map((v, i) => [head[i], v])));
    const st = rec.filter(r => r.team === "STC"), oth = rec.filter(r => r.team !== "STC");
    check("Save: jon_blind on every row; STC's the reveal-time minutes (" + st.length + " rows, the 2 moved differ from jon)",
      head[head.length - 1] === "jon_blind" && st.length > 5 && st.every(r => +r.jon_blind === jon0[r.dk_id]) && st.filter(r => r.jon !== r.jon_blind).map(r => r.dk_id).sort().join() === ids.slice().sort().join(), JSON.stringify(st.slice(0, 4)));
    check("Save: a team still blind writes jon_blind = jon (" + oth.length + " rows)", oth.length > 20 && oth.every(r => r.jon_blind === r.jon), JSON.stringify(oth.slice(0, 2)));
    check("Save: the GJ-only player is in the file even while blind elsewhere (GJ on every GJ row)", !ghost || rec.some(r => r.player === ghost));
    // a reload: the reveal remembered for STC (GJ shown), ASU blind
    await pg.reload(); await pg.waitForSelector(".team [data-j]"); await tab(pg, "STC"); await inject();
    const z2 = await seen(), asu2 = await pg.evaluate(() => { S.team = "ASU"; render(); const b = !!document.querySelector('[data-reveal="ASU"]') && !document.querySelector('.team[data-team="ASU"] .gj'); S.team = "STC"; render(); return b; });
    check("reload: STC stays revealed, ASU stays blind", z2.gjCells > 5 && !z2.btn && asu2, JSON.stringify(z2).slice(0, 200));
    check("GJ blind: no page errors", !B.errors.length, B.errors.join(" | "));
    await B.ctx.close();
  }
  // the night before (2026-12-21, Jon via the hub): the games and stints from the mirror's cbb_shadow/ when this site has
  // none; the default slate: today's not started, then the next not started, then today's
  {
    const ML = { teams: { ZZZ: { games: [] }, ASU: { mirror: true } } };
    const M = await open(browser, 1280, { local: true, mirror: true, mirrorLines: ML, time: "2026-12-14T20:00:00Z" }), pg = M.pg;
    const m = await pg.evaluate(() => ({ tg: !!S.tg && Object.keys(S.tg.teams).length, st: !!S.st && Object.keys(S.st.teams).length, src: $("srcLine").textContent }));
    check("mirror fallback: this site 404, the games and stints from the mirror's cbb_shadow/ (" + m.tg + " / " + m.st + " teams)",
      m.tg >= 6 && m.st >= 6 && M.shadowGets.some(u => /cbb_shadow\/team_games\/2026-12-14_158001\.json/.test(u)) && M.shadowGets.some(u => /cbb_shadow\/team_stints\/2026-12-14_158001\.json/.test(u)) && /box scores through/.test(m.src) && /play-by-play: on file/.test(m.src), JSON.stringify([m, M.shadowGets]));
    const ln = await pg.evaluate(() => ({ zzz: !!S.lines.ZZZ, asu: S.lines.ASU && !S.lines.ASU.mirror, n: Object.keys(S.lines).length }));
    check("lines: this site's file, plus a team only the mirror's has (ZZZ); this site's wins where both have one (ASU)", ln.zzz && ln.asu && ln.n > 2, JSON.stringify(ln));
    check("mirror fallback: no page errors", !M.errors.length, M.errors.join(" | "));
    await M.ctx.close();
    const H = await open(browser, 1280, { local: true, time: "2026-12-14T20:00:00Z" });
    check("this site's own build first: no games or stints fetch from the mirror", !H.shadowGets.some(u => /team_(games|stints)/.test(u)) && await H.pg.evaluate(() => !!S.tg && !!S.st), JSON.stringify(H.shadowGets));
    await H.ctx.close();
    const F = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_morning.json"))), s1 = F.slates[0];
    const two = Object.assign({}, F, { slates: [s1, Object.assign({}, s1, { draft_group_id: 158002, day: "2026-12-15", start: "2026-12-16T00:30:00+00:00" })] });
    for (const [t, want, lab] of [["2026-12-14T20:00:00Z", "158001", "before today's lock: today's"], ["2026-12-15T01:00:00Z", "158002", "after today's lock (17:00 PT the same day): tomorrow's"]]) {
      const D = await open(browser, 1280, { local: true, noSlate: true, morning: two, time: t });
      const dg = await D.pg.evaluate(() => String(S.slate.draft_group_id));
      check("default slate " + lab + " (" + want + ")", dg === want, dg);
      await D.ctx.close();
    }
  }
  for (const [lab, f] of [["fixture 12-14", path.join(FIX, "team_stints.json")], ["tonight 12-18", path.join(ROOT, "analysis/cbb/dk/team_stints/2026-12-18_158507.json")]]) {
    if (!fs.existsSync(f)) { check(lab + ": file present", false, f); continue; }
    const D = JSON.parse(fs.readFileSync(f)), bad = { sum: [], overlap: [], player: [], box: [] };
    let games = 0, rows = 0, pl = 0, split = 0, over1 = 0;
    for (const [t, v] of Object.entries(D.teams)) v.games.forEach((g, gi) => {
      if (!(g.pbp && g.five_ok && g.lanes && g.lanes.length === 5)) return;
      games++; const T = 2400 + 300 * (g.nOT || 0), lm = {}, id = t + " " + gi;
      g.lanes.forEach((l, li) => {
        const sg = l.map(x => [x[2], x[3]]).sort((a, b) => a[0] - b[0]);
        if (sg.reduce((a, q) => a + q[1] - q[0], 0) !== T) bad.sum.push(id);
        if (sg.some((q, j) => j && q[0] < sg[j - 1][1]) || sg[0][0] !== 0 || sg[sg.length - 1][1] !== T || sg.some((q, j) => j && q[0] !== sg[j - 1][1])) bad.overlap.push(id);
        l.forEach(x => { const k = x[0] || "n:" + x[1]; (lm[k] = lm[k] || [0, 0, 0, 0, 0])[li] += x[3] - x[2]; });
      });
      Object.entries(lm).forEach(([k, m]) => {
        const n = m.filter(v => v > 0).length; pl++; rows += n; split += n > 1;
        const x = g.p[k]; if (!x) return;
        if (m.reduce((a, b) => a + b, 0) !== x[3].reduce((a, q) => a + q[1] - q[0], 0)) bad.player.push(id + " " + k);
        const off = Math.abs(m.reduce((a, b) => a + b, 0) / 60 - x[1]); if (off > 2) bad.box.push(id + " " + k); if (off > 1) over1++;
      });
    });
    check(lab + ": every clean game's 5 lanes add up to the game length (" + games + " games)", !bad.sum.length, bad.sum.slice(0, 5));
    check(lab + ": no overlap or gap inside a lane, 0 to the end", !bad.overlap.length, bad.overlap.slice(0, 5));
    check(lab + ": each player's lane rows add up to his stints", !bad.player.length, bad.player.slice(0, 5));
    check(lab + ": ... and to his box minutes within 2, the box being whole minutes (" + over1 + " more than 1 off)", !bad.box.length, bad.box.slice(0, 5));
    console.log("REPORT " + lab + ": " + games + " clean games, split " + split + " of " + pl + " player-games (" + (100 * split / pl).toFixed(0) + "%), " + (rows / games).toFixed(1) + " rows a game, " + (pl / games).toFixed(1) + " players a game");
  }
  await browser.close(); srv.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
