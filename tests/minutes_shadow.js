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
//   A player with 8+ min in another lane shows there too (that lane's stints, greyed, no input, an "nL" chip); a tapped name
//   stacks his last games under the view (× removes, a new tab clears); "Ours · You x / 200 (±d)", amber under, red over.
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
  await pg.route(/br-adp-mirror\/main\/dk_cbb_morning/, r => r.fulfill({ path: path.join(FIX, "dk_cbb_morning.json"), contentType: "application/json" }));
  await pg.route(/team_games\/2026-12-14_158001\.json/, r => r.fulfill({ path: path.join(FIX, "team_games.json"), contentType: "application/json" }));
  await pg.route(/team_stints\/2026-12-14_158001\.json/, r => {
    const d = JSON.parse(fs.readFileSync(path.join(FIX, "team_stints.json")));
    Object.assign(d.teams.STC.games[1], { pbp: false, p: {} });
    return r.fulfill({ body: JSON.stringify(d), contentType: "application/json" });
  });
  await pg.route(/dk-sync\/main\/cbb\/158001\/marks\.json/, r => opts.synced ? r.fulfill({ body: JSON.stringify(MARKS), contentType: "application/json" }) : r.fulfill({ status: 404, body: "" }));
  await pg.route(/api\.github\.com/, r => {
    if (r.request().method() === "PUT") { puts.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 201, body: JSON.stringify({ content: { sha: "x" } }) }); }
    return r.fulfill({ status: 404, body: "{}" });
  });
  await pg.addInitScript(o => {
    if (o.local) localStorage.setItem("dkcbb:158001", JSON.stringify({ outs: o.outs }));
    localStorage.setItem("dkcbb:sync", JSON.stringify({ repo: "JonBoyBeats/dk-sync", token: "test" }));
  }, { local: !!opts.local, outs: MARKS.outs });
  await pg.goto("http://127.0.0.1:" + srv.address().port + "/cbb_minutes_shadow.html?slate=158001");
  await pg.waitForSelector(".team [data-j]");
  return { ctx, pg, errors, puts };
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
    check(W + "Gavalyugov 0 with the J tag; Ellis 0 Out", by["Sash Gavalyugov"].ours === "0" && by["Sash Gavalyugov"].tags.includes("J") && by["Eli Ellis"].ours === "0" && by["Eli Ellis"].tags.includes("Out"),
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
    check(W + "Game: the newest game (12/12 @ MUR), Players on, starters first, timelines with stints, no bars", /12-12 @ MUR L -18 \(1 of 7\)/.test(gv.head) && gv.players && gv.n >= 12 && gv.s.filter(Boolean).length === 5 && sFirst && gv.tl >= 10 && gv.seg > 20 && !gv.bars, JSON.stringify(gv));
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
    // the fixture's lane minutes: main lane (a starter's own, else the most), plus each other lane with 480+ s (8 min)
    const lm = {}; A0.lanes.forEach((l, li) => l.forEach(x => { const k = x[0] || "n:" + x[1]; (lm[k] = lm[k] || [0, 0, 0, 0, 0])[li] += x[3] - x[2]; }));
    const mainL = {}; Object.keys(lm).forEach(k => { mainL[k] = lm[k].indexOf(Math.max(...lm[k])); }); A0.lanes.forEach((l, li) => { mainL[l[0][0] || "n:" + l[0][1]] = li; });
    const nm2 = k => k.startsWith("n:") ? k.slice(2) : MOR[k].name;
    const SPLIT = 480;
    const wantRows = Object.keys(lm).flatMap(k => lm[k].map((m, li) => [k, li, m]).filter(([, li, m]) => li === mainL[k] || m >= SPLIT).map(([, li]) => [nm2(k), li, li !== mainL[k], lm[k].filter((m, l2) => l2 === mainL[k] || m >= SPLIT).length]));
    const got3 = await pg.evaluate(() => { let g = -1; return [...document.querySelectorAll('.team[data-team="ASU"] .it tbody tr')].filter(r => r.classList.contains("lg")).map(r => {
      if (r.classList.contains("gt")) g++; const c = r.querySelector(".lc2");
      return [r.querySelector(".pl").lastChild.textContent, g, r.classList.contains("cp"), c ? +c.textContent.replace("L", "") : 1, !!r.querySelector("[data-j]"), parseFloat(r.querySelector(".mn").textContent) || 0]; }); });
    const key = r => r.slice(0, 4).join("|");
    check(W + "V3: a row per player per lane with 8+ min (his main lane plus copies: " + wantRows.filter(r => r[2]).length + "), every copy greyed with no input and an nL chip",
      JSON.stringify(got3.map(key).sort()) === JSON.stringify(wantRows.map(r => r.join("|")).sort()) && got3.every(r => r[2] ? !r[4] : (MOR[Object.keys(MOR).find(k => MOR[k].name === r[0])] ? r[4] : true)),
      JSON.stringify([got3.filter(r => !wantRows.some(w => w.join("|") === key(r))).slice(0, 4), wantRows.filter(w => !got3.some(r => key(r) === w.join("|"))).slice(0, 4)]));
    check(W + "V3: one input row per player (" + inGame.length + "), so the total and the save are unchanged",
      await pg.evaluate(() => { const ids = [...document.querySelectorAll('.team[data-team="ASU"] .it [data-j]')].map(i => i.dataset.j); return new Set(ids).size === ids.length; }) && got3.filter(r => r[4]).length + it.rest.length === new Set(got3.filter(r => r[4]).map(r => r[0]).concat(it.rest)).size);
    // a copy row is exactly his time in that lane; each player's rows add up to his game (a main row without copies shows the box's minutes);
    // all the rows together are the team's 200 (the box's rounding)
    const keyOf = n => Object.keys(lm).find(k => nm2(k) === n);
    check(W + "V3: each copy row shows his minutes in that lane only", got3.filter(r => r[2]).every(r => Math.abs(r[5] - lm[keyOf(r[0])][r[1]] / 60) <= 0.051), JSON.stringify(got3.filter(r => r[2])));
    const perP = {}; got3.forEach(r => { perP[r[0]] = (perP[r[0]] || 0) + r[5]; });
    check(W + "V3: each player's rows add up to his minutes in that game", Object.keys(lm).every(k => Math.abs(perP[nm2(k)] - lm[k].reduce((a, b) => a + b, 0) / 60) <= 1), JSON.stringify(perP));
    const all5 = got3.reduce((a, r) => a + r[5], 0);
    check(W + "V3: all the rows add up to the team's 200 min (box rounding)", Math.abs(all5 - 200) <= 1.5, all5);
    // the lane each bench player lands in: the most minutes there (the fixture's lanes)
    const home = {}; A0.lanes.forEach((l, li) => l.forEach(x => { const k = x[0] || "n:" + x[1]; (home[k] = home[k] || [0, 0, 0, 0, 0])[li] += x[3] - x[2]; }));
    A0.lanes.forEach((l, li) => { home[l[0][0] || "n:" + l[0][1]] = li; });
    Object.keys(home).forEach(k => { if (Array.isArray(home[k])) home[k] = home[k].indexOf(Math.max(...home[k])); });
    const grp = await pg.evaluate(() => { let g = -1; return [...document.querySelectorAll('.team[data-team="ASU"] .it tbody tr')].filter(r => r.classList.contains("lg")).map(r => { if (r.classList.contains("gt")) g++; return [r.querySelector(".pl").lastChild.textContent, g]; }); });
    const want = Object.entries(home).map(([k, li]) => [k.startsWith("n:") ? k.slice(2) : MOR[k].name, li]);
    check(W + "V3: each player in the lane where he played the most (starters in their own)", want.every(([n, li]) => grp.some(([m, g]) => m === n && g === li)), JSON.stringify(want.filter(([n, li]) => !grp.some(([m, g]) => m === n && g === li))));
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
    check(W + "V3: an edit moves the team total, the tab's total and the over / under (red over, amber under)", (over ? /bad/ : /under/).test(t1.ASU[1]) && tabTot !== "200" &&
      tabTot === t1.ASU[0].split(" ")[0] && (over ? /^\(\+/ : /^\(−/).test(dev[0]) && dev[1].includes(over ? "bad" : "under"), JSON.stringify([t1.ASU, tabTot, dev]));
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
    check(W + "the ≈ segments marked as the file has them (" + ambN + "), each labelled ≈", ln.amb.length === ambN && ambN > 0 && ln.amb.every(x => /^≈/.test(x)), JSON.stringify(ln.amb.slice(0, 4)));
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
    check(W + "Save writes the CSV before lock", /^Saved /.test(line) && head.join(",") === "slate,player,dk_id,team,ours,gj,jon,changed,out_by,late,saved_at,jon_lo,jon_hi" && rec.length > 40, line + " | " + csv[0]);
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
  await browser.close(); srv.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
