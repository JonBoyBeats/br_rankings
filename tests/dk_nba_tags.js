// NBA on Process: Tags (2026-12-27, Jon: "port our full Cbb process over ... make sure news swaps and position swaps work same for both sports";
// versions.csv nba-2026-12-27-tags). dk.html?sport=nba on the NBA guard's slate with a MADE-UP ETR file: the tags are college's (TAGS), COST gives Nat
// and Worth on NBA's seats, the bank / cut / fill hold the bands, the News swap runs college's rules on ETR's file, the Position swap deals cards.
//   node tests/dk_nba_tags.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "nba_guard_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 1200))); }
(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "nbatags-")), { viewport: { width: 1440, height: 1000 }, timezoneId: "UTC" });
  await ctx.addInitScript(() => { let a = 20261227; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; });
  const pg = await ctx.newPage(), errors = [];
  await pg.clock.setFixedTime(new Date("2026-12-10T22:00:00Z")); pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/^https?:/, r => /dk_nba_latest/.test(r.request().url()) ? r.fulfill({ path: path.join(FIX, "dk_nba_slate.json"), contentType: "application/json" }) : r.fulfill({ status: 404, body: "" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html") + "?sport=nba");
  await pg.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0, null, { timeout: 60000 });
  const before = await pg.evaluate(() => ({ tags: tagsOn(), hidden: $("nbaParBox").hidden }));
  check("a slate before the NBA process's start: no tags", !before.tags && before.hidden, JSON.stringify(before));
  await pg.evaluate(() => {
    NBA_FIELD.n = 100; NBA_FIELD.pool = 150; NBA_PAR.from = "2026-12-01"; nbaParPaint(); window.T = { fp: {} };
    rows.forEach((r, i) => { T.fp[r.id] = Math.max(0, Math.round(100 * (r.dk_avg || 0) * (1 + 0.2 * Math.sin(i))) / 100); });
    T.csv = m => ["Player,DKName,Team,DKSlateID,FPTS,ProjOwn,Ceiling,Scenario"].concat(rows.map(r => { const f = m && m[r.id] != null ? m[r.id] : T.fp[r.id]; return [r.name, r.name, r.team, r.id, f.toFixed(2), Math.min(60, T.fp[r.id] * T.fp[r.id] / 40).toFixed(1), (f * 1.35).toFixed(2), "Default"].join(","); })).join("\n") + "\n";
    etrIngest(T.csv(), "v1.csv");
  });
  const fieldUp = () => pg.waitForFunction(() => { const F = fieldDoc.slates[String(slate.draft_group_id)]; return F && F.field && F.field.length; }, null, { timeout: 120000 });
  await fieldUp();
  const A = await pg.evaluate(async () => {
    TAGS.costFree = 100; const pj = {}; rows.forEach(r => { pj[r.id] = r.status === "Out" ? 0 : proj(r) || 0; });
    await costRun(); view.pool = "in"; renderPlayers();
    const all = Object.keys(COSTV.rows).map(id => Object.assign({ id }, COSTV.rows[id])).filter(x => x.w != null).sort((a, b) => b.w - a.w);
    const N0 = TAGS.worthN; TAGS.worthN = 1; const W = await tagWorth(drawRules(), pj); TAGS.worthN = N0;
    const one = async c => { const L = (await DKSim.solve(Object.assign(ctx(), { progress: () => tick() }), Object.assign({}, drawRules(), { projSigma: undefined, z: undefined, levW: 0, rand: 0, noCaps: true, n: 1, conds: drawRules().conds.concat(c) }))).lineups[0]; return L.ids.reduce((t, i) => t + pj[i], 0); };
    const d = []; for (const x of [all[0], all[6], all[20]]) d.push(W[x.id].w - (await one([{ type: "min", ids: [x.id], n: 1 }]) - await one([{ type: "none", ids: [x.id] }])));
    // tags through the buttons
    const T3 = window.T, held = all.map(x => x.id), hit = (id, s) => document.querySelector('#players .row[data-id="' + id + '"] ' + s).click(); view.pool = "all"; renderPlayers();
    T3.c = held.slice(0, 2); T3.p = [held.find(id => own(byId(id)) >= 10 && held.indexOf(id) > 5), held.slice().reverse().find(id => own(byId(id)) < 9 && pj[id] > 12)]; T3.f = [held[3]];
    hit(T3.c[0], ".cbc"); hit(T3.c[1], ".cbp"); hit(T3.c[1], ".cbc"); T3.p.forEach(id => hit(id, ".cbp")); hit(T3.f[0], ".cbc"); hit(T3.f[0], ".excl");
    const TT = tagTargets();
    return { proc: $("nbaPar").value, cols: minSrcCols().map(c => c[1]).join(), heads: [...document.querySelectorAll("#players .head [data-sort]")].map(e => e.dataset.sort).join(), cells: document.querySelector("#players .row").children.length === document.querySelector("#players .head").children.length, nat: all.reduce((t, x) => t + x.share, 0), seats: Object.values(COSTV.rows).reduce((t, x) => t + (x.top || 0), 0), d, lean: $("leanLine").hidden, note: /minutes sheet|Gajewski/.test($("tagCost").textContent),
      cores: TT.cores.slice().sort().join() === T3.c.slice().sort().join(), mins: T3.p.map(id => TT.min[id]), fade: !!state.excl[T3.f[0]] && !starOn(T3.f[0]) && !usable(byId(T3.f[0])), max: rows.filter(usable).filter(r => !starOn(r.id)).every(r => TT.max[r.id] === 0.4) };
  });
  check("Process: Tags is the default; the list shows Own, the natural delta, Worth (no minutes delta: no sheet); the leans' line is gone", A.proc === "tags" && A.cols === "Own,Nat \u0394,Worth" && /salary,proj,value,own,natd,worth,bank,bdel,tnt,tdel/.test(A.heads) && A.cells && A.lean && !A.note, JSON.stringify(A));
  check("COST: eight players a free lineup; the best 50 lineups fill 400 seats; Worth agrees with the page's solver on NBA's seats", Math.abs(A.nat - 8) < 0.1 && A.seats === 400 && A.d.every(x => Math.abs(x) < 0.051), JSON.stringify(A));
  check("the C / P / F buttons: cores, a piece at 20% (10%+ owned) and one at 10%, a fade out of the pool (his core cleared), everyone else at most 40%", A.cores && A.mins[0] === 0.2 && A.mins[1] === 0.1 && A.fade && A.max, JSON.stringify(A));

  // bank, cut, fill
  await pg.evaluate(() => { document.querySelectorAll("#entriesBox input[data-cid]").forEach((i, k) => { if (k < 2) { i.value = 15; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); } }); });
  await pg.click('#stepBar button[data-step="bank"]');
  await pg.evaluate(() => { $("apBox").open = true; AP2.small = { base: 500, bust: 60, shock: 0 }; AP2.big = AP2.small; $("cutKeep").value = 150; $("cutNights").value = 150; });
  await pg.click("#apRun"); await pg.waitForFunction(() => !apRun.on && /Autopilot: /.test($("apStatus").textContent), null, { timeout: 240000, polling: 300 });
  const F = await pg.evaluate(async () => { await runCut(); await pickPortfolios(); const g = nbaLeanGot(), D = buildDoc(), n = g._n, eps = 1 / n + 1e-9, all = [].concat(...Object.values(PF)).map(bi => BANK.lineups[bi].ids.map(byId));
    return { n, c: T.c.map(id => g[id] || 0), p: T.p.map(id => g[id] || 0), f: g[T.f[0]] || 0, eps, over: rows.filter(r => !starOn(r.id) && (g[r.id] || 0) > 0.4 + 1e-9).map(r => [r.name, g[r.id]]), legal: all.every(L => DKSim.canSeat(L) && L.reduce((t, r) => t + r.salary, 0) <= 50000),
      doc: [D.tags && D.tags.cores.length, D.tags && D.tags.pieces.length, D.nba_process && D.nba_process.mode, D.leans === undefined] }; });
  check("the fill holds the bands over the entries: cores 60%+, pieces at their 20% / 10%, the fade in none, nobody else past 40% (a lineup's slack); every lineup legal", F.n === 30 && F.c.every(x => x >= 0.6 - F.eps) && F.p[0] >= 0.2 - F.eps && F.p[1] >= 0.1 - F.eps && F.f === 0 && !F.over.length && F.legal, JSON.stringify(F));
  check("the saved build records the tags and Process: Tags", F.doc.join() === "2,2,tags,true", JSON.stringify(F.doc));

  // the News swap: college's rules on ETR's file
  const N = await pg.evaluate(async () => {
    const by = {}; rows.forEach(r => { by[r.id] = r; }); const cs = slate.contests.slice(0, 2), cx = ctx(), seen = {}, ent = ["Entry ID,Contest Name,Contest ID,Entry Fee," + DKSim.SLOTS.join(",") + ",,Instructions"]; let k = 0;
    fieldDoc.slates[String(slate.draft_group_id)].field.forEach(L => { const key = L.slice().sort().join(","); if (k >= 20 || seen[key]) return; seen[key] = 1; const c = cs[k % 2]; ent.push([String(90000001 + k), '"' + c.name + '"', c.id, "$" + c.entry_fee].concat(DKSim.assign(cx, L).map(id => by[id].name + " (" + id + ")")).join(",") + ","); k++; });
    state.stars = {}; state.pieces = {}; state.excl = {}; $("swapAt").value = ""; $("swapOnly").value = ""; T.text = ent.join("\n") + "\n"; SWAP.ent = DKSwap.parseEntries(T.text); SWAP.entText = T.text; SWAP.stand = [];
    const cnt = {}; SWAP.ent.rows.forEach(r => r.ids.forEach(id => { cnt[id] = (cnt[id] || 0) + 1; })); const h = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]);
    const after = () => { const c = {}; SWAP.res.forEach(p => p.next.forEach(id => { c[id] = (c[id] || 0) + 1; })); return c; }, legal = () => SWAP.res.every(p => p.next.every((id, j) => DKSim.slotFits(DKSim.SLOTS[j], by[id])) && p.next.reduce((t, id) => t + by[id].salary, 0) <= 50000);
    state.stars[h[1]] = 1; const free = rows.filter(r => usable(r) && !cnt[r.id] && T.fp[r.id] > 15 && r.salary < 6000), P = free[0].id; state.pieces[P] = 1; newsBaseSave("test");
    const o = { n: k, tool: newsTag(P) + newsTag(h[1]), base: !!newsBase() }; $("nbaPar").value = "cf"; o.other = newsBase(); $("nbaPar").value = "tags";
    // a point's move is not news; a piece of yours jumps: never past 40%
    state.proj = {}; const r = byId(P), was = r.fp_dk; r.fp_dk = was + 1.5; o.small = newsChanged().list.length; r.fp_dk = 90; await swapNewsRun(); const a = after(); o.piece = a[P] || 0; o.legal1 = legal(); o.core = (a[h[1]] || 0) >= cnt[h[1]]; r.fp_dk = was;
    // an Out player you hold: replaced everywhere; a fade made after the baseline: out everywhere
    byId(h[0]).status = "Out"; state.excl[h[2]] = 1; const C = newsChanged(), msg = await swapNewsRun(), b = after(); o.out = [cnt[h[0]], b[h[0]] || 0, C.dropKind[h[0]]]; o.fade = [cnt[h[2]], b[h[2]] || 0]; o.legal2 = legal(); o.msg = msg; byId(h[0]).status = ""; delete state.excl[h[2]];
    showStep("swap"); swapToolsPaint(); o.etr = !!$("newsEtrLoad"); return o; });
  check("News swap: the tags are college's; a baseline from the other process is not read; a 1.5-point move in the file is not news", N.tool === "pc" && N.base && N.other === null && N.small === 0 && N.etr, JSON.stringify(N));
  check("News swap: a piece on a big rise comes in, never past 40% of the entries; a core never goes out; lineups legal", N.piece > 0 && N.piece <= 0.4 * N.n && N.core && N.legal1, JSON.stringify(N));
  check("News swap: an Out player you hold is replaced everywhere, a fade made after the baseline leaves every lineup", N.out[0] > 0 && N.out[1] === 0 && N.out[2] === "out" && N.fade[0] > 0 && N.fade[1] === 0 && N.legal2 && /an Out player replaced/.test(N.msg), JSON.stringify(N));

  // the Position swap: cards, on made-up standings; a big field is kept to its contenders and a sample
  const P = await pg.evaluate(async () => {
    const by = {}; rows.forEach(r => { by[r.id] = r; }); state.stars = {}; state.pieces = {}; const F = fieldDoc.slates[String(slate.draft_group_id)].field, cx = ctx(), c = slate.contests[0], own1 = SWAP.ent.rows.filter(r => r.contestId === String(c.id));
    $("swapAt").value = "2026-12-11T03:10"; const at = swapNow(), st = id => Date.parse(by[id].game_start) < at, L = ["Rank,EntryId,EntryName,TimeRemaining,Points,Lineup"]; let k = 0;
    const line = (eid, ids) => L.push([++k, eid, "x", 100, (100 - k / 10).toFixed(2), '"' + ids.map((id, j) => DKSim.SLOTS[j] + " " + (st(id) ? by[id].name : "LOCKED")).join(" ") + '"'].join(","));
    own1.forEach(r => line(r.entryId, r.ids)); for (let i = 0; i < 260; i++) line(String(80000000 + i), DKSim.assign(cx, F[i % F.length]));
    SWAP.stand = [{ name: "contest-standings-" + c.id + ".csv", text: L.join("\n") }]; const f = $("swapField"); f.value = "stand"; f.dispatchEvent(new Event("change")); if (!(c.payouts || []).length) c.payouts = [[1, 1, 100], [2, 40, 5]];
    SWAP_CARD.nights = 200; $("swapNights").value = 200; const g0 = SWAP_CARD.min; SWAP_CARD.min = 0.01;
    const orig = DKSwap.cards, seen = []; DKSwap.cards = o => { const K = orig(o); seen.push([K.N, K.T, K.lines.top, K.entries.map(e => K.stats(e.entryId, e.ids).cash)]); return K; };
    const m1 = await swapRun("pos"), C1 = SWAP.cards || [], ok = C1.every(d => !d.next || d.next.every((id, j) => DKSim.slotFits(DKSim.SLOTS[j], by[id]) && (!st(id) || d.ids[j] === id)) && d.next.reduce((t, id) => t + by[id].salary, 0) <= 50000);
    SWAP_CARD.strata = { over: 100, top: 90, rest: 85 }; const m2 = await swapRun("pos"); DKSwap.cards = orig; SWAP_CARD.min = g0;
    $("nbaPar").value = "cf"; const lean = swapLeans(); $("nbaPar").value = "tags";
    return { m1, m2, n: C1.length, sw: C1.filter(d => d.next).length, ok, seen, lean, html: !!document.querySelector(".pcard, .pcs, #swapNoCards") };
  });
  check("Position swap: cards on NBA (not the verdict table), every proposed swap legal on NBA's slots, started players where they are (" + P.sw + " of " + P.n + " cards with a swap)", P.n > 0 && P.sw > 0 && P.ok && P.html && /shot at the top 10/.test(P.m1), JSON.stringify(P));
  check("a big contest sampled: the same field size and places, the cash chances near the full field's; Lean / Core keeps its own tools", P.seen.length === 2 && P.seen[0][0] === P.seen[1][0] && P.seen[0][1] === P.seen[1][1] && P.seen[0][3].every((x, i) => Math.abs(x - P.seen[1][3][i]) < 0.12) && P.lean, JSON.stringify(P.seen));
  check("no page errors", !errors.length, errors.join(" | "));
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f)); console.log(passes.length + " passed, " + fails.length + " failed");
  await ctx.close(); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.log("FAIL " + e.stack); process.exit(1); });
