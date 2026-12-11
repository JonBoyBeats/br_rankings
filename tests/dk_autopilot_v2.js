// Autopilot v2 (2026-12-03, the operator; version bank-2026-12-03-apv2): the default, three steps (AP2 base / bust /
// shock) sized by the slate's games, on the clean pool (not Out, PUNT_MIN+ projected minutes, hand excludes kept; no
// scan floors or caps; the team write-ups' rule and cap left the page 2026-12-11), at bank noise 0.20 / projection noise 0.5; the state exactly as
// before after the run; "Autopilot (previous)" still selectable. And DKSim.v2Night (the pointed nights) in node.
//   node tests/dk_autopilot_v2.js
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.join(__dirname, ".."), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }

// ---- v2Night (node) ----
const S = require(path.join(ROOT, "dk_sim.js"));
{
  const z = Array.from({ length: 1000 }, (_, i) => (i - 500) / 250), rows = [{ id: "a", status: "", min: 10, miss_dk: 5 }, { id: "b", status: "", min: 30, miss_dk: 5 }];
  const cx = { rows, proj: r => 20, random: S.seeded(7) }, lowMax = z.slice().sort((x, y) => x - y)[149];
  const ob = { z, nightS: 1, v2: { type: "bust", ids: ["a", "b"] } }, seen = {};
  let okB = true;
  for (let k = 0; k < 40; k++) { const n = { a: 99, b: 99 }; S.v2Night(cx, ob, n); const id = n.a !== 99 ? "a" : "b"; seen[id] = 1;
    if (!(n[id] <= Math.max(0, 20 + lowMax * 5) + 1e-9) || (n.a !== 99 && n.b !== 99)) okB = false; }
  check("v2Night bust: one player a night, round robin, his night from the bottom 15% of z", okB && seen.a && seen.b);
  const om = { z: Array(10).fill(0), nightS: 1, v2: { type: "minutes", ids: ["a"], bump: 12, min: { a: 10 } } }, n2 = { a: 0 };
  S.v2Night(cx, om, n2);
  check("v2Night minutes: projection x (min + 12) / min (z 0: 20 x 22/10 = 44)", Math.abs(n2.a - 44) < 1e-9, n2.a);
  const n3 = { a: 5 }; S.v2Night(cx, { z, v2: { type: "bust", ids: [] } }, n3);
  check("v2Night: no ids, nothing changed", n3.a === 5);
}

async function routes(pg) {
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
}
const SNAP = () => JSON.stringify(["rules", "floor", "cap", "scanSet", "gameFloors", "lock", "excl"].map(k => state[k]));

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "apv2-")), { viewport: { width: 1440, height: 1000 } });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await routes(pg);
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  await pg.click('#stepBar button[data-step="bank"]'); await pg.evaluate(() => { $("apBox").open = true; });

  const d = await pg.evaluate(() => ({ ver: $("apVer").value, plan: apPlan(apOpts(), {}).map(s => s.tag + ":" + s.n), games: apGames().length, prevHidden: $("apPrevGrid").hidden }));
  const want = d.games >= 4 ? ["AP2 base:8500", "AP2 bust:1000", "AP2 shock:500"] : ["AP2 base:3500", "AP2 bust:1000", "AP2 shock:500"];
  check("default is v2: base / chalk busts / minutes shocks sized by the slate's games (3 or fewer 5,000; 4+ 10,000)", d.ver === "v2" && d.plan.join() === want.join() && d.prevHidden, JSON.stringify(d));
  const sz = await pg.evaluate(() => { const g = window.apGames, out = {}; window.apGames = () => ["a", "b", "c"]; out.s = apV2Sizes(); window.apGames = () => ["a", "b", "c", "d"]; out.b = apV2Sizes(); window.apGames = g; return out; });
  check("sizes: 3 games 3,500 + 1,000 + 500; 4 games 8,500 + 1,000 + 500", JSON.stringify(sz) === JSON.stringify({ s: { base: 3500, bust: 1000, shock: 500 }, b: { base: 8500, bust: 1000, shock: 500 } }), JSON.stringify(sz));

  // the clean pool: any default-pool out with 8+ minutes comes in (none since 2026-12-11: the default pool is the punt rule
  // alone); under 8, Out and hand excludes stay out
  const pool = await pg.evaluate(() => {
    const live = rows.filter(r => r.status !== "Out");
    const deep = live.filter(r => r.deepOut && apMin(r) >= PUNT_MIN), punt = live.filter(r => apMin(r) < PUNT_MIN && !state.deepIn[r.id]);
    const x = live.filter(r => apMin(r) >= PUNT_MIN && !r.deepOut)[0]; state.excl[x.id] = 1;
    const out = { deepIn: deep.every(apV2In), deepN: deep.length, puntOut: punt.every(r => !apV2In(r)), puntN: punt.length, exclOut: !apV2In(x), outOut: rows.filter(r => r.status === "Out").every(r => !apV2In(r)) };
    delete state.excl[x.id]; return out; });
  check("clean pool: 8+ minute players the default rules leave out come in; under 8, Out and hand-excluded stay out", pool.deepIn && pool.puntOut && pool.exclOut && pool.outOut && pool.puntN > 0, JSON.stringify(pool));

  // a run at small sizes: tags, noise, the state untouched, the clean pool only, no scan floors
  await pg.evaluate(() => {
    AP2.small = { base: 30, bust: 12, shock: 12 }; AP2.big = { base: 30, bust: 12, shock: 12 };
    const r = rows.filter(r => usable(r)).sort((a, b) => proj(b) - proj(a));
    state.floor[r[0].id] = 20; state.cap[r[1].id] = 40; save(); renderRules(); renderPlayers();
    window.__wu = JSON.stringify(capsAll()); window.__deep = JSON.stringify(rows.map(r => !!r.deepOut));
  });
  const before = await pg.evaluate(SNAP);
  await pg.click("#apRun");
  await pg.waitForFunction(() => !apRun.on && /Autopilot: /.test($("apStatus").textContent), null, { timeout: 300000 });
  const res = await pg.evaluate(() => {
    const tags = {}, bad = []; BANK.tags.forEach((ts, i) => ts.forEach(t => { tags[t] = (tags[t] || 0) + 1; }));
    BANK.lineups.forEach(L => L.ids.forEach(id => { const r = byId(id); if (!apV2In(r)) bad.push(r.name); }));
    const tr = BANK.tagRules["AP2 bust"] || {};
    return { tags, bad, st: $("apStatus").textContent, snap: JSON.stringify(["rules", "floor", "cap", "scanSet", "gameFloors", "lock", "excl"].map(k => state[k])),
             wu: JSON.stringify(capsAll()) === window.__wu, deep: JSON.stringify(rows.map(r => !!r.deepOut)) === window.__deep,
             noise: [tr.nightS, tr.projK, tr.ap2, (tr.ap2_ids || []).length, (BANK.tagRules["AP2 shock"] || {}).ap2],
             steps: (state.autopilot.steps || []).map(s => [s.tag, s.step, s.drawn]), doc: buildDoc().autopilot && buildDoc().autopilot.steps.length,
             floorsTag: BANK.tags.some(ts => ts.some(t => /SCANFLOOR/.test(t))) };
  });
  check("run: every lineup tagged AP2 base / bust / shock", res.tags["AP2 base"] > 0 && res.tags["AP2 bust"] > 0 && res.tags["AP2 shock"] > 0 && Object.keys(res.tags).every(t => /^AP2 /.test(t)), JSON.stringify(res.tags));
  check("run: only clean-pool players", res.bad.length === 0, res.bad.slice(0, 5).join());
  check("run: tag rules carry bank noise 0.20 / projection noise 0.5 and the step (busts on the top 8 owned)", res.noise[0] === 0.2 && res.noise[1] === 0.5 && res.noise[2] === "bust" && res.noise[3] === 8 && res.noise[4] === "shock", JSON.stringify(res.noise));
  check("run: rules, Min% / Max%, scan marks, locks, excludes byte-equal after; the Max% in force and the default pool back", res.snap === before && res.wu && res.deep);
  check("run: the build logs the three steps", res.doc === 3 && res.steps.map(s => s[1]).join() === "base,bust,shock", JSON.stringify(res.steps));
  check("run: no scan step, no scan floors", !res.floorsTag && !/[Ss]can/.test(res.steps.map(s => s[0]).join()));

  // Autopilot (previous) still there
  const picksV2 = await pg.evaluate(() => $("apPicks").hidden);
  await pg.evaluate(() => { $("apVer").value = "prev"; $("apVer").dispatchEvent(new Event("change")); });
  const pv = await pg.evaluate(() => ({ grid: $("apPrevGrid").hidden, picks: $("apPicks").hidden, plan: apPlan(apOpts(), {}).map(s => s.kind), ver: apOpts().ver }));
  check("Autopilot (previous) selectable: its steps and settings back", !pv.grid && pv.ver === "prev" && pv.plan.indexOf("v2") < 0 && pv.plan.indexOf("base") >= 0, JSON.stringify(pv));
  check("per-game picks review hidden under v2 (it ignores AP_PICKS), shown under previous", picksV2 === true && pv.picks === false, JSON.stringify({ picksV2, picksPrev: pv.picks }));
  check("no page errors", errors.length === 0, errors.join(" | "));
  await ctx.close();
  passes.forEach(p => console.log("ok   " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
