// The DK page's Mark out / Play refit on an F1+F2 projection (2026-12-03): DKSim.refitTeam weights a bench card's
// pre-fit minutes (min_pre under 10) by p_play, as battle-royale-research cbb_nightly.bench_refit does, so a refit with
// nothing flipped gives the pipeline's minutes. The fixture: two teams of 12-02 (157583) after bench_refit (ours only).
// node tests/dk_refit_f1.js
const D = require("../dk_sim.js"), f = require("./dk_fixture/f1_refit.json");
let ok = 0, bad = 0;
const check = (name, cond, info) => { console.log((cond ? "PASS " : "FAIL ") + name + (cond || !info ? "" : "  " + JSON.stringify(info))); cond ? ok++ : bad++; };
const cardsOf = t => Object.entries(f.teams[t]).map(([k, r]) => Object.assign({ id: k }, r));
Object.keys(f.teams).forEach(t => {
  const cards = cardsOf(t), m = D.refitTeam(cards, []);
  const worst = Math.max(...cards.map(r => Math.abs(m[r.id] - r.min)));
  check("team " + t + ": a refit with nothing flipped gives the pipeline's F1 minutes (rounding)", worst < 0.06, { worst });
  const bench = cards.filter(r => r.min_pre < 10 && r.p_play != null && r.p_play < 0.9);
  const old = D.refitTeam(cards.map(r => Object.assign({}, r, { min_f1_from: undefined })), []);
  check("team " + t + ": the bench weight is what moves it (without F1 the bench gets more)", bench.length && bench.every(r => old[r.id] > m[r.id] + 0.05), bench.map(r => [old[r.id], m[r.id]]));
  // Mark out the top card: the team still sums to 200 and every other card's minutes rise or hold
  const top = cards.slice().sort((a, b) => b.min - a.min)[0], rest = cards.filter(r => r !== top);
  const mo = D.refitTeam(rest, [top.id]);
  check("team " + t + ": Mark out the top card keeps 200, nobody loses minutes", Math.abs(Object.values(mo).reduce((a, x) => a + x, 0) - 200) < 1e-6 && rest.every(r => mo[r.id] >= m[r.id] - 0.05));
});
console.log(ok + " passed, " + bad + " failed");
process.exit(bad ? 1 : 0);
