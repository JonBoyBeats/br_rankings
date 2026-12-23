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
    for (let i = 0; i < 3; i++) { btn().click(); seq.push([btn().textContent, btn().dataset.tag, starOn(r0.id), pieceOn(r0.id)]); }
    state.excl[r0.id] = 1; btn().click(); const clearsFade = !state.excl[r0.id] && starOn(r0.id); btn().click(); btn().click();
    $("cbbProc").value = "cores"; GJ_MODE.from = from0[0]; ALIST.from = from0[1]; renderPlayers();
    return { off, gjOnly, on, rules, types, seq, clearsFade, clean: !starOn(r0.id) && !pieceOn(r0.id) };
  });
  check("off by default: Cores only, no targets, the tag line and the cost table hidden", G.off.on === false && G.off.T === null && G.off.sel === "cores" && G.off.line && G.off.cost, JSON.stringify(G.off));
  check("the Proj arrows step by half a point", G.off.step === "0.5", G.off.step);
  check("the gate: Gajewski mode + the A-list fill + Process: Tags; not on Source rules or the per-type fill", G.gjOnly === false && G.on === true && G.rules === false && G.types === false, JSON.stringify([G.gjOnly, G.on, G.rules, G.types]));
  check("the C button cycles off -> C (core) -> P (piece) -> off, and a tag clears a fade", JSON.stringify(G.seq) === JSON.stringify([["C", "core", true, false], ["P", "piece", false, true], ["C", "", false, false]]) && G.clearsFade && G.clean, JSON.stringify(G));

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
    return { a: [cA("A"), cA("B"), cA("R"), cA("Z")], s: [cS("A"), cS("B"), cS("R"), cS("Z")], seats: p.seats, sp: spread.length, relax: p.expoLoosened, lens: p.into.map(L => L.length),
             maxS: Math.max(...Object.keys(cnt).filter(id => id !== "A" && id !== "B").map(id => cnt[id])),
             sameOff: JSON.stringify(alistPlan(C, sizes, base).into) === JSON.stringify(alistPlan(C, sizes, Object.assign({ hard: false, maxFloor: false }, base)).into) };
  });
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
  // ---- COST: its own button, before the bank; every pool player; the sheet's edge; nothing banked ----
  const V = await pg.evaluate(async FULL => {
    if (!FULL) { TAGS.costFree = 300; TAGS.costPer = 30; }
    const pool = rows.filter(usable), r1 = pool[3], r2 = pool[4], pj0 = pool.map(r => proj(r)).join(), before = { shown: !$("tagCost").hidden, btn: !!$("costRun"), meta: $("costMeta").textContent, rows: tagCost().all.length, noCost: tagCost().all.every(x => x.cost === null) };
    const noSheet = tagCost().all.every(x => x.edge === null && x.up === null && x.down === null), n0 = BANK.lineups.length;
    $("costRun").click(); await new Promise(res => { const t = setInterval(() => { if (!TAGVIEW.running && COSTV) { clearInterval(t); res(); } }, 200); });
    SHEET.doc = { players: { [r1.id]: { min: 30, gj_min: 28, gj_fp: 28, low: 20, high: 34 }, [r2.id]: { min: 25, gj_min: 26, gj_fp: 13, floor: 21 } } }; tagCostPaint();
    const C = tagCost(), x1 = C.all.find(x => x.id === r1.id), x2 = C.all.find(x => x.id === r2.id), live = C.all.filter(x => x.tag !== "fade");
    const th = k => document.querySelector('#tagCostTbl th[data-tsort="' + k + '"]'), first = () => document.querySelector("#tagCostTbl tr[data-cost-row]").dataset.costRow;
    const firstCost = C.all.find(x => x.id === first()).cost; th("edge").click(); const byEdge = first(); th("cost").click(); const dear = first();
    const costs = live.map(x => x.cost).filter(v => v != null);
    const cyc = document.querySelector('#tagCostTbl button[data-tcyc="' + r1.id + '"]'); const was = [starOn(r1.id), pieceOn(r1.id)]; cyc.click(); const now1 = [starOn(r1.id), pieceOn(r1.id)];
    state.stars = {}; state.pieces = {}; TG.cores.forEach(id => { state.stars[id] = 1; }); TG.pieces.forEach(id => { state.pieces[id] = 1; }); renderPlayers();
    th("cost").click();
    return { before, noSheet, n0, n1: BANK.lineups.length, V: { ms: COSTV.ms, base: COSTV.base, N: COSTV.N, players: COSTV.players, drew: COSTV.drew, free: COSTV.free }, pool: pool.length, fades: TG.fades.length, rows: C.all.length,
             withCost: costs.length, min: Math.min(...costs), max: Math.max(...costs), zeros: costs.filter(v => v === 0).length, firstCost, freeOK: live.every(x => x.free != null && x.free >= 0 && x.free <= 1), fadeNoCost: C.all.filter(x => x.tag === "fade").every(x => x.cost === null),
             x1: [x1.edge, x1.up, x1.down], x2: [x2.edge, x2.up, x2.down], projSame: pool.map(r => proj(r)).join() === pj0, byEdge: byEdge === r1.id, dear: C.all.find(x => x.id === dear).cost, was, now1, meta: $("costMeta").textContent,
             table: live.slice().sort((a, b) => a.cost - b.cost).map(x => [x.name, x.tag, x.cost, Math.round(100 * x.free)]) };
  }, FULL);
  check("cost: the view is there before the bank with a COST button and a row for every pool player and every fade, no cost until it is run", V.before.shown && V.before.btn && /Not run yet/.test(V.before.meta) && V.before.rows === V.pool + V.fades && V.before.noCost, JSON.stringify(V.before));
  check("cost: one run gives every pool player a lineup can hold a cost of 0 or more lineup points (about 0 for the players the best lineups hold; the cheapest listed first) and his share of the free draw; a fade has none; nothing is banked",
        V.withCost >= 0.85 * V.pool && V.min >= 0 && V.min < 0.5 && V.max > 3 && V.freeOK && V.fadeNoCost && V.n0 === 0 && V.n1 === 0 && V.firstCost === V.min && /players, .* lineups drawn in/.test(V.meta), JSON.stringify([V.withCost, V.pool, V.min, V.max, V.zeros, V.n0, V.n1, V.firstCost, V.meta]));
  check("cost: the minutes edge from the saved sheet ((hand - GJ minutes) x GJ points a minute; high and low the same way; floor stands in for low; a missing high is blank), none without a sheet, and no projection moves",
        V.noSheet && JSON.stringify(V.x1) === JSON.stringify([2, 6, 10]) && Math.abs(V.x2[0] + 0.5) < 1e-9 && V.x2[1] === null && Math.abs(V.x2[2] - 2) < 1e-9 && V.projSame, JSON.stringify([V.noSheet, V.x1, V.x2, V.projSame]));
  check("cost: a header click sorts (the best edge first, the dearest player first) and the row's C button tags him", V.byEdge && V.dear === V.max && JSON.stringify(V.was) === "[false,false]" && JSON.stringify(V.now1) === "[true,false]", JSON.stringify([V.byEdge, V.dear, V.max, V.was, V.now1]));
  console.log("cost run: " + V.V.players + " players, " + V.V.drew + " lineups (" + V.V.free + " free + " + (FULL ? 100 : 30) + " a player), " + Math.round(V.V.ms / 1000) + " s; best " + V.V.N + " average " + V.V.base.toFixed(1));
  if (FULL) console.log("COSTVIEW " + JSON.stringify(V.table));
  await pg.click('#stepBar button[data-step="bank"]'); await pg.evaluate(FULL => { $("apBox").open = true; if (!FULL) { AP2.small = { base: 1000, bust: 150, shock: 150 }; AP2.big = { base: 1000, bust: 150, shock: 150 }; $("cutKeep").value = 260; } }, FULL);      // the keep is a fifth of the bank, as 2,000 of 10,000 is
  const t0 = Date.now();
  await pg.click("#apRun");
  await pg.waitForFunction(() => !apRun.on && /Autopilot: /.test($("apStatus").textContent), null, { timeout: 3000000, polling: 1000 });
  const bankMs = Date.now() - t0;
  const B = await pg.evaluate(async () => {
    const T = tagTargets(), n = BANK.lineups.length, cnt = {}; BANK.lineups.forEach(L => L.ids.forEach(id => { cnt[id] = (cnt[id] || 0) + 1; }));
    return { n, share: Object.fromEntries(T.list.map(x => [x.id, [x.kind, Math.round(1000 * (cnt[x.id] || 0) / n) / 10]])), fadeIn: TG.fades.filter(id => cnt[id]).length, bankCol: tagCost().all.filter(x => x.bank != null).length };
  });
  check("bank: every tagged player has lineups (supply), no fade is banked, the view shows each player's bank share", Object.values(B.share).every(v => v[1] > 0) && B.fadeIn === 0 && B.bankCol > 0, JSON.stringify(B.share));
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
      costRows: tagCost().all.filter(x => x.tag === "core" || x.tag === "piece").map(x => [x.name, x.tag, x.cost, x.free, x.bank, x.kept, x.got]) };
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
  check("the saved build records the tags (ids and shares only)", F.docTags && F.docTags.version === "cbb-2026-12-23-tags" && F.docTags.cores.length === NC && F.docTags.pieces.length === NP && F.docTags.fades.length >= NF && F.docTags.got && F.docTags.cut && F.docTags.bands.cap === 0.4, JSON.stringify(F.docTags).slice(0, 600));
  // ---- off again: the cut's repair and the fill are the 12-22 ones ----
  const O = await pg.evaluate(async () => {
    $("cbbProc").value = "cores"; renderPlayers(); renderBank(); const lc = nbaLeanCut(CUT.keep);
    return { on: tagsOn(), T: tagTargets(), tags: !!(lc.rec && lc.rec.tags), same: lc.keep === CUT.keep, hidden: [$("tagLine").hidden, $("tagCost").hidden] };
  });
  check("Process: Cores only again: no tag targets, the cut's repair is not the tags' one, the tag line and the cost table hidden", O.on === false && O.T === null && !O.tags && O.hidden[0] && O.hidden[1], JSON.stringify(O));
  check("no page errors", !errors.length, JSON.stringify(errors));
  if (FULL) console.log("COST " + JSON.stringify({ rows: F.costRows, short: F.rec && F.rec.short, cutMs: F.cutMs, tagCutMs: F.tagMs, alist: F.alist, msg: F.msg }));
  console.log("bank " + Math.round(bankMs / 1000) + " s, " + B.n + " lineups; kept " + F.K + " (" + (F.rec ? F.rec.swapped : 0) + " seated by the tags); entries " + F.N);
  console.log("kept: core " + JSON.stringify(F.keptCore) + " piece " + JSON.stringify(F.keptPiece) + " max non-core " + Math.round(1000 * F.keptMaxNon) / 10);
  console.log("entered: core " + JSON.stringify(F.entCore) + " piece " + JSON.stringify(F.entPiece) + " max non-core " + Math.round(1000 * F.entMaxNon) / 10 + " (" + F.entMaxWho + ")");
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(`${passes.length} passed, ${fails.length} failed`);
  await ctx.close();
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
