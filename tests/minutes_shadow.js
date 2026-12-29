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
const NEWCOLS = "jon_ppm,jon_floor,mark,gj_bump";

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
// Low / High as the page should prefill them (2026-12-29): under 16 Mins, Mins - 4 / + 6; from 16 the lowest / highest of his minutes in the games left in (his
// last five under 4), a lone low (nothing else this season within 5) dropped for the next, at least 4 each side of his Mins
const rng = (id, gs, j, t) => { let v = minsIn(id, gs), season = false; if (v.length < 4) { v = minsIn(id, TG.teams[t].games).slice(0, 5); season = true; } v = v.slice().sort((a, b) => a - b); const all = minsIn(id, TG.teams[t].games), n = v.length;
  if (j < 16) return { lo: Math.max(0, j - 4), hi: Math.min(40, j + 6), season: false, n };
  const lone = all.length > 4 && n > 1 && all.filter(m => m < v[0] + 5).length === 1; return { lo: Math.max(0, Math.min(lone ? v[1] : v[0], j - 4)), hi: Math.min(40, Math.max(v[n - 1], j + 4)), season, n, lone }; };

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
    const cells = id => pg.evaluate(id => { const q = k => document.querySelector("[data-" + k + '="' + id + '"]'); return { j: q("j").value, fl: q("fl").value, sg: q("fl").classList.contains("sg"), hg: q("hg").value, hsg: q("hg").classList.contains("sg"),
      ssn: q("fl").classList.contains("ssn") && q("hg").classList.contains("ssn"), tip: q("fl").title }; }, id);
    const c0 = await cells(P);
    const g0 = rng(P, gs7, parseFloat(c0.j), T);
    check(W + "the table: Low and High fill in from the games left in (suggested; at least 4 each side of his Mins); no rate, projection or value boxes",
          c0.fl === f1(g0.lo) && c0.hg === f1(g0.hi) && c0.sg && c0.hsg && !c0.ssn && !g0.season && g0.lo < g0.hi && await pg.evaluate(() => document.querySelectorAll("[data-ppm], [data-pj], [data-vl], [data-dl], [data-lo], [data-hi]").length) === 0, JSON.stringify([c0, g0]));
    // hide a game: out of the summary, the placeholder and the floor suggestion
    const played = gs7.filter(g => g.p[P] && g.p[P][0] > 0), low = played.slice().sort((a, b) => a.p[P][0] - b.p[P][0])[0];
    await pg.click('.selp [data-hide="' + T + '"][data-ev="' + low.event + '"]');
    const gsH = gs7.filter(g => g.event !== low.event), rH = rate(P, gsH), s2 = await sum(), c1 = await cells(P);
    const hidRow = await pg.evaluate(ev => { const tr = document.querySelector('.selp tr[data-gev="' + ev + '"]'); return tr && tr.classList.contains("hid"); }, low.event);
    const gH = rng(P, gsH, parseFloat(c1.j), T);
    check(W + "hide a game: greyed, and the summary and his Low and High (not typed: they follow the filter) leave it out",
          hidRow && s2.rate === rH.r.toFixed(2) && s2.avg === f1(rH.m / rH.n) && /\(1 hidden\)/.test(s2.text) && s2.season === s1.season && c1.fl === f1(gH.lo) && c1.hg === f1(gH.hi) && c1.sg && c1.hsg && (s2.rate !== s1.rate || s2.avg !== s1.avg),
          JSON.stringify([s2, c1, rH, gH]));

    // blind: Sal, Own | Low, Mins, High; no Ours column, no Gajewski column, no deltas, no bump, no marks
    const h0 = await heads(pg);
    const blind = await pg.evaluate(id => { const tr = document.querySelector('tr[data-row="' + id + '"]'), bar = document.querySelector('[data-tbar="ASU"]'); return {
      gj: document.querySelectorAll("table.sheet .gj, table.sheet .gjr, table.sheet .gjp, table.sheet .gjv, [data-dm], [data-dl], [data-bump], [data-mark]").length, rev: (document.querySelector("[data-reveal]") || {}).textContent,
      ours: document.querySelectorAll("table.sheet .ours").length, selh: document.querySelector(".selh").textContent, thd: document.querySelector(".team .thd").textContent, sal: tr.querySelector(".sal").textContent, own: tr.querySelector(".own").textContent,
      bar: [...bar.querySelectorAll("button")].map(b => b.textContent).join(), above: !!bar.nextElementSibling.querySelector("table.sheet"), inHead: document.querySelectorAll(".team .thd [data-clear], .team .thd [data-fit]").length,
      save: !!document.querySelector('.team .thd [data-tsave="ASU"]') }; }, P);
    const phN = await pg.evaluate(() => { const tr = document.querySelector("table.sheet tbody tr:not(.out)"); return [tr.querySelectorAll("td.ph").length, [...tr.querySelectorAll("td.ph")].every(td => td.textContent === "–"), tr.querySelectorAll("[data-bump], [data-mark]").length]; });
    check(W + "blind: Gajewski's columns, the deltas, bump and marks hold their place as dashes (no numbers, no inputs) until Reveal Gajewski, so the table doesn't shift",
          h0.join("|") === "ASU|Sal|Own|Low|Mins|High|GJ min|GJ rate|GJ proj|GJ val|Δ min|Bump|Mark" && blind.gj === 0 && blind.rev === "Reveal Gajewski" && phN[0] === 7 && phN[1] && phN[2] === 0, JSON.stringify([h0, blind, phN]));
    check(W + "salary with a dollar sign and our ownership with a percent sign, shown before the reveal", blind.sal === "$" + (PL[P].salary / 1000).toFixed(1) + "k" && blind.own === OWN[P].toFixed(1) + "%", JSON.stringify(blind));
    check(W + "no Ours column, and no 'ours' in the player's header line or the team's", blind.ours === 0 && !/ours/i.test(blind.selh) && !/ours/i.test(blind.thd) && /mins/.test(blind.selh), JSON.stringify([blind.selh, blind.thd]));
    check(W + "Clear and Fit rest sit directly above the table, not in the team's header; Save stays there", blind.bar === "Clear,Fit rest" && blind.above && blind.inHead === 0 && blind.save, JSON.stringify(blind));
    // the order: season average minutes (the games he played this season on file), most first, Out last
    const savg = id => { let m = 0, n = 0; TG.teams[T].games.forEach(g => { const e = g.p[id]; if (e && e[0] > 0) { m += e[0]; n++; } }); return n ? m / n : 0; };
    const ord = await pg.evaluate(() => [...document.querySelectorAll("table.sheet tbody tr")].map(tr => [tr.dataset.row, tr.classList.contains("out")]));
    const act = ord.filter(x => !x[1]).map(x => savg(x[0])), firstOut = ord.findIndex(x => x[1]);
    check(W + "the table's order: season average minutes, most first, Out players last", act.length > 5 && act.every((v, i) => !i || v <= act[i - 1] + 1e-9) && (firstOut < 0 || ord.slice(firstOut).every(x => x[1])) && new Set(act.map(v => v.toFixed(3))).size > 3 &&
          await pg.evaluate(() => /on/.test(document.querySelector('table.sheet th[data-sort="avg"]').className)), JSON.stringify(act));
    await pg.fill('[data-j="' + P + '"]', "30");
    const c2 = await cells(P), tot1 = (await totals(pg)).ASU, g2 = rng(P, gsH, 30, T);
    check(W + "typing his minutes (30): the row is marked, the team's total moves (red off 200), and an untyped Low / High stays at or outside his minutes",
          c2.j === "30" && /bad/.test(tot1[1]) && await pg.evaluate(id => document.querySelector('[data-j="' + id + '"]').classList.contains("ch"), P) && c2.fl === f1(g2.lo) && c2.hg === f1(g2.hi) && parseFloat(c2.fl) <= 30 && parseFloat(c2.hg) >= 30, JSON.stringify([c2, tot1, g2]));
    // a typed High is his: it holds when the games change; another player's untyped one follows; a cleared box goes back to the games left in
    const Q2 = asu.find(r => r.id !== P && rate(r.id, gsH)).id, other2 = played.find(g => g.event !== low.event);
    await pg.fill('[data-hg="' + Q2 + '"]', "39");
    await pg.click('.selp [data-hide="' + T + '"][data-ev="' + other2.event + '"]');
    const gsH2 = gsH.filter(g => g.event !== other2.event), h2 = await cells(P), q2 = await cells(Q2), gP2 = rng(P, gsH2, 30, T);
    await pg.fill('[data-hg="' + Q2 + '"]', ""); await pg.locator('[data-hg="' + Q2 + '"]').blur();
    const q3 = await cells(Q2), q3s = await pg.evaluate(id => S.high[id] === undefined, Q2), gQ3 = rng(Q2, gsH2, parseFloat(q3.j), T);
    check(W + "a typed High stays his when games are clicked off (39); the other player's follows the games left in; clearing the box brings the suggestion back",
          q2.hg === "39" && !q2.hsg && h2.hg === f1(gP2.hi) && h2.hsg && h2.fl === f1(gP2.lo) && q3.hg === f1(gQ3.hi) && q3.hsg && q3s, JSON.stringify([h2, q2, q3, gP2, gQ3]));
    // under 4 games left in: his last five, shown dimmer, the title says how many games
    const more = played.filter(g => g.event !== low.event && g.event !== other2.event).slice(0, Math.max(0, minsIn(P, gsH2).length - 3));
    for (const g of more) await pg.click('.selp [data-hide="' + T + '"][data-ev="' + g.event + '"]');
    const gsFew = gsH2.filter(g => !more.some(m => m.event === g.event)), cF = await cells(P), gF = rng(P, gsFew, 30, T);
    check(W + "under 4 games left in: Low and High fall back to his last five games, filter or not, dimmer, and the title says how many games",
          more.length > 0 && gF.season && cF.ssn && cF.fl === f1(gF.lo) && cF.hg === f1(gF.hi) && new RegExp("his last " + gF.n + " games, filter or not").test(cF.tip), JSON.stringify([cF, gF, more.length]));
    for (const g of more) await pg.click('.selp [data-hide="' + T + '"][data-ev="' + g.event + '"]');
    await pg.click('.selp [data-hide="' + T + '"][data-ev="' + other2.event + '"]');
    await pg.fill('[data-fl="' + P + '"]', "12");
    const c3 = await cells(P);
    check(W + "the Low is his to edit (12, no longer a suggestion)", c3.fl === "12" && !c3.sg && await pg.evaluate(id => S.floor[id], P) === 12, JSON.stringify(c3));
    // the rules of the auto Low / High and the Look list, on made-up minutes put in his seat
    if (width === 1280) {
      const L = await pg.evaluate(([P, T]) => {
        const x = S.tg.teams[T], g0 = x.games, k = ["jon", "floor", "high", "ok"].map(q => [q, JSON.stringify(S[q])]), hid = S.hid[T], like = S.like, o = {};
        S.hid[T] = {}; S.like = false; delete S.floor[P]; delete S.high[P];
        const set = (ms, j) => { x.games = ms.map((m, i) => ({ event: "e" + i, date: "2026-12-0" + (i % 9 + 1), p: { [P]: [m, true, m] } })); delete x._ev; S.n = 20; S.jon[P] = j; const a = autoRange(P), w = lookWhy(S.byId[P]); return [lowOf(P), highOf(P), a.drop == null ? null : a.drop, a.loneHi == null ? null : a.loneHi, w && w.why.join("; ")]; };
        const n0 = S.n;
        o.bench = set([2, 30, 11, 10, 12], 10); o.lowDrop = set([10, 26, 27, 25, 28, 26, 27], 26); o.lowTwice = set([10, 13, 27, 25, 28, 26, 27], 26); o.loneHi = set([38, 26, 27, 25, 28, 26, 27], 26); o.steady = set([28, 29, 28, 30, 29, 28], 29);
        o.jumpy = set([8, 30, 12, 26, 20, 9, 28], 20); o.off = set([28, 29, 28, 30, 29, 28], 19); o.top = set([36, 37, 38, 36, 39, 37], 38);
        set([8, 30, 12, 26, 20, 9, 28], 20); S.floor[P] = 10; S.high[P] = 28; o.typed = lookWhy(S.byId[P]).done; delete S.floor[P]; o.half = lookWhy(S.byId[P]).done; S.ok[P] = 1; o.ok = lookWhy(S.byId[P]).done;
        x.games = g0; delete x._ev; S.n = n0; S.hid[T] = hid; S.like = like; k.forEach(q => { S[q[0]] = JSON.parse(q[1]); }); render(); return o; }, [P, T]);
      check("under 16 minutes: Mins - 4 to Mins + 6 whatever his games say", L.bench[0] === 6 && L.bench[1] === 16, JSON.stringify(L.bench));
      check("from 16: a lone low game is dropped (10 -> 25, then 4 under his 26: 22); a low he has been near twice stays (10)", L.lowDrop[0] === 22 && L.lowDrop[2] === 10 && L.lowTwice[0] === 10 && L.lowTwice[2] === null, JSON.stringify([L.lowDrop, L.lowTwice]));
      check("a lone high stays as his High and is flagged; a steady player gets 4 each side and no flag; never past 40", L.loneHi[1] === 38 && L.loneHi[3] === 38 && L.steady[0] === 25 && L.steady[1] === 33 && L.steady[4] === null && L.top[1] === 40, JSON.stringify([L.loneHi, L.steady, L.top]));
      check("Check: a jumpy player and one whose Mins sit far off his last five are flagged with the reason; a typed Low and High, or a tap, clears it (one typed end doesn't)", /minutes jump around, last 5: 8, 30/.test(L.jumpy[4]) && /last 5: 28, 29/.test(L.off[4]) && L.typed && !L.half && L.ok, JSON.stringify([L.jumpy, L.off, L.typed, L.half, L.ok]));
    }
    if (width === 1280) {
      const chip = id => pg.evaluate(i => { const e = document.querySelector('[data-lkc="' + i + '"]'); return e ? e.textContent : null; }, id);
      const F = await pg.evaluate(T => S.rows.filter(r => r.team === T && !changed(r) && !S.seen[r.id] && S.outBy[r.id] === "none" && S.jon[r.id] >= 16 && document.querySelector('[data-j="' + r.id + '"]')).map(r => r.id)[0], T);
      const a0 = await chip(F); await pg.focus('[data-j="' + F + '"]'); await pg.locator('[data-j="' + F + '"]').blur(); const a1 = await chip(F);
      const j0 = await pg.inputValue('[data-j="' + F + '"]'); await pg.fill('[data-j="' + F + '"]', "40"); const a2 = await chip(F), foc = await pg.evaluate(i => document.activeElement.dataset.j === i, F);
      await pg.fill('[data-j="' + F + '"]', "17"); const a3 = await chip(F), hit = /check/.test(a2) ? "40" : "17"; await pg.fill('[data-j="' + F + '"]', hit); await pg.click('[data-lookok="' + F + '"]'); const a4 = await chip(F);
      await pg.fill('[data-j="' + F + '"]', j0);
      check("the verdict comes on the row as he fills it in: nothing before, a tick or check once he's been in the Mins box, check with the reason beside it while he types (still in the box), a tap clears it; nothing at the top",
        a0 === "" && /^(✓|check.+)$/.test(a1) && (/^check.+/.test(a2) || /^check.+/.test(a3)) && foc && a4 === "✓" && await pg.evaluate(() => !document.getElementById("lookBar")), JSON.stringify([a0, a1, a2, a3, foc, a4]));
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
    check(W + "Reveal Gajewski: the table fills GJ min, GJ rate, GJ proj, GJ val, Δ min, Bump, Mark", h1.join("|") === "ASU|Sal|Own|Low|Mins|High|GJ min|GJ rate|GJ proj|GJ val|Δ min|Bump|Mark" && !rv.btn && rv.marks === 2 && rv.bump, JSON.stringify([h1, rv]));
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
    await pg.click('table.sheet th[data-sort="sal"]'); const srt1 = await colv(".sal");
    await pg.click('table.sheet th[data-sort="sal"]'); const srt2 = await colv(".sal");
    await pg.click('table.sheet th[data-sort="dmin"]'); const srt3 = await colv("[data-dm]");
    const nHead = await pg.evaluate(() => [document.querySelectorAll("table.sheet thead th").length, document.querySelectorAll("table.sheet thead th.so").length]);
    check(W + "every column header sorts: salary most first, least first on a second click, Δ min most first", srt1.every((v, i) => !i || v <= srt1[i - 1]) && srt2.every((v, i) => !i || v >= srt2[i - 1]) && srt3.every((v, i) => !i || v <= srt3[i - 1]) && nHead[0] === nHead[1] && nHead[0] === 13, JSON.stringify([srt1, srt2, srt3, nHead]));
    await pg.click('table.sheet th[data-sort="avg"]');
    const oa = await pg.evaluate(() => [...document.querySelectorAll("table.sheet tbody tr:not(.out)")].map(tr => tr.dataset.row));
    check(W + "the sort toggle: Gajewski's minutes (most first) after the reveal, the season average again on the team's header", og.every((v, i) => !i || v <= og[i - 1]) && oa.map(savg).every((v, i, a) => !i || v <= a[i - 1] + 1e-9), JSON.stringify([og, oa.map(savg)]));
    check(W + "his minutes at the reveal are kept as his blind minutes", rv.rev && rv.rev.ASU && JSON.stringify(rv.rev.ASU.jon) === JSON.stringify(jonAtReveal) && rv.rev.ASU.jon[P] === 30, JSON.stringify(rv.rev).slice(0, 300));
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
    const GJR = id => Math.round(GJFP[id] / GJMIN[id] * 100) / 100, hiP = Math.round(rng(P, gsH, 30, T).hi * 10) / 10;
    const mine = rec.find(r => r[2] === P), other = rec.find(r => r[3] === "STC" && r[2] !== P);
    check(W + "Save ASU: two files, the minutes CSV and cbb/158001/sheet.json; the line says both", puts.length === 2 && pc.path === "shadow_minutes/2026-12-14_158001.csv" && ps.path === "cbb/158001/sheet.json" && /the board's sheet: ASU, 1 mark/.test(line) && !/late/.test(pc.body.message), line + " | " + puts.map(p => p.path));
    check(W + "the CSV: the grader's 14 columns as before, then jon_ppm, jon_floor, mark, gj_bump at the end", head === CSVHEAD + "," + NEWCOLS && rec.length > 40 && rec.every(r => r.length === 18), head);
    check(W + "the CSV row: the old columns as they were (ours, gj, jon 30, changed 1, late 0, blind 30; jon_lo / jon_hi carry Low and High), then Gajewski's rate, 12, core, 1.5",
          mine && mine[0] === "2026-12-14_158001" && mine[1] === PL[P].name && mine[3] === "ASU" && +mine[5] === GJMIN[P] && mine[6] === "30" && mine[7] === "1" && mine[9] === "0" && mine[11] === "12" && +mine[12] === Math.round(rng(P, gsH, 30, T).hi * 10) / 10 && mine[13] === "30" &&
          mine.slice(14).join() === GJR(P) + ",12,core,1.5" && other && other[16] === "" && other[17] === "", JSON.stringify([mine, other]));
    const doc = JSON.parse(ps.text), dp = doc.players[P], asuIds = (await rowsHere(pg)).map(r => r.id);
    check(W + "sheet.json: kind, slate, saved_at, gj_scale 0.9, teams {ASU: when}, players = ASU's rows only", doc.kind === "sheet" && doc.slate === "2026-12-14_158001" && doc.gj_scale === 0.9 && /^\d{4}-\d\d-\d\dT/.test(doc.saved_at) &&
          Object.keys(doc.teams).join() === "ASU" && doc.teams.ASU === doc.saved_at && Object.values(doc.players).every(p => p.team === "ASU") && asuIds.every(i => doc.players[i]), JSON.stringify([Object.keys(doc), doc.teams, Object.keys(doc.players).length]));
    const un = doc.players[asu[4].id];
    check(W + "sheet.json player: {team, min, min_blind, ppm, floor, mark, bump, gj_min, gj_fp, ppm_auto, low, high, low_auto, high_auto}; ppm is Gajewski's rate once revealed (never typed), floor = low; the _auto flags say what he typed",
          Object.keys(dp).join() === "team,min,min_blind,ppm,floor,mark,bump,gj_min,gj_fp,ppm_auto,low,high,low_auto,high_auto" && dp.ppm_auto === true && un.ppm_auto === true && dp.ppm === GJR(P) && un.ppm === GJR(asu[4].id) &&
          rec.find(r => r[2] === asu[4].id)[14] === String(un.ppm) && dp.min === 30 && dp.min_blind === 30 && dp.floor === 12 && dp.low === 12 && dp.low_auto === false && dp.high === hiP && dp.high_auto === true && dp.high >= dp.min && dp.mark === "core" && dp.bump === 1.5 && dp.gj_min === GJMIN[P] && dp.gj_fp === GJFP[P] &&
          un.mark === null && un.bump === null && typeof un.floor === "number" && un.low === un.floor && un.low_auto === true && un.low <= un.min && un.high >= un.min && un.gj_fp === GJFP[asu[4].id], JSON.stringify([dp, un, hiP]));

    // a second team: marks, save; the sheet keeps ASU's rows (merged with the file there)
    await tab(pg, "STC");
    const stc = await rowsHere(pg), Q = stc[0].id;
    await pg.click('[data-reveal="STC"]'); await pg.click('[data-mark="fade"][data-id="' + Q + '"]');
    await pg.click('[data-tsave="STC"]');
    await pg.waitForFunction(() => /board's sheet: STC/.test(document.getElementById("saveLine").textContent));
    const d2 = JSON.parse(puts.filter(p => /sheet\.json$/.test(p.path)).pop().text);
    check(W + "saving STC keeps ASU's rows on the sheet (merged): both teams listed, ASU's core and STC's fade there",
          Object.keys(d2.teams).sort().join() === "ASU,STC" && d2.players[P] && d2.players[P].mark === "core" && d2.players[P].low === 12 && d2.players[Q].mark === "fade" && d2.players[Q].team === "STC" && d2.teams.ASU === doc.saved_at && d2.teams.STC === d2.saved_at &&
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

    // his work is kept in this browser: Low, mark, bump after a reload
    await pg.reload(); await pg.waitForSelector(".team [data-j]"); await tab(pg, "ASU");
    const kept = await pg.evaluate(id => ({ fl: S.floor[id], mark: S.mark[id], bump: S.bump[id], j: S.jon[id], rev: !!S.rev.ASU, bumpBox: document.querySelector('[data-bump="' + id + '"]').value }), P);
    check(W + "after a reload his Low, mark, bump and minutes are back, the team still revealed", kept.fl === 12 && kept.mark === "core" && kept.bump === 1.5 && kept.j === 30 && kept.rev && kept.bumpBox === "+1.5", JSON.stringify(kept));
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
      fl: document.querySelector('[data-fl="' + id + '"]').value }; });
    check("an old team_games file ([min, started]) still reads: the games and minutes show, DK and the rates are blank, the Low still suggested",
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
          shadowGets.some(u => /cbb_shadow\/team_games/.test(u)) && /your synced marks/.test(o.src) && /box scores through/.test(o.src) && /of 10 games match tonight/.test(o.like) && o.rows > 0 && /^\d\.\d\d$/.test(o.rate) && !errors.length, JSON.stringify(o) + errors.join(" | "));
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

  await browser.close(); srv.close();
  passes.forEach(p => console.log("PASS " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
