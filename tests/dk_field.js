// dk_field.js, the college field built in the browser (2026-12-12): the exact lineup solver against brute force, the field's-view
// projection by hand (battle-royale-research tests/dk_cbb_field_fv.py's case), own_fix, the rake, determinism.
// battle-royale-research tests/dk_cbb_field_fv.py checks the constants against dk_cbb_field.py and the parity on banked slates.
//   node tests/dk_field.js
const path = require("path"), D = require(path.join(__dirname, "..", "dk_field.js"));
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
function seeded(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// best8 = brute force on small slates (12-14 players: every 8-subset)
function brute(sc, sal, g, f) {
  const n = sc.length; let best = -1, bv = -Infinity;
  for (let m = 0; m < 1 << n; m++) {
    let c = 0, s = 0, v = 0, gg = 0, ff = 0;
    for (let i = 0; i < n; i++) if (m >> i & 1) { c++; s += sal[i]; v += sc[i]; gg += g[i]; ff += f[i]; }
    if (c === 8 && s <= 50000 && gg >= 3 && ff >= 3 && v > bv) { bv = v; best = m; }
  }
  return best < 0 ? null : bv;
}
let ok = 0, tried = 0; const r = seeded(11);
for (let t = 0; t < 120; t++) {
  const n = 12 + (t % 3), sc = [], sal = [], g = [], f = [];
  for (let i = 0; i < n; i++) { sc.push(5 + 40 * r()); sal.push(3000 + 100 * Math.floor(80 * r())); const p = r(); g.push(p < 0.6 ? 1 : 0); f.push(p > 0.4 ? 1 : 0); }
  const bv = brute(sc, sal, g, f), pk = D.best8(sc, sal, g, f); tried++;
  if (bv === null ? pk === null : pk && Math.abs(pk.reduce((s, i) => s + sc[i], 0) - bv) < 1e-9 && new Set(pk).size === 8 && pk.reduce((s, i) => s + sal[i], 0) <= 50000
      && pk.reduce((s, i) => s + g[i], 0) >= 3 && pk.reduce((s, i) => s + f[i], 0) >= 3) ok++;
}
check("best8 = brute force (optimum, 8 different, cap, 3 G, 3 F) on " + tried + " small slates", ok === tried, ok + " of " + tried);

// the field's view by hand: m = median(4, -2, 6) = 4 over GJ > 15; w 1.0 (Gajewski only, 2026-12-22)
const P = { a: { fp_dk: 20, salary: 7000 }, b: { fp_dk: 30, salary: 9000 }, c: { fp_dk: 10, salary: 5000 }, d: { fp_dk: 2, salary: 4000 }, e: { fp_dk: null, salary: 3000 }, f: { fp_dk: 8, salary: 3500 } };
const gj = { a: 24, b: 28, c: 16, d: 0.5, e: 5 }, fv = D.fvPlayers(P, gj);
check("fvPlayers: m 4, ours + 1.0 x (GJ - ours - 4), clipped at 0; no projection and not listed unchanged; players untouched",
      fv.m === 4 && [fv.players.a.fp_dk, fv.players.b.fp_dk, fv.players.c.fp_dk, fv.players.d.fp_dk, fv.players.e.fp_dk, fv.players.f.fp_dk].join() === [20, 30 + 1.0 * -6, 10 + 1.0 * 2, 0, null, 8].join() && P.a.fp_dk === 20,
      JSON.stringify(fv));
check("constants: w 1.0 (Gajewski only), GJ above 15; styles 0.2 DK average (noise .10) / 0.8 half ours (.25); 1,000 kept of 1,500, pool + 2,500",
      D.FV.w === 1.0 && D.FV.medFp === 15 && JSON.stringify(D.STYLES) === JSON.stringify([{ share: 0.2, w: 0, noise: 0.1 }, { share: 0.8, w: 0.5, noise: 0.25 }]) && D.FIELD_N === 1000 && D.RAKE_POOL === 1.5 && D.POOL_EXTRA === 2500);

// own_fix by hand: x and y (team T) over 15 -> team_n 2; x 30 -> 30 + .53 - 2.54 = 27.99; y 20 -> 17.99 (+8.44 big: last game 45 vs avg 30)
const PF = { x: { team: "T" }, y: { team: "T", dk_avg: 30, last5: [["d", 30, 45]] }, z: { team: "U" } };
const of = D.ownFix(PF, { x: 30, y: 20, z: 5 }, 100), pre = { x: 27.99, y: 17.99 + 8.44, z: 5 }, s0 = pre.x + pre.y + pre.z;
check("ownFix: the OWN_FIX terms over 10%, the big game, scaled to the total", ["x", "y", "z"].every(k => Math.abs(of[k] - Math.round(pre[k] * 100 / s0 * 100) / 100) < 1e-9), JSON.stringify(of));

// a small slate end to end: 40 players, the field, the rake, determinism
const S = {}; const r2 = seeded(5);
for (let i = 0; i < 40; i++) S["p" + i] = { fp_dk: 10 + 30 * r2(), dk_avg: 10 + 30 * r2(), salary: 3000 + 100 * Math.floor(70 * r2()), roster: ["G/UTIL", "F/UTIL", "G/F/UTIL"][i % 3],
  team: "T" + (i % 8), status: i === 3 ? "Out" : i === 4 ? "Questionable" : null };
const G = {}; Object.keys(S).slice(0, 25).forEach(k => G[k] = S[k].fp_dk + 3);
(async () => {
  const z = { n: 60, extra: 40 }, A = await D.build(S, G, seeded, 99, 0.5, null, z), B = await D.build(S, G, seeded, 99, 0.5, null, z), C = await D.build(S, G, seeded, 100, 0.5, null, z);
  check("build: 90 drawn, 60 kept by the rake, pool 90 + 40", A.field.length === 60 && A.field_pool.length === 130, [A.field.length, A.field_pool.length].join());
  check("build: the same seed gives the same field; another seed another", JSON.stringify(A) === JSON.stringify(B) && JSON.stringify(A.field) !== JSON.stringify(C.field));
  check("build: every lineup 8 different players, cap, 3 G, 3 F; the Out player never", A.field_pool.every(L => new Set(L).size === 8 && L.reduce((s, k) => s + S[k].salary, 0) <= 50000
        && L.filter(k => /G/.test(S[k].roster)).length >= 3 && L.filter(k => /F/.test(S[k].roster)).length >= 3 && L.indexOf("p3") < 0));
  check("build: own_raw is each player's share of the 90 drawn (to 0.1), 800 in all", Math.abs(Object.values(A.own_raw).reduce((s, x) => s + x, 0) - 800) < 0.5 && A.own_raw.p3 === 0);
  check("rake: no lineup twice among the kept (drawn without replacement)", new Set(A.field.map(L => L.join())).size <= 60 && A.field.every(L => A.field_pool.slice(0, 90).indexOf(L) >= 0));
  // the source rules' outs (2026-12-15): GJ 0 and ours 8 or under, or GJ 0 and Questionable; X (GJ under 6), news check, DK Out not
  const SO = { a: { min: 8, status: null }, b: { min: 8.1, status: null }, c: { min: 30, status: "Questionable" }, d: { min: 20, status: null },
               e: { min: 2, status: null }, f: { min: 3, status: "Out" }, g: { min: null, status: null } };
  check("srcOut: GJ 0 with ours 8 or under, or Questionable; not ours over 8 untagged (news check), not GJ 3 (X), not DK Out, not GJ unlisted",
        JSON.stringify(D.srcOut(SO, { a: 0, b: 0, c: 0, d: 0, e: 3, f: 0 })) === '["a","c"]' && D.srcOut(SO, null).length === 0 && D.SRC_OUT_MAX === 8,
        JSON.stringify(D.srcOut(SO, { a: 0, b: 0, c: 0, d: 0, e: 3, f: 0 })));
  const S2 = {}; Object.keys(S).forEach(k => S2[k] = Object.assign({}, S[k], { min: 20 }));
  const top = Object.keys(A.own_raw).filter(k => k !== "p3").sort((x, y) => A.own_raw[y] - A.own_raw[x]).slice(0, 2);
  S2[top[0]].min = 5; S2[top[1]].status = "Questionable";
  const gm = {}; gm[top[0]] = 0; gm[top[1]] = 0;
  const E = await D.build(S2, G, seeded, 99, 0.5, null, z, gm), E0 = await D.build(S2, G, seeded, 99, 0.5, null, z);
  check("build with GJ minutes: the source-rule outs (the two most owned here) in no lineup, 0 owned, listed in src_out; without: PREVIOUS",
        E.field_pool.every(L => L.indexOf(top[0]) < 0 && L.indexOf(top[1]) < 0) && E.own_raw[top[0]] === 0 && E.own_raw[top[1]] === 0 &&
        JSON.stringify(E.src_out) === JSON.stringify(top.slice().sort()) && E0.src_out.length === 0 && E0.own_raw[top[0]] > 0, JSON.stringify([top, E.src_out]));
  passes.forEach(p => console.log("ok   " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
