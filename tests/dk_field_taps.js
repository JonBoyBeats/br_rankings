// The field's outs follow the final calls on the page (2026-12-15, Jon; versions.csv field-2026-12-15-src-out): the source
// rules set the starting outs (Eric Freeny, Questionable, GJ 0 minutes), Mark out takes a player out, Play (the pool's one tap
// back, or Play on a Questionable) puts a rules-out player back at his projection on the page, and the browser field rebuilds
// on each tap. The fixture of dk_fvb_build.js (made-up Gajewski points).
//   node tests/dk_field_taps.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const COEF = { c0: -26.704, b: { chalk_team: 0.498, big: 4.124, val_gj: 5.219, ou_c: 0.1318 }, from: 10, chalk: 15, big_pts: 10.0,
               layers: { gap: false, outlier: true, keep: 0.4, floor_from: 3.0, floor_coef: 1.5 }, version: "own-2026-12-12-field-view" };

(async () => {
  const morning = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_morning.json")));
  morning.slates.forEach(s => { s.day = "2026-12-15"; s.locked = false; });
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
    const t = [hd].concat(rows.filter(r => r.fp_dk != null).map((r, i) => [r.name, r.team, r.salary, r.name === "Eric Freeny" ? 0 : r.min == null ? 20 : r.min, r.name === "Eric Freeny" ? 0 : Math.max(0, Math.round(100 * r.fp_dk * (1 + 0.25 * Math.sin(i))) / 100)].join("\t"))).join("\n") + "\n";
    localStorage.setItem(blendKey(), JSON.stringify([{ name: "gajewski.tsv", text: t, at: "2026-12-12T00:00:00Z" }]));
    blendLoad(); fvbKick(); return t;
  });
  // wait for the browser field whose fvbKick key is the current one; return its src_out record and lineups
  const built = async () => {
    await pg.waitForFunction(() => { const dg = String(slate.draft_group_id), F = fieldDoc.slates[dg]; fvbKick();
      return F && F.fvb && !FVB.busy && FVB.done[dg] && fieldDoc.slates[dg] === FVB.done[dg].F; }, null, { timeout: 600000, polling: 500 });
    return pg.evaluate(() => { const F = fieldDoc.slates[String(slate.draft_group_id)], ids = {};
      (F.field_pool || []).forEach(L => L.forEach(k => ids[k] = (ids[k] || 0) + 1));
      return { rec: F.params.src_out, n: ids, raw: F.own_raw, at: F.fvb.at, rec2: buildDoc().own_model.fvb.params.src_out }; });
  };
  const ids = await pg.evaluate(() => { const by = n => rows.find(r => r.name === n).id;
    return { A: by("Eric Freeny"), B: rows.filter(r => r.status !== "Out" && r.name !== "Eric Freeny").sort((a, b) => b.fp_dk - a.fp_dk)[0].id }; });
  const A = ids.A, B = ids.B;
  let s = await built();
  check("start: the rules' out (Questionable, GJ 0) is out of the field, recorded; the version on it", s.rec.auto.indexOf(A) >= 0 && s.rec.out.indexOf(A) >= 0 &&
        !s.n[A] && s.raw[A] === 0 && s.rec.version === "field-2026-12-15-src-out" && JSON.stringify(s.rec2) === JSON.stringify(s.rec), JSON.stringify(s.rec).slice(0, 200));
  check("start: the most projected player is in the field", s.n[B] > 0 && s.rec.out.indexOf(B) < 0);
  const t0 = s.at;
  await pg.evaluate(id => { state.outs[id] = 1; save(); applyOuts(); renderPlayers(); }, B);
  s = await built();
  check("Mark out: the field rebuilds without him, recorded as out", s.at !== t0 && !s.n[B] && s.raw[B] === 0 && s.rec.out.indexOf(B) >= 0, JSON.stringify([s.n[B], s.rec.out.length]));
  const t1 = s.at;
  const pA = await pg.evaluate(id => { togglePool(id); return Math.round(proj(byId(id)) * 100) / 100; }, A);
  s = await built();
  check("Play (the pool's tap back): the rules' out rebuilds into the field at his projection on the page", s.at !== t1 && s.rec.out.indexOf(A) < 0 &&
        JSON.stringify(s.rec.played) === JSON.stringify([[A, pA]]) && pA > 0 && s.n[A] > 0, JSON.stringify([pA, s.rec.played, s.n[A]]));
  const t2 = s.at;
  await pg.evaluate(id => { togglePool(id); }, A);
  const off = await pg.evaluate(id => { const r = byId(id); return { deepOut: r.deepOut, p: proj(r) }; }, A);
  check("the tap back undone: out of the pool again at Proj 0", off.deepOut === true && off.p === 0, JSON.stringify(off));
  const on = await pg.evaluate(id => { document.querySelector('.row[data-id="' + id + '"] .qplay').click(); const r = byId(id);
    return { deepOut: r.deepOut, p: Math.round(proj(r) * 100) / 100, ours: Math.round(projOurs(r) * 100) / 100 }; }, A);
  check("Play on the Questionable (the button): ours overrides, as the tap back does: in the pool, Proj ours", on.deepOut === false && on.p === on.ours && on.p > 0, JSON.stringify(on));
  s = await built();
  check("Play on the Questionable: the field rebuilds with him in at ours", s.at !== t2 && JSON.stringify(s.rec.played) === JSON.stringify([[A, on.p]]) && s.n[A] > 0, JSON.stringify([s.rec.played, s.n[A]]));
  await pg.evaluate(ids => { delete state.qplay[ids.A]; delete state.outs[ids.B]; save(); applyOuts(); }, ids);
  s = await built();
  check("undo both: back to the rules' start (him out, the marked player in)", s.rec.out.indexOf(A) >= 0 && !s.n[A] && s.n[B] > 0 && !s.rec.played.length);
  check("no page errors", !errors.length, JSON.stringify(errors));
  await ctx.close();
  passes.forEach(p => console.log("ok   " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
