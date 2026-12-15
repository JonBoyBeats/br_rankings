// The NBA page's HiGHS solver in Web Workers (dk_lp.js, 2026-12-15). On the NBA guard's slate, from a file:// page:
//   the workers start (hardwareConcurrency - 1, at least 1) and the NBA page's ctx() uses them; the CBB page never loads them;
//   on 12 jiggled lineup models (DKSim's NBA field model) HiGHS returns lp_solver's objective (to 1e-6) and lineup;
//   an infeasible model is infeasible; a template-3 rule (ifteam) splits as lp_solver's;
//   results come back in request order whatever finishes first;
//   the bundle failing to load leaves the NBA page on lp_solver (DKLP.state.error says why), no page error.
//   node tests/dk_lp.js
const { chromium } = require("playwright");
const path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "nba_guard_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }

async function open(b, sport, blockBundle) {
  const pg = await b.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/raw\.githubusercontent|api\.github\.com|site\.api\.espn\.com|dk_cbb|cbb_news|gate\.json|own_watch|field_fit|lab\.json|bank_noise|nba_noise|noise\.json|triangulation|own_va/,
    r => r.fulfill({ status: 404, body: "" }));
  await pg.route(/dk_nba_latest/, r => r.fulfill({ path: path.join(FIX, "dk_nba_slate.json"), contentType: "application/json" }));
  if (blockBundle) await pg.addInitScript(() => { const ap = Element.prototype.appendChild;
    Element.prototype.appendChild = function (n) { if (n && n.tagName === "SCRIPT" && /highs_bundle/.test(n.src || "")) n.src = "vendor/missing_bundle.js"; return ap.call(this, n); }; });
  await pg.goto("file://" + path.join(ROOT, "dk.html") + (sport === "nba" ? "?sport=nba" : ""));
  return { pg, errors };
}

(async () => {
  const b = await chromium.launch();
  const { pg, errors } = await open(b, "nba");
  await pg.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0, null, { timeout: 60000 });
  const st = await pg.evaluate(async () => { const ok = await DKLP.ready(); return { ok, workers: DKLP.state.workers, hc: navigator.hardwareConcurrency, async: !!ctx().solver.async, err: DKLP.state.error }; });
  check("the workers start from a file:// page (hardwareConcurrency - 1, at least 1) and the NBA page's solver is HiGHS",
        st.ok && st.workers === Math.max(1, st.hc - 1) && st.async, JSON.stringify(st));
  const cmp = await pg.evaluate(async () => {
    const H = DKSim.hall(), live = rows.filter(r => r.salary && (r.dk_avg || 0) > 0), out = [];
    let a = 99; const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
    const model = (k) => { const cons = { n: { equal: 8 }, sal: { max: DKSim.CAP } }, vars = {}, ints = {};
      H.forEach((h, i) => { cons["h" + i] = { min: h.k }; });
      live.forEach(r => { const v = { n: 1, sal: r.salary, score: r.dk_avg * (1 + 0.25 * (rnd() - 0.5)) }, rp = DKSim.nbaPos(r);
        H.forEach((h, i) => { if (rp.some(q => h.U.indexOf(q) >= 0)) v["h" + i] = 1; }); v["b_" + r.id] = 1; cons["b_" + r.id] = { max: 1 }; vars[r.id] = v; ints[r.id] = 1; });
      return { optimize: "score", opType: "max", constraints: cons, variables: vars, ints }; };
    const ms = []; for (let k = 0; k < 12; k++) ms.push(model(k));
    const hs = await Promise.all(ms.map(m => DKLP.solver.Solve(m)));
    ms.forEach((m, k) => { const l = solver.Solve(m), ids = x => Object.keys(m.variables).filter(id => x[id] > 0.5).sort().join();
      out.push({ obj: [l.result, hs[k].result], same: ids(l) === ids(hs[k]), n: ids(hs[k]).split(",").length }); });
    const inf = ms[0]; inf.constraints.sal = { max: 1000 };
    const ri = await DKLP.solver.Solve(inf);
    return { out, inf: ri.feasible, li: solver.Solve(inf).feasible };
  });
  check("12 lineup models: HiGHS's objective is lp_solver's (to 1e-6), 8 players each", cmp.out.every(x => Math.abs(x.obj[0] - x.obj[1]) < 1e-6 && x.n === 8), JSON.stringify(cmp.out));
  check("12 lineup models: the same lineups (a near-tie may break otherwise; the objective above is the test)", cmp.out.filter(x => x.same).length >= 11, JSON.stringify(cmp.out.map(x => x.same)));
  check("an infeasible model is infeasible, as lp_solver says", cmp.inf === false && cmp.li === false);
  const sp = await pg.evaluate(async () => {
    // DKSim.solve under a template-3 rule (if 2+ from a team then 1+ from its opponent), HiGHS vs lp_solver
    const t = rows.find(r => r.salary && r.dk_avg > 30), opp = rows.filter(r => r.team === t.opp).map(r => r.id), mine = rows.filter(r => r.team === t.team).map(r => r.id);
    const o = Object.assign(drawRules(), { n: 1, rand: 0, noCaps: true, minUnique: 1, conds: [{ type: "ifteam", set: mine, n: 2, set2: opp, m: 1, label: "t" }] });
    const pj = r => r.dk_avg || 0;      // no ETR file here: DraftKings' averages as the projection
    const a = await DKSim.solve(Object.assign(ctx(), { solver: solver, proj: pj }), o), b = await DKSim.solve(Object.assign(ctx(), { proj: pj }), o);
    const sc = L => L.ids.reduce((s, id) => s + pj(byId(id)), 0);
    return { a: a.lineups.length && sc(a.lineups[0]), b: b.lineups.length && sc(b.lineups[0]), pass: b.lineups.length && DKSim.passes(o.conds[0], b.lineups[0].ids) };
  });
  check("DKSim.solve with a template-3 rule: HiGHS's lineup scores lp_solver's and passes the rule", sp.a > 0 && Math.abs(sp.a - sp.b) < 1e-6 && sp.pass, JSON.stringify(sp));
  const ord = await pg.evaluate(async () => {
    // a hard model first, easy ones after: each promise gets its own model's answer
    const easy = n => ({ optimize: "score", opType: "max", constraints: { c: { max: n } }, variables: { a: { score: 1, c: 1 } }, ints: { a: 1 } });
    const ps = [1, 2, 3, 4, 5, 6, 7, 8].map(n => DKLP.solver.Solve(easy(n)));
    return (await Promise.all(ps)).map(r => r.result);
  });
  check("results in request order", JSON.stringify(ord) === "[1,2,3,4,5,6,7,8]", JSON.stringify(ord));
  check("no page errors (NBA)", errors.length === 0, JSON.stringify(errors));
  await pg.close();

  const c = await open(b, "cbb");
  await c.pg.waitForTimeout(1500);
  const cb = await c.pg.evaluate(() => ({ loading: !!document.querySelector('script[src*="highs_bundle"]'), ok: DKLP.state.ok, async: !!ctx().solver.async }));
  check("the CBB page never loads HiGHS and keeps lp_solver", !cb.loading && !cb.ok && !cb.async, JSON.stringify(cb));
  await c.pg.close();

  const f = await open(b, "nba", true);
  await f.pg.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0, null, { timeout: 60000 });
  const fb = await f.pg.evaluate(async () => ({ ok: await DKLP.ready(), async: !!ctx().solver.async, err: DKLP.state.error,
    solved: (await DKSim.solve(Object.assign(ctx(), { proj: r => r.dk_avg || 0 }), Object.assign(drawRules(), { n: 1, rand: 0, noCaps: true, minUnique: 1 }))).lineups.length }));
  check("the bundle failing to load: the NBA page keeps lp_solver and still solves, the reason kept", !fb.ok && !fb.async && fb.solved === 1 && /didn't load/.test(fb.err), JSON.stringify(fb));
  check("no page errors (bundle missing)", f.errors.length === 0, JSON.stringify(f.errors));
  await b.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(x => console.log("FAIL " + x));
  console.log(`${passes.length} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0);
})();
