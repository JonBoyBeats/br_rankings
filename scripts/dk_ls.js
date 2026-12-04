/* LATE SWAP LS1 / LS2 (2026-12-04, battle-royale-research lateswap_prereg_2026-12-04; analysis only): the page's own
 * swap proposal (dk_swap.js propose, as DKSwap.run builds it: up to 2 swaps by expected payout, M 6 field draws a
 * hidden entry, the chalk fitted per contest as dk.html swapChalkFit, Nights 1,000) for each of our entries at each tip
 * break of one saved night, at one seed, with an optional flat haircut hc on our entries' simulated points (LS2: our
 * entered and candidate lineups' totals lowered by hc points each night; hc 0 is DKSwap.board exactly).
 * scripts/dk_ls.py writes IN and reads OUT.
 *
 *   node scripts/dk_ls.js IN.json OUT.json
 *   IN:  {rows: [{id, team, game, proj, miss_dk, status}], cards: {id: card}, own: {id: %}, z, S, seed, hc,
 *         contests: [{id, table, entries: [{slots: [[slot, id] x 8], ours, points}]}],
 *         breaks: [{k, at (ms), started: [ids], base: {id: pts}, left: {id: share}, outs: [ids Out at the decision]}]}
 *   OUT: [{cid, k, e, ids, steps: [[out, in]], next, cur: {ev, top1, cash}, after: {ev, top1, cash}, sim_mean, sim_sd,
 *         pit (the entry's real final total in its simulated distribution, haircut applied), chalk}]
 */
const fs = require("fs"), path = require("path");
const DKSim = require(path.join(__dirname, "..", "dk_sim.js"));
const DKSwap = require(path.join(__dirname, "..", "dk_swap.js"));
const [inp, outp] = process.argv.slice(2);
const a = JSON.parse(fs.readFileSync(inp, "utf8"));
const FIT_MIN = 5, HC = +a.hc || 0;

function chalkFit(entries, own) {       // dk.html swapChalkFit on ids (as scripts/dk_lateswap_calib.js)
  const cnt = {}; let tot = 0;
  entries.forEach(lu => lu.forEach(x => { if (x[1]) { cnt[x[1]] = (cnt[x[1]] || 0) + 1; tot++; } }));
  const pairs = Object.keys(cnt).filter(id => (own[id] || 0) > 0).map(id => ({ real: cnt[id], o: own[id] }));
  if (pairs.length < FIT_MIN || !tot) return 1;
  const rs = pairs.reduce((t, x) => t + x.real, 0);
  const err = pw => { const ps = pairs.reduce((t, x) => t + Math.pow(x.o, pw), 0); return pairs.reduce((t, x) => t + Math.abs(x.real / rs - Math.pow(x.o, pw) / ps), 0); };
  return err(2) < err(1) ? 2 : 1;
}

/* dk_swap.js board, verbatim but for hc: our entries' (mine) totals each night lowered by hc, and a scored lineup x too */
function board(o, hc) {
  var S = o.nights.length, N = o.lineups.length, col = {}, mineSet = {};
  o.ids.forEach(function (id, j) { col[id] = j; });
  (o.mine || []).forEach(function (e) { mineSet[e] = 1; });
  var NT = o.nights, at = function (s, id) { var j = col[id]; return j == null ? 0 : NT[s][j]; };
  var START = [], F = [];
  for (var s = 0; s < S; s++) { START.push(new Float64Array(N)); F.push(new Float64Array(N)); }
  o.lineups.forEach(function (lu, e) {
    var st = lu.filter(function (x) { return o.started[x[1]]; }).map(function (x) { return x[1]; });
    var hid = lu.filter(function (x) { return !o.started[x[1]]; }).map(function (x) { return x[1]; });
    var b = st.reduce(function (t, id) { return t + (o.base[id] || 0); }, 0);
    var opts = mineSet[e] || !(o.draws[e] && o.draws[e].length) ? [hid] : o.draws[e];
    for (var s = 0; s < S; s++) {
      var v = b; st.forEach(function (id) { v += at(s, id) * (o.left[id] != null ? o.left[id] : 1); });
      if (mineSet[e]) v -= hc;
      START[s][e] = v;
      var h = opts[s % opts.length], hv = 0;
      h.forEach(function (id) { hv += o.started[id] && !mineSet[e] ? (o.base[id] || 0) + at(s, id) * (o.left[id] != null ? o.left[id] : 1) : at(s, id); });
      F[s][e] = v + hv;
    }
  });
  var sorted = F.map(function (row) { return Float64Array.from(row).sort(); });
  var T1 = Math.max(1, Math.ceil(0.01 * N)), places = Object.keys(o.table || {}).map(Number);
  var paid = places.length ? Math.max.apply(null, places) : Math.max(1, Math.floor(0.2 * N));
  function score(e, lineupIds, keep) {
    var hid = lineupIds.filter(function (id) { return !o.started[id]; }), a1 = 0, c = 0, pay = 0, pays = keep ? new Float32Array(S) : null, p10 = 0, e10 = 0;
    for (var s = 0; s < S; s++) {
      var x = START[s][e]; hid.forEach(function (id) { x += at(s, id); });
      var row = sorted[s], lo = 0, hi = N;
      while (lo < hi) { var mid = (lo + hi) >> 1; if (row[mid] <= x) lo = mid + 1; else hi = mid; }
      var place = 1 + (N - lo) - (F[s][e] > x ? 1 : 0);
      if (place <= T1) a1++;
      if (place <= paid) c++;
      var w = (o.table && o.table[place]) || 0; pay += w; if (pays) pays[s] = w;
      if (place <= 10) { p10++; e10 += w; }     // LS3 (f): top-heavy equity, the payout from 10th or better
    }
    var r = pays ? { top1: a1 / S, cash: c / S, ev: pay / S, pays: pays } : { top1: a1 / S, cash: c / S, ev: pay / S };
    Object.defineProperty(r, "ev10", { value: e10 / S }); Object.defineProperty(r, "p10", { value: p10 / S });   // not enumerable: the equivalence check compares as before
    return r;
  }
  return { S: S, N: N, score: score };
}

/* dk_swap.js swaps / propose, verbatim but for canFill: the same yes/no from a bipartite matching instead of walking all
   8! orders (the page's permute). a.check compares both against DKSwap at hc 0 (scripts/dk_ls.py --check). */
function canFill(ids, slots, by) {
  if (ids.length !== slots.length) return false;
  const m = new Array(slots.length).fill(-1);
  const tryP = (i, seen) => { for (let j = 0; j < slots.length; j++) { if (seen[j] || !DKSwap.fits(slots[j], by[ids[i]] || {})) continue; seen[j] = 1;
    if (m[j] < 0 || tryP(m[j], seen)) { m[j] = i; return true; } } return false; };
  for (let i = 0; i < ids.length; i++) if (!tryP(i, {})) return false;
  return true;
}
function swaps(lu, started, pool, by) {
  const ids = lu.map(x => x[1]), open = lu.filter(x => !started[x[1]]);
  const hid = open.map(x => x[1]), slots = open.map(x => x[0]);
  const sal = ids.reduce((t, id) => t + ((by[id] || {}).salary || 0), 0), out = [];
  hid.forEach(o_ => {
    pool.forEach(i_ => {
      if (ids.indexOf(i_) >= 0 || started[i_] || sal - by[o_].salary + by[i_].salary > DKSwap.CAP) return;
      const nh = hid.filter(x => x !== o_).concat([i_]);
      if (!canFill(nh, slots, by)) return;
      out.push({ swap: [o_, i_], ids: ids.map(x => x === o_ ? i_ : x) });
    });
  });
  return out;
}
function propose(B, e, lu, started, pool, by, maxSwaps) {
  const full = B.score(e, lu.map(x => x[1]), true), cur = { top1: full.top1, cash: full.cash, ev: full.ev }, steps = [];
  let best = cur, L = lu;
  for (let k = 0; k < (maxSwaps || 2); k++) {
    let top = null;
    swaps(L, started, pool, by).forEach(c => {
      const sc = B.score(e, c.ids);
      if (!top || sc.ev > top.score.ev || (sc.ev === top.score.ev && sc.top1 > top.score.top1)) top = { swap: c.swap, ids: c.ids, score: sc };
    });
    if (!top || top.score.ev <= best.ev + 1e-9) break;
    steps.push(top); best = top.score;
    L = L.map(x => [x[0], x[1] === top.swap[0] ? top.swap[1] : x[1]]);
  }
  return { cur, steps };
}
let checked = 0, mismatch = 0;

const ids = a.rows.map(r => String(r.id)), col = {};
ids.forEach((id, j) => { col[id] = j; });
const out = [];
a.breaks.forEach(b => {
  // the page at the button: Out players (the build's marks and any Out by the decision) project 0 and leave the pools
  const outs = {}; (b.outs || []).forEach(id => { outs[id] = 1; });
  const rowsB = a.rows.map(r => Object.assign({}, r, outs[r.id] ? { status: "Out", proj: 0 } : {}));
  const by = {}; Object.keys(a.cards).forEach(id => { by[id] = Object.assign({}, a.cards[id], outs[id] ? { status: "Out" } : {}); });
  const cx = { rows: rowsB, proj: r => r.proj || 0, random: DKSim.seeded((a.seed * 1000003 + b.k * 7919 + (+a.g || 0)) >>> 0) }, NT = [];
  for (let s = 0; s < a.S; s++) { const p = DKSim.nightPoints(cx, a.z, 1); NT.push(ids.map(id => p[id] || 0)); }
  const st = {}; b.started.forEach(id => { st[id] = 1; });
  const atN = (s, id) => { const j = col[id]; return j == null ? 0 : NT[s][j]; };
  const rows = Object.keys(by).map(id => Object.assign({ id }, by[id]));
  const hidden = rows.filter(r => !st[r.id] && r.status !== "Out").map(r => r.id);
  a.contests.forEach(c => {
    const lineups = [], mine = [], open = [], lefts = [];
    c.entries.forEach((e, i) => {
      if (e.ours) { mine.push(i); lineups.push(e.slots.map(x => [x[0], x[1]])); open.push(null); lefts.push(null); return; }
      // LS3 b5 (no upload): nothing revealed, the whole lineup drawn from projected ownership
      const lu = e.slots.map(x => [x[0], !c.simField && st[x[1]] ? x[1] : null]);
      lineups.push(lu); open.push(lu.filter(x => !x[1]).map(x => x[0]));
      lefts.push(DKSwap.CAP - lu.reduce((t, x) => t + (x[1] ? by[x[1]].salary || 0 : 0), 0));
    });
    if (!mine.length) return;
    const shown = lineups.filter((lu, i) => open[i] !== null);
    const mass = DKSwap.hiddenMass(shown.map(lu => ({ slots: lu.map(x => ({ slot: x[0], name: x[1] })) })));
    const revGames = {}; shown.forEach(lu => lu.forEach(x => { if (x[1]) revGames[by[x[1]].event || by[x[1]].game] = 1; }));
    const fieldPool = rows.filter(r => !revGames[r.event || r.game] && r.status !== "Out");
    const own = c.own || a.own;          // LS3 (b): a contest's own ownership source where given
    const chalk = chalkFit(shown, own);
    const w = DKSwap.hiddenOwn(own, fieldPool.map(r => r.id), mass);
    if (chalk !== 1) Object.keys(w).forEach(id => { w[id] = Math.pow(w[id], chalk); });
    const random = DKSim.seeded((a.seed * 7777 + b.k * 131 + (+c.id % 100000)) >>> 0), draws = {};
    lineups.forEach((lu, e) => {
      if (open[e] === null || !open[e].length) return;
      const d = [];
      for (let m = 0; m < 6; m++) { const x = DKSwap.fieldDraw(random, open[e], lefts[e], fieldPool, w, {}); if (x) d.push(x); }
      draws[e] = d;
    });
    const bo = { ids, nights: NT, started: st, base: b.base, left: b.left, lineups, mine, draws, table: c.table }, B = board(bo, HC);
    const B0 = a.check && !HC ? DKSwap.board(bo) : null;
    if (a.late) {                 // LS3 (f): each entry's best single swap by top-heavy equity and by expected payout
      mine.forEach(e => {
        const lu = lineups[e], cur = B.score(e, lu.map(x => x[1]));
        let th = null, ev = null;
        swaps(lu, st, hidden, by).forEach(cd => {
          const sc = B.score(e, cd.ids), g = { swap: cd.swap, d10: sc.ev10 - cur.ev10, dev: sc.ev - cur.ev, dp10: sc.p10 - cur.p10 };
          if (!th || g.d10 > th.d10 || (g.d10 === th.d10 && g.dev > th.dev)) th = g;
          if (!ev || sc.ev > ev.ev || (sc.ev === ev.ev && sc.top1 > ev.top1)) ev = Object.assign({ ev: sc.ev, top1: sc.top1 }, g);
        });
        out.push({ cid: c.id, k: b.k, e, cur: { ev: cur.ev, ev10: cur.ev10, p10: cur.p10 }, th, evb: ev });
      });
      return;
    }
    mine.forEach((e, n) => {
      const lu = lineups[e], p = propose(B, e, lu, st, hidden, by, a.maxSwaps || 2);
      if (B0 && n < a.check) {        // the equivalence check: the page's own board and proposer give the same answer
        const q = DKSwap.propose(B0, e, lu, st, hidden, by, a.maxSwaps || 2);
        checked++;
        if (JSON.stringify(q.steps.map(x => [x.swap, x.score])) !== JSON.stringify(p.steps.map(x => [x.swap, x.score])) || JSON.stringify(q.cur) !== JSON.stringify(p.cur)) mismatch++;
      }
      let L = lu.map(x => x[1]);
      p.steps.forEach(x => { L = L.map(id => id === x.swap[0] ? x.swap[1] : id); });
      const after = p.steps.length ? p.steps[p.steps.length - 1].score : p.cur;
      const tots = [];
      for (let s = 0; s < a.S; s++) {
        let x = -HC; lu.forEach(q => { const id = q[1]; x += st[id] ? (b.base[id] || 0) + atN(s, id) * (b.left[id] != null ? b.left[id] : 1) : atN(s, id); });
        tots.push(x);
      }
      const m = tots.reduce((t, x) => t + x, 0) / a.S, sd = Math.sqrt(tots.reduce((t, x) => t + (x - m) * (x - m), 0) / a.S), real = c.entries[e].points;
      const pit = (tots.filter(x => x < real).length + 0.5 * tots.filter(x => x === real).length) / a.S;
      out.push({ cid: c.id, k: b.k, e, ids: lu.map(x => x[1]), steps: p.steps.map(x => x.swap), next: L,
                 cur: { ev: p.cur.ev, top1: p.cur.top1, cash: p.cur.cash }, after: { ev: after.ev, top1: after.top1, cash: after.cash },
                 sim_mean: m, sim_sd: sd, pit, chalk });
    });
  });
});
fs.writeFileSync(outp, JSON.stringify(a.check ? { rows: out, checked, mismatch } : out));
