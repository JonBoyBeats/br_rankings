// Contest value (2026-12-16, PROPOSED; versions.csv fill-2026-12-16-contest-value; FILL_CV in dk.html): inside the per-type fill each
// type's candidates ranked by their sim value in the type's own contests (per contest: its sim on its own field, payouts and size,
// DKSim.pick "roi" for our entries there, each lineup keyed by the expected payout it adds; summed over the type's contests)
// instead of projection order. A seeded CBB run on the fixture slate (Autopilot v2 at small sizes, the cut), then a whole night
// (the PUJ 10, the And-One 20, the Quarter Jukebox 5, the Dime Time 5, the High Five 1, the Full Court Press 2, the Big Five 2)
// filled with today's settings:
//   - the switch off (the default): Fill order as before (two options), the fill byte-for-byte the page's (also with Fill order
//     on Projection order while the switch is on), nothing recorded;
//   - on: Contest value added first and selected, Projection order (previous) and Sim value (previous) kept; the build records
//     fillRank "cv", the type record order "cv", the summary and the fill lines say contest value;
//   - only the order changes: each type's typeFillPlan gets the same candidates, sizes, U and options as projection order, the
//     candidates in the order of the key recomputed here independently (DKSim.simulate / pick "roi" / builder per contest);
//   - every hard limit holds: the rules, U, Max exposure, Min unique, one lineup per contest, Max contests per lineup;
//   - a refill repeats; not a no-op; NBA unchanged.
//   node tests/dk_fill_value.js [root dir]      (exits 1 on any failure)
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 1500))); }

async function routes(pg) {
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va|contest_library/, r => r.fulfill({ status: 404, body: "" }));
}

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "fillvalue-")), { viewport: { width: 1440, height: 1000 } });
  await ctx.addInitScript(() => { let a = 20261216; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  pg.on("dialog", d => d.accept());
  await routes(pg);
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  await pg.evaluate(() => {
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
    $("cutKeep").value = 120; $("cutNights").value = 300; $("nSims").value = 500;
    await runCut();
    slate.day = "2026-12-16";
    const J = x => JSON.parse(JSON.stringify(x)), out = {};
    const opts = () => Array.from($("fillRank").options).map(o => o.value + "=" + o.textContent);
    // at load the select follows the switch's default (off: as before; on: Contest value first and selected); then switched off
    out.load = { on: FILL_CV.on, opts: opts(), def: $("fillRank").value, live: fillCVLive() };
    fillCVOff();
    out.ui0 = { on: FILL_CV.on, opts: opts(), live: fillCVLive() };
    // every typeFillPlan call recorded: the candidates (bank indexes, in order), sizes, U and the options less the function
    const tfp0 = typeFillPlan, pf0 = PF;
    const fill = async () => {
      const calls = [];
      typeFillPlan = function (cands, sizes, U, o) {
        const oo = {}; Object.keys(o || {}).sort().forEach(k => { if (typeof o[k] !== "function") oo[k] = o[k]; });
        calls.push({ cands: cands.map(x => x.bi), room: cands.map(x => x.room), sizes: sizes.slice(), U: U, o: JSON.stringify(oo), cap: cands.length ? o.capOf(cands[0].ids[0]) : null });
        return tfp0.apply(this, arguments);
      };
      try { PF = {}; const m = await pickPortfolios(null); return { pf: J(PF), m, calls, rec: J(LAST_TYPE_FILL), pick: J(buildDoc().pick), sum: (fillSetText(), ($("fillSetSum").title || $("fillSetSum").textContent)) }; }
      finally { typeFillPlan = tfp0; }
    };
    try {
      const off = await fill(), off2 = await fill();
      out.offSame = JSON.stringify(off.pf) === JSON.stringify(off2.pf);
      out.offRank = off.pick.fillRank; out.offOrder = Object.values(off.rec).some(r => "order" in r); out.offMsg = /contest value/.test(off.m);
      // the switch on: the option added once, first, selected
      FILL_CV.on = true; fillSetText(); fillSetText();
      out.ui1 = { opts: Array.from($("fillRank").options).map(o => o.value + "=" + o.textContent), def: $("fillRank").value, live: fillCVLive() };
      const cv = await fill(), cv2 = await fill();
      $("fillRank").value = "proj"; const pj = await fill(); $("fillRank").value = "cv";
      out.projSame = JSON.stringify(pj.pf) === JSON.stringify(off.pf) && pj.m === off.m && JSON.stringify(pj.calls) === JSON.stringify(off.calls);
      out.cvRepeat = JSON.stringify(cv.pf) === JSON.stringify(cv2.pf);
      out.cvRank = cv.pick.fillRank; out.cvOrder = Object.values(cv.rec).map(r => r.order); out.cvSum = cv.sum; out.offSum = off.sum;
      out.cvMsg = [/contest value order/.test(cv.m), /, contest value\)\]/.test(cv.m), !/projection order\)\]/.test(cv.m)];
      // only the order: the same candidate SET, sizes, U and options per type
      out.calls = [off.calls.length, cv.calls.length];
      out.sameInputs = off.calls.length === cv.calls.length && off.calls.every((a, i) => { const b = cv.calls[i];
        return JSON.stringify(a.cands.slice().sort((x, y) => x - y)) === JSON.stringify(b.cands.slice().sort((x, y) => x - y)) && JSON.stringify(a.sizes) === JSON.stringify(b.sizes) && a.U === b.U && a.o === b.o; });
      // the key recomputed here: per contest of the type, the sim, the roi pick for its entries, each lineup's added payout
      const S = +$("nSims").value || 3000, ns = entriesN();
      const nOf = c => Math.min(ns[String(c.id)], c.max_per_user || 1);
      const typeCs = sizes => {      // the type's contests: those with entries and a rule set, matched by type and sizes
        const byT = {}; slate.contests.filter(c => ns[String(c.id)] && c.payouts && rulesFor(c)).forEach(c => { (byT[contestType(c)] = byT[contestType(c)] || []).push(c); });
        return Object.keys(byT).map(t => byT[t]).find(L => JSON.stringify(L.map(nOf).sort()) === JSON.stringify(sizes.slice().sort()));
      };
      out.keyCheck = cv.calls.map(call => {
        const tcs = typeCs(call.sizes); if (!tcs) return "no contests for " + call.sizes;
        const pool = call.cands.map(bi => BANK.lineups[bi]), key = new Map(call.cands.map(bi => [bi, 0]));
        const cx = ctx(); cx.state = Object.assign({}, state, { cap: {}, lock: {} });
        tcs.forEach(c => {
          const n = Math.min(nOf(c), pool.length), sim = DKSim.simulate(nightsCtx(c), pool, fieldFor(c), fieldDoc.z, c, n, S);
          const b = DKSim.builder(sim, c), picked = [];
          for (let step = 0; step < n; step++) {      // the roi greedy, written out: the most added payout, no caps
            let best = -1, bv = -Infinity;
            for (let k = 0; k < pool.length; k++) if (picked.indexOf(k) < 0) { const v = b.score(k).value; if (v > bv) { bv = v; best = k; } }
            if (best < 0) break; key.set(call.cands[best], key.get(call.cands[best]) + bv); picked.push(best); b.add(best);
          }
          for (let k = 0; k < pool.length; k++) if (picked.indexOf(k) < 0) key.set(call.cands[k], key.get(call.cands[k]) + b.score(k).value);
        });
        const pOf = {}; rows.forEach(r => { pOf[r.id] = r.status === "Out" ? 0 : (proj(r) || 0); });
        const pk = bi => BANK.lineups[bi].ids.reduce((t, id) => t + (pOf[id] || 0), 0);
        const want = call.cands.slice().sort((a, b) => key.get(b) - key.get(a) || pk(b) - pk(a) || a - b);
        return JSON.stringify(want) === JSON.stringify(call.cands) ? "ok" : "order differs (" + call.sizes + ")";
      });
      // every hard limit on the contest value fill
      const lim = [];
      Object.keys(cv.pf).forEach(cid => { const c = slate.contests.find(x => String(x.id) === cid), set = rulesFor(c), L = cv.pf[cid];
        if (new Set(L).size !== L.length) lim.push(cid + " repeats a lineup");
        if (set && L.some(bi => !FILL_RULES[set].off && ruleFails(FILL_RULES[set], BANK.lineups[bi].ids))) lim.push(cid + " breaks " + set);
        if (L.length > nOf(c)) lim.push(cid + " over its entries");
        const mu = +$("minUnique").value || 1;
        for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const A = BANK.lineups[L[i]].ids, B = BANK.lineups[L[j]].ids;
          if (A.filter(x => B.indexOf(x) >= 0).length > 8 - mu) lim.push(cid + " Min unique"); } });
      const uses = {}; Object.values(cv.pf).forEach(L => L.forEach(bi => { uses[bi] = (uses[bi] || 0) + 1; }));
      if (Object.values(uses).some(u => u > maxUses())) lim.push("Max contests per lineup");
      Object.keys(cv.rec).forEach(t => { const r = cv.rec[t]; if (r.cap != null && r.max_expo > r.cap + 1e-9) lim.push(t + " Max exposure " + r.max_expo + " > " + r.cap); });
      out.limits = lim;
      out.recCmp = Object.keys(cv.rec).map(t => [t, off.rec[t] && off.rec[t].target, cv.rec[t].target, off.rec[t] && off.rec[t].entries, cv.rec[t].entries]);
      out.moved = Object.keys(cv.pf).filter(cid => JSON.stringify(cv.pf[cid]) !== JSON.stringify(off.pf[cid])).map(cid => slate.contests.find(x => String(x.id) === cid).name);
      // outside the per-type fill nothing moves (contests with no rule set)
      out.outside = Object.keys(cv.pf).filter(cid => !rulesFor(slate.contests.find(x => String(x.id) === cid))).every(cid => JSON.stringify(cv.pf[cid]) === JSON.stringify(off.pf[cid]));
      CBB_ONLY = false; out.nba = fillCVLive(); CBB_ONLY = true;
      FILL_CV.on = false; out.offAgain = fillCVLive();
    } finally { PF = pf0; typeFillPlan = tfp0; }
    return out;
  });
  const OFF = "proj=Projection order (default)|value=Sim value (previous)", ON = "cv=Contest value (default)|proj=Projection order (previous)|value=Sim value (previous)";
  check("at load the select follows the switch (now " + (R.load.on ? "on" : "off") + "): off, Fill order as before; on, Contest value first and selected",
        R.load.on ? R.load.opts.join("|") === ON && R.load.def === "cv" && R.load.live : R.load.opts.join("|") === OFF && R.load.def === "proj" && !R.load.live, JSON.stringify(R.load));
  check("switch off (fillCVOff): FILL_CV off, Fill order as before (Projection order (default), Sim value (previous)), contest value not live",
        R.ui0.on === false && R.ui0.opts.join("|") === OFF && !R.ui0.live, JSON.stringify(R.ui0));
  check("switch off: the build records fillRank proj, no type record carries an order, no fill line says contest value, a refill repeats",
        R.offRank === "proj" && !R.offOrder && !R.offMsg && R.offSame, JSON.stringify([R.offRank, R.offOrder, R.offMsg, R.offSame]));
  check("switch on: Contest value added once, first and selected; Projection order (previous) and Sim value (previous) kept",
        R.ui1.opts.join("|") === ON && R.ui1.def === "cv" && R.ui1.live, JSON.stringify(R.ui1));
  check("switch on, Fill order on Projection order: byte-for-byte the switch-off fill (portfolios, fill lines, every typeFillPlan call)", R.projSame, "");
  check("contest value: the build records fillRank cv, each type record order cv, the summary says contest value, the fill lines name it",
        R.cvRank === "cv" && R.cvOrder.length && R.cvOrder.every(x => x === "cv") && / · order contest value$/.test(R.cvSum) && / · order projection$/.test(R.offSum) && R.cvMsg.every(Boolean),
        JSON.stringify([R.cvRank, R.cvOrder, R.cvSum, R.cvMsg]));
  check("only the order: each type's typeFillPlan gets the same candidate set, sizes, U and options as projection order (" + R.calls.join(" / ") + " calls)", R.sameInputs && R.calls[0] > 0, "");
  check("the order is the contest value key recomputed independently (per contest sim, roi greedy for its entries, added payout, summed; ties by projection)",
        R.keyCheck.length && R.keyCheck.every(x => x === "ok"), JSON.stringify(R.keyCheck));
  check("every hard limit holds under contest value: the rules, one lineup per contest, the entries, Min unique, Max contests per lineup, Max exposure",
        R.limits.length === 0, JSON.stringify(R.limits));
  // entries filled can differ (the order meets the caps differently: on the fixture the PUJ fills 10 of 10 by contest value, 9 by
  // projection), so the record is shown, not checked; the U target must not
  check("U per type as projection order (type, U proj / cv, entries proj / cv: " + R.recCmp.map(x => x[0] + " " + x[1] + "/" + x[2] + " " + x[3] + "/" + x[4]).join(", ") + ")",
        R.recCmp.length && R.recCmp.every(x => x[1] === x[2]), JSON.stringify(R.recCmp));
  check("a contest value refill repeats", R.cvRepeat, "");
  check("not a no-op: contest value moves " + R.moved.join(", "), R.moved.length > 0, "");
  check("contests outside the per-type fill unchanged", R.outside, "");
  check("NBA and the switch off: contest value not live", R.nba === false && R.offAgain === false, JSON.stringify([R.nba, R.offAgain]));
  check("no page errors", !errors.length, errors.join(" | "));
  passes.forEach(p => console.log("PASS " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  await ctx.close();
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
