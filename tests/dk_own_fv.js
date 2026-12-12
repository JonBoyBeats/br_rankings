// The field's view on the page (2026-12-12; battle-royale-research dk_cbb_field.FV, dk_own_va.FV_COEF): the slate's field file
// says params.fv.on and carries the set (params.fv.coef); the page then runs VA with that set and its layers. Flag off or absent
// (no Gajewski file banked): the live chain, unchanged. The fixture slate (11-16) dated 12-12 so the live stack and 6b are on, its
// own as the raw field, and made-up Gajewski points (fp_dk x 1 + 0.25 sin: no paid data).
//   node tests/dk_own_fv.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const COEF = { c0: -26.704, b: { chalk_team: 0.498, big: 4.124, val_gj: 5.219, ou_c: 0.1318 }, from: 10, chalk: 15, big_pts: 10.0,
               layers: { gap: false, outlier: true, keep: 0.4, floor_from: 3.0, floor_coef: 1.5 }, version: "own-2026-12-12-field-view" };

async function run(fv) {
  const morning = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_morning.json")));
  morning.slates.forEach(s => { s.day = "2026-12-12"; });
  const field = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_field.json")));
  Object.values(field.slates).forEach(s => { s.own_raw = Object.assign({}, s.own); if (fv !== undefined) s.params = Object.assign({}, s.params, { fv: fv }); });
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "ownfv-")), { viewport: { width: 1440, height: 1000 } });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  const json = (r, d) => r.fulfill({ body: JSON.stringify(d), contentType: "application/json" });
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/dk_cbb_morning/, r => json(r, morning));
  await pg.route(/dk_cbb_field/, r => json(r, field));
  await pg.route(/dk_cbb_own_va\.json/, r => r.fulfill({ path: path.join(FIX, "dk_cbb_own_va.json"), contentType: "application/json" }));
  for (const [re, f] of [[/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]]) await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation/, r => r.fulfill({ status: 404, body: "" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  const out = await pg.evaluate(() => {
    const hd = "Player\tTeam\tSalary\tTTL Min\tFPTs";
    const txt = [hd].concat(rows.filter(r => r.fp_dk != null).map((r, i) => [r.name, r.team, r.salary, r.min == null ? 20 : r.min, Math.max(0, Math.round(100 * r.fp_dk * (1 + 0.25 * Math.sin(i))) / 100)].join("\t"))).join("\n") + "\n";
    localStorage.setItem(blendKey(), JSON.stringify([{ name: "gajewski.tsv", text: txt, at: "2026-12-12T00:00:00Z" }]));
    blendLoad();
    const F0 = fieldDoc.slates[String(slate.draft_group_id)], gj = {};
    Object.keys(BLEND.per).forEach(id => { const x = BLEND.per[id].gajewski; if (x && x.fp != null) gj[id] = x.fp; });
    const players = {}; rows.forEach(r => { players[r.id] = { team: r.team, status: r.status, salary: r.salary, fp_dk: r.fp_dk, last5: r.last5, dk_avg: r.dk_avg, game: r.game, ou: r.ou, spread: r.spread }; });
    const F = vaField(F0), p = F0.params && F0.params.fv;
    const want = p && p.on && p.coef ? DKBlend.capOwn(DKBlend.ownVA(players, F0.own_raw, p.coef, gj, { imp: true, outlier: !!p.coef.layers.outlier, stack: p.coef.layers }), DKBlend.STACK.cap)
                                     : DKBlend.capOwn(DKBlend.ownVA(players, F0.own_raw, OWNVA.current, gj, { imp: true, outlier: true }), DKBlend.STACK.cap);
    return { info: VAINFO, own: F.own, want: want, ng: Object.keys(gj).length };
  });
  await ctx.close();
  return Object.assign(out, { errors });
}

(async () => {
  const on = await run({ on: true, coef: COEF }), off = await run({ on: false, coef: null }), none = await run(undefined), nocoef = await run({ on: true, coef: null });
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  check("made-up Gajewski file loaded", on.ng > 50, on.ng);
  check("flag on: version own-2026-12-12-field-view, layer 2 off, 6b on, layer 1 / 3 / floor run", on.info.version === "own-2026-12-12-field-view" && on.info.steps && !("l2" in on.info.steps)
        && on.info.gjo === true && on.info.steps.l1 > 0 && on.info.steps.l3 >= 0 && on.info.steps.floor >= 0, JSON.stringify(on.info.steps));
  check("flag on: = capOwn(80) of DKBlend.ownVA with the file's set and its layers", same(on.own, on.want));
  check("flag off: the live chain (own-2026-12-12-gj-outlier-sal, layer 2 on), = capOwn(ownVA(current, 6b))", off.info.version === "own-2026-12-12-gj-outlier-sal" && "l2" in off.info.steps && same(off.own, off.want));
  check("no flag (no GJ file banked): identical to flag off", same(none.own, off.own) && same(none.info, off.info));
  check("flag on without the set: the live chain (never a mix)", same(nocoef.own, off.own) && nocoef.info.version === off.info.version);
  check("flag on moves the ownership", !same(on.own, off.own));
  check("no page errors", ![on, off, none, nocoef].some(x => x.errors.length), JSON.stringify([on, off, none, nocoef].map(x => x.errors)));
  passes.forEach(p => console.log("ok   " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
