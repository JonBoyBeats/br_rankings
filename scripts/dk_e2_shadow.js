// The e2 projection shadow's cut (scripts/dk_e2_shadow.py; logging only). Ported from battle-royale-research
// research/bank_cut_oracle/oracle_cut.js (its cut, arms a and --proj e2): the build's saved bank re-cut through
// DKSim.cutPool at the build's Keep / Cut % / nights, mode merit, rank cash, the build's idea groups, on the simulated
// field at lock, for one contest (the night's largest And-One). The arms with the same seed:
//   live = the lock projection (DKSim.gatedProj); e2 = proj.json's e2 (the lock value where a player is missing);
//   ppmcal, gjcheap (2026-12-12; retired 2026-12-15) and rules (2026-12-15, the source rules) the same way, each when proj.json has it.
// Output (stdout, JSON): {bank, cut, arms: {live: {keep: [bank indexes]}, e2: {...}}}.
//   node dk_e2_shadow.js <night.json> <build.json> <proj.json> <contest id>
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, ".."), S = require(path.join(ROOT, "dk_sim.js"));
const [nf, bf, pf, cid] = process.argv.slice(2);
const N = JSON.parse(fs.readFileSync(nf)), B = JSON.parse(fs.readFileSync(bf)), PX = JSON.parse(fs.readFileSync(pf));
const gate = B.gate || JSON.parse(fs.readFileSync(path.join(ROOT, "analysis/cbb/dk/gate.json")));
const rows = Object.entries(N.slate.players).map(([id, r]) => Object.assign({ id }, r));
const sup = (() => { const f = path.join(ROOT, "analysis/cbb/dk/contests_supplement.json"); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)).contests || {} : {}; })();
const c0 = (N.slate.contests || []).find(c => String(c.id) === String(cid) && c.payouts) || sup[cid];
if (!c0 || !c0.payouts) { console.log(JSON.stringify({ err: "no payouts for contest " + cid })); process.exit(0); }
const C = Object.assign({}, c0, { n: Math.min(20, c0.max_per_user || 20) });
const seed = B.nights_seed || 1405393094, cut = B.cut || {}, KEEP = cut.keep || 2000, PCT = (cut.pct || 10) / 100, CN = cut.nights || 2000;
const tag0 = i => { const t = (B.tags || [])[i]; return Array.isArray(t) ? t[0] : t; }, group = i => (B.groups || {})[tag0(i)] || tag0(i);
const known = new Set(rows.map(r => r.id));
const ix = B.pool.map((_, i) => i).filter(i => B.pool[i].every(x => known.has(String(x))));
const bank = ix.map(i => ({ ids: B.pool[i].map(String) }));
const projLock = r => S.gatedProj(r, gate);
const ctxOf = (rnd, proj) => ({ rows, proj, own: x => N.field.own[x.id] || 0, state: { lock: {}, excl: {}, cap: {}, floor: {} }, random: rnd });
(async () => {
  const out = { bank: bank.length, cut: { keep: KEEP, pct: PCT * 100, nights: CN, mode: "merit", rank: "cash", contest: String(cid), n: C.n }, arms: {} };
  for (const arm of ["live", "e2", "ppmcal", "gjcheap", "rules"].filter(a => a === "live" || PX[a])) {     // ppmcal / gjcheap: 2026-12-12 (retired 12-15); rules: 2026-12-15
    const P = PX[arm], proj = P ? (r => (P[r.id] != null ? P[r.id] : projLock(r))) : projLock, t0 = Date.now();
    const res = await S.cutPool(ctxOf(S.seeded(seed + 1), proj), bank, [{ contest: C, n: C.n }], N.field.field, N.z, KEEP, PCT, CN, null,
                                bank.map((_, i) => group(ix[i])), { mode: "merit", rank: "cash" });
    out.arms[arm] = { keep: res.keep.map(i => ix[i]), seconds: Math.round((Date.now() - t0) / 1000) };
  }
  console.log(JSON.stringify(out));
})().catch(e => { console.log(JSON.stringify({ err: String(e && e.stack || e).slice(0, 300) })); });
