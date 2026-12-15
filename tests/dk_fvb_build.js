// The browser-built field in the build (2026-12-15, the hub): with the field's view built in this browser, buildDoc writes
// own_model.fvb (the set and settings, the GJ file's name and git blob sha, the field's raw and fixed shares to 3 decimals,
// the raked lineups) so battle-royale-research dk_own_live can grade it when the server's field carried no params.fv. The
// fixture of dk_field_wait.js (made-up Gajewski points). Field: Server (previous): no fvb.
//   node tests/dk_fvb_build.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const COEF = { c0: -26.704, b: { chalk_team: 0.498, big: 4.124, val_gj: 5.219, ou_c: 0.1318 }, from: 10, chalk: 15, big_pts: 10.0,
               layers: { gap: false, outlier: true, keep: 0.4, floor_from: 3.0, floor_coef: 1.5 }, version: "own-2026-12-12-field-view" };

(async () => {
  const morning = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_morning.json")));
  morning.slates.forEach(s => { s.day = "2026-12-12"; s.locked = false; });
  const field = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_field.json")));
  Object.values(field.slates).forEach(s => { s.own_raw = Object.assign({}, s.own); s.params = Object.assign({}, s.params, { fv: { on: true, coef: COEF } }); });
  const va = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_own_va.json"))); va.fv = COEF;
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "fvbbuild-")), { viewport: { width: 1440, height: 1000 } });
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
  const txt = await pg.evaluate(() => {
    const hd = "Player\tTeam\tSalary\tTTL Min\tFPTs";
    const t = [hd].concat(rows.filter(r => r.fp_dk != null).map((r, i) => [r.name, r.team, r.salary, r.min == null ? 20 : r.min, Math.max(0, Math.round(100 * r.fp_dk * (1 + 0.25 * Math.sin(i))) / 100)].join("\t"))).join("\n") + "\n";
    localStorage.setItem(blendKey(), JSON.stringify([{ name: "gajewski.tsv", text: t, at: "2026-12-12T00:00:00Z" }]));
    blendLoad(); fvbKick(); return t;
  });
  const b0 = await pg.evaluate(() => { const d = buildDoc(); return d.own_model && d.own_model.fvb; });
  check("while the field builds: no fvb in the build", !b0, JSON.stringify(b0 || null).slice(0, 200));
  await pg.waitForFunction(() => { const F = fieldDoc.slates[String(slate.draft_group_id)]; return F && F.fvb && FVB.gj[String(slate.draft_group_id)]; }, null, { timeout: 600000, polling: 500 });
  const r = await pg.evaluate(() => { const F = fieldDoc.slates[String(slate.draft_group_id)], d = buildDoc(), s = JSON.stringify(d);
    return { fvb: d.own_model.fvb, raw: F.own_raw, own: F.own, field: F.field, version: d.own_model.version, size: s.length,
             ids: (s.match(/.{60}(?<!\d)[34]\d{9}(?!\d)/g) || []).slice(0, 3), mail: /[\w.+-]+@[\w-]+\.[\w.]+/.test(s) }; });
  const b = Buffer.from(txt, "utf8"), sha = crypto.createHash("sha1").update(Buffer.concat([Buffer.from("blob " + b.length + "\0"), b])).digest("hex");
  const f = r.fvb || {}, r3 = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 1000) / 1000]));
  check("fvb written: the set, on, and the settings it ran with", f.params && f.params.on === true && JSON.stringify(f.params.coef) === JSON.stringify(COEF) && f.params.gj_n > 0 && f.params.q === 1 && typeof f.params.median_gap === "number", JSON.stringify(f.params || null).slice(0, 300));
  check("fvb: the GJ file's name and git blob sha", f.gj_file && f.gj_file.name === "gajewski.tsv" && f.gj_file.sha === sha, JSON.stringify(f.gj_file) + " " + sha);
  check("fvb: the field's raw and fixed shares, 3 decimals, every player", JSON.stringify(f.own_raw) === JSON.stringify(r3(r.raw)) && JSON.stringify(f.own) === JSON.stringify(r3(r.own)) && Object.keys(f.own_raw).length === Object.keys(r.raw).length, Object.keys(f.own_raw || {}).length + " vs " + Object.keys(r.raw).length);
  check("fvb: the raked lineups, as the page holds them", f.field_n === r.field.length && r.field.length > 0 && JSON.stringify(f.field) === JSON.stringify(r.field), f.field_n + " vs " + r.field.length);
  check("fvb: when it was built and how long it took", !!Date.parse(f.at) && f.s > 0 && !("key" in f), JSON.stringify([f.at, f.s]));
  check("the build holds nothing the CI privacy check holds (10-digit 3/4 ids, e-mail)", !r.ids.length && !r.mail, JSON.stringify(r.ids));
  check("the model version unchanged", r.version === "own-2026-12-12-field-view", r.version);
  const srv = await pg.evaluate(() => { $("fieldSrc").value = "server"; $("fieldSrc").dispatchEvent(new Event("change")); const d = buildDoc();
    const out = !!(d.own_model && d.own_model.fvb); $("fieldSrc").value = "browser"; $("fieldSrc").dispatchEvent(new Event("change")); return out; });
  check("Field: Server (previous): no fvb", srv === false);
  check("no page errors", !errors.length, JSON.stringify(errors));
  await ctx.close();
  passes.forEach(p => console.log("ok   " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
