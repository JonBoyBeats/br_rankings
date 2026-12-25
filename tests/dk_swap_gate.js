// The Position swap's confidence gate (2026-12-25; SWAP_TOOLS.posGate, off by default): the checks both swap-tools suites run
// (tests/dk_swap_tools.js college, tests/dk_nba_swap_tools.js NBA) on the page as each has set it up for a Position swap.
//   off = unchanged (no measure, nothing taken back, the same proposals before and after the gate was tried);
//   on  = a swap under the bar is not proposed and is counted, a fade never comes in, a core may move (marked), the 40% cap
//         is not applied, the night not Ready = nothing proposed; the log keeps the bar and each swap's measures.
// inPage runs in the browser (pg.evaluate(inPage)); checks(g, check, label) reads its result.
async function inPage() {
  const R0 = window.swapReady, T0 = TAGS.cap, B0 = Object.assign({}, SWAP_TOOLS.posBar), ex0 = Object.assign({}, state.excl), st0 = Object.assign({}, state.stars || {});
  const ready = ok => { window.swapReady = () => Object.assign(R0(), ok ? { ready: true, word: "Ready" } : { ready: false, word: "Early: 1 game started" }); };
  const snap = () => SWAP.res.map(p => ({ id: p.entryId, sw: p.steps.map(x => x.swap), conf: p.conf || null, unsure: p.unsure || null, acc: !!SWAP.acc[p.entryId], held: p.held ? p.held.kind : null, tagOut: (p.tagOut || []).length, verdict: p.verdict ? p.verdict.cls : null, next: p.next }));
  const txt = () => ({ sum: $("swapSum").textContent, conf: [...document.querySelectorAll("#swapTbl .swConf")].map(x => x.textContent), verd: document.querySelectorAll("#swapTbl .swv").length,
    marks: document.querySelectorAll("#swapTbl .swTagOut").length, unsureCards: document.querySelectorAll("#swapTbl .swapUnsure").length, gate: !!SWAP.gate });
  const top = a => a.slice().sort((x, y) => a.filter(v => v === y).length - a.filter(v => v === x).length)[0];
  const t = async () => { const t0 = Date.now(), m = await swapRun("pos"); return { m, ms: Date.now() - t0, s: snap(), t: txt() }; };
  ready(true); SWAP_TOOLS.posGate = false; const off = await t();
  SWAP_TOOLS.posGate = true; SWAP_TOOLS.posBar = { key: "pct", z: -1e9, ahead: 0 }; TAGS.cap = 0; const open = await t();
  const F = top([].concat(...open.s.map(p => p.sw.map(w => w[1])))), C = top([].concat(...open.s.map(p => p.sw.map(w => w[0]))));
  state.excl[F] = 1; state.stars = state.stars || {}; state.stars[C] = 1; const tagged = await t();
  SWAP_TOOLS.posBar = Object.assign({}, B0); const bar = await t();
  swapLog(swapEdits()); const L = store("dkcbb-swaplog:" + slate.draft_group_id), e = L[L.length - 1];
  const log = { gate: e.gate || null, conf: e.entries.filter(x => x.conf).length, sw: e.entries.filter(x => x.steps.length).length, unsure: e.entries.filter(x => x.unsure).length };
  SWAP_TOOLS.posBar = { key: "pct", z: 1e9, ahead: 0 }; const none = await t();
  SWAP_TOOLS.posBar = { key: "pct", z: -1e9, ahead: 0 }; ready(false); const early = await t();
  window.swapReady = R0; TAGS.cap = T0; SWAP_TOOLS.posBar = B0; SWAP_TOOLS.posGate = false; state.excl = ex0; state.stars = st0; save(); ready(true);
  const end = await t(); window.swapReady = R0;
  return { off, open, tagged, bar, none, early, end, F, C, log, B0 };
}
function checks(g, check, lab) {
  const sw = r => r.s.filter(p => p.sw.length), un = r => r.s.filter(p => p.unsure), ins = r => [].concat(...sw(r).map(p => p.sw.map(w => w[1]))), outs = r => [].concat(...sw(r).map(p => p.sw.map(w => w[0])));
  const share = c => c.ahead.up / ((c.ahead.up + c.ahead.dn) || 1), ok = c => !!c && c[g.B0.key].z >= g.B0.z && share(c) >= g.B0.ahead;
  const strip = r => JSON.stringify(r.s);
  check(lab + "gate off: no measure, nothing taken back, no gate wording; the same proposals before and after the gate was switched on and off",
        g.off.s.every(p => !p.conf && !p.unsure) && !g.off.t.conf.length && !/looked better|confidence gate/.test(g.off.t.sum + g.off.m) && strip(g.off) === strip(g.end) && !g.end.t.gate,
        JSON.stringify([g.off.m.slice(0, 160), g.off.t.sum.slice(0, 200), strip(g.off) === strip(g.end)]));
  check(lab + "gate on, bar wide open: every swap proposed carries its measure, is ticked and reads \"ahead on N% of simulated nights; gain Nx the noise\"; the 40% cap is not applied (set to nothing: no swap held for it)",
        sw(g.open).length > 0 && sw(g.open).every(p => p.conf && p.conf.n > 0 && isFinite(p.conf.pct.z) && isFinite(p.conf.pay.z) && p.acc) && g.open.t.conf.length === sw(g.open).length &&
        g.open.t.conf.every(x => /^ahead on \d+% of simulated nights; gain \d+\.\dx the noise$/.test(x)) && !g.open.t.verd && !g.open.s.some(p => p.held === "cap") && un(g.open).every(p => p.unsure.why === "dup") &&
        /confidence gate: \d+ swaps? clear the bar/.test(g.open.m) && /looked better but not by enough to be sure/.test(g.open.t.sum),
        JSON.stringify([sw(g.open).length, g.open.t.conf.slice(0, 3), g.open.m.slice(0, 200), g.open.s.filter(p => p.held).map(p => p.held)]));
  check(lab + "gate on: a fade never comes in (the player brought in most, faded) and a core may move (the player taken out most, made a core: still taken out, the row marked)",
        !!g.F && !!g.C && ins(g.tagged).indexOf(g.F) < 0 && outs(g.tagged).indexOf(g.C) >= 0 && g.tagged.s.some(p => p.tagOut > 0) && g.tagged.t.marks > 0 && !g.tagged.s.some(p => p.held === "core"),
        JSON.stringify([g.F, g.C, ins(g.tagged).indexOf(g.F), outs(g.tagged).indexOf(g.C), g.tagged.t.marks]));
  check(lab + "gate on, the bar as shipped: every swap proposed clears it, every swap taken back for the bar does not, and none is lost (proposed + taken back = the open run's swaps)",
        sw(g.bar).every(p => ok(p.conf) && p.acc) && un(g.bar).filter(p => p.unsure.why === "bar").every(p => !ok(p.unsure.conf)) && un(g.bar).length > 0 &&
        sw(g.bar).length + un(g.bar).length === sw(g.tagged).length + un(g.tagged).length && un(g.bar).every(p => !p.sw.length && !p.acc),
        JSON.stringify([sw(g.bar).length, un(g.bar).length, sw(g.tagged).length, un(g.tagged).length]));
  check(lab + "gate on: the log keeps the bar, each proposed swap's measures and the swaps taken back", !!g.log.gate && g.log.gate.z === g.B0.z && g.log.conf === g.log.sw && g.log.unsure === un(g.bar).length, JSON.stringify(g.log));
  check(lab + "gate on, a bar nothing clears: no swap is proposed or ticked, every one is counted (\"N swaps looked better but not by enough to be sure\") and named on its card",
        sw(g.none).length === 0 && !g.none.s.some(p => p.acc) && un(g.none).length > 0 && un(g.none).every(p => p.unsure.why === "bar") && new RegExp("\\b" + un(g.none).length + " swaps? looked better but not by enough to be sure").test(g.none.t.sum) &&
        g.none.t.unsureCards === un(g.none).length && /0 swaps clear the bar/.test(g.none.m), JSON.stringify([sw(g.none).length, un(g.none).length, g.none.t.sum.slice(-120), g.none.m.slice(0, 160)]));
  check(lab + "gate on, the night not Ready: nothing is proposed, whatever the bar, and it says so",
        sw(g.early).length === 0 && !g.early.s.some(p => p.acc) && un(g.early).length > 0 && un(g.early).every(p => p.unsure.why === "early") && /not Ready \(Early: 1 game started\), so nothing is proposed/.test(g.early.m),
        JSON.stringify([sw(g.early).length, un(g.early).map(p => p.unsure.why).slice(0, 4), g.early.m.slice(0, 160)]));
  console.log(lab + "position swap seconds, gate off / on: " + (g.off.ms / 1000).toFixed(2) + " / " + (g.open.ms / 1000).toFixed(2));
}
module.exports = { inPage, checks };
