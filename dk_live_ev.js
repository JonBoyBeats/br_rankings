/* DKLiveEV: the Live tab's estimate of how the night ends for your DraftKings classic entries (2026-12-23, Jon: "an EV calc
   ... on the live tab based on real and projected ownership plus live scoring, like the best guess at how I will do").
   For watching only: it proposes nothing.

   It is late swap's own scoring, run with no swap search: DKSwap.run with its time budget already spent (o.deadline 1), so
   every entry is scored as entered against the field of the last standings file loaded on the DK page (the revealed players
   as they are, the hidden slots drawn from projected ownership), each player at his live points plus the simulated rest of
   his game (DKSim.nightPoints on the page's projection x the late-swap scale; DKSwap.liveState for the points so far and the
   share of the game left). Nothing here is a second model: the nights, the field draws, the board and the display haircut
   (dk.html SWAP_HC) are the Swap step's. What it adds is the sum: each simulated night's payout over all your entries, so
   the night's expected payout, its 10th to 90th percentile and the chance it ends in profit.

   start(o) -> job; job.step() runs one contest (true while more remain); job.result() -> the estimate.
   o: {dg, at (ms), S (nights, default 800), players: {id: slate card (name, team, game, roster, salary, game_start, event,
      espn, status, miss_dk)}, outs: {id: 1} (ruled out on the page), proj: {id: points} (the page's Proj; a player absent: 0),
      scale (the late-swap scale on points still to come: 0.90 on Gajewski's numbers, 1 otherwise), z (the outcome shape,
      dk_cbb_field.json z), contests: [{id, name, payouts: [[from, to, pay]], size, entry_fee}], stand: [{name, text, at,
      contest}] (the standings files, swap.json's), entText (the entries file as last uploaded), own: {id: projected %},
      plays: {event: ESPN plays or null}, roster: {event: DKSwap.athletes(summary)}, gstat: {event: {period, clock, done,
      state}}, hc (the display haircut in points; default HC, 0 off)}. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./dk_swap.js"), require("./dk_sim.js"));
  else root.DKLiveEV = factory(root.DKSwap, root.DKSim);
})(typeof self !== "undefined" ? self : this, function (DKSwap, DKSim) {
  "use strict";
  var HC = 7.17, SCALE = 0.90, FIT_MIN = 5, NIGHTS = 800;      // dk.html SWAP_HC, SWAP_SCALE.k, SWAP_FIT_MIN
  var FIRM = [[0.30, "rough"], [0.70, "firming"], [Infinity, "close"]];     // the share of your projected points already scored

  function seedOf(cid) { return (20261121 ^ (Number(cid) || 0)) >>> 0; }      // dk.html swapSeed
  function feeOf(s) { var v = parseFloat(String(s == null ? "" : s).replace(/[^0-9.]/g, "")); return isFinite(v) ? v : 0; }
  function cidOf(name) { var m = /(\d{6,})/.exec(name || ""); return m ? m[1] : null; }
  /* dk.html swapChalkFit: does the field revealed so far sit as projected (1) or on the chalk (2)? */
  function chalkFit(st, own, rows) {
    var cnt = {}, tot = 0;
    st.entries.forEach(function (e) { e.slots.forEach(function (x) { if (x.name) { cnt[x.name] = (cnt[x.name] || 0) + 1; tot++; } }); });
    var m = DKSwap.matchNames(Object.keys(cnt), rows), pairs = [];
    Object.keys(m.ids).forEach(function (nm) { var o = own[m.ids[nm]] || 0; if (o > 0) pairs.push({ real: cnt[nm], o: o }); });
    if (pairs.length < FIT_MIN || !tot) return 1;
    var rs = pairs.reduce(function (t, x) { return t + x.real; }, 0);
    var err = function (pw) { var ps = pairs.reduce(function (t, x) { return t + Math.pow(x.o, pw); }, 0);
      return pairs.reduce(function (t, x) { return t + Math.abs(x.real / rs - Math.pow(x.o, pw) / ps); }, 0); };
    return err(2) < err(1) ? 2 : 1;
  }
  function firmLabel(f) { for (var i = 0; i < FIRM.length; i++) if (f < FIRM[i][0]) return FIRM[i][1]; return "close"; }
  function quantile(sorted, q) { if (!sorted.length) return 0; var p = (sorted.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p); return sorted[lo] + (sorted[hi] - sorted[lo]) * (p - lo); }

  function start(o) {
    var at = o.at || Date.now(), S = Math.max(200, Math.min(5000, o.S || NIGHTS)), scale = o.scale == null ? SCALE : o.scale, hc = o.hc == null ? HC : o.hc;
    var by = {}, outs = o.outs || {}, proj = o.proj || {};
    Object.keys(o.players || {}).forEach(function (id) { var c = o.players[id]; by[id] = Object.assign({}, c, { id: id, status: outs[id] ? "Out" : c.status === "Out" ? "Out" : c.status || "" }); });
    var rows = Object.keys(by).map(function (id) { return by[id]; }), notes = [];
    var ent = o.entText ? DKSwap.parseEntries(o.entText) : null;
    if (!ent || ent.error || !ent.rows.length) return { error: "no entries file on record for this slate", step: function () { return false; }, result: function () { return { error: this.error }; }, left: 0, total: 0 };
    var mine = ent.rows.filter(function (r) { return r.ids.every(function (id) { return id && by[id]; }); });
    if (mine.length < ent.rows.length) notes.push((ent.rows.length - mine.length) + " entr" + (ent.rows.length - mine.length === 1 ? "y" : "ies") + " with a player not on this slate left out");
    // the standings: parsed once; FPTS as of the download, for a started game ESPN has no plays for
    var stands = [], fpts = {};
    (o.stand || []).forEach(function (f) {
      var st = DKSwap.parseStandings(f.text); if (st.error) return;
      var mt = DKSwap.matchNames(Object.keys(st.fpts || {}), rows);
      Object.keys(mt.ids).forEach(function (nm) { var id = mt.ids[nm]; if (fpts[id] == null || st.fpts[nm] > fpts[id]) fpts[id] = st.fpts[nm]; });
      stands.push({ cid: cidOf(f.name), st: st, at: f.at || null, name: f.contest || f.name });
    });
    var fb = { fpts: fpts, gstat: o.gstat || {} }, plays = o.plays || {}, roster = o.roster || {};
    // the simulated nights: late swap's (swapRun), on the page's Proj x the scale
    var pj = function (id) { return by[id].status === "Out" ? 0 : (+proj[id] || 0) * scale; };
    var sr = rows.map(function (r) { return { id: r.id, team: r.team, game: r.game, status: r.status, miss_dk: r.miss_dk, proj: pj(r.id) }; });
    var ids = sr.map(function (r) { return r.id; }), cx = { rows: sr, proj: function (r) { return r.proj; }, random: DKSim.seeded(((+o.dg || 1) ^ (at / 60000 | 0)) >>> 0) }, nights = [];
    for (var k = 0; k < S; k++) { var pp = DKSim.nightPoints(cx, o.z, 1); nights.push(ids.map(function (id) { return pp[id] || 0; })); }
    var own = o.own || {}, contestOf = {}; (o.contests || []).forEach(function (c) { contestOf[String(c.id)] = c; });
    // the jobs: a contest with standings on record; with none at all, every contest of the entries file from projected ownership
    var jobs = [], noStand = !stands.length, seenC = {};
    var add = function (cid, st, standAt) {
      if (!cid || seenC[cid]) return; seenC[cid] = 1;
      var c = contestOf[cid], ours = mine.filter(function (r) { return r.contestId === cid; });
      if (!ours.length) return;
      if (!c || !(c.payouts && c.payouts.length)) { notes.push((c ? c.name : (ours[0].contestName || cid)) + ": no payout table on file, left out"); return; }
      var table = {}; c.payouts.forEach(function (p) { for (var q = p[0]; q <= p[1]; q++) table[q] = p[2]; });
      jobs.push({ cid: cid, c: c, st: st, standAt: standAt, ours: ours, table: table });
    };
    if (noStand) mine.forEach(function (r) { add(r.contestId, null, null); });
    else {
      stands.forEach(function (x) { add(x.cid, x.st, x.at); });
      var miss = {}; mine.forEach(function (r) { if (!seenC[r.contestId]) miss[r.contestId] = r.contestName || r.contestId; });
      Object.keys(miss).forEach(function (cid) { notes.push(miss[cid] + ": no standings loaded, left out"); });
    }
    var done = [], stats = { unknown: {}, nolive: {} };
    var job = {
      total: jobs.length, left: jobs.length, error: null,
      step: function () {
        var j = jobs.shift(); if (!j) return false;
        var chalk = j.st ? chalkFit(j.st, own, rows) : 1;
        var res = DKSwap.run({ by: by, own: own, standings: j.st || undefined, ours: j.ours, field: j.st ? undefined : Math.max(0, (j.c.size || 0) - j.ours.length),
                               plays: plays, roster: roster, fb: fb, at: at, nights: nights, ids: ids, table: j.table, M: 6, random: DKSim.seeded(seedOf(j.cid)),
                               maxSwaps: 2, chalk: chalk, hc: hc, deadline: 1 });      // deadline 1: every entry kept as entered and scored, none searched
        (res.stats.unknownGames || []).forEach(function (e) { stats.unknown[e] = 1; }); (res.stats.nolive || []).forEach(function (id) { stats.nolive[id] = 1; });
        var rank = {}; if (j.st) j.st.entries.forEach(function (e) { rank[e.entryId] = e; });
        done.push({ j: j, chalk: chalk, N: res.stats.entries, props: res.proposals.map(function (p) {
          var r = j.ours.filter(function (x) { return x.entryId === p.entryId; })[0] || {}, e = rank[p.entryId] || {};
          return { entryId: p.entryId, ids: p.ids, ev: p.cur.ev, cash: p.cur.cash, top1: p.cur.top1, pays: p.paysNow, fee: feeOf(r.fee) || +j.c.entry_fee || 0, now: p.now, rank: e.rank || null, points: e.points == null ? null : e.points };
        }) });
        job.left = jobs.length;
        return jobs.length > 0;
      },
      result: function () {
        var tot = new Float64Array(S), fees = 0, n = 0, entries = [], contests = [];
        done.forEach(function (d) {
          var cEv = 0, cFee = 0, cCash = 0, best = null, any1 = new Uint8Array(S), anyCash = new Uint8Array(S), paidAt = Object.keys(d.j.table).length;
          d.props.forEach(function (p) {
            for (var s = 0; s < S; s++) { var w = p.pays ? p.pays[s] : 0; tot[s] += w; if (w > 0) anyCash[s] = 1; }
            cEv += p.ev; cFee += p.fee; cCash += p.cash; fees += p.fee; n++;
            if (p.rank != null && (best == null || p.rank < best)) best = p.rank;
            entries.push({ entryId: p.entryId, cid: d.j.cid, contest: d.j.c.name, ev: p.ev, cash: p.cash, top1: p.top1, fee: p.fee, rank: p.rank, of: d.N, points: p.points, now: p.now });
          });
          var ac = 0; for (var s2 = 0; s2 < S; s2++) ac += anyCash[s2];
          contests.push({ cid: d.j.cid, name: d.j.c.name, n: d.props.length, of: d.N, fees: cFee, ev: cEv, cash: d.props.length ? cCash / d.props.length : 0, anyCash: ac / S,
                          bestRank: best, paid: paidAt, standAt: d.j.standAt, chalk: d.chalk, field: d.j.st ? "standings" : "projected ownership" });
        });
        var srt = Array.prototype.slice.call(tot).sort(function (a, b) { return a - b; }), ev = 0, win = 0;
        for (var s = 0; s < S; s++) { ev += tot[s] / S; if (tot[s] > fees + 1e-9) win++; }
        // how firm: of the points your entries' players are expected to end with, the share already scored
        var ls = DKSwap.liveState(by, plays, at, roster, fb), scored = 0, rest = 0, startedN = 0, slots = 0;
        entries.length && done.forEach(function (d) { d.props.forEach(function (p) { p.ids.forEach(function (id) {
          slots++;
          var st = Date.parse(by[id].game_start || "") < at, left = st ? (ls.left[id] != null ? ls.left[id] : 1) : 1;
          if (st) { startedN++; scored += ls.pts[id] || 0; }
          rest += left * pj(id);
        }); }); });
        var firm = scored + rest > 0 ? scored / (scored + rest) : 0;
        entries.sort(function (a, b) { return b.ev - a.ev || (a.entryId < b.entryId ? -1 : 1); });
        var standAt = null; done.forEach(function (d) { if (d.j.standAt && (standAt == null || d.j.standAt < standAt)) standAt = d.j.standAt; });
        var un = Object.keys(stats.unknown).length; if (un) notes.push(un + " started game" + (un === 1 ? "" : "s") + " with no live score yet: simulated in full");
        var nl = Object.keys(stats.nolive).length; if (nl) notes.push(nl + " started player" + (nl === 1 ? "" : "s") + " no live score finds: counted 0 so far");
        return { at: at, S: S, entries: n, fees: fees, ev: ev, profit: ev - fees, p10: quantile(srt, 0.10), p50: quantile(srt, 0.50), p90: quantile(srt, 0.90), pProfit: win / S,
                 firm: firm, firmLabel: firmLabel(firm), scored: scored, rest: rest, started: slots ? startedN / slots : 0,
                 field: noStand ? "projected ownership" : "standings", standAt: standAt, scale: scale, hc: hc,
                 contests: contests, top: entries.slice(0, 5), all: entries, notes: notes };
      }
    };
    return job;
  }
  /* the whole estimate in one call (the tests, the replay) */
  function compute(o) { var j = start(o); if (j.error) return { error: j.error }; while (j.step()) { /* next contest */ } return j.result(); }

  return { start: start, compute: compute, chalkFit: chalkFit, firmLabel: firmLabel, quantile: quantile, feeOf: feeOf, HC: HC, SCALE: SCALE, NIGHTS: NIGHTS, FIRM: FIRM };
});
