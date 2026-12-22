// NBA on the college process (dk.html NBA_PAR, versions.csv nba-2026-12-23-core-fade): on the NBA guard's fixture slate
// (158098, 2026-12-10; a MADE-UP "ETR" file, no paid number), before the start date the page is as it was (L / X, no team
// chips, the per-contest fill, no late-swap holds); from it: C / F in place of L / X (C a star, F an X, each clearing the
// other), the team / game chips filter the player list, the A-list + spread fill runs over the NBA mains with the cores at
// 60%+, late swap carries the two holds and no x 0.90, the saved build records the cores and fades, and Process: Previous
// puts the old page back.   node tests/dk_nba_parity.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "nba_guard_fixture");
let pass = 0, fail = 0;
const check = (name, ok, detail) => { if (ok) pass++; else { fail++; console.log("FAIL " + name + (detail ? ": " + String(detail).slice(0, 600) : "")); } };
(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "nbapar-")), { viewport: { width: 1440, height: 1000 }, timezoneId: "UTC" });
  await ctx.addInitScript(() => { let a = 20261223; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; });
  const pg = await ctx.newPage(), errors = [];
  await pg.clock.setFixedTime(new Date("2026-12-10T22:00:00Z"));
  pg.on("pageerror", e => errors.push(e.message + " @ " + String(e.stack || "").split("\n").slice(1, 4).join(" < ")));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/raw\.githubusercontent|api\.github\.com|site\.api\.espn\.com|dk_cbb|cbb_news|gate\.json|own_watch|field_fit|lab\.json|bank_noise|nba_noise|noise\.json|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
  await pg.route(/dk_nba_latest/, r => r.fulfill({ path: path.join(FIX, "dk_nba_slate.json"), contentType: "application/json" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html") + "?sport=nba");
  await pg.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0 && document.querySelector("#players .row"), null, { timeout: 60000 });
  await pg.evaluate(() => {
    NBA_FIELD.n = 200; NBA_FIELD.pool = 300;
    const L = ["Player,DKName,Team,DKSlateID,FPTS,ProjOwn,Ceiling,Scenario"];
    rows.forEach((r, i) => { const fp = Math.max(0, Math.round(100 * (r.dk_avg || 0) * (1 + 0.2 * Math.sin(i))) / 100);
      L.push([r.name, r.name, r.team, r.id, fp.toFixed(2), (Math.min(60, fp * fp / 40) * (1 + 0.3 * Math.cos(i))).toFixed(1), (fp * 1.35).toFixed(2), "Default"].join(",")); });
    return etrIngest(L.join("\n") + "\n", "etr_guard.csv");
  });
  await pg.waitForFunction(() => { const F = fieldDoc.slates[String(slate.draft_group_id)]; return F && F.field && F.field.length; }, null, { timeout: 300000 });
  const snap = () => pg.evaluate(() => ({ head: document.querySelector('#players .head [data-w="lx"]').textContent, cfc: document.querySelectorAll("#players .lx button.cfc").length,
    lock: document.querySelectorAll("#players .lx button.lock").length, x: [...new Set([...document.querySelectorAll("#players .lx button.excl")].map(b => b.textContent))].join(),
    chips: document.querySelectorAll("#teamBar button[data-team]").length, games: document.querySelectorAll("#teamBar .gchip").length, alist: alistLive(), hold: swapHold({}), box: $("nbaParBox").hidden,
    gj: gjModeOn(), rowsN: document.querySelectorAll("#players .row").length }));
  const b0 = await snap();
  check("before the start date the NBA page is as it was: L / X, no C, no team chips, no A-list, no holds, no Process switch",
        b0.head === "L / X" && b0.cfc === 0 && b0.lock > 0 && b0.x === "X" && b0.chips === 0 && !b0.alist && b0.hold === null && b0.box === true, JSON.stringify(b0));
  // the projection is ETR's file untouched (no scale, no blend)
  const pj = await pg.evaluate(() => rows.slice(0, 40).every(r => { const e = ETR.by[r.id]; return !e || proj(r) === e.fp; }) && rows.filter(r => !ETR.by[r.id]).every(r => !usable(r)));
  check("Proj is the ETR file's FPTS untouched; a player it does not list is out of the pool", pj === true, pj);
  await pg.evaluate(() => { NBA_PAR.from = "2026-12-01"; nbaParPaint(); renderTiles(); renderPlayers(); });
  const b1 = await snap();
  check("from the start date: C / F on every row in place of L / X, the Process switch shown, the A-list live, the two holds on, no Gajewski mode (no x 0.90)",
        b1.head === "C / F" && b1.cfc === b1.rowsN && b1.lock === 0 && b1.x === "F" && b1.alist === true && b1.hold && b1.hold.top1 === 0.005 && b1.hold.drop === 0.2 && b1.box === false && b1.gj === false, JSON.stringify(b1));
  check("team chips: every team, grouped by game", b1.chips === 8 && b1.games === 4, JSON.stringify([b1.chips, b1.games]));
  // C and F
  const cf = await pg.evaluate(() => {
    const live = rows.filter(r => usable(r)).sort((a, b) => proj(b) - proj(a)), A = live[0].id, o = {};
    const btn = (id, c) => document.querySelector('#players .row[data-id="' + id + '"] .lx button.' + c);
    btn(A, "cfc").click(); o.c1 = [!!state.stars[A], !!state.excl[A], btn(A, "cfc").getAttribute("aria-pressed")];
    btn(A, "excl").click(); o.f1 = [!!state.stars[A], !!state.excl[A], usable(byId(A))];
    btn(A, "cfc").click(); o.c2 = [!!state.stars[A], !!state.excl[A], usable(byId(A))];
    btn(A, "cfc").click(); o.c3 = [!!state.stars[A], !!state.excl[A]];
    return o; });
  check("C stars a player (a core), F leaves him out and clears the core, C again brings him back in as a core, a second tap clears it",
        cf.c1.join() === "true,false,true" && cf.f1.join() === "false,true,false" && cf.c2.join() === "true,false,true" && cf.c3.join() === "false,false", JSON.stringify(cf));
  // the team / game filter
  const tf = await pg.evaluate(() => { const o = {}, teams = () => [...new Set([...document.querySelectorAll("#players .row .col-team")].map(e => e.textContent))].sort().join();
    const all = document.querySelectorAll("#players .row").length; view.showAll = true;
    document.querySelector('#teamBar button[data-team="LAL"]').click(); o.one = teams(); o.head = document.querySelector("#teamPanel .gamehead").textContent;
    document.querySelector("#teamPanel .pboth").click(); o.both = teams();
    document.querySelector("#teamPanel .poff").click(); o.back = document.querySelectorAll("#players .row").length === all; return o; });
  check("a team chip filters the player list to the team, Both teams to the game, All teams back", tf.one === "LAL" && tf.both === "LAL,UTA" && tf.back && /UTA @ LAL/.test(tf.head), JSON.stringify(tf));
  // bank, cut, fill with two cores and a fade
  const cids = await pg.evaluate(E => { const set = (id, v) => { const i = document.querySelector('#entriesBox input[data-cid="' + id + '"]'); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); };
    return E.map(([re, v]) => { const c = slate.contests.find(c => new RegExp(re).test(c.name) && document.querySelector('#entriesBox input[data-cid="' + c.id + '"]')); if (c) set(c.id, v); return c ? String(c.id) : null; }); },
    [["And-One", 20], ["Fadeaway", 10], ["Four Point Play", 10]]);
  const marks = await pg.evaluate(() => { const live = rows.filter(r => usable(r)).sort((a, b) => proj(b) / b.salary - proj(a) / a.salary);
    const cores = [live[2].id, live[6].id], fade = live[0].id; state.stars = {}; cores.forEach(id => { state.stars[id] = 1; }); state.excl[fade] = 1; save(); renderPlayers(); return { cores, fade }; });
  await pg.click('#stepBar button[data-step="bank"]'); await pg.evaluate(() => { $("apBox").open = true; AP2.small = { base: 60, bust: 15, shock: 15 }; AP2.big = { base: 60, bust: 15, shock: 15 }; });
  await pg.click("#apRun");
  await pg.waitForFunction(() => !apRun.on && /Autopilot: /.test($("apStatus").textContent), null, { timeout: 600000 });
  const fill = await pg.evaluate(async ([cids, marks]) => {
    $("cutKeep").value = 60; $("cutNights").value = 300; await cutAndVariants();
    const msg = await pickPortfolios(PF); const A = LAST_ALIST, o = { msg: typeof msg === "string" ? msg : "", alist: A && A.alist.length, n: A && A.n, contests: A && A.contests.slice().sort().join() };
    const n = BANK.lineups.length, sh = id => BANK.lineups.filter(L => L.ids.indexOf(id) >= 0).length / n;
    o.bankCore = marks.cores.map(sh); o.bankFade = sh(marks.fade);
    o.per = cids.map(cid => { const L = PF[cid] || []; return { n: L.length, a: A ? A.alist.filter(bi => L.indexOf(bi) >= 0).length : 0, fade: L.some(bi => BANK.lineups[bi].ids.indexOf(marks.fade) >= 0) }; });
    o.coreA = A ? marks.cores.map(id => A.alist.filter(bi => BANK.lineups[bi].ids.indexOf(id) >= 0).length) : null; o.need = A && A.need;
    const d = buildDoc(); o.rec = d.nba_process; o.top = [d.stars, d.fades]; o.docAlist = !!(d.nba_process && d.nba_process.alist); o.types = cids.map(cid => profileOf(slate.contests.find(c => String(c.id) === cid)));
    return o; }, [cids, marks]);
  check("the bank: each core in at least " + 40 + "% of it, the fade in none", fill.bankCore.every(x => x >= 0.4 - 1e-9) && fill.bankFade === 0, JSON.stringify([fill.bankCore, fill.bankFade]));
  check("the fill: one A-list of 10 over every NBA main, the same 10 in each contest that has the seats, the rest a spread, no fade anywhere",
        fill.n === 10 && fill.alist === 10 && fill.contests === cids.slice().sort().join() && fill.types.every(t => t === "main") && fill.per.every(p => p.a === Math.min(10, p.n) && !p.fade) && fill.per[0].n === 20 && /A-list \(10 lineups, in 3 contests\)/.test(fill.msg), JSON.stringify(fill).slice(0, 900));
  check("the A-list holds each core in 60%+ of its lineups (or says it ran short)", fill.need === 6 && (fill.coreA.every(x => x >= 6) || /short/.test(fill.msg)), JSON.stringify([fill.coreA, fill.need]));
  check("the saved build records the process, the cores and the fades by id, and the A-list", fill.rec && fill.rec.mode === "core-fade" && fill.rec.version === "nba-2026-12-23-core-fade" && marks.cores.every(id => fill.rec.cores.indexOf(id) >= 0) && fill.rec.fades.indexOf(marks.fade) >= 0 && fill.docAlist && marks.cores.every(id => fill.top[0].indexOf(id) >= 0) && fill.top[1].join() === marks.fade, JSON.stringify(fill.rec));
  // Process: Previous
  await pg.selectOption("#nbaPar", "prev");
  const b2 = await snap(), rec2 = await pg.evaluate(() => buildDoc().nba_process.mode);
  check("Process: Previous puts the old page back: L / X, no team chips, the per-contest fill, no holds; the build says so",
        b2.head === "L / X" && b2.cfc === 0 && b2.lock > 0 && b2.x === "X" && b2.chips === 0 && !b2.alist && b2.hold === null && rec2 === "previous", JSON.stringify([b2, rec2]));
  await pg.reload(); await pg.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0 && document.querySelector("#players .row"), null, { timeout: 60000 });
  const keep = await pg.evaluate(() => { NBA_PAR.from = "2026-12-01"; nbaParPaint(); return $("nbaPar").value; });
  check("the Process choice is remembered in this browser", keep === "prev", keep);
  check("no page errors", errors.length === 0, errors.join(" | "));
  console.log(pass + " passed, " + fail + " failed");
  await ctx.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
