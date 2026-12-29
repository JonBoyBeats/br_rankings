// The per-type caps (2026-12-11, Jon's request): Max mains per lineup and Max flagships per lineup beside Max contests per
// lineup. On the CBB fixture slate with a whole night entered (the Pull Up Jumper 10, the And-One 20, the High Five 1, the
// Quarter Jukebox 5, as tests/dk_cbb_guard.js GUARD_NIGHT=full), seeded, after Autopilot v2 and the cut:
//   the defaults (10 / 10) fill exactly as the fill with no type caps at all (typeCap forced off);
//   mains 1 and flagships 1: no lineup in more than 1 main or more than 1 flagship contest, yet some lineup is in 2 in all
//   (an And-One lineup the Pull Up Jumper draws counts as its flagship use);
//   the messages name the cap that binds; the build record and the fill line carry the caps only when not 10.
//   node tests/dk_type_caps.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }

async function routes(pg) {
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
}

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "typecaps-")), { viewport: { width: 1440, height: 1000 } });
  await ctx.addInitScript(() => { let a = 20261211; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await routes(pg);
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  await pg.evaluate(() => {
    const set = (id, v) => { const i = document.querySelector('#entriesBox input[data-cid="' + id + '"]'); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); };
    for (const [nm, v] of [[/Pull Up Jumper/, 10], [/And-One/, 20], [/High Five/, 1], [/Quarter Jukebox/, 5]]) { const x = slate.contests.find(c => nm.test(c.name) && document.querySelector('#entriesBox input[data-cid="' + c.id + '"]')); if (x) set(x.id, v); }
  });
  await pg.click('#stepBar button[data-step="bank"]'); await pg.evaluate(() => { $("apBox").open = true; });
  await pg.evaluate(() => { AP2.small = { base: 40, bust: 12, shock: 12 }; AP2.big = { base: 40, bust: 12, shock: 12 }; });
  await pg.click("#apRun");
  await pg.waitForFunction(() => !apRun.on && /Autopilot: /.test($("apStatus").textContent), null, { timeout: 300000 });
  const r = await pg.evaluate(async () => {
    $("cutKeep").value = 30; $("cutNights").value = 300;
    await runCut();
    const fill = async () => { const into = {}; const msg = await pickPortfolios(into); return { into, msg }; };
    const typeOfCid = {}; Object.keys(entriesN()).forEach(cid => { const c = contestOf(cid); if (c) typeOfCid[cid] = useType(c); });
    // 2026-12-12: the per-type fill (TYPE_FILL) has its own test (dk_type_fill.js); this checks the per-contest fill's type caps, which
    // the shadows still run (Max mains per lineup is code only from then)
    TYPE_FILL.on = false;
    const real = typeCap;
    window.typeCap = () => Infinity;             // no type caps at all: the fill before them
    const old1 = await fill();
    window.typeCap = real;
    const def = await fill();
    window.typeCap = () => Infinity;
    const old2 = await fill();
    window.typeCap = real;
    const sigDef = fillSig(), pickDef = buildDoc().pick;
    $("maxUseMain").value = 1; $("maxUseFlag").value = 1;
    const cap = await fill();
    const sigCap = fillSig(), pickCap = buildDoc().pick; fillSetText(); const sumCap = ($("fillSetSum").title || $("fillSetSum").textContent);
    const count = into => { const u = {}; Object.keys(into).forEach(cid => into[cid].forEach(bi => {
      const x = u[bi] = u[bi] || { all: 0, main: 0, flag: 0, small: 0 }; x.all++; if (typeOfCid[cid]) x[typeOfCid[cid]]++; })); return Object.values(u); };
    // the message: a lineup in a main, offered to another main, is held by Max mains per lineup
    const PF0 = PF; PF = cap.into;
    const mains = Object.keys(cap.into).filter(cid => typeOfCid[cid] === "main" && cap.into[cid].length);
    const biM = mains.length ? cap.into[mains[0]][0] : null, other = Object.keys(typeOfCid).find(cid => typeOfCid[cid] === "main" && cid !== mains[0] && (cap.into[cid] || []).indexOf(biM) < 0);
    const why = other ? useCapWhy(biM, other) : null;
    // Auto top-up's pick (strandFor) for an open main seat: never a lineup already in a main
    const sf = other ? strandFor(other, 5) : null, sfBi = sf && sf.best ? sf.best.bi : null;
    const topupOk = !!sf && (sfBi == null || !Object.keys(cap.into).some(cid => typeOfCid[cid] === "main" && cap.into[cid].indexOf(sfBi) >= 0)) && /Max mains per lineup/.test(sf.cap);
    PF = PF0;
    $("maxUseMain").value = 10; $("maxUseFlag").value = 10; fillSetText(); const sumDef = ($("fillSetSum").title || $("fillSetSum").textContent);
    return { types: typeOfCid, old1: JSON.stringify(old1), old2: JSON.stringify(old2), def: JSON.stringify(def), cDef: count(def.into), cCap: count(cap.into),
             nCap: Object.values(cap.into).reduce((t, v) => t + v.length, 0), nDef: Object.values(def.into).reduce((t, v) => t + v.length, 0),
             capMsg: cap.msg, sigSame: sigDef === fillSig(), sigCapDiff: sigCap !== sigDef, pickDef, pickCap, sumCap, sumDef, why, topupOk };
  });
  const T = Object.values(r.types);
  check("the fixture night has mains and a flagship", T.filter(t => t === "main").length >= 2 && T.indexOf("flag") >= 0, JSON.stringify(r.types));
  check("the fill is deterministic (two runs without type caps match)", r.old1 === r.old2);
  check("defaults (10 / 10): the fill and its message exactly as with no type caps", r.def === r.old1);
  check("defaults: some lineup is in more than 1 main (so the cap of 1 has work to do)", r.cDef.some(x => x.main > 1), JSON.stringify(r.cDef.slice(0, 5)));
  check("mains 1: no lineup in more than 1 main contest", r.cCap.every(x => x.main <= 1), JSON.stringify(r.cCap.filter(x => x.main > 1)));
  check("flagships 1: no lineup in more than 1 flagship contest", r.cCap.every(x => x.flag <= 1), JSON.stringify(r.cCap.filter(x => x.flag > 1)));
  // 2026-12-12: the High Five is a small contest now (Max small per lineup, 10 here), filled in the small group's own pass with its
  // own counts, so a lineup may also sit in the small group: at most 1 main + 1 flagship + its small contests
  check("a lineup may still be in 2 contests in all (1 main + 1 flagship), plus the small group's own pass", r.cCap.some(x => x.all - x.small === 2 && x.main === 1 && x.flag === 1) && r.cCap.every(x => x.all - x.small <= 2), JSON.stringify(r.cCap.filter(x => x.all - x.small > 2)));
  check("the capped fill still places entries", r.nCap > 0, r.nCap + " of " + r.nDef);
  check("the fill message names the type caps when set", /at most 1 main, at most 1 flagship/.test(r.capMsg), r.capMsg.slice(0, 400));
  check("a short main names the type cap that holds lineups out", /Max mains per lineup \(1\) holds \d+ lineups? out/.test(r.capMsg), r.capMsg);
  check("the build record has no type caps at 10, and both at 1", !("maxUseMain" in r.pickDef) && !("maxUseFlag" in r.pickDef) && r.pickCap.maxUseMain === 1 && r.pickCap.maxUseFlag === 1, JSON.stringify([r.pickDef, r.pickCap]));
  check("the fill line shows them only when not 10", / · max 1 main · max 1 flagship/.test(r.sumCap) && !/max \d+ (main|flagship)/.test(r.sumDef), r.sumCap + " | " + r.sumDef);
  check("the fill settings confirmation stands at 10 and changes below it", r.sigSame && r.sigCapDiff);
  check("the quick builder / review message names the binding cap", r.why === "Max mains per lineup (1)", String(r.why));
  check("Auto top-up (strandFor) offers no lineup already in a main, and names the cap", r.topupOk);
  check("no page errors", !errors.length, errors.join(" | "));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
