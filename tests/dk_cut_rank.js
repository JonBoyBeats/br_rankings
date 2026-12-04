// The cut's rank (2026-12-04, the operator; BRR CUT/FILL C6 / C3): Cash % by default, Board value (previous) selectable.
// Checks the select, the build's cut.rank, and DKSim.cutPool's cash ranking against the C3 definition (each lineup's sim
// cash % in each contest, weighted by our entries in it, ties by bank order), recomputed here from the same nights.
//   node tests/dk_cut_rank.js
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.join(__dirname, ".."), FIX = path.join(__dirname, "dk_fixture");
const passes = [], fails = [];
const check = (name, ok, info) => (ok ? passes : fails).push(name + (ok ? "" : " :: " + (info || "")));

async function routes(pg) {
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
}

(async () => {
  const ctx0 = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "cutrank-")), { viewport: { width: 1440, height: 1000 } });
  const pg = await ctx0.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await routes(pg);
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  const sel = await pg.evaluate(() => ({ v: $("cutRank").value, opts: [...$("cutRank").options].map(o => o.value) }));
  check("cut rank: Cash % is the default, Board value (previous) selectable", sel.v === "cash" && sel.opts.join() === "cash,board", JSON.stringify(sel));
  const kp = await pg.evaluate(() => ({ v: $("cutKeep").value, dv: $("cutKeep").defaultValue, ac: $("cutKeep").getAttribute("autocomplete") }));
  check("keep: 2,000 by default on load (adopted 2026-12-04), and a typed value is not restored by the browser (autocomplete off)", kp.v === "2000" && kp.dv === "2000" && kp.ac === "off", JSON.stringify(kp));

  // a small bank (Autopilot v2 at test sizes) and two entered contests
  const cids = await pg.evaluate(() => {
    const cs = slate.contests.filter(c => c.payouts && document.querySelector('#entriesBox input[data-cid="' + c.id + '"]')).slice(0, 2);
    cs.forEach((c, k) => { const i = document.querySelector('#entriesBox input[data-cid="' + c.id + '"]'); i.value = k ? 1 : 3;
      i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); });
    return cs.map(c => String(c.id));
  });
  await pg.click('#stepBar button[data-step="bank"]'); await pg.evaluate(() => { $("apBox").open = true; });
  await pg.evaluate(() => { AP2.small = { base: 60, bust: 12, shock: 12 }; AP2.big = { base: 60, bust: 12, shock: 12 }; });
  await pg.click("#apRun");
  await pg.waitForFunction(() => !apRun.on && /Autopilot: /.test($("apStatus").textContent), null, { timeout: 300000 });

  const run = await pg.evaluate(async () => {
    $("cutKeep").value = 30; $("cutNights").value = 300;
    $("cutRank").value = "cash"; const m1 = await runCut(); const s1 = Object.assign({}, CUT.settings), d1 = buildDoc().cut, a1 = buildDoc().cut_state.bankAt;
    $("cutRank").value = "board"; const m2 = await runCut(); const s2 = Object.assign({}, CUT.settings), d2 = buildDoc().cut, a2 = buildDoc().cut_state.bankAt;
    $("cutRank").value = "cash";
    return { m1, m2, s1, s2, d1, d2, a1, a2, n: BANK.lineups.length };
  });
  check("cut rank: a cash cut records rank \"cash\" in the cut settings and the build (cut.rank) and the bank as cut (cut_state.bankAt, for the nightly shadow), and says so",
        run.s1.rank === "cash" && run.d1 && run.d1.rank === "cash" && /Ranked by sim cash %/.test(run.m1) && run.a1 === run.n, JSON.stringify({ s1: run.s1, d1: run.d1, m1: run.m1 }));
  check("keep: every cut records keep_prev 1000 (PREVIOUS, the nightly keep-1,000 shadow) beside the Keep it ran at, in the settings and the build",
        run.s1.keep_prev === 1000 && run.d1.keep_prev === 1000 && run.s1.keep === 30 && run.s2.keep_prev === 1000, JSON.stringify({ s1: run.s1, s2: run.s2 }));
  check("cut rank: Board value (previous) records no rank and no bankAt (as every build before 2026-12-04) and its message is unchanged",
        !("rank" in run.s2) && run.d2 && !("rank" in run.d2) && !/cash %/.test(run.m2) && run.a2 === undefined, JSON.stringify({ s2: run.s2, d2: run.d2, a2: run.a2 }));

  // the ranking against the C3 definition: one round of cutting (cut 50%, keep half), the first round's nights recomputed
  const def = await pg.evaluate(async cids => {
    const F = fieldOf(), cs = cids.map(id => slate.contests.find(c => String(c.id) === id)), ns = { [cids[0]]: 3, [cids[1]]: 1 };
    const contests = cs.map(c => ({ contest: c, n: ns[String(c.id)] }));
    const bank = BANK.lineups, N = bank.length, keep = Math.ceil(N / 2), nights = 200, seed = 4242;
    const res = await DKSim.cutPool(Object.assign(ctx(), { random: DKSim.seeded(seed) }), bank, contests, F.field, fieldDoc.z, keep, 0.5, nights, null, null, { mode: "merit", rank: "cash" });
    // C3's cash arm: each lineup's cash nights in each contest over the round, entry-weighted, ties by bank order
    const sim = DKSim.simulate(Object.assign(ctx(), { random: DKSim.seeded(seed) }), bank, F.field, fieldDoc.z, { size: F.field.length + 1, payouts: [] }, 1, nights);
    const W = contests.reduce((a, c) => a + c.n, 0), sc = bank.map(() => 0);
    contests.forEach(c => {
      const pay = DKSim.payTable(c.contest), w = Math.max(0, (c.contest.size || 0) - c.n) / F.field.length;
      for (let k = 0; k < N; k++) { let h = 0; const ties = sim.tieSplit ? sim.dup[k] * w : 0;
        for (let s = 0; s < nights; s++) if (DKSim.placePay(pay, 1 + sim.fa[k * nights + s] * w, ties) > 0) h++;
        sc[k] += c.n * h / nights / W; }
    });
    const order = bank.map((L, i) => i).sort((a, b) => sc[b] - sc[a] || a - b), kept = [];
    const near = i => kept.some(j => bank[j].ids.filter(id => bank[i].ids.indexOf(id) >= 0).length >= 7);
    for (const i of order) { if (kept.length >= keep) break; if (!near(i)) kept.push(i); }
    const board = await DKSim.cutPool(Object.assign(ctx(), { random: DKSim.seeded(seed) }), bank, contests, F.field, fieldDoc.z, keep, 0.5, nights, null, null, { mode: "merit" });
    return { got: res.keep, want: kept, rounds: res.rounds.length, cashFn: typeof res.cash, boardCash: typeof board.cash, overlap: board.keep.filter(i => res.keep.indexOf(i) >= 0).length, keep };
  }, cids);
  check("cut rank: DKSim.cutPool's cash rank matches the C3 definition (entry-weighted sim cash %, ties by bank order) on the fixture, kept order included",
        JSON.stringify(def.got) === JSON.stringify(def.want) && def.cashFn === "function" && def.boardCash === "undefined",
        JSON.stringify({ got: def.got.slice(0, 12), want: def.want.slice(0, 12), rounds: def.rounds }));
  check("cut rank: the two ranks keep different lineups on the fixture (" + def.overlap + " of " + def.keep + " shared)", def.overlap < def.keep, "");
  check("no page errors", errors.length === 0, errors.join(" | "));
  await ctx0.close();
  passes.forEach(p => console.log("ok   " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
