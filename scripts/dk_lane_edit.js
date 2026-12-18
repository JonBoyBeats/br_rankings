// Lane editor logic for the shadow minutes page (Jon via the hub, 2026-12-18). Pure functions, no DOM: the page
// (cbb_minutes_shadow.html) and tests/dk_lane_edit.js both use it.
//   A game's lanes: 5 arrays of segments [dk_id or "", short name (non-DK only), in s, out s, amb 0|1], as
//   analysis/cbb/dk/team_stints/<slate>.json has them (scripts/dk_team_stints.py lanes()). A player's key is his DK id,
//   else "n:" + his ESPN short name.
//   check(): each lane must add up to the game length with no overlap and no gap (the partition Jon reads).
//   movePlayer() / moveStint(): his whole game, or one stint, to another lane (or the bench, list 6); nothing else moves.
//   seed() / ready(): Jon's manual start (starters in lanes 1-5, the rest on the bench) and whether a build can be locked.
//   repair(): the auto lanes rebuilt from a game's own segments (starters own their lanes; the bench fills the gaps),
//   in parity with scripts/dk_team_stints.py lanes(). A lock is that one game's lanes only (Jon, 2026-12-18: no carry-over).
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

  function better(a, b) { for (var z = 0; z < a.length; z++) if (a[z] !== b[z]) return a[z] > b[z]; return false; }
  function perms(a, m) {
    if (!m) return [[]];
    var out = [];
    a.forEach(function (x, i) { perms(a.slice(0, i).concat(a.slice(i + 1)), m - 1).forEach(function (p) { out.push([x].concat(p)); }); });
    return out;
  }

  // The auto lanes rebuilt from a clean game's own segments, the rule scripts/dk_team_stints.py lanes() applies to the
  // play-by-play (kept in parity, tests/dk_lane_edit.js): each starter owns his lane; bench players fill the lanes of
  // starters who are off, stay put until that starter is back, then move to a lane free at that second; bench players
  // placed at a second go by the matching with the most back in a lane they've played in, then the whole-game complement
  // with the lane's starter, then position, then athlete id. g: { lanes, nOT, lp: key -> [ESPN position, athlete-id rank] } (the file's).
  // Returns new lanes, or null when the game's segments aren't a clean partition to start from.
  var DECISIVE = 60;
  function repair(g) {
    var T = len(g.nOT), lanes = g.lanes, lp = g.lp || {};
    function rk(k) { return lp[k] ? lp[k][1] : 1e9; }
    var pos = {}; Object.keys(lp).forEach(function (k) { pos[k] = lp[k][0]; });
    if (!lanes || lanes.length !== 5 || !check(lanes, T).ok) return null;
    var st = [], who = {}, raw = {};
    lanes.forEach(function (l, li) { l.forEach(function (x) { var k = key(x); who[k] = [x[0], x[1]]; (raw[k] = raw[k] || []).push([x[2], x[3]]); if (x[2] === 0) st[li] = k; }); });
    if (st.filter(Boolean).length !== 5) return null;
    var on = {}, times = {};
    Object.keys(raw).forEach(function (k) {        // his stints: his segments, joined where one ends as the next starts
      var m = [];
      raw[k].sort(function (a, b) { return a[0] - b[0]; }).forEach(function (q) { if (m.length && m[m.length - 1][1] === q[0]) m[m.length - 1][1] = q[1]; else m.push(q.slice()); });
      on[k] = m;
      m.forEach(function (q) {
        if (q[0] > 0) (times[q[0]] = times[q[0]] || { ins: [], outs: [] }).ins.push(k);
        if (q[1] < T) (times[q[1]] = times[q[1]] || { ins: [], outs: [] }).outs.push(k);
      });
    });
    function comp(a, o) {
      var both = 0, mine = 0;
      on[a].forEach(function (q) { mine += q[1] - q[0]; on[o].forEach(function (r) { both += Math.max(0, Math.min(q[1], r[1]) - Math.max(q[0], r[0])); }); });
      return mine - 2 * both;
    }
    var own = {}, occ = {}, seen = {}, out = st.map(function (k) { return [[who[k][0], who[k][1], 0, null, 0]]; });
    st.forEach(function (k, i) { own[k] = i; occ[k] = i; seen[k] = {}; seen[k][i] = 1; });
    function close(k, t) { var l = out[occ[k]]; l[l.length - 1][3] = t; delete occ[k]; }
    Object.keys(times).map(Number).sort(function (a, b) { return a - b; }).forEach(function (t) {
      var ev = times[t], need = [];
      ev.ins.sort(function (a, b) { return rk(a) - rk(b); });      // as the script: by athlete id
      ev.outs.forEach(function (k) { if (k in occ) close(k, t); });
      ev.ins.forEach(function (k) {
        if (!(k in own)) return;
        var i = own[k], b = Object.keys(occ).filter(function (x) { return occ[x] === i; })[0];
        if (b != null) { close(b, t); need.push(b); }
        out[i].push([who[k][0], who[k][1], t, null, 0]); occ[k] = i;
      });
      need = need.concat(ev.ins.filter(function (k) { return !(k in own); }));
      var taken = {}; Object.keys(occ).forEach(function (k) { taken[occ[k]] = 1; });
      var free = [0, 1, 2, 3, 4].filter(function (i) { return !taken[i]; }), best = null, all = [];
      if (need.length !== free.length) throw new Error("repair: " + need.length + " to place, " + free.length + " free at " + t);
      perms(free, free.length).forEach(function (pf, ord) {
        var back = 0, cs = 0, ps = 0;
        need.forEach(function (k, j) { var i = pf[j]; back += seen[k] && seen[k][i] ? 1 : 0; cs += comp(k, st[i]); ps += pos[k] === (pos[st[i]] || "F") ? 1 : 0; });
        var c = { sc: [back, cs, ps, -ord], cs: cs, pf: pf }; all.push(c);
        if (!best || better(c.sc, best.sc)) best = c;
      });
      var amb = need.length >= 2 && all.some(function (c) { return c !== best && best.cs - c.cs < DECISIVE; }) ? 1 : 0;
      need.forEach(function (k, j) { var i = best.pf[j]; out[i].push([who[k][0], who[k][1], t, null, amb]); occ[k] = i; (seen[k] = seen[k] || {})[i] = 1; });
    });
    Object.keys(occ).forEach(function (k) { close(k, T); });
    return out.map(function (l) { return sortLane(l.filter(function (x) { return x[3] > x[2]; })); });
  }

  function same(a, b) { return JSON.stringify(a.map(function (l) { return l.map(function (x) { return [key(x), x[2], x[3]]; }); })) === JSON.stringify(b.map(function (l) { return l.map(function (x) { return [key(x), x[2], x[3]]; }); })); }
  // the lock file keeps [key, in, out] per segment; back to the page's segment shape (≈ from the auto lanes where the segment matches)
  function pack(lanes) { return lanes.map(function (l) { return l.map(function (x) { return [key(x), x[2], x[3]]; }); }); }
  function unpack(saved, auto) {
    var amb = {};
    (auto || []).forEach(function (l) { l.forEach(function (x) { amb[key(x) + ":" + x[2]] = x[4]; }); });
    return saved.map(function (l) { return l.map(function (s) { var nd = s[0].indexOf("n:") === 0; return [nd ? "" : s[0], nd ? s[0].slice(2) : "", s[1], s[2], amb[s[0] + ":" + s[1]] || 0]; }); });
  }
  // Jon's manual start (via the hub, 2026-12-18): the 5 starters in lanes 1-5 with all their segments, everyone else's
  // segments in a 6th list, the bench (unassigned). Segments are the file's (cut where the auto lanes switch a player's
  // lane, so a valid build always exists); no ≈. Returns 6 lists, or null for a game without clean lanes.
  function seed(g) {
    if (!g.lanes || g.lanes.length !== 5) return null;
    var out = [[], [], [], [], [], []], own = {};
    g.lanes.forEach(function (l, li) { l.forEach(function (x) { if (x[2] === 0) own[key(x)] = li; }); });
    g.lanes.forEach(function (l) { l.forEach(function (x) { var li = own[key(x)]; out[li == null ? 5 : li].push([x[0], x[1], x[2], x[3], 0]); }); });
    return out.map(sortLane);
  }
  // a build Jon can lock: lanes 1-5 each the game length with no overlap or gap, and nobody left on the bench
  function ready(lanes, T) { return check(lanes.slice(0, 5), T).ok && !(lanes[5] || []).length; }
  return { key: key, len: len, check: check, movePlayer: movePlayer, moveStint: moveStint, repair: repair, same: same, pack: pack, unpack: unpack, seed: seed, ready: ready };
});
