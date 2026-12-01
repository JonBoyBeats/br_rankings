/* DraftKings NBA Battle Royale: the ranking behind nba_dk.html. Its own data, nothing shared with the Underdog board.
   Rules it ranks for (DK, 11/30): pods of 6 snake-drafting 7 players each, best ball with one spare:
   2 G + 2 F/C + 2 Util + 1 bench (G or F/C). DK classic NBA scoring.

   Pre-registered (2026-11-30), so the after-slate grading tests what was set before the results:
     value  = (1 - w) x projection + w x ceiling, w = 0.25 (ETR DK Proj and DK Ceiling; a page setting)
     source = ETR's DK projection; our own model rescored to DK scoring only for a team ETR's file doesn't cover (flagged)
     VORP   = value - the replacement level at his DK position (G or F/C): the value of the best player at that position
              left undrafted after a simulated pod, averaged over SIMS pods. In each pod the other drafters are half DK-default
              drafters (DK's pre-draft order, what auto-draft falls back to) and half value drafters (our value order), each
              with noise, every team filling at least 2 G and 2 F/C. Seeded, so the same inputs give the same board.
     tiers  = down the VORP order, a new tier at a drop of TIER_GAP+ points or when a tier reaches TIER_MAX players.
   Works in the browser (window.DKBR) and in Node (module.exports) for the tests. */
(function (root) {
  var SIMS = 400, TEAM_PICKS = 7, MIN_G = 2, MIN_FC = 2, NOISE = 2.5, TIER_GAP = 2.0, TIER_MAX = 8;
  var FLAG_TOP = 60;            // an OUT player DK ranks inside this gets the loud flag (auto-drafters will take him)
  var SAME_POS = 1.5;           // replacement levels this close: position barely matters on the slate
  var THIN_POS = 3.0;           // replacement levels this far apart: flag the thin position (pre-registered 2026-11-30)
  // Default chance a tagged player sits, measured 2026-11-30 from analysis/nba/daily/*_main.csv (39 main slates):
  // a morning Questionable tag sat 69 of 152 (45%), Doubtful 9 of 10. Our sit model's own chance wins when it has one.
  var SIT_DEFAULT = { Q: 69 / 152, D: 9 / 10 }, SIT_N = { Q: 152, D: 10 };

  function parseCSV(text) {
    text = String(text || "").replace(/^﻿/, "");
    var rows = [], row = [], f = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(f); f = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(f); f = ""; if (row.some(function (x) { return x !== ""; })) rows.push(row); row = [];
      } else f += c;
    }
    row.push(f); if (row.some(function (x) { return x !== ""; })) rows.push(row);
    if (!rows.length) return [];
    var head = rows[0].map(function (h) { return h.trim(); });
    return rows.slice(1).map(function (r) { var o = {}; head.forEach(function (h, j) { if (h) o[h] = (r[j] || "").trim(); }); return o; });
  }

  function normName(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[.'’\-]/g, " ")
      .replace(/\b(jr|sr|ii|iii|iv)\b/g, "").replace(/\s+/g, " ").trim();
  }
  var num = function (x) { var v = parseFloat(x); return isFinite(v) ? v : null; };

  /* Our model's per-minute rates (the mirror's nba_morning.json) rescored to DK: points, 1.25 a rebound, 1.5 an assist,
     2 a stock (spm is stocks at Underdog's 3 each, so 2/3 of it) and -0.5 a turnover (fpm). It has no threes or
     double-double bonuses, so it runs a little low: labelled approximate. */
  function oursDK(m) {
    if (!m || !m.min) return null;
    return m.min * ((m.upm || 0) + 1.25 * (m.rpm || 0) + 1.5 * (m.apm || 0) + (2 / 3) * (m.spm || 0) - 0.5 * (m.fpm || 0));
  }

  /* The board's own name key (index.html normName), with DraftKings' spellings mapped to Underdog's, so DK players
     find the board's Proj and their DK/UD ratio. */
  var DK_TO_UD = { "cameron johnson": "cam johnson", "herbert jones": "herb jones", "alexandre sarr": "alex sarr",
                   "nicolas claxton": "nic claxton", "moritz wagner": "moe wagner", "luguentz dort": "lu dort" };
  function boardKey(s) {
    var k = String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[‘’'`.]/g, "").replace(/[-‐-―]/g, " ")
      .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    return DK_TO_UD[k] || k;
  }

  /* One row per player in DK's pre-draft file, in DK's order (dkRank). */
  function buildPool(dkRows, etrRows, morning, sit, opts) {
    opts = opts || {};
    var etr = {}, etrTeams = {};
    (etrRows || []).forEach(function (r) {
      var id = r["DK ID"]; if (!id) return;
      if (r.Scenario && r.Scenario !== "Default" && etr[id]) return;      // the default scenario wins
      etr[id] = r; if (r.Team) etrTeams[r.Team] = 1;
    });
    var ours = {};
    ((morning && morning.players) || []).forEach(function (m) { ours[normName(m.name) + "|" + m.team] = m; ours[normName(m.name)] = ours[normName(m.name)] || m; });
    var sitP = (sit && sit.players) || {};
    var pool = (dkRows || []).filter(function (r) { return r.ID && r.Name; }).map(function (r, i) {
      var p = { id: r.ID, name: r.Name, team: r.Team, pos: r.Position === "G" ? "G" : "F/C", dkRank: i + 1,
                adp: num(r.ADP), proj: 0, ceil: 0, src: "", status: "", note: "" };
      var e = etr[r.ID];
      if (e) { p.proj = num(e["DK Proj"]) || 0; p.ceil = num(e["DK Ceiling"]) || p.proj; p.src = "ETR"; }
      else if (etrTeams[r.Team]) { p.src = "ETR"; p.note = "not in ETR's file"; }
      else {
        // the board's Proj (this browser, today) x his DK/UD ratio; our min x rates rescore only when the board hasn't run
        var bk = boardKey(r.Name), bv = opts.board && opts.board.values ? opts.board.values[bk] : undefined;
        if (typeof bv === "number") {
          var rt = opts.ratio && opts.ratio.players && opts.ratio.players[bk];
          p.proj = bv * (rt ? rt[0] : (opts.ratio && opts.ratio.league) || 1.02); p.src = "ours"; p.oursFrom = "board";
        } else {
          var m = ours[normName(r.Name) + "|" + r.Team] || ours[normName(r.Name)], v = oursDK(m);
          if (v != null) { p.proj = v; p.src = "ours"; p.oursFrom = "rates"; } else { p.src = "none"; p.note = "no projection"; }
        }
      }
      var s = sitP[normName(r.Name)];
      if (s && s.situation && s.situation !== "none") { p.status = s.situation; p.statusWhy = s.reason || ""; p.sitP = s.p; }
      // one out list (2026-12-01): Underdog's API out tags too. Our sit feed skips anyone with no games this season
      // (Butler, Porzingis, Beal on 12-01), so it can't be the only source.
      if (opts.udOut && opts.udOut[normName(r.Name)] && p.status !== "O") { p.status = "O"; p.statusWhy = "Out (Underdog)"; }
      p.out = p.proj <= 0 || p.status === "O";
      // confirmed only by our injury feed's out tag: ETR's 0 is a snapshot from when its file was downloaded (Reaves,
      // 11-30, was at ETR 0 and played), so a 0 without the tag is "unconfirmed out"
      p.outConfirmed = p.status === "O" ||
        // ETR's at-lock file is the record (owner's rule): absent or 0 there means ruled out
        (opts.etrLock && p.src === "ETR" && p.proj <= 0);
      var tag = p.status === "D" ? "D" : /^Q/.test(p.status) ? "Q" : "";
      if (!p.out && tag) { p.q = tag; p.pSit = p.sitP != null ? p.sitP : SIT_DEFAULT[tag]; p.pSitFrom = p.sitP != null ? "our sit model" : "default rate"; }
      return p;
    });
    // our fallback has no ceiling: give it the slate's typical ETR ceiling-to-projection ratio
    var ratios = pool.filter(function (p) { return p.src === "ETR" && p.proj >= 15; }).map(function (p) { return p.ceil / p.proj; }).sort(function (a, b) { return a - b; });
    var ratio = ratios.length ? ratios[ratios.length >> 1] : 1.15;
    pool.forEach(function (p) { if (p.src === "ours") p.ceil = p.proj * ratio; });
    return { players: pool, ceilRatio: ratio, etrTeams: Object.keys(etrTeams) };
  }

  function rng(seed) {   // mulberry32
    var a = seed >>> 0;
    return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  function gauss(r) { var u = 1 - r(), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  /* Replacement levels by pod simulation. Returns {G, FC, drafted: {G, FC}} averaged over the sims. */
  function replacement(players, teams, sims, seed) {
    teams = teams || 6; sims = sims || SIMS;
    var r = rng(seed == null ? 20261130 : seed);
    var byVal = players.slice().sort(function (a, b) { return b.value - a.value; });
    var valRank = {}; byVal.forEach(function (p, i) { valRank[p.id] = p.out ? players.length + i : i + 1; });
    var sum = { G: 0, FC: 0, dG: 0, dFC: 0 }, bench = [];
    for (var s = 0; s < sims; s++) {
      var keys = [];
      for (var t = 0; t < teams; t++) {
        var dkType = r() < 0.5, k = {};
        players.forEach(function (p) { k[p.id] = (dkType ? p.dkRank : valRank[p.id]) + NOISE * gauss(r); });
        keys.push(k);
      }
      var taken = {}, need = [];
      for (t = 0; t < teams; t++) need.push({ G: MIN_G, FC: MIN_FC, left: TEAM_PICKS });
      for (var rd = 0; rd < TEAM_PICKS; rd++) {
        for (var j = 0; j < teams; j++) {
          t = rd % 2 ? teams - 1 - j : j;
          var n = need[t], forced = n.left <= Math.max(n.G, 0) + Math.max(n.FC, 0), best = null, bk = Infinity;
          for (var i = 0; i < players.length; i++) {
            var p = players[i]; if (taken[p.id]) continue;
            var pk = p.pos === "G" ? "G" : "FC";
            if (forced && n[pk] <= 0) continue;
            if (keys[t][p.id] < bk) { bk = keys[t][p.id]; best = p; }
          }
          if (!best) continue;
          taken[best.id] = 1; n.left--; n[best.pos === "G" ? "G" : "FC"]--; (n.roster = n.roster || []).push(best);
        }
      }
      // what the bench is worth: on each roster with no out player, one night's scores (normal, sd = ceiling - projection,
      // at least 3), and the lowest of six of them (a random seventh left out) is who'd play if that seventh sat
      need.forEach(function (n) {
        var ro = n.roster || [];
        if (ro.length < TEAM_PICKS || ro.some(function (p) { return p.out; })) return;
        var skip = Math.floor(r() * ro.length), lo = Infinity;
        ro.forEach(function (p, i) { if (i !== skip) lo = Math.min(lo, Math.max(0, p.proj + Math.max(3, p.ceil - p.proj) * gauss(r))); });
        bench.push(lo);
      });
      var bestG = 0, bestFC = 0;
      players.forEach(function (p) {
        if (taken[p.id]) { if (p.pos === "G") sum.dG++; else sum.dFC++; return; }
        if (p.out) return;
        if (p.pos === "G") bestG = Math.max(bestG, p.value); else bestFC = Math.max(bestFC, p.value);
      });
      sum.G += bestG; sum.FC += bestFC;
    }
    return { G: sum.G / sims, FC: sum.FC / sims, drafted: { G: sum.dG / sims, FC: sum.dFC / sims }, bench: bench };
  }

  /* The whole board: value, VORP, rank and tier for the players who'll play; the rest after them, flagged. */
  /* A player's draft worth on a best-ball roster: what he adds over the worst of the other six, who'd take his spot.
     Healthy: m(v) = E[max(0, v - bench)] over the simulated rosters' bench scores. A Q player only adds it if he plays
     (a sit scores 0 and spends the bench), so his worth is (1 - P(sit)) x m(v); his healthy-equivalent value is the v'
     with m(v') equal to that, and he is ranked at v' among the healthy players. (Changed 2026-11-30 evening, owner's call:
     the order is by value, not VORP, and Q players slide on the same scale.) */
  function marginal(v, B) { var c = 0; for (var i = 0; i < B.length; i++) c += Math.max(0, v - B[i]); return B.length ? c / B.length : v; }
  function healthyEquivalent(target, B, hi) {
    var lo = 0; hi = Math.max(hi, 1);
    if (marginal(hi, B) <= target) return hi;
    for (var k = 0; k < 40; k++) { var mid = (lo + hi) / 2; if (marginal(mid, B) < target) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }

  function rank(pool, opts) {
    opts = opts || {};
    var w = opts.ceilWeight == null ? 0.25 : opts.ceilWeight, teams = opts.teams || 6;
    var players = pool.players.map(function (p) { return Object.assign({}, p, { value: p.out ? 0 : (1 - w) * p.proj + w * p.ceil }); });
    var repl = replacement(players, teams, opts.sims, opts.seed);
    players.forEach(function (p) { p.vorp = p.out ? null : p.value - (p.pos === "G" ? repl.G : repl.FC); });
    var B = repl.bench, benchMed = B.length ? B.slice().sort(function (a, b) { return a - b; })[B.length >> 1] : 0;
    players.forEach(function (p) {
      p.rv = p.value;                                          // the value he's ranked at
      if (p.out || !p.q) return;
      p.marg = marginal(p.value, B);
      p.qValue = healthyEquivalent((1 - p.pSit) * p.marg, B, p.value);
      p.sitCost = p.value - p.qValue;
      p.riskValue = p.qValue;
      if (!opts.qPush) p.rv = p.qValue;
    });
    var live = players.filter(function (p) { return !p.out; })
      .sort(function (a, b) { return b.rv - a.rv || b.value - a.value || a.dkRank - b.dkRank; });
    var tierUp = function () {
      var tier = 1, size = 0;
      live.forEach(function (p, i) {
        p.tierCap = false;
        if (i > 0 && (live[i - 1].rv - p.rv >= TIER_GAP || size >= TIER_MAX)) { p.tierCap = live[i - 1].rv - p.rv < TIER_GAP; tier++; size = 0; }
        p.tier = tier; size++;
      });
    };
    tierUp();
    if (opts.qPush) {   // the owner's hand rule: tier every Q at full value, then move him to the end of the tier below
      var qs = live.filter(function (p) { return p.q; }), rest = live.filter(function (p) { return !p.q; });
      qs.forEach(function (q) {
        var t = q.tier + 1, at = -1;
        rest.forEach(function (p, i) { if (p.tier <= t) at = i; });
        rest.splice(at + 1, 0, q); q.tier = t;
      });
      live = rest;
    }
    live.forEach(function (p, i) { p.rank = i + 1; });
    var out = players.filter(function (p) { return p.out; }).sort(function (a, b) { return a.dkRank - b.dkRank; });
    out.forEach(function (p, i) { p.rank = live.length + i + 1; p.flag = p.dkRank <= FLAG_TOP; });
    live.forEach(function (p, i) { if (i > 0 && p.tier !== live[i - 1].tier) p.tierDrop = live[i - 1].rv - p.rv; });
    var gap = repl.G - repl.FC;
    return { live: live, out: out, repl: repl, benchMedian: benchMed, samePos: Math.abs(gap) < SAME_POS,
             thin: Math.abs(gap) >= THIN_POS ? (gap < 0 ? "G" : "F/C") : null, ceilWeight: w, teams: teams, qPush: !!opts.qPush };
  }

  /* DK's upload format: the same columns as their file, rows in our order (the ID sets the order). */
  /* The order as a list: player IDs with tier breaks ("t...") between them and one "out" marker before the out players.
     The model's order is one such list; the owner's hand order is another, saved per DK file and merged with the model
     when the files change: his order and breaks stay, a player new to the model goes in after the one he follows there,
     and IDs no longer on the slate drop out. */
  function modelSeq(board) {
    var seq = [], tier = 0;
    board.live.forEach(function (p) { if (p.tier !== tier) { tier = p.tier; seq.push("t" + tier); } seq.push(p.id); });
    seq.push("out");
    board.out.forEach(function (p) { seq.push(p.id); });
    return seq;
  }
  function mergeSeq(saved, model) {
    if (!saved || !saved.length) return model.slice();
    var ids = {}; model.forEach(function (x) { ids[x] = 1; });
    var seq = [], seen = {};
    saved.forEach(function (x) {
      if (seen[x]) return;
      if (x === "out" || /^t/.test(x) || ids[x]) { seq.push(x); seen[x] = 1; }
    });
    if (!seen.out) { seq.push("out"); seen.out = 1; }
    model.forEach(function (x, i) {
      if (seen[x] || /^t/.test(x)) return;
      var j = i - 1; while (j >= 0 && (!seen[model[j]] || /^t/.test(model[j]))) j--;
      var at = j >= 0 ? seq.indexOf(model[j]) + 1 : 0;
      seq.splice(at, 0, x); seen[x] = 1;
    });
    // a break with no player under it before the next break (or the out marker) is empty: drop it
    seq = seq.filter(function (x, i) { return !(/^t/.test(x) && (i === seq.length - 1 || /^t/.test(seq[i + 1]) || seq[i + 1] === "out")); });
    if (!/^t/.test(seq[0])) seq.unshift("t1");
    return seq;
  }
  /* Walk a list: players with their rank and tier, tier headers with their number and the VORP drop across them. */
  function walk(seq, byId) {
    var rows = [], tier = 0, rank = 0, last = null, pendingTier = null, inOut = false;
    seq.forEach(function (x) {
      if (x === "out") { inOut = true; pendingTier = null; rows.push({ kind: "out", key: x }); last = null; return; }
      if (/^t/.test(x)) { if (!inOut) pendingTier = x; return; }
      var p = byId[x]; if (!p) return;
      if (pendingTier) {
        tier++;
        var drop = last && last.rv != null && p.rv != null && !last.out && !p.out ? last.rv - p.rv : null;
        rows.push({ kind: "tier", key: pendingTier, tier: tier, drop: drop }); pendingTier = null;
      }
      rank++; rows.push({ kind: "player", key: x, p: p, rank: rank, tier: inOut ? null : tier, out: inOut }); last = p;
    });
    return rows;
  }
  function seqCsv(seq, byId) {
    var q = function (s) { s = String(s == null ? "" : s); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return ["ID,Name,Position,ADP,Team"].concat(walk(seq, byId).filter(function (r) { return r.kind === "player"; }).map(function (r) {
      var p = r.p; return [p.id, p.name, p.pos, p.adp == null ? "" : p.adp, p.team].map(q).join(",");
    })).join("\n") + "\n";
  }
  /* The list to copy by hand, tier by tier: a header per tier with the drop from the tier above, OUT players last. */
  function seqText(seq, byId) {
    var lines = [];
    walk(seq, byId).forEach(function (r) {
      if (r.kind === "tier") {
        if (lines.length) lines.push("");
        lines.push("TIER " + r.tier + (r.drop == null ? "" : r.drop < TIER_GAP ? "  (no gap, " + r.drop.toFixed(1) + " below)" : "  (" + r.drop.toFixed(1) + " below tier " + (r.tier - 1) + ")"));
      } else if (r.kind === "out") { lines.push("", "OUT / NOT PROJECTED"); }
      else lines.push(r.rank + ". " + r.p.name + (r.p.out ? " (OUT)" : r.p.q ? " (" + r.p.q + ")" : ""));
    });
    return lines.join("\n") + "\n";
  }
  function byIdOf(board) { var m = {}; board.live.concat(board.out).forEach(function (p) { m[p.id] = p; }); return m; }
  function dkCsv(board) { return seqCsv(modelSeq(board), byIdOf(board)); }
  function copyText(board) { return seqText(modelSeq(board), byIdOf(board)); }

  var api = { parseCSV: parseCSV, normName: normName, boardKey: boardKey, oursDK: oursDK, buildPool: buildPool, replacement: replacement, rank: rank, marginal: marginal, dkCsv: dkCsv, copyText: copyText, modelSeq: modelSeq, mergeSeq: mergeSeq, walk: walk, seqCsv: seqCsv, seqText: seqText, byIdOf: byIdOf,
              CONST: { SIMS: SIMS, TIER_GAP: TIER_GAP, TIER_MAX: TIER_MAX, FLAG_TOP: FLAG_TOP, SAME_POS: SAME_POS, THIN_POS: THIN_POS, NOISE: NOISE, SIT_DEFAULT: SIT_DEFAULT, SIT_N: SIT_N } };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.DKBR = api;
})(this);
