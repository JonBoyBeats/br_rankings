// The NBA noise fit's banks (2026-12-03, analysis/nba/dk_classic/prereg.md "The graders, exactly" 2): for one graded
// night, the projected optimum and, per arm, n lineups each the best legal NBA lineup for one plain v2 night (the DK
// page's: projection jiggled x exp(sZ - s^2/2), s = projK x the salary tier's MAE / mean; then max(0, m + nightS x d x
// miss), d from the outcome shape z, miss 0.35 x m or the ceiling spread). Duplicates dropped; seeded by night and arm.
//   node scripts/nba_dk_noise_gen.js <night.json> <out.json>
// night.json: {key, players: [{id, roster, salary, fp, ceil}], z, tiers: {lt5: [mae, mean], "5to7", "7p"}, ceil_k,
//              n, arms: [{key, nightS, projK, spread}]}  (written by scripts/nba_dk_classic.py fit)
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, ".."), S = require(path.join(ROOT, "dk_sim.js"));
const sb = { self: {} }; vm.runInNewContext(fs.readFileSync(path.join(ROOT, "vendor", "lp_solver.js"), "utf8"), sb);
const solver = sb.self.solver;
S.setRoster("nba");
const [nf, outf] = process.argv.slice(2), N = JSON.parse(fs.readFileSync(nf, "utf8"));
const pool = N.players.filter(p => p.fp > 0 && p.salary);
const H = S.hall(), cons = { n: { equal: 8 }, sal: { max: S.CAP } }, vars = {}, ints = {};
H.forEach((h, i) => { cons["h" + i] = { min: h.k }; });
pool.forEach(p => {
  const v = { n: 1, sal: p.salary, score: 0 }, rp = S.nbaPos(p);
  H.forEach((h, i) => { if (rp.some(q => h.U.indexOf(q) >= 0)) v["h" + i] = 1; });
  v["b_" + p.id] = 1; cons["b_" + p.id] = { max: 1 }; vars[p.id] = v; ints[p.id] = 1;
});
function best(score) {
  pool.forEach((p, i) => { vars[p.id].score = score[i]; });
  const res = solver.Solve({ optimize: "score", opType: "max", constraints: cons, variables: vars, ints: ints });
  if (!res.feasible) return null;
  const ids = pool.filter(p => res[p.id] > 0.5).map(p => p.id);
  return ids.length === 8 ? ids : null;
}
const t = N.tiers, sig = pool.map(p => { const x = p.salary < 5000 ? t.lt5 : p.salary < 7000 ? t["5to7"] : t["7p"]; return x && x[1] ? x[0] / x[1] : 0; });
const hash = s => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const gauss = rnd => { let u = 0, v = 0; while (u === 0) u = rnd(); while (v === 0) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const out = { key: N.key, pool: pool.length, banks: {}, secs: {} };
const optIds = best(pool.map(p => p.fp));
out.opt_ids = optIds; out.opt = optIds ? optIds.reduce((s, id) => s + pool.find(p => p.id === id).fp, 0) : null;
for (const a of N.arms) {
  const t0 = Date.now(), rnd = S.seeded(hash(N.key + "|" + a.key)), seen = new Set(), L = [], z = N.z;
  let tries = 0;
  while (L.length < N.n && tries < 4 * N.n) {
    tries++;
    const score = pool.map((p, i) => {
      const s = a.projK * sig[i], m = s > 0 ? p.fp * Math.exp(s * gauss(rnd) - s * s / 2) : p.fp;
      const d = z[(rnd() * z.length) | 0];
      const e = a.spread === "ceiling" && p.ceil > p.fp ? N.ceil_k * (p.ceil - p.fp) : 0.35 * m;   // as the page: miss_dk fixed
      return Math.max(0, m + a.nightS * d * e);
    });
    const ids = best(score); if (!ids) continue;
    const k = ids.slice().sort().join(",");
    if (!seen.has(k)) { seen.add(k); L.push(ids); }
  }
  out.banks[a.key] = L; out.secs[a.key] = (Date.now() - t0) / 1000;
  console.error(N.key, a.key, L.length, out.secs[a.key].toFixed(0) + "s");
}
fs.writeFileSync(outf, JSON.stringify(out));
