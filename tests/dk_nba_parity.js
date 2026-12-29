// NBA on the college process (dk.html NBA_PAR, versions.csv nba-2026-12-23-core-fade): on the NBA guard's fixture slate
// (158098, 2026-12-10, with the start date moved back in the test; a MADE-UP "ETR" file, no paid number), before the start date the page is as it was (L / X, no team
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
    lock: document.querySelectorAll("#players .lx button.lock").length, x: [...new Set([...document.querySelectorAll("#players .lx button.excl, #players .lx button.fde")].map(b => b.textContent))].join(),
    chips: document.querySelectorAll("#teamBar button[data-team]").length, games: document.querySelectorAll("#teamBar .gchip").length, alist: alistLive(), hold: swapHold({}), box: $("nbaParBox").hidden,
    gj: gjModeOn(), rowsN: document.querySelectorAll("#players .row").length }));
  const b0 = await snap();
  check("before the start date the NBA page is as it was: L / X, no C, no team chips, no A-list, no holds, no Process switch",
        b0.head === "L / X" && b0.cfc === 0 && b0.lock > 0 && b0.x === "X" && b0.chips === 0 && !b0.alist && b0.hold === null && b0.box === true, JSON.stringify(b0));
  // the projection is ETR's file untouched (no scale, no blend)
  const pj = await pg.evaluate(() => rows.slice(0, 40).every(r => { const e = ETR.by[r.id]; return !e || proj(r) === e.fp; }) && rows.filter(r => !ETR.by[r.id]).every(r => !usable(r)));
  check("Proj is the ETR file's FPTS untouched; a player it does not list is out of the pool", pj === true, pj);
  await pg.evaluate(() => { NBA_PAR.from = "2026-12-01"; nbaParPaint(); $("nbaPar").value = "cf"; renderTiles(); renderPlayers(); });
  const b1 = await snap();
  check("from the start date: C / F on every row in place of L / X, the Process switch shown, the A-list live, the two holds on, no Gajewski mode (no x 0.90)",
        b1.head === "C / F" && b1.cfc === b1.rowsN && b1.lock === 0 && b1.x === "F" && b1.alist === true && b1.hold && b1.hold.top1 === 0.005 && b1.hold.drop === 0.2 && b1.box === false && b1.gj === false, JSON.stringify(b1));
  check("team chips: every team, grouped by game", b1.chips === 8 && b1.games === 4, JSON.stringify([b1.chips, b1.games]));
  // C (lean in) -> C+ (core) -> off; F a lean out that keeps him in the pool; x the old X
  const cf = await pg.evaluate(() => {
    const live = rows.filter(r => usable(r)).sort((a, b) => proj(b) - proj(a)), A = live[0].id, o = {};
    const btn = (id, c) => document.querySelector('#players .row[data-id="' + id + '"] .lx button.' + c);
    const st = () => [state.leans && state.leans[A] || "", !!state.stars[A], !!state.excl[A], usable(byId(A)), btn(A, "cfc").textContent, btn(A, "cfc").dataset.lv, btn(A, "fde").textContent, btn(A, "fde").dataset.lv].join();
    o.s0 = st(); btn(A, "cfc").click(); o.s1 = st(); btn(A, "cfc").click(); o.s2 = st(); btn(A, "cfc").click(); o.s3 = st();
    btn(A, "cfc").click(); btn(A, "cfc").click(); btn(A, "fde").click(); o.f1 = st(); o.cap1 = [capOf(A), NBA_LEAN.lo * own(byId(A)), capsAll()[A]];
    btn(A, "fde").click(); o.f2 = st(); btn(A, "fde").click(); o.f3 = st(); o.cap = capOf(A);
    btn(A, "fde").click(); btn(A, "fde").click(); btn(A, "cfc").click(); o.c1 = st(); btn(A, "cfc").click(); btn(A, "cfc").click();
    o.lean = [NBA_LEAN.hi, NBA_LEAN.lo, NBA_LEAN.capHi, $("leanLine").title];
    return o; });
  check("the C button cycles off, C (lean in), C+ (a core), off; the F button cycles off, F (a lean out, still in the pool, clearing a core), X (out of the pool), off; a C on an X brings him back as a lean",
        cf.s0 === ",false,false,true,C,0,F,0" && cf.s1 === "c,false,false,true,C,1,F,0" && cf.s2 === ",true,false,true,C+,2,F,0" && cf.s3 === cf.s0 &&
        cf.f1 === "f,false,false,true,C,0,F,1" && cf.f2 === ",false,true,false,C,0,X,2" && cf.f3 === cf.s0 && cf.c1 === "c,false,false,true,C,1,F,0", JSON.stringify(cf));
  check("an F lean is a Max% of 0.5x his ownership for the bank and the fills; no lean, no Max%; the three numbers are one constant (2, 0.5, cap 50%) and the line's hover says them",
        cf.cap === null && Math.abs(cf.cap1[0] - cf.cap1[1]) < 1e-9 && cf.cap1[2] === cf.cap1[0] && cf.lean[0] === 2 && cf.lean[1] === 0.5 && cf.lean[2] === 0.5 && /at least 2x.*up to 50%.*at most 0\.5x/.test(cf.lean[3]), JSON.stringify([cf.cap, cf.cap1, cf.lean]));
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
  const marks = await pg.evaluate(() => { const live = rows.filter(r => usable(r) && own(r) > 0).sort((a, b) => own(b) - own(a));
    const mid = live.filter(r => own(r) >= 8 && own(r) <= 25);
    const core = mid[0].id, lean = mid[2].id, fade = live[1].id, out = live[4].id; state.stars = {}; state.leans = {}; state.stars[core] = 1; state.leans[lean] = "c"; state.leans[fade] = "f"; state.excl[out] = 1; save(); renderPlayers(); nbaLeanPaint();
    const T = nbaLeanTargets(); return { core, lean, fade, out, own: { core: own(byId(core)), lean: own(byId(lean)), fade: own(byId(fade)) }, T, line: $("leanLine").textContent }; });
  check("targets on projected ownership: a C and a core at least min(2x, 50%), an F at most half; the status line lists them",
        Math.abs(marks.T.min[marks.lean] - Math.min(2 * marks.own.lean, 50) / 100) < 1e-9 && Math.abs(marks.T.min[marks.core] - Math.min(2 * marks.own.core, 50) / 100) < 1e-9 && Math.abs(marks.T.max[marks.fade] - marks.own.fade / 200) < 1e-9 &&
        marks.T.cores.join() === marks.core && /Core:.*%\+/.test(marks.line) && /C .*%\+/.test(marks.line) && /F .*% max/.test(marks.line), JSON.stringify(marks));
  await pg.click('#stepBar button[data-step="bank"]'); await pg.evaluate(() => { $("apBox").open = true; AP2.small = { base: 60, bust: 15, shock: 15 }; AP2.big = { base: 60, bust: 15, shock: 15 }; });
  await pg.evaluate(() => { window.__draws = 0; const p0 = DKSim.pool; DKSim.pool = function () { window.__draws++; return p0.apply(this, arguments); }; });
  await pg.click("#apRun");
  await pg.waitForFunction(() => !apRun.on && /Autopilot: /.test($("apStatus").textContent), null, { timeout: 600000 });
  const sup = await pg.evaluate(() => { const k0 = $("cutKeep").value; $("cutKeep").value = 2000;
    const o = { s50: bankSupply(0.5, 50), s30: bankSupply(0.3, 40), s5: bankSupply(0.05, 40), cap: bankSupply(0.5, 10), k: BANK_SUPPLY.k, rounds: BANK_SUPPLY.rounds, draws: window.__draws }; $("cutKeep").value = k0; return o; });
  const fill = await pg.evaluate(async ([cids, marks]) => {
    const o = {}, sh = (list, id) => list.filter(bi => BANK.lineups[bi].ids.indexOf(id) >= 0).length / (list.length || 1), allB = BANK.lineups.map((L, i) => i);
    o.bank = { core: sh(allB, marks.core), lean: sh(allB, marks.lean), fade: sh(allB, marks.fade), out: sh(allB, marks.out), n: allB.length };
    // the cut's repair alone, on a made-up kept set that breaks the targets: the 60 banked lineups with the fade first, then without the lean
    const bad = allB.filter(bi => BANK.lineups[bi].ids.indexOf(marks.fade) >= 0).concat(allB.filter(bi => BANK.lineups[bi].ids.indexOf(marks.fade) < 0 && BANK.lineups[bi].ids.indexOf(marks.lean) < 0)).slice(0, 60);
    const rp = nbaLeanCut(bad); o.rep = { n0: bad.length, n: rp.keep.length, uniq: new Set(rp.keep).size, before: [sh(bad, marks.lean), sh(bad, marks.fade), sh(bad, marks.core)], after: [sh(rp.keep, marks.lean), sh(rp.keep, marks.fade), sh(rp.keep, marks.core)], swapped: rp.rec.swapped,
      short: Object.keys(rp.rec.players).filter(id => rp.rec.players[id].short), origOk: rp.orig.every(bi => bad.indexOf(bi) >= 0) && rp.keep.slice(0, rp.orig.length).join() === rp.orig.join() };
    $("cutKeep").value = 60; $("cutNights").value = 300; await runCut(); o.recut = nbaLeanRecut();      // the cut alone (Variants of the top would keep nearly this whole small bank)
    o.cut = { n: CUT.keep.length, core: sh(CUT.keep, marks.core), lean: sh(CUT.keep, marks.lean), fade: sh(CUT.keep, marks.fade), rec: CUT.lean_cut, est: CUT.est.length <= CUT.keep.length && CUT.est.length === CUT.estNights.length, recut: o.recut };
    const msg = await pickPortfolios(PF); pfSave(); const A = LAST_ALIST; o.msg = typeof msg === "string" ? msg : ""; o.alist = A && A.alist.length; o.n = A && A.n; o.contests = A && A.contests.slice().sort().join(); o.leans = A && A.leans;
    o.per = cids.map(cid => { const L = PF[cid] || []; return { n: L.length, a: A ? A.alist.filter(bi => L.indexOf(bi) >= 0).length : 0, out: L.some(bi => BANK.lineups[bi].ids.indexOf(marks.out) >= 0) }; });
    const ent = [].concat(...cids.map(cid => PF[cid] || [])); o.got = { core: sh(ent, marks.core), lean: sh(ent, marks.lean), fade: sh(ent, marks.fade), n: ent.length };
    o.line = [...document.querySelectorAll("#leanLine [data-lean]")].map(e => [e.dataset.lean, e.dataset.miss, e.textContent]);
    const d = buildDoc(); o.rec = d.nba_process; o.top = [d.stars, d.leans, d.fades]; o.types = cids.map(cid => profileOf(slate.contests.find(c => String(c.id) === cid)));
    return o; }, [cids, marks]);
  const fl = Math.min(2 * marks.own.lean, 50) / 100, flc = Math.min(2 * marks.own.core, 50) / 100, cp = marks.own.fade / 200;
  // the bank only supplies (2026-12-23, BANK_SUPPLY): a C or a core at a supply share (1.25 x his kept target x kept / bank lineups, at most the old
  // floor; here the kept 2,000 exceed the 90-lineup bank, so 1.25 x his target capped at the old floor), no ceiling for the F, few extra draws
  const supL = Math.min(fl, 1.25 * fl), supC = Math.min(Math.max(0.4, flc), 1.25 * flc);
  check("the bank supplies: the C and the core at their supply shares, the F under no ceiling there (the cut and the fill hold it), the x in none",
        fill.bank.lean >= supL - 1e-9 && fill.bank.core >= supC - 1e-9 && fill.bank.out === 0 && fill.bank.fade > 0, JSON.stringify([fill.bank, supL, supC, cp]));
  check("the supply share: 1.25 x target x kept / bank, never over the old floor (50% target: 12.5% of a 10,000 bank; a 30% college core: 7.5%; a 5% target: 1.25%); an F lean is no bank Max%; the marks alone top up in at most 2 rounds",
        sup.s50 === 12.5 && sup.s30 === 7.5 && sup.s5 === 1.25 && sup.cap === 10 && sup.k === 1.25 && sup.rounds === 2 && sup.draws <= 3 * (1 + 2 * 2 + 2), JSON.stringify(sup));
  check("the cut's repair: a kept set over the F's ceiling and under the C's floor is brought inside both by swapping its weakest lineups for the best banked ones, same size, no repeats, the cut's own kept in order",
        fill.rep.n === fill.rep.n0 && fill.rep.uniq === fill.rep.n0 && fill.rep.before[1] > cp && fill.rep.before[0] < fl && fill.rep.after[0] >= fl - 1e-9 && fill.rep.after[1] <= cp + 1e-9 && fill.rep.swapped > 0 && fill.rep.short.length === 0 && fill.rep.origOk, JSON.stringify(fill.rep));
  check("the cut as run: the kept lineups hold the C and the core at their floors and the F under his ceiling; the record is on the cut",
        fill.cut.n === 60 && /^Leans: \d+ kept lineups? swapped/.test(fill.cut.recut) && !/NOT met/.test(fill.cut.recut) && fill.cut.lean >= fl - 1e-9 && fill.cut.core >= flc - 1e-9 && fill.cut.fade <= cp + 1e-9 && fill.cut.rec && fill.cut.est, JSON.stringify(fill.cut));
  check("the fill: one A-list of 10 over every NBA main, the same 10 in each contest, the rest a spread, the x nowhere",
        fill.n === 10 && fill.alist === 10 && fill.contests === cids.slice().sort().join() && fill.types.every(t => t === "main") && fill.per.every(p => p.a === Math.min(10, p.n) && !p.out) && fill.per[0].n === 20 && /A-list \(10 lineups, in 3 contests\)/.test(fill.msg), JSON.stringify(fill).slice(0, 900));
  const L = fill.leans || {}, lc = L[marks.core] || {}, ll = L[marks.lean] || {}, lf = L[marks.fade] || {};
  check("the fill hits the targets in both parts: the core 60%+ of the A-list and 30%+ of the spread (or his floor if higher), the C his floor in each, the F at or under his ceiling in each; none missed",
        lc.alist >= Math.max(6, Math.ceil(flc * 10 - 1e-9)) && lc.spread >= Math.ceil(Math.max(0.3, flc) * lc.spread_n - 1e-9) && ll.alist >= Math.ceil(fl * 10 - 1e-9) && ll.spread >= Math.ceil(fl * ll.spread_n - 1e-9) &&
        lf.alist <= Math.ceil(cp * 10 - 1e-9) && lf.spread <= Math.ceil(cp * lf.spread_n - 1e-9) && !lc.missed && !ll.missed && !lf.missed && /every target met/.test(fill.msg), JSON.stringify([L, fl, flc, cp]));
  check("after Fill the status line shows what each marked player got across the entries, none flagged", fill.line.length === 3 && fill.line.every(x => x[1] === "0" && /got \d+%/.test(x[2])) && fill.got.lean >= fl - 0.011 && fill.got.fade <= cp + 0.1 + 1e-9, JSON.stringify([fill.line, fill.got]));
  check("the saved build: stars = the core only, leans = {id: c}, fades = the F leans (not the x), and the process record with targets, what he got, the cut's repair and the A-list",
        fill.top[0].join() === marks.core && JSON.stringify(fill.top[1]) === JSON.stringify({ [marks.lean]: "c" }) && fill.top[2].join() === marks.fade && fill.rec.mode === "lean-core" && fill.rec.version === "nba-2026-12-22-lean-core" &&
        fill.rec.targets[marks.fade].kind === "f" && fill.rec.got && fill.rec.got[marks.lean] != null && fill.rec.alist && fill.rec.alist.leans && "cut" in fill.rec, JSON.stringify([fill.top, fill.rec]).slice(0, 900));
  // Process: Previous
  await pg.evaluate(() => { document.getElementById("topSet").hidden = false; }); await pg.selectOption("#nbaPar", "prev");
  const b2 = await snap(), rec2 = await pg.evaluate(() => { const d = buildDoc(); return d.nba_process.mode + (d.leans || d.fades ? "!" : ""); });
  check("Process: Previous puts the old page back: L / X, no team chips, the per-contest fill, no holds; the build says so",
        b2.head === "L / X" && b2.cfc === 0 && b2.lock > 0 && b2.x === "X" && b2.chips === 0 && !b2.alist && b2.hold === null && rec2 === "previous", JSON.stringify([b2, rec2]));
  await pg.reload(); await pg.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0 && document.querySelector("#players .row"), null, { timeout: 60000 });
  const keep = await pg.evaluate(() => { NBA_PAR.from = "2026-12-01"; nbaParPaint(); return $("nbaPar").value; });
  check("the Process choice is remembered in this browser", keep === "prev", keep);
  check("no page errors", errors.length === 0, errors.join(" | "));
  console.log(pass + " passed, " + fail + " failed");
  await ctx.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
