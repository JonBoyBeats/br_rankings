// The Live page estimate against what happened (2026-12-23): DKLiveEV at each past night's last standings stamp (the points
// then: the standings' FPTS; the clocks: estimated from the time since each tip, since the live clock of that moment is not
// kept), against what the entries were paid. Inputs: scripts/dk_live_ev_replay_prep.py. Prints a line a night and the totals
// by how firm the estimate was; nba_live.html LIVE_EV.cal carries the result.
//   cd <out dir> && node <repo>/scripts/dk_live_ev_replay.js <repo>
const fs = require("fs"), path = require("path");
const ROOT = process.argv[2], EV = require(path.join(ROOT, "dk_live_ev.js"));
const files = fs.readdirSync("replay").filter(f => /^\d+\.json$/.test(f)).sort();
const S = +(process.env.S || 800), rowsOut = [];
function gstatAt(tMin) {       // minutes of real time since the tip -> an ESPN-like header (the replay's stand-in for the live clock)
  if (tMin >= 128) return { period: 2, clock: "0:00", done: true, state: "post" };
  let el = tMin <= 50 ? 20 * tMin / 50 : tMin <= 68 ? 20 : 20 + 20 * Math.min(1, (tMin - 68) / 57);
  const per = el < 20 ? 1 : 2, left = per === 1 ? 20 - el : 40 - el, mm = Math.floor(left), ss = Math.round((left - mm) * 60);
  return { period: per, clock: mm + ":" + String(ss).padStart(2, "0"), done: false, state: "in" };
}
for (const f of files) {
  const d = JSON.parse(fs.readFileSync("replay/" + f, "utf8")), at = d.at;
  const useGj = Object.keys(d.gj).length >= 0.5 * Object.keys(d.players).length, proj = {};
  Object.keys(d.players).forEach(id => { proj[id] = useGj ? (d.gj[id] || 0) : (d.players[id].fp_dk || 0); });
  const gstat = {}, plays = {};
  Object.values(d.players).forEach(c => { if (c.event && Date.parse(c.game_start) < at) { gstat[c.event] = gstatAt((at - Date.parse(c.game_start)) / 60000); plays[c.event] = null; } });
  const t0 = Date.now();
  const r = EV.compute({ dg: d.dg, at, S, players: d.players, proj, scale: useGj ? 0.9 : 1, z: d.z, contests: d.contests, stand: d.stand, entText: d.entText, own: d.own, plays, roster: {}, gstat });
  if (r.error) { console.log(d.dg, d.date, "ERR", r.error); continue; }
  let actual = 0, miss = 0;
  r.all.forEach(e => { const a = (d.actual[e.cid] || {})[e.entryId]; if (a == null) miss++; else actual += a; });
  rowsOut.push({ dg: d.dg, date: d.date, src: useGj ? "GJ x0.9" : "ours", entries: r.entries, fees: r.fees, ev: r.ev, p10: r.p10, p90: r.p90, pProfit: r.pProfit, firm: r.firm, label: r.firmLabel, actual, miss, inBand: actual >= r.p10 - 1e-9 && actual <= r.p90 + 1e-9, ms: Date.now() - t0, notes: r.notes.join("; ") });
  const x = rowsOut[rowsOut.length - 1];
  console.log([x.dg, x.date, x.src, "n=" + x.entries, "fees $" + x.fees.toFixed(0), "EV $" + x.ev.toFixed(1), "band $" + x.p10.toFixed(1) + "-" + x.p90.toFixed(1), "actual $" + x.actual.toFixed(1), x.inBand ? "in" : "OUT", "firm " + (100 * x.firm).toFixed(0) + "% " + x.label, "P(profit) " + (100 * x.pProfit).toFixed(0) + "%", x.ms + "ms", x.miss ? "missing " + x.miss : "", x.notes].join(" | "));
}
fs.writeFileSync("replay_out.json", JSON.stringify(rowsOut, null, 1));
const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
for (const [lab, sel] of [["ALL", rowsOut], ["rough", rowsOut.filter(x => x.label === "rough")], ["firming", rowsOut.filter(x => x.label === "firming")], ["close", rowsOut.filter(x => x.label === "close")]]) {
  if (!sel.length) { console.log(lab, "n=0"); continue; }
  const ev = sum(sel, x => x.ev), ac = sum(sel, x => x.actual), fees = sum(sel, x => x.fees);
  console.log(lab, "n=" + sel.length, "| fees $" + fees.toFixed(0), "| EV sum $" + ev.toFixed(0), "| actual sum $" + ac.toFixed(0), "| bias (EV-actual)/fees " + (100 * (ev - ac) / fees).toFixed(0) + "%",
    "| mean abs error / fees " + (100 * sum(sel, x => Math.abs(x.ev - x.actual)) / fees).toFixed(0) + "%", "| median night EV/actual " + sel.map(x => (x.ev / Math.max(0.01, x.actual)).toFixed(2)).sort().join(","), "| in 10-90 band " + sel.filter(x => x.inBand).length + "/" + sel.length,
    "| below band " + sel.filter(x => x.actual < x.p10).length + ", above " + sel.filter(x => x.actual > x.p90).length);
}
