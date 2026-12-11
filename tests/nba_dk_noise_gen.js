// The NBA noise fit's bank generator (scripts/nba_dk_noise_gen.js; prereg "The graders, exactly" 2), on a made-up night:
//   node tests/nba_dk_noise_gen.js
// Every lineup is a legal NBA Classic lineup (8 distinct players, salary at most the cap, seated in PG SG SF PF C G F UTIL);
// a player with 0 points or no salary is never used; the optimum is the projection's best lineup and no bank lineup
// projects above it; an arm with no noise (nightS 0, projK 0) is the optimum alone (duplicates dropped); banks hold at
// most n distinct lineups; the same night gives the same banks (seeded by night and arm), another night key other ones.
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const ROOT = path.join(__dirname, ".."), S = require(path.join(ROOT, "dk_sim.js"));
S.setRoster("nba");
let ok = 0, bad = 0;
const check = (name, cond, info) => { console.log((cond ? "PASS " : "FAIL ") + name + (cond || info === undefined ? "" : "  " + JSON.stringify(info).slice(0, 300))); cond ? ok++ : bad++; };

const POS = ["PG/G/UTIL", "SG/G/UTIL", "SF/F/UTIL", "PF/F/UTIL", "C/UTIL", "PG/SG/G/UTIL", "SF/PF/F/UTIL"];
const players = [];
for (let i = 0; i < 21; i++) players.push({ id: String(2001 + i), roster: POS[i % POS.length], salary: 3500 + 250 * i, fp: 12 + 1.7 * i + (i % 4) * 3, ceil: 20 + 2.5 * i });
players.push({ id: "2901", roster: "C/UTIL", salary: 3000, fp: 0, ceil: 10 });          // 0 points: never used
players.push({ id: "2902", roster: "PG/G/UTIL", salary: 0, fp: 60, ceil: 80 });         // no salary: never used
const arms = [{ key: "flat", nightS: 0, projK: 0, spread: "default" }, { key: "s0.35_k1.0_default", nightS: 0.35, projK: 1, spread: "default" },
              { key: "s0.50_k0.5_ceiling", nightS: 0.5, projK: 0.5, spread: "ceiling" }];
const night = { key: "2026-12-10_900001", players, z: [-1.5, -0.7, -0.2, 0, 0.3, 0.8, 1.6, 2.9], tiers: { lt5: [6.0, 10.0], "5to7": [8.0, 20.0], "7p": [8.5, 30.0] },
                ceil_k: 0.4, n: 6, arms };
const T = fs.mkdtempSync(path.join(os.tmpdir(), "noisegen-"));
const run = (N, tag) => {
  const nf = path.join(T, tag + "_night.json"), of = path.join(T, tag + "_out.json");
  fs.writeFileSync(nf, JSON.stringify(N));
  cp.execFileSync("node", [path.join(ROOT, "scripts", "nba_dk_noise_gen.js"), nf, of], { stdio: ["ignore", "ignore", "ignore"] });
  return JSON.parse(fs.readFileSync(of, "utf8"));
};
try {
  const G = run(night, "a"), G2 = run(night, "b"), G3 = run(Object.assign({}, night, { key: "2026-12-11_900002" }), "c");
  const by = {}; players.forEach(p => { by[p.id] = p; });
  const legal = ids => ids.length === 8 && new Set(ids).size === 8 && ids.every(id => by[id] && by[id].fp > 0 && by[id].salary > 0) &&
    ids.reduce((s, id) => s + by[id].salary, 0) <= S.CAP && S.canSeat(ids.map(id => by[id]));
  const proj = ids => ids.reduce((s, id) => s + by[id].fp, 0);
  check("the pool leaves out 0-point and no-salary players", G.pool === 21, G.pool);
  check("the optimum is a legal lineup and opt its projected points", legal(G.opt_ids) && Math.abs(G.opt - proj(G.opt_ids)) < 1e-9, G.opt_ids);
  const all = [].concat(...arms.map(a => G.banks[a.key]));
  check("every bank lineup is legal (8 distinct, under the cap, seated in the NBA slots)", all.length > 0 && all.every(legal), all.find(L => !legal(L)));
  check("no bank lineup projects above the optimum", all.every(L => proj(L) <= G.opt + 1e-6));
  check("no noise (nightS 0, projK 0): the optimum alone, duplicates dropped", G.banks.flat.length === 1 &&
        G.banks.flat[0].slice().sort().join() === G.opt_ids.slice().sort().join(), G.banks.flat);
  check("a noisy arm: up to n distinct lineups, more than one", arms.slice(1).every(a => { const B = G.banks[a.key], k = new Set(B.map(L => L.slice().sort().join()));
    return B.length <= night.n && B.length > 1 && k.size === B.length; }), arms.map(a => G.banks[a.key].length));
  check("seeded: the same night gives the same banks", JSON.stringify(G.banks) === JSON.stringify(G2.banks));
  check("another night key draws other banks (the optimum unchanged)", JSON.stringify(G3.banks["s0.35_k1.0_default"]) !== JSON.stringify(G.banks["s0.35_k1.0_default"]) &&
        G3.opt === G.opt);
  check("the output carries the key and a time per arm", G.key === night.key && arms.every(a => typeof G.secs[a.key] === "number"));
} finally {
  fs.rmSync(T, { recursive: true, force: true });
}
console.log(ok + " passed, " + bad + " failed");
process.exit(bad ? 1 : 0);
