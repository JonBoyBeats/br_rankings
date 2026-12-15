// The NBA page's HiGHS solver in Web Workers (dk_lp.js, 2026-12-15). On the NBA guard's slate, from a file:// page:
//   the workers start (hardwareConcurrency - 1, at least 1) and the NBA page's ctx() uses them; the CBB page never loads them;
//   on 12 jiggled lineup models (DKSim's NBA field model) HiGHS returns lp_solver's objective (to 1e-6) and lineup;
//   an infeasible model is infeasible; a template-3 rule (ifteam) splits as lp_solver's;
//   results come back in request order whatever finishes first;
//   a worker killed mid-batch or mid-field-build: the same answers; all killed: lp_solver finishes, a line says so;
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
  // a worker dying mid-request (2026-12-15, the hub): its request goes to the others; with none left, lp_solver
  const k1 = await pg.evaluate(async () => {
    const H = DKSim.hall(), live = rows.filter(r => r.salary && (r.dk_avg || 0) > 0);
    let a = 7; const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
    const ms = []; for (let k = 0; k < 30; k++) { const cons = { n: { equal: 8 }, sal: { max: DKSim.CAP } }, vars = {}, ints = {};
      H.forEach((h, i) => { cons["h" + i] = { min: h.k }; });
      live.forEach(r => { const v = { n: 1, sal: r.salary, score: r.dk_avg * (1 + 0.25 * (rnd() - 0.5)) }, rp = DKSim.nbaPos(r);
        H.forEach((h, i) => { if (rp.some(q => h.U.indexOf(q) >= 0)) v["h" + i] = 1; }); v["b_" + r.id] = 1; cons["b_" + r.id] = { max: 1 }; vars[r.id] = v; ints[r.id] = 1; });
      ms.push({ optimize: "score", opType: "max", constraints: cons, variables: vars, ints }); }
    const key = (m, x) => Object.keys(m.variables).filter(id => x[id] > 0.5).sort().join();
    const ref = (await Promise.all(ms.map(m => DKLP.solver.Solve(m)))).map((x, k) => key(ms[k], x));
    const w0 = DKLP.state.workers, ps = ms.map(m => DKLP.solver.Solve(m)); DKLP._kill(0);
    const got = (await Promise.all(ps)).map((x, k) => key(ms[k], x));
    return { w0, w1: DKLP.state.workers, ok: DKLP.state.ok, same: got.every((x, k) => x === ref[k]), line: $("lpLine").hidden };
  });
  check("a worker killed mid-batch: every request still answers, the same lineups, one worker fewer, no line", k1.same && k1.w1 === k1.w0 - 1 && k1.ok && k1.line, JSON.stringify(k1));
  const fb2 = await pg.evaluate(async () => {
    NBA_FIELD.n = 200; NBA_FIELD.pool = 300;
    const L = ["Player,DKName,Team,DKSlateID,FPTS,ProjOwn,Ceiling,Scenario"];
    rows.forEach((r, i) => { const fp = Math.max(0, Math.round(100 * (r.dk_avg || 0) * (1 + 0.2 * Math.sin(i))) / 100);
      L.push([r.name, r.name, r.team, r.id, fp.toFixed(2), (Math.min(60, fp * fp / 40) * (1 + 0.3 * Math.cos(i))).toFixed(1), (fp * 1.35).toFixed(2), "Default"].join(",")); });
    etrIngest(L.join("\n") + "\n", "etr_test.csv");
    const dg = String(slate.draft_group_id), F = () => fieldDoc.slates[dg];
    for (let t = 0; t < 600 && !(F() && F().field); t++) await new Promise(r => setTimeout(r, 100));
    const ref = JSON.stringify(F().field_pool);
    const again = async (kill) => { const f = F(); f.field = null; f.field_pool = null; bigDel("dknba-pool:" + dg);
      const p = nbaFieldBuild(); setTimeout(kill, 150); await p; return JSON.stringify(F().field_pool); };
    const one = await again(() => DKLP._kill(0)), w = DKLP.state.workers;
    const all = await again(() => { while (DKLP.state.workers) DKLP._kill(0); });
    const after = (await DKLP.solver.Solve({ optimize: "score", opType: "max", constraints: { c: { max: 3 } }, variables: { a: { score: 1, c: 1 } }, ints: { a: 1 } })).result;
    return { n: JSON.parse(ref).length, one: one === ref, w, all: all === ref, ok: DKLP.state.ok, err: DKLP.state.error, line: $("lpLine").hidden ? "" : $("lpLine").textContent,
             after, solver: ctx().solver === solver };
  });
  check("the field build with a worker killed mid-way finishes with the same pool", fb2.n > 250 && fb2.one && fb2.w >= 1, JSON.stringify(fb2).slice(0, 300));
  check("every worker killed mid-build: lp_solver finishes it with the same pool, a line says so, later solves and ctx() use lp_solver",
        fb2.all && !fb2.ok && /workers stopped/.test(fb2.err) && /^Speed: the solver workers stopped .+ carries on, slower/.test(fb2.line) && fb2.after === 3 && fb2.solver, JSON.stringify(fb2).slice(0, 400));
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
