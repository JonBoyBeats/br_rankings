// The flagship rule and flags (2026-12-12, Jon's decision; versions.csv fill-2026-12-12-flagship-rule). On the CBB fixture slate,
// seeded, after Autopilot v2 and the cut, with a whole night entered (the Pull Up Jumper 10, the And-One 20):
//   the main Pull Up Jumper fills under the flagship rule (at most one player under 10% owned), best first by projection order from
//   its own top: every entry passes, its first is the best-projected passing kept lineup, no 6/4 And-One split; the rule never
//   relaxes (a rule nothing passes leaves it short, said in red) and Auto top-up adds no failing lineup;
//   the flags ("8K<25", "<2 mid") are marked per entry after the fill, shown on the page, recorded in the build (pick.flagship_flags,
//   aligned with the portfolio) and never change the fill;
//   the previous fill (code only): the rule off and PUJ_SPLIT on gives the 6 And-One + 4 split, as the shadow fill_shadow_pujsplit;
//   a smaller PUJ beside the main one carries no rule and no flags; NBA has neither.
//   node tests/dk_flag_rules.js [root dir]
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
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "flagrules-")), { viewport: { width: 1440, height: 1000 } });
  await ctx.addInitScript(() => { let a = 20261213; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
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
    for (const [nm, v] of [[/Pull Up Jumper/, 10], [/And-One/, 20]]) { const x = slate.contests.find(c => nm.test(c.name) && document.querySelector('#entriesBox input[data-cid="' + c.id + '"]')); if (x) set(x.id, v); }
  });
  await pg.click('#stepBar button[data-step="bank"]'); await pg.evaluate(() => { $("apBox").open = true; });
  await pg.evaluate(() => { AP2.small = { base: 60, bust: 15, shock: 15 }; AP2.big = { base: 60, bust: 15, shock: 15 }; });
  await pg.click("#apRun");
  await pg.waitForFunction(() => !apRun.on && /Autopilot: /.test($("apStatus").textContent), null, { timeout: 300000 });
  const r = await pg.evaluate(async () => {
    $("cutKeep").value = 60; $("cutNights").value = 300;
    await runCut();
    const P = String(slate.contests.find(c => /Pull Up Jumper/.test(c.name)).id), pc = contestOf(P);
    const R = FILL_RULES.flagship, ids = bi => BANK.lineups[bi].ids, fails = bi => ruleFails(R, ids(bi));
    const pOf = {}; rows.forEach(r0 => { pOf[r0.id] = r0.status === "Out" ? 0 : (proj(r0) || 0); });
    const pj = bi => ids(bi).reduce((t, id) => t + (pOf[id] || 0), 0);
    const all = finalIdx(), passN = all.filter(bi => !fails(bi)).length;
    const fill = async () => { const into = {}; const msg = await pickPortfolios(into); return { into, msg, puj: JSON.parse(JSON.stringify(LAST_PUJ || {})) }; };
    const out = { P, set: rulesFor(pc), def: { split: PUJ_SPLIT.on, live: R.live, ff: $("flagFill").value }, passN, nKept: all.length };
    const a = await fill(), a2 = await fill();
    out.det = JSON.stringify(a.into) === JSON.stringify(a2.into);
    out.n = (a.into[P] || []).length; out.failIn = (a.into[P] || []).filter(fails).length;
    out.first = (a.into[P] || [])[0] === all.filter(bi => !fails(bi) && !isTest(bi)).sort((x, y) => pj(y) - pj(x))[0];
    out.noSplit = !a.puj[P]; out.msg = /Pull Up Jumper[^\]]*\] \[Flagship \(flagship rule, projection order\)\]: \d+ of 10/.test(a.msg);
    out.shortSaid = out.n >= 10 || new RegExp("short by " + (10 - out.n) + ": \\d+ kept lineups pass the flagship rule|short by " + (10 - out.n) + ": only \\d+ kept").test(a.msg);
    // the page fill, top-up, flags shown and recorded
    const PF0 = PF; PF = JSON.parse(JSON.stringify(a.into)); RULE_REC = {};
    const m = await pickPortfolios(PF); const tu = autoTopUp(); fillMsg(m, tu); renderFillTable();
    const fl = flagFlagsOf(P);
    out.flags = fl; out.flagsOk = fl.length === PF[P].length && PF[P].every((bi, i) => JSON.stringify(fl[i]) === JSON.stringify(flagshipFlags(ids(bi))));
    out.flagsAny = fl.some(x => x.length); out.flagsBoth = [fl.filter(x => x.includes("8K<25")).length, fl.filter(x => x.includes("<2 mid")).length];
    // each flag against its definition, by hand
    out.flagDefs = PF[P].every((bi, i) => { const rs = ids(bi).map(byId);
      const e = rs.some(x => (+x.salary || 0) >= 8000 && own(x) < 25), md = rs.filter(x => own(x) >= 10 && own(x) < 20).length < 2;
      return fl[i].includes("8K<25") === e && fl[i].includes("<2 mid") === md; });
    out.shown = [!!document.querySelector('#cutStatus .flagFlags[data-flags="' + P + '"]'), !!document.querySelector('#fillContests .flagFlags[data-flags="' + P + '"]')];
    view.ftOpen = P; renderFillTable(); out.lineTags = document.querySelectorAll("#fillContests .ftx .flagFlag").length === fl.filter(x => x.length).length; view.ftOpen = null; renderFillTable();
    const pick = buildDoc().pick; out.pick = { rules: pick.rules, flags: pick.flagship_flags && pick.flagship_flags[P], pujFill: pick.pujFill, ff: pick.flagFill };
    out.pickOk = JSON.stringify(out.pick.flags) === JSON.stringify(fl) && pick.rules && pick.rules.flagship === true && pick.pujFill === undefined;
    out.topFail = PF[P].filter(fails).length;
    // the flags never change the fill: the same fill with flagshipFlags stubbed
    const ff0 = window.flagshipFlags; window.flagshipFlags = () => ["8K<25", "<2 mid"]; const st = await fill(); window.flagshipFlags = ff0;
    out.flagsInert = JSON.stringify(st.into) === JSON.stringify(a.into);
    // a rule nothing passes: the PUJ empty, short by 10 in red, never relaxed, Auto top-up adds nothing failing
    R.lowMax = -1; RULE_REC = {}; PF = {}; const mz = await pickPortfolios(PF); const tz = autoTopUp(); fillMsg(mz, tz);
    out.zero = { n: (PF[P] || []).length, msg: /short by 10: only 0 kept lineups pass the flagship rule/.test(mz), red: [...document.querySelectorAll("#cutStatus .smallShort")].map(e => e.textContent) };
    R.lowMax = 1; PF = PF0;
    // the previous fill (code only): the rule off, the split on (as the shadow fill_shadow_pujsplit)
    R.live = false; PUJ_SPLIT.on = true; const prev = await fill(); PUJ_SPLIT.on = false;
    const noRule = await fill(); R.live = true;
    out.prev = { split: prev.puj[P] ? [prev.puj[P].n_andone, prev.puj[P].n_flagship, prev.puj[P].got_andone + prev.puj[P].got_flagship] : null, set: null,
                 failNoRule: (noRule.into[P] || []).filter(fails).length, msgNoRule: /\[Flagship \(best first/.test(noRule.msg) };
    // a smaller PUJ beside the main one: no rule, no flags
    const sm = { id: 99, name: "CBB $250 Pull Up Jumper", size: 24, entry_fee: 15, max_per_user: 1 };
    slate.contests.push(sm); out.small = [rulesFor(sm), flagFlagsC(sm), rulesFor(pc), flagFlagsC(pc)]; slate.contests.pop();
    // NBA: neither
    CBB_ONLY = false; out.nba = [rulesFor(pc), flagFlagsC(pc)]; CBB_ONLY = true;
    return out;
  });
  check("the main Pull Up Jumper carries the flagship rule by default; the split is off; Flagship fill Best first", r.set === "flagship" && !r.def.split && r.def.live && r.def.ff === "best", JSON.stringify([r.set, r.def]));
  check("the flagship fill is deterministic", r.det);
  // (the fixture's small keep leaves it short under the 60% / 15% caps; the fill line says so)
  check("every PUJ entry passes the rule (at most one player under 10% owned), no split; a short PUJ says short by N", r.n >= 5 && r.failIn === 0 && r.noSplit && r.msg && r.shortSaid, JSON.stringify([r.n, r.failIn, r.noSplit, r.msg, r.shortSaid, r.passN, r.nKept]));
  check("projection order: its first pick is the best-projected passing kept lineup", r.first);
  check("the flags: aligned with the portfolio, each as defined ($8K+ under 25%; fewer than two 10-20%)", r.flagsOk && r.flagDefs, JSON.stringify(r.flags));
  check("the flags shown on the page after the fill (fill line, contest row, each flagged lineup in the expanded row)", r.shown.every(Boolean) && r.lineTags, JSON.stringify([r.shown, r.lineTags]));
  check("the build records rules.flagship true and flagship_flags per entry, no pujFill", r.pickOk, JSON.stringify(r.pick));
  check("Auto top-up adds no failing lineup to the PUJ", r.topFail === 0, r.topFail);
  check("the flags never change the fill", r.flagsInert);
  check("never relaxed: a rule nothing passes leaves the PUJ empty, short by 10, said in red", r.zero.n === 0 && r.zero.msg && r.zero.red.some(t => /short by 10/.test(t)), JSON.stringify(r.zero));
  check("the previous fill (code only: the rule off, PUJ_SPLIT on): the 6 And-One + 4 split; the rule off lets failing lineups in", JSON.stringify(r.prev.split.slice(0, 2)) === "[6,4]" && r.prev.msgNoRule, JSON.stringify(r.prev));
  check("a smaller PUJ beside the main one: small (the small-field rules), no flags; the main one keeps the flagship rule and the flags", JSON.stringify(r.small) === '["small",false,"flagship",true]', JSON.stringify(r.small));
  check("NBA: no rule, no flags", JSON.stringify(r.nba) === "[null,false]", JSON.stringify(r.nba));
  check("no page errors", !errors.length, errors.join(" | "));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
