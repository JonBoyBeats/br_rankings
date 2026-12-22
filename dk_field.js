/* The college field built in the browser (2026-12-12, Jon via the hub: the field's view takes effect the moment a Gajewski file is
   loaded, without waiting for a server run). A port of battle-royale-research scripts/dk_cbb_field.py: field() (the build styles,
   the DraftKings-average half, noise, the Questionable factor), own_fix, rake, the pool extra and fv_players (the field's view:
   ours + w x (GJ - ours - m), m the slate's median gap over GJ above medFp). The draws are this page's (DKSim.seeded, keyed on the
   slate and the GJ file), not numpy's, so a slate's field matches the server's in distribution, not lineup for lineup.
   best8 is the exact lineup solver (javascript-lp-solver took 300 ms a lineup on a college slate; this takes ~12 ms): a player
   with 8+ others at >= projection, <= salary and at least his positions is in no optimum (swap them in), and a DP over (count,
   G-eligible capped at 3, F-eligible capped at 3, salary / 100) finds the best 8 of the rest under the cap. */
(function (root) {
  var CAP = 50000, UNIT = 100;
  var FIELD_N = 1000, RAKE_POOL = 1.5, RAKE_DRAWS = 40, POOL_EXTRA = 2500;
  var STYLES = [{ share: 0.2, w: 0.0, noise: 0.10 }, { share: 0.8, w: 0.5, noise: 0.25 }];
  var OWN_FIX = { c0: 0.53, team: -1.27, big: 8.44, from: 10.0, chalk: 15.0 }, BIG_GAME_PTS = 10.0;
  // Gajewski only from 2026-12-22 (Jon; battle-royale-research dk_cbb_field.FV the same): w 1.0, so a player he lists is built on his
  // number less the slate's median gap and ours is used only for a player he does not list. PREVIOUS: w 0.75 (2026-12-12).
  var FV = { w: 1.0, medFp: 15.0 };
  // out by the source rules (2026-12-15, Jon; ownership only): GJ 0 minutes and ours (min) SRC_OUT_MAX or under, or GJ 0 and
  // Questionable, can't be played in the field; X, news check and everyone else stay. dk_cbb_field.src_out is the same rule.
  var SRC_OUT_MAX = 8;
  function srcOut(players, gjMin) {
    return Object.keys(players).filter(function (k) { var r = players[k]; return r.status !== "Out" && gjMin && gjMin[k] === 0 &&
      ((r.min || 0) <= SRC_OUT_MAX || r.status === "Questionable"); }).sort();
  }

  function eligible(roster, pos) { return String(roster || "").split("/").indexOf(pos) >= 0; }
  function bigGame(r) {
    var l5 = r.last5 || [null], last = l5[l5.length - 1];
    return Array.isArray(last) && last.length > 2 && r.dk_avg != null && last[2] != null && last[2] >= r.dk_avg + BIG_GAME_PTS;
  }
  function median(a) { if (!a.length) return 0; var b = a.slice().sort(function (x, y) { return x - y; }), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }

  function best8(sc, sal, g, f) {
    var n = sc.length, mask = new Int8Array(n), keep = [], i, j;
    for (i = 0; i < n; i++) mask[i] = (g[i] ? 1 : 0) | (f[i] ? 2 : 0);
    for (i = 0; i < n; i++) {
      var d = 0, mi = mask[i];
      for (j = 0; j < n && d < 8; j++) if (j !== i && (mask[j] & mi) === mi && sal[j] <= sal[i] && (sc[j] > sc[i] || sc[j] === sc[i] && (sal[j] < sal[i] || j < i))) d++;
      if (d < 8) keep.push(i);
    }
    var S = Math.floor(CAP / UNIT), K = 8, W = S + 1, NS = (K + 1) * 16 * W;
    var val = new Float64Array(NS).fill(-Infinity), pk = new Int16Array(NS * K), hi = new Int32Array(K + 1).fill(-1);
    val[0] = 0; hi[0] = 0;
    for (var a = 0; a < keep.length; a++) {
      i = keep[a];
      var w = Math.round(sal[i] / UNIT), v = sc[i], eg = g[i] ? 1 : 0, ef = f[i] ? 1 : 0;
      for (var k = K - 1; k >= 0; k--) {
        if (hi[k] < 0) continue;
        var top = Math.min(S - w, hi[k]); if (top < 0) continue;
        if (top + w > hi[k + 1]) hi[k + 1] = top + w;
        var gm = Math.min(3, k);
        for (var gg = 0; gg <= gm; gg++) for (var ff = 0; ff <= gm; ff++) {
          var b0 = ((k * 4 + gg) * 4 + ff) * W, b1 = (((k + 1) * 4 + Math.min(3, gg + eg)) * 4 + Math.min(3, ff + ef)) * W + w;
          for (var s = top; s >= 0; s--) {
            var x = val[b0 + s]; if (x === -Infinity) continue;
            var y = x + v, t = b1 + s;
            if (y > val[t]) { val[t] = y; var o = (b0 + s) * K, p = t * K; for (var q = 0; q < k; q++) pk[p + q] = pk[o + q]; pk[p + k] = i; }
          }
        }
      }
    }
    var bt = -1, bv = -Infinity, base = ((K * 4 + 3) * 4 + 3) * W;
    for (var s2 = 0; s2 <= S; s2++) if (val[base + s2] > bv) { bv = val[base + s2]; bt = base + s2; }
    return bt < 0 ? null : Array.prototype.slice.call(pk.subarray(bt * K, bt * K + K));
  }

  function gauss(rnd) { return Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd()); }

  // dk_cbb_field.field: n lineups and every player's share of them (% to 0.1); q the field's Questionable factor
  async function field(players, rnd, n, q, tick, out) {
    var ids = Object.keys(players).filter(function (k) { var r = players[k]; return r.status !== "Out" && r.fp_dk != null && !(out && out[k]); });
    var qm = ids.map(function (k) { return players[k].status === "Questionable" ? q : 1; });
    var ours = ids.map(function (k, i) { return players[k].fp_dk * qm[i]; });
    var avg = ids.map(function (k, i) { var r = players[k]; return (r.dk_avg || r.fp_dk) * qm[i]; });
    var sal = ids.map(function (k) { return +players[k].salary; });
    var g = ids.map(function (k) { return eligible(players[k].roster, "G"); }), f = ids.map(function (k) { return eligible(players[k].roster, "F"); });
    var bases = STYLES.map(function (st) { return ours.map(function (o, i) { return st.w * o + (1 - st.w) * avg[i]; }); });
    var tot = STYLES.reduce(function (s, st) { return s + st.share; }, 0), lineups = [], count = {}, sc = new Float64Array(ids.length);
    for (var L = 0; L < n; L++) {
      if (tick && L % 50 === 0) await tick(L);
      var u = rnd() * tot, si = 0; while (si < STYLES.length - 1 && u >= STYLES[si].share) { u -= STYLES[si].share; si++; }
      var b = bases[si], nz = STYLES[si].noise;
      for (var i = 0; i < ids.length; i++) sc[i] = Math.max(0, b[i] * (1 + nz * gauss(rnd)));
      var pick = best8(sc, sal, g, f); if (!pick) continue;
      var Lp = pick.map(function (x) { return ids[x]; }); lineups.push(Lp);
      Lp.forEach(function (k) { count[k] = (count[k] || 0) + 1; });
    }
    var own = {}; Object.keys(players).forEach(function (k) { own[k] = lineups.length ? Math.round(1000 * (count[k] || 0) / lineups.length) / 10 : 0; });
    return { lineups: lineups, own: own };
  }

  function ownFix(players, raw, total) {
    var teamN = {}, out = {}, s = 0, t0 = 0;
    Object.keys(raw).forEach(function (k) { if (raw[k] >= OWN_FIX.chalk && players[k]) { var t = players[k].team; teamN[t] = (teamN[t] || 0) + 1; } });
    Object.keys(raw).forEach(function (k) {
      var v = raw[k], r = players[k] || {};
      if (v >= OWN_FIX.from) v = Math.max(0, v + OWN_FIX.c0 + OWN_FIX.team * (teamN[r.team] || 0) + OWN_FIX.big * (bigGame(r) ? 1 : 0));
      out[k] = v; s += v; t0 += raw[k];
    });
    var tot = total || t0; s = s || 1;
    Object.keys(out).forEach(function (k) { out[k] = Math.round(out[k] * tot / s * 100) / 100; });
    return out;
  }

  // dk_cbb_field.rake: lineup weights fitted toward the target ownership (IPF on the geometric mean), then n drawn without
  // replacement by weight (Efraimidis-Spirakis keys), the closest of RAKE_DRAWS draws
  function rake(lineups, target, rnd, n) {
    n = n || lineups.length; if (!lineups.length) return { lineups: lineups, miss: 0 };
    var m = lineups.length, w = new Float64Array(m).fill(1), idx = {};
    lineups.forEach(function (L, i) { L.forEach(function (k) { (idx[k] = idx[k] || []).push(i); }); });
    var keys = Object.keys(idx), tgt = {}; keys.forEach(function (k) { tgt[k] = Math.max(target[k] || 0, 1e-3); });
    for (var it = 0; it < 60; it++) {
      var tot = 0, i; for (i = 0; i < m; i++) tot += w[i];
      var lf = {}; keys.forEach(function (k) { var s = 0; idx[k].forEach(function (x) { s += w[x]; }); lf[k] = Math.log(tgt[k] / Math.max(1e-9, 100 * s / tot)); });
      var mean = 0;
      for (i = 0; i < m; i++) { var L = lineups[i], a = 0; for (var j = 0; j < L.length; j++) a += lf[L[j]]; w[i] *= Math.exp(a / L.length); mean += w[i]; }
      mean /= m; for (i = 0; i < m; i++) w[i] = Math.min(w[i], 50 * mean);
    }
    var tk = Object.keys(target), best = null;
    for (var d = 0; d < RAKE_DRAWS; d++) {
      var ord = [];
      for (var x = 0; x < m; x++) ord.push([Math.pow(rnd(), 1 / Math.max(w[x], 1e-12)), x]);
      ord.sort(function (p, q) { return q[0] - p[0]; });
      var out = ord.slice(0, n).map(function (p) { return lineups[p[1]]; }), cnt = {};
      out.forEach(function (L) { L.forEach(function (k) { cnt[k] = (cnt[k] || 0) + 1; }); });
      var miss = 0; tk.forEach(function (k) { miss = Math.max(miss, Math.abs(100 * (cnt[k] || 0) / n - (target[k] || 0))); });
      if (!best || miss < best.miss) best = { lineups: out, miss: miss };
    }
    return best;
  }

  // the field's view: GJ-listed players (GJ > 0) with a projection get ours + w x (GJ - ours - m); m over GJ above medFp
  function fvPlayers(players, gj, fv) {
    fv = fv || FV;
    var gaps = Object.keys(gj).filter(function (k) { return players[k] && players[k].fp_dk != null && gj[k] > fv.medFp; }).map(function (k) { return gj[k] - players[k].fp_dk; });
    var m = median(gaps), out = {};
    Object.keys(players).forEach(function (k) { out[k] = Object.assign({}, players[k]); });
    Object.keys(gj).forEach(function (k) { var r = out[k]; if (!r || r.fp_dk == null || !(gj[k] > 0)) return; r.fp_dk = Math.max(0, r.fp_dk + fv.w * (gj[k] - r.fp_dk - m)); });
    return { players: out, m: m };
  }

  // the slate's field as dk_cbb_field.main builds it with FV on: {own_raw, own, field, field_pool, m}. seeded: DKSim.seeded
  // gjMin: {id: GJ's minutes} (srcOut); none: no one out but DK Out (PREVIOUS)
  async function build(players, gj, seeded, seed, q, tick, sizes, gjMin) {
    var z = sizes || {}, n = z.n || FIELD_N, fvp = fvPlayers(players, gj), rnd = seeded(seed >>> 0), so = srcOut(players, gjMin), out = {};
    so.forEach(function (k) { out[k] = 1; });
    var raw = await field(fvp.players, rnd, Math.round(n * RAKE_POOL), q, tick && function (i) { return tick(i); }, out);
    var own = ownFix(players, raw.own, 800), rk = rake(raw.lineups, own, rnd, n);
    var extra = await field(fvp.players, seeded((seed ^ 0x5bd1e995) >>> 0), z.extra != null ? z.extra : POOL_EXTRA, q, tick && function (i) { return tick(Math.round(n * RAKE_POOL) + i); }, out);
    return { own_raw: raw.own, own: own, field: rk.lineups, field_pool: raw.lineups.concat(extra.lineups), m: fvp.m, rake_miss: Math.round(rk.miss * 100) / 100, src_out: so };
  }

  var api = { best8: best8, field: field, srcOut: srcOut, SRC_OUT_MAX: SRC_OUT_MAX, ownFix: ownFix, rake: rake, fvPlayers: fvPlayers, build: build, FV: FV, STYLES: STYLES, OWN_FIX: OWN_FIX,
              FIELD_N: FIELD_N, RAKE_POOL: RAKE_POOL, POOL_EXTRA: POOL_EXTRA };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.DKField = api;
})(this);
