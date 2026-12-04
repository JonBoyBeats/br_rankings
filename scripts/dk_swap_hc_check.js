/* The display haircut's equivalence check (2026-12-04, the operator: "the swap choices must not change ... 0 differing
 * swaps"): one LS1 night's input (scripts/dk_ls.py builds it, scripts/dk_swap_hc_check.py hands it here), each break and
 * contest set up as scripts/dk_ls.js does, and for each of our entries:
 *   before: the proposal on dk_swap.js as it was (BEFORE, a copy of the previous file);
 *   after:  the proposal on dk_swap.js now with the display haircut (board, then restate with hc).
 * The proposer is dk_ls.js's (dk_swap's, with canFill as a matching; equal to the page's, scripts/dk_ls.py --check).
 *   node scripts/dk_swap_hc_check.js BEFORE.js IN.json OUT.json HC
 * OUT: {n, differ, rawDiffer, rows: [{k, cid, e, swaps, ev_before, ev_after, top1_before, top1_after, step_ev_before, step_ev_after}]} */
const fs = require("fs"), path = require("path");
const DKSim = require(path.join(__dirname, "..", "dk_sim.js"));
const NEW = require(path.join(__dirname, "..", "dk_swap.js"));
const [beforeJs, inp, outp, hcArg] = process.argv.slice(2);
const OLD = require(path.resolve(beforeJs));
const a = JSON.parse(fs.readFileSync(inp, "utf8")), HC = +hcArg, FIT_MIN = 5;

function chalkFit(entries, own) {
  const cnt = {}; let tot = 0;
  entries.forEach(lu => lu.forEach(x => { if (x[1]) { cnt[x[1]] = (cnt[x[1]] || 0) + 1; tot++; } }));
  const pairs = Object.keys(cnt).filter(id => (own[id] || 0) > 0).map(id => ({ real: cnt[id], o: own[id] }));
  if (pairs.length < FIT_MIN || !tot) return 1;
  const rs = pairs.reduce((t, x) => t + x.real, 0);
  const err = pw => { const ps = pairs.reduce((t, x) => t + Math.pow(x.o, pw), 0); return pairs.reduce((t, x) => t + Math.abs(x.real / rs - Math.pow(x.o, pw) / ps), 0); };
  return err(2) < err(1) ? 2 : 1;
}
function canFill(ids, slots, by) {
  if (ids.length !== slots.length) return false;
  const m = new Array(slots.length).fill(-1);
  const tryP = (i, seen) => { for (let j = 0; j < slots.length; j++) { if (seen[j] || !NEW.fits(slots[j], by[ids[i]] || {})) continue; seen[j] = 1;
    if (m[j] < 0 || tryP(m[j], seen)) { m[j] = i; return true; } } return false; };
  for (let i = 0; i < ids.length; i++) if (!tryP(i, {})) return false;
  return true;
}
function swaps(lu, started, pool, by) {
  const ids = lu.map(x => x[1]), open = lu.filter(x => !started[x[1]]);
  const hid = open.map(x => x[1]), slots = open.map(x => x[0]);
  const sal = ids.reduce((t, id) => t + ((by[id] || {}).salary || 0), 0), out = [];
  hid.forEach(o_ => { pool.forEach(i_ => {
    if (ids.indexOf(i_) >= 0 || started[i_] || sal - by[o_].salary + by[i_].salary > NEW.CAP) return;
    if (!canFill(hid.filter(x => x !== o_).concat([i_]), slots, by)) return;
    out.push({ swap: [o_, i_], ids: ids.map(x => x === o_ ? i_ : x) });
  }); });
  return out;
}
function propose(B, e, lu, started, pool, by, maxSwaps) {      // dk_swap.js propose, verbatim but for canFill
  const full = B.score(e, lu.map(x => x[1]), true), cur = { top1: full.top1, cash: full.cash, ev: full.ev }, steps = [];
  let best = cur, L = lu;
  for (let k = 0; k < (maxSwaps || 2); k++) {
    let top = null;
    swaps(L, started, pool, by).forEach(c => { const sc = B.score(e, c.ids);
      if (!top || sc.ev > top.score.ev || (sc.ev === top.score.ev && sc.top1 > top.score.top1)) top = { swap: c.swap, ids: c.ids, score: sc }; });
    if (!top || top.score.ev <= best.ev + 1e-9) break;
    steps.push(top); best = top.score;
    L = L.map(x => [x[0], x[1] === top.swap[0] ? top.swap[1] : x[1]]);
  }
  const after = steps.length ? B.score(e, L.map(x => x[1]), true) : full;
  return { cur, steps, paysNow: full.pays, paysAfter: after.pays };
}

const ids = a.rows.map(r => String(r.id)), out = []; let n = 0, differ = 0, rawDiffer = 0;
a.breaks.forEach(b => {
  const outs = {}; (b.outs || []).forEach(id => { outs[id] = 1; });
  const rowsB = a.rows.map(r => Object.assign({}, r, outs[r.id] ? { status: "Out", proj: 0 } : {}));
  const by = {}; Object.keys(a.cards).forEach(id => { by[id] = Object.assign({}, a.cards[id], outs[id] ? { status: "Out" } : {}); });
  const cx = { rows: rowsB, proj: r => r.proj || 0, random: DKSim.seeded((a.seed * 1000003 + b.k * 7919 + (+a.g || 0)) >>> 0) }, NT = [];
  for (let s = 0; s < a.S; s++) { const p = DKSim.nightPoints(cx, a.z, 1); NT.push(ids.map(id => p[id] || 0)); }
  const st = {}; b.started.forEach(id => { st[id] = 1; });
  const rows = Object.keys(by).map(id => Object.assign({ id }, by[id]));
  const hidden = rows.filter(r => !st[r.id] && r.status !== "Out").map(r => r.id);
  a.contests.forEach(c => {
    const lineups = [], mine = [], open = [], lefts = [];
    c.entries.forEach((e, i) => {
      if (e.ours) { mine.push(i); lineups.push(e.slots.map(x => [x[0], x[1]])); open.push(null); lefts.push(null); return; }
      const lu = e.slots.map(x => [x[0], st[x[1]] ? x[1] : null]);
      lineups.push(lu); open.push(lu.filter(x => !x[1]).map(x => x[0]));
      lefts.push(NEW.CAP - lu.reduce((t, x) => t + (x[1] ? by[x[1]].salary || 0 : 0), 0));
    });
    if (!mine.length) return;
    const shown = lineups.filter((lu, i) => open[i] !== null);
    const mass = NEW.hiddenMass(shown.map(lu => ({ slots: lu.map(x => ({ slot: x[0], name: x[1] })) })));
    const revGames = {}; shown.forEach(lu => lu.forEach(x => { if (x[1]) revGames[by[x[1]].event || by[x[1]].game] = 1; }));
    const fieldPool = rows.filter(r => !revGames[r.event || r.game] && r.status !== "Out");
    const chalk = chalkFit(shown, a.own), w = NEW.hiddenOwn(a.own, fieldPool.map(r => r.id), mass);
    if (chalk !== 1) Object.keys(w).forEach(id => { w[id] = Math.pow(w[id], chalk); });
    const random = DKSim.seeded((a.seed * 7777 + b.k * 131 + (+c.id % 100000)) >>> 0), draws = {};
    lineups.forEach((lu, e) => { if (open[e] === null || !open[e].length) return;
      const d = []; for (let m = 0; m < 6; m++) { const x = NEW.fieldDraw(random, open[e], lefts[e], fieldPool, w, {}); if (x) d.push(x); } draws[e] = d; });
    const bo = { ids, nights: NT, started: st, base: b.base, left: b.left, lineups, mine, draws, table: c.table };
    const B0 = OLD.board(bo), B1 = NEW.board(bo), Bh = NEW.board(Object.assign({ hc: HC }, bo));     // as DKSwap.run builds them
    mine.forEach(e => {
      const lu = lineups[e], p0 = propose(B0, e, lu, st, hidden, by, 2), p1 = NEW.restate(Bh, e, lu, propose(B1, e, lu, st, hidden, by, 2));
      const sw0 = JSON.stringify(p0.steps.map(x => x.swap)), sw1 = JSON.stringify(p1.steps.map(x => x.swap));
      n++; if (sw0 !== sw1) differ++;
      if (JSON.stringify([p0.cur, p0.steps.map(x => x.score)]) !== JSON.stringify([p1.raw.cur, p1.raw.steps])) rawDiffer++;
      const last = q => q.steps.length ? q.steps[q.steps.length - 1].score : q.cur;
      out.push({ k: b.k, cid: c.id, e, swaps: p1.steps.length, ev_before: p0.cur.ev, ev_after: p1.cur.ev, top1_before: p0.cur.top1, top1_after: p1.cur.top1,
                 step_ev_before: last(p0).ev, step_ev_after: last(p1).ev });
    });
  });
});
fs.writeFileSync(outp, JSON.stringify({ n, differ, rawDiffer, rows: out }));
