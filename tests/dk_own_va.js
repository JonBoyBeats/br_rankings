// VA's page test (2026-12-01): the ownership arm's PROVISIONAL change. Made-up coefficients and a made-up Gajewski file
// on the 2026-11-16 fixture slate (no paid data in this public repo). Without a Gajewski file the page keeps ours (V0)
// and says so; with one, the ownership is DKBlend.ownVA on the raw field ownership, sums to 800, the field is re-weighted
// toward it, the saved build records the model, and Clear sources goes back to ours.
//
//   node tests/dk_own_va.js
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const B = require("../dk_blend.js");

const ROOT = path.join(__dirname, ".."), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ownva-"));
// the fixture field with its raw ownership (the published field carries own_raw; the fixture predates it)
const fd = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_field.json")));
Object.values(fd.slates).forEach(s => { s.own_raw = Object.assign({}, s.own); });
const fieldPath = path.join(tmp, "field.json"); fs.writeFileSync(fieldPath, JSON.stringify(fd));
const coef = { current: { c0: -30, b: { chalk_team: -1, big: 4, val_gj: 8 }, from: 10, chalk: 15, big_pts: 10, version: "own-2026-12-01-va", fitted_at: "2026-12-01T06:00:00Z" } };
const coefPath = path.join(tmp, "va.json"); fs.writeFileSync(coefPath, JSON.stringify(coef));
const gjf = path.join(tmp, "gajewski.tsv");
fs.writeFileSync(gjf, ["Player\tTeam\tPos\tSalary\tOpp\tTTL Min\tFPTs", "Milan Momcilovic\tUK\tF\t8600\tGRAM\t32\t44.0",
  "Malachi Moreno\tUK\tF\t8200\tGRAM\t28\t26.0", "Ousmane N'Diaye\tUK\tF\t5300\tGRAM\t20\t21.7"].join("\n") + "\n");

// the rule itself, no page
const pl = { a: { team: "X", salary: 8000, fp_dk: 40, dk_avg: 35, last5: [["d", 30, 50]] }, b: { team: "X", salary: 5000, fp_dk: 25 }, d: { team: "Y", salary: 3000, fp_dk: 9 } };
const v = B.ownVA(pl, { a: 40, b: 20, d: 5 }, coef.current, { a: 44 });
check("ownVA: a = 40 - 30 - 2 + 4 + 8 x 5.5 = 56 before the scale; under FROM untouched", Math.abs(v.a - 56 * 800 / 89) < 0.01 && Math.abs(v.d - 5 * 800 / 89) < 0.01, JSON.stringify(v));
// the ownership cap (2026-12-03 hotfix): nobody over OWN_CAP, the excess spread in proportion, the sum kept
{ const o = { a: 109, b: 81, c: 76, d: 63, e: 63 }; for (let i = 0; i < 60; i++) o["p" + i] = 408 / 60;
  const c = B.capOwn(o), sum = Object.values(c).reduce((t, x) => t + x, 0);
  check("capOwn: max at OWN_CAP 85, sum still 800, order kept", B.OWN_CAP === 85 && Math.max(...Object.values(c)) <= 85 && Math.abs(sum - 800) < 0.5 && c.b > c.c && c.c > c.d && c.p0 > o.p0, JSON.stringify([c.a, c.b, c.c, c.p0, sum]));
  const u = B.capOwn({ a: 50, b: 30 });
  check("capOwn: nothing over the cap -> unchanged", u.a === 50 && u.b === 30, JSON.stringify(u)); }
check("ownVA: sums to 800", Math.abs(Object.values(v).reduce((t, x) => t + x, 0) - 800) < 0.05);
// the game total term (2026-12-03): G1 150, G2 140 (mean 145); a game with no line gets 0 and is counted
const pt = { a: Object.assign({}, pl.a, { game: "G1", ou: 150 }), b: Object.assign({}, pl.b, { game: "G1", ou: "150" }), d: Object.assign({}, pl.d, { game: "H" }), e: { team: "Z", salary: 4000, fp_dk: 10, game: "G2", ou: 140 } };
const oc = B.ouCentred(pt);
check("ouCentred: +5 / -5 around the games' mean; no line -> 0, counted", oc.c.a === 5 && oc.c.e === -5 && oc.c.d === 0 && oc.noLine === 1, JSON.stringify(oc));
const ct = Object.assign({}, coef.current, { b: Object.assign({}, coef.current.b, { ou_c: 2 }) });
const vt = B.ownVA(pt, { a: 40, b: 20, d: 5, e: 0 }, ct, { a: 44 }), vn = B.ownVA(pt, { a: 40, b: 20, d: 5, e: 0 }, coef.current, { a: 44 });
// a: 56 + 2 x 5 = 66; b: 20 - 30 - 2 + 8 x 5 + 2 x 5 = 38; d under FROM 5; e under FROM 0 -> total 109
check("ownVA with ou_c: the term on players over FROM, then the scale", Math.abs(vt.a - 66 * 800 / 109) < 0.01 && Math.abs(vt.b - 38 * 800 / 109) < 0.01, JSON.stringify(vt));
check("ownVA without an ou_c coefficient ignores the line", Math.abs(vn.a - v.a) < 1e-9);

(async () => {
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = []; pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, path.join(FIX, "dk_cbb_morning.json")], [/dk_cbb_field\.json/, fieldPath], [/dk_cbb_own_va/, coefPath],
                         [/cbb_news/, path.join(FIX, "cbb_news.json")], [/dk_cbb_teams/, path.join(FIX, "dk_cbb_teams.json")]])
    await pg.route(re, r => r.fulfill({ path: f, contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|bank_noise/, r => r.fulfill({ status: 404, body: "" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector(".row");
  const v0 = await pg.evaluate(() => ({ line: $("ownLine").textContent, model: VAINFO.model, adj: !!fieldAdj, own: Object.assign({}, fieldOf().own) }));
  check("no Gajewski file: ours (V0), flagged", v0.model === "V0" && /no Gajewski file, using ours/.test(v0.line) && !v0.adj, JSON.stringify([v0.model, v0.line]));
  await pg.setInputFiles("#srcFiles", [gjf]);
  await pg.waitForFunction(() => VAINFO.model === "VA");
  const va = await pg.evaluate(() => {
    const F = fieldOf(), F0 = fieldDoc.slates[String(slate.draft_group_id)], sum = Object.values(F.own).reduce((t, x) => t + x, 0);
    const players = {}; rows.forEach(r => { players[r.id] = { team: r.team, status: r.status, salary: r.salary, fp_dk: r.fp_dk, last5: r.last5, dk_avg: r.dk_avg }; });
    const gj = {}; Object.keys(BLEND.per).forEach(id => { if (BLEND.per[id].gajewski) gj[id] = BLEND.per[id].gajewski.fp; });
    const want = DKBlend.ownVA(players, F0.own_raw, OWNVA.current, gj);
    return { line: $("ownLine").textContent, sum, same: Object.keys(want).every(k => Math.abs((F.own[k] || 0) - want[k]) < 1e-9), n: F.field.length, n0: F0.field.length,
             differs: Object.keys(F0.own).some(k => Math.abs((F.own[k] || 0) - F0.own[k]) > 0.5), v0kept: !!F.own_v0 };
  });
  check("Gajewski loaded: VA, flagged with the coefficients' date", /Ownership: VA/.test(va.line) && /2026-12-01/.test(va.line), va.line);
  check("VA ownership = DKBlend.ownVA on the raw field ownership", va.same);
  check("VA ownership sums to 800", Math.abs(va.sum - 800) < 0.1, va.sum);
  check("VA differs from ours somewhere; ours kept as own_v0", va.differs && va.v0kept);
  check("the field re-weighted at its size", va.n === va.n0, va.n + " vs " + va.n0);
  const md = await pg.evaluate(() => { var b = null; try { b = Object.assign({}, VAINFO); } catch (e) {} return b; });
  check("the build's own_model reads VA", md && md.model === "VA" && md.version === "own-2026-12-01-va", JSON.stringify(md));
  check("a field file without field_pool keeps vaReweight's redraw (PREVIOUS), logged with its duplication",
        md && md.field === "redraw" && md.field_dup && md.field_dup.field && md.field_dup.field.dup_any >= 0, JSON.stringify(md));
  // P+D (2026-12-03): with field_pool, main's field is DKSim.vaFieldPD on the pool at the field's size, flagship's with
  // its own (VA_PD.flagship); fieldFor serves the contest's type. T3 (versions.csv field-2026-12-07-t3-puj-gamma): the
  // flagship's P+D draws toward the field file's ownership ^ OWN_GAMMA.flagship (ownTarget), mains toward the VA ownership
  const pv = await pg.evaluate(() => {
    const F0 = fieldDoc.slates[String(slate.draft_group_id)], pool = F0.field.concat(F0.field.map(L => L.slice().reverse()));
    const r = vaField(Object.assign({}, F0, { field_pool: pool }));
    const saved = fieldAdj; fieldAdj = r;
    const main = { id: 1, name: "CBB $5 And-One", size: 5000 }, flag = { id: 2, name: "CBB $3 Pull Up Jumper", size: 400 };
    const out = { field: VAINFO.field, dup: VAINFO.field_dup, n: r.field.length, n0: F0.field.length,
                  main: JSON.stringify(r.types.main) === JSON.stringify(DKSim.vaFieldPD(pool, r.own, VA_PD.main, F0.field.length, 11)),
                  isMain: r.field === r.types.main, flagPD: JSON.stringify(r.types.flagship) === JSON.stringify(DKSim.vaFieldPD(pool, ownTarget(F0.own, OWN_GAMMA.flagship), VA_PD.flagship, F0.field.length, 11)),
                  forMain: fieldFor(main) === r.types.main, forFlag: fieldFor(flag) === r.types.flagship };
    fieldAdj = saved; adjustField();
    return out;
  });
  check("with field_pool: main's and flagship's fields are DKSim.vaFieldPD on the pool (main's the field; flagship's toward own ^ 1.25, T3), fieldFor by type",
        pv.field === "pd" && pv.main && pv.isMain && pv.flagPD && pv.forMain && pv.forFlag && pv.n === pv.n0 && pv.dup && pv.dup.main, JSON.stringify(pv));
  // the contest classes (2026-12-03): And-One, Quarter Jukebox, Dime Time share main's field, Pull Up Jumper flagship's,
  // by family whatever profile a contest is set to; the cut values each contest on its own payout table. The High Five
  // is a main from 2026-12-07 (versions.csv classes-2026-12-07-high-five-main-small-group; before, a flagship by size)
  const cl2 = await pg.evaluate(async () => {
    const F0 = fieldDoc.slates[String(slate.draft_group_id)], pool = F0.field.concat(F0.field.map(L => L.slice().reverse()));
    const r = vaField(Object.assign({}, F0, { field_pool: pool })), saved = fieldAdj; fieldAdj = r;
    const mk = (id, name, size) => ({ id, name, size, entry_fee: 1, payouts: [[1, 1, 100], [2, 5, 20], [6, Math.round(size / 5), 2]] });
    const ao = mk(11, "CBB $1K And-One", 1000), qj = mk(12, "CBB $200 Quarter Jukebox", 800), dt = mk(13, "CBB $50 Dime Time [Just $0.10!]", 500), puj = mk(14, "CBB $4K Pull Up Jumper", 300);
    const P = {}; P[String(ao.id)] = "flagship"; P[String(puj.id)] = "main"; store(profKey(), P);      // profiles set against their family
    const o = { cls: [ao, qj, dt, puj].map(fieldClass), fld: [ao, qj, dt, puj].map(c => fieldFor(c) === r.types[fieldClass(c)]),
                other: fieldClass({ id: 15, name: "CBB $500 High Five", size: 118 }) };
    store(profKey(), {});
    // cut: two contests on one field; changing one's payout table leaves the other's values alone and moves its own
    const bank = r.types.main.slice(0, 12).map(ids => ({ ids: ids.slice() })), cx = ctx();
    const run = async q => { const res = await DKSim.cutPool(Object.assign(cx, { random: DKSim.seeded(5) }), bank, [{ contest: ao, n: 1, field: fieldFor(ao) }, { contest: q, n: 1, field: fieldFor(q) }],
                                                             r.field, fieldDoc.z, bank.length, 0.1, 200, null, null, { mode: "equal" }); return bank.map((L, i) => res.est(i)); };
    const a = await run(qj), b = await run(Object.assign({}, qj, { payouts: [[1, 1, 400], [2, 5, 5]] }));
    o.aoSame = a.every((v, i) => Math.abs(v[0] - b[i][0]) < 1e-9); o.qjMoved = a.some((v, i) => Math.abs(v[1] - b[i][1]) > 1e-6);
    fieldAdj = saved; adjustField();
    return o;
  });
  check("contest classes: And-One / Quarter Jukebox / Dime Time on main's field, Pull Up Jumper on flagship's, whatever the profile; the High Five main",
        JSON.stringify(cl2.cls) === JSON.stringify(["main", "main", "main", "flagship"]) && cl2.fld.every(Boolean) && cl2.other === "main", JSON.stringify(cl2));
  check("contest classes: the cut values each contest on its own payout table", cl2.aoSame && cl2.qjMoved, JSON.stringify(cl2));
  await pg.click("#srcClear");
  const cl = await pg.evaluate(() => ({ model: VAINFO.model, line: $("ownLine").textContent, adj: !!fieldAdj }));
  check("Clear sources: back to ours, flagged", cl.model === "V0" && /using ours/.test(cl.line) && !cl.adj, JSON.stringify(cl));
  check("no page errors", !errors.length, errors.join("; "));
  await b.close();
  passes.forEach(p => console.log("ok   " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
