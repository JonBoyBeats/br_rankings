// The CBB guard for the NBA Classic mode (2026-12-03, analysis/nba/dk_classic/prereg.md): a seeded CBB run on the
// fixture slate (Autopilot v2 at small sizes, the cut, the fill, the late-swap slot order and the entries export)
// written as one JSON. Run it on main and on the change: the two files must be byte-identical.
//   node tests/dk_cbb_guard.js [root dir] > out.json
// GUARD_CUT_RANK=board runs the cut on Board value (previous): byte-identical to the page before the cash % cut (2026-12-04)
// GUARD_MAIN_FILL=random fills the mains Top-half random (previous): byte-identical to the page before best first (2026-12-04)
// GUARD_FLAG_FILL=random fills the flagship profile Top-half random (previous): byte-identical to the page before its best first (2026-12-07)
// GUARD_MAX_USE=3 fills with Max contests per lineup 3 (previous): byte-identical to the page before the default 10 (2026-12-07)
// GUARD_FLAG_FILL=best fills the flagship profile Best first, own payout (previous, no PUJ And-One split): byte-identical to the page before 2026-12-09
// GUARD_NIGHT=full enters a whole night (the PUJ 10, the And-One 20, the High Five 1, the Quarter Jukebox 5) instead of the PUJ alone: run it on
//   main and on a change, and the diff names what moved (2026-12-09: only the PUJ's portfolio and its fill line)
// GUARD_VALUATION=sim values the board on Our sim (previous): byte-identical to the page before the equal mix (2026-12-09)
// GUARD_SRC=1 loads made-up Gajewski / RotoWire files (each player's fp_dk x 1 +- 0.25 sin / cos of his row: no paid data) before
//   Autopilot, so the equal mix has sources to mix (without sources it is ours in every world); with GUARD_VALUATION=sim beside it
//   the diff names what the equal mix moved (2026-12-09)
// GUARD_PUJ_SPLIT=1 runs the main Pull Up Jumper's previous fill (code only since 2026-12-12: PUJ_SPLIT on, the flagship rule off):
//   byte-identical to the page before the flagship rule (fill-2026-12-12-flagship-rule)
// GUARD_TYPE_FILL_OFF=1 runs the fill before the per-type fill (code only since 2026-12-12: TYPE_FILL.on false): byte-identical to
//   the page before it (fill-2026-12-12-type-fill)
// GUARD_MAINS_NORULE=1 runs the mains' previous fill (code only since 2026-12-12: FILL_RULES.main.live false): byte-identical to the
//   page before the mains rule (fill-2026-12-12-mains-rule)
// GUARD_TEAM_ZS=off runs the sim without the teammate zero-sum (previous, teamZS null): byte-identical to the page before F8 (2026-12-04)
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");

async function routes(pg) {
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
}

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "cbbguard-")), { viewport: { width: 1440, height: 1000 } });
  // every Math.random draw seeded, so two runs of the same code give the same output
  await ctx.addInitScript(() => { let a = 20261203; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await routes(pg);
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  const c0 = await pg.evaluate(full => {
    const set = (id, v) => { const i = document.querySelector('#entriesBox input[data-cid="' + id + '"]'); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); };
    const c = slate.contests.find(c => c.payouts && document.querySelector('#entriesBox input[data-cid="' + c.id + '"]'));
    if (full) {       // GUARD_NIGHT=full: a whole night (made-up entry counts on the fixture's contests)
      for (const [nm, v] of [[/Pull Up Jumper/, 10], [/And-One/, 20], [/High Five/, 1], [/Quarter Jukebox/, 5]]) { const x = slate.contests.find(c => nm.test(c.name) && document.querySelector('#entriesBox input[data-cid="' + c.id + '"]')); if (x) set(x.id, v); }
      return String(c.id);
    }
    set(c.id, 5);
    return String(c.id);
  }, process.env.GUARD_NIGHT === "full");
  if (process.env.GUARD_SRC) await pg.evaluate(() => {
    const L = (f, h) => [h].concat(rows.filter(r => r.fp_dk != null).map((r, i) => [r.name, r.team, r.salary, r.min == null ? 20 : r.min, Math.max(0, Math.round(100 * r.fp_dk * (1 + 0.25 * f(i))) / 100)].join("\t"))).join("\n") + "\n";
    const hd = "Player\tTeam\tSalary\tTTL Min\tFPTs", at = "2026-12-09T00:00:00Z";
    localStorage.setItem(blendKey(), JSON.stringify([{ name: "gajewski.tsv", text: L(Math.sin, hd), at }, { name: "rotowire.tsv", text: L(Math.cos, hd), at }]));
    blendLoad();
  });
  await pg.click('#stepBar button[data-step="bank"]'); await pg.evaluate(() => { $("apBox").open = true; });
  await pg.evaluate(off => { AP2.small = { base: 40, bust: 12, shock: 12 }; AP2.big = { base: 40, bust: 12, shock: 12 }; if (off) TEAM_ZS = null; }, process.env.GUARD_TEAM_ZS === "off");
  await pg.click("#apRun");
  await pg.waitForFunction(() => !apRun.on && /Autopilot: /.test($("apStatus").textContent), null, { timeout: 300000 });
  const out = await pg.evaluate(async ([cid, rank, mf, ff, mu, va, ps, mn, tf]) => {
    $("cutKeep").value = 30; $("cutNights").value = 300;
    if (rank && $("cutRank")) $("cutRank").value = rank;      // GUARD_CUT_RANK=board: the previous cut (byte-identical to before 2026-12-04)
    if (mf && $("mainFill")) $("mainFill").value = mf;        // GUARD_MAIN_FILL=random: the previous main fill (byte-identical to before 2026-12-04 best first)
    if (mu) $("maxUse").value = mu;                              // GUARD_MAX_USE=3: the previous Max contests per lineup (byte-identical to before 2026-12-07 default 10)
    if (ff && $("flagFill")) $("flagFill").value = ff;        // GUARD_FLAG_FILL=random: the previous flagship fill (byte-identical to before 2026-12-07 best first)
    if (va && $("valuation")) $("valuation").value = va;     // GUARD_VALUATION=sim: the previous lineup value (byte-identical to before 2026-12-09)
    if (ps && typeof PUJ_SPLIT !== "undefined") { PUJ_SPLIT.on = true; FILL_RULES.flagship.live = false; }      // GUARD_PUJ_SPLIT=1 (2026-12-12)
    if (mn && typeof FILL_RULES !== "undefined" && FILL_RULES.main) FILL_RULES.main.live = false;      // GUARD_MAINS_NORULE=1 (2026-12-12)
    if (tf && typeof TYPE_FILL !== "undefined") { TYPE_FILL.on = false; ALL_PASS_CAP.on = false; }      // GUARD_TYPE_FILL_OFF=1 (2026-12-12)
    const cutMsg = await cutAndVariants();      // 2026-12-11 (item 10): Re-sim & cut runs Variants of the top too
    const into = {}; const fillMsg = await pickPortfolios(into);
    const cx = ctx(), lines = BANK.lineups.map(L => L.ids);
    return { cid, entries: entriesN(), bank: BANK.lineups.map(L => [L.ids, L.slots]), tags: BANK.tags, cut: CUT && CUT.keep, cutMsg: typeof cutMsg === "string" ? cutMsg : null,
             fill: into, fillMsg: typeof fillMsg === "string" ? fillMsg : null,
             late: lines.slice(0, 40).map(ids => DKSim.lateSlots(cx, ids)), assign: lines.slice(0, 40).map(ids => DKSim.assign ? DKSim.assign(cx, ids) : null),
             slots: DKSim.SLOTS };
  }, [c0, process.env.GUARD_CUT_RANK || "", process.env.GUARD_MAIN_FILL || "", process.env.GUARD_FLAG_FILL || "", process.env.GUARD_MAX_USE || "", process.env.GUARD_VALUATION || "", process.env.GUARD_PUJ_SPLIT || "", process.env.GUARD_MAINS_NORULE || "", process.env.GUARD_TYPE_FILL_OFF || ""]);
  out.errors = errors;
  process.stdout.write(JSON.stringify(out));
  await ctx.close();
})().catch(e => { console.error(e); process.exit(1); });
