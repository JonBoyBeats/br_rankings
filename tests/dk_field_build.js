// Build field (2026-12-16, versions.csv field-2026-12-16-build-button): from the 12-16 slate the field builds only on the Build
// field tap; a file load or a mark doesn't rebuild it, and BANK / CUT / FILL are held with "Field is older than your marks:
// rebuild" when it isn't built or a mark (Out, X) or a projection changed after it was. Field build: Automatic (previous) and
// slates before 12-16 keep today's behaviour. Fixture slate (11-16) dated 12-16, the server's field file with params.fv on, the
// mirror's VA file with the fv set, made-up Gajewski points (fp_dk x 1 + 0.25 sin: no paid data), as tests/dk_field_wait.js.
//   node tests/dk_field_build.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const COEF = { c0: -26.704, b: { chalk_team: 0.498, big: 4.124, val_gj: 5.219, ou_c: 0.1318 }, from: 10, chalk: 15, big_pts: 10.0,
               layers: { gap: false, outlier: true, keep: 0.4, floor_from: 3.0, floor_coef: 1.5 }, version: "own-2026-12-12-field-view" };

(async () => {
  const morning = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_morning.json")));
  // the slate before its first lock (the lock gate): its first game six hours on
  morning.slates.forEach(s => { s.day = "2026-12-16"; s.locked = false; s.start = new Date(Date.now() + 6 * 3600000).toISOString(); });
  const field = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_field.json")));
  Object.values(field.slates).forEach(s => { s.own_raw = Object.assign({}, s.own); s.params = Object.assign({}, s.params, { fv: { on: true, coef: COEF } }); });
  const va = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_own_va.json"))); va.fv = COEF;
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "fbuild-")), { viewport: { width: 1440, height: 1000 } });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  const json = (r, d) => r.fulfill({ body: JSON.stringify(d), contentType: "application/json" });
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/dk_cbb_morning/, r => json(r, morning));
  await pg.route(/dk_cbb_field/, r => json(r, field));
  await pg.route(/dk_cbb_own_va\.json/, r => json(r, va));
  for (const [re, f] of [[/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]]) await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation/, r => r.fulfill({ status: 404, body: "" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");

  // a step's click, recorded and stopped at the button (its heavy handler never runs): it got through iff SEEN grows
  const s0 = await pg.evaluate(() => {
    window.SEEN = [];
    ["cutRun", "pfRun", "bankDraw"].forEach(id => $(id).addEventListener("click", e => { SEEN.push(id); e.stopImmediatePropagation(); }, true));
    $("cutRun").click();
    return { on: fieldBtnOn(), box: !$("fieldBuildBox").hidden, why: fieldStale(), seen: SEEN.length, line: $("fieldBuildLine").textContent, adj: fieldAdj === null };
  });
  check("12-16 slate: the button is on and shown; no field before the tap", s0.on && s0.box && s0.adj, JSON.stringify(s0));
  check("CUT before any build: held, the line says why", s0.seen === 0 && /^Field not built yet/.test(s0.line) && /held/.test(s0.line), JSON.stringify(s0));

  // the Gajewski file loads: nothing builds by itself; Build field starts the browser's build, BANK waits for it, then runs
  const g = await pg.evaluate(() => {
    const hd = "Player\tTeam\tSalary\tTTL Min\tFPTs";
    const txt = [hd].concat(rows.filter(r => r.fp_dk != null).map((r, i) => [r.name, r.team, r.salary, r.min == null ? 20 : r.min, Math.max(0, Math.round(100 * r.fp_dk * (1 + 0.25 * Math.sin(i))) / 100)].join("\t"))).join("\n") + "\n";
    localStorage.setItem(blendKey(), JSON.stringify([{ name: "gajewski.tsv", text: txt, at: "2026-12-16T00:00:00Z" }]));
    blendLoad();
    const a = { busy: FVB.busy, fvb: !!fieldDoc.slates[String(slate.draft_group_id)].fvb, why: fieldStale() };
    $("fieldBuildRun").click();
    a.busy2 = FVB.busy; $("bankDraw").click(); a.seen = SEEN.length; a.label = $("bankDraw").textContent;
    return a;
  });
  check("Gajewski file loaded: no automatic build", !g.busy && !g.fvb && /^Field not built yet/.test(g.why), JSON.stringify(g));
  check("Build field: the browser's build starts; BANK waits for it", !!g.busy2 && g.seen === 0 && /^Waiting for the field's view/.test(g.label), JSON.stringify(g));
  await pg.waitForFunction(() => window.SEEN.length >= 1, null, { timeout: 600000, polling: 500 });
  const b1 = await pg.evaluate(() => ({ seen: SEEN.slice(), why: fieldStale(), fvb: !!fieldDoc.slates[String(slate.draft_group_id)].fvb, va: VAINFO.version,
    line: $("fieldBuildLine").textContent, F: fieldOf() }));
  check("the build in: BANK ran once on the browser's field, the field is current", b1.seen.join() === "bankDraw" && !b1.why && b1.fvb && b1.va === "own-2026-12-12-field-view" && /^Field built/.test(b1.line), JSON.stringify(Object.assign({}, b1, { F: null })));

  // a Mark out: no rebuild, the field stays as built, the steps are held until Build field again
  const m = await pg.evaluate(() => {
    SEEN.length = 0; window.F_BUILT = fieldOf();
    const r = rows.filter(x => x.status !== "Out" && x.fp_dk > 0).sort((a, b) => (fieldOf().own[b.id] || 0) - (fieldOf().own[a.id] || 0))[0];
    state.outs[r.id] = 1; save(); applyOuts(); renderPlayers();
    const o = { same: fieldOf() === F_BUILT, busy: FVB.busy, why: fieldStale(), ownOut: fieldOf().own[r.id] || 0 };
    $("cutRun").click(); $("pfRun").click(); o.seen = SEEN.length; o.line = $("fieldBuildLine").textContent; o.id = r.id;
    return o;
  });
  check("Mark out: the field doesn't rebuild (same field, nothing building)", m.same && !m.busy, JSON.stringify(m));
  check("... CUT and FILL held: 'Field is older than your marks: rebuild'", m.seen === 0 && m.why === "Field is older than your marks: rebuild" && /older than your marks/.test(m.line), JSON.stringify(m));
  await pg.evaluate(() => $("fieldBuildRun").click());
  await pg.waitForFunction(() => !FVB.busy, null, { timeout: 600000, polling: 500 });
  const m2 = await pg.evaluate(id => { SEEN.length = 0; $("cutRun").click(); return { why: fieldStale(), seen: SEEN.length, own: fieldOf().own[id] || 0, same: fieldOf() === F_BUILT }; }, m.id);
  check("Build field again: the Out player is out of the field and CUT runs", !m2.why && m2.seen === 1 && m2.own === 0 && !m2.same, JSON.stringify(m2) + " own before " + m.ownOut);

  // an X and a projection edit each make the field stale; putting the mark back makes it current again
  const x = await pg.evaluate(() => {
    const r = rows.find(x => x.status !== "Out" && !state.excl[x.id] && !x.deepOut && x.fp_dk > 0);
    togglePool(r.id); const a = fieldStale(); togglePool(r.id); const b = fieldStale();
    const p0 = state.proj[r.id]; state.proj[r.id] = 77; renderPlayers(); const c = fieldStale();
    if (p0 == null) delete state.proj[r.id]; else state.proj[r.id] = p0; renderPlayers();
    return { x: a, back: b, proj: c, after: fieldStale() };
  });
  check("X: stale; X taken off again: current", x.x === "Field is older than your marks: rebuild" && x.back === null, JSON.stringify(x));
  check("a projection edit: stale; undone: current", x.proj === "Field is older than your marks: rebuild" && x.after === null, JSON.stringify(x));

  // Field build: Automatic (previous): nothing held, a Mark out rebuilds as before; a slate before 12-16 is never on the button
  const p = await pg.evaluate(() => {
    $("fieldBuild").value = "auto"; $("fieldBuild").dispatchEvent(new Event("change"));
    const r = rows.filter(x => x.status !== "Out" && x.fp_dk > 0)[1]; const F0 = fieldOf();
    state.outs[r.id] = 1; save(); applyOuts(); renderPlayers(); SEEN.length = 0; $("cutRun").click();
    const o = { on: fieldBtnOn(), why: fieldStale(), seen: SEEN.length, label: $("cutRun").textContent, rebuilt: fieldOf() !== F0 || !!FVB.busy, box: $("fieldBuildBox").hidden };
    $("fieldBuild").value = "button"; $("fieldBuild").dispatchEvent(new Event("change"));
    slate.day = "2026-12-15"; o.before = fieldBtnOn(); slate.day = "2026-12-16";
    return o;
  });
  // (the Mark out starts today's automatic browser rebuild, so CUT waits for it as before: through at once, or "Waiting for the field's view")
  check("Automatic (previous): nothing held as stale, the box hidden, a Mark out rebuilds by itself", !p.on && p.why === null && (p.seen === 1 || /^Waiting for the field's view/.test(p.label)) && p.rebuilt && p.box, JSON.stringify(p));
  check("a slate before 2026-12-16: never on the button", p.before === false, JSON.stringify(p));

  // the lock gate (2026-12-16, Jon via the hub): after the slate's first lock nothing is held. A field older than the marks
  // (here, never built since the reset) before lock: Late swap held; the first game starts; a status change and Late swap:
  // not held, the field built as Automatic (previous) at once, and swap runs (its own first message: no standings loaded)
  await pg.waitForFunction(() => !FVB.busy, null, { timeout: 600000, polling: 500 });      // Automatic's rebuild above, in
  const lk = await pg.evaluate(() => {
    FB.dg = null; FB.sig = null; FB.post = null; adjustField();
    const o = { pre: fieldStale(), preOn: fieldBtnOn() };
    window.SEEN.length = 0; $("swapRun").addEventListener("click", () => SEEN.push("swapRun"), true);
    $("swapStatus").textContent = ""; $("swapRun").click(); o.preSeen = SEEN.length; o.preLine = $("fieldBuildLine").textContent;
    // As of after the first game counts as started too (Late swap's replay clock)
    const st0 = slate.start; $("swapAt").value = new Date(Date.parse(st0) + 3600000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    o.asOf = fieldStarted(); $("swapAt").value = ""; o.asOfOff = fieldStarted();
    slate.start = new Date(Date.now() - 60000).toISOString();              // the first game has started
    const r = rows.filter(x => x.status !== "Out" && x.fp_dk > 0 && (fieldOf().own[x.id] || 0) > 0)[2];
    state.outs[r.id] = 1; save(); applyOuts(); renderPlayers();
    Object.assign(o, { on: fieldBtnOn(), started: fieldStarted(), why: fieldStale(), box: $("fieldBuildBox").hidden, pend: fvbPending(), busy: FVB.busy,
      notBuilt: /isn't built yet/.test(VAINFO.why || ""), outOwn: fieldOf().own[r.id] || 0, adj: !!fieldAdj });
    SEEN.length = 0; $("swapRun").click(); o.seen = SEEN.slice();
    return o;
  });
  await pg.waitForFunction(() => $("swapStatus").textContent.length > 0, null, { timeout: 60000, polling: 200 });
  lk.status = await pg.evaluate(() => $("swapStatus").textContent);
  check("before lock: Late swap held while the field isn't built", lk.preOn && /^Field not built yet/.test(lk.pre) && lk.preSeen === 0 && /LATE SWAP held/.test(lk.preLine), JSON.stringify(lk));
  check("Late swap's As of after the first game counts as started", lk.asOf === true && lk.asOfOff === false, JSON.stringify(lk));
  check("after lock: the button off, nothing stale, the box hidden, no build started or waited on", !lk.on && lk.started && lk.why === null && lk.box && lk.pend === false && !lk.busy, JSON.stringify(lk));
  check("after lock, a status change: the field rebuilt as Automatic (the Out player at 0)", lk.adj && !lk.notBuilt && lk.outOwn === 0, JSON.stringify(lk));
  check("after lock: Late swap isn't held and runs", lk.seen.join() === "swapRun" && /standings|entries file/.test(lk.status), JSON.stringify(lk));
  check("no page errors", !errors.length, JSON.stringify(errors));
  await ctx.close();
  passes.forEach(p => console.log("ok   " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
