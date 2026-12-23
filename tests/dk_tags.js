// Tags (2026-12-23, Jon; versions.csv cbb-2026-12-23-tags): Core 60%+, Piece 10-40%, Fade none, everyone else at most 40%. Off by
// default (the 12-22 build untouched); on: COST (its own draw before the bank: every pool player's cost and minutes edge), then the bank
// supplies each tagged player, the cut (tagCut) and the fill (alistPlan o.min / o.max, hard, maxFloor) hold the bands, the meter and
// what each tag got are shown, the saved build records the tags.
// The machinery is run on the page fixture with tagsOn forced by the Process select (the fixture has no Gajewski file).
//   node tests/dk_tags.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const FULL = !!process.env.TAG_FULL;      // TAG_FULL=1: Autopilot at its real size and the real keep (a timing run, minutes)
const NC = +process.env.TAG_CORES || 5, NP = +process.env.TAG_PIECES || 12, NF = +process.env.TAG_FADES || 5;
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 1500))); }
(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "tags-")), { viewport: { width: 1440, height: 1000 } });
  await ctx.addInitScript(() => { let a = 20261223; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va|contest_library/, r => r.fulfill({ status: 404, body: "" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");

  // ---- off by default; the gate ----
  const G = await pg.evaluate(() => {
    const off = { on: tagsOn(), T: tagTargets(), sel: $("cbbProc").value, line: $("tagLine").hidden, cost: $("tagCost").hidden, step: document.querySelector("#players .row input.proj").step };
    const from0 = [GJ_MODE.from, ALIST.from]; GJ_MODE.from = "2026-11-01"; ALIST.from = "2026-11-01";
    const gjOnly = tagsOn(); $("cbbProc").value = "tags"; const on = tagsOn(); $("projSrc").value = "rules"; const rules = tagsOn(); $("projSrc").value = "gj";
    $("alistMode").value = "types"; const types = tagsOn(); $("alistMode").value = "alist";
    renderPlayers();
    const r0 = rows.filter(usable)[0], btn = () => document.querySelector('#players .row[data-id="' + r0.id + '"] .lx button.cbc'), seq = [];
    const pbtn = () => document.querySelector('#players .row[data-id="' + r0.id + '"] .lx button.cbp');
    for (const b of [btn, pbtn, pbtn, btn, btn]) { b().click(); seq.push([btn().getAttribute("aria-pressed"), pbtn().getAttribute("aria-pressed"), starOn(r0.id), pieceOn(r0.id)]); }
    state.excl[r0.id] = 1; pbtn().click(); const clearsFade = !state.excl[r0.id] && pieceOn(r0.id); pbtn().click();
    const merged = [$("players").classList.contains("tagcols"), getComputedStyle(document.querySelector("#players .row .col-pos")).display, document.querySelector('#players .row[data-id="' + r0.id + '"] .col-team').textContent];
    $("cbbProc").value = "cores"; GJ_MODE.from = from0[0]; ALIST.from = from0[1]; renderPlayers();
    return { off, gjOnly, on, rules, types, seq, clearsFade, merged, r0: [r0.position, r0.team, r0.opp], clean: !starOn(r0.id) && !pieceOn(r0.id) };
  });
  check("off by default: Cores only, no targets, the tag line and the cost table hidden", G.off.on === false && G.off.T === null && G.off.sel === "cores" && G.off.line && G.off.cost, JSON.stringify(G.off));
  check("the Proj arrows step by half a point", G.off.step === "0.5", G.off.step);
  check("the gate: Gajewski mode + the A-list fill + Process: Tags; not on Source rules or the per-type fill", G.gjOnly === false && G.on === true && G.rules === false && G.types === false, JSON.stringify([G.gjOnly, G.on, G.rules, G.types]));
  check("C and P are separate buttons: C sets a core, P a piece (clearing the core), P again clears, C sets and clears; a tag clears a fade",
        JSON.stringify(G.seq) === JSON.stringify([["true", "false", true, false], ["false", "true", false, true], ["false", "false", false, false], ["true", "false", true, false], ["false", "false", false, false]]) && G.clearsFade && G.clean, JSON.stringify([G.seq, G.clearsFade, G.clean]));
  check("Tags: Pos / Team / Opp sit in one cell (the Pos and Opp columns hidden)", G.merged[0] === true && G.merged[1] === "none" && G.merged[2].indexOf(G.r0[0]) === 0 && G.merged[2].indexOf(G.r0[1]) > 0 && G.merged[2].indexOf(G.r0[2]) > 0, JSON.stringify([G.merged, G.r0]));

  // ---- the plan with hard / maxFloor, pure ----
  const P = await pg.evaluate(() => {
    let a = 5; const rnd = () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; };
    const mk = (n, hot) => Array.from({ length: n }, (_, k) => { const s = new Set(); (hot || []).forEach(([id, p]) => { if (rnd() < p) s.add(id); }); while (s.size < 8) s.add("p" + Math.floor(rnd() * 45)); return { bi: k, ids: [...s] }; });
    const C = mk(1500, [["A", 0.5], ["B", 0.4], ["R", 0.02], ["Z", 0.8]]), by = {}; C.forEach(x => { by[x.bi] = x.ids; });
    const sizes = [10, 20, 20, 20], max = {}; C.forEach(x => x.ids.forEach(id => { if (id !== "A" && id !== "B") max[id] = 0.4; }));
    const o = { n: 10, cores: ["A", "B"], core: 0.6, spreadCore: 0.6, share: 5, look: 400, aLook: 600, min: { A: 0.6, B: 0.6, R: 0.1 }, max, hard: true, maxFloor: true, aSeats: [false, true, true, true] };
    const p = alistPlan(C, sizes, o), inA = new Set(p.alist), spread = [].concat(...p.into.map(L => L.filter(bi => !inA.has(bi))));
    const cA = id => p.alist.filter(bi => by[bi].indexOf(id) >= 0).length, cS = id => spread.filter(bi => by[bi].indexOf(id) >= 0).length;
    const cnt = {}; spread.forEach(bi => by[bi].forEach(id => { cnt[id] = (cnt[id] || 0) + 1; }));
    const base = { n: 10, cores: ["A", "B"], core: 0.6, share: 5, spreadCore: 0.3, look: 60 };
    // by entries (Jon's 12-23 slate: 10, 20, 20, 20, 2, 3: the A-list's lineups entered 6, 6, 5, 4, ... times)
    const sz2 = [10, 20, 20, 20, 2, 3], o2 = Object.assign({}, o, { aSeats: [false, true, true, true, true, true] }), N2 = 75;
    const ent = q => { const c = {}; q.into.forEach(L => L.forEach(bi => by[bi].forEach(id => { c[id] = (c[id] || 0) + 1; }))); return c; };
    const e0 = ent(alistPlan(C, sz2, o2)), pE = alistPlan(C, sz2, Object.assign({ byEntries: true }, o2)), e1 = ent(pE);
    const mx = c => Math.max(...Object.keys(c).filter(id => id !== "A" && id !== "B").map(id => c[id]));
    return { a: [cA("A"), cA("B"), cA("R"), cA("Z")], s: [cS("A"), cS("B"), cS("R"), cS("Z")], seats: p.seats, sp: spread.length, relax: p.expoLoosened, lens: p.into.map(L => L.length),
             maxS: Math.max(...Object.keys(cnt).filter(id => id !== "A" && id !== "B").map(id => cnt[id])),
             byE: { before: mx(e0), after: mx(e1), cores: [e1.A, e1.B], piece: e1.R, over: pE.over.length, n: [].concat(...pE.into).length },
             sameOff: JSON.stringify(alistPlan(C, sizes, base).into) === JSON.stringify(alistPlan(C, sizes, Object.assign({ hard: false, maxFloor: false }, base)).into) };
  });
  check("plan by entries (sizes 10, 20, 20, 20, 2, 3): part by part an untagged player passes 40% of the 75 entries; with byEntries nobody does, cores hold 60%+ and the piece 10%+ of the entries",
        P.byE.before > 30 && P.byE.after <= 30 && P.byE.cores.every(c => c >= 45) && P.byE.piece >= 8 && P.byE.over === 0 && P.byE.n === 75, JSON.stringify(P.byE));
  check("plan: cores at 60%+ of the A-list and of the spread, a rare piece (2% of the lineups) at 10%+ of each", P.a[0] >= 6 && P.a[1] >= 6 && P.a[2] >= 1 && P.s[0] >= Math.ceil(0.6 * P.seats) && P.s[1] >= Math.ceil(0.6 * P.seats) && P.s[2] >= Math.ceil(0.1 * P.seats), JSON.stringify(P));
  check("plan: a non-core player never over 40% of the A-list (4 of 10) or of the spread, every seat filled, nothing loosened", P.a[3] <= 4 && P.maxS <= Math.floor(0.4 * P.seats) && P.lens.join() === "10,20,20,20" && P.relax.join() === "0,0", JSON.stringify(P));
  check("plan: without hard / maxFloor the plan is as before", P.sameOff);

  // ---- a whole build on the fixture: bank, cut, fill ----
  await pg.evaluate(([NC, NP, NF]) => {
    ALIST.from = "2026-11-01"; window.tagsOn = function () { return $("cbbProc").value === "tags"; };
    const set = (id, v) => { const i = document.querySelector('#entriesBox input[data-cid="' + id + '"]'); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); };
    for (const [nm, v] of [[/Pull Up Jumper/, 10], [/And-One/, 20], [/Quarter Jukebox/, 20]]) { const x = slate.contests.find(c => nm.test(c.name) && document.querySelector('#entriesBox input[data-cid="' + c.id + '"]')); if (x) set(x.id, v); }
    // the tags, by projection order: fades and cores from the top 3 x (NC + NF) by value (every third each), pieces from the next ones down
    const us = rows.filter(usable).sort((a, b) => value(b) - value(a) || (a.id < b.id ? -1 : 1));
    state.stars = {}; state.pieces = {};
    const fades = [], cores = [], pieces = [];
    for (let i = 0; cores.length < NC || fades.length < NF; i++) { if (i % 3 === 1 && fades.length < NF) fades.push(us[i].id); else if (i % 3 === 2 && cores.length < NC) cores.push(us[i].id); }
    const start = 3 * Math.max(NC, NF) + 6; for (let i = start; pieces.length < NP && i < us.length; i += 2) pieces.push(us[i].id);
    fades.forEach(id => { state.excl[id] = 1; }); cores.forEach(id => { state.stars[id] = 1; }); pieces.forEach(id => { state.pieces[id] = 1; });
    window.TG = { cores, pieces, fades };
    $("cbbProc").value = "tags"; renderPlayers();
  }, [NC, NP, NF]);
  const M0 = await pg.evaluate(() => ({ line: $("tagLine").textContent, hidden: $("tagLine").hidden, fits: $("tagMeter").dataset.fits, T: tagTargets(), m: tagMeter(tagTargets()), pool: rows.filter(usable).length }));
  check("the tag line shows the tags and the meter (minimums and maximums against 8 players)", !M0.hidden && /Core 60%\+ \(/.test(M0.line) && /Piece 10/.test(M0.line) && /of a lineup's 8 players/.test(M0.line) && M0.fits === "1" &&
        Math.abs(M0.m.lo - (0.6 * NC + 0.1 * NP)) < 1e-9 && Math.abs(M0.m.hi - (NC + 0.4 * (M0.pool - NC))) < 1e-9, JSON.stringify([M0.line, M0.m, M0.pool]));
  // ---- COST: its own button, before the bank; every pool player's Piece / Core / Fade Net; nothing banked ----
  const V = await pg.evaluate(async FULL => {
    if (!FULL) { TAGS.costFree = 300; TAGS.costPer = 30; TAGS.costOut = 30; }
    const pool = rows.filter(usable), pj0 = pool.map(r => proj(r)).join(), C0 = tagCost();
    const before = { shown: !$("tagCost").hidden, btn: !!$("costRun"), meta: $("costMeta").textContent, rows: C0.all.length, noCost: C0.all.every(x => x.pc === null && x.pnet === null), noEdge: C0.all.every(x => x.edge === null) };
    const n0 = BANK.lineups.length;
    $("costRun").click(); await new Promise(res => { const t = setInterval(() => { if (!TAGVIEW.running && COSTV) { clearInterval(t); res(); } }, 200); });
    const top = pool.filter(r => !starOn(r.id) && !pieceOn(r.id)).sort((a, b) => COSTV.rows[b.id].share - COSTV.rows[a.id].share), r1 = top[0], r2 = top[1], r3 = top[2];
    // the sheet: r1 with a low and a high, r2 with the old floor only and a risky low, r3 with no Gajewski minutes
    SHEET.doc = { players: { [r1.id]: { min: 30, gj_min: 28, gj_fp: 28, low: 26, high: 34 }, [r2.id]: { min: 25, gj_min: 26, gj_fp: 13, floor: 16 }, [r3.id]: { min: 20, gj_min: 0, gj_fp: 0 } } }; tagCostPaint();
    const C = tagCost(), g = id => C.all.find(x => x.id === id), x1 = g(r1.id), x2 = g(r2.id), x3 = g(r3.id), live = C.all.filter(x => x.tag !== "fade"), cv = COSTV.rows;
    const th = k => document.querySelector('#tagCostTbl th[data-tsort="' + k + '"]'), first = () => document.querySelector("#tagCostTbl tr[data-cost-row]").dataset.costRow;
    const firstDefault = first(), tipP = document.querySelector('#tagCostTbl tr[data-cost-row="' + r1.id + '"] td:nth-child(6)').title;
    th("share").click(); const byShareId = first(), maxShare = Math.max(...pool.map(r => COSTV.rows[r.id].share)); th("pnet").click();
    const cyc = document.querySelector('#tagCostTbl button[data-tcyc="' + r1.id + '"]'); const was = [starOn(r1.id), pieceOn(r1.id)]; cyc.click(); const now1 = [starOn(r1.id), pieceOn(r1.id)];
    document.querySelector('#tagCostTbl button[data-tfade="' + r1.id + '"]').click(); const faded = [!!state.excl[r1.id], starOn(r1.id)]; document.querySelector('#tagCostTbl button[data-tfade="' + r1.id + '"]').click();
    const unfaded = !state.excl[r1.id];
    state.stars = {}; state.pieces = {}; TG.cores.forEach(id => { state.stars[id] = 1; }); TG.pieces.forEach(id => { state.pieces[id] = 1; }); renderPlayers();
    const costed = live.filter(x => x.pc != null), outs = live.filter(x => x.share >= 0.1), lows = live.filter(x => x.share != null && x.share < 0.1);
    return { before, n0, n1: BANK.lineups.length, V: { ms: COSTV.ms, E: COSTV.E, nP: COSTV.nP, nC: COSTV.nC, baseP: COSTV.baseP, baseC: COSTV.baseC, baseE: COSTV.baseE, players: COSTV.players, drew: COSTV.drew, free: COSTV.free, outs: COSTV.outs },
      pool: pool.length, fades: TG.fades.length, rows: C.all.length, costed: costed.length, nonNeg: costed.every(x => x.pc >= 0 && x.cc >= 0 && (x.fcst == null || x.fcst >= 0)), coreGE: costed.filter(x => !x.thin && x.cc + 1e-6 < x.pc - 3).length,
      outsN: outs.length, lowFadeZero: lows.every(x => x.fcst === 0), someFade: outs.some(x => x.fcst > 0), fadeRowsBlank: C.all.filter(x => x.tag === "fade").every(x => x.pc === null && x.pnet === null),
      x1: [x1.edge, x1.pnet + x1.pc, x1.cnet + x1.cc, x1.fnet + x1.fcst, x1.risk], x2: [x2.edge, x2.pnet + x2.pc, x2.risk], x3: [x3.edge, x3.pnet, x3.cnet, x3.fnet], noSheetNets: live.filter(x => [r1.id, r2.id].indexOf(x.id) < 0).every(x => x.pnet === null && x.edge === null),
      projSame: pool.map(r => proj(r)).join() === pj0, firstDefault: firstDefault === r1.id || firstDefault === r2.id, tipP, byShare: COSTV.rows[byShareId].share === maxShare, was, now1, faded, unfaded, meta: $("costMeta").textContent, riskMarks: document.querySelectorAll("#tagCostTbl [data-risk]").length,
      heads: [...document.querySelectorAll("#tagCostTbl th")].map(t => t.textContent.replace(/ [\u25be\u25b4]/, "")),
      table: live.filter(x => x.pc != null).sort((a, b) => b.share - a.share).slice(0, 40).map(x => [x.name, Math.round(100 * x.share), x.pc, x.cc, x.fcst, x.thin ? 1 : 0]) };
  }, FULL);
  check("cost: the view is there before the bank with a COST button and a row for every pool player and every fade; nothing costed and no edge until it is run and a sheet is loaded", V.before.shown && V.before.btn && /Not run yet/.test(V.before.meta) && V.before.rows === V.pool + V.fades && V.before.noCost && V.before.noEdge, JSON.stringify(V.before));
  check("cost: the columns are Player, Team, Sal, Own, Natural, Piece Net, Core Net, Fade Net, Risk, Tag", V.heads.join("|") === "Player|Team|Sal|Own|Natural|Piece Net|Core Net|Fade Net|Risk|Tag", V.heads.join("|"));
  check("cost: one run costs the pool (piece, core and fade costs all 0 or more; a player under 10% of the free draw has fade cost 0, a popular one can cost more), for the entries to fill; nothing is banked and a fade's row is blank",
        V.costed >= 0.8 * V.pool && V.nonNeg && V.lowFadeZero && V.someFade && V.V.outs === V.outsN && V.V.E === 50 && V.V.nP === 5 && V.V.nC === 30 && V.n0 === 0 && V.n1 === 0 && V.fadeRowsBlank && /players, .* lineups drawn in/.test(V.meta),
        JSON.stringify([V.costed, V.pool, V.nonNeg, V.lowFadeZero, V.someFade, V.V, V.outsN, V.n0, V.n1, V.meta]));
  check("cost: the edge is (minutes - GJ minutes) x GJ points a minute (low and high only set the marks); Piece / Core Net = edge - cost, Fade Net = -edge - cost; no GJ minutes or no sheet row: blank",
        Math.abs(V.x1[0] - 2) < 1e-9 && Math.abs(V.x1[1] - 2) < 1e-9 && Math.abs(V.x1[2] - 2) < 1e-9 && Math.abs(V.x1[3] + 2) < 1e-9 && Math.abs(V.x2[0] - (25 - 26) * 0.5) < 1e-9 && Math.abs(V.x2[1] - V.x2[0]) < 1e-9 &&
        V.x3.every(v => v === null) && V.noSheetNets, JSON.stringify([V.x1, V.x2, V.x3, V.noSheetNets]));
  check("cost: the risk flag marks a low a third or more under the minutes (25 with a low of 16) and not a tight one (30 with 26); the Net's tooltip shows its two parts; no projection moves", V.x1[4] === 0 && V.x2[2] === 1 && V.riskMarks === 1 && /Edge \+2\.0 . piece cost /.test(V.tipP) && V.projSame, JSON.stringify([V.x1, V.x2, V.riskMarks, V.tipP, V.projSame]));
  check("cost: sorted by Piece Net (best first) by default; a header click sorts by it; the row's C and F buttons tag him", V.firstDefault && V.byShare && JSON.stringify(V.was) === "[false,false]" && JSON.stringify(V.now1) === "[true,false]" && JSON.stringify(V.faded) === "[true,false]" && V.unfaded, JSON.stringify([V.firstDefault, V.byShare, V.was, V.now1, V.faded, V.unfaded]));
  console.log("cost run: " + V.V.players + " players, " + V.V.drew + " lineups (" + V.V.free + " free, " + (FULL ? 100 : 30) + " forced in a player, " + V.V.outs + " forced-out draws), " + Math.round(V.V.ms / 1000) + " s; E " + V.V.E);
  if (FULL) console.log("COSTVIEW [name, natural %, piece cost, core cost, fade cost, thin] " + JSON.stringify(V.table));
  await pg.click('#stepBar button[data-step="bank"]'); await pg.evaluate(FULL => { $("apBox").open = true; if (!FULL) { AP2.small = { base: 1000, bust: 150, shock: 150 }; AP2.big = { base: 1000, bust: 150, shock: 150 }; $("cutKeep").value = 260; } }, FULL);      // the keep is a fifth of the bank, as 2,000 of 10,000 is
  const t0 = Date.now();
  await pg.click("#apRun");
  await pg.waitForFunction(() => !apRun.on && /Autopilot: /.test($("apStatus").textContent), null, { timeout: 3000000, polling: 1000 });
  const bankMs = Date.now() - t0;
  const B = await pg.evaluate(async () => {
    const T = tagTargets(), n = BANK.lineups.length, cnt = {}; BANK.lineups.forEach(L => L.ids.forEach(id => { cnt[id] = (cnt[id] || 0) + 1; }));
    return { n, share: Object.fromEntries(T.list.map(x => [x.id, [x.kind, Math.round(1000 * (cnt[x.id] || 0) / n) / 10]])), fadeIn: TG.fades.filter(id => cnt[id]).length };
  });
  check("bank: every tagged player has lineups (supply), no fade is banked", Object.values(B.share).every(v => v[1] > 0) && B.fadeIn === 0, JSON.stringify(B.share));
  const F = await pg.evaluate(async FULL => {
    $("cutNights").value = 300; const tc = Date.now(); if (FULL) await cutAndVariants(); else await runCut(); const cutMs = Date.now() - tc;      // the small run: the cut and its repair alone (Variants of the top would triple a 260 keep)
    const T = tagTargets(), keep = finalIdx(), kc = {}; keep.forEach(bi => BANK.lineups[bi].ids.forEach(id => { kc[id] = (kc[id] || 0) + 1; }));
    const K = keep.length, rec = CUT.lean_cut;
    const msg = await pickPortfolios(); const got = nbaLeanGot(), N = got._n;
    const ent = {}; Object.keys(PF).forEach(cid => PF[cid].forEach(bi => BANK.lineups[bi].ids.forEach(id => { ent[id] = (ent[id] || 0) + 1; })));
    const nm = id => byId(id).name;
    const us = rows.filter(usable).map(r => r.id), non = us.filter(id => !starOn(id));
    const doc = buildDoc();
    return { cutMs, tagMs: rec && rec.ms, K, N, rec: rec && { swapped: rec.swapped, tags: rec.tags, short: Object.keys(rec.players).filter(id => rec.players[id].short).map(nm) },
      keptCore: TG.cores.map(id => [nm(id), Math.round(1000 * (kc[id] || 0) / K) / 10]), keptPiece: TG.pieces.map(id => [nm(id), Math.round(1000 * (kc[id] || 0) / K) / 10]),
      keptMaxNon: Math.max(...non.map(id => (kc[id] || 0) / K)), keptMaxNonWho: non.filter(id => (kc[id] || 0) > Math.floor(0.4 * K + 1e-9)).map(nm), keptFade: TG.fades.filter(id => kc[id]).length,
      entCore: TG.cores.map(id => [nm(id), Math.round(1000 * (ent[id] || 0) / N) / 10]), entPiece: TG.pieces.map(id => [nm(id), Math.round(1000 * (ent[id] || 0) / N) / 10]),
      entMaxNon: Math.max(...non.map(id => (ent[id] || 0) / N)), entMaxWho: nm(non.slice().sort((a, b) => (ent[b] || 0) - (ent[a] || 0))[0]), entFade: TG.fades.filter(id => ent[id]).length,
      msg: String(msg).slice(-900), line: $("tagLine").textContent, misses: [...document.querySelectorAll('#tagLine [data-miss="1"]')].length, over: (document.querySelector("#tagLine [data-tag-over]") || {}).dataset,
      alist: LAST_ALIST && { loosened: LAST_ALIST.loosened, short: LAST_ALIST.short }, docTags: doc.tags, seats: Object.keys(PF).map(c => PF[c].length),
      costRows: tagCost().all.filter(x => x.tag === "core" || x.tag === "piece").map(x => [x.name, x.tag, Math.round(100 * (x.share || 0)), x.pc, x.cc]), price: $("tagPrice") ? [$("tagPrice").textContent, $("tagPrice").dataset.cost] : null };
  }, FULL);
  // the cut: every piece at his 10% of the kept; a core is lifted toward 45% of the kept (the fill's supply) and the cap pressed toward 40%; with this
  // many tags on the fixture two cores and a capped player stop short of it, and the cut's record names exactly those (the fill below still holds every band)
  const pOK = F.keptPiece.every(x => x[1] >= 10 - 0.01 && x[1] <= 40.01), cLift = F.keptCore.every(x => x[1] >= 30);
  const trueShort = F.keptCore.filter(x => x[1] < 45 - 0.01).length + (F.keptMaxNonWho || []).length;
  check("cut: every piece in 10-40% of the kept, no fade kept, every core lifted to 30%+ of the kept", pOK && cLift && F.keptFade === 0 && F.rec && F.rec.tags, JSON.stringify([F.K, F.rec, F.keptCore, F.keptPiece, F.keptMaxNon]));
  check("cut: its record names exactly the targets it could not reach (a core under 45% of the kept, a player still over the 40% cap)", F.rec && F.rec.short.length === trueShort, JSON.stringify([F.rec, trueShort, F.keptCore, F.keptMaxNonWho]));
  // the fill: the cap is never passed and no fade is entered; the bands are met, bar at most one tagged player a single lineup short (with 17 tags on a
  // 260-lineup kept pool the hardest piece can end one spread lineup under: the page flags him, and the count of flags equals the count of real misses)
  const one = 100 / F.N, missC = F.entCore.filter(x => x[1] < 60 - 0.01), missP = F.entPiece.filter(x => x[1] < 10 - 0.01 || x[1] > 40.01), miss = missC.concat(missP);
  const near = missC.every(x => x[1] >= 60 - 2 * one - 0.01) && missP.every(x => x[1] >= 10 - one - 0.01 && x[1] <= 40.01);
  check("fill: every other player at most 40% of the entries, no fade entered", F.entMaxNon <= 0.4 + 1e-9 && F.entFade === 0, JSON.stringify([F.N, F.entMaxNon, F.entMaxWho]));
  check("fill: cores in 60%+ and pieces in 10-40% of the entries (at most one tagged player short, by a lineup)", miss.length <= 1 && near, JSON.stringify([F.N, F.seats, F.entCore, F.entPiece, F.alist, F.msg]));
  check("after the fill: the tag line lists what each tagged player got against his band and flags exactly the misses; the cap is shown held", /across tonight's/.test(F.line) && F.misses === miss.length && F.over && F.over.tagOver === "0", JSON.stringify([F.line, F.misses, miss, F.over]));
  check("after the fill: one line says what the tags cost a lineup against the Cost run's best free lineups", F.price && /your tags cost -?[\d.]+ points a lineup/.test(F.price[0]) && isFinite(+F.price[1]), JSON.stringify(F.price));
  check("the saved build records the tags (ids and shares only)", F.docTags && F.docTags.version === "cbb-2026-12-23-tags" && F.docTags.cores.length === NC && F.docTags.pieces.length === NP && F.docTags.fades.length >= NF && F.docTags.got && F.docTags.cut && F.docTags.bands.cap === 0.4, JSON.stringify(F.docTags).slice(0, 600));
  // ---- off again: the cut's repair and the fill are the 12-22 ones ----
  const O = await pg.evaluate(async () => {
    $("cbbProc").value = "cores"; renderPlayers(); renderBank(); const lc = nbaLeanCut(CUT.keep);
    return { on: tagsOn(), T: tagTargets(), tags: !!(lc.rec && lc.rec.tags), same: lc.keep === CUT.keep, hidden: [$("tagLine").hidden, $("tagCost").hidden] };
  });
  check("Process: Cores only again: no tag targets, the cut's repair is not the tags' one, the tag line and the cost table hidden", O.on === false && O.T === null && !O.tags && O.hidden[0] && O.hidden[1], JSON.stringify(O));
  check("no page errors", !errors.length, JSON.stringify(errors));
  if (FULL) console.log("COST " + JSON.stringify({ rows: F.costRows, short: F.rec && F.rec.short, cutMs: F.cutMs, tagCutMs: F.tagMs, alist: F.alist, msg: F.msg }));
  console.log("tags price: " + JSON.stringify(F.price));
  console.log("bank " + Math.round(bankMs / 1000) + " s, " + B.n + " lineups; kept " + F.K + " (" + (F.rec ? F.rec.swapped : 0) + " seated by the tags); entries " + F.N);
  console.log("kept: core " + JSON.stringify(F.keptCore) + " piece " + JSON.stringify(F.keptPiece) + " max non-core " + Math.round(1000 * F.keptMaxNon) / 10);
  console.log("entered: core " + JSON.stringify(F.entCore) + " piece " + JSON.stringify(F.entPiece) + " max non-core " + Math.round(1000 * F.entMaxNon) / 10 + " (" + F.entMaxWho + ")");
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(`${passes.length} passed, ${fails.length} failed`);
  await ctx.close();
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
