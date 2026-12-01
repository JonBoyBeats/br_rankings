/* DraftKings NBA Battle Royale contests, live: the owner's standings export (every lineup in a contest) scored on DK
   best ball, ranked, and the rest of the night simulated. Used by nba_live_dk.html; the tests run it in Node.
   Nothing here is sent anywhere: the export stays in the browser that loaded it.

   Best ball (DK rules, 11/30): 7 players, 2 G + 2 F/C + 2 Util + 1 bench. The six highest scorers count, but the bench
   can only take a player whose removal leaves 2 G and 2 F/C: a lineup scores its total minus its lowest droppable
   player. A player's G or F/C comes from the G and F/C slots he filled in any lineup of any loaded export. */
(function (root) {
  var ALIAS = { "alexandre sarr": "alex sarr", "cameron johnson": "cam johnson", "herbert jones": "herb jones" };

  function norm(s) {
    s = String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[.'’]/g, "").replace(/-/g, " ")
      .replace(/\b(jr|sr|ii|iii|iv)\b/g, "").replace(/\s+/g, " ").trim();
    return ALIAS[s] || s;
  }

  function parseRows(text) {
    text = String(text || "").replace(/^﻿/, "");
    var rows = [], row = [], f = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ",") { row.push(f); f = ""; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(f); f = ""; rows.push(row); row = []; }
      else f += c;
    }
    row.push(f); rows.push(row);
    return rows.filter(function (r) { return r.some(function (x) { return x !== ""; }); });
  }

  var SLOT_RE = /(?:^| )(G|F\/C|UTIL|BENCH) (.+?)(?= (?:G|F\/C|UTIL|BENCH) |$)/g;
  function lineupSlots(s) {
    var out = [], m; SLOT_RE.lastIndex = 0;
    while ((m = SLOT_RE.exec(String(s || "").trim()))) out.push([m[1], m[2].trim()]);
    return out.length === 7 ? out : null;
  }

  /* One export: Rank, EntryId, EntryName ("user (k/n)"), TimeRemaining, Points, Lineup, blank, then a block of
     Player, Roster Position (the slot he filled), %Drafted, FPTS. */
  function parseExport(text, fileName) {
    var rows = parseRows(text), head = rows[0] || [], body = rows.slice(1);
    var col = function (name) { return head.indexOf(name); };
    var cR = col("Rank"), cE = col("EntryId"), cN = col("EntryName"), cP = col("Points"), cL = col("Lineup"), cPl = col("Player"), cD = col("%Drafted");
    if (cE < 0 || cL < 0) throw new Error("not a DraftKings standings export (no EntryId / Lineup columns)");
    var lineups = [], drafted = {}, slotPos = {}, names = {};
    body.forEach(function (r) {
      if (cPl >= 0 && r[cPl]) {
        var pct = parseFloat(String(r[cD] || "").replace("%", ""));
        if (isFinite(pct)) drafted[r[cPl]] = (drafted[r[cPl]] || 0) + pct / 100;
      }
      if (!r[cE]) return;
      var sl = lineupSlots(r[cL]);
      if (!sl) return;                                       // an entry with no lineup
      var um = /^(.+?) \((\d+)\/(\d+)\)$/.exec(r[cN] || "");
      sl.forEach(function (x) { names[x[1]] = 1; if (x[0] === "G" || x[0] === "F/C") slotPos[x[1]] = x[0]; });
      lineups.push({ rank: +r[cR] || null, entryId: r[cE], user: um ? um[1] : r[cN], k: um ? +um[2] : 1, n: um ? +um[3] : 1,
                     points: parseFloat(r[cP]) || 0, names: sl.map(function (x) { return x[1]; }), slots: sl.map(function (x) { return x[0]; }) });
    });
    var id = /(\d{6,})/.exec(fileName || "");
    return { cid: id ? id[1] : "", lineups: lineups, drafted: drafted, slotPos: slotPos, players: Object.keys(names) };
  }

  /* Best ball: total minus the lowest player whose removal keeps 2 G and 2 F/C (unknown position: droppable). */
  function bestBall(pts, isG) {
    var g = 0, f = 0, tot = 0, i;
    for (i = 0; i < 7; i++) { tot += pts[i]; if (isG[i] === 1) g++; else if (isG[i] === 0) f++; }
    var drop = Infinity;
    for (i = 0; i < 7; i++) {
      var ok = isG[i] === 1 ? g - 1 >= 2 : isG[i] === 0 ? f - 1 >= 2 : true;
      if (ok && pts[i] < drop) drop = pts[i];
    }
    return tot - (drop === Infinity ? 0 : drop);
  }

  /* Index a contest for fast scoring: players as integers, each lineup's seven, G flags (1 G, 0 F/C, -1 unknown). */
  function indexContest(c, pos) {
    var idx = {}, list = [];
    c.lineups.forEach(function (l) { l.names.forEach(function (nm) { if (!(nm in idx)) { idx[nm] = list.length; list.push(nm); } }); });
    var nl = c.lineups.length, seven = new Int32Array(nl * 7), isG = new Int8Array(nl * 7);
    c.lineups.forEach(function (l, t) {
      l.names.forEach(function (nm, k) {
        seven[t * 7 + k] = idx[nm];
        var p = pos[nm]; isG[t * 7 + k] = p === "G" ? 1 : p === "F/C" ? 0 : -1;
      });
    });
    return { names: list, seven: seven, isG: isG, n: nl };
  }

  function scoreAll(ix, val) {
    var out = new Float64Array(ix.n), p = [0, 0, 0, 0, 0, 0, 0], g = [0, 0, 0, 0, 0, 0, 0];
    for (var t = 0; t < ix.n; t++) {
      for (var k = 0; k < 7; k++) { p[k] = val[ix.seven[t * 7 + k]]; g[k] = ix.isG[t * 7 + k]; }
      out[t] = bestBall(p, g);
    }
    return out;
  }

  /* Places for a set of totals: 1 + the number strictly above (ties share the better place). */
  function places(tot) {
    var s = Array.prototype.slice.call(tot).sort(function (a, b) { return b - a; }), out = new Int32Array(tot.length);
    for (var t = 0; t < tot.length; t++) {
      var lo = 0, hi = s.length;
      while (lo < hi) { var mid = (lo + hi) >> 1; if (s[mid] > tot[t]) lo = mid + 1; else hi = mid; }
      out[t] = lo + 1;
    }
    return out;
  }

  /* DK's payout table ({minPosition, maxPosition, payout}) from its contest API, in whichever shape it comes. */
  function parsePayout(json) {
    var d = (json && (json.contestDetail || json)) || {}, ps = d.payoutSummary || d.payouts || [];
    var amt = function (x) {
      var v = x.payout != null ? x.payout : (x.payoutDescriptions || []).map(function (p) { return p.value; }).filter(function (v) { return v != null; })[0];
      if (v == null && x.tierPayoutDescriptions) v = String(x.tierPayoutDescriptions.Cash || "").replace(/[$,]/g, "");
      return parseFloat(v) || 0;
    };
    return ps.map(function (x) { return { min: +x.minPosition, max: +x.maxPosition, pay: amt(x) }; })
             .filter(function (x) { return x.min > 0 && x.max >= x.min; }).sort(function (a, b) { return a.min - b.min; });
  }
  function payAt(table, place) {
    for (var i = 0; i < (table || []).length; i++) if (place >= table[i].min && place <= table[i].max) return table[i].pay;
    return 0;
  }

  function gauss(r) { var u = 1 - r(), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  function rng(seed) { var a = seed >>> 0; return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  /* The rest of the night: each player's final = points now + (if he has time left) a normal draw with mean
     remaining and sd remaining, the same draw for him on every lineup; every lineup re-scored on best ball and placed.
     players[i] = {now, mean, sd}. Tracks the given lineups (mine and the field's best), the top-1% line and payouts. */
  function simulate(ix, players, track, opts) {
    opts = opts || {};
    var sims = opts.sims || 500, r = rng(opts.seed || 7), np = ix.names.length, val = new Float64Array(np);
    var n = ix.n, cut1 = Math.max(1, Math.ceil(n / 100)), table = opts.payout || null;
    var stat = track.map(function () { return { top1: 0, cash: 0, win: 0, ev: 0, place: 0 }; }), lines = [], won = [];
    for (var s = 0; s < sims; s++) {
      for (var i = 0; i < np; i++) {
        var p = players[i] || { now: 0, mean: 0, sd: 0 };
        val[i] = p.now + (p.mean || p.sd ? Math.max(0, p.mean + p.sd * gauss(r)) : 0);
      }
      var tot = scoreAll(ix, val), sorted = Array.prototype.slice.call(tot).sort(function (a, b) { return b - a; });
      var line = sorted[cut1 - 1]; lines.push(line);
      var w = 0;
      track.forEach(function (t, m) {
        var lo = 0, hi = n; while (lo < hi) { var mid = (lo + hi) >> 1; if (sorted[mid] > tot[t]) lo = mid + 1; else hi = mid; }
        var place = lo + 1, pay = table ? payAt(table, place) : 0;
        stat[m].place += place; if (tot[t] >= line) stat[m].top1++; if (place === 1) stat[m].win++;
        if (pay > 0) stat[m].cash++; stat[m].ev += pay;
        if (opts.mine && opts.mine[m]) w += pay;
      });
      won.push(w);
    }
    lines.sort(function (a, b) { return a - b; }); won.sort(function (a, b) { return a - b; });
    return { sims: sims, line: lines[lines.length >> 1],
             track: stat.map(function (x) { return { top1: x.top1 / sims, cash: x.cash / sims, win: x.win / sims, ev: x.ev / sims, place: x.place / sims }; }),
             won: { mean: won.reduce(function (a, x) { return a + x; }, 0) / sims, lo: won[Math.floor(0.1 * sims)], hi: won[Math.floor(0.9 * sims)] } };
  }

  var api = { norm: norm, parseExport: parseExport, lineupSlots: lineupSlots, bestBall: bestBall, indexContest: indexContest,
              scoreAll: scoreAll, places: places, parsePayout: parsePayout, payAt: payAt, simulate: simulate };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.DKC = api;
})(this);
