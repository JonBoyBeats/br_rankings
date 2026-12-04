// LATE SWAP LS1/LS2 inputs (2026-12-04, battle-royale-research lateswap_prereg_2026-12-04; analysis only): for one saved
// build, the real page (dk.html, headless) on the slate as it stood when the build was saved (the fill shadows' setup:
// Load build, the operator's saved state, the paid source files blended where the build blended them), and every
// player as the Swap step would read him: proj(r) (Out = 0), status, the field's ownership (fieldOf().own: VA where
// Gajewski was loaded), the card fields the swap uses, and the night noise (fieldDoc.z). The output holds the blended
// projections, so it is written to battle-royale-research only (scripts/dk_ls.py).
//   node scripts/dk_ls_inputs.js <night.json> <build.json>   (night.json: scripts/dk_fill_shadow.py night_files)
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
    const own = (fieldOf() && fieldOf().own) || {};
    const players = rows.map(r => ({ id: String(r.id), name: r.name, team: r.team, game: r.game, roster: r.roster || r.position || "", salary: r.salary,
      game_start: r.game_start, event: r.event ? String(r.event) : "", espn: r.espn ? String(r.espn) : "", status: r.status || "", miss_dk: r.miss_dk,
      min: r.min || 0, proj: r.status === "Out" ? 0 : proj(r), own: own[r.id] || 0 }));
    return { players, z: fieldDoc.z, blend: !!BLEND, own_model: (B.own_model || {}).model || null };
  }, [B, dg]);
  out.errors = errors;
  process.stdout.write(JSON.stringify(out));
  await ctx.close();
})().catch(e => { console.error(e); process.exit(1); });
