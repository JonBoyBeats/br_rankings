// The live P+D field per class (2026-12-04, battle-royale-research fill_diag_prereg_2026-12-04 amendment 2): for one saved
// build, the real page (dk.html, headless, loaded exactly as scripts/dk_fill_shadow.js loads it: Load build, the operator's
// saved state, the night's files at lock and the private source files) and its P+D fields by contest class (fieldOf().types:
// flagship, main). The fields carry paid-source ownership: scripts/dk_pd_field.py saves them in battle-royale-research only.
// Output (stdout, JSON): { types: {class: [[ids]]}, classes: {cid: class}, errors }.
//   node scripts/dk_pd_field.js <night.json> <build.json>
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.join(__dirname, "..");
const [nf, bf] = process.argv.slice(2);
const N = JSON.parse(fs.readFileSync(nf)), B = JSON.parse(fs.readFileSync(bf)), dg = String(B.draft_group);

async function routes(pg) {
  const json = (r, d) => d == null ? r.fulfill({ status: 404, body: "" }) : r.fulfill({ body: JSON.stringify(d), contentType: "application/json" });
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/dk_cbb_morning/, r => json(r, N.morning));
  await pg.route(/dk_cbb_field/, r => json(r, N.field));
  await pg.route(/dk_cbb_own_va/, r => json(r, N.own_va));
  await pg.route(/dk_cbb_teams/, r => json(r, N.teams));
  await pg.route(/cbb_news/, r => json(r, N.news));
  await pg.route(/gate\.json/, r => json(r, B.gate || null));
  await pg.route(/dk_cbb_writeups|own_watch\.json|field_fit\.json|lab\.json|bank_noise|triangulation|api\.github\.com|espn/, r => r.fulfill({ status: 404, body: "" }));
}

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "fillshadow-")), { viewport: { width: 1440, height: 1000 } });
  const op = B.operator || {};
  const st = { proj: op.proj || {}, lock: op.lock || {}, excl: op.excl || {}, cap: op.cap || {}, floor: op.floor || {}, outs: B.outs || {},
               ins: B.ins || {}, deepIn: op.deep_in || {}, stars: {}, rules: op.rules || [], lockFill: op.lock_fill || "draws", qplay: B.q_play || {} };
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  await ctx.addInitScript(([dg, st, today, src]) => {
    let a = 20261203; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    if (!sessionStorage.getItem("fs:init")) {
      sessionStorage.setItem("fs:init", "1");
      localStorage.setItem("dkcbb:slatePick", JSON.stringify({ day: today, dg: dg }));
      localStorage.setItem("dkcbb:" + dg, JSON.stringify(st));
      if (src && src.length) localStorage.setItem("dkcbb-src:" + dg, JSON.stringify(src.map(f => ({ name: f.name, text: f.text, at: "2000-01-01T00:00:00.000Z" }))));
    }
  }, [dg, st, today, N.sources || []]);
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await routes(pg);
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row", { timeout: 120000 });
  const out = await pg.evaluate(async ([B, dg]) => {
    if (String(slate.draft_group_id) !== dg) { $("slate").value = dg; pick(); }
    if (String(slate.draft_group_id) !== dg) return { err: "slate " + dg + " not in the morning file at lock" };
    const lr = loadBuild(B);
    if (lr.err) return { err: lr.err };
    // the small-field contests' fields (2026-12-12): built when a small contest first asks (dk.html smallField), so ask for each
    // small contest here and its types.small / types.small_sharp are saved with the rest
    if (typeof smallField === "function") (slate.contests || []).forEach(c => { if (fieldClass(c) === "small") fieldFor(c); });
    const F = fieldOf(), types = {}, classes = {};
    if (F && F.types) Object.keys(F.types).forEach(k => { if (F.types[k] && F.types[k].length) types[k] = F.types[k].map(L => (L.ids || L).map(String)); });
    (slate.contests || []).forEach(c => { classes[String(c.id)] = fieldClass(c); });
    // T3 (2026-12-07): PREVIOUS, each gamma'd class's P+D field toward the shown ownership (gamma 1), as the page drew it before
    // (the page rebuilt with OWN_GAMMA empty, outs and all, after the live fields are read; then put back). From 2026-12-10 the
    // live arm is the shown ownership (the 12-10 stack, cap 80) ^ OWN_GAMMA (1.05), before it the field file's ownership ^
    // OWN_GAMMA_PREV (1.25); emptying OWN_GAMMA gives gamma 1 toward the shown ownership under either. puj: the live arm's
    // definition as this replay drew it (VAINFO.puj_gamma / puj_base), so the grading keeps the two definitions apart.
    const puj = typeof VAINFO !== "undefined" && VAINFO && VAINFO.puj_base ? { gamma: VAINFO.puj_gamma, base: VAINFO.puj_base } : null;
    const prev = {};
    // the CBB freeze (2026-12-16 -> the week of 2027-01-04, Jon via the hub): the T3 PREVIOUS field is off (types_prev {}); the live
    // fields above are unchanged. PREVIOUS: false
    const FREEZE_OFF = true;
    if (!FREEZE_OFF && F && F.types && typeof OWN_GAMMA !== "undefined" && Object.keys(OWN_GAMMA).length) {
      const G = OWN_GAMMA; OWN_GAMMA = {}; adjustField();
      const P = fieldOf();
      Object.keys(G).forEach(k => { if (P && P.types && P.types[k] && P.types[k].length) prev[k] = P.types[k].map(L => (L.ids || L).map(String)); });
      OWN_GAMMA = G; adjustField();
    }
    return { types, classes, types_prev: prev, puj };
  }, [B, dg]);
  out.errors = errors;
  process.stdout.write(JSON.stringify(out));
  await ctx.close();
})().catch(e => { console.error(e); process.exit(1); });
