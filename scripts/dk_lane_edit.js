// Lane editor logic for the shadow minutes page (Jon via the hub, 2026-12-18). Pure functions, no DOM: the page
// (cbb_minutes_shadow.html) and tests/dk_lane_edit.js both use it.
//   A game's lanes: 5 arrays of segments [dk_id or "", short name (non-DK only), in s, out s, amb 0|1], as
//   analysis/cbb/dk/team_stints/<slate>.json has them (scripts/dk_team_stints.py lanes()). A player's key is his DK id,
//   else "n:" + his ESPN short name.
//   check(): each lane must add up to the game length with no overlap and no gap (the partition Jon reads).
//   movePlayer() / moveStint(): his whole game, or one stint, to another lane; nothing else moves.
//   learn(): from his locked games, bench player -> the starter whose lane he was set in, weighted by seconds.
//   repair(): an unlocked game's lanes rebuilt from its own segments, pairing at each sub moment by the learned map
//   first, then the V3.3 rules (back to a lane he played in, whole-game complement, position, order). The ≈ marks are
//   the file's (they say the play-by-play can't tell, whichever way he pairs it).
(function (root, f) { if (typeof module === "object" && module.exports) module.exports = f(); else root.DKLanes = f(); })(this, function () {
  function key(x) { return x[0] || "n:" + x[1]; }
  function len(nOT) { return 2400 + 300 * (nOT || 0); }
  function clone(lanes) { return lanes.map(function (l) { return l.map(function (x) { return x.slice(); }); }); }
  function sortLane(l) { return l.sort(function (a, b) { return a[2] - b[2] || a[3] - b[3]; }); }

  function check(lanes, T) {
    var res = lanes.map(function (l) {
      var s = sortLane(l.slice()), sum = 0, ov = [], gaps = [], at = 0;
      s.forEach(function (x) {
        sum += x[3] - x[2];
        if (x[2] < at) ov.push([x[2], Math.min(at, x[3])]);
        else if (x[2] > at) gaps.push([at, x[2]]);
        at = Math.max(at, x[3]);
      });
      if (at < T) gaps.push([at, T]);
      return { sum: sum, ov: ov, gaps: gaps, ok: sum === T && !ov.length && !gaps.length };
    });
    return { lanes: res, ok: res.every(function (r) { return r.ok; }) };
  }

  function movePlayer(lanes, k, to) {
    var out = clone(lanes), mv = [];
    out.forEach(function (l, li) { for (var j = l.length - 1; j >= 0; j--) if (key(l[j]) === k && li !== to) mv.push(l.splice(j, 1)[0]); });
    out[to] = sortLane(out[to].concat(mv));
    return out;
  }
  function moveStint(lanes, from, idx, to) {
    var out = clone(lanes);
    if (from === to || !out[from] || !out[from][idx]) return out;
    var x = out[from].splice(idx, 1)[0];
    out[to] = sortLane(out[to].concat([x]));
    return out;
  }

  // locks: { event: { lanes (packed) } } -> { w: { bench key: { starter key: seconds } }, n: locked games used }
  function learn(locks, except) {
    var w = {}, n = 0;
    Object.keys(locks || {}).forEach(function (ev) {
      if (ev === String(except)) return;
      var L = locks[ev].lanes; if (!L || L.length !== 5) return;
      n++;
      L.forEach(function (l) {        // the lock file's segments: [key, in, out]
        var st = l.filter(function (x) { return x[1] === 0; })[0]; if (!st) return;
        l.forEach(function (x) { if (x[0] === st[0]) return; (w[x[0]] = w[x[0]] || {})[st[0]] = (w[x[0]][st[0]] || 0) + x[2] - x[1]; });
      });
    });
    return { w: w, n: n };
  }

  function better(a, b) { for (var z = 0; z < a.length; z++) if (a[z] !== b[z]) return a[z] > b[z]; return false; }
  function perms(a, m) {
    if (!m) return [[]];
    var out = [];
    a.forEach(function (x, i) { perms(a.slice(0, i).concat(a.slice(i + 1)), m - 1).forEach(function (p) { out.push([x].concat(p)); }); });
    return out;
  }

  // g: { lanes, nOT }; pos: key -> "G" | "F" | "C" | ""; L: learn() result. Returns new lanes, or null when the game's
  // segments don't make a clean partition to start from.
  function repair(g, pos, L) {
    var T = len(g.nOT), lanes = g.lanes;
    if (!lanes || lanes.length !== 5 || !check(lanes, T).ok) return null;
    var segs = [], on = {}, starters = [];
    lanes.forEach(function (l, li) { l.forEach(function (x) { segs.push(x); (on[key(x)] = on[key(x)] || []).push([x[2], x[3]]); if (x[2] === 0) starters[li] = x; }); });
    if (starters.filter(Boolean).length !== 5) return null;
    function comp(a, o) {
      var both = 0, mine = 0;
      on[a].forEach(function (q) { mine += q[1] - q[0]; on[o].forEach(function (r) { both += Math.max(0, Math.min(q[1], r[1]) - Math.max(q[0], r[0])); }); });
      return mine - 2 * both;
    }
    var stKey = starters.map(key), occ = stKey.slice(), seen = {}, outL = starters.map(function (x) { return [x.slice()]; });
    stKey.forEach(function (k, i) { seen[k] = {}; seen[k][i] = 1; });
    var times = {};
    segs.forEach(function (x) { if (x[2] > 0) (times[x[2]] = times[x[2]] || { ins: [], outs: [] }).ins.push(x); if (x[3] < T) (times[x[3]] = times[x[3]] || { ins: [], outs: [] }).outs.push(x); });
    var ts = Object.keys(times).map(Number).sort(function (a, b) { return a - b; });
    for (var q = 0; q < ts.length; q++) {
      var ev = times[ts[q]], empty = [];
      ev.outs.forEach(function (x) { var i = occ.indexOf(key(x)); if (i >= 0) { occ[i] = null; empty.push({ i: i, out: key(x) }); } });
      if (ev.ins.length !== empty.length) return null;
      var ins = ev.ins.slice().sort(function (a, b) { return segs.indexOf(a) - segs.indexOf(b); }), best = null;
      perms(empty, empty.length).forEach(function (pe, ord) {
        var lw = 0, back = 0, cs = 0, ps = 0;
        ins.forEach(function (x, j) {
          var k = key(x), e = pe[j];
          lw += ((L.w[k] || {})[stKey[e.i]] || 0);
          back += seen[k] && seen[k][e.i] ? 1 : 0;
          cs += comp(k, e.out);
          ps += pos[k] && pos[k] === pos[e.out] ? 1 : 0;
        });
        var sc = [lw, back, cs, ps, -ord];
        if (!best || better(sc, best.sc)) best = { sc: sc, pe: pe };
      });
      ins.forEach(function (x, j) { var i = best.pe[j].i, k = key(x); occ[i] = k; (seen[k] = seen[k] || {})[i] = 1; outL[i].push(x.slice()); });
    }
    return outL.map(sortLane);
  }

  function same(a, b) { return JSON.stringify(a.map(function (l) { return l.map(function (x) { return [key(x), x[2], x[3]]; }); })) === JSON.stringify(b.map(function (l) { return l.map(function (x) { return [key(x), x[2], x[3]]; }); })); }
  // the lock file keeps [key, in, out] per segment; back to the page's segment shape (≈ from the auto lanes where the segment matches)
  function pack(lanes) { return lanes.map(function (l) { return l.map(function (x) { return [key(x), x[2], x[3]]; }); }); }
  function unpack(saved, auto) {
    var amb = {};
    (auto || []).forEach(function (l) { l.forEach(function (x) { amb[key(x) + ":" + x[2]] = x[4]; }); });
    return saved.map(function (l) { return l.map(function (s) { var nd = s[0].indexOf("n:") === 0; return [nd ? "" : s[0], nd ? s[0].slice(2) : "", s[1], s[2], amb[s[0] + ":" + s[1]] || 0]; }); });
  }
  return { key: key, len: len, check: check, movePlayer: movePlayer, moveStint: moveStint, learn: learn, repair: repair, same: same, pack: pack, unpack: unpack };
});
