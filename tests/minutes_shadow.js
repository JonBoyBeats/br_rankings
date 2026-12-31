// The minutes sheet (cbb_minutes_shadow.html; Jon, 2026-12-22: the shadow minutes page turned into his working sheet) on the
// 12-14 slate (158001: the mirror's lock-time dk_cbb_morning.json trimmed, its team_games and team_stints files and Jon's
// saved Mark outs, in tests/shadow_fixture/), served over a local http server, at 390 px and 1280 px. The fixture's
// team_games is the old [min, started] shape; the server adds made-up DraftKings points to it (DK below) so the rates can be
// checked, and one page is served the file as it is (a file from before still reads). Gajewski's file is a MADE-UP csv in his
// columns (TTL Min, FPTs), put where the DK page stores it; our ownership is a made-up dk_cbb_own_shown.json.
//   Ours is the minutes card's final; each team starts at 200; an edit marks the row and moves the total; Fit rest;
//   one view only: the selected player's games on top (the first row by default), the team's table under it; a click on a
//   player's name shows his games (no dropdown); each game row carries DK points and points a minute;
//   the summary rate = total points / total minutes over the games left in (not a mean of the games' rates), the season's
//   beside it; hiding a game changes the summary, the rate's placeholder and the floor suggestion;
//   the table (minutes only, 2026-12-23): Sal ($) and Own (%) set apart, then Low, Mins, High (Low / High prefilled from the games left in); was Mins, Floor, Rate, Proj, Val
//   (per $1k); no Ours column; sorted by season average minutes; the rate box starts at the filtered rate and follows the
//   filter until he types one; Clear and Fit rest right above the table;
//   Reveal Gajewski: GJ min, GJ rate, GJ proj (raw), GJ val, Δ min, Δ proj (hand minus Gajewski x 0.90), a bump, Core / Fade;
//   Review cores and fades lists every mark across the slate, a click takes one off, no counter;
//   Save: the grader's CSV (its 14 columns as before, then jon_ppm, jon_floor, mark, gj_bump) and cbb/<dg>/sheet.json
//   (the contract's shape; merged across teams: one team's save never drops another's rows); late after lock.
//   Review (Jon, 2026-12-22; tests/shadow_fixture/review.json and notes.json, both MADE UP on the fixture's ASU and ORST
//   players): a slate with a review file opens in Review, one without in the sheet; that night's game lists starters then
//   the bench, each by minutes; the table's before / after columns and differences; the four marks; a note saves to
//   cbb_notes.json merged with the file there and shows on the working sheet for the same ESPN id on another slate.
//   node tests/minutes_shadow.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), http = require("http"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "shadow_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 700))); }
const CARD = JSON.parse(fs.readFileSync(path.join(ROOT, "analysis/cbb/dk/minutes_card.json"))).slates.find(s => s.slate === "2026-12-14_158001");
const MARKS = JSON.parse(fs.readFileSync(path.join(FIX, "marks.json")));
const MORNING = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_morning.json")));
const SLATE = MORNING.slates.find(s => String(s.draft_group_id) === "158001"), PL = SLATE.players;
const RAWTG = JSON.parse(fs.readFileSync(path.join(FIX, "team_games.json")));
// made-up DraftKings points on every [min, started] entry: [min, started, dk]
const TG = JSON.parse(JSON.stringify(RAWTG));
Object.keys(TG.teams).forEach(t => TG.teams[t].games.forEach((g, gi) => Object.keys(g.p).forEach(id => {
  const e = g.p[id]; e[2] = Math.round((e[0] * 0.6 + (e[1] ? 4 : 1) + (gi % 4)) * 100) / 100; })));
// a made-up Gajewski file in his columns, and made-up ownership
const GJMIN = {}, GJFP = {}, OWN = {};
Object.keys(PL).forEach((id, i) => { const p = PL[id]; GJMIN[id] = Math.max(0, Math.round((p.min || 0) + (i % 5) - 2)); GJFP[id] = Math.round(((p.fp_dk || 0) * 1.1 + 1) * 100) / 100; OWN[id] = (i * 7) % 40 + 0.5; });
const GJCSV = "Player,Team,Pos,Salary,Opp,TTL Min,PTs,Tov,BLK,STL,TRB,AST,3pt,FPTs,Value,PRA,FTP/MIN\n" +
  Object.keys(PL).map(id => { const p = PL[id]; return [p.name, p.team, "G", p.salary, "X", GJMIN[id], 1, 1, 1, 1, 1, 1, 1, GJFP[id], 1, 1, 1].join(","); }).join("\n") + "\n";
const OWNDOC = { slates: { "2026-12-14_158001": { players: Object.fromEntries(Object.keys(PL).map(id => [id, { name: PL[id].name, team: PL[id].team, own: OWN[id] }])) } } };
const CSVHEAD = "slate,player,dk_id,team,ours,gj,jon,changed,out_by,late,saved_at,jon_lo,jon_hi,jon_blind";
const NEWCOLS = "jon_ppm,jon_floor,mark,gj_bump,draft,typed";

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
  const json = (r, d) => r.fulfill({ body: JSON.stringify(d), contentType: "application/json" }), none = r => r.fulfill({ status: 404, body: "" });
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/api\.draftkings\.com/, r => opts.dk ? json(r, { draftables: opts.dk }) : none(r));
  await pg.route(/\/rw-data\//, r => opts.rw ? json(r, opts.rw) : none(r));
  await pg.route(/sitenav\.js/, r => r.fulfill({ body: "", contentType: "text/javascript" }));
  await pg.route(/br-adp-mirror\/main\/dk_cbb_morning/, r => json(r, MORNING));
  await pg.route(/br-adp-mirror\/main\/dk_cbb_own_shown/, r => opts.own === "shown" ? json(r, OWNDOC) : none(r));
  await pg.route(/br-adp-mirror\/main\/dk_cbb_field/, r => opts.own === "field" ? json(r, { slates: { "158001": { own: OWN } } }) : none(r));
  const shadowGets = [];
  const games = () => opts.oldGames ? RAWTG : TG;
  await pg.route(/br-adp-mirror\/main\/cbb_shadow\//, r => { shadowGets.push(r.request().url());
    return opts.mirror && /team_games\/2026-12-14_158001\.json/.test(r.request().url()) ? json(r, games()) : none(r); });
  await pg.route(/analysis\/cbb\/dk\/team_games\/2026-12-14_158001\.json/, r => opts.mirror ? none(r) : json(r, games()));
  await pg.route(/analysis\/cbb\/dk\/team_stints\/2026-12-14_158001\.json/, r => opts.mirror ? none(r) : r.fulfill({ path: path.join(FIX, "team_stints.json"), contentType: "application/json" }));
  await pg.route(/analysis\/cbb\/dk\/team_lines\.json/, r => none(r));
  await pg.route(/dk-sync\/main\//, r => none(r));
  await pg.route(/analysis\/cbb\/dk\/review\//, r => { const u = r.request().url(), m = u.match(/review\/([^?]+)\.json/), k = m && m[1];
    return k === "index" ? json(r, { slates: opts.index || [] }) : opts.review && opts.review[k] ? json(r, opts.review[k]) : none(r); });
  await pg.route(/dk-sync\/main\/cbb\/158001\/marks\.json/, r => opts.synced ? json(r, MARKS) : none(r));
  // the sync repo: a small stateful store (GET gives what was PUT, with a sha); every PUT kept in puts
  const store = opts.store || {};
  await pg.route(/api\.github\.com/, r => {
    const q = r.request(), m = q.url().match(/contents\/([^?]+)/), k = m && m[1];
    if (q.method() === "PUT") {
      const b = JSON.parse(q.postData()); puts.push({ path: k, body: b, text: Buffer.from(b.content, "base64").toString("utf8") });
      if (opts.putStatus && opts.putStatus[k]) return r.fulfill({ status: opts.putStatus[k], body: "{}" });
      store[k] = b.content; return r.fulfill({ status: 201, body: JSON.stringify({ content: { sha: "s" + puts.length } }) });
    }
    return store[k] ? r.fulfill({ status: 200, body: JSON.stringify({ content: store[k], sha: "s0" }) }) : r.fulfill({ status: 404, body: "{}" });
  });
  await pg.addInitScript(o => {
    if (o.local) localStorage.setItem("dkcbb:158001", JSON.stringify({ outs: o.outs }));
    if (!o.noToken) localStorage.setItem("dkcbb:sync", JSON.stringify({ repo: "JonBoyBeats/dk-sync", token: "test" }));
    if (!o.like) localStorage.setItem("dkshadow:like", "false");
    if (o.gj) localStorage.setItem("dkcbb-src:158001", JSON.stringify([{ name: "gajewski_2026-12-14.csv", text: o.gj }]));
  }, { local: !!opts.local, outs: MARKS.outs, like: !!opts.like, gj: opts.gj === false ? null : GJCSV, noToken: !!opts.noToken });
  await pg.goto("http://127.0.0.1:" + srv.address().port + "/cbb_minutes_shadow.html" + (opts.noSlate ? "" : "?slate=" + (opts.slate || "158001")));
  await pg.waitForSelector(opts.wait || ".team [data-j]");
  return { ctx, pg, errors, puts, store, shadowGets };
}
const tab = (pg, t) => pg.click('[data-tab="' + t + '"]');
const rowsHere = pg => pg.evaluate(() => [...document.querySelectorAll("table.sheet tr[data-row]")].map(tr => ({
  id: tr.dataset.row, team: tr.closest(".team").dataset.team, name: tr.querySelector(".pl").childNodes.length ? [...tr.querySelector(".pl").childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join("") : "",
  tags: [...tr.querySelectorAll(".tag")].map(t => t.textContent), ours: tr.dataset.ours, jon: tr.querySelector("[data-j]").value })));
async function rowsOf(pg) {
  const tabs = await pg.evaluate(() => [...document.querySelectorAll("[data-tab]")].map(b => [b.dataset.tab, b.classList.contains("on")]));
  let out = [];
  for (const [t] of tabs) { await tab(pg, t); out = out.concat(await rowsHere(pg)); }
  await tab(pg, (tabs.find(x => x[1]) || tabs[0])[0]);
  return out;
}
const totals = pg => pg.evaluate(() => Object.fromEntries([...document.querySelectorAll(".tabs [data-tot]")].map(e => [e.dataset.tot, [e.textContent, e.className]])));
const heads = pg => pg.evaluate(() => [...document.querySelectorAll("table.sheet thead th")].map(th => th.textContent.replace(/[▼▲]/, "")));
const f1 = x => Math.abs(x - Math.round(x)) < 0.05 ? String(Math.round(x)) : x.toFixed(1);
const sgn = x => (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x).toFixed(1);
// what the page should count: Like tonight off, the last 7 games on file, less the hidden ones
const lastN = (t, n) => TG.teams[t].games.slice(0, n);
function rate(id, gs) { let m = 0, d = 0, n = 0; gs.forEach(g => { const p = g.p[id]; if (p && p[0] > 0) { m += p[0]; d += p[2]; n++; } }); return m ? { r: d / m, n, m, d } : null; }
const meanOfRates = (id, gs) => { const v = gs.map(g => g.p[id]).filter(p => p && p[0] > 0).map(p => p[2] / p[0]); return v.reduce((a, b) => a + b, 0) / v.length; };
const minsIn = (id, gs) => gs.map(g => g.p[id]).filter(p => p && p[0] > 0).map(p => p[0]);
const pctl = (v, q) => { v = v.slice().sort((a, b) => a - b); const i = (v.length - 1) * q, a = Math.floor(i), b = Math.ceil(i); return v[a] + (v[b] - v[a]) * (i - a); };

(async () => {
  await new Promise(res => srv.listen(0, "127.0.0.1", res));
  const browser = await chromium.launch();
  for (const width of [390, 1280]) {
    const W = width + " px: ";
    const { ctx, pg, errors, puts, store } = await open(browser, width, { local: true, time: "2026-12-14T20:00:00Z", own: "shown" });
    const rows = await rowsOf(pg), by = Object.fromEntries(rows.map(r => [r.name, r]));
    const card = {}; CARD.teams.forEach(t => t.players.forEach(p => { card[p.name] = p.ours; }));
    // ours: Gajewski's file is loaded but every team is blind, so ours is without Gajewski (Rule 7 off), as before the sheet
    const diff = rows.filter(r => card[r.name] != null && Math.abs(parseFloat(r.ours) - card[r.name]) > 0.051).map(r => r.name + " " + r.ours + " vs " + card[r.name]);
    check(W + "Ours = the minutes card's final for every player on both (" + rows.filter(r => card[r.name] != null).length + ")", rows.length > 40 && !diff.length, diff.join("; "));
    check(W + "Gavalyugov 0 with the J tag; Ellis 0 Out", by["Sash Gavalyugov"].ours === "0" && by["Sash Gavalyugov"].tags.includes("J") && by["Eli Ellis"].ours === "0" && by["Eli Ellis"].tags.includes("OUT"),
          JSON.stringify([by["Sash Gavalyugov"], by["Eli Ellis"]]));
    const t0 = await totals(pg);
    check(W + "every team starts at 200, green", Object.keys(t0).length === 6 && Object.values(t0).every(v => Math.abs(parseFloat(v[0]) - 200) <= 0.5 && /ok/.test(v[1])), JSON.stringify(t0));
    const src = await pg.textContent("#srcLine");
    check(W + "the source line: the marks' source, Gajewski's file (hidden until Reveal), the ownership, the box scores",
          /this browser's DK page/.test(src) && /Gajewski: \d+ players .*hidden until you Reveal/.test(src) && /ownership the DK page shows/.test(src) && /box scores through/.test(src) && !/no fantasy points/.test(src), src);

    // one view only: the selected player's games on top, the team's table under it; no view toggle, no lanes, no dropdown
    await tab(pg, "ASU");
    const one = await pg.evaluate(() => ({
      vw: document.querySelectorAll("[data-vw], [data-v], .bars, table.it, table.tonight, [data-gm], .edbar, .gnav").length,
      lanes: typeof DKLanes !== "undefined", sel: document.querySelectorAll(".team select").length,
      order: (() => { const a = document.querySelector(".team .selp"), b = document.querySelector(".team table.sheet"); return !!a && !!b && !!(a.compareDocumentPosition(b) & 4); })(),
      first: document.querySelector("table.sheet tbody tr").dataset.row, selp: document.querySelector(".selp").dataset.selp,
      selRow: [...document.querySelectorAll("table.sheet tr.sel")].map(r => r.dataset.row), buttons: [...document.querySelectorAll(".team button")].map(b => b.textContent) }));
    check(W + "one view: no Bars / Game / Player toggle, no lanes or lane editor, no player dropdown", one.vw === 0 && !one.lanes && one.sel === 0 && !one.buttons.some(b => /^(Bars|Game|Player|Lanes)$/.test(b)), JSON.stringify(one));
    check(W + "the selected player's games sit above the team's table; the first row is selected by default", one.order && one.selp === one.first && one.selRow.join() === one.first, JSON.stringify(one));

    // a click on a player's name shows his games above
    const asu = await rowsHere(pg), P = asu[2].id, T = "ASU";
    await pg.click('[data-pp="' + P + '"]');
    const gs7 = lastN(T, 7);
    const log = await pg.evaluate(() => ({ selp: document.querySelector(".selp").dataset.selp, name: document.querySelector(".selh b").textContent, sel: [...document.querySelectorAll("table.sheet tr.sel")].map(r => r.dataset.row),
      rows: [...document.querySelectorAll(".selp table.tlt tbody tr")].map(tr => ({ ev: tr.dataset.gev, hid: tr.classList.contains("hid"), min: tr.querySelector("td.n").textContent, dk: tr.querySelector(".dkp").textContent, ppm: tr.querySelector(".ppmc").textContent })),
      head: [...document.querySelectorAll(".selp table.tlt thead th")].map(x => x.textContent) }));
    check(W + "click a player's name: his games show above, his row is the selected one", log.selp === P && log.name === PL[P].name && log.sel.join() === P && log.rows.length === 7 && log.rows.map(r => r.ev).join() === gs7.map(g => g.event).join(), JSON.stringify(log).slice(0, 400));
    const exp = gs7.map(g => { const p = g.p[P]; return p && p[0] > 0 ? [f1(p[2]), (p[2] / p[0]).toFixed(2)] : ["–", "–"]; });
    check(W + "each game row carries his DraftKings points and points a minute (Min | DK | /min)", log.head.slice(-3).join() === "Min,DK,/min" && log.rows.every((r, i) => r.dk === exp[i][0] && r.ppm === exp[i][1]) && exp.some(e => e[0] !== "–"),
          JSON.stringify([log.head, log.rows.map(r => [r.dk, r.ppm]), exp]));

    // the summary: average minutes and total points / total minutes over the games left in; the season's rate beside it
    const sum = () => pg.evaluate(() => ({ avg: (document.querySelector(".sumr [data-avgm]") || {}).textContent, rate: (document.querySelector(".sumr [data-rate]") || {}).textContent, season: (document.querySelector(".sumr [data-rates]") || {}).textContent, text: document.querySelector(".sumr").textContent }));
    const s1 = await sum(), r7 = rate(P, gs7), rS = rate(P, TG.teams[T].games), mr = meanOfRates(P, gs7);
    check(W + "summary: the rate is total points / total minutes over the games left in (" + r7.r.toFixed(2) + "), not the mean of the games' rates (" + mr.toFixed(4) + "); the season's beside it",
          s1.rate === r7.r.toFixed(2) && s1.avg === f1(r7.m / r7.n) && s1.season === "(season " + rS.r.toFixed(2) + ")" && Math.abs(mr - r7.r) > 1e-4, JSON.stringify([s1, r7, rS.r, mr]));
    const cells = id => pg.evaluate(id => ({ j: document.querySelector('[data-j="' + id + '"]').value, ta: document.querySelector('[data-ta="' + id + '"]').textContent }), id);
    const tav = gs => { let w = 0, m = 0; gs.forEach(g => { const e = g.p[P], k = Math.pow(0.85, TG.teams[T].games.indexOf(g)); if (e && e[0] > 0) { w += k; m += k * e[0]; } }); return String(Math.round(m / w)); };
    const c0 = await cells(P);
    const dr = await pg.evaluate(() => teamList().map(x => { const v = S.rows.filter(r => r.team === x[0]).map(r => S.jon[r.id]); return [x[0], v.reduce((a, b) => a + b, 0), v.every(m => m % 2 === 0 && m >= 0 && m <= 40)]; }));
    check(W + "the draft: every team adds up to exactly 200 in whole 2s; no Low, High, rate, projection or value boxes; beside Mins his last five and his average in the games that count (recent ones more)",
          dr.every(x => x[1] === 200 && x[2]) && c0.ta === tav(gs7) && await pg.evaluate(() => document.querySelectorAll("[data-fl], [data-hg], [data-ppm], [data-pj], [data-vl]").length) === 0, JSON.stringify([dr, c0, tav(gs7)]));
    // hide a game: out of the summary, the placeholder and the floor suggestion
    const played = gs7.filter(g => g.p[P] && g.p[P][0] > 0), low = played.slice().sort((a, b) => a.p[P][0] - b.p[P][0])[0];
    await pg.click('.selp [data-hide="' + T + '"][data-ev="' + low.event + '"]');
    const gsH = gs7.filter(g => g.event !== low.event), rH = rate(P, gsH), s2 = await sum(), c1 = await cells(P);
    const hidRow = await pg.evaluate(ev => { const tr = document.querySelector('.selp tr[data-gev="' + ev + '"]'); return tr && tr.classList.contains("hid"); }, low.event);
    check(W + "hide a game: greyed, and the summary and his average beside Mins leave it out; the draft still adds up to 200",
          hidRow && s2.rate === rH.r.toFixed(2) && s2.avg === f1(rH.m / rH.n) && /\(1 hidden\)/.test(s2.text) && s2.season === s1.season && c1.ta === tav(gsH) && Math.abs(parseFloat((await totals(pg)).ASU[0]) - 200) < 0.01 && (s2.rate !== s1.rate || s2.avg !== s1.avg),
          JSON.stringify([s2, c1, rH, tav(gsH)]));

    // blind: Sal, Own | Last 5, Like, Mins; no Ours column, no Gajewski column, no deltas, no bump, no marks
    const h0 = await heads(pg);
    const blind = await pg.evaluate(id => { const tr = document.querySelector('tr[data-row="' + id + '"]'), bar = document.querySelector('[data-tbar="ASU"]'); return {
      gj: document.querySelectorAll("table.sheet .gj, table.sheet .gjr, table.sheet .gjp, table.sheet .gjv, [data-dm], [data-dl], [data-bump], [data-mark]").length, rev: (document.querySelector("[data-reveal]") || {}).textContent,
      ours: document.querySelectorAll("table.sheet .ours").length, selh: document.querySelector(".selh").textContent, thd: document.querySelector(".team .thd").textContent, sal: tr.querySelector(".sal").textContent, own: tr.querySelector(".own").textContent,
      bar: [...bar.querySelectorAll("button")].map(b => b.textContent).join(), above: !!bar.nextElementSibling.querySelector("table.sheet"), inHead: document.querySelectorAll(".team .thd [data-clear], .team .thd [data-fit]").length,
      save: !!document.querySelector('.team .thd [data-tsave="ASU"]') }; }, P);
    const phN = await pg.evaluate(() => { const tr = document.querySelector("table.sheet tbody tr:not(.out)"); return [tr.querySelectorAll("td.ph").length, [...tr.querySelectorAll("td.ph")].every(td => td.textContent === "–"), tr.querySelectorAll("[data-bump], [data-mark]").length]; });
    check(W + "blind: Gajewski's columns, the deltas, bump and marks hold their place as dashes (no numbers, no inputs) until Reveal Gajewski, so the table doesn't shift",
          h0.join("|") === "ASU|Sal|Own|Last 5|Like|Mins|GJ min|GJ rate|GJ proj|GJ val|Δ min|Bump|Mark" && blind.gj === 0 && blind.rev === "Reveal Gajewski" && phN[0] === 7 && phN[1] && phN[2] === 0, JSON.stringify([h0, blind, phN]));
    check(W + "salary with a dollar sign and our ownership with a percent sign, shown before the reveal", blind.sal === "$" + (PL[P].salary / 1000).toFixed(1) + "k" && blind.own === OWN[P].toFixed(1) + "%", JSON.stringify(blind));
    check(W + "no Ours column, and no 'ours' in the player's header line or the team's", blind.ours === 0 && !/ours/i.test(blind.selh) && !/ours/i.test(blind.thd) && /mins/.test(blind.selh), JSON.stringify([blind.selh, blind.thd]));
    check(W + "Clear and Fit rest sit directly above the table, not in the team's header; Save stays there", blind.bar === "Clear,Back to draft,Fit rest" && blind.above && blind.inHead === 0 && blind.save, JSON.stringify(blind));
    // the order: season average minutes (the games he played this season on file), most first, Out last
    const savg = id => { let m = 0, n = 0; TG.teams[T].games.forEach(g => { const e = g.p[id]; if (e && e[0] > 0) { m += e[0]; n++; } }); return n ? m / n : 0; };
    const ord = await pg.evaluate(() => [...document.querySelectorAll("table.sheet tbody tr")].map(tr => [tr.dataset.row, tr.classList.contains("out")]));
    const act = ord.filter(x => !x[1]).map(x => savg(x[0])), firstOut = ord.findIndex(x => x[1]);
    check(W + "the table's order: season average minutes, most first, Out players last", act.length > 5 && act.every((v, i) => !i || v <= act[i - 1] + 1e-9) && (firstOut < 0 || ord.slice(firstOut).every(x => x[1])) && new Set(act.map(v => v.toFixed(3))).size > 3 &&
          await pg.evaluate(() => /on/.test(document.querySelector('table.sheet th[data-sort="avg"]').className)), JSON.stringify(act));
    await pg.fill('[data-j="' + P + '"]', "30");
    const c2 = await cells(P), tot1 = (await totals(pg)).ASU;
    check(W + "typing his minutes (30): the row is marked, the team's total moves (red off 200)",
          c2.j === "30" && /bad/.test(tot1[1]) && await pg.evaluate(id => document.querySelector('[data-j="' + id + '"]').classList.contains("ch"), P), JSON.stringify([c2, tot1]));
    // what he set holds when a game is tapped out: the others take what is left of the 200
    const other2 = played.find(g => g.event !== low.event);
    await pg.click('.selp [data-hide="' + T + '"][data-ev="' + other2.event + '"]');
    const h2 = await cells(P), toth = (await totals(pg)).ASU;
    check(W + "a game tapped out: the 30 he set stays, the players he hasn't set are drafted again around it, 200 in all", h2.j === "30" && /ok/.test(toth[1]) && await pg.evaluate(T => S.rows.filter(r => r.team === T && !S.typed[r.id]).every(r => S.jon[r.id] % 2 === 0), T), JSON.stringify([h2, toth]));
    await pg.click('.selp [data-hide="' + T + '"][data-ev="' + other2.event + '"]');
    // the rules, on made-up games put in the team's place
    if (width === 1280) {
      const L = await pg.evaluate(([P, T]) => {
        const x = S.tg.teams[T], x0 = x, st0 = S.st, keep = ["jon", "typed", "seen", "ok", "draft", "final", "early", "flip"].map(q => [q, JSON.stringify(S[q])]), hid = S.hid[T], like = S.like, by = S.by, o = {};
        const ids = S.rows.filter(r => r.team === T && S.outBy[r.id] === "none").map(r => r.id), five = [P].concat(ids.filter(i => i !== P)).slice(0, 5), ln = S.rows.filter(r => r.team === T).map(r => [r, r.spread]);
        const line = v => ln.forEach(a => { a[0].spread = v; }), back = () => { S.tg.teams[T] = x0; };
        const mk = (mg, m, i, who) => ({ event: "e" + i, date: "2026-12-01", opp: "ZZZ", home: true, score: 70 + mg, opp_score: 70, p: Object.fromEntries((who || five).map((id, k) => [id, [Array.isArray(m) ? m[k] : m, true, 10]])) });
        const set = gs => { S.tg.teams[T] = { espn_team: x0.espn_team, games: gs }; S.hid[T] = {}; S.early = {}; S.flip = {}; S.typed = {}; S.seen = {}; S.ok = {}; };
        const inn = () => S.tg.teams[T].games.map(g => isFlt(T, g) ? 0 : 1).join("");
        S.like = true; S.by = "type"; S.st = { teams: {} };
        // margins 30, 5, 25, 3, 22, 8: no play-by-play, so 20+ is a game the starters sat out
        set([30, 5, 25, 3, 22, 8].map((m, i) => mk(m, 30, i))); line(-20); o.big = inn(); line(3); o.small = inn(); S.flip[T] = 1; o.flip = inn(); S.flip = {}; line(null); o.none = inn();
        set([5, 6, 7, 30].map((m, i) => mk(m, 30, i))); line(-20); o.few = inn();        // one blowout: too few, all count
        // play-by-play says who was on the floor in the last four minutes, whatever the margin
        set([30, 5, 25, 3].map((m, i) => mk(m, 30, i))); const pb = (e, on) => ({ event: e, pbp: true, p: Object.fromEntries(five.map(i => [i, [true, 30, 0, on ? [[0, 1200], [1800, 2400]] : [[0, 1800]]]])) });
        S.st = { teams: { [T]: { games: [pb("e0", true), pb("e1", false)] } } }; o.sat = S.tg.teams[T].games.map(g => satG(T, g) ? 1 : 0).join(""); S.st = { teams: {} };
        // early games: older than the last ten, another rotation -> out; the same rotation -> in; the button drops both
        const others = ids.filter(i => five.indexOf(i) < 0).slice(0, 5); line(3);
        set(Array.from({ length: 10 }, (_, i) => mk(5, 30, i)).concat([mk(5, 30, 10), mk(5, 30, 11, others)])); o.early = inn(); S.early[T] = 1; o.earlyAll = inn(); S.hid[T] = { e11: "in" }; o.earlyAdd = inn();
        // the draft: 0.6 ours + 0.4 the average that counts, in 2s to 200; the ones who swing, sat out or moved are marked
        S.final = {}; S.rows.forEach(r => { S.final[r.id] = 0; }); five.forEach((i, k) => { S.final[i] = [38, 36, 34, 32, 30][k]; }); S.final[others[0]] = 30;
        set([[8, 36, 34, 32, 30], [34, 36, 34, 32, 30], [10, 36, 34, 32, 30], [33, 36, 34, 32, 30], [9, 36, 34, 32, 30], [35, 36, 34, 32, 30]].map((m, i) => mk(5, m, i)));
        redraft(T); const w = five.map(i => (checksOf(i)[0] || {}).why || null); o.dr = five.map(i => S.jon[i]); o.sum = teamTotal(T); o.why = w; o.nog = (checksOf(others[0])[0] || {}).why;
        S.typed[five[1]] = 1; S.jon[five[1]] = 25; redraft(T); o.odd = [S.jon[five[1]], teamTotal(T)]; S.seen[five[0]] = 1; o.done = checksOf(five[0])[0].done;
        back(); S.st = st0; S.like = like; S.by = by; ln.forEach(a => { a[0].spread = a[1]; }); keep.forEach(q => { S[q[0]] = JSON.parse(q[1]); }); S.hid[T] = hid; render(); return o; }, [P, T]);
      check("like tonight by the kind of game: a 20-point spread keeps the games that got away, a 3-point one the close ones, the switch turns it over, no line or under two such games: all count", L.big === "101010" && L.small === "010101" && L.flip === "101010" && L.none === "111111" && L.few === "1111", JSON.stringify(L));
      check("play-by-play decides when there is some: on the floor at the end of a 30-point game counts as finishing, off it in a 5-point game as sitting", L.sat === "0110", L.sat);
      check("early games (past the last ten): a different rotation is out, the same one stays, the button drops both, a + brings one back", L.early === "111111111110" && L.earlyAll === "111111111100" && L.earlyAdd === "111111111101", JSON.stringify([L.early, L.earlyAll, L.earlyAdd]));
      check("the draft in 2s to 200, the swinging player and the one with no games marked with why, the steady ones not; a set 25 stays and the rest make 200; seen clears", L.sum === 200 && L.dr.every(m => m % 2 === 0) && L.dr[0] < 38 && /last 5: 8, 34, 10, 33, 9/.test(L.why[0]) && L.why.slice(1).every(w => w === null) && /only 0 games/.test(L.nog) && L.odd.join() === "25,200" && L.done, JSON.stringify([L.dr, L.sum, L.why, L.nog, L.odd, L.done]));
    }
    await pg.click('[data-fit="ASU"]');
    check(W + "Fit rest brings the team back to 200 around the row he changed", /ok/.test((await totals(pg)).ASU[1]) && (await cells(P)).j === "30", JSON.stringify(await totals(pg)));

    // Reveal Gajewski: his minutes and projection (raw), our ownership, hand minus Gajewski x 0.90, a bump, Core / Fade
    const jonAtReveal = await pg.evaluate(() => Object.fromEntries(S.rows.filter(r => r.team === "ASU").map(r => [r.id, Math.round((+S.jon[r.id] || 0) * 10) / 10])));
    await pg.click('[data-reveal="ASU"]');
    const h1 = await heads(pg);
    const rv = await pg.evaluate(id => { const tr = document.querySelector('tr[data-row="' + id + '"]'); return { gj: tr.querySelector(".gj").textContent, gjp: tr.querySelector(".gjp").textContent, own: tr.querySelector(".own").textContent,
      gjr: tr.querySelector(".gjr").textContent, gjv: tr.querySelector(".gjv").textContent, dm: tr.querySelector("[data-dm]").textContent, dmc: tr.querySelector("[data-dm]").className,
      bumpTip: [...document.querySelectorAll("table.sheet thead th")].find(th => th.textContent === "Bump").title, scale: GJ_SCALE, rev: JSON.parse(localStorage.getItem("dkshadow:gjrev:158001")), btn: !!document.querySelector('[data-reveal="ASU"]'), marks: tr.querySelectorAll("[data-mark]").length, bump: !!tr.querySelector("[data-bump]") }; }, P);
    check(W + "Reveal Gajewski: the table fills GJ min, GJ rate, GJ proj, GJ val, Δ min, Bump, Mark", h1.join("|") === "ASU|Sal|Own|Last 5|Like|Mins|GJ min|GJ rate|GJ proj|GJ val|Δ min|Bump|Mark" && !rv.btn && rv.marks === 2 && rv.bump, JSON.stringify([h1, rv]));
    check(W + "Gajewski's minutes and projection as his file has them (untouched); his rate = his projection / his minutes, his value = his projection per $1k",
          rv.gj === f1(GJMIN[P]) && rv.gjp === GJFP[P].toFixed(1) && rv.own === OWN[P].toFixed(1) + "%" && rv.gjr === (GJFP[P] / GJMIN[P]).toFixed(2) && rv.gjv === (GJFP[P] / (PL[P].salary / 1000)).toFixed(1), JSON.stringify([rv, GJMIN[P], GJFP[P], OWN[P]]));
    check(W + "Δ min = his minutes minus Gajewski's (" + sgn(30 - GJMIN[P]) + "), green above, red below; the Bump header says what it does",
          rv.dm === sgn(30 - GJMIN[P]) && new RegExp(30 - GJMIN[P] > 0 ? "pos" : 30 - GJMIN[P] < 0 ? "neg" : "gl$").test(rv.dmc) && rv.bumpTip === "Points you add to or take off Gajewski's projection for this player on the main board", JSON.stringify(rv));
    // the sort toggle: Gajewski's minutes after the reveal, and back to the season average
    await pg.click('table.sheet th[data-sort="gj"]');
    const og = await pg.evaluate(() => [...document.querySelectorAll("table.sheet tbody tr:not(.out)")].map(tr => +tr.querySelector(".gj").textContent));
    await pg.click('table.sheet tbody tr:not(.out) input[data-j]'); await pg.waitForTimeout(50);
    const selAll = await pg.evaluate(() => { const a = document.activeElement; return a.tagName === "INPUT" && a.value.length > 0 && a.selectionStart === 0 && a.selectionEnd === a.value.length; });
    check(W + "clicking a number box selects what is in it, so typing replaces it", selAll);
    // every column sorts: salary most first, then least first on a second click; Δ min most first
    const colv = sel => pg.evaluate(q => [...document.querySelectorAll("table.sheet tbody tr:not(.out)")].map(tr => parseFloat(tr.querySelector(q).textContent.replace("$", "").replace("−", "-"))), sel);
    await pg.evaluate(() => document.querySelector('table.sheet th[data-sort="sal"]').click()); const srt1 = await colv(".sal");
    await pg.evaluate(() => document.querySelector('table.sheet th[data-sort="sal"]').click()); const srt2 = await colv(".sal");
    await pg.click('table.sheet th[data-sort="dmin"]'); const srt3 = await colv("[data-dm]");
    const nHead = await pg.evaluate(() => [document.querySelectorAll("table.sheet thead th").length, document.querySelectorAll("table.sheet thead th.so").length]);
    check(W + "every column header sorts: salary most first, least first on a second click, Δ min most first", srt1.every((v, i) => !i || v <= srt1[i - 1]) && srt2.every((v, i) => !i || v >= srt2[i - 1]) && srt3.every((v, i) => !i || v <= srt3[i - 1]) && nHead[0] === nHead[1] && nHead[0] === 13, JSON.stringify([srt1, srt2, srt3, nHead]));
    await pg.click('table.sheet th[data-sort="avg"]');
    const oa = await pg.evaluate(() => [...document.querySelectorAll("table.sheet tbody tr:not(.out)")].map(tr => tr.dataset.row));
    check(W + "the sort toggle: Gajewski's minutes (most first) after the reveal, the season average again on the team's header", og.every((v, i) => !i || v <= og[i - 1]) && oa.map(savg).every((v, i, a) => !i || v <= a[i - 1] + 1e-9), JSON.stringify([og, oa.map(savg)]));
    check(W + "his minutes at the reveal are kept as his blind minutes", rv.rev && rv.rev.ASU && JSON.stringify(rv.rev.ASU.jon) === JSON.stringify(jonAtReveal) && rv.rev.ASU.jon[P] === 30, JSON.stringify(rv.rev).slice(0, 300));
    const far = await pg.evaluate(T => S.rows.filter(r => r.team === T && S.outBy[r.id] === "none" && S.gj[r.id] != null && shown(r)).map(r => [Math.abs(S.jon[r.id] - S.gj[r.id]) >= 4 - 1e-9, !!document.querySelector('[data-lkc="' + r.id + '"] .lkc.kgj')]), T);
    const am = await pg.evaluate(T => { const want = Object.keys(autoChecks(T)).filter(i => document.querySelector('[data-lkc="' + i + '"]')), have = [...document.querySelectorAll(".lkc.kauto")].map(e => e.dataset.lookok); return [want.sort().join(), have.sort().join()]; }, T);
    const bl = await pg.evaluate(() => { const e = document.querySelector(".lkc.kgj:not(.dn)"); return e && e.dataset.lookok; }), au0 = await pg.evaluate(i => S.seen[i], bl); await pg.click('[data-lkc="' + bl + '"] .lkc.kgj');
    const bd = await pg.evaluate(i => [document.querySelector('[data-lkc="' + i + '"] .lkc.kgj').classList.contains("dn"), S.seen[i]], bl);
    check(W + "after the reveal the amber marks stay as they were and the blue ones are their own; a tap on blue clears only blue", am[0] === am[1] && am[0] && bd[0] && bd[1] === au0, JSON.stringify([am, bd, au0]));
    check(W + "after the reveal the blue marks are the players Gajewski has 4 or more minutes away, and only them", far.some(x => x[0]) && far.every(x => x[0] === x[1]), JSON.stringify(far));
    // the bump
    await pg.fill('[data-bump="' + P + '"]', "+1.5");
    const b1 = await pg.evaluate(id => S.bump[id], P);
    await pg.fill('[data-bump="' + asu[1].id + '"]', "-2");
    const b2 = await pg.evaluate(id => S.bump[id], asu[1].id);
    await pg.fill('[data-bump="' + asu[1].id + '"]', "");
    const b3 = await pg.evaluate(id => S.bump[id] === undefined, asu[1].id);
    check(W + "the bump: + / − points on Gajewski's projection (+1.5, −2, blank = none); his number itself doesn't move", b1 === 1.5 && b2 === -2 && b3 && await pg.evaluate(id => document.querySelector('tr[data-row="' + id + '"] .gjp').textContent, P) === GJFP[P].toFixed(1), JSON.stringify([b1, b2, b3]));
    // Core / Fade: one, the other, or neither
    const mk = id => pg.evaluate(id => ({ s: S.mark[id] || null, c: document.querySelector('[data-mark="core"][data-id="' + id + '"]').classList.contains("on"), f: document.querySelector('[data-mark="fade"][data-id="' + id + '"]').classList.contains("on") }), id);
    await pg.click('[data-mark="core"][data-id="' + P + '"]'); const m1 = await mk(P);
    await pg.click('[data-mark="fade"][data-id="' + P + '"]'); const m2 = await mk(P);
    await pg.click('[data-mark="fade"][data-id="' + P + '"]'); const m3 = await mk(P);
    await pg.click('[data-mark="core"][data-id="' + P + '"]');
    check(W + "Core / Fade chips: C on, F takes over, F again clears", m1.s === "core" && m1.c && !m1.f && m2.s === "fade" && !m2.c && m2.f && m3.s === null && !m3.c && !m3.f, JSON.stringify([m1, m2, m3]));

    // Save ASU: the grader's CSV (old columns as before, the new ones at the end) and the board's sheet
    await pg.click('[data-tsave="ASU"]');
    await pg.waitForFunction(() => /^Saved /.test(document.getElementById("saveLine").textContent));
    const line = await pg.textContent("#saveLine");
    const pc = puts.find(p => /^shadow_minutes\//.test(p.path)), ps = puts.find(p => /sheet\.json$/.test(p.path));
    const lines = pc.text.trim().split("\n"), head = lines[0], rec = lines.slice(1).map(l => l.split(","));
    const GJR = id => Math.round(GJFP[id] / GJMIN[id] * 100) / 100;
    const mine = rec.find(r => r[2] === P), other = rec.find(r => r[3] === "STC" && r[2] !== P);
    check(W + "Save ASU: two files, the minutes CSV and cbb/158001/sheet.json; the line says both", puts.length === 2 && pc.path === "shadow_minutes/2026-12-14_158001.csv" && ps.path === "cbb/158001/sheet.json" && /the board's sheet: ASU, 1 mark/.test(line) && !/late/.test(pc.body.message), line + " | " + puts.map(p => p.path));
    check(W + "the CSV: the grader's 14 columns as before, then jon_ppm, jon_floor (blank now), mark, gj_bump, draft, typed at the end", head === CSVHEAD + "," + NEWCOLS && rec.length > 40 && rec.every(r => r.length === 20), head);
    check(W + "the CSV row: the old columns as they were (ours, gj, jon 30, changed 1, late 0, blind 30; jon_lo / jon_hi blank), then Gajewski's rate, blank, core, 1.5, the draft, typed 1; one he left alone: the draft, typed 0",
          mine && mine[0] === "2026-12-14_158001" && mine[1] === PL[P].name && mine[3] === "ASU" && +mine[5] === GJMIN[P] && mine[6] === "30" && mine[7] === "1" && mine[9] === "0" && mine[11] === "" && mine[12] === "" && mine[13] === "30" &&
          mine.slice(14, 18).join() === GJR(P) + ",,core,1.5" && +mine[18] % 2 === 0 && mine[19] === "1" && other[6] === other[18] && other[19] === "0" && other && other[16] === "" && other[17] === "", JSON.stringify([mine, other]));
    const doc = JSON.parse(ps.text), dp = doc.players[P], asuIds = (await rowsHere(pg)).map(r => r.id);
    check(W + "sheet.json: kind, slate, saved_at, gj_scale 0.9, teams {ASU: when}, players = ASU's rows only", doc.kind === "sheet" && doc.slate === "2026-12-14_158001" && doc.gj_scale === 0.9 && /^\d{4}-\d\d-\d\dT/.test(doc.saved_at) &&
          Object.keys(doc.teams).join() === "ASU" && doc.teams.ASU === doc.saved_at && Object.values(doc.players).every(p => p.team === "ASU") && asuIds.every(i => doc.players[i]), JSON.stringify([Object.keys(doc), doc.teams, Object.keys(doc.players).length]));
    const un = doc.players[asu[4].id];
    check(W + "sheet.json player: {team, min, min_blind, ppm, draft, typed, mark, bump, gj_min, gj_fp, ppm_auto}; ppm is Gajewski's rate once revealed; typed says who set the minutes",
          Object.keys(dp).join() === "team,min,min_blind,ppm,draft,typed,mark,bump,gj_min,gj_fp,ppm_auto" && dp.ppm === GJR(P) && un.ppm === GJR(asu[4].id) && rec.find(r => r[2] === asu[4].id)[14] === String(un.ppm) && dp.min === 30 && dp.min_blind === 30 && dp.typed === true && dp.draft % 2 === 0 && dp.mark === "core" && dp.bump === 1.5 && dp.gj_min === GJMIN[P] && dp.gj_fp === GJFP[P] &&
          un.mark === null && un.bump === null && un.typed === false && un.gj_fp === GJFP[asu[4].id], JSON.stringify([dp, un]));

    // a second team: marks, save; the sheet keeps ASU's rows (merged with the file there)
    await tab(pg, "STC");
    const stc = await rowsHere(pg), Q = stc[0].id;
    await pg.click('[data-reveal="STC"]'); await pg.click('[data-mark="fade"][data-id="' + Q + '"]');
    await pg.click('[data-tsave="STC"]');
    await pg.waitForFunction(() => /board's sheet: STC/.test(document.getElementById("saveLine").textContent));
    const d2 = JSON.parse(puts.filter(p => /sheet\.json$/.test(p.path)).pop().text);
    check(W + "saving STC keeps ASU's rows on the sheet (merged): both teams listed, ASU's core and STC's fade there",
          Object.keys(d2.teams).sort().join() === "ASU,STC" && d2.players[P] && d2.players[P].mark === "core" && d2.players[P].typed === true && d2.players[Q].mark === "fade" && d2.players[Q].team === "STC" && d2.teams.ASU === doc.saved_at && d2.teams.STC === d2.saved_at &&
          puts.filter(p => /sheet\.json$/.test(p.path)).pop().body.sha === "s0", JSON.stringify([d2.teams, d2.players[P], d2.players[Q]]));

    // Review cores and fades: every mark across the slate, a click takes one off, a click on a name opens his team; no counter
    const hiddenBefore = await pg.evaluate(() => document.getElementById("review").hidden);
    await pg.click("#rev");
    const rvw = await pg.evaluate(() => ({ btn: document.getElementById("rev").textContent, hidden: document.getElementById("review").hidden,
      rows: [...document.querySelectorAll("#review tr[data-rvrow]")].map(tr => [tr.dataset.rvrow].concat([...tr.querySelectorAll("td")].map(td => td.textContent))) }));
    check(W + "Review cores and fades: both marks in one list (mark, player, team, salary, ownership, his minutes / Gajewski's); the button carries no count",
          hiddenBefore && !rvw.hidden && rvw.btn === "Review cores and fades" && rvw.rows.length === 2 && rvw.rows[0][0] === P && rvw.rows[0].slice(1, 7).join("|") === ["C", PL[P].name, "ASU", (PL[P].salary / 1000).toFixed(1), OWN[P].toFixed(1), "30 / " + f1(GJMIN[P])].join("|") &&
          rvw.rows[1][0] === Q && rvw.rows[1][1] === "F" && rvw.rows[1][3] === "STC", JSON.stringify(rvw));
    await pg.click('#review [data-go="' + P + '"]');
    const went = await pg.evaluate(() => ({ team: document.querySelector(".team").dataset.team, selp: document.querySelector(".selp").dataset.selp }));
    await pg.click('#review [data-unmark="' + Q + '"]');
    const after = await pg.evaluate(q => ({ rows: document.querySelectorAll("#review tr[data-rvrow]").length, mark: S.mark[q] === undefined }), Q);
    check(W + "review: a click on a name opens his team with his games up; × takes the mark off", went.team === "ASU" && went.selp === P && after.rows === 1 && after.mark, JSON.stringify([went, after]));
    // STC saved again without its mark: STC's rows replaced, ASU's kept
    await tab(pg, "STC"); await pg.click('[data-tsave="STC"]');
    await pg.waitForFunction(n => window.__n !== n && /board's sheet: STC$/.test(document.getElementById("saveLine").textContent.trim()), 0);
    const d3 = JSON.parse(puts.filter(p => /sheet\.json$/.test(p.path)).pop().text);
    check(W + "saving STC again replaces STC's rows (the fade gone) and still keeps ASU's", d3.players[Q].mark === null && d3.players[P].mark === "core" && Object.keys(d3.players).length === Object.keys(d2.players).length, JSON.stringify([d3.players[Q], d3.players[P]]));

    // a team off 200 isn't saved; nothing is written
    await pg.fill('[data-j="' + Q + '"]', "0"); const nBefore = puts.length;
    await pg.click('[data-tsave="STC"]');
    const bad = await pg.textContent('[data-tsl="STC"]');
    check(W + "a team that doesn't add up to 200 isn't saved (nothing written)", /Not saved: STC don't add up to 200/.test(bad) && puts.length === nBefore, bad);
    await pg.click('[data-fit="STC"]');

    // his work is kept in this browser: mark, bump after a reload
    await pg.reload(); await pg.waitForSelector(".team [data-j]"); await tab(pg, "ASU");
    const kept = await pg.evaluate(id => ({ ty: S.typed[id], all: Object.fromEntries(S.rows.filter(r => r.team === "ASU").map(r => [r.id, S.jon[r.id]])), mark: S.mark[id], bump: S.bump[id], j: S.jon[id], rev: !!S.rev.ASU, bumpBox: document.querySelector('[data-bump="' + id + '"]').value }), P);
    check(W + "after a reload his mark, bump and minutes are back, the team still revealed", kept.ty === 1 && Object.keys(kept.all).every(i => !doc.players[i] || kept.all[i] === doc.players[i].min) && kept.mark === "core" && kept.bump === 1.5 && kept.j === 30 && kept.rev && kept.bumpBox === "+1.5", JSON.stringify(kept));
    // Save every team: the sheet lists all six
    await pg.click("#save");
    await pg.waitForFunction(() => /board's sheet: 6 teams/.test(document.getElementById("saveLine").textContent));
    const d4 = JSON.parse(puts.filter(p => /sheet\.json$/.test(p.path)).pop().text);
    check(W + "Save every team: the sheet lists all six teams, every shown player on it", Object.keys(d4.teams).length === 6 && Object.keys(d4.players).length === puts.filter(p => /^shadow_minutes/.test(p.path)).pop().text.trim().split("\n").length - 1 && d4.players[P].mark === "core",
          JSON.stringify([Object.keys(d4.teams), Object.keys(d4.players).length]));
    const scx = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(W + "no horizontal page scroll (the wide table scrolls inside its own box)", scx <= 0, scx);
    check(W + "no page errors", !errors.length, errors.join(" | "));
    if (process.env.SHOT) await pg.screenshot({ path: path.join(process.env.SHOT, "sheet_" + width + ".png"), fullPage: true });
    await ctx.close();
  }

  // two devices, one sheet (2026-12-30): the phone saves a team, the computer picks up the rest
  { const store = {}, O = { local: true, own: "shown", store }, T = "ASU", st = (pg, t) => pg.evaluate(t => ({ jon: Object.fromEntries(S.rows.filter(r => r.team === t && S.jon[r.id] > 0).map(r => [r.id, S.jon[r.id]])), typed: S.rows.filter(r => r.team === t && S.typed[r.id]).map(r => r.id).join(),
      tick: document.querySelector('[data-svt="' + t + '"]').textContent, hid: JSON.stringify(hidOf(t)), rev: !!S.rev[t], blind: S.rev[t] && JSON.stringify(S.rev[t].jon), mark: JSON.stringify(S.rows.filter(r => r.team === t).map(r => S.mark[r.id] || 0)), bump: JSON.stringify(S.rows.filter(r => r.team === t).map(r => S.bump[r.id] || 0)), tot: teamTotal(t) }), t);
    const saveT = async (pg, t) => { await tab(pg, t); await pg.click('[data-tsave="' + t + '"]'); await pg.waitForFunction(t => new RegExp("board's sheet: " + t).test(document.getElementById("saveLine").textContent) && isSaved(t), t); };
    const old = await open(browser, 1280, Object.assign({ time: "2026-12-14T19:00:00Z" }, O));        // a computer tab open since before the phone's save
    const ph = await open(browser, 390, Object.assign({ time: "2026-12-14T20:00:00Z" }, O));
    await tab(ph.pg, T); const ids = (await rowsHere(ph.pg)).map(r => r.id), P1 = ids[2];
    await ph.pg.click('.selp [data-hide="ASU"]'); await ph.pg.fill('[data-j="' + P1 + '"]', "25"); await ph.pg.click('[data-fit="ASU"]'); await ph.pg.click('[data-reveal="ASU"]');
    await ph.pg.evaluate(i => document.querySelector('[data-mark="core"][data-id="' + i + '"]').click(), P1); await ph.pg.fill('[data-bump="' + P1 + '"]', "2");
    const t0 = await st(ph.pg, T); await saveT(ph.pg, T); const A = await st(ph.pg, T);
    const co = await open(browser, 1280, Object.assign({ time: "2026-12-14T21:00:00Z" }, O)); const B = await st(co.pg, T), B2 = await st(co.pg, "STC");
    check("two devices: a team saved on the phone opens on the computer as he left it (minutes, who set them, the game left out, the reveal and his blind minutes, core, bump), ticked; the others are drafts, not ticked",
          t0.tick === "" && A.tick === "✓" && JSON.stringify(A) === JSON.stringify(B) && B.jon[P1] === 25 && B.typed === P1 && B.rev && B.hid !== "{}" && B2.tick === "" && B2.typed === "" && B2.tot === 200, JSON.stringify([t0.tick, A, B, B2]));
    await tab(co.pg, "STC"); await co.pg.fill('[data-j="' + Object.keys(B2.jon)[0] + '"]', "31"); await co.pg.click('[data-fit="STC"]'); await saveT(co.pg, "STC");
    await co.pg.click('[data-tab="ASU"]'); await co.pg.click('#nSeg [data-n="5"]'); const B3 = await st(co.pg, T);
    check("two devices: another view of the games never drafts a saved team again", JSON.stringify(B3.jon) === JSON.stringify(A.jon) && B3.tick === "✓", JSON.stringify([A.jon, B3]));
    // the tab open since before: Save every team brings the saved ones in first
    const o0 = await st(old.pg, T); await old.pg.clock.setFixedTime(new Date("2026-12-14T22:00:00Z")).catch(() => {}); await old.pg.click("#save"); await old.pg.waitForFunction(() => /board's sheet: 6 teams/.test(document.getElementById("saveLine").textContent));
    const o1 = await st(old.pg, T), o2 = await st(old.pg, "STC"), dF = JSON.parse(Buffer.from(store["cbb/158001/sheet.json"], "base64").toString("utf8")), cF = Buffer.from(store["shadow_minutes/2026-12-14_158001.csv"], "base64").toString("utf8").split("\n").find(l => l.split(",")[2] === P1).split(",");
    check("two devices: Save every team from a tab open since before keeps the teams saved elsewhere, on the sheet and in the minutes file", o0.typed === "" && o1.typed === P1 && dF.players[P1].min === 25 && dF.players[P1].typed === true && dF.players[P1].bump === 2 && cF[6] === "25" && dF.players[Object.keys(B2.jon)[0]].min === 31 && o2.typed !== "", JSON.stringify([o0.typed, o1.typed, dF.players[P1], cF, o2.typed]));
    // a change here since his last save stays, and says so; pressing the team's Save keeps it over the other device's
    await tab(ph.pg, "STC"); const Q1 = Object.keys(B2.jon)[1]; await ph.pg.fill('[data-j="' + Q1 + '"]', "9"); await ph.pg.click('[data-fit="STC"]'); const s1 = await st(ph.pg, "STC"); await saveT(ph.pg, "STC"); const s2 = await st(ph.pg, "STC"), dG = JSON.parse(Buffer.from(store["cbb/158001/sheet.json"], "base64").toString("utf8"));
    check("two devices: the team he just worked on and saves here wins", s1.jon[Q1] === 9 && JSON.stringify(s2.jon) === JSON.stringify(s1.jon) && dG.players[Q1].min === 9, JSON.stringify([s1, s2.jon]));
    await tab(ph.pg, T); await ph.pg.fill('[data-j="' + P1 + '"]', "24"); const l1 = [await ph.pg.textContent('[data-svl="ASU"]'), (await st(ph.pg, T)).tick];
    await ph.pg.reload(); await ph.pg.waitForSelector(".team [data-j]"); const l2 = await st(ph.pg, T);
    check("two devices: an unsaved change says so, loses the tick and is still there after a reload", /changed since you saved/.test(l1[0]) && l1[1] === "" && l2.jon[P1] === 24 && l2.tick === "", JSON.stringify([l1, l2]));
    check("two devices: no page errors", !ph.errors.length && !co.errors.length && !old.errors.length, JSON.stringify([ph.errors, co.errors, old.errors]));
    await old.ctx.close(); await ph.ctx.close(); await co.ctx.close(); }

  // after lock: a save is marked late (the commit message and the CSV's late column), on both files
  { const { ctx, pg, errors, puts } = await open(browser, 1280, { local: true, time: "2026-12-15T02:00:00Z", own: "shown" });
    await tab(pg, "ASU"); await pg.click('[data-tsave="ASU"]');
    await pg.waitForFunction(() => /Saved LATE/.test(document.getElementById("saveLine").textContent));
    const pc = puts.find(p => /^shadow_minutes/.test(p.path)), ps = puts.find(p => /sheet\.json$/.test(p.path));
    check("after lock: Saved LATE, both commits marked (late), the CSV's late column 1", /\(late\)$/.test(pc.body.message) && /\(late\)$/.test(ps.body.message) && pc.text.trim().split("\n").slice(1).every(l => l.split(",")[9] === "1") && /locked/.test(await pg.textContent("#lockLine")),
          pc.body.message + " | " + ps.body.message);
    check("after lock: no page errors", !errors.length, errors.join(" | "));
    await ctx.close(); }

  // the sheet's save fails: the minutes file is saved and the line says the board's sheet was not
  { const { ctx, pg, puts } = await open(browser, 1280, { local: true, time: "2026-12-14T20:00:00Z", own: "shown", putStatus: { "cbb/158001/sheet.json": 409 } });
    await tab(pg, "ASU"); await pg.click('[data-tsave="ASU"]');
    await pg.waitForFunction(() => /NOT saved/.test(document.getElementById("saveLine").textContent));
    const l = await pg.textContent("#saveLine");
    check("a failed sheet save: the minutes file is in, the line says the board's sheet was NOT saved", /^Saved /.test(l) && /board's sheet was NOT saved: save failed \(409\)/.test(l) && puts.length === 2, l);
    await ctx.close(); }

  // a sheet file already there for another slate is not merged into this one's
  { const other = { kind: "sheet", slate: "2026-12-13_157999", players: { "1": { team: "XXX", min: 5 } }, teams: { XXX: "x" } };
    {   // the main page's Build field ownership (dk-sync cbb/<dg>/own.json) beats the mirror's copy
      const ownDoc = { kind: "own", slate: "2026-12-14_158001", at: "2026-12-14T19:59:00Z", gj: true, browser: true, players: {} };
      const o0 = await open(browser, 1280, { local: true, time: "2026-12-14T20:00:00Z", own: "shown" });
      const anyId = await o0.pg.evaluate(() => document.querySelector("table.sheet tbody tr").dataset.row); await o0.ctx.close();
      ownDoc.players[anyId] = 77.7;
      const o1 = await open(browser, 1280, { local: true, time: "2026-12-14T20:00:00Z", own: "shown", store: { "cbb/158001/own.json": Buffer.from(JSON.stringify(ownDoc)).toString("base64") } });
      const got = await o1.pg.evaluate(id => [document.querySelector('table.sheet tr[data-row="' + id + '"] .own').textContent, document.body.textContent.includes("your Build field on the main page")], anyId);
      check("ownership: the main page's Build field save is used when it is newer than the mirror's", got[0] === "77.7%" && got[1] === true, JSON.stringify(got)); await o1.ctx.close();
    }
    const { ctx, pg, puts } = await open(browser, 1280, { local: true, time: "2026-12-14T20:00:00Z", own: "shown", store: { "cbb/158001/sheet.json": Buffer.from(JSON.stringify(other)).toString("base64") } });
    await tab(pg, "ASU"); await pg.click('[data-tsave="ASU"]');
    await pg.waitForFunction(() => /board's sheet: ASU/.test(document.getElementById("saveLine").textContent));
    const d = JSON.parse(puts.find(p => /sheet\.json$/.test(p.path)).text);
    check("a sheet file from another slate is replaced, not merged", d.slate === "2026-12-14_158001" && !d.players["1"] && Object.keys(d.teams).join() === "ASU", JSON.stringify([d.slate, d.teams]));
    await ctx.close(); }

  // no sync token: nothing written, Download CSV named
  { const { ctx, pg, puts } = await open(browser, 1280, { local: true, time: "2026-12-14T20:00:00Z", own: "shown", noToken: true });
    await tab(pg, "ASU"); await pg.click('[data-tsave="ASU"]');
    const l = await pg.textContent("#saveLine");
    check("no sync token: not saved, Download CSV named", /No sync token/.test(l) && /Download CSV/.test(l) && puts.length === 0, l);
    await ctx.close(); }

  // a team_games file from before ([min, started], no fantasy points) still reads: minutes and games as before, the rates blank
  { const { ctx, pg, errors } = await open(browser, 1280, { local: true, time: "2026-12-14T20:00:00Z", own: "shown", oldGames: true });
    await tab(pg, "ASU");
    const o = await pg.evaluate(() => { const id = document.querySelector("table.sheet tbody tr").dataset.row; return { src: document.getElementById("srcLine").textContent, sum: document.querySelector(".sumr").textContent,
      dk: [...document.querySelectorAll(".selp .dkp")].map(x => x.textContent), mins: [...document.querySelectorAll(".selp table.tlt tbody tr td.n")].map(x => x.textContent),
      fl: document.querySelector('[data-j="' + id + '"]').value }; });
    check("an old team_games file ([min, started]) still reads: the games and minutes show, DK and the rates are blank, the draft still made",
          /no fantasy points in this file yet/.test(o.src) && /no fantasy points on file/.test(o.sum) && /avg/.test(o.sum) && o.dk.length === 7 && o.dk.every(x => x === "–") && o.mins.some(x => /^\d/.test(x)) && /^\d/.test(o.fl) && !errors.length,
          JSON.stringify(o) + errors.join(" | "));
    await ctx.close(); }

  // ownership: the field file's when the shown-ownership file has no slate; a dash when neither has it
  { const a = await open(browser, 1280, { local: true, time: "2026-12-14T20:00:00Z", own: "field" });
    await tab(a.pg, "ASU"); await a.pg.click('[data-reveal="ASU"]');
    const id = (await rowsHere(a.pg))[0].id, o1 = await a.pg.evaluate(id => [document.getElementById("srcLine").textContent, document.querySelector('tr[data-row="' + id + '"] .own').textContent.replace("%", "")], id);
    await a.ctx.close();
    const b = await open(browser, 1280, { local: true, time: "2026-12-14T20:00:00Z" });
    await tab(b.pg, "ASU"); await b.pg.click('[data-reveal="ASU"]');
    const o2 = await b.pg.evaluate(id => [document.getElementById("srcLine").textContent, document.querySelector('tr[data-row="' + id + '"] .own').textContent.replace("%", "")], id);
    check("ownership: the field file's when the shown ownership has none; a dash and 'none for this slate yet' when neither does",
          /field file's ownership/.test(o1[0]) && o1[1] === OWN[id].toFixed(1) && /ownership: none for this slate yet/.test(o2[0]) && o2[1] === "–" && !b.errors.length, JSON.stringify([o1, o2]));
    await b.ctx.close(); }

  // no Gajewski file on this browser: nothing to reveal, the marks and bump are open, Gajewski's columns read a dash
  { const { ctx, pg, errors } = await open(browser, 1280, { local: true, time: "2026-12-14T20:00:00Z", own: "shown", gj: false });
    await tab(pg, "ASU");
    const o = await pg.evaluate(() => ({ src: document.getElementById("srcLine").textContent, rev: document.querySelectorAll("[data-reveal]").length, marks: document.querySelectorAll("[data-mark]").length > 0,
      gjp: document.querySelector("table.sheet .gjp").textContent, dl: document.querySelector("[data-dm]").textContent }));
    check("no Gajewski file: the line says so, no Reveal button, his columns read a dash, the marks are open", /no Gajewski file on this browser/.test(o.src) && o.rev === 0 && o.marks && o.gjp === "–" && o.dl === "–" && !errors.length, JSON.stringify(o));
    await ctx.close(); }

  // the mirror's cbb_shadow/ serves the games when this site has none; marks from the synced file; Like tonight still counts
  { const { ctx, pg, errors, shadowGets } = await open(browser, 1280, { synced: true, time: "2026-12-14T20:00:00Z", own: "shown", mirror: true, like: true });
    await tab(pg, "STC");
    const o = await pg.evaluate(() => ({ src: document.getElementById("srcLine").textContent, like: (document.querySelector("[data-like]") || {}).textContent, rows: document.querySelectorAll(".selp table.tlt tbody tr").length, rate: (document.querySelector(".sumr [data-rate]") || {}).textContent }));
    check("the mirror's cbb_shadow/ serves the games when this site has none; the synced marks; Like tonight's count",
          shadowGets.some(u => /cbb_shadow\/team_games/.test(u)) && /your synced marks/.test(o.src) && /box scores through/.test(o.src) && /^\d+ of 10 games (count|had)/.test(o.like) && o.rows > 0 && /^\d\.\d\d$/.test(o.rate) && !errors.length, JSON.stringify(o) + errors.join(" | "));
    await ctx.close(); }

  // the default slate without ?slate=: the page still opens on a slate
  { const { ctx, pg, errors } = await open(browser, 1280, { local: true, time: "2026-12-14T20:00:00Z", own: "shown", noSlate: true });
    check("without ?slate= the page opens on today's slate", await pg.evaluate(() => String(S.slate.draft_group_id)) === "158001" && !errors.length, errors.join(" | "));
    await ctx.close(); }


  // ---------- Review ----------
  { const REVIEW = JSON.parse(fs.readFileSync(path.join(FIX, "review.json"))), NOTES = JSON.parse(fs.readFileSync(path.join(FIX, "notes.json")));
    const b64 = o => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64");
    const ASU = Object.keys(PL).filter(i => PL[i].team === "ASU").sort((a, b) => (PL[b].min || 0) - (PL[a].min || 0)), A = ASU[0], B = ASU[1], C = ASU[2], EA = String(PL[A].espn);
    const RA = REVIEW.teams.ASU.players.find(r => r.id === A);
    const SHEET = { kind: "sheet", slate: "2026-12-14_158001", saved_at: "2026-12-14T20:00:00Z", gj_scale: 0.9, teams: { ASU: "2026-12-14T20:00:00Z" }, players: {
      [A]: { team: "ASU", min: 30, min_blind: 30, ppm: 1.1, floor: 24, mark: null, bump: 1.5, gj_min: 33, gj_fp: 35 }, [B]: { team: "ASU", min: 31, min_blind: 31, ppm: null, floor: null, mark: "fade", bump: null, gj_min: 32, gj_fp: null } } };
    const CSV = CSVHEAD + "\n2026-12-14_158001," + PL[C].name + "," + C + ",ASU,35.4,31,29,1,none,0,2026-12-14T20:00:00Z,,,29\n";
    const store0 = () => ({ "cbb_notes.json": b64(NOTES), "cbb/158001/sheet.json": b64(SHEET), "shadow_minutes/2026-12-14_158001.csv": b64(CSV) });
    const rv = { review: { "2026-12-14_158001": REVIEW }, wait: "[data-rvteam]", local: true, own: "shown", gj: false };        // no Gajewski file on this browser: his numbers from the saved sheet only
    for (const width of [1280, 390]) {
      const { ctx, pg, errors, puts, store } = await open(browser, width, Object.assign({ time: "2026-12-15T12:00:00Z", store: store0() }, rv));
      const tag = " (" + width + ")";
      const o = await pg.evaluate(() => ({ mode: S.mode, rv: document.body.classList.contains("rvmode"), seg: !document.getElementById("modeSeg").hidden, on: document.querySelector("#modeSeg .on").dataset.mode,
        save: getComputedStyle(document.getElementById("save").parentElement).display, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
        users: Object.fromEntries([...document.querySelectorAll("[data-user]")].map(e => [e.dataset.user, e.textContent])), field: document.querySelector("[data-rvusers]").textContent }));
      check("a finished slate with a review file opens in Review, the working bar hidden, the Review | Sheet toggle shown" + tag, o.mode === "review" && o.rv && o.seg && o.on === "review" && o.save === "none" && !errors.length, JSON.stringify(o) + errors.join("|"));
      check("Review: no horizontal page scroll" + tag, o.sw <= o.cw, o.sw + " > " + o.cw);
      check("Review: a line a benchmark user: entries, distinct lineups, top-10% rate; one with no entries says so" + tag,
            /40 entries · 20 distinct lineups · top 10% with 5% of them/.test(o.users.jonboyjackson) && /20 entries · 5 distinct lineups · top 10% with 40%/.test(o.users.dbaggot3) && /30 entries · 1 distinct lineup ·/.test(o.users.zachj7) &&
            /no entries in the mains that night/.test(o.users.bulldog0202) && /2 contests, 1,000 entries/.test(o.field), JSON.stringify(o.users));
      await tab(pg, "ASU");
      const pop = await pg.evaluate(() => ({ rows: [...document.querySelectorAll("table.pop tbody tr")].map(tr => tr.classList.contains("sep") ? tr.dataset.sep : [+tr.dataset.st, +tr.children[2].textContent, tr.children[3].textContent, tr.querySelectorAll(".tl i").length]),
        head: document.querySelector("[data-rvteam] .thd").textContent, nopbp: !!document.querySelector("[data-nopbp]") }));
      const st = pop.rows.slice(1, 6), bn = pop.rows.slice(7);
      check("Review: that night's game lists the starters first by minutes, then the bench by minutes, with minutes and DK points" + tag,
            pop.rows[0] === "Starters" && pop.rows[6] === "Bench" && st.map(r => r[1]).join() === "34,30,28,25,22" && st.every(r => r[0] === 1) && bn.map(r => r[1]).join() === "18,12,6,3" && bn.every(r => r[0] === 0) &&
            st[2][2] === "25.2" && st.every(r => r[3] === 2) && !pop.nopbp, JSON.stringify(pop.rows));
      check("Review: the team's header carries the final score, the result and the pregame line" + tag, /ASU 78,.*ORST.*70.*W \+8/.test(pop.head) && /line ASU −4\.5 · O\/U 141\.5/.test(pop.head), pop.head);
      const cells = id => pg.evaluate(id => { const tr = document.querySelector('[data-rrow="' + id + '"]'); return Object.assign(Object.fromEntries([...tr.querySelectorAll("[data-c]")].map(td => [td.dataset.c, td.textContent])),
        Object.fromEntries([...tr.querySelectorAll("[data-d]")].map(td => ["d_" + td.dataset.d, td.textContent])), { cls: tr.querySelector('[data-d="gj"]').className, uf: tr.querySelector('[data-c="min"]').classList.contains("uf"), bok: (tr.querySelector("[data-bok]") || { dataset: {} }).dataset.bok || "" }); }, id);
      const ca = await cells(A), cb = await cells(B), cc = await cells(C);
      check("Review: before (ours, Gajewski's from the saved sheet, his minutes, rate, floor, hand projection, ownership, bump), after (minutes, points, real ownership) and the differences" + tag,
            ca.gjm === "33" && ca.you === "30" && ca.floor === "24" && ca.hand === "33.0" && ca.gjp === "35.0" && ca.ownp === "20.0%" && /^\+1\.5 ✗$/.test(ca.bump) && ca.bok === "0" && !ca.uf &&
            ca.min === "28" && ca.dk === "25.2" && ca.own === "30.0%" && ca.d_own === "+10.0" && ca.d_gj === "−5.0" && ca.d_you === "−2.0" && ca.d_pts === "−6.3" && /neg/.test(ca.cls), JSON.stringify(ca));
      check("Review: what isn't saved reads a dash; a player only in his minutes file takes his and Gajewski's minutes from it" + tag,
            cb.hand === "–" && cb.gjp === "–" && cb.d_pts === "–" && cb.you === "31" && cc.you === "29" && cc.gjm === "31" && cc.d_gj === "−9.0", JSON.stringify([cb, cc]));
      const chips = id => pg.evaluate(id => Object.fromEntries([...document.querySelectorAll('[data-rrow="' + id + '"] [data-chip]')].map(e => [e.dataset.chip, [e.textContent, e.dataset.mk || "", e.classList.contains("lu"), e.title]])), id);
      const ka = await chips(A), kb = await chips(B), kc = await chips(C);
      check("Review: four marks a player: C at 50%+ of the user's lineups, F when the field has 20%+ and he 5% or less, his share otherwise; exposure on hover" + tag,
            ka.dbaggot3[1] === "core" && ka.dbaggot3[0] === "80" && /in 80% of his 5 distinct lineups · the field 30%/.test(ka.dbaggot3[3]) && ka.zachj7[0] === "40" && !ka.zachj7[1] && kb.dbaggot3[1] === "fade" && kb.zachj7[1] === "core" &&
            kc.dbaggot3[0] === "20" && /no entries/.test(ka.bulldog0202[3]) && ka.bulldog0202[0] === "·", JSON.stringify([ka, kb, kc]));
      check("Review: his own mark is the sheet's (solid); with none, the one his lineups show (outlined)" + tag,
            ka.me[1] === "core" && ka.me[0] === "60" && ka.me[2] === true && /in 60% of your 20 distinct lineups/.test(ka.me[3]) && kb.me[1] === "fade" && kb.me[2] === false && /your fade mark/.test(kb.me[3]), JSON.stringify([ka.me, kb.me]));
      if (width === 1280) {
        // every review column sorts: actual points most first, least first on a second click; the team's name puts the order back
        const rcol = () => pg.evaluate(() => [...document.querySelectorAll("table.rvt tbody tr[data-rrow]")].map(tr => parseFloat(tr.querySelector('[data-c="dk"]').textContent)).filter(x => !isNaN(x)));
        const r0 = await pg.evaluate(() => [...document.querySelectorAll("table.rvt tbody tr[data-rrow]")].map(tr => tr.dataset.rrow).join());
        await pg.click('table.rvt th[data-rsort="dk"]'); const rs1 = await rcol(); await pg.click('table.rvt th[data-rsort="dk"]'); const rs2 = await rcol();
        await pg.click('table.rvt th[data-rsort=""]'); const r1 = await pg.evaluate(() => [...document.querySelectorAll("table.rvt tbody tr[data-rrow]")].map(tr => tr.dataset.rrow).join());
        check("Review: every column sorts (points most first, then least first), and the team's name puts starters-then-bench back", rs1.every((v, i) => !i || v <= rs1[i - 1]) && rs2.every((v, i) => !i || v >= rs2[i - 1]) && r0 === r1 &&
              await pg.evaluate(() => document.querySelectorAll("table.rvt thead tr:last-child th.so").length) === 22, JSON.stringify([rs1, rs2]));
        await tab(pg, "ORST");
        const np = await pg.evaluate(() => ({ nopbp: (document.querySelector("[data-nopbp]") || {}).textContent, bars: document.querySelectorAll("table.pop .tl.nb").length, rows: document.querySelectorAll("table.pop tr[data-pop]").length }));
        check("Review: a game with no play-by-play shows minutes-only rows and says so", /no play-by-play for this game: minutes only/.test(np.nopbp) && np.bars === np.rows && np.rows === 9, JSON.stringify(np));
        await tab(pg, "ASU");
        // notes: the row is open for a player with a note (the older one listed); a new line saves merged
        const n0 = await pg.evaluate(e => ({ open: !!document.querySelector('[data-nrow="' + e + '"]'), old: (document.querySelector('[data-nrow="' + e + '"] .old') || {}).textContent, rows: document.querySelectorAll("tr.nr").length }), EA);
        check("Review notes: a player with a note has his row open with the older note; the others open on the pencil", n0.open && /12\/10.*sat the last 6 minutes/.test(n0.old) && n0.rows === 1, JSON.stringify(n0));
        await pg.fill('[data-note="' + EA + '"]', "made-up: closes games now"); await pg.locator('[data-note="' + EA + '"]').blur();
        await pg.waitForFunction(e => /Saved/.test((document.querySelector('[data-nsl="' + e + '"]') || {}).textContent || ""), EA);
        const p1 = puts.filter(p => p.path === "cbb_notes.json"), d1 = JSON.parse(p1[0].text), mine = d1.players[EA].find(n => n.slate === "2026-12-14_158001"), other = Object.keys(NOTES.players).find(k => k !== EA);
        check("a note saves on blur to cbb_notes.json by ESPN id, merged with the file there (his older note and the other players' kept), with the file's sha",
              p1.length === 1 && d1.kind === "cbb_notes" && d1.players[EA].length === 2 && mine.note === "made-up: closes games now" && mine.by === "jon" && /^2026-12-15T12:/.test(mine.at) &&
              JSON.stringify(d1.players[other]) === JSON.stringify(NOTES.players[other]) && p1[0].body.sha === "s0" && !Object.keys(mine).some(k => ["at", "slate", "note", "by"].indexOf(k) < 0), p1.length && p1[0].text);
        await pg.fill('[data-note="' + EA + '"]', "made-up: closes games, 30+ in close ones"); await pg.locator('[data-note="' + EA + '"]').blur();
        await pg.waitForFunction(() => S.notes.players && Object.keys(S.notes.players).length && document.querySelectorAll("tr.nr").length === 1);
        await pg.waitForFunction(n => n === 2, puts.filter(p => p.path === "cbb_notes.json").length).catch(() => {});
        await pg.waitForTimeout(200);
        const p2 = puts.filter(p => p.path === "cbb_notes.json"), d2 = JSON.parse(p2[p2.length - 1].text);
        check("editing the slate's note replaces it (one note a slate), never a second copy", p2.length === 2 && d2.players[EA].length === 2 && d2.players[EA].filter(n => n.slate === "2026-12-14_158001")[0].note === "made-up: closes games, 30+ in close ones", p2.length + " " + JSON.stringify(d2.players[EA]));
        // a pencil opens another player's note line
        await pg.click('[data-rrow="' + B + '"] [data-nbtn]');
        check("the pencil opens a note line for a player with none", await pg.evaluate(e => !!document.querySelector('[data-note="' + e + '"]'), String(PL[B].espn)));
        // the toggle: the sheet he saved, and back
        await pg.click('#modeSeg [data-mode="sheet"]'); await pg.waitForSelector(".team [data-j]");
        const sh = await pg.evaluate(() => ({ mode: S.mode, rv: document.body.classList.contains("rvmode"), save: getComputedStyle(document.getElementById("save").parentElement).display }));
        await pg.click('#modeSeg [data-mode="review"]'); await pg.waitForSelector("[data-rvteam]");
        check("the toggle flips to the working sheet and back", sh.mode === "sheet" && !sh.rv && sh.save !== "none" && await pg.evaluate(() => S.mode) === "review" && !errors.length, JSON.stringify(sh) + errors.join("|"));
        void store;
      }
      await ctx.close();
    }

    // a slate off the mirror (the review index): Review only; its note shows on the working sheet of another slate for the same ESPN id
    { const OLD = JSON.parse(JSON.stringify(REVIEW)); OLD.slate = "2026-12-12_157900"; OLD.start = "2026-12-13T00:30Z";
      const idx = [{ slate: "2026-12-12_157900", start: "2026-12-13T00:30Z", games: 1, standings: true }], store = { "cbb_notes.json": b64(NOTES) };
      const a = await open(browser, 1280, { time: "2026-12-14T20:00:00Z", store, index: idx, review: { "2026-12-12_157900": OLD }, slate: "157900", wait: "[data-rvteam]", local: true, own: "shown" });
      const o = await a.pg.evaluate(() => ({ mode: S.mode, dis: document.querySelector('#modeSeg [data-mode="sheet"]').disabled, opts: [...document.querySelectorAll("#slate option")].map(x => x.textContent), val: document.getElementById("slate").value }));
      check("a slate off the mirror is listed from the review index and opens in Review only (Sheet disabled)", o.mode === "review" && o.dis && o.val === "157900" && /2026-12-12 · 1 games · 157900 · review/.test(o.opts[0]) && o.opts.length === 2 && !a.errors.length, JSON.stringify(o) + a.errors.join("|"));
      await tab(a.pg, "ASU");
      await a.pg.fill('[data-note="' + EA + '"]', "made-up: minutes capped near 28"); await a.pg.locator('[data-note="' + EA + '"]').blur();
      await a.pg.waitForFunction(e => /Saved/.test((document.querySelector('[data-nsl="' + e + '"]') || {}).textContent || ""), EA);
      await a.ctx.close();
      const b = await open(browser, 1280, { time: "2026-12-14T20:00:00Z", store, index: idx, local: true, own: "shown" });
      await tab(b.pg, "ASU"); await b.pg.click('[data-pp="' + A + '"]');
      const w = await b.pg.evaluate(([e, a2, b2]) => ({ mode: S.mode, seg: document.getElementById("modeSeg").hidden, note: (document.querySelector('.selp [data-pnote="' + e + '"]') || {}).textContent,
        older: [...document.querySelectorAll('.selp [data-pnote] details div')].map(x => x.textContent), dot: (document.querySelector('[data-row="' + a2 + '"] [data-ndot]') || {}).title,
        dots: document.querySelectorAll("table.sheet [data-ndot]").length, noDot: !document.querySelector('[data-row="' + b2 + '"] [data-ndot]') }), [EA, A, B]);
      check("a slate still to play opens as the working sheet (no Review toggle)", w.mode === "sheet" && w.seg === true && !b.errors.length, JSON.stringify(w) + b.errors.join("|"));
      check("the working sheet shows the player's latest note (date and text) under his name, the older ones behind the expander, for the same ESPN id on another slate",
            /^Note 12\/12: made-up: minutes capped near 28/.test(w.note) && w.older.length === 1 && /12\/10: made-up: sat the last 6/.test(w.older[0]), JSON.stringify(w));
      check("the team's table carries a dot on a player with notes (all of them on hover) and nothing on one without", /12\/12: made-up: minutes capped/.test(w.dot) && /12\/10:/.test(w.dot) && w.dots === 1 && w.noDot, JSON.stringify(w));
      await b.pg.click('[data-pp="' + B + '"]');
      check("a player with no note shows nothing in the games panel", await b.pg.evaluate(() => !document.querySelector(".selp [data-pnote]")));
      await b.ctx.close(); }

    // no standings yet, and no sync token
    { const NS = JSON.parse(JSON.stringify(REVIEW)); NS.field = null; NS.users = {}; Object.values(NS.teams).forEach(t => t.players.forEach(r => { delete r.own; }));
      const { ctx, pg, errors } = await open(browser, 1280, Object.assign({ time: "2026-12-15T12:00:00Z", noToken: true }, rv, { review: { "2026-12-14_158001": NS } }));
      await tab(pg, "ASU"); await pg.click('[data-rrow="' + A + '"] [data-nbtn]');
      await pg.fill('[data-note="' + EA + '"]', "x"); await pg.locator('[data-note="' + EA + '"]').blur();
      await pg.waitForFunction(e => /Not saved/.test((document.querySelector('[data-nsl="' + e + '"]') || {}).textContent || ""), EA);
      const o = await pg.evaluate(a2 => ({ ns: (document.querySelector("[data-nostand]") || {}).textContent, own: document.querySelector('[data-rrow="' + a2 + '"] [data-c="own"]').textContent, min: document.querySelector('[data-rrow="' + a2 + '"] [data-c="min"]').textContent }), A);
      check("no standings yet: Review still opens with the game and minutes, ownership a dash, and says so; no sync token: the note says it wasn't saved", /No contest standings for this slate yet/.test(o.ns) && o.own === "–" && o.min === "28" && !errors.length, JSON.stringify(o) + errors.join("|"));
      await ctx.close(); }
  }

  // a player DraftKings adds after the morning file, the injury tags and RotoWire's headlines (Jon, 2026-12-30)
  { const T = "ASU", mate = Object.keys(PL).filter(id => PL[id].team === T && PL[id].status !== "Out" && PL[id].min > 5), LATE = "99990001", RW = "https://www.rotowire.com/cbasketball/player/x-1";
    const D = (id, slot, name, sal, avg, k) => ({ draftableId: id, rosterSlotId: slot, playerDkId: k, displayName: name, position: "G", salary: sal, teamAbbreviation: T, status: "None", draftStatAttributes: [{ id: 279, value: avg }] });
    const dk = [D(+LATE + 1, 517, "Late Guard", 5500, "30.8", 1), D(+LATE, 515, "Late Guard", 5500, "30.8", 1), D(99990003, 515, "Walk On", 3000, "0.0", 2), D(+mate[0], 515, "Dup", 5000, "20", 3), D(99990005, 517, "Dup", 5000, "20", 3)];
    const e = (dkTag, rw, on, date, headline, url) => ({ dk: dkTag, rw, on, date, headline, url: url === undefined ? RW : url, pos: null });
    const rw = { kind: "rw", slate: "2026-12-14_158001", at: "x", players: { [mate[0]]: e("Q", "Q", true, "2026-12-14", "Game-time call <b>"), [mate[1]]: e(null, "DOUBTFUL", true, "2026-12-14", null), [mate[2]]: e(null, "OUT", false, "2026-12-01", "Old note"), [mate[3]]: e(null, "IN", true, "2026-12-14", "Cleared to play"), [mate[4]]: e("OUT", null, false, "2026-12-01", "Old injury", "javascript:alert(1)") } };
    const { ctx, pg, errors } = await open(browser, 1280, { time: "2026-12-14T18:00:00Z", dk, rw, own: "shown" });
    await tab(pg, T); await pg.waitForSelector("[data-rw] a.tag");
    const o = await pg.evaluate(([l, m]) => { const g = i => { const a = document.querySelector('[data-row="' + i + '"] [data-rw]'), t = a && a.querySelector(".tag.q, .tag.o, .tag.nt"); return t ? { t: t.textContent, tip: t.title, href: t.getAttribute("href"), n: a.querySelectorAll(".tag").length } : null; };
      const r = document.querySelector('[data-row="' + l + '"]'); return { late: r && r.textContent, sal: r && r.querySelector(".sal").textContent, min: r && r.querySelector("[data-j]").value, walk: S.rows.some(x => x.name === "Walk On"), dup: S.rows.some(x => x.name === "Dup"), tags: m.map(g), jon: m.map(i => S.jon[i]), tot: teamTotal("ASU") }; }, [LATE, mate.slice(0, 5)]);
    check("a player DraftKings added late is on his team's sheet with his salary, at 0 minutes; a $3,000 player with no average and one the file has (by any of his ids) are not added", /late.*Late Guard/.test(o.late || "") && o.sal === "$5.5k" && o.min === "0" && !o.walk && !o.dup, JSON.stringify(o));
    check("DraftKings' tag as it is, with RotoWire's date and headline on hover and his page behind a tap; RotoWire's own tag marked RW; an old note without a tag shows nothing; a note about tonight without a tag says note; an old one says so; only rotowire.com links",
          o.tags[0].t === "Q" && /2026-12-14: Game-time call <b>/.test(o.tags[0].tip) && o.tags[0].href === RW && o.tags[1].t === "RW D" && o.tags[2] === null && o.tags[3].t === "note" && /Cleared to play/.test(o.tags[3].tip) && o.tags[4].t === "OUT" && /not about tonight/.test(o.tags[4].tip) && o.tags[4].href === null, JSON.stringify(o.tags));
    const sq = await pg.evaluate(() => { const r = S.rows.find(x => x.id in S.final && S.outBy[x.id] === "none"), was = [r.status0, S.rw], q = () => (tagsOf(r).match(/>Q</g) || []).length, o = []; r.status0 = "Questionable";
      S.rw = null; o.push(q()); S.rw = { [r.id]: { dk: null } }; o.push(q()); S.rw = { [r.id]: { dk: "Q" } }; o.push(q()); r.status0 = was[0]; S.rw = was[1]; return o; });
    check("the morning file's Q: shown without the tag file, gone once DraftKings took it off, shown once when both have it", sq.join() === "1,0,1", sq.join());
    await pg.fill('[data-j="' + LATE + '"]', "28"); await pg.click('[data-fit="' + T + '"]');
    const q = await pg.evaluate(l => ({ min: S.jon[l], tot: teamTotal("ASU"), row: S.byId[l] }), LATE);
    check("his minutes typed, Fit rest gives the others what is left: the team is at 200 with him in it", q.min === 28 && Math.abs(q.tot - 200) < 0.06 && q.row.game === PL[mate[0]].game, JSON.stringify(q));
    await pg.unroute(/api\.draftkings\.com/); await pg.route(/api\.draftkings\.com/, r => r.abort()); await pg.reload(); await pg.waitForSelector(".team [data-j]"); await tab(pg, T);
    check("DraftKings not answering: he stays, with his minutes", await pg.evaluate(l => (document.querySelector('[data-j="' + l + '"]') || {}).value, LATE) === "28" && !errors.length, errors.join("|"));
    await ctx.close(); }

  await browser.close(); srv.close();
  passes.forEach(p => console.log("PASS " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
