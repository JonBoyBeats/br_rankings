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
        JSON.stringify(ui.opts) === JSON.stringify(["stand:Contest standings (default)", "own:Projected ownership (previous; no standings)"]) && ui.run === "Late swap" && /standings/.test(ui.note), JSON.stringify(ui));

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
    const hcs = [], run0 = DKSwap.run; DKSwap.run = function (o) { hcs.push(o.hc); return run0(o); };
    const msg = await swapRun(); DKSwap.run = run0;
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
    const log = JSON.parse(localStorage.getItem("dkcbb-swaplog:" + slate.draft_group_id) || "[]").pop() || {};
    const o = { msg, pend: !!SWAP.pend, shown: !$("swapUp").hidden, btn: !!$("swapUploaded"), same: SWAP.ent.rows.find(r => r.entryId === p.entryId).ids.join() === before,
                logField: log.field, logHc: "hc" in log, logStand: log.stand };
    $("swapUploaded").click();
    o.moved = SWAP.ent.rows.find(r => r.entryId === p.entryId).ids.join() === p.next.join() && !SWAP.pend && $("swapUp").hidden;
    return o;
  });
  check("an export waits for Uploaded ✓ (the state as it was), the tap moves it to the export", !up.none && up.pend && up.shown && up.btn && up.same && up.moved &&
        /then tap Uploaded/.test(up.msg), JSON.stringify(up));
  check("the swap log records the field (own) and no haircut", up.logField === "own" && !up.logHc && Array.isArray(up.logStand), JSON.stringify(up));
  check("no page errors", errors.length === 0, JSON.stringify(errors));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
