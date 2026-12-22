// NBA late swap, both fields (2026-12-11, batch 3.2): dk.html?sport=nba on the NBA guard's slate (tests/nba_guard_fixture,
// public DraftKings data) with a MADE-UP ETR file. Checks: Contest standings is NBA's default and Projected ownership is
// offered beside it (the Field box shown, no longer forced and hidden); Projected ownership runs every contest of the
// entries file with no standings, its field at the contest's size; no display haircut in NBA (CBB's SWAP_HC 7.17 is not
// passed, the note never names it, the swap log carries no hc) while the log records the field; an export waits for
// Uploaded ✓ as in CBB, the tap moving the state; the run with standings selected is the NBA guard's
// (tests/dk_nba_guard.js), not repeated here.
//   node tests/dk_nba_lateswap.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "nba_guard_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "nbals-")), { viewport: { width: 1440, height: 1000 }, timezoneId: "UTC" });
  const pg = await ctx.newPage(), errors = [];
  await pg.clock.setFixedTime(new Date("2026-12-10T22:00:00Z"));
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/raw\.githubusercontent|api\.github\.com|site\.api\.espn\.com|dk_cbb|cbb_news|gate\.json|own_watch|field_fit|lab\.json|bank_noise|nba_noise|noise\.json|triangulation|own_va/,
    r => r.fulfill({ status: 404, body: "" }));
  await pg.route(/dk_nba_latest/, r => r.fulfill({ path: path.join(FIX, "dk_nba_slate.json"), contentType: "application/json" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html") + "?sport=nba");
  await pg.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0, null, { timeout: 60000 });

  const ui = await pg.evaluate(() => { showStep("swap"); const f = $("swapField");
    return { cbb: CBB_ONLY, field: f.value, shown: !f.closest("label").hidden, opts: [...f.options].map(o => o.value + ":" + o.textContent), standShown: !$("swapStandF").hidden,
             run: $("swapRun").textContent, note: $("swapNote").textContent, b5: swapB5() }; });
  check("NBA: Contest standings is the default, Projected ownership offered beside it (the Field box shown)", !ui.cbb && ui.field === "stand" && ui.shown && !ui.b5 && ui.standShown &&
        JSON.stringify(ui.opts) === JSON.stringify(["stand:Contest standings (default)", "own:Projected ownership (previous; no standings)"]) && ui.run === "LATE SWAP" && /standings/.test(ui.note), JSON.stringify(ui));

  // a made-up ETR file and the field, then an entries file of 4 field lineups (made-up 8-digit entry IDs) in two contests
  await pg.evaluate(() => {
    NBA_FIELD.n = 100; NBA_FIELD.pool = 150;
    const L = ["Player,DKName,Team,DKSlateID,FPTS,ProjOwn,Ceiling,Scenario"];
    rows.forEach((r, i) => { const fp = Math.max(0, Math.round(100 * (r.dk_avg || 0) * (1 + 0.2 * Math.sin(i))) / 100);
      L.push([r.name, r.name, r.team, r.id, fp.toFixed(2), (Math.min(60, fp * fp / 40)).toFixed(1), (fp * 1.35).toFixed(2), "Default"].join(",")); });
    etrIngest(L.join("\n") + "\n", "etr_test.csv");
  });
  await pg.waitForFunction(() => { const F = fieldDoc.slates[String(slate.draft_group_id)]; return F && F.field && F.field.length; }, null, { timeout: 120000 });
  const own = await pg.evaluate(async () => {
    const by = {}; rows.forEach(r => { by[r.id] = r; });
    const F = fieldDoc.slates[String(slate.draft_group_id)], cx = ctx(), cs = slate.contests.slice(0, 2);
    const ent = ["Entry ID,Contest Name,Contest ID,Entry Fee," + DKSim.SLOTS.join(",") + ",,Instructions"];
    F.field.slice(0, 4).forEach((L, k) => { const c = cs[k % 2], ids = DKSim.assign(cx, L);
      ent.push([String(90000001 + k), '"' + c.name + '"', c.id, "$" + c.entry_fee].concat(ids.map(id => by[id].name + " (" + id + ")")).join(",") + ","); });
    SWAP.ent = DKSwap.parseEntries(ent.join("\n") + "\n"); SWAP.entText = ent.join("\n") + "\n"; SWAP.stand = []; SWAP.pend = null;
    const f = $("swapField"); f.value = "own"; f.dispatchEvent(new Event("change"));
    const ui2 = { b5: swapB5(), standHidden: $("swapStandF").hidden, chalkHidden: $("swapChalkF").hidden, note: $("swapNote").textContent };
    $("swapAt").value = "2026-12-11T03:10"; $("swapNights").value = 200; $("swapOnly").value = "";
    const hcs = [], run0 = swapJobsRun; swapJobsRun = function (jobs) { jobs.forEach(j => j.os.forEach(o => hcs.push(o.hc))); return run0(jobs); };   // NBA's runs go to workers (2026-12-19)
    const msg = await swapRun(); swapJobsRun = run0;
    return { ui2, msg, n: SWAP.res.length, Ns: SWAP.res.map(p => [p.cid, p.N]), sizes: cs.map(c => [String(c.id), c.size]), hcs, withSwap: SWAP.res.filter(p => p.steps.length).length };
  });
  check("Projected ownership: the standings box and the chalk choice hidden, the morning note", own.ui2.b5 && own.ui2.standHidden && own.ui2.chalkHidden && /entries file in the morning/.test(own.ui2.note), JSON.stringify(own.ui2));
  check("Projected ownership: every entry of the entries file run with no standings, each contest's field at its size",
        own.n === 4 && own.Ns.every(([cid, N]) => own.sizes.some(([c, s]) => c === cid && s === N)) && /the field drawn from projected ownership/.test(own.msg), JSON.stringify(own));
  check("no display haircut in NBA: hc 0 to every run, the note doesn't name it", own.hcs.length === 2 && own.hcs.every(h => h === 0) && !/pts lower/.test(own.msg), JSON.stringify([own.hcs, own.msg]));

  // an export: it waits for Uploaded ✓ (NBA as CBB), the log records the field and carries no hc
  const up = await pg.evaluate(() => {
    try { localStorage.removeItem("dkcbb:swapUpDay"); } catch (e) {}
    const p = SWAP.res.find(q => q.steps.length) || SWAP.res[0];
    if (!p.steps.length) return { none: true };
    SWAP.acc = {}; SWAP.acc[p.entryId] = 1;
    const before = SWAP.ent.rows.find(r => r.entryId === p.entryId).ids.join(), msg = swapExport();
    const log = (store("dkcbb-swaplog:" + slate.draft_group_id) || []).slice(-1)[0] || {};
    const o = { msg, pend: !!SWAP.pend, shown: !$("swapUp").hidden, btn: !$("swapUploaded").hidden, same: SWAP.ent.rows.find(r => r.entryId === p.entryId).ids.join() === before,
                logField: log.field, logHc: "hc" in log, logStand: log.stand };
    $("swapUploaded").click();
    o.moved = SWAP.ent.rows.find(r => r.entryId === p.entryId).ids.join() === p.next.join() && !SWAP.pend && $("swapUploaded").hidden && /^Uploaded \u2713 /.test($("swapUp").textContent);        // 2026-12-22: the button gives way to a plain status at the top
    return o;
  });
  check("an export waits for Uploaded ✓ (the state as it was), the tap moves it to the export", !up.none && up.pend && up.shown && up.btn && up.same && up.moved &&
        /then tap Uploaded/.test(up.msg), JSON.stringify(up));
  check("the swap log records the field (own) and no haircut", up.logField === "own" && !up.logHc && Array.isArray(up.logStand), JSON.stringify(up));
  // no two of our entries in one contest the same lineup (2026-12-12, the late swap audit; DKSwap.run is NBA's too): three entries
  // one player apart, the odd player the slot's least-owned affordable one, so alone each one's best swap lands on the same
  // lineup; run together, no two end the same and the passed-over swaps are named
  const dup = await pg.evaluate(() => {
    const by = {}; rows.forEach(r => { by[r.id] = r; });
    const F = fieldDoc.slates[String(slate.draft_group_id)], cx = ctx(), c = slate.contests[0], at = Date.parse("2026-12-11T03:10Z"), isSt = id => Date.parse(by[id].game_start || "") < at;
    const sr = rows.map(r => ({ id: r.id, team: r.team, game: r.game, status: r.status || "", miss_dk: r.miss_dk, proj: r.status === "Out" ? 0 : proj(r) }));
    const ids = sr.map(r => r.id), nights = [], cs = { rows: sr, proj: r => r.proj, random: DKSim.seeded(7) };
    for (let k = 0; k < 200; k++) { const pp = DKSim.nightPoints(cs, fieldDoc.z, 1); nights.push(ids.map(id => pp[id] || 0)); }
    const table = {}; (c.payouts || []).forEach(p => { for (let q = p[0]; q <= p[1]; q++) table[q] = p[2]; });
    const seed = () => DKSim.seeded(21), own = swapOwn(at), base = { by, own, field: 120, plays: {}, roster: {}, at, nights, ids, table, M: 6, maxSwaps: 1, chalk: 1 };
    const run = ours => DKSwap.run(Object.assign({ random: seed(), ours }, base));
    const key = x => x.slice().sort().join(), sal = x => x.reduce((t, id) => t + by[id].salary, 0);
    let r0 = null, sw0 = null;
    for (let j = 0; j < F.field.length && !sw0; j++) { const r = { entryId: "90000101", contestId: String(c.id), ids: DKSim.assign(cx, F.field[j]) }; const p = run([r]).proposals[0]; if (p.steps.length) { r0 = r; sw0 = p.steps[0].swap; } }
    if (!sw0) return { none: true };
    const k0 = r0.ids.indexOf(sw0[0]), room = DKSwap.CAP - sal(r0.ids) + by[sw0[0]].salary;
    const cheap = rows.filter(r => !isSt(r.id) && r.status !== "Out" && r0.ids.indexOf(r.id) < 0 && r.id !== sw0[1] && DKSwap.fits(DKSwap.SLOTS[k0], r) && r.salary <= room)
      .sort((a, b) => (own[a.id] || 0) - (own[b.id] || 0) || a.salary - b.salary).slice(0, 2);
    const three = [r0].concat(cheap.map((r, j) => Object.assign({}, r0, { entryId: "9000010" + (j + 2), ids: r0.ids.map((x, k) => k === k0 ? r.id : x) })));
    const solo = three.map(r => run([r]).proposals[0]), R3 = run(three).proposals;
    return { n: cheap.length, conv: solo.every(p => p.steps.length === 1 && key(p.steps[0].ids) === key(solo[0].steps[0].ids)), fin: R3.map(p => key(p.next)), first: key(solo[0].next),
             skip: R3.map(p => (p.skipped || []).map(k => [k.why.kind, k.why.with, k.swap.join(">")])), soloSw: solo.map(p => p.steps.map(x => x.swap.join(">"))) };
  });
  check("NBA: alone, each of 3 entries' best swap lands on the same lineup; together, no two end the same, the first takes it, the others' swaps passed over (dup)",
        !dup.none && dup.n === 2 && dup.conv && new Set(dup.fin).size === 3 && dup.fin[0] === dup.first &&
        dup.skip[0].length === 0 && dup.skip.slice(1).every((s, j) => s.length === 1 && s[0][0] === "dup" && s[0][1] === "90000101" && s[0][2] === dup.soloSw[j + 1][0]), JSON.stringify(dup));
  /* the speed-up (2026-12-19, the hub): the contests' runs in Web Workers give the same proposals as run in place (no workers);
     the progress bar ends full; with the time budget spent, every entry is kept as entered and the note says so */
  const sp = await pg.evaluate(async () => {
    const key = () => SWAP.res.map(p => p.entryId + ":" + p.steps.map(x => x.swap.join(">")).join(",") + ":" + p.cur.ev.toFixed(6)).join("|");
    const W0 = window.Worker; let made = 0; window.Worker = function (u) { made++; return new W0(u); };
    await swapRun(); const a = key(), pr = $("swapProg"), bar = pr ? [pr.value, pr.max] : null, workers = made;
    window.Worker = undefined; await swapRun(); const b = key();
    window.Worker = W0; const B0 = SWAP_BUDGET_MS; SWAP_BUDGET_MS = -1; const msg = await swapRun(); SWAP_BUDGET_MS = B0;
    return { workers, same: a === b, n: SWAP.res.length, a, b, bar, late: SWAP.res.every(p => p.late && !p.steps.length), msg };
  });
  check("NBA speed-up: the runs in workers propose exactly what the runs in place do; the progress bar ends full (one run per contest and entry here: Projected ownership)", sp.workers > 0 && sp.same && sp.a.length > 0 &&
        sp.bar && sp.bar[0] === sp.bar[1] && sp.bar[1] === sp.n, JSON.stringify(sp));
  check("NBA speed-up: the time budget spent, every entry kept as entered, the note says so", sp.late && /4 entries kept as entered: the \d+-minute time budget ran out/.test(sp.msg), JSON.stringify(sp.msg));
  check("no page errors", errors.length === 0, JSON.stringify(errors));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
