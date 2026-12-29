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

// step 6b, the GJ-outlier set-and-hold (own-2026-12-12-gj-outlier), on a hand case with test constants (K 1, G0 2, STAR 0.5):
// gaps 2 / 2 / 18 (median 2), per $1k 0.4 / 0.22 / 4.5 (median 0.4); a ($5K) e 0, b ($9K) e < 0, c ($4K) e 16 at GJ value 7 -> target
// 18 over his 5: held at 18 (lift 13), a and b scaled to 782 of 795; d ($3K, GJ 14: under hiFp, out of the medians) would qualify
// (value 4.7, e 7) but is Out (not live): untouched by the hold
{
  const G0 = Object.assign({}, B.GJO);
  check("GJO: fit4's constants (K 1.25, G0 4.0, STAR 0.33, LMAX 33.5; hiFp 15, $6K / $7.5K, value 4.0, e 2.0)",
        JSON.stringify(G0) === JSON.stringify({ hiFp: 15, s1: 6000, s2: 7500, vMin: 4.0, eMin: 2.0, K: 1.25, G0: 4.0, STAR: 0.33, LMAX: 33.5 }), JSON.stringify(G0));
  const P = { a: { salary: 5000, fp_dk: 20 }, b: { salary: 9000, fp_dk: 40 }, c: { salary: 4000, fp_dk: 10 }, d: { salary: 3000, fp_dk: 5, status: "Out" } };
  const gj = { a: 22, b: 42, c: 28, d: 14 }, live = { a: 1, b: 1, c: 1 };
  B.GJO.K = null; const off = B.gjOutlier(P, { a: 500, b: 295, c: 5, d: 0 }, live, gj, {}); B.GJO.K = G0.K;
  Object.assign(B.GJO, { K: 1, G0: 2, STAR: 0.5, LMAX: null });
  const inf = {}, o = B.gjOutlier(P, { a: 500, b: 295, c: 5, d: 0 }, live, gj, inf);
  check("gjOutlier: c held at K x (e + G0) = 18; a, b scaled to 782 of 795; the Out d untouched; the slate keeps 800",
        Math.abs(o.c - 18) < 1e-9 && Math.abs(o.a - 500 * 782 / 795) < 1e-9 && Math.abs(o.b - 295 * 782 / 795) < 1e-9 && o.d === 0 &&
        Math.abs(o.a + o.b + o.c + o.d - 800) < 1e-9 && inf.gjo === 1 && inf.gjo_q === 1 && Math.abs(inf.gjo_lift - 13) < 1e-9, JSON.stringify([o, inf]));
  B.GJO.LMAX = 6.5;
  const g = B.gjOutlier(P, { a: 500, b: 295, c: 5, d: 0 }, live, gj, {});
  check("gjOutlier: the lift guard (LMAX 6.5 < 13) scales the lifts by LMAX / total: c 11.5, the rest to 788.5",
        Math.abs(g.c - 11.5) < 1e-9 && Math.abs(g.a - 500 * 788.5 / 795) < 1e-9, JSON.stringify(g));
  Object.assign(B.GJO, G0);
  check("gjOutlier with K null: no step", off.c === 5 && off.a === 500, JSON.stringify(off));
}
// the rule itself, no page
const pl = { a: { team: "X", salary: 8000, fp_dk: 40, dk_avg: 35, last5: [["d", 30, 50]] }, b: { team: "X", salary: 5000, fp_dk: 25 }, d: { team: "Y", salary: 3000, fp_dk: 9 } };
const v = B.ownVA(pl, { a: 40, b: 20, d: 5 }, coef.current, { a: 44 }, { imp: false });     // VA alone (PREVIOUS)
check("ownVA: a = 40 - 30 - 2 + 4 + 8 x 5.5 = 56 before the scale; under FROM untouched", Math.abs(v.a - 56 * 800 / 89) < 0.01 && Math.abs(v.d - 5 * 800 / 89) < 0.01, JSON.stringify(v));
// the ownership cap (2026-12-03 hotfix): nobody over OWN_CAP, the excess spread in proportion, the sum kept
{ const o = { a: 109, b: 81, c: 76, d: 63, e: 63 }; for (let i = 0; i < 60; i++) o["p" + i] = 408 / 60;
  const c = B.capOwn(o), sum = Object.values(c).reduce((t, x) => t + x, 0);
  check("capOwn: max at OWN_CAP 85, sum still 800, order kept", B.OWN_CAP === 85 && Math.max(...Object.values(c)) <= 85 && Math.abs(sum - 800) < 0.5 && c.b > c.c && c.c > c.d && c.p0 > o.p0, JSON.stringify([c.a, c.b, c.c, c.p0, sum]));
  const u = B.capOwn({ a: 50, b: 30 });
  check("capOwn: nothing over the cap -> unchanged", u.a === 50 && u.b === 30, JSON.stringify(u)); }
{ const gq = { a: 44 }, on = B.ownVA(pl, { a: 40, b: 20, d: 5 }, coef.current, gq, { outlier: true }), offv = B.ownVA(pl, { a: 40, b: 20, d: 5 }, coef.current, gq);
  const ng1 = B.ownVA(pl, { a: 40, b: 20, d: 5 }, coef.current, {}, { outlier: true }), ng0 = B.ownVA(pl, { a: 40, b: 20, d: 5 }, coef.current, {});
  check("ownVA step 6b: no GJ file, outlier on = off (no step); the default (no opts.outlier) is PREVIOUS; on sums to 800",
        JSON.stringify(ng1) === JSON.stringify(ng0) && JSON.stringify(offv) === JSON.stringify(B.ownVA(pl, { a: 40, b: 20, d: 5 }, coef.current, gq, { outlier: false })) &&
        Math.abs(Object.values(on).reduce((t, x) => t + x, 0) - 800) < 0.05, JSON.stringify([on, offv, ng1, ng0])); }
check("ownVA: sums to 800", Math.abs(Object.values(v).reduce((t, x) => t + x, 0) - 800) < 0.05);
// the field's-view layer list (opts.stack, 2026-12-12; switch off): null and the live constants spelled out = the live stack;
// gap false skips layer 2 (battle-royale-research tests/dk_own_va.py: the hand case and JS = Python on banked slates)
{ const gq = { a: 44 }, r0 = { a: 40, b: 20, d: 5 }, live = B.ownVA(pl, r0, coef.current, gq), i1 = {}, i0 = {};
  const same = B.ownVA(pl, r0, coef.current, gq, { stack: null }), spelled = B.ownVA(pl, r0, coef.current, gq, { stack: { gap: true, keep: 0.4, floor_from: 3, floor_coef: 1 } });
  B.ownVA(pl, r0, coef.current, gq, { info: i0 }); B.ownVA(pl, r0, coef.current, gq, { info: i1, stack: { gap: false } });
  check("ownVA opts.stack: null and the live constants = the live stack; gap false skips layer 2",
        JSON.stringify(same) === JSON.stringify(live) && JSON.stringify(spelled) === JSON.stringify(live) && "l2" in i0 && !("l2" in i1), JSON.stringify([i0, i1])); }
// the game total term (2026-12-03): G1 150, G2 140 (mean 145); a game with no line gets 0 and is counted
const pt = { a: Object.assign({}, pl.a, { game: "G1", ou: 150 }), b: Object.assign({}, pl.b, { game: "G1", ou: "150" }), d: Object.assign({}, pl.d, { game: "H" }), e: { team: "Z", salary: 4000, fp_dk: 10, game: "G2", ou: 140 } };
const oc = B.ouCentred(pt);
check("ouCentred: +5 / -5 around the games' mean; no line -> 0, counted", oc.c.a === 5 && oc.c.e === -5 && oc.c.d === 0 && oc.noLine === 1, JSON.stringify(oc));
const ct = Object.assign({}, coef.current, { b: Object.assign({}, coef.current.b, { ou_c: 2 }) });
const vt = B.ownVA(pt, { a: 40, b: 20, d: 5, e: 0 }, ct, { a: 44 }, { imp: false }), vn = B.ownVA(pt, { a: 40, b: 20, d: 5, e: 0 }, coef.current, { a: 44 }, { imp: false });
// a: 56 + 2 x 5 = 66; b: 20 - 30 - 2 + 8 x 5 + 2 x 5 = 38; d under FROM 5; e under FROM 0 -> total 109
check("ownVA with ou_c: the term on players over FROM, then the scale", Math.abs(vt.a - 66 * 800 / 109) < 0.01 && Math.abs(vt.b - 38 * 800 / 109) < 0.01, JSON.stringify(vt));
check("ownVA without an ou_c coefficient ignores the line", Math.abs(vn.a - v.a) < 1e-9);
// layer 1, the implied team total (2026-12-10, own-2026-12-10-va-total-imp); the same hand cases as battle-royale-research
// tests/dk_own_va.py. The spec's example: O/U 150, -6 -> 78, +6 -> 72
{ const ex = B.teamImp({ f: { team: "F", ou: 150, spread: -6 }, u: { team: "U", ou: "150", spread: "6" } });
  check("teamImp: O/U 150, -6 -> 78, +6 -> 72 (mean 75, +3 / -3); TEAM_IMP_COEF 1.0", B.TEAM_IMP_COEF === 1 && ex.c.F === 3 && ex.c.U === -3 && ex.mean === 75 && ex.noLine === 0, JSON.stringify(ex));
  // VA leaves raw alone (FROM 100). A -6 / B +6 in G1 (150): 78 / 72; D +10 / E -10 in G2 (140): 65 / 75; C no line.
  // mean 72.5: A +5.5, B -0.5, D -7.5, E +2.5. A (a3 Out: left out, untouched): 40 -> x 1.1375; B: 50 -> x 0.99; C as is;
  // D: 4, 1 - 7.5 / 4 < 0 -> 0; E: team_own 0 -> none. Pre-scale 114 (113 without layer 1)
  const line = { A: ["G1", 150, -6], B: ["G1", 150, 6], C: ["H", null, null], D: ["G2", 140, 10], E: ["G2", 140, -10] };
  const hp = { a1: "A", a2: "A", a3: "A", b1: "B", b2: "B", c1: "C", d1: "D", d2: "D", e1: "E" }, hpl = {};
  Object.keys(hp).forEach(k => { const t = hp[k]; hpl[k] = { team: t, status: k === "a3" ? "Out" : null, salary: 5000, fp_dk: 20, game: line[t][0], ou: line[t][1], spread: line[t][2] }; });
  const hraw = { a1: 30, a2: 10, a3: 4, b1: 20, b2: 30, c1: 15, d1: 3, d2: 1, e1: 0 }, hcoef = Object.assign({}, coef.current, { from: 100 });
  const ti = B.teamImp(hpl);
  check("teamImp: mean 72.5, imp_c +5.5 / -0.5 / -7.5 / +2.5, one team without a line", ti.mean === 72.5 && ti.c.A === 5.5 && ti.c.B === -0.5 && ti.c.D === -7.5 && ti.c.E === 2.5 && !("C" in ti.c) && ti.noLine === 1, JSON.stringify(ti));
  const want = { a1: 34.125, a2: 11.375, a3: 4, b1: 19.8, b2: 29.7, c1: 15, d1: 0, d2: 0, e1: 0 }, hv = B.ownVA(hpl, hraw, hcoef, {});
  check("layer 1 hand case: favourite up, underdog down, no line / team_own 0 alone, the clipped team at 0, Out untouched, then 800",
        Object.keys(want).every(k => Math.abs(hv[k] - Math.round(want[k] * 800 / 114 * 100) / 100) < 1e-9), JSON.stringify(hv));
  check("layer 1 hand case sums to 800", Math.abs(Object.values(hv).reduce((t, x) => t + x, 0) - 800) < 0.05);
  const h0 = B.ownVA(hpl, hraw, hcoef, {}, { imp: false });
  check("ownVA {imp: false} (PREVIOUS): no shift", Object.keys(hraw).every(k => Math.abs(h0[k] - Math.round(hraw[k] * 800 / 113 * 100) / 100) < 1e-9), JSON.stringify(h0));
  // the order: VA terms, clip, layer 1, scale. e: 12 - 30 - 2 = -20 -> 0 before the shift (X's team_own 84): a 58, b 29, d 2; 89
  const po = { a: Object.assign({}, pl.a), b: Object.assign({}, pl.b), d: Object.assign({}, pl.d), e: { team: "X", salary: 3000, fp_dk: 0 } };
  Object.keys(po).forEach(k => Object.assign(po[k], { game: "G", ou: 150, spread: po[k].team === "X" ? -6 : 6 }));
  const ov = B.ownVA(po, { a: 40, b: 20, d: 5, e: 12 }, coef.current, { a: 44 }, { layers: false });
  check("layer 1 order: VA terms, clip at 0, the shift, then the scale", ov.a === Math.round(58 * 800 / 89 * 100) / 100 && ov.b === Math.round(29 * 800 / 89 * 100) / 100 && ov.e === 0 && ov.d === Math.round(2 * 800 / 89 * 100) / 100, JSON.stringify(ov)); }
// the 12-10 stack (own-2026-12-10-va-stack), the same hand case as battle-royale-research tests/dk_own_va.py: no lines, FROM
// 100, salary 5000. Layer 2: a1 50, a2 15, c1 52.5, a5 (GJ 0) skipped; layer 3: a3 (Q) 4, a5 (GJ 0) 3.2, b1 (missing) 2.4,
// b2 (Q) 1.6; A's 10.8 to a1 and a2 only (a4 Out: no share) x 75.8 / 65; B all cut (lost until the scale): 144.5; scaled to
// 800; the floor on that slate a1 + 2, a3 + 1, c1 + 3: 806; scaled to 800 again
{ const sp = { a1: ["A", null, 20], a2: ["A", null, 20], a3: ["A", "Questionable", 20], a4: ["A", "Out", 20], a5: ["A", null, 20], b1: ["B", null, 20], b2: ["B", "Questionable", 20], c1: ["C", null, 15] };
  const spl = {}; Object.keys(sp).forEach(k => { spl[k] = { team: sp[k][0], status: sp[k][1], salary: 5000, fp_dk: sp[k][2] }; });
  const sraw = { a1: 40, a2: 20, a3: 10, a4: 5, a5: 8, b1: 6, b2: 4, c1: 30 }, sgj = { a1: 25, a2: 15, a3: 20, a4: 20, a5: 0, c1: 30 }, hc = Object.assign({}, coef.current, { from: 100 });
  const pre3 = { a1: 50 * 75.8 / 65, a2: 15 * 75.8 / 65, a3: 4, a4: 5, a5: 3.2, b1: 2.4, b2: 1.6, c1: 52.5 }, fl = { a1: 2, a3: 1, c1: 3 }, info = {};
  const sv = B.ownVA(spl, sraw, hc, sgj, { info: info });
  check("stack constants: gap 0.25, keep 0.4, floor 1.0 over 3.0, cap 80", JSON.stringify(B.STACK) === JSON.stringify({ gap: 0.25, keep: 0.4, floorFrom: 3, floorCoef: 1, cap: 80 }), JSON.stringify(B.STACK));
  check("GJ lists him: DK points there and not 0", B.gjListed(sgj, "a1") && !B.gjListed(sgj, "a5") && !B.gjListed(sgj, "b1"));
  check("stack by hand: layer 2, layer 3 (GJ 0 cut, Out no share, a whole team cut), the floor on the 800 slate, 800",
        Object.keys(pre3).every(k => Math.abs(sv[k] - Math.round((pre3[k] * 800 / 144.5 + (fl[k] || 0)) * 800 / 806 * 100) / 100) < 0.011), JSON.stringify(sv));
  check("stack: each step's count", JSON.stringify(info) === JSON.stringify({ l1: 0, l2: 5, l3: 4, l3_q: 2, l3_gj: 3, floor: 3 }), JSON.stringify(info));
  const nv = B.ownVA(spl, sraw, hc, {}), wn = { a1: 40 * 74 / 68, a2: 20 * 74 / 68, a3: 4, a4: 5, a5: 8 * 74 / 68, b1: 8.4, b2: 1.6, c1: 30 };
  check("no GJ file: only the Questionable cut", Object.keys(wn).every(k => Math.abs(nv[k] - Math.round(wn[k] * 800 / 123 * 100) / 100) < 0.011), JSON.stringify(nv));
  const c80 = B.capOwn({ a: 90, b: 70, c: 40 }, B.STACK.cap);
  check("capOwn at 80: the excess spread by share", c80.a === 80 && c80.b === 76.36 && c80.c === 43.64, JSON.stringify(c80)); }

const J0 = x => JSON.stringify(x);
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
    const want = DKBlend.ownVA(players, F0.own_raw, OWNVA.current, gj, { imp: false });     // the fixture day is before 12-10
    return { line: $("ownLine").textContent, sum, same: Object.keys(want).every(k => Math.abs((F.own[k] || 0) - want[k]) < 1e-9), n: F.field.length, n0: F0.field.length,
             differs: Object.keys(F0.own).some(k => Math.abs((F.own[k] || 0) - F0.own[k]) > 0.5), v0kept: !!F.own_v0 };
  });
  check("Gajewski loaded: VA, flagged with the coefficients' date", /Ownership: VA/.test(va.line) && /2026-12-01/.test(va.line), va.line);
  check("VA ownership = DKBlend.ownVA on the raw field ownership", va.same);
  check("VA ownership sums to 800", Math.abs(va.sum - 800) < 0.1, va.sum);
  check("VA differs from ours somewhere; ours kept as own_v0", va.differs && va.v0kept);
  // layer 1 (2026-12-10): the fixture slate (2026-11-16) is before OWN_IMP.from, so VA (previous) with no shift and no
  // Ownership select; moved to the slate's day it is on, = DKBlend.ownVA with the spreads, the favourites' teams up, the sum
  // 800; Ownership: VA (previous) brings the shift-free ownership back
  const l1 = await pg.evaluate(() => {
    const F0 = fieldDoc.slates[String(slate.draft_group_id)], players = {};
    rows.forEach(r => { players[r.id] = { team: r.team, status: r.status, salary: r.salary, fp_dk: r.fp_dk, last5: r.last5, dk_avg: r.dk_avg, game: r.game, ou: r.ou, spread: r.spread }; });
    const gj = {}; Object.keys(BLEND.per).forEach(id => { if (BLEND.per[id].gajewski) gj[id] = BLEND.per[id].gajewski.fp; });
    const prev = DKBlend.capOwn(DKBlend.ownVA(players, F0.own_raw, OWNVA.current, gj, { imp: false })), on = DKBlend.capOwn(DKBlend.ownVA(players, F0.own_raw, OWNVA.current, gj), DKBlend.STACK.cap),
          l1only = DKBlend.capOwn(DKBlend.ownVA(players, F0.own_raw, OWNVA.current, gj, { layers: false }), DKBlend.STACK.cap);
    const same = (a, b) => Object.keys(b).every(k => Math.abs((a[k] || 0) - b[k]) < 1e-9);
    const team = (o, sgn) => { let t = 0; rows.forEach(r => { if (Math.sign(r.spread) === sgn) t += o[r.id] || 0; }); return t; };
    const before = { imp: VAINFO.imp, same: same(fieldOf().own, prev), box: $("ownModelBox").hidden, day: slate.day };
    const from0 = OWN_IMP.from; OWN_IMP.from = slate.day; OWNVA.current.coef_version = "frozen at 12-09"; adjustField();    // the published pinned set carries coef_version
    const live = { imp: VAINFO.imp, version: VAINFO.version, mean: VAINFO.imp_mean, nol: VAINFO.imp_no_line, same: same(fieldOf().own, on), box: $("ownModelBox").hidden,
                   line: $("ownLine").textContent, sum: Object.values(fieldOf().own).reduce((t, x) => t + x, 0),
                   favUp: team(l1only, -1) > team(prev, -1), dogDown: team(l1only, 1) < team(prev, 1), cap: VAINFO.cap, max: Math.max(...Object.values(fieldOf().own)),
                   steps: VAINFO.steps, coef: VAINFO.coef_version };
    $("ownModel").value = "va"; $("ownModel").dispatchEvent(new Event("change"));
    const back = { imp: VAINFO.imp, version: VAINFO.version, same: same(fieldOf().own, prev), line: $("ownLine").textContent, cap: VAINFO.cap, steps: VAINFO.steps };
    $("ownModel").value = "imp"; $("ownModel").dispatchEvent(new Event("change")); OWN_IMP.from = from0; delete OWNVA.current.coef_version; adjustField();
    return { before, live, back, restored: VAINFO.imp === false };
  });
  check("layer 1: a slate before 2026-12-10 keeps VA (previous), no shift, no Ownership select", l1.before.imp === false && l1.before.same && l1.before.box, JSON.stringify(l1.before));
  check("12-10 stack live: = capOwn(DKBlend.ownVA, 80) with the spreads; layer 1 alone moves favourites' teams up, underdogs' down; 800; tagged; the select shown",
        l1.live.imp && l1.live.same && l1.live.favUp && l1.live.dogDown && Math.abs(l1.live.sum - 800) < 0.1 && l1.live.version === "own-2026-12-10-va-stack" && l1.live.nol === 0 && !l1.live.box
        && /implied total/.test(l1.live.line) && l1.live.cap === 80 && l1.live.max <= 80 && l1.live.coef === "frozen at 12-09" && /coefficients frozen at 12-09/.test(l1.live.line), JSON.stringify(l1.live));
  check("12-10 stack: own_model records each step's count (l1, l2, l3 with its Questionable and not-listed parts, floor, capped)",
        l1.live.steps && ["l1", "l2", "l3", "l3_q", "l3_gj", "floor", "capped"].every(k => typeof l1.live.steps[k] === "number") && l1.live.steps.l2 === 3 && l1.live.steps.l3 > 0, JSON.stringify(l1.live.steps));
  check("Ownership: VA (previous) brings back the shift-free VA, tagged with the coefficients' version", !l1.back.imp && l1.back.same && l1.back.version === "own-2026-12-01-va" && /VA \(previous\)/.test(l1.back.line) && l1.back.cap === 85 && l1.back.steps === null, JSON.stringify(l1.back));
  check("layer 1: back to the slate's own day after the test", l1.restored);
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
                  isMain: r.field === r.types.main, flagPD: JSON.stringify(r.types.flagship) === JSON.stringify(DKSim.vaFieldPD(pool, ownTarget(F0.own, OWN_GAMMA_PREV.flagship), VA_PD.flagship, F0.field.length, 11)),
                  forMain: fieldFor(main) === r.types.main, forFlag: fieldFor(flag) === r.types.flagship };
    fieldAdj = saved; adjustField();
    return out;
  });
  check("with field_pool: main's and flagship's fields are DKSim.vaFieldPD on the pool (main's the field; flagship's toward the field file's own ^ 1.25 before 12-10, T3), fieldFor by type",
        pv.field === "pd" && pv.main && pv.isMain && pv.flagPD && pv.forMain && pv.forFlag && pv.n === pv.n0 && pv.dup && pv.dup.main, JSON.stringify(pv));
  // T3 redefined (2026-12-10, the hub's option A): from PUJ_GAMMA.from the flagship's P+D draws toward the shown ownership (the
  // stack, cap 80) ^ 1.05; Pull Up Jumper field (previous) gives the old flagship field exactly; mains untouched by the switch;
  // NBA keeps the old definition; the build records puj_gamma / puj_base
  const pj = await pg.evaluate(() => {
    const F0 = fieldDoc.slates[String(slate.draft_group_id)], pool = F0.field.concat(F0.field.map(L => L.slice().reverse())), J = x => JSON.stringify(x);
    const Fp = Object.assign({}, F0, { field_pool: pool });
    const old = vaField(Fp), oldRec = { g: VAINFO.puj_gamma, b: VAINFO.puj_base };
    const f0 = OWN_IMP.from, p0 = PUJ_GAMMA.from; OWN_IMP.from = slate.day; PUJ_GAMMA.from = slate.day;
    const nw = vaField(Fp), nwRec = { g: VAINFO.puj_gamma, b: VAINFO.puj_base };
    $("pujModel").value = "field";
    const pv = vaField(Fp), pvRec = { g: VAINFO.puj_gamma, b: VAINFO.puj_base };
    $("pujModel").value = "stack";
    CBB_ONLY = false; const nba = pujNewLive(); CBB_ONLY = true;
    const o = { g: J(OWN_GAMMA), gp: J(OWN_GAMMA_PREV), oldRec, nwRec, pvRec, nba,
                newFlag: J(nw.types.flagship) === J(DKSim.vaFieldPD(pool, ownTarget(nw.own, 1.05), VA_PD.flagship, F0.field.length, 11)),
                newMoved: J(nw.types.flagship) !== J(old.types.flagship),
                prevExact: J(pv.types.flagship) === J(old.types.flagship),
                mainSame: J(nw.types.main) === J(pv.types.main) && J(nw.types.main) === J(DKSim.vaFieldPD(pool, nw.own, VA_PD.main, F0.field.length, 11)),
                ownSame: J(nw.own) === J(pv.own), box: !$("ownModelBox").hidden };
    OWN_IMP.from = f0; PUJ_GAMMA.from = p0; adjustField();
    return o;
  });
  check("PUJ gamma: OWN_GAMMA flagship 1.05, OWN_GAMMA_PREV flagship 1.25", pj.g === J0({ flagship: 1.05 }) && pj.gp === J0({ flagship: 1.25 }), JSON.stringify(pj));
  check("PUJ gamma from 12-10: the flagship field draws toward the shown (stacked, capped) ownership ^ 1.05, and it moved", pj.newFlag && pj.newMoved, JSON.stringify(pj));
  check("Pull Up Jumper field (previous) gives the old flagship field exactly (the field file's own ^ 1.25)", pj.prevExact, JSON.stringify(pj));
  check("the switch leaves the main field and the shown ownership untouched", pj.mainSame && pj.ownSame, JSON.stringify(pj));
  check("NBA keeps the old definition (pujNewLive false outside college)", pj.nba === false);
  check("the build records puj_gamma and puj_base: 1.05 stack from 12-10, 1.25 field before and under previous",
        pj.nwRec.g === 1.05 && pj.nwRec.b === "stack" && pj.pvRec.g === 1.25 && pj.pvRec.b === "field" && pj.oldRec.g === 1.25 && pj.oldRec.b === "field", JSON.stringify(pj));
  // display only (2026-12-10): the ownership line counts layer 3's GJ-0 cuts and names those we had at 5%+ before the cut
  const l3 = await pg.evaluate(() => {
    const f0 = OWN_IMP.from; OWN_IMP.from = slate.day;
    const F0 = fieldDoc.slates[String(slate.draft_group_id)], saved = {};
    rows.forEach(r => { saved[r.id] = BLEND.per[r.id] ? JSON.stringify(BLEND.per[r.id]) : null; });
    // fixture 1: GJ lists every player at his own fp_dk (or 1), so layer 3 cuts no one for GJ 0
    rows.forEach(r => { BLEND.per[r.id] = Object.assign({}, BLEND.per[r.id] || {}, { gajewski: { fp: r.fp_dk || 1 } }); });
    adjustField();
    const none = { line: $("ownLine").textContent, n: OWN_L3.n };
    // fixture 2: then the player with the most raw field ownership is GJ 0 (well over 5% before the cut), and a 0%-raw one too
    const live = rows.filter(r => r.status !== "Out" && F0.own_raw[r.id] != null).sort((a, b) => F0.own_raw[b.id] - F0.own_raw[a.id]);
    const top = live[0], low = live[live.length - 1];
    BLEND.per[top.id].gajewski.fp = 0; BLEND.per[low.id].gajewski.fp = 0; adjustField();
    const cut = { line: $("ownLine").textContent, n: OWN_L3.n, big: OWN_L3.big.slice(), name: top.name, team: top.team, low: low.name };
    rows.forEach(r => { if (saved[r.id] == null) delete BLEND.per[r.id]; else BLEND.per[r.id] = JSON.parse(saved[r.id]); });
    OWN_IMP.from = f0; adjustField();
    return { none, cut };
  });
  check("layer 3 line: with no GJ-0 player at 5%+, it reads 'none'", /Layer 3: 0 cut \(GJ 0\); 5%\+: none\./.test(l3.none.line), JSON.stringify(l3.none));
  check("layer 3 line: a 5%+ player GJ lists at 0 is named with his team and our ownership before the cut; the 0% one is counted, not named",
        l3.cut.n === 2 && l3.cut.big.length === 1 && l3.cut.line.indexOf("Layer 3: 2 cut (GJ 0); 5%+: " + l3.cut.name + " (" + l3.cut.team + ") ") >= 0
        && /\(\w+\) \d+\.\d%\./.test(l3.cut.line) && l3.cut.line.indexOf(l3.cut.low) < 0, JSON.stringify(l3.cut));
  // the contest classes (2026-12-03): And-One, Quarter Jukebox, Dime Time share main's field, Pull Up Jumper flagship's,
  // by family whatever profile a contest is set to; the cut values each contest on its own payout table. The High Five
  // is a main from 2026-12-07 (versions.csv classes-2026-12-07-high-five-main-small-group; before, a flagship by size)
  const cl2 = await pg.evaluate(async () => {
    const F0 = fieldDoc.slates[String(slate.draft_group_id)], pool = F0.field.concat(F0.field.map(L => L.slice().reverse()));
    const r = vaField(Object.assign({}, F0, { field_pool: pool })), saved = fieldAdj; fieldAdj = r;
    const mk = (id, name, size) => ({ id, name, size, entry_fee: 1, payouts: [[1, 1, 100], [2, 5, 20], [6, Math.round(size / 5), 2]] });
    const ao = mk(11, "CBB $1K And-One", 1000), qj = mk(12, "CBB $200 Quarter Jukebox", 800), dt = mk(13, "CBB $50 Dime Time [Just $0.10!]", 500), puj = Object.assign(mk(14, "CBB $4K Pull Up Jumper", 300), { size: 5000, entry_fee: 15 });      // 2026-12-12 (the fee classes): the slate's main PUJ is its biggest; a smaller $1 one is a main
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
  await pg.evaluate(() => { document.getElementById("topSet").hidden = false; }); await pg.click("#srcClear");
  const cl = await pg.evaluate(() => ({ model: VAINFO.model, line: $("ownLine").textContent, adj: !!fieldAdj }));
  check("Clear sources: back to ours, flagged", cl.model === "V0" && /using ours/.test(cl.line) && !cl.adj, JSON.stringify(cl));
  const ng = await pg.evaluate(() => { const f0 = OWN_IMP.from; OWN_IMP.from = slate.day; adjustField(); const o = { line: $("ownLine").textContent, l3: OWN_L3 }; OWN_IMP.from = f0; adjustField(); return o; });
  check("no GJ file loaded (on a 12-10 day): no layer-3 GJ-0 part on the ownership line", !/Layer 3/.test(ng.line) && ng.l3 === null, JSON.stringify(ng));
  check("no page errors", !errors.length, errors.join("; "));
  await b.close();
  passes.forEach(p => console.log("ok   " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
