/* DK Battle Royale: calibrating the Live page's rest-of-night spread on the banked final standings.
   For every final export in analysis/nba/dk_br/standings/contests.csv with ETR's at-lock file beside it
   (../battle-royale-research/nba/inputs/dk_br/<date>_ETR_NBA_Full_Day_Projections_lock.csv), replay the sim at the
   tip (each player normal(ETR proj, K sqrt(proj)), best ball, 300 shared-draw runs) for several K, and score each
   lineup's top-1% chance against whether it finished top 1%: Brier, log loss, and for lineups given 5%+ the
   predicted rate against the actual. Writes analysis/nba/dk_br/calibration.md.
   node scripts/dkbr_calibration.js */
const C = require("../dk_contest.js"), fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, ".."), RAW = path.join(ROOT, "..", "battle-royale-research", "nba", "inputs", "dk_br");
const KS = [1.5, 1.8, 2.2, 2.6, 3.0];
function csv(text) {
  const rows = []; let row = [], f = "", q = false; text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(f); f = ""; rows.push(row); row = []; } else f += c; }
  row.push(f); rows.push(row);
  const h = rows[0]; return rows.slice(1).filter(r => r.length > 1).map(r => Object.fromEntries(h.map((k, j) => [k, r[j] || ""])));
}
const idx = csv(fs.readFileSync(path.join(ROOT, "analysis/nba/dk_br/standings/contests.csv"), "utf8")).filter(r => r.stage === "final");
const out = ["# DK Battle Royale: calibrating the live sim's spread", "",
  "Replayed at the tip on each banked final (ETR's at-lock projection, sd = K x sqrt(projection), best ball, 300 runs). " +
  "Lower Brier and log loss are better; for lineups given a 5%+ top-1% chance, predicted should match actual. " +
  "The Live page keeps Underdog's K (3.0 pre-game, 2.0 from the half) until several slates agree on a DK value.", "",
  "| date | contest | K | Brier | log loss | lineups at 5%+ | predicted | actual |", "|---|---|---|---|---|---|---|---|"];
for (const m of idx) {
  const etrPath = path.join(RAW, m.date + "_ETR_NBA_Full_Day_Projections_lock.csv");
  if (!fs.existsSync(etrPath)) { console.log("no at-lock ETR file for", m.date); continue; }
  const etr = {}; csv(fs.readFileSync(etrPath, "utf8")).forEach(r => { etr[C.norm(r.Player)] = parseFloat(r["DK Proj"]) || 0; });
  const c = C.parseExport(fs.readFileSync(path.join(RAW, "standings", m.source), "utf8"), m.source);
  const pos = Object.assign({}, ...csv(fs.readFileSync(path.join(ROOT, `analysis/nba/dk_br/standings/${m.date}_${m.contest_id}_final_players.csv`), "utf8")).map(r => ({ [r.player]: r.pos })), c.slotPos);
  const ix = C.indexContest(c, pos), n = c.lineups.length, cut = Math.ceil(n / 100), top = c.lineups.map(l => (l.rank <= cut ? 1 : 0)), all = [...Array(n).keys()];
  for (const K of KS) {
    const pl = ix.names.map(nm => { const p = etr[C.norm(nm)] || 0; return { now: 0, mean: p, sd: p > 0 ? K * Math.sqrt(p) : 0 }; });
    const ch = C.simulate(ix, pl, all, { sims: 300, seed: 11 }).track.map(x => x.top1);
    let brier = 0, ll = 0; ch.forEach((p, i) => { const y = top[i], q = Math.min(1 - 1e-4, Math.max(1e-4, p)); brier += (p - y) ** 2; ll -= y * Math.log(q) + (1 - y) * Math.log(1 - q); });
    const hi = ch.map((p, i) => [p, top[i]]).filter(x => x[0] >= 0.05), avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;
    out.push(`| ${m.date} | ${m.label} | ${K} | ${(brier / n).toFixed(5)} | ${(ll / n).toFixed(4)} | ${hi.length} | ${(100 * avg(hi.map(x => x[0]))).toFixed(1)}% | ${(100 * avg(hi.map(x => x[1]))).toFixed(1)}% |`);
  }
}
fs.writeFileSync(path.join(ROOT, "analysis/nba/dk_br/calibration.md"), out.join("\n") + "\n");
console.log(out.slice(5).join("\n"));
