// The fill's projection order (2026-12-10; versions.csv fill-2026-12-10-proj-order): ONLY the order changes. A seeded CBB run on
// the fixture slate (Autopilot v2 at small sizes, the cut), then a whole night (the PUJ 10, the And-One 20, the Quarter Jukebox 5,
// the Dime Time 5, the High Five 1, and the small group: the Full Court Press 2 and the Big Five 2 on made-up pay tables) filled:
//   - before 12-10 (the fixture's own day) Fill order changes nothing, and the build records nothing;
//   - from 12-10, Sim value (previous) is the old fill exactly (the page with the switch forced off);
//   - from 12-10, the projection order equals the sim-value fill with only the sort key swapped, the study's own way
//     (battle-royale-research reports/2026/cbb/own_study/scripts/fill_arms.js "proj": DKSim.pick's o.rand replaced by the
//     lineup's summed Proj, Out = 0, on every call for a target contest, relax steps included), before and after Auto top-up;
//   - every DKSim.pick call gets the same pool, the same caps and options, and the same eligible set (keys above -1e9): only rand;
//   - the PUJ keeps its 6 And-One + 4 split, its 4 the first of its projection fill, the 6 drawn from the And-One portfolio;
//   - the small group's own picks and the Big Five are unchanged; NBA unchanged.
//   (2026-12-12: the small group is pinned to its previous settings here, Small contests "Under 100, by name (previous)" and
//   Small fill "Small-group pick + FCP 1 And-One (previous)", so this stays the 12-10 order test; the small-field rules have
//   their own test, tests/dk_small_fill.js)
//   node tests/dk_fill_projorder.js [root dir]      (exits 1 on any failure)
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 1500))); }

async function routes(pg) {
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
}

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "projorder-")), { viewport: { width: 1440, height: 1000 } });
  await ctx.addInitScript(() => { let a = 20261210; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  pg.on("dialog", d => d.accept());
  await routes(pg);
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  // (2026-12-16) contest value (FILL_CV): this test is about projection order, so the switch is pinned off whatever its default
  await pg.evaluate(() => { if (typeof fillCVOff === "function") fillCVOff(); });
  await pg.evaluate(() => {
    SMALL_CUT.rule = "prev"; SMALL_FILL.mode = "andone";      // the previous small group, code only (see the header)
    PUJ_SPLIT.on = true; FILL_RULES.flagship.live = false; FILL_RULES.main.live = false;      // 2026-12-12: the previous PUJ and mains fill (code only), so this stays the 12-10 order test
    const C = re => slate.contests.find(c => re.test(c.name));
    C(/Full Court Press/).payouts = [[1, 1, 500], [2, 2, 50]]; C(/Big Five/).payouts = [[1, 1, 150], [2, 3, 30]]; renderEntries();
    const set = (c, v) => { const i = document.querySelector('#entriesBox input[data-cid="' + c.id + '"]'); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); };
    for (const [re, v] of [[/Pull Up Jumper/, 10], [/And-One/, 20], [/Quarter Jukebox/, 5], [/\$100 Dime Time/, 5], [/High Five/, 1], [/Full Court Press/, 2], [/Big Five/, 2]]) set(C(re), v);
  });
  await pg.click('#stepBar button[data-step="bank"]'); await pg.evaluate(() => { $("apBox").open = true; });
  await pg.evaluate(() => { AP2.small = { base: 120, bust: 30, shock: 30 }; AP2.big = { base: 120, bust: 30, shock: 30 }; });
  await pg.click("#apRun");
  await pg.waitForFunction(() => !apRun.on && /Autopilot: /.test($("apStatus").textContent), null, { timeout: 600000 });
  const R = await pg.evaluate(async () => {
    $("cutKeep").value = 80; $("cutNights").value = 300;
    await runCut();
    const out = { day0: slate.day, ui: { def: $("fillRank").value, opts: Array.from($("fillRank").options).map(o => o.value + "=" + o.textContent), hidden: $("fillRankField").hidden } };
    const J = x => JSON.parse(JSON.stringify(x));
    const S = id => slate.contests.find(c => String(c.id) === id);
    // the study's target set, read off the page's classes: a main outside the small group, and the PUJ
    const target = c => !!c && !isSmallC(c) && (profileOf(c) === "main" || /pull up jumper/i.test(c.name || ""));
    // every DKSim.pick call recorded: contest, the options less rand / pairCount, the pool's lineups, the eligible (rand > -1e9) set
    const pick0 = DKSim.pick;
    const recorder = (log, swap) => function (cx, o, pool, sim, c, n) {
      if (swap && target(c) && o) o = Object.assign({}, o, { objective: "random", rand: pool.map(L => swap(L)) });
      if (log) { const oo = {}; Object.keys(o || {}).sort().forEach(k => { if (k !== "rand" && k !== "pairCount") oo[k] = o[k]; });
        log.push({ cid: String(c && c.id), o: JSON.stringify(oo), pool: pool.map(L => L.ids.join(",")).join(";"), cap: JSON.stringify((cx.state || {}).cap || null),
                   elig: o && o.rand ? o.rand.map((v, k) => v > -1e9 ? k : -1).filter(k => k >= 0).join(",") : "none" }); }
      return pick0.call(this, cx, o, pool, sim, c, n);
    };
    // a whole fill, as the button runs it: pickPortfolios into PF, then Auto top-up (on scratch copies; PF restored after)
    const pf0 = PF, src0 = PUJ_SRC;
    const fill = async (rank, opts) => {
      opts = opts || {};
      $("fillRank").value = rank; const log = [];
      DKSim.pick = recorder(log, opts.swap);
      const live0 = window.fillProjLive; if (opts.off) window.fillProjLive = () => false;
      try {
        PF = {}; const m = await pickPortfolios(null); const before = J(PF); const tu = autoTopUp();
        return { pf: before, after: J(PF), m, tu, log, puj: J(LAST_PUJ), doc: J(buildDocPick()) };
      } finally { DKSim.pick = pick0; window.fillProjLive = live0; }
    };
    const buildDocPick = () => { try { return buildDoc().pick; } catch (e) { return { err: e.message }; } };
    const projKey = () => { const p = {}; rows.forEach(r => { p[r.id] = r.status === "Out" ? 0 : (proj(r) || 0); });
      const kept = new Set((CUT.keep || []).map(bi => BANK.lineups[bi])); return L => kept.has(L) ? L.ids.reduce((t, id) => t + (p[id] || 0), 0) : -1e9; };
    try {
      // 1. before 12-10 (the fixture's day): the switch is off; Fill order changes nothing; no fillRank in the build
      out.pre = { live: fillProjLive() };
      const p1 = await fill("proj"), p2 = await fill("value");
      out.pre.same = JSON.stringify([p1.pf, p1.after, p1.m, p1.tu]) === JSON.stringify([p2.pf, p2.after, p2.m, p2.tu]);
      out.pre.noRank = !("fillRank" in p1.doc) && !("fillRank" in p2.doc);
      out.pre.sum = ($("fillSetSum").title || $("fillSetSum").textContent);
      // 2. from 12-10
      slate.day = "2026-12-10"; $("fillRank").value = "proj";
      out.post = { live: fillProjLive() };
      const A = await fill("value"), Aoff = await fill("proj", { off: true }), B = await fill("proj"), H = await fill("value", { swap: projKey() });
      $("fillRank").value = "proj"; fillSetText(); out.post.sum = ($("fillSetSum").title || $("fillSetSum").textContent);
      $("fillRank").value = "value"; out.post.liveValue = fillProjLive(); fillSetText(); out.post.sumValue = ($("fillSetSum").title || $("fillSetSum").textContent);
      out.post.rank = [B.doc.fillRank, A.doc.fillRank];
      // previous = the old fill (the switch forced off), and the fill before 12-10 (the date changes nothing else in the fill)
      out.post.prevSame = JSON.stringify([A.pf, A.after]) === JSON.stringify([Aoff.pf, Aoff.after]) && JSON.stringify(A.log) === JSON.stringify(Aoff.log);
      out.post.prevPre = JSON.stringify([A.pf, A.after]) === JSON.stringify([p2.pf, p2.after]);
      // the projection order = the sim-value fill's procedure with the key swapped (the study's harness), before and after top-up
      out.post.harness = JSON.stringify(B.pf) === JSON.stringify(H.pf);
      out.post.harnessTU = JSON.stringify(B.after) === JSON.stringify(H.after) && B.tu === H.tu;
      out.post.harnessPUJ = JSON.stringify(B.puj) === JSON.stringify(H.puj);
      // it differs from the previous (not a no-op)
      out.post.moved = Object.keys(B.pf).filter(cid => JSON.stringify(B.pf[cid]) !== JSON.stringify(A.pf[cid])).map(cid => S(cid).name);
      // only the key: per contest, the first DKSim.pick call (the strict pass) has the same pool, options, caps and eligible set
      const first = log => { const m = {}; log.forEach(x => { if (!(x.cid in m)) m[x.cid] = x; }); return m; };
      const fa = first(A.log), fb = first(B.log);
      // (the night cap's per-player room is not compared here: it follows what the earlier contests took, so it moves with the
      // order; it is compared against the harness below, every call, where it must be identical)
      out.post.calls = Object.keys(fa).map(cid => [S(cid).name, fa[cid].pool === (fb[cid] || {}).pool, fa[cid].o === (fb[cid] || {}).o, fa[cid].elig === (fb[cid] || {}).elig, fa[cid].cap === (fb[cid] || {}).cap]);
      out.post.callsSame = Object.keys(fa).length === Object.keys(fb).length && out.post.calls.every(x => x.slice(1, 4).every(Boolean));
      // the relax steps: every option set B used is one the sim-value fill's procedure uses (the same step ladder; rand aside)
      const steps = log => Array.from(new Set(log.map(x => x.cid + "|" + x.o.replace(/"preset":\[[^\]]*\],?/, ""))));
      out.post.relaxB = B.log.length - Object.keys(fb).length; out.post.relaxA = A.log.length - Object.keys(fa).length;
      out.post.stepsSubset = steps(B.log).every(s => steps(H.log).includes(s)) && JSON.stringify(B.log) === JSON.stringify(H.log);
      // the order: a target contest's pick is best first by projection (its first lineup the best-projected kept lineup it can take)
      const key = projKey(), kp = bi => key(BANK.lineups[bi]);
      const best = Math.max.apply(null, CUT.keep.map(kp));
      const pujId = String(slate.contests.find(c => /Pull Up Jumper/.test(c.name)).id), aoId = String(slate.contests.find(c => /And-One/.test(c.name)).id);
      const hf = String(slate.contests.find(c => /High Five/.test(c.name)).id);
      const rec = B.puj[pujId];
      out.post.pujFirst = rec && kp(rec.flagship_fill[0]) === best;
      out.post.aoFirst = kp(B.pf[aoId][0]) === best;
      out.post.hfTop = kp(B.pf[hf][0]) === best;
      // each target contest's strict picks are non-increasing in projection (the relax steps' later picks may sit lower)
      out.post.desc = Object.keys(B.pf).filter(cid => target(S(cid)) && cid !== pujId).map(cid => { const xs = B.pf[cid].map(kp); return [S(cid).name, xs.every((x, i) => !i || x <= xs[i - 1] + 1e-9 || /relaxed/.test(B.m))]; });
      // the PUJ split kept: 6 And-One + 4, the 4 its projection fill's first, the 6 from the (projection) And-One portfolio
      // (an And-One half the caps leave short is filled from the rest of the flagship fill, in its order, as before 12-10)
      const fl = B.pf[pujId].filter(bi => rec.src[bi] === "flagship");
      out.post.split = rec && [rec.n, rec.n_andone, rec.n_flagship, rec.got_andone + rec.got_flagship === B.pf[pujId].length && B.after[pujId].length === rec.n, rec.andone_contest === aoId,
        rec.drawn.every(bi => B.pf[aoId].includes(bi)), JSON.stringify(fl.slice(0, rec.n_flagship)) === JSON.stringify(rec.flagship_fill.slice(0, rec.n_flagship)),
        fl.every(bi => rec.flagship_fill.includes(bi))];
      out.post.splitGot = { proj: [rec.got_andone, rec.got_flagship, rec.note], value: A.puj[pujId] && [A.puj[pujId].got_andone, A.puj[pujId].got_flagship, A.puj[pujId].note] };
      // the small group: its own picks unchanged (the Big Five; the FCP's small-group pick, i.e. its pick before the And-One draw)
      const fcp = String(slate.contests.find(c => /Full Court Press/.test(c.name)).id), bf = String(slate.contests.find(c => /Big Five/.test(c.name)).id);
      out.post.small = [JSON.stringify(A.pf[bf]) === JSON.stringify(B.pf[bf]), JSON.stringify(A.puj[fcp].flagship_fill) === JSON.stringify(B.puj[fcp].flagship_fill),
        B.puj[fcp].drawn.every(bi => B.pf[aoId].includes(bi))];
      // the fill's own message names the order
      out.post.msg = [/Main \(best first, projection order\)/.test(B.m), /Flagship \(best first, projection order\)/.test(B.m), !/projection order/.test(A.m)];
      // full portfolios after top-up, equal sizes in both
      out.post.sizes = Object.keys(A.after).every(cid => (A.after[cid] || []).length === (B.after[cid] || []).length);
      // NBA: the switch is college only
      CBB_ONLY = false; out.post.nba = fillProjLive(); CBB_ONLY = true;
    } finally { PF = pf0; PUJ_SRC = src0; }
    return out;
  });
  const P = R.post, Q = R.pre;
  check("UI: Fill order defaults to Projection order, Sim value (previous) selectable, shown in college", R.ui.def === "proj" && R.ui.opts.join("|") === "proj=Projection order (default)|value=Sim value (previous)" && !R.ui.hidden, JSON.stringify(R.ui));
  check("before 12-10 (" + R.day0 + "): the switch is off, Fill order changes nothing (portfolios, top-up, messages), the build records no fillRank, the summary unchanged",
        !Q.live && Q.same && Q.noRank && !/order/.test(Q.sum), JSON.stringify(Q));
  check("from 12-10: projection order live by default, Sim value (previous) turns it off; the build records fillRank proj / value; the summary says which",
        P.live && !P.liveValue && JSON.stringify(P.rank) === '["proj","value"]' && / · order projection$/.test(P.sum) && / · order sim value \(previous\)$/.test(P.sumValue), JSON.stringify([P.live, P.liveValue, P.rank, P.sum, P.sumValue]));
  check("Sim value (previous) is the old fill exactly: = the page with the switch forced off (portfolios, top-up, every pick call) and = the fill before 12-10",
        P.prevSame && P.prevPre, JSON.stringify([P.prevSame, P.prevPre]));
  check("projection order = the sim-value fill with the sort key swapped (the study's fill_arms.js proj arm): every portfolio, the PUJ split record, Auto top-up",
        P.harness && P.harnessTU && P.harnessPUJ, JSON.stringify([P.harness, P.harnessTU, P.harnessPUJ]));
  check("only the key: each contest's pick gets the same pool, options (caps, Min unique, core, pair) and eligible lineups under both orders; every pick call, relax steps and night-cap room included, is the harness's",
        P.callsSame && P.stepsSubset, JSON.stringify([P.calls, P.relaxA, P.relaxB, P.stepsSubset]));
  check("not a no-op: the order moves the target contests (" + P.moved.join(", ") + ")", P.moved.length > 0, JSON.stringify(P.moved));
  check("best first by projection: the PUJ's fill, the And-One and the High Five open with the best-projected kept lineup; target picks descend",
        P.pujFirst && P.aoFirst && P.hfTop && P.desc.every(x => x[1]), JSON.stringify([P.pujFirst, P.aoFirst, P.hfTop, P.desc]));
  check("the PUJ keeps 6 And-One + 4: its 4 the first of its projection fill, its draws from the (projection) And-One portfolio, any short half from the rest of its fill, a short PUJ topped up as before (" +
        JSON.stringify(P.splitGot) + ")", JSON.stringify(P.split) === "[10,6,4,true,true,true,true,true]", JSON.stringify(P.split));
  check("the small group unchanged: the Big Five and the Full Court Press's own pick identical; the FCP's draw from the And-One portfolio",
        P.small.every(Boolean), JSON.stringify(P.small));
  check("the fill line names projection order for the mains and the PUJ; the previous fill's line does not", P.msg.every(Boolean), JSON.stringify(P.msg));
  check("Auto top-up fills the same seats either way", P.sizes, "");
  check("NBA: the switch is college only", P.nba === false, "");
  check("no page errors", !errors.length, errors.join(" | "));
  passes.forEach(p => console.log("PASS " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  await ctx.close();
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
