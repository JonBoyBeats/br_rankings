// The mains rule (2026-12-12, Jon's decision; versions.csv fill-2026-12-12-mains-rule). On the CBB fixture slate, seeded, after
// Autopilot v2 and the cut, with the And-One 20 and the Quarter Jukebox 5 entered:
//   every main contest takes only lineups with at most one player under 10% owned, best first by projection order (its first pick
//   the best-projected passing kept lineup); never relaxed (a rule nothing passes leaves it empty, said in red); Auto top-up adds no
//   failing lineup; the build records rules.main; the previous fill (code only: FILL_RULES.main.live false, the shadow
//   fill_shadow_mains_norules) lets failing lineups in; the fill line says "mains rule"; a hand-set profile other than main and
//   NBA carry no rule.
//   node tests/dk_main_rules.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 1500))); }

async function routes(pg) {
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
}

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "mainrules-")), { viewport: { width: 1440, height: 1000 } });
  await ctx.addInitScript(() => { let a = 20261214; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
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
    const set = (id, v) => { const i = document.querySelector('#entriesBox input[data-cid="' + id + '"]'); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); };
    for (const [nm, v] of [[/And-One/, 20], [/Quarter Jukebox/, 5]]) { const x = slate.contests.find(c => nm.test(c.name) && document.querySelector('#entriesBox input[data-cid="' + c.id + '"]')); if (x) set(x.id, v); }
  });
  await pg.click('#stepBar button[data-step="bank"]'); await pg.evaluate(() => { $("apBox").open = true; });
  await pg.evaluate(() => { AP2.small = { base: 60, bust: 15, shock: 15 }; AP2.big = { base: 60, bust: 15, shock: 15 }; });
  await pg.click("#apRun");
  await pg.waitForFunction(() => !apRun.on && /Autopilot: /.test($("apStatus").textContent), null, { timeout: 300000 });
  const r = await pg.evaluate(async () => {
    $("cutKeep").value = 80; $("cutNights").value = 300;
    await runCut();
    const ms = Object.keys(entriesN()).filter(cid => entriesN()[cid] && contestOf(cid) && contestOf(cid).payouts);
    const R = FILL_RULES.main, ids = bi => BANK.lineups[bi].ids, fails = bi => ruleFails(R, ids(bi));
    const pOf = {}; rows.forEach(r0 => { pOf[r0.id] = r0.status === "Out" ? 0 : (proj(r0) || 0); });
    const pj = bi => ids(bi).reduce((t, id) => t + (pOf[id] || 0), 0);
    const all = finalIdx();
    const fill = async () => { const into = {}; const msg = await pickPortfolios(into); return { into, msg }; };
    const out = { ms: ms.map(cid => [contestOf(cid).name, rulesFor(contestOf(cid))]), passN: all.filter(bi => !fails(bi)).length, nKept: all.length };
    const a = await fill(), a2 = await fill();
    out.det = JSON.stringify(a.into) === JSON.stringify(a2.into);
    out.got = ms.map(cid => (a.into[cid] || []).length); out.failIn = ms.map(cid => (a.into[cid] || []).filter(fails).length);
    const ao = ms.find(cid => /And-One/.test(contestOf(cid).name));
    out.first = (a.into[ao] || [])[0] === all.filter(bi => !fails(bi) && !isTest(bi)).sort((x, y) => pj(y) - pj(x))[0];
    out.msg = /And-One[^\[]*\[Main \(mains rule, projection order\)\]: \d+ of 20/.test(a.msg);
    // the page fill: top-up adds nothing failing; the build and the fill line
    const PF0 = PF; PF = JSON.parse(JSON.stringify(a.into)); RULE_REC = {};
    const m = await pickPortfolios(PF); const tu = autoTopUp(); fillMsg(m, tu);
    out.topFail = ms.map(cid => (PF[cid] || []).filter(fails).length);
    const pick = buildDoc().pick; out.rules = pick.rules; fillSetText(); out.sum = / · mains rule/.test(($("fillSetSum").title || $("fillSetSum").textContent));
    // never relaxed: a rule nothing passes
    R.lowMax = -1; RULE_REC = {}; PF = {}; const mz = await pickPortfolios(PF); const tz = autoTopUp(); fillMsg(mz, tz);
    out.zero = { got: ms.map(cid => (PF[cid] || []).length), msg: /short by 20: only 0 kept lineups pass the mains rule/.test(mz), red: [...document.querySelectorAll("#cutStatus .smallShort")].length };
    R.lowMax = 1; PF = PF0;
    // the previous fill (code only), as the shadow fill_shadow_mains_norules runs it
    R.live = false; const prev = await fill(); R.live = true;
    out.prev = { set: null, failIn: ms.map(cid => (prev.into[cid] || []).filter(fails).length), msg: !/mains rule/.test(prev.msg), differs: JSON.stringify(prev.into) !== JSON.stringify(a.into) };
    // a hand-set qualifier profile: ignored in college from 2026-12-12 (the four types), so the mains rule holds; NBA: none
    const c0 = contestOf(ao), pk = profKey(), sv = store(profKey()) || {};
    store(pk, Object.assign({}, sv, { [ao]: "qualifier" })); out.hand = rulesFor(c0); store(pk, sv);
    CBB_ONLY = false; out.nba = rulesFor(c0); CBB_ONLY = true;
    return out;
  });
  check("the main contests carry the mains rule", r.ms.length === 2 && r.ms.every(x => x[1] === "main"), JSON.stringify(r.ms));
  check("the mains fill is deterministic", r.det);
  check("every main entry passes (at most one player under 10% owned); the fill line names the rule", r.failIn.every(x => x === 0) && r.got.every(x => x > 0) && r.msg, JSON.stringify([r.got, r.failIn, r.msg, r.passN, r.nKept]));
  check("projection order: the And-One's first pick is the best-projected passing kept lineup", r.first);
  check("Auto top-up adds no failing lineup to a main", r.topFail.every(x => x === 0), JSON.stringify(r.topFail));
  check("the build records rules.main true; the settings line says mains rule", r.rules && r.rules.main === true && r.sum, JSON.stringify([r.rules, r.sum]));
  check("never relaxed: a rule nothing passes leaves the mains empty, short by 20, said in red", r.zero.got.every(x => x === 0) && r.zero.msg && r.zero.red >= 1, JSON.stringify(r.zero));
  check("the previous fill (code only, the shadow's): no rule, failing lineups let in, a different fill", r.prev.msg && r.prev.failIn.some(x => x > 0) && r.prev.differs, JSON.stringify(r.prev));
  check("a hand-set qualifier profile is ignored (the type decides: the mains rule); NBA none", r.hand === "main" && r.nba === null, JSON.stringify([r.hand, r.nba]));
  check("no page errors", !errors.length, errors.join(" | "));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
