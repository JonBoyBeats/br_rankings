// Tags (2026-12-23, Jon; versions.csv cbb-2026-12-23-tags; the view 12-24, cbb-2026-12-24-tags-view; Floor and Ceil from Gajewski's minutes 12-26, cbb-2026-12-26-tags-range): Core 60%+, Piece 10-40%, Fade none, everyone else at most 40%. Off by
// default (the 12-22 build untouched); on: COST (its own draw before the bank: every pool player's natural share; the player list's Own, Nat, Mins, Floor, Ceil), then the bank
// supplies each tagged player, the cut (tagCut) and the fill (alistPlan o.min / o.max, hard, maxFloor) hold the bands, the meter and
// what each tag got are shown, the saved build records the tags.
// The machinery is run on the page fixture with tagsOn forced by the Process select (the fixture has no Gajewski file).
//   node tests/dk_tags.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const FULL = !!process.env.TAG_FULL;      // TAG_FULL=1: Autopilot at its real size and the real keep (a timing run, minutes)
const TSEED = +process.env.TAG_SEED || 20261223;      // the build's own seed (the reduced fixture's cut and fill sit near their bands: TAG_SEED tries another)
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
  const M0 = await pg.evaluate(() => ({ line: $("tagLine").textContent, hidden: $("tagLine").hidden, fits: $("tagMeter").dataset.fits, T: tagTargets(), m: tagMeter(tagTargets()), pmin: TG.pieces.reduce((t, id) => t + (Math.round(own(byId(id))) >= 10 ? 0.2 : 0.1), 0), tiers: TG.pieces.map(id => [Math.round(own(byId(id))), tagTargets().min[id]]), pool: rows.filter(usable).length }));
  check("a piece: at least 20% at 10%+ projected ownership, 10% under it (both kinds here)", M0.tiers.every(x => x[1] === (x[0] >= 10 ? 0.2 : 0.1)) && M0.tiers.some(x => x[1] === 0.2) && M0.tiers.some(x => x[1] === 0.1), JSON.stringify(M0.tiers));
  check("the tag line shows the tags and the meter (minimums and maximums against 8 players)", !M0.hidden && /Core 60%\+ \(/.test(M0.line) && /Piece 10/.test(M0.line) && /of a lineup's 8 players/.test(M0.line) && M0.fits === "1" &&
        Math.abs(M0.m.lo - (0.6 * NC + M0.pmin)) < 1e-9 && Math.abs(M0.m.hi - (NC + 0.4 * (M0.pool - NC))) < 1e-9, JSON.stringify([M0.line, M0.m, M0.pool]));
  // ---- COST: its own button, before the bank. By default the free draw alone (Nat); "with costs" adds the forced draws. Nothing banked ----
  const V = await pg.evaluate(async FULL => {
    if (!FULL) { TAGS.costFree = 300; TAGS.costPer = 30; TAGS.costOut = 30; }
    const wait = () => new Promise(res => { const t = setInterval(() => { if (!TAGVIEW.running && COSTV) { clearInterval(t); res(); } }, 200); });
    const pool = rows.filter(usable), pj0 = pool.map(r => proj(r)).join(), C0 = tagCost();
    const before = { shown: !$("tagCost").hidden, btn: !!$("costRun"), box: !!$("costFull") && !$("costFull").checked, meta: $("costMeta").textContent, rows: C0.all.length, noCost: C0.all.every(x => x.pc === null && x.share === null), noView: C0.all.every(x => x.edge === null && x.flr === null && x.cel === null) && C0.med === null, tbl: !!$("tagCostTbl") };
    const n0 = BANK.lineups.length;
    // the quick run: the free draw only
    $("costRun").click(); await wait();
    const Q = { full: COSTV.full, drew: COSTV.drew, free: COSTV.free, ms: COSTV.ms, E: COSTV.E, baseE: COSTV.baseE, shares: pool.every(r => COSTV.rows[r.id] && COSTV.rows[r.id].share != null), noCosts: pool.every(r => COSTV.rows[r.id].p === undefined), tbl: !!$("tagCostTbl"), meta: $("costMeta").textContent,
                sum: pool.reduce((t, r) => t + COSTV.rows[r.id].share, 0) };
    const top = pool.filter(r => !starOn(r.id) && !pieceOn(r.id)).sort((a, b) => COSTV.rows[b.id].share - COSTV.rows[a.id].share), [r1, r2, r3, r4, r5, r6] = top;
    // the sheet: three players of 15+ Gajewski minutes set the medians (from Gajewski's minutes: raw floors 2, 6, 3 -> 3; raw ceilings 6, 2.5, 15 -> 6); r5 is under 15 minutes (his numbers, not in the medians);
    // r3 has no Gajewski minutes (blank); r6 he has at 0 minutes (Mins only); r2 carries the old `floor` key for his low
    SHEET.doc = { saved_at: "2026-12-24T00:00:00.000Z", players: { [r1.id]: { min: 30, gj_min: 28, gj_fp: 28, low: 26, high: 34 }, [r2.id]: { min: 25, gj_min: 26, gj_fp: 13, floor: 14, high: 31 }, [r3.id]: { min: 20, gj_min: 0, gj_fp: 0, low: 10, high: 30 },
      [r4.id]: { min: 20, gj_min: 20, gj_fp: 30, low: 18, high: 30 }, [r5.id]: { min: 12, gj_min: 10, gj_fp: 10, low: 2, high: 13 }, [r6.id]: { min: 0, gj_min: 20, gj_fp: 20, low: 0, high: 0 } } };
    renderPlayers();
    const C = tagCost(), g = id => C.all.find(x => x.id === id), v3 = x => [x.edge, x.flr, x.cel];
    // Jon's case (Gajewski 28, he has 24, 18-30: 10 at risk, 2 of upside), and a range that misses his own minutes (24, 26-22: his minutes stand in)
    const p1 = SHEET.doc.players[r1.id], raw1 = o => { SHEET.doc.players[r1.id] = Object.assign({}, p1, o); const x = tagCost().all.find(x => x.id === r1.id); SHEET.doc.players[r1.id] = p1; return [x.edge, x.rawF, x.rawC]; };
    const lean = [raw1({ min: 24, low: 18, high: 30 }), raw1({ min: 24, low: 26, high: 22 })];
    // Worth: the search against the page's own solver: the best 5 lineups, and with N = 1 the best with / without a player for four players; then the cells
    const pv = {}; rows.forEach(r => { pv[r.id] = r.status === "Out" ? 0 : proj(r) || 0; });
    const so = async (c, n) => (await DKSim.solve(Object.assign(ctx(), { progress: () => tick() }), Object.assign({}, drawRules(), { projSigma: undefined, z: undefined, levW: 0, rand: 0, noCaps: true, n, conds: drawRules().conds.concat(c) }))).lineups.map(L => L.ids.reduce((t, i) => t + pv[i], 0));
    const wr = pool.map(r => TAGROW[r.id]).filter(x => x.worth != null).sort((a, b) => b.worth - a.worth), N0 = TAGS.worthN; TAGS.worthN = 1; const W1 = await tagWorth(drawRules(), pv); TAGS.worthN = 5; const W5 = await tagWorth(drawRules(), pv); TAGS.worthN = N0;
    const five = await so([], 5), wd = []; for (const x of [wr[0], wr[4], wr[12], wr[40]]) wd.push(W1[x.id].w - ((await so([{ type: "min", ids: [x.id], n: 1 }], 1))[0] - (await so([{ type: "none", ids: [x.id] }], 1))[0]));
    const x5 = wr[0].id, d5 = W5[x5].w - ((await so([{ type: "min", ids: [x5], n: 1 }], 5)).reduce((t, v) => t + v, 0) - (await so([{ type: "none", ids: [x5] }], 5)).reduce((t, v) => t + v, 0)) / 5;
    const cls = v => (tagViewCell(byId(wr[0].id), "worth", v).match(/tg[pn0]\d?/) || [""])[0];
    const w = { n: wr.length, seats: wr.reduce((t, x) => t + x.top, 0), wd, d5, five: five.length, look: [3.2, 0.3, 0, -0.3, -2.6, -11].map(cls).join() };
    const tmp = document.createElement("div"), KS = [["nat"], ["worth"], ["vflr"], ["vcel"]];
    const cells = r => { tmp.innerHTML = minSrcCells(r, KS); return [...tmp.children].map(e => ({ t: e.textContent, c: e.className, n: e.dataset.n, tip: e.title })); };
    const c1 = cells(r1), c2 = cells(r2), c3 = cells(r3), c4 = cells(r4), c5 = cells(r5), c6 = cells(r6), c0 = cells(pool.find(r => !SHEET.doc.players[r.id]));
    // the columns in Gajewski mode, and the signed sorts with blanks last either way
    const from0 = GJ_MODE.from; GJ_MODE.from = "2026-11-01"; const cols = minSrcCols().map(c => c[0]).join(); GJ_MODE.from = from0;
    const s0 = [view.sort, view.dir], ord = (k, d) => { view.sort = k; view.dir = d; return sortList(pool.slice()).map(r => r.id); };
    const set = [r1.id, r2.id, r4.id, r5.id], inSet = a => a.filter(id => set.indexOf(id) >= 0), fD = ord("vflr", -1), fU = ord("vflr", 1), cD = ord("vcel", -1), mD = ord("worth", -1), mU = ord("worth", 1), nD = ord("nat", -1);
    const natTop = COSTV.rows[nD[0]].share === Math.max(...pool.map(r => COSTV.rows[r.id].share));      // on this run: the with-costs run below draws its own
    const lastBlank = a => { const i = a.findIndex(id => TAGROW[id].flr == null); return i >= 0 && a.slice(i).every(id => TAGROW[id].flr == null); };
    view.sort = s0[0]; view.dir = s0[1];
    // with costs: the forced draws; the list, the Nat hover
    $("costFull").click(); const ticked = $("costFull").checked && costFullOn();
    $("costRun").click(); await wait(); renderPlayers();
    const C2 = tagCost(), live = C2.all.filter(x => x.tag !== "fade"), costed = live.filter(x => x.pc != null), outs = live.filter(x => x.share >= 0.1), lows = live.filter(x => x.share != null && x.share < 0.1);
    const th = k => document.querySelector('#tagCostTbl th[data-tsort="' + k + '"]'), first = () => document.querySelector("#tagCostTbl tr[data-cost-row]").dataset.costRow;
    const maxShare = Math.max(...pool.map(r => COSTV.rows[r.id].share)), firstDefault = first(); th("pc").click(); const byHold = first(), maxHold = Math.max(...costed.map(x => x.pc)); th("share").click();
    const rT = pool.filter(r => !starOn(r.id) && !pieceOn(r.id)).sort((a, b) => COSTV.rows[b.id].share - COSTV.rows[a.id].share)[0];
    const cyc = document.querySelector('#tagCostTbl button[data-tcyc="' + rT.id + '"]'); const was = [starOn(rT.id), pieceOn(rT.id)]; cyc.click(); const now1 = [starOn(rT.id), pieceOn(rT.id)];
    document.querySelector('#tagCostTbl button[data-tfade="' + rT.id + '"]').click(); const faded = [!!state.excl[rT.id], starOn(rT.id)]; document.querySelector('#tagCostTbl button[data-tfade="' + rT.id + '"]').click();
    const unfaded = !state.excl[rT.id];
    state.stars = {}; state.pieces = {}; TG.cores.forEach(id => { state.stars[id] = 1; }); TG.pieces.forEach(id => { state.pieces[id] = 1; }); renderPlayers();
    const natTip = cells(pool.find(r => COSTV.rows[r.id].p != null))[0].tip;
    return { before, Q, n0, n1: BANK.lineups.length, V: { ms: COSTV.ms, full: COSTV.full, E: COSTV.E, nP: COSTV.nP, nC: COSTV.nC, baseP: COSTV.baseP, baseC: COSTV.baseC, baseE: COSTV.baseE, players: COSTV.players, drew: COSTV.drew, free: COSTV.free, outs: COSTV.outs },
      pool: pool.length, fades: TG.fades.length, rows: C.all.length, med: C.med, x: [v3(g(r1.id)), v3(g(r2.id)), v3(g(r3.id)), v3(g(r4.id)), v3(g(r5.id)), v3(g(r6.id))], c1, c2, c3, c4, c5, c6, c0, lean, w, cols,
      sorts: { fD: inSet(fD), fU: inSet(fU), cD: inSet(cD), wOK: (a => a.every((w, i) => !i || w == null || (a[i - 1] != null && a[i - 1] >= w)))(mD.map(id => TAGROW[id].worth)), wUp: (a => a.every((w, i) => !i || w == null || (a[i - 1] != null && a[i - 1] <= w)))(mU.map(id => TAGROW[id].worth)), blanksLast: lastBlank(fD) && lastBlank(fU), natTop, ids: [r1.id, r2.id, r4.id, r5.id] },
      ticked, costed: costed.length, nonNeg: costed.every(x => x.pc >= 0 && x.cc >= 0 && (x.fcst == null || x.fcst >= 0)), outsN: outs.length, lowFadeZero: lows.every(x => x.fcst === 0), someFade: outs.some(x => x.fcst > 0), fadeRowsBlank: C2.all.filter(x => x.tag === "fade").every(x => x.pc === null),
      projSame: pool.map(r => proj(r)).join() === pj0, firstDefault: COSTV.rows[firstDefault].share === maxShare, byHold: COSTV.rows[byHold].p === maxHold, was, now1, faded, unfaded, meta: $("costMeta").textContent, natTip,
      heads: [...document.querySelectorAll("#tagCostTbl th")].map(t => t.textContent.replace(/ [\u25be\u25b4]/, "")), marks: document.querySelectorAll("#tagCostTbl [data-risk]").length,
      table: live.filter(x => x.pc != null).sort((a, b) => b.share - a.share).slice(0, 40).map(x => [x.name, Math.round(100 * x.share), x.pc, x.cc, x.fcst, x.thin ? 1 : 0]) };
  }, FULL);
  const nearV = (a, b) => a != null && Math.abs(a - b) < 1e-9, I = V.sorts.ids;
  check("cost: the view is there before the bank with a COST button and an unticked \"with costs\" box; a row for every pool player and every fade; no share, no cost list and no view until it is run and a sheet is loaded",
        V.before.shown && V.before.btn && V.before.box && /Not run yet/.test(V.before.meta) && V.before.rows === V.pool + V.fades && V.before.noCost && V.before.noView && !V.before.tbl, JSON.stringify(V.before));
  check("cost, quick (the default): the free draw alone (" + (FULL ? 1000 : 300) + " lineups, nothing forced): every pool player's natural share (8 a lineup), no costs, no cost list, nothing banked",
        V.Q.full === false && V.Q.drew === V.Q.free && V.Q.free > 0 && V.Q.shares && V.Q.noCosts && !V.Q.tbl && Math.abs(V.Q.sum - 8) < 0.05 && V.Q.E === 50 && V.Q.baseE > 0 && V.n0 === 0 && /lineups drawn in/.test(V.Q.meta) && !/with costs/.test(V.Q.meta), JSON.stringify(V.Q));
  check("view: the Tags columns are You, Own, Nat, Worth, Floor, Ceil (Own beside Nat; Mins, the minutes delta, the Nets and the marks are gone)", V.cols === "jon,own,nat,worth,vflr,vcel" && V.marks === 0, V.cols);
  check("view: the medians are over the pool players with 15+ Gajewski minutes, minutes of his own and a range (3 here, from Gajewski's minutes: raw floors 2, 6, 3 and raw ceilings 6, 2.5, 15 -> 3 and 6)", V.med && V.med.n === 3 && nearV(V.med.flr, 3) && nearV(V.med.cel, 6), JSON.stringify(V.med));
  check("view: Mins = (his minutes - Gajewski's) x Gajewski's rate; Floor = the median raw floor - his; Ceil = his raw ceiling - the median (30 / 28 at 1.00, 26-34: +2, +1, 0; 25 / 26 at 0.50, floor 14, high 31: -0.5, -3, -3.5; 20 / 20 at 1.50, 18-30: 0, 0, +9)",
        nearV(V.x[0][0], 2) && nearV(V.x[0][1], 1) && nearV(V.x[0][2], 0) && nearV(V.x[1][0], -0.5) && nearV(V.x[1][1], -3) && nearV(V.x[1][2], -3.5) && nearV(V.x[3][0], 0) && nearV(V.x[3][1], 0) && nearV(V.x[3][2], 9), JSON.stringify(V.x));
  check("worth: the best 50 lineups fill 400 seats; the search agrees with the page's solver (one lineup each way for four players, five each way for the top one); green above 0, red under, deeper to 5",
        V.w.n >= 40 && V.w.seats === 400 && V.w.wd.every(d => Math.abs(d) < 0.051) && Math.abs(V.w.d5) < 0.051 && V.w.look === "tgp3,tgp1,tg0,tgn1,tgn3,tgn5", JSON.stringify(V.w));
  check("view: Floor and Ceil carry his lean and his tail (28 / he 24, 18-30: -4, 10 at risk, 2 of upside); a Low above or a High under his minutes counts as his minutes (4 at risk, -4 of upside)",
        JSON.stringify(V.lean) === "[[-4,10,2],[-4,4,-4]]", JSON.stringify(V.lean));
  check("view: a player under 15 Gajewski minutes gets his numbers against the medians (12 / 10 at 1.00, 2-13: +2, -5, -3); no Gajewski minutes or no sheet row: blank; his own minutes at 0: no Floor or Ceil",
        nearV(V.x[4][0], 2) && nearV(V.x[4][1], -5) && nearV(V.x[4][2], -3) && V.x[2].every(v => v === null) && nearV(V.x[5][0], -20) && V.x[5][1] === null && V.x[5][2] === null && V.c3.slice(2).every(c => c.t === "") && V.c0.slice(2).every(c => c.t === "") && V.c6[2].t === "" && V.c6[3].t === "",
        JSON.stringify([V.x[4], V.x[2], V.x[5], V.c3, V.c0, V.c6]));
  check("view: whole numbers with a gradient class by size (+1 -> tgp1, 0 -> tg0 and no colour, -4 (from -3.5: halves round away from 0) -> tgn4, +9 -> the darkest tgp5, -5 -> tgn5); Nat is a share",
        V.c1[2].t === "+1" && / tgp1/.test(V.c1[2].c) && V.c1[3].t === "0" && / tg0/.test(V.c1[3].c) && V.c2[2].t === "\u22123" && / tgn3/.test(V.c2[2].c) && V.c2[3].t === "\u22124" && / tgn4/.test(V.c2[3].c) && V.c4[3].t === "+9" && / tgp5/.test(V.c4[3].c) &&
        V.c5[2].t === "\u22125" && / tgn5/.test(V.c5[2].c) && /%$/.test(V.c1[0].t), JSON.stringify([V.c1, V.c2, V.c4, V.c5]));
  check("view: the hover gives the parts (Floor: his Low, the points at risk, tonight's typical; Ceil likewise)",
        /Your Low 26 \(you have him at 30\) against Gajewski's 28 minutes: 2\.0 points at risk .*typical player has 3\.0 at risk \(3 players\): \+1\.0/.test(V.c1[2].tip) &&
        /Your High 31 \(you have him at 25\) against Gajewski's 26 minutes: 2\.5 points of upside .*typical player has 6\.0 of upside \(3 players\): \u22123\.5/.test(V.c2[3].tip) && /No saved sheet row/.test(V.c0[2].tip), JSON.stringify([V.c1[1].tip, V.c1[2].tip, V.c2[3].tip, V.c0[1].tip]));
  check("view: each column sorts by its signed value (Floor down: +1, 0, -3, -5 and the reverse up; Ceil down: +9 first; Worth by its signed points), a blank last either way; Nat by share",
        V.sorts.fD.join() === [I[0], I[2], I[1], I[3]].join() && V.sorts.fU.join() === [I[3], I[1], I[2], I[0]].join() && V.sorts.cD[0] === I[2] && V.sorts.wOK && V.sorts.wUp && V.sorts.blanksLast && V.sorts.natTop, JSON.stringify(V.sorts));
  check("cost, \"with costs\" ticked (remembered): the forced draws too: hold, core and skip costs all 0 or more (a player under 10% of the free draw skips at 0, a popular one can cost more); nothing is banked and a fade's row is blank",
        V.ticked && V.V.full === true && V.costed >= 0.8 * V.pool && V.nonNeg && V.lowFadeZero && V.someFade && V.V.outs === V.outsN && V.V.drew > V.V.free && V.V.E === 50 && V.V.nP === 5 && V.V.nC === 30 && V.n1 === 0 && V.fadeRowsBlank && /with costs/.test(V.meta),
        JSON.stringify([V.ticked, V.costed, V.pool, V.nonNeg, V.lowFadeZero, V.someFade, V.V, V.outsN, V.n1, V.meta]));
  check("cost list (only with costs): Player, Team, Sal, Own, Natural, Hold, Core, Skip, Tag; sorted by natural share by default, a header click sorts by it; the row's C and F buttons tag him; Nat's hover gives the three costs; no projection moves",
        V.heads.join("|") === "Player|Team|Sal|Own|Natural|Hold|Core|Skip|Tag" && V.firstDefault && V.byHold && JSON.stringify(V.was) === "[false,false]" && JSON.stringify(V.now1) === "[true,false]" && JSON.stringify(V.faded) === "[true,false]" && V.unfaded &&
        /To hold him at 10% costs [\d.]+ points a lineup, at 60% .*; going without him costs/.test(V.natTip) && V.projSame, JSON.stringify([V.heads, V.firstDefault, V.byHold, V.was, V.now1, V.faded, V.unfaded, V.natTip, V.projSame]));
  console.log("cost run, quick: " + V.Q.free + " free lineups, " + V.Q.ms + " ms; with costs: " + V.V.players + " players, " + V.V.drew + " lineups (" + V.V.free + " free, " + (FULL ? 100 : 30) + " forced in a player, " + V.V.outs + " forced-out draws), " + Math.round(V.V.ms / 1000) + " s; E " + V.V.E);
  if (FULL) console.log("COSTVIEW [name, natural %, hold cost, core cost, skip cost, thin] " + JSON.stringify(V.table));
  await pg.evaluate(TSEED => { let a = +TSEED; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }, TSEED);      // the build on its own seed, whatever the cost runs drew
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
      keptCore: TG.cores.map(id => [nm(id), Math.round(1000 * (kc[id] || 0) / K) / 10]), keptPiece: TG.pieces.map(id => [nm(id), Math.round(1000 * (kc[id] || 0) / K) / 10, 100 * tagTargets().min[id]]),
      keptMaxNon: Math.max(...non.map(id => (kc[id] || 0) / K)), keptMaxNonWho: non.filter(id => (kc[id] || 0) > Math.floor(0.4 * K + 1e-9)).map(nm), keptFade: TG.fades.filter(id => kc[id]).length,
      entCore: TG.cores.map(id => [nm(id), Math.round(1000 * (ent[id] || 0) / N) / 10]), entPiece: TG.pieces.map(id => [nm(id), Math.round(1000 * (ent[id] || 0) / N) / 10, 100 * tagTargets().min[id]]),
      entMaxNon: Math.max(...non.map(id => (ent[id] || 0) / N)), entMaxWho: nm(non.slice().sort((a, b) => (ent[b] || 0) - (ent[a] || 0))[0]), entFade: TG.fades.filter(id => ent[id]).length,
      msg: String(msg).slice(-900), line: $("tagLine").textContent, misses: [...document.querySelectorAll('#tagLine [data-miss="1"]')].length, over: (document.querySelector("#tagLine [data-tag-over]") || {}).dataset,
      alist: LAST_ALIST && { loosened: LAST_ALIST.loosened, short: LAST_ALIST.short }, docTags: doc.tags, seats: Object.keys(PF).map(c => PF[c].length),
      costRows: tagCost().all.filter(x => x.tag === "core" || x.tag === "piece").map(x => [x.name, x.tag, Math.round(100 * (x.share || 0)), x.pc, x.cc]), price: $("tagPrice") ? [$("tagPrice").textContent, $("tagPrice").dataset.cost] : null };
  }, FULL);
  // the cut: every piece at his 10% of the kept; a core is lifted toward 45% of the kept (the fill's supply) and the cap pressed toward 40%; with this
  // many tags on the fixture two cores and a capped player stop short of it, and the cut's record names exactly those (the fill below still holds every band)
  const pOK = F.keptPiece.every(x => x[1] >= x[2] - 0.01 && x[1] <= 40.01), cLift = F.keptCore.every(x => x[1] >= 30);
  const trueShort = F.keptCore.filter(x => x[1] < 45 - 0.01).length + (F.keptMaxNonWho || []).length;
  check("cut: every piece in his 10 or 20 to 40% of the kept, no fade kept, every core lifted to 30%+ of the kept", pOK && cLift && F.keptFade === 0 && F.rec && F.rec.tags, JSON.stringify([F.K, F.rec, F.keptCore, F.keptPiece, F.keptMaxNon]));
  check("cut: its record names exactly the targets it could not reach (a core under 45% of the kept, a player still over the 40% cap)", F.rec && F.rec.short.length === trueShort, JSON.stringify([F.rec, trueShort, F.keptCore, F.keptMaxNonWho]));
  // the fill: the cap is never passed and no fade is entered; the bands are met, bar at most one tagged player a single lineup short (with 17 tags on a
  // 260-lineup kept pool the hardest piece can end one spread lineup under: the page flags him, and the count of flags equals the count of real misses)
  const one = 100 / F.N, missC = F.entCore.filter(x => x[1] < 60 - 0.01), missP = F.entPiece.filter(x => x[1] < x[2] - 0.01 || x[1] > 40.01), miss = missC.concat(missP);
  const near = missC.every(x => x[1] >= 60 - 2 * one - 0.01) && missP.every(x => x[1] >= x[2] - one - 0.01 && x[1] <= 40.01);
  check("fill: every other player at most 40% of the entries, no fade entered", F.entMaxNon <= 0.4 + 1e-9 && F.entFade === 0, JSON.stringify([F.N, F.entMaxNon, F.entMaxWho]));
  check("fill: cores in 60%+ and pieces in their 10 or 20 to 40% of the entries (at most one tagged player short, by a lineup)", miss.length <= 1 && near, JSON.stringify([F.N, F.seats, F.entCore, F.entPiece, F.alist, F.msg]));
  check("after the fill: the tag line lists what each tagged player got against his band and flags exactly the misses; the cap is shown held", /across tonight's/.test(F.line) && F.misses === miss.length && F.over && F.over.tagOver === "0", JSON.stringify([F.line, F.misses, miss, F.over]));
  check("after the fill: one line says what the tags cost a lineup against the Cost run's best free lineups", F.price && /your tags cost -?[\d.]+ points a lineup/.test(F.price[0]) && isFinite(+F.price[1]), JSON.stringify(F.price));
  check("the saved build records the tags (ids and shares only), and for grading each tagged player's Nat, when the Cost run was made and when the sheet was saved", F.docTags && F.docTags.version === "cbb-2026-12-26-tags-worth" && F.docTags.cores.length === NC && F.docTags.pieces.length === NP && F.docTags.fades.length >= NF && F.docTags.got && F.docTags.cut && F.docTags.bands.cap === 0.4 &&
        F.docTags.nat && F.docTags.cores.concat(F.docTags.pieces).every(id => F.docTags.nat[id] >= 0 && F.docTags.nat[id] <= 1) && !!F.docTags.cost_at && F.docTags.cost_base > 0 && F.docTags.sheet_saved_at === "2026-12-24T00:00:00.000Z" &&
        !/gj_|"low"|"high"|"ppm"|"floor"/.test(JSON.stringify(F.docTags)), JSON.stringify(F.docTags).slice(0, 900));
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
