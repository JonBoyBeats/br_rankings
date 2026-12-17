// The fill shadows (2026-12-03, battle-royale-research cutfill_prereg amendment 2; logging and grading only, nothing
// played changes). For one saved build, the real page (dk.html, headless) on the slate as it stood at lock: Load build,
// the operator's saved state, the build's pick caps and nights seed; then two fills from the build's kept pool, into
// scratch objects (the page's own portfolios untouched), and a third (amendment 5, 2026-12-04):
//   fill_prev       pickPortfolios(prev, undefined, { prev: true }): the fill as it was before 2026-11-28 (the
//                   flagships' joint top-1%, the mains' Max ROI) - what Save build stores as fill_prev
//   fill_shadow_bf  the page's fill with each top-half-random contest (flagship, main) taking its lineups best first by
//                   the cut's board value instead of in a random order, under the same caps and relax steps
//   fill_shadow_capsoff  the page's fill with each main contest's Max exposure and night cap removed (main contests only)
// Inputs (files python wrote): night.json { dg, morning, field, own_va, teams, news } (the mirror's files at lock) and
// the build. Output (stdout, JSON): { fill_prev: {cid: [bank idx]}, fill_shadow_bf: {...}, fill_shadow_capsoff: {...}, ids: {arm: {cid: [[ids]]}},
// msgs, errors, cut_shadow_board: the board-value re-cut of a cash-ranked build's cut, or null }. Bank indexes past
// the build's pool are chalk lineups a qualifier fill added; ids carry them.
//   node scripts/dk_fill_shadow.js <night.json> <build.json>
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.join(__dirname, "..");
const [nf, bf] = process.argv.slice(2);
const N = JSON.parse(fs.readFileSync(nf)), B = JSON.parse(fs.readFileSync(bf)), dg = String(B.draft_group);

async function routes(pg) {
  const json = (r, d) => d == null ? r.fulfill({ status: 404, body: "" }) : r.fulfill({ body: JSON.stringify(d), contentType: "application/json" });
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/dk_cbb_morning/, r => json(r, N.morning));
  await pg.route(/dk_cbb_field/, r => json(r, N.field));
  await pg.route(/dk_cbb_own_va/, r => json(r, N.own_va));
  await pg.route(/dk_cbb_teams/, r => json(r, N.teams));
  await pg.route(/cbb_news/, r => json(r, N.news));
  await pg.route(/gate\.json/, r => json(r, B.gate || null));
  await pg.route(/dk_cbb_writeups|own_watch\.json|field_fit\.json|lab\.json|bank_noise|triangulation|api\.github\.com|espn/, r => r.fulfill({ status: 404, body: "" }));
}

// NBA (2026-12-11, the owner's batch 2 item 2.4; logging only): night.json { sport: "nba", dg, slates (dk_nba_latest.json at
// lock), etr { name, text } }. dk.html?sport=nba with the build's saved state and ETR's file loaded (the page builds the
// same seeded NBA field from it), Load build, the build's pick settings, then two fills from its kept pool:
//   fill_shadow_valorder   the live NBA fill (sim value order; NBA never took CBB's projection order): the replay
//   fill_shadow_projorder  the same fill with fillProjLive() true: the mains best first by projection order (FILL_PROJ)
async function nba() {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "fillshadow-")), { viewport: { width: 1440, height: 1000 } });
  const op = B.operator || {};
  const st = { proj: op.proj || {}, lock: op.lock || {}, excl: op.excl || {}, cap: op.cap || {}, floor: op.floor || {}, outs: B.outs || {},
               ins: B.ins || {}, deepIn: op.deep_in || {}, stars: {}, rules: op.rules || [], lockFill: op.lock_fill || "draws", qplay: B.q_play || {} };
  await ctx.addInitScript(([dg, st, day]) => {
    let a = 20261203; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    if (!sessionStorage.getItem("fs:init")) {
      sessionStorage.setItem("fs:init", "1");
      localStorage.setItem("dkcbb:slatePick", JSON.stringify({ day: day, dg: dg }));
      localStorage.setItem("dkcbb:" + dg, JSON.stringify(st));
    }
  }, [dg, st, B.day]);
  const pg = await ctx.newPage(), errors = [];
  await pg.clock.setFixedTime(new Date(N.at));        // the page as it was just before the save (or lock): the slate still open
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/raw\.githubusercontent|api\.github\.com|espn|dk_cbb|cbb_news|gate\.json|own_watch|field_fit|lab\.json|bank_noise|nba_noise|noise\.json|triangulation|own_va/,
    r => r.fulfill({ status: 404, body: "" }));
  await pg.route(/dk_nba_latest/, r => r.fulfill({ body: JSON.stringify(N.slates), contentType: "application/json" }));   // after: the last route wins
  await pg.goto("file://" + path.join(ROOT, "dk.html") + "?sport=nba");
  await pg.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0 && document.querySelector("#players .row"), null, { timeout: 120000 });
  const pre = await pg.evaluate(([dg, etr]) => {
    if (String(slate.draft_group_id) !== dg) { $("slate").value = dg; pick(); }
    if (String(slate.draft_group_id) !== dg) return { err: "slate " + dg + " not in dk_nba_latest.json at lock" };
    const m = etrIngest(etr.text, etr.name);
    return m ? { err: "ETR: " + m } : {};
  }, [dg, N.etr]);
  let out = pre;
  if (!pre.err) {
    await pg.waitForFunction(() => { const F = fieldDoc.slates[String(slate.draft_group_id)]; return F && F.field && F.field.length; }, null, { timeout: 1800000 });
    out = await pg.evaluate(async B => {
      const lr = loadBuild(B);
      if (lr.err) return { err: lr.err };
      const pk = B.pick || {};
      if (pk.maxExpo != null) $("maxExpo").value = pk.maxExpo;
      if (pk.minUnique != null) $("minUnique").value = pk.minUnique;
      if (pk.maxCore != null) $("maxCore").value = pk.maxCore;
      $("maxUse").value = pk.maxUse != null ? pk.maxUse : 3;
      if ($("mainFill")) $("mainFill").value = pk.mainFill === "best" ? "best" : "random";
      if ($("flagFill")) $("flagFill").value = pk.flagFill === "best" ? "best" : "random";
      if (typeof SMALL_FILL !== "undefined" && pk.smallFill) SMALL_FILL.mode = pk.smallFill;      // code only since 2026-12-12
      const msgs = {}, res = {};
      { const vo = {}; msgs.fill_shadow_valorder = await pickPortfolios(vo); res.fill_shadow_valorder = vo; }
      const fpl = window.fillProjLive;
      window.fillProjLive = function () { return true; };
      try { const po = {}; msgs.fill_shadow_projorder = await pickPortfolios(po); res.fill_shadow_projorder = po; } finally { window.fillProjLive = fpl; }
      const ids = {}, prof = {}, contests = {};
      Object.keys(res).forEach(a => { ids[a] = {}; Object.keys(res[a]).forEach(cid => { ids[a][cid] = res[a][cid].map(bi => BANK.lineups[bi].ids.slice()); }); });
      Object.keys(entriesN()).forEach(cid => { const c = slate.contests.find(x => String(x.id) === cid); if (c) { prof[cid] = profileOf(c);
        contests[cid] = { name: c.name, size: c.size, fee: c.entry_fee, payouts: c.payouts, max_per_user: c.max_per_user, profile: prof[cid] }; } });
      const F = fieldDoc.slates[String(slate.draft_group_id)];
      return { fill_shadow_valorder: res.fill_shadow_valorder, fill_shadow_projorder: res.fill_shadow_projorder, ids, msgs, profiles: prof, contests,
               entries: entriesN(), bank: BANK.lineups.length, kept: CUT && CUT.keep ? CUT.keep.length : 0, field: { n: F.field.length, pool: F.field_pool.length } };
    }, B);
  }
  out.errors = errors;
  process.stdout.write(JSON.stringify(out));
  await ctx.close();
}

if (N.sport === "nba") nba().catch(e => { console.error(e); process.exit(1); });
else (async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "fillshadow-")), { viewport: { width: 1440, height: 1000 } });
  const op = B.operator || {};
  const st = { proj: op.proj || {}, lock: op.lock || {}, excl: op.excl || {}, cap: op.cap || {}, floor: op.floor || {}, outs: B.outs || {},
               ins: B.ins || {}, deepIn: op.deep_in || {}, stars: {}, rules: op.rules || [], lockFill: op.lock_fill || "draws", qplay: B.q_play || {} };
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  await ctx.addInitScript(([dg, st, today, src]) => {
    let a = 20261203; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    if (!sessionStorage.getItem("fs:init")) {
      sessionStorage.setItem("fs:init", "1");
      localStorage.setItem("dkcbb:slatePick", JSON.stringify({ day: today, dg: dg }));
      localStorage.setItem("dkcbb:" + dg, JSON.stringify(st));
      if (src && src.length) localStorage.setItem("dkcbb-src:" + dg, JSON.stringify(src.map(f => ({ name: f.name, text: f.text, at: "2000-01-01T00:00:00.000Z" }))));
    }
  }, [dg, st, today, N.sources || []]);
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await routes(pg);
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row", { timeout: 120000 });
  const out = await pg.evaluate(async ([B, dg]) => {
    if (String(slate.draft_group_id) !== dg) { $("slate").value = dg; pick(); }
    if (String(slate.draft_group_id) !== dg) return { err: "slate " + dg + " not in the morning file at lock" };
    const lr = loadBuild(B);
    if (lr.err) return { err: lr.err };
    const pk = B.pick || {};
    if (pk.maxExpo != null) $("maxExpo").value = pk.maxExpo;
    if (pk.minUnique != null) $("minUnique").value = pk.minUnique;
    if (pk.maxCore != null) $("maxCore").value = pk.maxCore;
    // Max contests per lineup (2026-12-07: the default 3 -> 10): every arm, the flagship and small-group arm and the zs pair
    // included, runs at the build's own setting (pick.maxUse, recorded from 2026-12-07); a build without it was filled at 3
    $("maxUse").value = pk.maxUse != null ? pk.maxUse : 3;
    // Main fill (2026-12-04): the arms below were defined on the top-half random main fill, so they run with it; the live
    // fill's choice is the build's pick.mainFill ("best" from 2026-12-04; absent before: random)
    if ($("mainFill")) $("mainFill").value = "random";
    // Flagship fill (2026-12-07): every arm runs with the build's own choice (pick.flagFill "best" from 2026-12-08; absent: random),
    // so the arms differ from the live fill only where they always did; fill_shadow_flagrand below is its PREVIOUS
    // (2026-12-09) the And-One splits: the PUJ's (pick.pujFill "andone") and the Full Court Press's (pick.smallFill "andone") as the
    // build ran them; a build before them: Best first, own payout / Small-group pick, the fill it had
    // (2026-12-12) the small-field type: Small fill "rules" (pick.smallFill, the default from 12-12) as the build ran it, its cutoff
    // (pick.small.cut; a build before it: prev, the 12-07 rule it was filled under) and its field's shape (pick.small.shape;
    // before it: "flag", the small group shared the Pull Up Jumper's field)
    // (2026-12-12) the PUJ split is no longer a Flagship fill option (PUJ_SPLIT.on, code only): a build that ran it (pick.pujFill
    // "andone") replays with Best first and PUJ_SPLIT on; the flagship rule as the build ran it (pick.rules.flagship; absent: off)
    const FF = pk.flagFill === "best" || pk.pujFill === "andone" ? "best" : "random", SF = pk.smallFill === "andone" || pk.smallFill === "rules" ? pk.smallFill : "pick";
    if ($("flagFill")) $("flagFill").value = FF;
    // (2026-12-12, the four contest types) Small fill, the cutoff and the small field's shape are code only (no UI): set on the page's
    // own switches (SMALL_FILL.mode, SMALL_CUT.rule, SMALL_FIELD.shape), as the build ran them
    if (typeof SMALL_FILL !== "undefined") SMALL_FILL.mode = SF;
    const SPLIT0 = typeof PUJ_SPLIT !== "undefined" && pk.pujFill === "andone", FRULE0 = !!(pk.rules && pk.rules.flagship);
    if (typeof PUJ_SPLIT !== "undefined") PUJ_SPLIT.on = SPLIT0;
    if (typeof FILL_RULES !== "undefined" && FILL_RULES.flagship) FILL_RULES.flagship.live = FRULE0;
    // (2026-12-12) the mains rule as the build ran it (pick.rules.main; absent: off)
    const MRULE0 = !!(pk.rules && pk.rules.main);
    if (typeof FILL_RULES !== "undefined" && FILL_RULES.main) FILL_RULES.main.live = MRULE0;
    // (2026-12-12) the per-type fill as the build ran it (pick.type_fill.on; absent: off, the per-contest fill with its caps). The three
    // no-rules shadows below stay today's fill (TYPE_FILL off: per contest, today's caps), as the hub asked
    const TF0 = !!(pk.type_fill && pk.type_fill.on), tfSet = on => { if (typeof TYPE_FILL !== "undefined") TYPE_FILL.on = on; if (typeof ALL_PASS_CAP !== "undefined") ALL_PASS_CAP.on = on; };
    tfSet(TF0);
    // (2026-12-16) the deal for mains and sharp as the build ran it (pick.type_fill.deal; absent: off, the 12-12 U rule and cycle) and
    // its Sharp max U; fill_shadow_deal_prev below is its PREVIOUS
    const DEAL0 = !!(pk.type_fill && pk.type_fill.deal);
    if (typeof TYPE_DEAL !== "undefined") TYPE_DEAL.on = DEAL0;
    if ($("tfM_sharp")) $("tfM_sharp").value = (pk.type_fill && pk.type_fill.sharp_umax) || 8;
    if (typeof SMALL_CUT !== "undefined") SMALL_CUT.rule = (pk.small && pk.small.cut) || "prev";
    if (typeof SMALL_FIELD !== "undefined") SMALL_FIELD.shape = (pk.small && pk.small.shape) || "flag";
    // Fill order (2026-12-10): every arm runs with the build's own (pick.fillRank "proj" from the 12-10 slate; "value" = Sim value,
    // previous; absent: a build saved before the switch shipped, which filled by sim value); fill_shadow_valorder below is its PREVIOUS
    // (2026-12-16) Contest value (pick.fillRank "cv", FILL_CV): the per-type fill's order as the build ran it; fill_shadow_projorder
    // below is its PREVIOUS. A build without "cv" runs with FILL_CV off, as it was filled
    const FR = pk.fillRank === "cv" ? "cv" : pk.fillRank === "proj" ? "proj" : "value", CV0 = FR === "cv";
    if (typeof FILL_CV !== "undefined") { if (CV0) { FILL_CV.on = true; fillCVSetup(); } else fillCVOff(); }
    if ($("fillRank")) $("fillRank").value = FR;
    const msgs = {}, res = {};
    // the CBB freeze (2026-12-16 -> the week of 2027-01-04, Jon via the hub; versions.csv shadow-2026-12-16-freeze-stops): every
    // side arm below is off; only fill_shadow_cv (Results 7c) and the two cut shadows (Results 6a's source until the live 6a ships)
    // run. PREVIOUS = false (every arm as before)
    const FREEZE_OFF = true;
    if (!FREEZE_OFF) { const prev = {}; msgs.fill_prev = await pickPortfolios(prev, undefined, { prev: true }); res.fill_prev = prev; }
    // best first: the random fill's keys replaced by the cut's board value (higher first), so the same caps and relax
    // steps pick the best-valued lineup that fits instead of a random one
    const tv = new Map(); (CUT.keep || []).forEach((bi, k) => tv.set(BANK.lineups[bi], (CUT.board && CUT.board.values && CUT.board.values[k]) || 0));
    const pick0 = DKSim.pick;
    DKSim.pick = function (cx, o, pool, sim, c, n) {
      if (o && o.objective === "random") o = Object.assign({}, o, { rand: pool.map(L => tv.has(L) ? tv.get(L) : -1e9) });
      return pick0.call(this, cx, o, pool, sim, c, n);
    };
    if (!FREEZE_OFF) try { const bfo = {}; msgs.fill_shadow_bf = await pickPortfolios(bfo); res.fill_shadow_bf = bfo; } finally { DKSim.pick = pick0; }
    else DKSim.pick = pick0;
    const prof = {}, contests = {};
    Object.keys(entriesN()).forEach(cid => { const c = slate.contests.find(x => String(x.id) === cid); if (c) { prof[cid] = profileOf(c);
      contests[cid] = { name: c.name, size: c.size, fee: c.entry_fee, payouts: c.payouts, max_per_user: c.max_per_user, profile: prof[cid] }; } });
    // the cut shadow (2026-12-04): a build cut by sim cash % (cut.rank "cash", the default since 2026-12-04) is re-cut with
    // the previous ranking, board value, on the bank as it stood at the cut, the same contests,
    // entries, keep, Cut %, nights and mode as runCut (the bank as cut: cut_state.bankAt, else bankN); run after both fills so
    // their draws are unchanged
    let cutShadow = null;
    const cst = B.cut_state || {};
    // freeze (2026-12-17, #23 B1): the cut shadows stop; 6a reads the live cut on the Results tab. PREVIOUS: without !CUT_SHADOW_OFF
    const CUT_SHADOW_OFF = true;
    if (!CUT_SHADOW_OFF && B.cut && B.cut.rank === "cash" && (cst.bankAt || cst.bankN)) {
      const t0 = Date.now(), ns = entriesN(), F = fieldOf(), bank = BANK.lineups.slice(0, cst.bankAt || cst.bankN);
      const cs = (slate.contests || []).filter(c => ns[String(c.id)] && c.payouts);
      const r = await DKSim.cutPool(ctx(), bank, cs.map(c => ({ contest: c, n: ns[String(c.id)], field: fieldFor(c) })), F.field, fieldDoc.z,
        B.cut.keep || 500, (B.cut.pct || 10) / 100, B.cut.nights || 2000, null, bank.map((L, i) => lineupGroup(i)), { mode: B.cut.mode === "equal" ? "equal" : "merit" });
      cutShadow = { rank: "board", keep: r.keep, rounds: r.rounds.map(x => x.survivors), bankN: bank.length, contests: cs.map(c => String(c.id)), secs: (Date.now() - t0) / 1000 };
    }
    // the keep shadow (2026-12-04, the operator adopted Keep 2,000; PREVIOUS = keep 1,000): a cash-cut build whose cut ran
    // above keep_prev is re-cut by cash % at keep_prev, everything else as runCut; run after the board shadow, so it is unchanged
    let keepShadow = null;
    if (!CUT_SHADOW_OFF && B.cut && B.cut.rank === "cash" && B.cut.keep_prev && (B.cut.keep || 0) > B.cut.keep_prev && (cst.bankAt || cst.bankN)) {
      const t0 = Date.now(), ns = entriesN(), F = fieldOf(), bank = BANK.lineups.slice(0, cst.bankAt || cst.bankN);
      const cs = (slate.contests || []).filter(c => ns[String(c.id)] && c.payouts);
      const r = await DKSim.cutPool(ctx(), bank, cs.map(c => ({ contest: c, n: ns[String(c.id)], field: fieldFor(c) })), F.field, fieldDoc.z,
        B.cut.keep_prev, (B.cut.pct || 10) / 100, B.cut.nights || 2000, null, bank.map((L, i) => lineupGroup(i)), { mode: B.cut.mode === "equal" ? "equal" : "merit", rank: "cash" });
      keepShadow = { rank: "cash", keep_at: B.cut.keep_prev, keep: r.keep, rounds: r.rounds.map(x => x.survivors), bankN: bank.length, contests: cs.map(c => String(c.id)), secs: (Date.now() - t0) / 1000 };
    }
    // caps off (2026-12-04, amendment 5): the page's fill again, each main contest's draw with its Max exposure and the night
    // cap removed (Min unique, Max contests per lineup, Max core, his own Max% and the top-up as the page has them; the
    // flagships and the rest under their caps, so the mains see the same taken lineups); kept for the main contests only.
    // Run last, so fill_prev, fill_shadow_bf and the cut shadow are unchanged; its draws are seeded by nights_seed
    const isMain = c => !!c && profileOf(c) === "main";
    if (!FREEZE_OFF) {
    DKSim.pick = function (cx, o, pool, sim, c, n) {
      if (isMain(c) && o && o.objective === "random") {
        o = Object.assign({}, o, { maxExpo: 1 });
        cx = Object.assign({}, cx, { state: Object.assign({}, cx.state, { cap: capsAll() }) });
      }
      return pick0.call(this, cx, o, pool, sim, c, n);
    };
    try { const co = {}; msgs.fill_shadow_capsoff = await pickPortfolios(co); res.fill_shadow_capsoff = {};
      Object.keys(co).forEach(cid => { if (isMain(slate.contests.find(x => String(x.id) === cid))) res.fill_shadow_capsoff[cid] = co[cid]; }); } finally { DKSim.pick = pick0; }
    }
    // fill_shadow_rand (2026-12-04, the operator adopted best first for the mains; PREVIOUS = top-half random): the page's
    // fill with Main fill on Top-half random, every contest kept; run last, so every arm above is unchanged
    if (!FREEZE_OFF) { const ro = {}; msgs.fill_shadow_rand = await pickPortfolios(ro); res.fill_shadow_rand = ro; }
    // fill_shadow_flagrand (2026-12-07, the owner via the hub adopted best first by own payout for the flagship profile; PREVIOUS =
    // top-half random by the blended value): the live fill (the build's Main fill) with Flagship fill on Top-half random, kept for
    // the flagship-profile contests (the Pull Up Jumper, the small group); only for a build filled best first
    if (!FREEZE_OFF && pk.flagFill === "best" && $("flagFill")) {
      const mf0 = $("mainFill").value; $("mainFill").value = pk.mainFill === "best" ? "best" : "random"; $("flagFill").value = "random";
      try { const fo = {}; msgs.fill_shadow_flagrand = await pickPortfolios(fo); res.fill_shadow_flagrand = {};
        Object.keys(fo).forEach(cid => { const c = slate.contests.find(x => String(x.id) === cid); if (c && profileOf(c) === "flagship") res.fill_shadow_flagrand[cid] = fo[cid]; });
      } finally { $("mainFill").value = mf0; $("flagFill").value = FF; }
    }
    // fill_shadow_valorder (2026-12-10, the owner via the hub, option A: the mains and the Pull Up Jumper fill best first by projection
    // order from the 12-10 slate; PREVIOUS = sim value order): the live fill (the build's Main / Flagship / Small fill) with Fill order on
    // Sim value (previous), every contest kept (the grading reads the mains and the PUJ); only for a build filled by projection order.
    // Logging only: nothing entered changes. Run before the zs pair (which truncates the bank), so every arm above is unchanged
    if (!FREEZE_OFF && (pk.fillRank === "proj" || pk.fillRank === "cv") && $("fillRank")) {
      const mf0 = $("mainFill").value; $("mainFill").value = pk.mainFill === "best" ? "best" : "random"; $("fillRank").value = "value";
      try { const vo = {}; msgs.fill_shadow_valorder = await pickPortfolios(vo); res.fill_shadow_valorder = vo; }
      finally { $("mainFill").value = mf0; $("fillRank").value = FR; }
    }
    // fill_shadow_projorder (2026-12-16, contest value: each type's candidates ranked by their sim value in the type's own contests,
    // FILL_CV; PREVIOUS = projection order): the live fill with Fill order on Projection order (FILL_CV's order off), every contest
    // kept (the per-type fill's contests are the ones that differ); only for a build filled by contest value. Logging only. Run
    // before the zs pair (which truncates the bank), so every arm above is unchanged
    if (CV0 && $("fillRank")) {
      const mf0 = $("mainFill").value; $("mainFill").value = pk.mainFill === "best" ? "best" : "random"; $("fillRank").value = "proj";
      try { const po = {}; msgs.fill_shadow_projorder = await pickPortfolios(po); res.fill_shadow_projorder = po; }
      finally { $("mainFill").value = mf0; $("fillRank").value = FR; }
    }
    // fill_shadow_cv (2026-12-16, the reverse of fill_shadow_projorder: contest value logged while the fill stays on projection
    // order): the live fill with FILL_CV on and Fill order on Contest value, every contest kept; only for a build filled by
    // projection order. Logging only: nothing entered changes. FILL_CV turned back off after (fillCVOff), as the build ran. Run
    // before the zs pair (which truncates the bank), so every arm above is unchanged
    if (pk.fillRank === "proj" && typeof FILL_CV !== "undefined" && $("fillRank")) {
      const mf0 = $("mainFill").value; $("mainFill").value = pk.mainFill === "best" ? "best" : "random";
      FILL_CV.on = true; fillCVSetup(); $("fillRank").value = "cv";
      try { const co = {}; msgs.fill_shadow_cv = await pickPortfolios(co); res.fill_shadow_cv = co; }
      finally { fillCVOff(); $("mainFill").value = mf0; $("fillRank").value = FR; }
    }
    // fill_shadow_small_norules (2026-12-12, Jon's decision: the small group fills under the small-field rules, best first by
    // projection order; PREVIOUS-style control = the same fill WITHOUT rules (a)-(d), plain projection order under the same caps):
    // the live fill with SMALL_RULES.off, kept for the small group's contests (isSmallC); only for a build filled with the rules.
    // Logging only: rules-on is what was entered. Run before the zs pair (which truncates the bank), so every arm above is unchanged
    if (!FREEZE_OFF && pk.smallFill === "rules" && typeof SMALL_RULES !== "undefined") {
      const mf0 = $("mainFill").value; $("mainFill").value = pk.mainFill === "best" ? "best" : "random"; SMALL_RULES.off = true; tfSet(false);
      try { const so = {}; msgs.fill_shadow_small_norules = await pickPortfolios(so); res.fill_shadow_small_norules = {};
        Object.keys(so).forEach(cid => { const c = slate.contests.find(x => String(x.id) === cid); if (c && isSmallC(c)) res.fill_shadow_small_norules[cid] = so[cid]; });
      } finally { SMALL_RULES.off = false; tfSet(TF0); $("mainFill").value = mf0; }
    }
    // fill_shadow_pujsplit (2026-12-12, Jon's decision: the main Pull Up Jumper fills from its own top under the flagship rule, the 6/4
    // split dropped; PREVIOUS = the fill before: the 6 And-One + 4 split, no rules): the live fill with PUJ_SPLIT on and the rules
    // off (FILL_RULES[k].live false), kept for the main PUJ; only for a build filled with the flagship rule. Logging only; read
    // beside the 12-17 projection-order verdict. Run before the zs pair (which truncates the bank), so every arm above is unchanged
    if (!FREEZE_OFF && FRULE0 && !SPLIT0) {
      const mf0 = $("mainFill").value, live0 = {}; $("mainFill").value = pk.mainFill === "best" ? "best" : "random"; PUJ_SPLIT.on = true;
      ["flagship", "main"].forEach(k => { if (FILL_RULES[k]) { live0[k] = FILL_RULES[k].live; FILL_RULES[k].live = false; } }); tfSet(false);
      try { const po = {}; msgs.fill_shadow_pujsplit = await pickPortfolios(po); res.fill_shadow_pujsplit = {};
        Object.keys(po).forEach(cid => { const c = slate.contests.find(x => String(x.id) === cid); if (c && flagFlagsC(c)) res.fill_shadow_pujsplit[cid] = po[cid]; });
      } finally { PUJ_SPLIT.on = SPLIT0; Object.keys(live0).forEach(k => { FILL_RULES[k].live = live0[k]; }); tfSet(TF0); $("mainFill").value = mf0; }
    }
    // fill_shadow_mains_norules (2026-12-12, Jon's decision: every main contest fills under the mains rule, at most one player under
    // 10% owned; PREVIOUS = the fill before, no rules): the live fill with the mains rule off (FILL_RULES.main.live false), kept for the
    // main contests; only for a build filled with the rule. Logging only. Run before the zs pair, so every arm above is unchanged
    if (!FREEZE_OFF && MRULE0) {
      const mf0 = $("mainFill").value; $("mainFill").value = pk.mainFill === "best" ? "best" : "random"; FILL_RULES.main.live = false; tfSet(false);
      try { const mo = {}; msgs.fill_shadow_mains_norules = await pickPortfolios(mo); res.fill_shadow_mains_norules = {};
        Object.keys(mo).forEach(cid => { const c = slate.contests.find(x => String(x.id) === cid); if (c && !isSmallC(c) && profileOf(c) === "main") res.fill_shadow_mains_norules[cid] = mo[cid]; });
      } finally { FILL_RULES.main.live = MRULE0; tfSet(TF0); $("mainFill").value = mf0; }
    }
    // fill_shadow_deal_prev (2026-12-16, Jon via the hub: mains and sharp U = half their entries, dealt over balanced contest pairs;
    // PREVIOUS = the 12-12 U rule and the roomiest-first cycle): the live fill with TYPE_DEAL off, kept for the mains and sharp
    // contests; only for a build filled with the deal. Logging only. Run before the zs pair, so every arm above is unchanged
    if (!FREEZE_OFF && DEAL0) {
      TYPE_DEAL.on = false;
      try { const dp = {}; msgs.fill_shadow_deal_prev = await pickPortfolios(dp); res.fill_shadow_deal_prev = {};
        Object.keys(dp).forEach(cid => { const c = slate.contests.find(x => String(x.id) === cid); if (c && TYPE_DEAL.types[contestType(c)]) res.fill_shadow_deal_prev[cid] = dp[cid]; });
      } finally { TYPE_DEAL.on = DEAL0; }
    }
    const ids = {};
    Object.keys(res).forEach(a => { ids[a] = {}; Object.keys(res[a]).forEach(cid => { ids[a][cid] = res[a][cid].map(bi => BANK.lineups[bi].ids.slice()); }); });
    const bankLen = BANK.lineups.length, kept0 = CUT && CUT.keep ? CUT.keep.length : 0, board0 = !!(CUT && CUT.board && CUT.board.values);
    // teammate zero-sum (F8, 2026-12-04; PREVIOUS = teamZS off): the build's cut and the live fill replayed twice on the bank
    // as cut, the same cut settings, nights seed and random stream, once with TEAM_ZS (fill_shadow_zs) and once with it off
    // (fill_shadow_nozs), so dk_eval grades the pair like for like (variants and hand lineups added after the cut are in
    // neither). Run last (it truncates the bank and re-cuts), so every arm above is unchanged. Bank indexes < bank_at.
    let zsPair = null;
    const bankAt = cst.bankAt || cst.bankN;
    if (!FREEZE_OFF && B.day >= "2026-12-04" && B.cut && bankAt) {
      const t0 = Date.now(), seedRand = () => { let a = 20261204; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
      BANK.lineups.length = bankAt;
      $("cutKeep").value = B.cut.keep || 500; $("cutPct").value = B.cut.pct || 10; $("cutNights").value = B.cut.nights || 2000;
      $("cutMode").value = B.cut.mode === "equal" ? "equal" : "merit"; $("cutRank").value = B.cut.rank === "cash" ? "cash" : "board";
      if ($("mainFill")) $("mainFill").value = pk.mainFill === "best" ? "best" : "random";
      if ($("flagFill")) $("flagFill").value = FF;
      if (typeof SMALL_FILL !== "undefined") SMALL_FILL.mode = SF;
      const zs0 = TEAM_ZS, ns0 = state.nightsSeed;
      zsPair = { bank_at: bankAt };
      try {
        for (const arm of ["fill_shadow_zs", "fill_shadow_nozs"]) {
          TEAM_ZS = arm === "fill_shadow_zs" ? zs0 : null; state.nightsSeed = ns0; seedRand();
          const cm = await runCut(), o = {}; msgs[arm] = [cm, await pickPortfolios(o)];
          res[arm] = o; ids[arm] = {};
          Object.keys(o).forEach(cid => { ids[arm][cid] = o[cid].map(bi => BANK.lineups[bi].ids.slice()); });
          zsPair[arm] = { team_zs: TEAM_ZS, kept: CUT && CUT.keep ? CUT.keep.length : 0 };
        }
      } finally { TEAM_ZS = zs0; state.nightsSeed = ns0; }
      zsPair.secs = (Date.now() - t0) / 1000;
    }
    return { fill_prev: res.fill_prev, fill_shadow_bf: res.fill_shadow_bf, fill_shadow_capsoff: res.fill_shadow_capsoff, fill_shadow_rand: res.fill_shadow_rand, fill_shadow_flagrand: res.fill_shadow_flagrand || null, fill_shadow_valorder: res.fill_shadow_valorder || null, fill_shadow_projorder: res.fill_shadow_projorder || null,
             fill_shadow_cv: res.fill_shadow_cv || null, fill_shadow_small_norules: res.fill_shadow_small_norules || null, fill_shadow_pujsplit: res.fill_shadow_pujsplit || null, fill_shadow_mains_norules: res.fill_shadow_mains_norules || null, fill_shadow_deal_prev: res.fill_shadow_deal_prev || null, small: { cut: smallCutRule(), shape: smallShape(), fill: SF },
             fill_shadow_zs: res.fill_shadow_zs || null, fill_shadow_nozs: res.fill_shadow_nozs || null, zs_pair: zsPair, cut_shadow_board: cutShadow, cut_shadow_keep: keepShadow, ids, msgs, profiles: prof, contests, entries: entriesN(), bank: bankLen,
             kept: kept0, board: board0, blend: !!BLEND, nSims: +$("nSims").value };
  }, [B, dg]);
  out.errors = errors;
  process.stdout.write(JSON.stringify(out));
  await ctx.close();
})().catch(e => { console.error(e); process.exit(1); });
