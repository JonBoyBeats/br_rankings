/* DraftKings college basketball: late swap (2026-11-21, the operator's approval of the late-swap study,
 * analysis/cbb/dk/lateswap_2026-11-21.md). Shared by the DK page's Swap step (dk.html) and the tests (tests/dk_swap.js);
 * no page code here. Built in pieces, behind the Swap step, the export off until the 11-18 replay passes and one
 * read-only live night:
 *   1. parsers     parseStandings (a contest standings export at a tip), parseEntries (DraftKings' entries file),
 *                  matchNames (standings names -> card ids, refusing ambiguity)
 *   2. the rules   validate (DraftKings' late-swap rules: a started player stays in the exact slot he started in;
 *                  unstarted slots change only to unstarted, slot-eligible players; salary; no duplicates), arrangeOpen
 *                  (the unstarted part re-seated with the latest tips in UTIL where the positions allow)
 *   3. live points soFar (a started game's DraftKings points from ESPN's play-by-play before a moment, and the share of
 *                  regulation left: scripts/dk_lateswap_study.py so_far, ported line for line), liveState (every
 *                  started player's points so far and his game's share left)
 *   4. the hidden field hiddenMass / hiddenOwn (the players still to play: our projected ownership scaled to the mass the
 *                  standings leave hidden, the study's best piece), fieldDraw (one real entry's hidden slots drawn
 *                  from that ownership: slot-eligible, no player twice, within the salary it has left; after
 *                  DRAW_TRIES failures, without the salary limit, counted)
 *   5. the proposer  board (a contest's field over S simulated nights: every entry's started players at points so far
 *                  plus the simulated rest of their games x the share left, its hidden part ours exactly and the
 *                  others' from their field draws, cycled by night; scored as the study scores: place = 1 + entries
 *                  scoring more, top 1%, cash, expected payout), swaps (one unstarted player out, one unstarted,
 *                  affordable player in who keeps the open slots fillable), propose (per entry, the best expected
 *                  payout, then a second swap on top while it adds)
 *   7. run           a contest at a tip, end to end: the live state, the standings' entries matched to cards (an
 *                  entry with an unknown name left out of the field, counted), our entries from the entries file, the
 *                  hidden ownership and M field draws per other entry, the board, a proposal per entry of ours
 *   6. the export    applySwaps (an entry's 8 ids with its swaps made and the open part re-seated), exportEntries (the
 *                  entries file back with the accepted edits: every row and column as read, a started player's cell
 *                  byte for byte, each edited row validated first; any row DraftKings would refuse refuses the file)
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else { root.DKSwap = factory(); root.DKSwap.SRC = String(factory); }     // SRC: the late swap's workers build their own copy
})(this, function () {
  var CAP = 50000, SLOTS = ["G", "G", "G", "F", "F", "F", "UTIL", "UTIL"];

  function parseCsv(text) {       // RFC 4180-ish (as dk.html parseCsv): quoted fields, doubled quotes
    var out = [], row = [], f = "", q = false;
    text = String(text || "").replace(/^﻿/, "");
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
      else if (ch === '"') q = true;
      else if (ch === ",") { row.push(f); f = ""; }
      else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(f); out.push(row); row = []; f = ""; }
      else f += ch;
    }
    if (f || row.length) { row.push(f); out.push(row); }
    return out;
  }
  function csvCell(v) { v = String(v == null ? "" : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }

  // --- 1. parsers ---------------------------------------------------------------------------------------------------
  /* A contest standings export: {entries: [{entryId, user, points, timeLeft, slots: [{slot, name}]}], own: {name: %},
     fpts: {name: points}}. A Lineup cell reads "F Name F Name ... G Name ... UTIL Name"; at a tip the players still to
     play are hidden (a slot reading LOCKED, blank or missing): their name is null. A player's ownership is the sum of
     his rows (one per roster slot he was drafted in, as dk_eval.standings reads it). */
  function parseStandings(text) {
    var t = parseCsv(text), h = (t[0] || []).map(function (x) { return x.trim(); });
    var col = function (name) { return h.indexOf(name); };
    var iR = col("Rank"), iE = col("EntryId"), iN = col("EntryName"), iT = col("TimeRemaining"), iP = col("Points"), iL = col("Lineup");
    var iPl = col("Player"), iPct = col("%Drafted"), iF = col("FPTS");
    if (iE < 0 || iL < 0 || iP < 0) return { error: "That isn't a DraftKings contest standings file (Rank, EntryId, EntryName, ..., Lineup)." };
    var entries = [], own = {}, fpts = {};
    t.slice(1).forEach(function (r) {
      if (r[iE] && /^\d+$/.test(r[iE].trim())) {
        entries.push({ entryId: r[iE].trim(), rank: +r[iR] || null, user: (r[iN] || "").replace(/\s*\(\d+\/\d+\)\s*$/, "").trim(),
                       points: r[iP] === "" ? null : +r[iP], timeLeft: iT >= 0 && r[iT] !== "" ? +r[iT] : null, slots: lineupSlots(r[iL] || "") });
      }
      if (iPl >= 0 && r[iPl] && r[iPl].trim()) {
        var nm = r[iPl].trim(), pct = parseFloat(String(r[iPct] || "").replace("%", ""));
        own[nm] = (own[nm] || 0) + (isFinite(pct) ? pct : 0);
        if (iF >= 0 && r[iF] !== "" && isFinite(+r[iF])) fpts[nm] = +r[iF];
      }
    });
    return { entries: entries, own: own, fpts: fpts };
  }
  function lineupSlots(s) {         // [{slot, name or null}] from a Lineup cell
    var parts = (" " + String(s).trim()).split(NBA ? /(?:^|\s)(PG|SG|SF|PF|C|G|F|UTIL)(?=\s|$)/ : /(?:^|\s)(G|F|UTIL)(?=\s|$)/), out = [];
    for (var i = 1; i < parts.length; i += 2) {
      var nm = (parts[i + 1] || "").trim();
      out.push({ slot: parts[i], name: !nm || /^LOCKED$/i.test(nm) ? null : nm });
    }
    return out;
  }

  /* DraftKings' entries file: {header, rows: [{entryId, contestName, contestId, fee, cells, ids, locked}], extra}. A slot
     cell is "Name (id)", "Name (id) (LOCKED)" once his game has started, or a bare id; ids[k] null for an empty or
     unreadable cell. The file's other columns (instructions, the player list beside the entries) are left as they were
     read, in extra, for the export to write back unchanged. */
  function parseEntries(text) {
    var t = parseCsv(text), header = t[0] || [];
    if ((header[0] || "").trim() !== "Entry ID" || (header[4] || "").trim() !== SLOTS[0] || (header[11] || "").trim() !== "UTIL")
      return { error: "That isn't DraftKings' entries file (Entry ID, Contest Name, Contest ID, Entry Fee, " + SLOTS[0] + " ... UTIL)." };
    var rows = [], extra = [];
    t.slice(1).forEach(function (r, k) {
      if (!/^\d+$/.test((r[0] || "").trim())) { extra.push({ at: k + 1, row: r }); return; }
      var cells = r.slice(4, 12).map(function (x) { return (x || "").trim(); });
      rows.push({ at: k + 1, entryId: r[0].trim(), contestName: (r[1] || "").trim(), contestId: (r[2] || "").trim(), fee: (r[3] || "").trim(),
                  cells: cells, ids: cells.map(cellId), locked: cells.map(function (c) { return /\(LOCKED\)\s*$/i.test(c); }), rest: r.slice(12) });
    });
    return { header: header, rows: rows, extra: extra };
  }
  function cellId(c) {
    var m = /\((\d+)\)(?:\s*\(LOCKED\))?\s*$/i.exec(c || "") || /^(\d+)$/.exec((c || "").trim());
    return m ? m[1] : null;
  }

  /* Standings names -> card ids: {name: id} for names one card holds (exact, else on a normalized form: case, accents,
     punctuation, Jr. / II / III), and the names it could not place: {ids, unknown: [names], ambiguous: [names]}. */
  function norm(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, "")
      .replace(/[^a-z0-9]+/g, " ").trim();
  }
  function matchNames(names, rows) {
    var exact = {}, loose = {};
    rows.forEach(function (r) { (exact[r.name] = exact[r.name] || []).push(r.id); var n = norm(r.name); (loose[n] = loose[n] || []).push(r.id); });
    var ids = {}, unknown = [], ambiguous = [];
    names.forEach(function (nm) {
      var c = exact[nm] && exact[nm].length ? exact[nm] : loose[norm(nm)] || [];
      if (c.length === 1) ids[nm] = c[0]; else (c.length ? ambiguous : unknown).push(nm);
    });
    return { ids: ids, unknown: unknown, ambiguous: ambiguous };
  }

  // --- 2. the rules -------------------------------------------------------------------------------------------------
  function isG(r) { return /(^|\/)G(\/|$)/.test(r.roster || r.position || ""); }
  function isF(r) { return /(^|\/)F(\/|$)/.test(r.roster || r.position || ""); }
  function fits(slot, r) {
    if (NBA) return String(r.roster || r.position || "").split("/").indexOf(slot) >= 0;      // DraftKings' roster lists his slots
    return slot === "UTIL" ? (isG(r) || isF(r)) : slot === "G" ? isG(r) : isF(r);
  }
  /* NBA Classic (2026-12-03): PG SG SF PF C G F UTIL in place of CBB's slots (SLOTS changed in place); CBB unchanged */
  var NBA = false, SLOT_N = { PG: 1, SG: 1, SF: 1, PF: 1, C: 1, G: 2, F: 2, UTIL: 5 };     // NBA fill order: the narrowest slot first
  function setRoster(k) {
    NBA = k === "nba";
    var sl = NBA ? ["PG", "SG", "SF", "PF", "C", "G", "F", "UTIL"] : ["G", "G", "G", "F", "F", "F", "UTIL", "UTIL"];
    SLOTS.length = 0; sl.forEach(function (x) { SLOTS.push(x); });
  }

  /* Would DraftKings take this edit? before / after: 8 ids in SLOTS order; by: {id: card}; started(id): his game has
     begun. {ok, errors: [text]}. A started player must stay in the exact slot he was in (DraftKings refuses the upload
     otherwise); a changed slot takes only a player whose game hasn't started; every player once; each slot's position;
     salary within the cap. */
  function validate(before, after, by, started) {
    var errors = [];
    if (!after || after.length !== 8) return { ok: false, errors: ["a lineup needs 8 players"] };
    var seen = {}, sal = 0;
    after.forEach(function (id, k) {
      var r = id && by[id];
      if (!r) { errors.push(SLOTS[k] + " " + (k + 1) + ": unknown player " + (id || "(empty)")); return; }
      if (seen[id]) errors.push(r.name + " is in the lineup twice");
      seen[id] = 1; sal += r.salary || 0;
      if (!fits(SLOTS[k], r)) errors.push(r.name + " can't play " + SLOTS[k]);
    });
    before.forEach(function (id, k) {
      if (id && started(id) && after[k] !== id) errors.push((by[id] ? by[id].name : id) + " has started: he must stay in " + SLOTS[k] + " " + (k + 1));
    });
    after.forEach(function (id, k) {
      if (id && id !== before[k] && started(id)) errors.push((by[id] ? by[id].name : id) + " has started: he can't move into " + SLOTS[k] + " " + (k + 1));
    });
    if (sal > CAP) errors.push("salary $" + sal.toLocaleString() + " is over $" + CAP.toLocaleString());
    return { ok: !errors.length, errors: errors };
  }

  /* The unstarted part re-seated: the started players keep their slots, the unstarted ones fill the other slots in the
     legal arrangement with the latest tips in UTIL (the earlier of the two first, then their sum; the higher salary on
     equal tips, as DKSim.lateSlots), G and F slots by salary. null if no legal arrangement. ids: 8 ids, SLOTS order. */
  function arrangeOpen(ids, by, started) {
    var open = [], movers = [];
    ids.forEach(function (id, k) { if (started(id)) return; open.push(k); movers.push(id); });
    if (!open.length) return ids.slice();
    var tip = function (id) { return Date.parse((by[id] || {}).game_start || "") || 0; }, best = null, bestKey = null;
    permute(movers, function (p) {
      for (var i = 0; i < p.length; i++) if (!fits(SLOTS[open[i]], by[p[i]] || {})) return;
      var u = [], gf = 0;
      p.forEach(function (id, i) { if (SLOTS[open[i]] === "UTIL") u.push(id); else if (!NBA) gf += (by[id] || {}).salary * (open[i] < 3 ? 3 - open[i] : 6 - open[i]); });
      var key = [u.length ? Math.min.apply(null, u.map(tip)) : 0, u.reduce(function (t, id) { return t + tip(id); }, 0),
                 u.reduce(function (t, id) { return t + ((by[id] || {}).salary || 0); }, 0), gf];
      for (var j = 0; j < key.length; j++) {
        if (bestKey && key[j] < bestKey[j]) return;
        if (!bestKey || key[j] > bestKey[j]) break;
      }
      bestKey = key; best = p.slice();
    });
    if (!best) return null;
    var out = ids.slice();
    open.forEach(function (k, i) { out[k] = best[i]; });
    return out;
  }
  function permute(a, f) {           // every order of a (up to 8! = 40,320)
    var n = a.length, c = new Array(n).fill(0), x = a.slice(), i = 0;
    f(x);
    while (i < n) {
      if (c[i] < i) { var j = i % 2 ? c[i] : 0, t = x[j]; x[j] = x[i]; x[i] = t; f(x); c[i]++; i = 0; }
      else { c[i] = 0; i++; }
    }
  }

  // --- 3. live points ----------------------------------------------------------------------------------------------
  // ESPN's summary for a game (sports/basketball/mens-college-basketball/summary?event=<card event>) carries its plays,
  // each with wallclock, period, clock, type, scoringPlay / scoreValue and participants (the page fetches it).
  function elapsed(p) {             // game minutes gone at a play: two 20-minute halves, then 5-minute overtimes
    var per = (p.period && p.period.number) || 1, c = ((p.clock && p.clock.displayValue) || "0:00").split(":");
    var left = (+c[0] || 0) + (+(c[1] || 0) / 60);
    if (NBA) { if (c.length === 1) left = (+c[0] || 0) / 60;     // NBA: the last minute's clock reads in seconds ("45.3"); four 12-minute quarters
      return per <= 4 ? (per - 1) * 12 + (12 - left) : 48 + (per - 5) * 5 + (5 - left); }
    return per <= 2 ? (per - 1) * 20 + (20 - left) : 40 + (per - 3) * 5 + (5 - left);
  }
  /* NBA (2026-12-08, NBA late swap A): ESPN's NBA play-by-play has no Steal or Block Shot plays. A steal is the second
     participant on a turnover play, a block the second on a missed shot; Traveling (and the other dribble violations)
     is a turnover. Checked against 7 box scores of 2026-12-06 (154 player-games): points, threes, assists and blocks
     exact; rebounds 2, steals 1, turnovers 1 off. */
  var NBA_TOV = /^(Traveling|Double Dribble|Discontinued Dribble|Palming)$/;
  /* {pts: {dk id: DraftKings points from the plays before untilMs}, left: the game's share of regulation left, done}.
     Points 1, a made three +0.5, rebound 1.25, assist 1.5, steal 2, block 2, turnover -0.5, a double-double +1.5 once
     reached (DraftKings' college scoring, as the study). espn2dk: {ESPN athlete id: DK id}. */
  function soFar(plays, untilMs, espn2dk) {
    var st = {}, last = null, done = false;
    var add = function (a, k, v) { (st[a] = st[a] || { pts: 0, tpm: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0 })[k] += v; };
    (plays || []).forEach(function (p) {
      if (!p.wallclock || Date.parse(p.wallclock) >= untilMs) return;
      last = p;
      var t = (p.type && p.type.text) || "";
      if (t === "End Game") done = true;
      var who = (p.participants || []).map(function (x) { return String((x.athlete || {}).id); });
      if (NBA) {
        if (!who.length) return;
        if (p.scoringPlay) { add(who[0], "pts", p.scoreValue || 0); if (p.scoreValue === 3) add(who[0], "tpm", 1);
          if (who.length > 1 && t.indexOf("Free Throw") < 0) add(who[1], "ast", 1); }
        else if (t.indexOf("Rebound") >= 0) add(who[0], "reb", 1);
        else if (t.indexOf("Turnover") >= 0 || NBA_TOV.test(t)) { add(who[0], "tov", 1); if (who.length > 1) add(who[1], "stl", 1); }
        else if (p.shootingPlay && who.length > 1) add(who[1], "blk", 1);
        return;
      }
      if (p.scoringPlay && who.length) {
        add(who[0], "pts", p.scoreValue || 0);
        if (p.scoreValue === 3) add(who[0], "tpm", 1);
        if (who.length > 1 && t !== "MadeFreeThrow") add(who[1], "ast", 1);
      } else if (who.length && t.indexOf("Rebound") >= 0) add(who[0], "reb", 1);
      else if (who.length && t === "Steal") add(who[0], "stl", 1);
      else if (who.length && t === "Block Shot") add(who[0], "blk", 1);
      else if (who.length && t.indexOf("Turnover") >= 0) add(who[0], "tov", 1);
    });
    var pts = {};
    Object.keys(st).forEach(function (a) {
      if (!(a in espn2dk)) return;
      var x = st[a], tens = ["pts", "reb", "ast", "stl", "blk"].filter(function (k) { return x[k] >= 10; }).length, dd = tens >= 2;
      pts[espn2dk[a]] = x.pts + 0.5 * x.tpm + 1.25 * x.reb + 1.5 * x.ast + 2 * x.stl + 2 * x.blk - 0.5 * x.tov + (dd ? 1.5 : 0) +
        (NBA && tens >= 3 ? 3 : 0);     // NBA: DraftKings' triple-double +3, on top of the double-double's +1.5
    });
    var reg = NBA ? 48 : 40;
    var left = done ? 0 : last === null ? 1 : elapsed(last) < reg ? Math.max(0, (reg - elapsed(last)) / reg) : 0.03;
    return { pts: pts, left: left, done: done };
  }
  /* ESPN's box score athletes for a game, from its summary: [{id, name, jersey, team}] (the name fallback's list). */
  function athletes(summary) {
    var out = [];
    (((summary || {}).boxscore || {}).players || []).forEach(function (t) {
      var team = (t.team || {}).abbreviation || "";
      (t.statistics || []).forEach(function (st) { (st.athletes || []).forEach(function (a) {
        var x = a.athlete || {}; if (x.id) out.push({ id: String(x.id), name: x.displayName || "", jersey: x.jersey || "", team: team }); }); });
    });
    return out;
  }
  /* A card without an ESPN id (2026-11-24, the late-swap calibration: a started player with none counted 0 so far, e.g.
     2026-11-19's Malique Ewin, 44.5 points): his ESPN athlete in that game's box score by name (norm), then by first
     initial + last name, the team (either side's abbreviation) or the jersey breaking a tie; null when still not one. */
  function nameMatch(r, list) {
    if (!list || !list.length) return null;
    var nm = norm(r.name), c = list.filter(function (a) { return norm(a.name) === nm; });
    if (c.length !== 1) {
      var w = nm.split(" "), last = w[w.length - 1], fi = (w[0] || "").charAt(0);
      if (!c.length) c = list.filter(function (a) { var v = norm(a.name).split(" "); return v[v.length - 1] === last && (v[0] || "").charAt(0) === fi; });
      if (c.length > 1 && r.team) { var t = c.filter(function (a) { return a.team && String(a.team).toUpperCase() === String(r.team).toUpperCase(); }); if (t.length) c = t; }
      if (c.length > 1 && r.jersey != null) { var j = c.filter(function (a) { return String(a.jersey) === String(r.jersey); }); if (j.length) c = j; }
    }
    return c.length === 1 ? c[0].id : null;
  }
  /* Every started player's points so far and his game's share left, at untilMs: by {dk id: card (espn, event,
     game_start, name, team)}; plays {event: plays or null}; roster (optional) {event: athletes(summary)}, the name
     fallback for a card without an ESPN id. A started game without play-by-play: its players' points unknown (null)
     and its share left 1, so the sim plays their whole game (the study's rule). A started player in a game with plays
     whom neither his id nor his name finds is listed in nolive (the page shows him) and counts 0 so far.
     {pts, left, unknown: [events], nolive: [dk ids]}. */
  /* fb (optional, 2026-12-12, the hub: GT@UF had no ESPN plays and an empty box score mid-game): {fpts: {dk id: DraftKings
     points from a loaded standings file's player table, FPTS as of its download}, gstat: {event: {period, clock, done, state}
     from the summary's header}}. A started game with no plays whose players the standings list: each player at his FPTS
     (0 if not listed), the share left from the header's clock; the game in out.fpts. Without FPTS for the game: as before
     (unknown: simulated in full). */
  function headerLeft(g) {          // the game's share of regulation left from ESPN's header status
    if (!g || g.done) return g && g.done ? 0 : 1;
    if (g.state === "pre" || !g.period) return 1;
    var el = elapsed({ period: { number: g.period }, clock: { displayValue: g.clock || "0:00" } }), reg = NBA ? 48 : 40;
    return el < reg ? Math.max(0, (reg - el) / reg) : 0.03;
  }
  function liveState(by, plays, untilMs, roster, fb) {
    var e2d = {}, ev = {}, out = { pts: {}, left: {}, unknown: [], nolive: [], fpts: [] }, ided = {}, fp = (fb && fb.fpts) || {}, gs = (fb && fb.gstat) || {};
    Object.keys(by).forEach(function (id) {
      var r = by[id];
      if (r.espn) { e2d[String(r.espn)] = id; ided[id] = 1; }
      // started strictly before the moment: a game tipping at it is the decision's own swap deadline, still open
      if (r.event && Date.parse(r.game_start || "") < untilMs) (ev[r.event] = ev[r.event] || []).push(id);
    });
    Object.keys(ev).forEach(function (e) {
      var pl = plays[e];
      if (!pl || !pl.length) {
        if (gs[e] && ev[e].some(function (id) { return fp[id] != null; })) {      // the standings' FPTS, the header's clock
          out.fpts.push(e); var lf = headerLeft(gs[e]);
          ev[e].forEach(function (id) { out.pts[id] = fp[id] != null ? fp[id] : 0; out.left[id] = lf; });
          return;
        }
        out.unknown.push(e); ev[e].forEach(function (id) { out.pts[id] = null; out.left[id] = 1; }); return;
      }
      var map = Object.assign({}, e2d), list = roster && roster[e];
      ev[e].forEach(function (id) {
        if (ided[id]) return;
        var a = nameMatch(by[id], list);
        if (a && !(a in map)) map[a] = id; else out.nolive.push(id);
      });
      var g = soFar(pl, untilMs, map);
      ev[e].forEach(function (id) { out.pts[id] = g.pts[id] || 0; out.left[id] = g.left; });
    });
    return out;
  }

  // --- 4. the hidden field ------------------------------------------------------------------------------------------
  // The study's draw (scripts/dk_lateswap_study.py impute_one): G and F slots first, UTIL last, each pick weighted by
  // ownership among the players who fit the slot, aren't in the entry yet and leave MIN_SAL for every slot still to
  // fill; a draw leaving over LEFT_OK unspent is kept LEFT_KEEP of the time. Real entries leave $1,000 or less 98.7% of
  // the time; on the 11-18 break-2 entries the draws do 90.1% at 0.1 (the study's), 98.4% at 0.01, 98.9% at 0.005: 0.007.
  var LEFT_OK = 1000, LEFT_KEEP = 0.007, MIN_SAL = 3000, DRAW_TRIES = 25;
  function hiddenMass(entries) {     // the ownership still hidden: 100 x hidden slots / entries (800 at lock, 0 at the end)
    var h = 0; entries.forEach(function (e) { e.slots.forEach(function (x) { if (x.name === null) h++; }); });
    return entries.length ? 100 * h / entries.length : 0;
  }
  function hiddenOwn(pre, hidden, mass) {    // {id: %}: our projected ownership of the hidden players, scaled to the mass
    var sp = hidden.reduce(function (t, id) { return t + (pre[id] || 0); }, 0) || 1, out = {};
    hidden.forEach(function (id) { out[id] = (pre[id] || 0) * mass / sp; });
    return out;
  }
  /* One real entry's hidden slots: ids in open-slot order, or null when even the fallback can't fill them. open: slot
     labels; left: 50k less the revealed salaries; pool: the hidden players' cards; w: {id: weight} (hiddenOwn);
     stats: {draws, fallback} counted. */
  /* Each slot's candidates (the pool's players who fit it, in pool order) and their weights, worked out once per pool and
     weights instead of on every slot of every draw (2026-12-19, the late-swap speed-up: fieldDraw was 71% of an NBA
     contest's time). The same candidates in the same order, the same weights and the same random draws: the same field. */
  var drawCache = typeof WeakMap === "function" ? new WeakMap() : null;
  function slotList(pool, w, slot) {
    var c = drawCache && drawCache.get(pool);
    if (!c || c.w !== w) { c = { w: w, by: {} }; if (drawCache) drawCache.set(pool, c); }
    var L = c.by[slot];
    if (!L) {
      L = c.by[slot] = { rs: [], wt: [] };
      pool.forEach(function (r) { if (fits(slot, r)) { L.rs.push(r); L.wt.push(Math.max(w[r.id] || 0, 1e-6)); } });
    }
    return L;
  }
  function fieldDraw(random, open, left, pool, w, stats, keep) {
    keep = keep == null ? LEFT_KEEP : keep;
    var order = open.map(function (s, k) { return { s: s, k: k }; }).sort(NBA ? function (a, b) { return SLOT_N[a.s] - SLOT_N[b.s] || a.k - b.k; } : function (a, b) { return (a.s === "UTIL") - (b.s === "UTIL"); });
    var lists = order.map(function (x) { return slotList(pool, w, x.s); });
    var once = function (capped) {
      var used = {}, sal = 0, out = new Array(open.length);
      for (var n = 0; n < order.length; n++) {
        var reserve = MIN_SAL * (order.length - n - 1), L = lists[n], rs = L.rs, wt = L.wt, tot = 0, last = -1, i, q;
        for (i = 0; i < rs.length; i++) { q = rs[i]; if ((!capped || q.salary + sal + reserve <= left) && !used[q.id]) { tot += wt[i]; last = i; } }
        if (last < 0) return null;
        var x = random() * tot, r = rs[last];
        for (i = 0; i < rs.length; i++) { q = rs[i]; if ((!capped || q.salary + sal + reserve <= left) && !used[q.id]) { x -= wt[i]; if (x <= 0) { r = q; break; } } }
        used[r.id] = 1; sal += r.salary; out[order[n].k] = r.id;
      }
      return { ids: out, sal: sal };
    };
    if (stats) stats.draws = (stats.draws || 0) + 1;
    var got = null;
    for (var t = 0; t < DRAW_TRIES; t++) {
      var d = once(true);
      if (!d) continue;
      got = d.ids;
      if (left - d.sal <= LEFT_OK || random() < keep) return d.ids;
    }
    if (got) return got;
    if (stats) stats.fallback = (stats.fallback || 0) + 1;    // no fill within the salary left: drawn without the limit
    var f = once(false);
    return f ? f.ids : null;
  }

  // --- 5. the proposer ----------------------------------------------------------------------------------------------
  /* A contest's board. o: {ids (the players' column order), nights (S rows of points per id, full games), started:
     {id: 1}, base: {id: points so far}, left: {id: share of his game left}, lineups: [[ [slot, id] x 8 ] per entry, ours
     included as entered], mine: [entry index], draws: {entry: [[hidden ids], ...]} (the other entries' hidden parts),
     table: {place: payout}}. score(e, ids): {top1, cash, ev} for entry e as these 8 ids, the field holding every other
     entry (e's own entered score taken out), as scripts/dk_lateswap_study.py test2. */
  function board(o) {
    var S = o.nights.length, N = o.lineups.length, col = {}, mineSet = {};
    o.ids.forEach(function (id, j) { col[id] = j; });
    (o.mine || []).forEach(function (e) { mineSet[e] = 1; });
    var NT = o.nights, at = function (s, id) { var j = col[id]; return j == null ? 0 : NT[s][j]; };
    var START = [], F = [];
    for (var s = 0; s < S; s++) { if (!o.probe) START.push(new Float64Array(N)); F.push(new Float64Array(N)); }
    o.lineups.forEach(function (lu, e) {
      var st = lu.filter(function (x) { return o.started[x[1]]; }).map(function (x) { return x[1]; });
      var hid = lu.filter(function (x) { return !o.started[x[1]]; }).map(function (x) { return x[1]; });
      var b = st.reduce(function (t, id) { return t + (o.base[id] || 0); }, 0);
      var opts = mineSet[e] || !(o.draws[e] && o.draws[e].length) ? [hid] : o.draws[e];
      /* the columns and multipliers once per lineup, not per night (2026-12-19, the late-swap speed-up; the same sums in
         the same order) */
      var lf = function (id) { return o.left[id] != null ? o.left[id] : 1; }, sj = st.map(function (id) { return col[id]; }), sm = st.map(lf);
      var oj = opts.map(function (h) { return h.map(function (id) { return col[id]; }); });
      var ob = opts.map(function (h) { return h.map(function (id) { return o.started[id] && !mineSet[e] ? [o.base[id] || 0, lf(id)] : null; }); });
      var cell = function (NS, j) { return j == null ? 0 : NS[j]; };
      for (var s = 0; s < S; s++) {
        var NS = NT[s], v = b, k;
        for (k = 0; k < sj.length; k++) v += cell(NS, sj[k]) * sm[k];
        if (o.hc && mineSet[e]) v -= o.hc;       // the display haircut's board only (restate below); choices use o.hc unset
        if (!o.probe) START[s][e] = v;
        var u = s % opts.length, hj = oj[u], hb = ob[u], hv = 0;
        for (k = 0; k < hj.length; k++) hv += hb[k] ? hb[k][0] + cell(NS, hj[k]) * hb[k][1] : cell(NS, hj[k]);
        F[s][e] = v + hv;
      }
    });
    if (o.probe) return { F: F };      // the cards read the scores alone
    /* a sampled field (o.scale, 2026-12-19, the NBA late-swap speed-up; run's o.sample): each other entry stands for o.scale
       entries, ours for one. An entry's place is then a band (1 + ours above + others above x scale, o.scale places wide),
       and its payout, top 1% and cash are their averages over the band. Without o.scale, as before. */
    var R = o.scale || 0, mineL = Object.keys(mineSet).map(Number), sortedM = null, Nf = N;
    if (R) {
      Nf = mineL.length + (N - mineL.length) * R;
      sortedM = F.map(function (row) { return Float64Array.from(mineL.map(function (e) { return row[e]; })).sort(); });
    }
    var sorted = F.map(function (row) { return R ? Float64Array.from(row.filter(function (v, e) { return !mineSet[e]; })).sort() : Float64Array.from(row).sort(); });   // ascending
    var T1 = Math.max(1, Math.ceil(0.01 * Nf)), places = Object.keys(o.table || {}).map(Number);
    var paid = places.length ? Math.max.apply(null, places) : Math.max(1, Math.floor(0.2 * Nf));
    var CU = [0, 0];       // CU[k]: the payouts of places 1 .. k-1 (the band's average, a sampled field only)
    if (R) for (var k0 = 1; k0 <= paid; k0++) CU.push(CU[k0] + ((o.table && o.table[k0]) || 0));
    var cum = function (p) { var f = Math.floor(p); if (f >= CU.length - 1) return CU[CU.length - 1]; return CU[f] + (p - f) * ((o.table && o.table[f]) || 0); };
    var cnt = function (row, x) { var lo = 0, hi = row.length; while (lo < hi) { var mid = (lo + hi) >> 1; if (row[mid] <= x) lo = mid + 1; else hi = mid; } return row.length - lo; };
    var clamp = function (v) { return v < 0 ? 0 : v > 1 ? 1 : v; };
    function score(e, lineupIds, keep) {   // keep: also each night's payout (the night's P&L range, 2026-11-24)
      var hid = lineupIds.filter(function (id) { return !o.started[id]; }), a = 0, c = 0, pay = 0, pays = keep ? new Float32Array(S) : null;
      var hj = hid.map(function (id) { return col[id]; }), nh = hj.length, k;      // the columns once (the speed-up; the same sums)
      for (var s = 0; s < S; s++) {
        var x = START[s][e], NS = NT[s]; for (k = 0; k < nh; k++) x += hj[k] == null ? 0 : NS[hj[k]];
        if (R) {        // others above (each R entries) and ours above (each one, e itself out)
          var p0 = 1 + cnt(sortedM[s], x) - (F[s][e] > x ? 1 : 0) + cnt(sorted[s], x) * R;
          a += clamp((T1 + 1 - p0) / R); c += clamp((paid + 1 - p0) / R);
          var wR = (cum(p0 + R) - cum(p0)) / R; pay += wR; if (pays) pays[s] = wR;
          continue;
        }
        var row = sorted[s], lo = 0, hi = N;                 // entries scoring at most x
        while (lo < hi) { var mid = (lo + hi) >> 1; if (row[mid] <= x) lo = mid + 1; else hi = mid; }
        var place = 1 + (N - lo) - (F[s][e] > x ? 1 : 0);
        if (place <= T1) a++;
        if (place <= paid) c++;
        var w = (o.table && o.table[place]) || 0; pay += w; if (pays) pays[s] = w;
      }
      return pays ? { top1: a / S, cash: c / S, ev: pay / S, pays: pays } : { top1: a / S, cash: c / S, ev: pay / S };
    }
    return { S: S, N: N, score: score, F: F };
  }
  function canFillPermute(ids, slots, by) {   // can these players fill these slot labels, one each? (every order: NBA's, and the reference)
    if (ids.length !== slots.length) return false;
    var ok = false;
    permute(ids, function (p) { if (!ok && p.every(function (id, i) { return fits(slots[i], by[id] || {}); })) ok = true; });
    return ok;
  }
  /* CBB (2026-12-04, the late-swap build): the same yes / no from a bipartite matching (augmenting paths) instead of
     walking all 8! orders; scripts/dk_ls.js's, which matched the permute proposals on 1,168 of 1,168 entry-breaks, and
     tests/dk_page.js checks it against canFillPermute on the page. NBA keeps canFillPermute. */
  function canFill(ids, slots, by) { return NBA ? canFillPermute(ids, slots, by) : canMatch(ids, slots, by); }
  function canMatch(ids, slots, by) {       // the matching, either sport's slots (NBA: the Position swap cards, 2026-12-27)
    if (ids.length !== slots.length) return false;
    var m = [];
    for (var j = 0; j < slots.length; j++) m.push(-1);
    function tryP(i, seen) {
      for (var j = 0; j < slots.length; j++) {
        if (seen[j] || !fits(slots[j], by[ids[i]] || {})) continue;
        seen[j] = 1;
        if (m[j] < 0 || tryP(m[j], seen)) { m[j] = i; return true; }
      }
      return false;
    }
    for (var i = 0; i < ids.length; i++) if (!tryP(i, {})) return false;
    return true;
  }
  /* The single swaps for a lineup ([[slot, id] x 8]): one unstarted player out, one unstarted player of pool in, the
     salary within the cap and the open slots still fillable (the study's candidates). [{swap: [out, in], ids}] */
  function swaps(lu, started, pool, by, keep) {        // keep {id: 1} (2026-12-22, Jon): a core player is never the one swapped out
    var ids = lu.map(function (x) { return x[1]; }), open = lu.filter(function (x) { return !started[x[1]]; });
    var hid = open.map(function (x) { return x[1]; }), slots = open.map(function (x) { return x[0]; });
    var sal = ids.reduce(function (t, id) { return t + ((by[id] || {}).salary || 0); }, 0), out = [];
    hid.forEach(function (o_) {
      if (keep && keep[o_]) return;
      pool.forEach(function (i_) {
        if (ids.indexOf(i_) >= 0 || started[i_] || sal - by[o_].salary + by[i_].salary > CAP) return;
        var nh = hid.filter(function (x) { return x !== o_; }).concat([i_]);
        if (!canFill(nh, slots, by)) return;
        out.push({ swap: [o_, i_], ids: ids.map(function (x) { return x === o_ ? i_ : x; }) });
      });
    });
    return out;
  }
  /* Entry e's proposal: its score as entered, then the best single swap by expected payout (top-1% breaking ties, as
     the study's EV policy), then while maxSwaps allows, the best further swap on top of it that adds expected payout.
     {cur, steps: [{swap, ids, score}]} (no steps: keep it as entered). */
  /* check (optional, 2026-12-12, the late swap audit): check(ids) -> null (allowed) or why a candidate lineup may not be
     proposed ({kind: "dup" | "expo", ...}); a refused candidate is passed over for the next best, and each step where the
     best candidate was refused (and would have been proposed) is kept in skipped [{swap, ev, why}]. No check: as before. */
  function propose(B, e, lu, started, pool, by, maxSwaps, check, keep) {
    var full = B.score(e, lu.map(function (x) { return x[1]; }), true), cur = { top1: full.top1, cash: full.cash, ev: full.ev }, best = cur, steps = [], L = lu, skipped = [];
    var better = function (sc, t) { return !t || sc.ev > t.score.ev || (sc.ev === t.score.ev && sc.top1 > t.score.top1); };
    for (var k = 0; k < (maxSwaps || 2); k++) {
      var top = null, topAll = null;
      swaps(L, started, pool, by, keep).forEach(function (c) {
        var sc = B.score(e, c.ids), why = check ? check(c.ids) : null;
        if (check && better(sc, topAll)) topAll = { swap: c.swap, score: sc, why: why };
        if (why) return;
        if (better(sc, top)) top = { swap: c.swap, ids: c.ids, score: sc };
      });
      if (topAll && topAll.why && topAll.score.ev > best.ev + 1e-9) skipped.push({ swap: topAll.swap, ev: topAll.score.ev, why: topAll.why });
      if (!top || top.score.ev <= best.ev + 1e-9) break;
      steps.push(top); best = top.score;
      L = L.map(function (x) { return [x[0], x[1] === top.swap[0] ? top.swap[1] : x[1]]; });
    }
    var after = steps.length ? B.score(e, L.map(function (x) { return x[1]; }), true) : full;
    var p = { cur: cur, steps: steps, paysNow: full.pays, paysAfter: after.pays };
    if (check) p.skipped = skipped;
    return p;
  }

  /* The display haircut (2026-12-04, the operator; battle-royale-research analysis/cbb/dk/lateswap_ls2_2026-12-04.md): the
     proposer overstates our own entries (they finished 7.2 points under their simulated mean; stated first-break payout
     2.78x paid, 1.67x with the haircut). Bh is the board with our entries' totals lowered by hc points (LS2's flat
     haircut); p's figures (cur, each step's score, the nights' payouts) are re-scored on it for the same lineups. The
     swaps p holds were chosen on the board without it and are not touched. p.raw keeps the unhaircut figures. */
  function restate(Bh, e, lu, p) {
    var f = Bh.score(e, lu.map(function (x) { return x[1]; }), true);
    p.raw = { cur: p.cur, steps: p.steps.map(function (x) { return x.score; }) };
    p.cur = { top1: f.top1, cash: f.cash, ev: f.ev }; p.paysNow = f.pays;
    p.steps.forEach(function (x) { x.score = Bh.score(e, x.ids); });
    p.paysAfter = p.steps.length ? Bh.score(e, p.steps[p.steps.length - 1].ids, true).pays : f.pays;
    return p;
  }

  // --- 6. the export ------------------------------------------------------------------------------------------------
  /* ids: an entry's 8 ids (SLOTS order); steps: [[out, in], ...]. Each out replaced in place by its in, then the open
     part re-seated (arrangeOpen: the started players where they are, the latest tips in UTIL). null if no legal seating. */
  function applySwaps(ids, steps, by, started) {
    var x = ids.slice();
    (steps || []).forEach(function (sw) { var k = x.indexOf(sw[0]); if (k >= 0) x[k] = sw[1]; });
    return arrangeOpen(x, by, started);
  }
  /* The entries file with edits ({entryId: 8 ids, SLOTS order}): {csv, n, errors}. Rows without an edit, the header,
     the columns after the lineup and the file's other rows go back as read; an edited row keeps a started player's
     cell exactly as DraftKings wrote it and writes "Name (id)" for the rest. Any edited row failing validate (against
     the row as read) refuses the whole file: csv null and errors naming the entry. */
  function exportEntries(parsed, edits, by, started) {
    var errors = [], out = [parsed.header.map(csvCell).join(",")], n = 0, rowsAt = {};
    parsed.rows.forEach(function (r) {
      var next = edits[r.entryId], cells = r.cells.slice();
      if (next) {
        var v = validate(r.ids, next, by, started);
        if (!v.ok) { errors.push("Entry " + r.entryId + ": " + v.errors.join("; ")); return; }
        cells = next.map(function (id, k) { return id === r.ids[k] ? r.cells[k] : (by[id].name + " (" + id + ")"); });
        if (next.some(function (id, k) { return id !== r.ids[k]; })) n++;
      }
      rowsAt[r.entryId] = [r.entryId, r.contestName, r.contestId, r.fee].concat(cells, r.rest || []).map(csvCell).join(",");
    });
    /* no edit may leave two of the entries in one contest the same lineup (2026-12-12, the late swap audit: the proposer
       refuses these, but each entry's field assumption is picked apart); entries already the same as read are let be */
    var seen = {};
    parsed.rows.forEach(function (r) {
      var ids = edits[r.entryId] || r.ids, k = r.contestId + "|" + ids.slice().sort().join(","), o_ = seen[k];
      if (o_ && (edits[r.entryId] || edits[o_])) errors.push("Entry " + r.entryId + ": the same lineup as entry " + o_ + " in contest " + r.contestId);
      else if (!o_) seen[k] = r.entryId;
    });
    if (errors.length) return { csv: null, n: 0, errors: errors };
    // back in the file's own order: the entries where they were, the other rows (instructions, the player list) too
    var all = [];
    parsed.rows.forEach(function (r) { all.push({ at: r.at, line: rowsAt[r.entryId] }); });
    (parsed.extra || []).forEach(function (x) { all.push({ at: x.at, line: x.row.map(csvCell).join(",") }); });
    all.sort(function (a, b) { return a.at - b.at; }).forEach(function (x) { out.push(x.line); });
    return { csv: out.join("\r\n") + "\r\n", n: n, errors: [] };
  }

  // --- 7. run --------------------------------------------------------------------------------------------------------
  /* o: {by: {id: card (name, team, roster, salary, game_start, event, espn, status)}, own: {id: our projected %},
     standings (parseStandings; absent: field, the count of other entries, drawn whole from own), ours: [entries-file rows of this contest], plays: {event: plays}, roster: {event: athletes()}
     (optional: the name fallback for a card without an ESPN id), at (ms: the decision),
     nights: S rows aligned with ids (the full-game simulated points), ids, table: {place: payout}, M, random, maxSwaps,
     chalk: the field's lean to the chalk in its hidden slots, the ownership weights raised to it (1 as projected, 2
     chalk-heavy: small top-heavy contests turn on it, 2026-11-21's winner-take-all flipped between the two), hc (optional,
     2026-12-04: the display haircut in points, restate; the swaps chosen as without it), hold (optional, 2026-12-21: {top1, drop,
     own}, the two holds below: a proposal on a lineup under hold.top1 to reach the top 1%, or lowering its summed ownership by
     more than hold.drop, is dropped and reported as held)}.
     -> {proposals: [{entryId, ids, cur, steps, next}], stats: {entries, field, unmatched, unknownGames, nolive (started
     players with no live score), draws, fallback, hiddenMass}} */
  function run(o) {
    /* no standings (2026-12-04, the late-swap build; LS3 b5, battle-royale-research lateswap_ls3_2026-12-04.md): our
       entries and o.field other entries, every slot hidden, so the whole field is drawn from projected ownership
       (hiddenMass 800, every game in the pool, a started player at his live points) */
    if (!o.standings) {
      var blank = function (id) { return { entryId: id, slots: SLOTS.map(function (s) { return { slot: s, name: null }; }) }; }, fe = (o.ours || []).map(function (r) { return blank(r.entryId); });
      for (var f = 0; f < (o.field || 0); f++) fe.push(blank(""));
      o = Object.assign({}, o, { standings: { entries: fe } });
    }
    var by = o.by, at = o.at, started = function (id) { return !!by[id] && Date.parse(by[id].game_start || "") < at; };
    var live = liveState(by, o.plays || {}, at, o.roster, o.fb), stMap = {}, base = {}, left = {};
    Object.keys(by).forEach(function (id) { if (started(id)) stMap[id] = 1; });
    Object.keys(live.pts).forEach(function (id) { base[id] = live.pts[id] || 0; left[id] = live.left[id]; });
    var rows = Object.keys(by).map(function (id) { return Object.assign({ id: id }, by[id]); });
    var names = [], seen = {};
    o.standings.entries.forEach(function (e) { e.slots.forEach(function (x) { if (x.name && !seen[x.name]) { seen[x.name] = 1; names.push(x.name); } }); });
    var mt = matchNames(names, rows), oursById = {};
    (o.ours || []).forEach(function (r) { oursById[r.entryId] = r; });
    var lineups = [], mine = [], open = [], lefts = [], unmatched = 0, rowOf = {};
    o.standings.entries.forEach(function (e) {
      var our = oursById[e.entryId];
      if (our) { rowOf[lineups.length] = our; mine.push(lineups.length); lineups.push(our.ids.map(function (id, k) { return [SLOTS[k], id]; })); open.push(null); lefts.push(null); return; }
      if (e.slots.some(function (x) { return x.name && !mt.ids[x.name]; })) { unmatched++; return; }
      var lu = e.slots.map(function (x) { return [x.slot, x.name ? mt.ids[x.name] : null]; });
      lineups.push(lu);
      open.push(e.slots.filter(function (x) { return !x.name; }).map(function (x) { return x.slot; }));
      lefts.push(CAP - lu.reduce(function (t, x) { return t + (x[1] ? by[x[1]].salary || 0 : 0); }, 0));
    });
    /* the field sampled (2026-12-19, the hub, the NBA late-swap speed-up): with more than o.sample other entries, o.sample of
       them (drawn with o.random, before the field's draws) stand in for the rest on the board (its o.scale: each counts for
       others / o.sample entries); ours are all kept. With o.sample or fewer others (or no o.sample), nothing changes. */
    var others = lineups.length - mine.length, scale = 0;
    if (o.sample && others > o.sample) {
      var oi = [], keepE = {};
      lineups.forEach(function (lu, e) { if (open[e] !== null) oi.push(e); else keepE[e] = 1; });
      for (var a = 0; a < o.sample; a++) { var b = a + Math.floor(o.random() * (oi.length - a)), t = oi[a]; oi[a] = oi[b]; oi[b] = t; keepE[oi[a]] = 1; }
      var L2 = [], O2 = [], F2 = [], M2 = [], R2 = {};
      lineups.forEach(function (lu, e) { if (!keepE[e]) return; if (open[e] === null) { R2[L2.length] = rowOf[e]; M2.push(L2.length); } L2.push(lu); O2.push(open[e]); F2.push(lefts[e]); });
      lineups = L2; open = O2; lefts = F2; mine = M2; rowOf = R2; scale = others / o.sample;
    }
    /* the cards' big fields (o.strata {over, top, rest}; 2026-12-27, NBA: one 47,563-entry contest needed over 2 GB): past `over` other entries, the
       `top` with the most points so far + projected still to come (a hidden slot: his salary left x 0.005) all stay, each for itself, and `rest` drawn
       from the others, evenly down that order, stand for them. wt: each kept entry's weight. Under `over` (every college contest): nothing changes. */
    var wt = null;
    if (o.strata && others > o.strata.over) {
      var pot = lineups.map(function (lu, e) { return lu.reduce(function (t, x) { return t + (x[1] ? started(x[1]) ? (base[x[1]] || 0) + ((o.proj || {})[x[1]] || 0) * (left[x[1]] == null ? 1 : left[x[1]]) : (o.proj || {})[x[1]] || 0 : 0); }, 0) + (open[e] && open[e].length ? lefts[e] * 0.005 : 0); });
      var od = lineups.map(function (_, e) { return e; }).filter(function (e) { return open[e] !== null; }).sort(function (a, b) { return pot[b] - pot[a] || a - b; }), low = od.slice(o.strata.top), kp = {}, rw = low.length / o.strata.rest;
      od.slice(0, o.strata.top).forEach(function (e) { kp[e] = 1; }); for (var q = 0; q < o.strata.rest; q++) kp[low[Math.floor((q + 0.5) * rw)]] = rw;
      var L3 = [], O3 = [], F3 = [], M3 = [], R3 = {}; wt = [];
      lineups.forEach(function (lu, e) { var we = open[e] === null ? 1 : kp[e]; if (!we) return; if (open[e] === null) { R3[L3.length] = rowOf[e]; M3.push(L3.length); } L3.push(lu); O3.push(open[e]); F3.push(lefts[e]); wt.push(we); });
      lineups = L3; open = O3; lefts = F3; mine = M3; rowOf = R3;
    }
    /* the standings file is the field's ownership only (2026-11-23, the owner): the live score is the button's moment.
       A field entry's hidden slots are drawn from the games the file hasn't revealed (no revealed player in them), so a
       game that tipped after the download is still in the draw, at its live points; ours swap only among the players
       not started at the moment (DraftKings' rule). */
    var revGames = {}; Object.keys(mt.ids).forEach(function (nm) { var r = by[mt.ids[nm]]; if (r) revGames[r.event || r.game] = 1; });
    var hidden = rows.filter(function (r) { return !started(r.id) && r.status !== "Out"; }), mass = hiddenMass(o.standings.entries);
    var fieldPool = rows.filter(function (r) { return !revGames[r.event || r.game] && r.status !== "Out"; });
    var w = hiddenOwn(o.own || {}, fieldPool.map(function (r) { return r.id; }), mass), stats = { draws: 0, fallback: 0 }, draws = {};
    if (o.chalk && o.chalk !== 1) Object.keys(w).forEach(function (id) { w[id] = Math.pow(w[id], o.chalk); });
    lineups.forEach(function (lu, e) {
      if (open[e] === null || !open[e].length) return;
      var d = [];
      for (var m = 0; m < (o.M || 6); m++) { var x = fieldDraw(o.random, open[e], lefts[e], fieldPool, w, stats); if (x) d.push(x); }
      draws[e] = d;
    });
    var bo = { ids: o.ids, nights: o.nights, started: stMap, base: base, left: left, lineups: lineups, mine: mine, draws: draws, table: o.table, scale: scale, probe: o.probe };
    var B = board(bo), Bh = o.hc ? board(Object.assign({ hc: o.hc }, bo)) : null;     // Bh: the display haircut's (restate)
    /* o.ban {id: 1} (2026-12-23, a live miss: Jon's fades Prey, Tenette and Tadjo were proposed in): a banned player is never the
       one brought in. The pool was every unstarted player not Out; nothing read the page's fades. o.evalOnly
       {entryId: ids} (the Position swap's verdict): no search, each named entry's score as entered and as the ids given, on this
       run's board (its chalk, its nights). Neither set: as before. */
    var pool = hidden.filter(function (r) { return !(o.ban && o.ban[r.id]); }).map(function (r) { return r.id; });
    if (o.probe) return { F: B.F, nights: o.nights, lineups: lineups, draws: draws, mine: mine, rowOf: rowOf, started: stMap, base: base, left: left, pool: pool, unmatched: unmatched, unknown: live.unknown, wt: wt, others: others };      // the cards' boards (cards, below)
    if (o.evalOnly) {
      var evs = {};
      mine.forEach(function (e) { var r0 = rowOf[e], to = o.evalOnly[r0.entryId]; if (!to) return; var a0 = B.score(e, r0.ids), b0 = B.score(e, to); evs[r0.entryId] = { cur: a0, after: b0 }; });
      return { evals: evs, stats: { field: lineups.length, draws: stats.draws } };
    }
    /* no two of our entries in the contest the same lineup (2026-12-12, Jon via the hub, the late swap audit): the entries are
       proposed in turn, each against the others' lineups as already proposed (the later ones as entered), and a swap making
       it the same player set as one of them is passed over for its next best (p.skipped). An entry kept as entered is never
       refused. o.check (optional, the page's): check(entryId, ids, entered ids) -> null or why not (the type's exposure cap);
       o.commit(entryId, entered ids, proposed ids) after each entry's proposal. */
    var setKey = function (ids) { return ids.slice().sort().join(","); }, now_ = {};
    mine.forEach(function (e) { now_[e] = rowOf[e].ids; });
    var proposals = mine.map(function (e) {
      var r = rowOf[e], taken = {};
      mine.forEach(function (j) { if (j !== e) taken[setKey(now_[j])] = rowOf[j].entryId; });
      var check = function (ids) {
        var w = taken[setKey(ids)];
        if (w != null) return { kind: "dup", with: w };
        /* hold.give (2026-12-23, the Position swap; the 16-slate replay: the swaps giving up 5+ projected points lost): a lineup
           whose projection (hold.proj) would fall by hold.give or more from the lineup as entered is never proposed */
        if (o.hold && o.hold.give != null && o.hold.proj) { var GP = o.hold.proj, gs = function (x) { return x.reduce(function (t, id) { return t + (GP[id] || 0); }, 0); };
          if (gs(r.ids) - gs(ids) >= o.hold.give - 1e-9) return { kind: "give" }; }
        return o.check ? o.check(r.entryId, ids, r.ids) : null;
      };
      /* the time budget (o.deadline, ms; 2026-12-19, the hub): an entry reached after it is kept as entered, scored, unsearched */
      var late = !!o.deadline && Date.now() > o.deadline, f0 = late ? B.score(e, lineups[e].map(function (x) { return x[1]; }), true) : null;
      var p = late ? { cur: { top1: f0.top1, cash: f0.cash, ev: f0.ev }, steps: [], paysNow: f0.pays, paysAfter: f0.pays } : propose(B, e, lineups[e], stMap, pool, by, o.maxSwaps || 2, check, o.hold && o.hold.keep);
      if (Bh) restate(Bh, e, lineups[e], p);
      /* the two holds (2026-12-21, Jon; o.hold {top1, drop, own}, the page's, college): a lineup with almost no shot at the top
         is left alone (its stated top-1% chance as entered, p.cur.top1, under hold.top1), and so is a swap that would lower the
         lineup's summed projected ownership (hold.own, the page's ownership before any type gamma) by more than hold.drop of
         what it had as entered. The whole proposal is dropped (the entry kept as entered, nothing claimed from the exposure
         cap); q.held keeps why and the swaps it would have made. No o.hold: as before. On the 15 logged slates (742 swaps):
         top 10% 10.8% as played -> 11.9%, better on 6 slates, worse on none; 15% to 25% gives the same result. */
      var held = null, gained = null;
      if (o.hold && p.steps.length) {
        var HO = o.hold.own || o.own || {}, sumOwn = function (ids) { return ids.reduce(function (t, id) { return t + (HO[id] || 0); }, 0); };
        var ob = sumOwn(r.ids), oa = sumOwn(p.steps[p.steps.length - 1].ids), rel = ob > 0 ? (oa - ob) / ob : 0;
        if (o.hold.top1 != null && p.cur.top1 < o.hold.top1) held = { kind: "dead", top1: p.cur.top1 };
        else if (o.hold.keep && p.steps.some(function (x) { return o.hold.keep[x.swap[0]]; })) held = { kind: "core", ids: p.steps.map(function (x) { return x.swap[0]; }).filter(function (id) { return o.hold.keep[id]; }) };      // a core player (2026-12-22, Jon): never swapped out
        else if (o.hold.drop != null && rel < -o.hold.drop) held = { kind: "drop", drop: rel };
        /* the projection exception (2026-12-22, Jon, a late-news night: "it should swap more lineups even if no shot at top if it can find a
           really meaningful projection difference"): a lineup held as dead is searched again for swaps that raise its projection
           (hold.proj {id: points}) by hold.gain or more over the lineup as entered; the best of those by expected payout is made
           (q.gain), still under the ownership-drop hold. No hold.gain: as before. */
        if (held && held.kind === "dead" && o.hold.gain != null && o.hold.proj && !late) {
          var PJ = o.hold.proj, sumP = function (ids) { return ids.reduce(function (t, id) { return t + (PJ[id] || 0); }, 0); }, p0 = sumP(r.ids);
          var check2 = function (ids) { var w = check(ids); return w || (sumP(ids) - p0 < o.hold.gain ? { kind: "gain" } : null); };
          var p2 = propose(B, e, lineups[e], stMap, pool, by, o.maxSwaps || 2, check2, o.hold.keep);
          if (p2.steps.length) {
            if (Bh) restate(Bh, e, lineups[e], p2);
            var oa2 = sumOwn(p2.steps[p2.steps.length - 1].ids), rel2 = ob > 0 ? (oa2 - ob) / ob : 0;
            if (!(o.hold.drop != null && rel2 < -o.hold.drop)) { gained = Math.round(100 * (sumP(p2.steps[p2.steps.length - 1].ids) - p0)) / 100; p2.skipped = []; p = p2; held = null; }
          }
        }
        if (held) {
          held.steps = p.steps.map(function (x) { return x.swap; }); held.ev = p.steps[p.steps.length - 1].score.ev; held.own = [ob, oa];
          p.steps = []; p.paysAfter = p.paysNow; if (p.raw) p.raw.steps = [];
        }
      }
      var next = p.steps.length ? applySwaps(r.ids, p.steps.map(function (x) { return x.swap; }), by, started) : r.ids.slice();
      now_[e] = p.steps.length ? p.steps[p.steps.length - 1].ids : r.ids;
      if (o.commit) o.commit(r.entryId, r.ids, now_[e]);
      var now = r.ids.reduce(function (t, id) { return t + (stMap[id] ? base[id] || 0 : 0); }, 0);
      var q = { entryId: r.entryId, ids: r.ids, cur: p.cur, steps: p.steps, next: next, now: Math.round(now * 100) / 100, paysNow: p.paysNow, paysAfter: p.paysAfter };
      if (p.raw) q.raw = p.raw;
      if (p.skipped && p.skipped.length) q.skipped = p.skipped;
      if (late) q.late = true;
      if (held) q.held = held;
      if (gained != null) q.gain = gained;
      if (o.onEntry) o.onEntry();
      return q;
    });
    return { proposals: proposals, stats: { entries: o.standings.entries.length, field: lineups.length, unmatched: unmatched, unknownGames: live.unknown, fptsGames: live.fpts, nolive: live.nolive,
             draws: stats.draws, fallback: stats.fallback, hiddenMass: mass, chalk: o.chalk || 1, sampled: scale ? lineups.length - mine.length : 0, others: others,
             tippedSince: Object.keys(fieldPool.reduce(function (g, r) { if (started(r.id)) g[r.event || r.game] = 1; return g; }, {})).length } };
  }

  // --- 8. the News swap (2026-12-23, Jon: "adjust lineups for late news ... hold strong to our build structure") --------
  /* No simulation: raw projection only, and only where something changed. o: {by, ours: [{entryId, contestId, ids}], at (ms),
     proj {id: points}, changed {id: +1 | -1 | 0} (since the baseline his projection rose, fell (or he is Out now), or only his tag moved), keep {id: 1} (cores and pieces:
     never swapped out, and free of the cap), ban {id: 1} (fades: never in), cap (0.40: an untagged player may not pass this share
     of the entries through a swap), min (4: an entry's news swaps are made only if together they add this much projection),
     bring [{id, share}] (tagged core / piece after the baseline: brought in until he holds the share, the cheapest lineups
     first), drop {id: 1} (faded after the baseline: out of every lineup with a legal replacement, the best by projection),
     maxSwaps (2 an entry unless given; the page passes 4), free, step, nodes (see (C) below)}. Only players whose games have not started move; the salary, the slots and no two of a contest's
     entries the same lineup as run()'s. together (2026-12-30, Jon: "I shouldn't break up my lineups across contests with news swaps"): the same lineup in
     several contests is one: every copy takes the same swaps or none does, each count moving by all its copies (never past the cap; a tag's share can be
     passed by a copy or two; a player who must go leaves copy by copy when no swap has room for all). -> {proposals: [{entryId, ids, steps: [{swap, ids, kind: fade | stand | news, gain}],
     next, gain}], stats: {n, short: [{id, target, got}], stuck: [{entryId, id}], kinds: {fade, stand, news}}} */
  function news(o) {
    var by = o.by, at = o.at, started = function (id) { return !!by[id] && Date.parse(by[id].game_start || "") < at; };
    var PJ = o.proj || {}, pj = function (id) { return PJ[id] || 0; }, keep = o.keep || {}, ban = o.ban || {}, changed = o.changed || {}, drop = o.drop || {};
    var ours = o.ours || [], N = ours.length, maxS = o.maxSwaps || 2, min = o.min == null ? 4 : o.min;
    var stMap = {}; Object.keys(by).forEach(function (id) { if (started(id)) stMap[id] = 1; });
    var pool = Object.keys(by).filter(function (id) { return !stMap[id] && by[id].status !== "Out" && !ban[id] && pj(id) > 0; });
    var cnt = {}, capLim = o.cap == null ? Infinity : Math.floor(o.cap * N + 1e-9);
    ours.forEach(function (r) { r.ids.forEach(function (id) { cnt[id] = (cnt[id] || 0) + 1; }); });
    /* NBA leans (2026-12-23): o.capOf {id: share} a player's own ceiling (an F lean: never past it through a swap), o.floorOf
       {id: share} a floor a swap may not take him under (a C lean), o.trim [{id, share}] a lean-out made after the baseline:
       out of lineups until he is at his ceiling, o.dropKind {id: "out"} the label of a drop (an Out player still held). */
    var capOf = o.capOf || {}, floorOf = o.floorOf || {}, dropKind = o.dropKind || {};
    var limOf = function (id) { return capOf[id] == null ? capLim : Math.min(capLim, Math.floor(capOf[id] * N + 1e-9)); };
    var canAdd = function (id, w) { return (!!keep[id] && capOf[id] == null) || (cnt[id] || 0) + (w || 1) <= limOf(id); };      // a core is free of the cap; a piece (kept, with a ceiling of his own) is not
    var canOut = function (id, w) { return floorOf[id] == null || (cnt[id] || 0) - (w || 1) >= Math.ceil(floorOf[id] * N - 1e-9); };
    var key = function (cid, ids) { return cid + "|" + ids.slice().sort().join(","); }, taken = {};
    var E = [], GR = {}, seenK = {};
    ours.forEach(function (r) { taken[key(r.contestId, r.ids)] = r.entryId;
      /* a copy: the same players with the started ones in the same slots, in another contest */
      var k = r.ids.slice().sort().join(",") + "|" + r.ids.map(function (id, j) { return stMap[id] ? SLOTS[j] + id : ""; }).sort().join(","), n = seenK[r.contestId + "|" + k] = (seenK[r.contestId + "|" + k] || 0) + 1, g = o.together ? GR[k + "|" + n] : null;
      if (g) { g.mem.push(r); g.w++; return; }
      var x = { r: r, mem: [r], w: 1, ids: r.ids.slice(), steps: [] }; E.push(x); if (o.together) GR[k + "|" + n] = x; });
    var lu = function (ids) { return ids.map(function (id, k) { return [SLOTS[k], id]; }); };
    var dupOf = function (x, ids) { return x.mem.some(function (r) { var w = taken[key(r.contestId, ids)]; return w != null && w !== r.entryId; }); };
    var untake = function (x) { x.mem.forEach(function (r) { delete taken[key(r.contestId, x.ids)]; }); }, take = function (x) { x.mem.forEach(function (r) { taken[key(r.contestId, x.ids)] = r.entryId; }); };
    var commit = function (x, c, kind, gain) {
      untake(x);
      cnt[c.swap[0]] -= x.w; cnt[c.swap[1]] = (cnt[c.swap[1]] || 0) + x.w;
      x.ids = c.ids; x.steps.push({ swap: c.swap, ids: c.ids, kind: kind, gain: Math.round(100 * gain) / 100 });
      take(x);
    };
    var only = function (ids, id) { var k = {}; ids.forEach(function (i) { if (i !== id) k[i] = 1; }); return k; };     // swaps()'s keep: every player but id stays
    var stuck = [], short = [], kinds = { fade: 0, stand: 0, news: 0, up: 0, room: 0, out: 0, trim: 0 };
    // (A) a player faded after the baseline (or Out and still held): he goes out in (C) below, with the entry's other swaps chosen around him
    // (A2) a lean-out made after the baseline: out of lineups, the best replacements first, until he is at his ceiling
    (o.trim || []).forEach(function (t) {
      var P = t.id, lim = Math.floor(t.share * N + 1e-9);
      if ((cnt[P] || 0) <= lim || stMap[P]) return;
      var opts = [];
      E.forEach(function (x) {
        if (x.ids.indexOf(P) < 0 || x.steps.length >= maxS) return;
        var best = null;
        swaps(lu(x.ids), stMap, pool, by, only(x.ids, P)).forEach(function (c) { if (!canAdd(c.swap[1], x.w) || dupOf(x, c.ids)) return; if (!best || pj(c.swap[1]) > pj(best.swap[1])) best = c; });
        if (best) opts.push({ x: x, c: best, g: pj(best.swap[1]) - pj(P) });
      });
      opts.sort(function (a, b2) { return b2.g - a.g; });
      for (var i = 0; i < opts.length && (cnt[P] || 0) > lim; i++) { var q = opts[i]; if (dupOf(q.x, q.c.ids) || !canAdd(q.c.swap[1], q.x.w)) continue; commit(q.x, q.c, "trim", q.g); kinds.trim += q.x.w; }
      if ((cnt[P] || 0) > lim) short.push({ id: P, target: lim, got: cnt[P] || 0, trim: 1 });
    });
    // (B) a player tagged core / piece after the baseline: in until he holds his share, where it costs the least projection
    (o.bring || []).forEach(function (b) {
      var P = b.id, target = Math.ceil(b.share * N - 1e-9), need = target - (cnt[P] || 0);
      if (need <= 0) return;
      if (!by[P] || stMap[P] || by[P].status === "Out") { short.push({ id: P, target: target, got: cnt[P] || 0 }); return; }
      var opts = [];
      E.forEach(function (x) {
        if (x.ids.indexOf(P) >= 0 || x.steps.length >= maxS) return;
        var best = null;
        /* a player whose own number rose since the baseline is the last to make room (up: the news is for him too) */
        swaps(lu(x.ids), stMap, [P], by, keep).forEach(function (c) { if (dupOf(x, c.ids) || !canOut(c.swap[0], x.w)) return; var cost = pj(c.swap[0]) - pj(P), up = changed[c.swap[0]] > 0 ? 1 : 0; if (!best || up < best.up || (up === best.up && cost < best.cost)) best = { c: c, cost: cost, up: up }; });
        if (best) opts.push({ x: x, c: best.c, cost: best.cost, up: best.up });
      });
      opts.sort(function (a, b2) { return a.up - b2.up || a.cost - b2.cost; });
      for (var i = 0; i < opts.length && need > 0; i++) { var q = opts[i]; if (dupOf(q.x, q.c.ids) || !canOut(q.c.swap[0], q.x.w) || (q.x.w > need && capOf[P] != null && !canAdd(P, q.x.w))) continue; commit(q.x, q.c, "stand", -q.cost); kinds.stand += q.x.w; need -= q.x.w; }
      if (need > 0) short.push({ id: P, target: target, got: cnt[P] || 0 });
    });
    /* (C) the news, up to maxSwaps players an entry (2026-12-24, Jon: "drop in a Minessale and also upgrade a top end player or two";
       four on the News swap, the Position swap stays at two). The best SET of swaps for the lineup by raw projection, found
       exactly (every set of 1..R movable players out, the best players in for them by branch and bound; o.nodes bounds the
       search, 400,000 an entry: stats.capped counts entries that hit it). An entry is touched only when it is ANCHORED: a swap
       of the set takes out a player whose number fell (or a faded / Out one, who MUST go) or brings in one whose number rose,
       or the entry already took a stand / trim above. o.free (true, Jon's choice): in an anchored entry the other swaps may be
       any upgrade. o.free false: they must use salary the news freed (salary-up swaps the lineup could not afford before) or
       supply salary the news needs (salary-down swaps, when the news alone does not fit the cap). o.step (1): every swap past
       the first must add this much to be worth making (the set maximises gain - step x (swaps - 1)). The entry's total gain
       this run (its stand included) must reach o.min, except that a faded / Out player is replaced whatever it adds. The
       tags, the cap, the floors, the slots, the salary and no-duplicate rules as before. Entries are settled largest gain
       first (those with a player who must go before the rest; ties by entry id), each re-searched against the counts as
       they then stand, so the cap does not fall on whoever comes last in the file. Each swap is {kind: news (the anchor) |
       up (an upgrade alongside) | room (a cheaper player in so the set fits the cap: its own gain is below 0) | fade / out};
       pairs are read a faller with a riser first, then highest salary out to highest salary in. */
    var free = o.free !== false, stepPen = o.step == null ? 1 : o.step, nodeMax = o.nodes || 400000, capped = 0;
    var salOf = function (id) { return (by[id] || {}).salary || 0; }, sig = function (id) { return String(by[id].roster || by[id].position || ""); };
    var bySal = function (p, q) { return salOf(q) - salOf(p) || (p < q ? -1 : 1); };
    var fellOut = function (id) { return !!drop[id] || changed[id] < 0; }, roseIn = function (id) { return changed[id] > 0; };
    /* the pairs as a person would read them: a player who fell (or must go) with a riser first, then the rest, highest salary out to highest salary in */
    var pairUp = function (outs, ins) {
      var A = outs.filter(fellOut).sort(bySal), Rz = ins.filter(roseIn).sort(bySal), n = Math.min(A.length, Rz.length), prs = [];
      for (var i = 0; i < n; i++) prs.push([A[i], Rz[i]]);
      var used = {}; prs.forEach(function (pr) { used[pr[0]] = used[pr[1]] = 1; });
      var ro = outs.filter(function (id) { return !used[id]; }).sort(bySal), ri = ins.filter(function (id) { return !used[id]; }).sort(bySal);
      ro.forEach(function (id, i2) { prs.push([id, ri[i2]]); });
      return prs;
    };
    var isAnchor = function (pr) { return fellOut(pr[0]) || roseIn(pr[1]); };
    var bestSet = function (x, newsOnly) {       // newsOnly: every swap of the set has a changed player in or out (what makes an entry "hold news")
      var R = maxS - x.steps.length; if (R <= 0) return null;
      var ids = x.ids, came = {}; x.steps.forEach(function (st) { came[st.swap[1]] = 1; });
      var openK = [], hid = []; ids.forEach(function (id, k) { if (!stMap[id]) { openK.push(k); hid.push(id); } });
      var slots = openK.map(function (k) { return SLOTS[k]; });
      var forced = hid.filter(function (id) { return drop[id]; });
      var mov = hid.filter(function (id) { return drop[id] || (!keep[id] && !came[id] && canOut(id, x.w)); });
      if (!mov.length || forced.length > R) return forced.length ? { stuck: forced } : null;
      var sal = ids.reduce(function (t, id) { return t + salOf(id); }, 0), inL = {}; ids.forEach(function (id) { inL[id] = 1; });
      var sal0 = x.r.ids.reduce(function (t, id) { return t + salOf(id); }, 0), g0 = x.steps.reduce(function (t, st) { return t + st.gain; }, 0);
      var cand = pool.filter(function (id) { return !inL[id] && canAdd(id, x.w); });
      /* dominance: a player with R or more others of his own roster slots that project at least as well for no more salary can never be needed (a riser stays: he may be the anchor) */
      var bySig = {}; cand.forEach(function (id) { (bySig[sig(id)] = bySig[sig(id)] || []).push(id); });
      cand = cand.filter(function (id) { if (changed[id] > 0) return true; var n = 0, L = bySig[sig(id)];
        for (var i = 0; i < L.length && n < R; i++) { var q = L[i]; if (q !== id && salOf(q) <= salOf(id) && (pj(q) > pj(id) || (pj(q) === pj(id) && (salOf(q) < salOf(id) || q < id)))) n++; }
        return n < R; });
      cand.sort(function (p, q) { return pj(q) - pj(p) || salOf(p) - salOf(q) || (p < q ? -1 : 1); });
      var nC = cand.length, anch0 = x.steps.length > 0, best = null, nodes = 0, hit = false, done = false, pen0 = anch0 ? stepPen : 0;
      if (newsOnly && !cand.some(roseIn) && !mov.some(fellOut)) return null;
      /* the bound: dp[i][j][w] = the most projection j of the candidates from the i-th on can add within w x $100 of salary
         (slots and the other rules aside), so a branch is dropped the moment even that cannot beat the set in hand */
      var cs = cand.map(function (id) { return Math.ceil(salOf(id) / 100); }), cp = cand.map(pj), cr = cand.map(function (id) { return roseIn(id) ? 1 : 0; });
      var Wm = Math.max(0, Math.floor((CAP - sal + mov.map(salOf).sort(function (p, q) { return q - p; }).slice(0, R).reduce(function (t, v) { return t + v; }, 0)) / 100)), W1 = Wm + 1, J1 = R + 1;
      var dp = new Float64Array((nC + 1) * J1 * W1), NEG = -1e9, at3 = function (i, j, w) { return (i * J1 + j) * W1 + w; };
      for (var j0 = 1; j0 <= R; j0++) for (var w0 = 0; w0 <= Wm; w0++) dp[at3(nC, j0, w0)] = NEG;
      for (var i0 = nC - 1; i0 >= 0; i0--) for (var j1 = 0; j1 <= R; j1++) for (var w1 = 0; w1 <= Wm; w1++) {
        var v = dp[at3(i0 + 1, j1, w1)];
        if (j1 > 0 && w1 >= cs[i0]) { var t2 = dp[at3(i0 + 1, j1 - 1, w1 - cs[i0])] + cp[i0]; if (t2 > v) v = t2; }
        dp[at3(i0, j1, w1)] = v;
      }
      var rsuf = new Array(nC + 1); rsuf[nC] = 0; for (var i1 = nC - 1; i1 >= 0; i1--) rsuf[i1] = rsuf[i1 + 1] + cr[i1];
      var leaf = function (S, I, outSum, inSum) {
        var k = S.length, gain = inSum - outSum, obj = newsOnly ? gain : gain - stepPen * (k - 1) - pen0;
        if (best && obj <= best.obj + 1e-9) return;
        if (!forced.length && (gain <= 1e-9 || obj <= 1e-9)) return;
        var nh = hid.filter(function (id) { return S.indexOf(id) < 0; }).concat(I);
        if (!canFill(nh, slots, by)) return;
        var nx = ids.slice(), prs = pairUp(S, I); prs.forEach(function (pr) { nx[nx.indexOf(pr[0])] = pr[1]; });
        if (dupOf(x, nx)) return;
        var anc = prs.filter(isAnchor);
        if (!anc.length && !anch0) return;
        if (!newsOnly && !free && anc.length < prs.length) {
          var dA = sal - sal0 + anc.reduce(function (t, pr) { return t + salOf(pr[1]) - salOf(pr[0]); }, 0), slack0 = CAP - sal0;
          var comp = prs.filter(function (pr) { return !isAnchor(pr); }), dC = comp.reduce(function (t, pr) { return t + salOf(pr[1]) - salOf(pr[0]); }, 0);
          var uses = dA < 0 && comp.every(function (pr) { return salOf(pr[1]) > salOf(pr[0]); }) && dC > slack0;
          var gives = dA > slack0 && comp.every(function (pr) { return salOf(pr[1]) < salOf(pr[0]); });
          if (!uses && !gives) return;
        }
        best = { obj: obj, gain: gain, pairs: prs, ids: nx };
        if (newsOnly && gain >= min - 1e-9) done = true;       // the question was only whether the entry holds news
      };
      var subsets = function (k, cb) { var n = mov.length, pick = [];
        (function rec(i) { if (pick.length === k) { cb(pick.slice()); return; } for (var j = i; j < n; j++) { pick.push(mov[j]); rec(j + 1); pick.pop(); } })(0); };
      for (var k = Math.max(1, forced.length); k <= Math.min(R, mov.length, nC) && !hit && !done; k++) {
        subsets(k, function (S) {
          if (hit || done) return;
          for (var f = 0; f < forced.length; f++) if (S.indexOf(forced[f]) < 0) return;
          var outSum = S.reduce(function (t, id) { return t + pj(id); }, 0), Bw = Math.floor((CAP - sal + S.reduce(function (t, id) { return t + salOf(id); }, 0)) / 100), pen = newsOnly ? 0 : stepPen * (k - 1) + pen0;
          if (Bw < 0) return; if (Bw > Wm) Bw = Wm;
          var nFell = S.filter(fellOut).length, reqR = newsOnly ? k - nFell : (anch0 || nFell ? 0 : 1);
          if (reqR > rsuf[0]) return;
          var floorObj = function () { return best ? best.obj : forced.length ? -Infinity : 0; };
          if (dp[at3(0, k, Bw)] - outSum - pen <= floorObj() + 1e-9) return;
          (function dfs(i, I, inSum, wLeft, rGot) {
            if (hit || done) return;
            var need = k - I.length;
            if (!need) { leaf(S, I, outSum, inSum); return; }
            for (var j = i; j <= nC - need; j++) {
              if (++nodes > nodeMax) { hit = true; return; }
              if (inSum + dp[at3(j, need, wLeft)] - outSum - pen <= floorObj() + 1e-9) return;      // nothing from here on can beat the set in hand
              if (reqR - rGot > rsuf[j]) return;
              if (cs[j] > wLeft) continue;
              if (reqR - rGot >= need && !cr[j]) continue;                                           // every pick left must be a riser
              I.push(cand[j]); dfs(j + 1, I, inSum + cp[j], wLeft - cs[j], rGot + cr[j]); I.pop();
              if (hit || done) return;
            }
          })(0, [], 0, Bw, 0);
        });
      }
      if (hit) capped++;
      if (!best) return forced.length ? { stuck: forced } : null;
      best.forced = forced.length; return best;
    };
    var commitSet = function (x, b) {
      untake(x);
      var cur = x.ids.slice();
      b.pairs.forEach(function (pr) {
        var g = pj(pr[1]) - pj(pr[0]), kind = drop[pr[0]] ? (dropKind[pr[0]] || "fade") : isAnchor(pr) ? "news" : g < 0 ? "room" : "up";
        cnt[pr[0]] -= x.w; cnt[pr[1]] = (cnt[pr[1]] || 0) + x.w; cur = cur.map(function (id) { return id === pr[0] ? pr[1] : id; });
        x.steps.push({ swap: pr, ids: cur.slice(), kind: kind, gain: Math.round(100 * g) / 100 }); kinds[kind] = (kinds[kind] || 0) + x.w;
      });
      x.ids = cur; take(x);
    };
    /* an entry holds news when it already took a stand / trim, holds a player who must go, or its best news-only set adds o.min */
    var pick = function (x) {
      var hasForced = x.ids.some(function (id) { return drop[id] && !stMap[id]; });
      if (!x.steps.length && !hasForced) { var q = bestSet(x, true); if (!q || q.stuck || q.gain < min - 1e-9) return null; }
      return bestSet(x, false);
    };
    var first = E.map(function (x) { var b = pick(x); return { x: x, f: b && (b.forced || b.stuck) ? 1 : 0, obj: b && b.obj != null ? b.obj : -Infinity, any: !!b }; }).filter(function (q) { return q.any; });
    first.sort(function (p, q) { return q.f - p.f || q.obj - p.obj || (String(p.x.r.entryId) < String(q.x.r.entryId) ? -1 : 1); });
    first.forEach(function (q) {
      var b = pick(q.x); if (!b) return;
      if (!b.stuck) { commitSet(q.x, b); return; }
      /* a player who must go and no swap has room for every copy: getting him out comes first, so the copies go one by one */
      (q.x.w > 1 ? q.x.mem.map(function (r) { var y = { r: r, mem: [r], w: 1, ids: q.x.ids.slice(), steps: q.x.steps.slice() }; E.push(y); return y; }) : [q.x]).forEach(function (y) {
        var c = y === q.x ? b : pick(y); if (c && !c.stuck) { commitSet(y, c); return; }
        ((c && c.stuck) || []).forEach(function (d) { stuck.push({ entryId: y.r.entryId, id: d, kind: dropKind[d] || "fade" }); });
      });
    });
    var ofE = {}; E.forEach(function (x) { x.mem.forEach(function (r) { ofE[r.entryId] = x; }); });
    var proposals = ours.map(function (r) {
      var x = ofE[r.entryId], next = x.steps.length ? applySwaps(r.ids, x.steps.map(function (s) { return s.swap; }), by, started) : r.ids.slice();
      var g = x.steps.reduce(function (t, s) { return t + s.gain; }, 0);
      return { entryId: r.entryId, ids: r.ids, steps: x.steps, next: next, gain: Math.round(100 * g) / 100 };
    });
    return { proposals: proposals, stats: { n: N, short: short, stuck: stuck, kinds: kinds, capLim: capLim, capped: capped } };
  }

  /* POSITION SWAP CARDS (2026-12-26, Jon: "lean on the sims (which we trust more later) to help show us the way"; one contest).
     Two boards on separate nights and field draws: the search reads the first (o.nights, o.random), every number shown comes
     from the second (o.nights2, o.random2), so a swap is not judged on the nights that picked it. Ours are marked down by o.cut
     (6%) of the points still to come (o.proj x the share of his game left). The target is place T: 10th, or the top 1% where
     that is wider. Returns {T, T1, N, lines, entries, chance(entryId), stats(entryId, ids, movers), search(entryId, refused)}:
       search: every legal change of 1, 2 or 3 unstarted players (the salary cap, the open slots, 2+ games; no points, ownership
               or exposure rule), the best chance at T; null if none beats the lineup as entered. Over o.maxCombos sets, pairs only.
       stats:  top (T), top1, first, cash, ev, mean, pays, and with movers: big (the chance at T on the movers' best 1 night in 5,
               their points added up), bigAt (those points), ahead (entries projected above this lineup), with ({id: how many of
               them hold him, the hidden slots counted by their draws}). */
  function cards(o) {
    var by = o.by, X = run(Object.assign({}, o, { probe: 1 })), Y = run(Object.assign({}, o, { probe: 1, nights: o.nights2, random: o.random2 }));
    var nL = X.lineups.length, wt = X.wt, N = wt ? X.mine.length + X.others : nL, T1 = Math.max(1, Math.ceil(0.01 * N)), T = Math.min(N, Math.max(10, T1)), S = X.nights.length, S2 = Y.nights.length, col = {}, idx = {};
    o.ids.forEach(function (id, j) { col[id] = j; });
    X.mine.forEach(function (e) { idx[X.rowOf[e].entryId] = e; });
    var st = function (id) { return !!X.started[id]; }, sal = function (id) { return by[id].salary || 0; };
    var togo = function (id) { return (o.proj[id] || 0) * (st(id) ? (X.left[id] == null ? 1 : X.left[id]) : 1); }, cut = o.cut || 0;
    var sum = function (ids, f) { return ids.reduce(function (t, id) { return t + f(id); }, 0); };
    // each night's scores, ascending: a the entries standing for themselves, b the sampled ones (a big field's; each for rw entries). above: how many beat x; line: the kth best score
    var rw = wt ? Math.max.apply(null, wt) : 1, one = [], many = [], none = new Float64Array(0); for (var i0 = 0; i0 < nL; i0++) (wt && wt[i0] !== 1 ? many : one).push(i0);
    var srt = function (R) { return R.sorted || (R.sorted = R.F.map(function (row) { return wt ? { a: Float64Array.from(one, function (e) { return row[e]; }).sort(), b: Float64Array.from(many, function (e) { return row[e]; }).sort() } : { a: Float64Array.from(row).sort(), b: none }; })); };
    var over = function (z, x) { var lo = 0, hi = z.length; while (lo < hi) { var mid = (lo + hi) >> 1; if (z[mid] <= x + 1e-9) lo = mid + 1; else hi = mid; } return z.length - lo; };
    var line = function (q, k) { if (!wt) return q.a[N - k]; q.k = q.k || {}; if (q.k[k] != null) return q.k[k]; var i = q.a.length - 1, j = q.b.length - 1, t = 0, v = 0; while (t < k - 1e-9 && (i >= 0 || j >= 0)) { if (j < 0 || (i >= 0 && q.a[i] >= q.b[j])) { v = q.a[i--]; t += 1; } else { v = q.b[j--]; t += rw; } } return q.k[k] = v; };
    var isOpen = function (id) { return !st(id); };
    var places = Object.keys(o.table || {}).map(Number), paid = Math.min(N, places.length ? Math.max.apply(null, places) : Math.max(1, Math.floor(0.2 * N)));
    var avgAt = function (k) { return srt(Y).reduce(function (t, q) { return t + line(q, k); }, 0) / S2; };
    var means = new Float64Array(nL); Y.F.forEach(function (row) { for (var e = 0; e < nL; e++) means[e] += row[e] / S2; });
    // this entry's score each night with the lineup ids (its unstarted players changed)
    var scores = function (R, e, ids) {
      var old = X.rowOf[e].ids.filter(isOpen).map(function (id) { return col[id]; }), nw = ids.filter(isOpen).map(function (id) { return col[id]; }), m = cut * sum(ids, togo), out = new Float64Array(R.nights.length);
      for (var s = 0; s < out.length; s++) { var NS = R.nights[s], v = R.F[s][e] - m, k; for (k = 0; k < old.length; k++) v -= NS[old[k]]; for (k = 0; k < nw.length; k++) v += NS[nw[k]]; out[s] = v; }
      return out;
    };
    var place = function (R, s, e, x) { var q = srt(R)[s]; return 1 + Math.round(over(q.a, x) + rw * over(q.b, x)) - (R.F[s][e] > x + 1e-9 ? 1 : 0); };
    var holds = function (e, id) { if (X.lineups[e].some(function (z) { return z[1] === id; })) return 1; var d = Y.draws[e]; return d && d.length ? d.filter(function (h) { return h.indexOf(id) >= 0; }).length / d.length : 0; };
    function stats(eid, ids, movers) {
      var e = idx[eid], x = scores(Y, e, ids), r = { top: 0, top1: 0, first: 0, cash: 0, ev: 0, mean: 0, pays: new Float32Array(S2) }, pl = new Int32Array(S2);
      for (var s = 0; s < S2; s++) { var p = pl[s] = place(Y, s, e, x[s]), w = (o.table && o.table[p]) || 0;
        if (p <= T) r.top += 1 / S2; if (p <= T1) r.top1 += 1 / S2; if (p === 1) r.first += 1 / S2; if (p <= paid) r.cash += 1 / S2; r.ev += w / S2; r.mean += x[s] / S2; r.pays[s] = w; }
      r.pl = pl;
      if (movers && movers.length) {
        var v = Y.nights.map(function (NS) { return sum(movers, function (id) { return NS[col[id]]; }); }), nb = Math.max(1, Math.round(S2 / 5)), ord = v.map(function (z, k) { return k; }).sort(function (a, b) { return v[b] - v[a] || a - b; }).slice(0, nb);
        r.big = ord.filter(function (k) { return pl[k] <= T; }).length / nb; r.bigAt = v[ord[nb - 1]];
        var up = []; for (var j = 0; j < nL; j++) if (j !== e && means[j] > r.mean) up.push(j);
        r.ahead = Math.round(sum(up, function (j) { return wt ? wt[j] : 1; })); r.with = {}; movers.forEach(function (id) { r.with[id] = sum(up, function (j) { return holds(j, id) * (wt ? wt[j] : 1); }); });
      }
      return r;
    }
    var seatOk = {};
    function legal(ids, nOpen) {       // the unstarted players fit the open slots; two games or more
      if (NBA) { var gs = {}; ids.forEach(function (id) { gs[by[id].game] = 1; }); if (Object.keys(gs).length < 2) return false;
        var un = ids.filter(isOpen), key = un.map(function (id) { return by[id].roster || by[id].position; }).sort().join() + "|" + nOpen.slots.join(); return seatOk[key] == null ? (seatOk[key] = canMatch(un, nOpen.slots, by)) : seatOk[key]; }
      var g = 0, f = 0, k, gm = {}, ng = 0;
      for (k = 0; k < ids.length; k++) { var r = by[ids[k]]; if (!gm[r.game]) { gm[r.game] = 1; ng++; } if (st(ids[k])) continue; if (fits("G", r) && fits("F", r)) continue; if (fits("G", r)) g++; else f++; }
      return ng >= 2 && Math.max(0, g - nOpen.G) + Math.max(0, f - nOpen.F) <= nOpen.UTIL;
    }
    var subsets = function (a, k) { return !k ? [[]] : a.length < k ? [] : subsets(a.slice(1), k - 1).map(function (z) { return [a[0]].concat(z); }).concat(subsets(a.slice(1), k)); };
    var choose = function (n, k) { var c = 1; for (var i = 0; i < k; i++) c = c * (n - i) / (i + 1); return n < k ? 0 : c; };
    var live = X.pool.filter(function (id) { return (o.proj[id] || 0) > 0; }), pts = {};
    live.forEach(function (id) { var j = col[id], m = cut * togo(id); pts[id] = Float64Array.from(X.nights, function (NS) { return NS[j] - m; }); });
    // b against a (each night's place): the nights b makes place k and a doesn't, less the reverse, over the root of their sum. 2 or more: more than sim noise
    function clear(a, b, k) { var u = 0, d = 0; for (var s = 0; s < a.length; s++) { var x = a[s] <= k, y = b[s] <= k; if (y && !x) u++; else if (x && !y) d++; } return u + d ? (u - d) / Math.sqrt(u + d) : 0; }
    // goal: the place aimed at (T unless given); guard: places whose chance a swap may not clearly lower (search's own nights)
    function search(eid, refused, goal, guard) {
      var TG = goal || T; guard = guard || [];
      var e = idx[eid], L0 = X.rowOf[e].ids, op = L0.filter(isOpen), nOpen = { G: 0, F: 0, UTIL: 0, slots: [] }; if (!op.length) return null;
      L0.forEach(function (id, k) { if (!st(id)) { nOpen[SLOTS[k]]++; nOpen.slots.push(SLOTS[k]); } });
      var x0 = scores(X, e, L0), gap = new Float64Array(S), have = 0, C = live.filter(function (id) { return L0.indexOf(id) < 0; }), s;
      for (s = 0; s < S; s++) { var row = srt(X)[s], own = X.F[s][e] >= line(row, TG); gap[s] = x0[s] - line(row, own && TG < N ? TG + 1 : TG); if (gap[s] >= -1e-9) have++; }
      // each guarded place's line per night (as gap's), so a candidate is checked with one pass over the nights
      var lines = guard.map(function (k) { var r = new Float64Array(S), s, row, own; for (s = 0; s < S; s++) { row = srt(X)[s]; own = X.F[s][e] >= line(row, k); r[s] = x0[s] - line(row, own && k < N ? k + 1 : k); } return r; });
      var hurts = function (d) { return lines.some(function (g) { var u = 0, w = 0; for (var s = 0; s < S; s++) { var was = g[s] >= -1e-9, is = g[s] + d[s] >= -1e-9; if (is && !was) u++; else if (was && !is) w++; } return w > u && (u - w) / Math.sqrt(u + w) <= -2; }); };
      var delta = new Float64Array(S);
      var maxK = Math.min(3, op.length), best = { n: have, ids: null }, sal0 = sum(L0, sal), few = false;
      if (maxK === 3 && choose(op.length, 3) * choose(C.length, 3) > (o.maxCombos || 4e5)) { maxK = 2; few = true; }
      for (var k = 1; k <= maxK; k++) subsets(op, k).forEach(function (out) {
        var bud = CAP - sal0 + sum(out, sal), rest = L0.filter(function (id) { return out.indexOf(id) < 0; }), b = new Float64Array(S), m = cut * sum(out, togo), oc = out.map(function (id) { return col[id]; });
        for (var s = 0; s < S; s++) { var v = gap[s] + m; for (var q = 0; q < oc.length; q++) v -= X.nights[s][oc[q]]; b[s] = v; }
        var go = function (from, left, picked) {
          for (var i = from; i < C.length; i++) {
            var rem = left - sal(C[i]); if (rem < 0) continue;
            var P = picked.concat(C[i]); if (P.length < k) { go(i + 1, rem, P); continue; }
            var ids = rest.concat(P); if (!legal(ids, nOpen)) continue;
            var n = 0, A = pts[P[0]], B = P[1] && pts[P[1]], D = P[2] && pts[P[2]], s;
            if (D) { for (s = 0; s < S; s++) if (b[s] + A[s] + B[s] + D[s] >= -1e-9) n++; } else if (B) { for (s = 0; s < S; s++) if (b[s] + A[s] + B[s] >= -1e-9) n++; } else for (s = 0; s < S; s++) if (b[s] + A[s] >= -1e-9) n++;
            if (n <= best.n || (refused && refused(ids))) continue;
            if (lines.length) { for (s = 0; s < S; s++) delta[s] = b[s] - gap[s] + A[s] + (B ? B[s] : 0) + (D ? D[s] : 0); if (hurts(delta)) continue; }
            best = { n: n, ids: ids, out: out, inn: P };
          } };
        go(0, bud, []);
      });
      if (!best.ids) return { ids: null, few: few };
      var next = applySwaps(L0, best.out.map(function (id, q) { return [id, best.inn[q]]; }), by, st);
      return next && validate(L0, next, by, st).ok ? { ids: next, out: best.out, inn: best.inn, found: best.n / S, was: have / S, few: few } : { ids: null, few: few };
    }
    return { T: T, T1: T1, N: N, paid: paid, lines: { first: avgAt(1), top: avgAt(T), cash: avgAt(paid) }, entries: X.mine.map(function (e) { return X.rowOf[e]; }), base: X.base, started: X.started, unmatched: X.unmatched, stats: stats, search: search, clear: clear };
  }

  return { CAP: CAP, SLOTS: SLOTS, setRoster: setRoster, run: run, cards: cards, news: news, applySwaps: applySwaps, exportEntries: exportEntries, board: board, canFill: canFill, canFillPermute: canFillPermute, swaps: swaps, propose: propose, restate: restate, LEFT_OK: LEFT_OK, MIN_SAL: MIN_SAL, hiddenMass: hiddenMass, hiddenOwn: hiddenOwn, fieldDraw: fieldDraw, elapsed: elapsed, soFar: soFar, liveState: liveState, headerLeft: headerLeft, athletes: athletes, nameMatch: nameMatch, parseCsv: parseCsv, csvCell: csvCell, parseStandings: parseStandings, lineupSlots: lineupSlots,
           parseEntries: parseEntries, cellId: cellId, norm: norm, matchNames: matchNames, fits: fits, validate: validate,
           arrangeOpen: arrangeOpen };
});
