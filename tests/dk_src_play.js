// Rule 6 with RotoWire (2026-12-15, Jon: "it will use us and RotoWire's proj ... Yes, mix in RotoWire"; Grant Polk 158003): a player
// Gajewski has at 0 minutes, played back in (the pool's tap back or Play on a Questionable), projects at the mean of ours and
// RotoWire when RotoWire lists him with minutes (scaled as the blend is: ours x mean / fp_dk), else ours. Made-up source files.
//   node tests/dk_src_play.js [root dir]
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
  const ids = await pg.evaluate(() => {
    const A = rows.find(r => r.name === "Eric Freeny"), B = rows.find(r => !r.status && r.fp_dk > 5 && r.min > 12 && r.name !== "Eric Freeny");
    const lo = rows.filter(r => !r.status && r.fp_dk > 1 && r.min > 0 && r.min < 7), C = lo[0], E = lo[1];      // our punts
    const hd = "Player\tTeam\tSalary\tTTL Min\tFPTs", z = r => r.id === A.id || r.id === B.id;
    const gmin = r => z(r) ? 0 : r.id === C.id ? 13 : r.id === E.id ? 5 : r.min == null ? 20 : r.min;
    const gj = [hd].concat(rows.filter(r => r.fp_dk != null).map(r => [r.name, r.team, r.salary, gmin(r), z(r) ? 0 : r.fp_dk].join("\t"))).join("\n") + "\n";
    const rw = [hd].concat(rows.filter(r => r.fp_dk != null && r.id !== B.id).map(r => [r.name, r.team, r.salary, r.id === A.id ? 20 : r.min == null ? 20 : r.min, r.id === A.id ? 14 : r.fp_dk].join("\t"))).join("\n") + "\n";
    localStorage.setItem(blendKey(), JSON.stringify([{ name: "gajewski.tsv", text: gj, at: "2026-12-15T00:00:00Z" }, { name: "rotowire.tsv", text: rw, at: "2026-12-15T00:00:00Z" }]));
    blendLoad(); renderPlayers();
    const pool = r => ({ rule: BLEND.rule[r.id], ours: r.min, deepOut: r.deepOut, punt: isPunt(r), usable: usable(r), p: Math.round(proj(r) * 100) / 100,
                         want: Math.round(DKSim.gatedProj(r, gate) * (minScale[r.id] || 1) * (13 * r.fp_dk / r.min) / r.fp_dk * 100) / 100 });
    return { C: pool(C), E: pool(E), A: A.id, B: B.id, fa: A.fp_dk, rwA: BLEND.per[A.id].rotowire, rwB: BLEND.per[B.id] && BLEND.per[B.id].rotowire || null, ruleA: BLEND.rule[A.id], ruleB: BLEND.rule[B.id] };
  });
  check("setup: GJ 0 for both; RotoWire lists A (20 min, 14) and not B; A out (Q, GJ 0), B X", ids.rwA && ids.rwA.min === 20 && ids.rwA.fp === 14 && !ids.rwB && ids.ruleA === "q0" && ids.ruleB === "x", JSON.stringify(ids));
  check("ours under 8, GJ 13 (rule 3): in the pool by default and usable, not a punt, Proj GJ minutes x our rate", ids.C.rule === "gjmin" && ids.C.ours < 8 &&
        ids.C.deepOut === false && ids.C.punt === false && ids.C.usable === true && Math.abs(ids.C.p - ids.C.want) < 0.011, JSON.stringify(ids.C));
  check("ours under 8, GJ 5 (rule 2, X): out of the pool by default, not usable", ids.E.rule === "x" && ids.E.deepOut === true && ids.E.usable === false, JSON.stringify(ids.E));
  const r2 = x => Math.round(x * 100) / 100;
  const pr = () => pg.evaluate(ids => [ids.A, ids.B].map(id => { const r = byId(id); return { p: proj(r), ours: projOurs(r), deepOut: r.deepOut }; }), ids);
  let [a, b] = await pr();
  check("before Play: both at 0 and out of the pool", a.p === 0 && b.p === 0 && a.deepOut && b.deepOut, JSON.stringify([a, b]));
  await pg.evaluate(ids => { togglePool(ids.A); togglePool(ids.B); }, ids);
  [a, b] = await pr();
  check("the tap back, RotoWire lists him: the mean of ours and RotoWire, scaled as the blend (ours x mean / fp_dk)", a.ours > 0 && Math.abs(a.p - a.ours * ((ids.fa + 14) / 2) / ids.fa) < 1e-9 && !a.deepOut, JSON.stringify([a, ids.fa]));
  check("the tap back, RotoWire doesn't list him: ours (PREVIOUS)", b.ours > 0 && b.p === b.ours && !b.deepOut, JSON.stringify(b));
  await pg.evaluate(ids => { togglePool(ids.A); }, ids);
  [a] = await pr();
  check("undone: 0 again", a.p === 0 && a.deepOut);
  await pg.evaluate(id => { document.querySelector('.row[data-id="' + id + '"] .qplay').click(); }, ids.A);
  [a] = await pr();
  check("Play on the Questionable: the same mix", Math.abs(a.p - a.ours * ((ids.fa + 14) / 2) / ids.fa) < 1e-9 && !a.deepOut, JSON.stringify(a));
  const shown = await pg.evaluate(id => document.querySelector('.row[data-id="' + id + '"] input.proj').value, ids.A);
  check("the row's Proj box shows the mixed projection", shown === a.p.toFixed(0), shown + " vs " + a.p.toFixed(0));
  check("no page errors", !errors.length, JSON.stringify(errors));
  await ctx.close();
  passes.forEach(p => console.log("ok   " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
