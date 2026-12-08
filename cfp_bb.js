/* CFP best ball view of cfp.html: teams, then one board: my tiers (my ranked players, in my order, under their
   tier headers) and below them everyone not ranked yet. Looks and moves like the NBA Underdog board (index.html).
   Data: analysis/cfp.json (format "bestball", battle-royale-research scripts/cfp_bestball.py); when they are
   there, the mirror's cfp_adp.json for the day's ADP and analysis/cfp_tiers.json for the hub's tiers.
   Uses cfp.html's DATA, POS, $, esc, pct, f1. VORP is computed here so the replacement ranks can be changed.

   Team odds: "Market" is the file's numbers. "My odds" is 12 boxes, one per possible first-round and quarterfinal
   game, prefilled with the market; those games use the boxes as typed, the semifinal and final use strengths
   refitted to the boxes (bbFit), and each player's Total is recomputed from the new chances to play each round.

   My ranks is one list of items: a player id, or a tier line (BB_LINE + its name; no name = "Tier N" by position).
   The list starts with a line and each line starts a tier. Tiers only organise: the export is the flat order. */
"use strict";
var BB_MIRROR = "https://raw.githubusercontent.com/JonBoyBeats/br-adp-mirror/main/cfp_adp.json";
var BB_TIERS = "analysis/cfp_tiers.json";
var BB_GROUPS = ["QB", "RB", "WR/TE"];
var BB_UPLOAD_COLS = ["id", "playerId", "firstName", "lastName", "adp", "projectedPoints", "salary", "positionRank", "slotName", "teamName", "lineupStatus", "byeWeek"];
var BB_LINE = "#";
var BB_TIER_COLORS = ["#1e3a8a", "#1d4ed8", "#2563eb", "#3b82f6", "#60a5fa", "#93c5fd"];   // the NBA board's blues, one more
var BB = { sort: "vorp_rank", scope: "ALL", team: "", q: "", repl: {}, items: [], byId: {}, drag: null, sel: null, hub: null,
  odds: { on: false, p: {} } };   // p: game key -> my P(first team wins), only the boxes changed from the market

// ---------------------------------------------------------------- pure logic
/** field_rank (ADP, then Underdog's projection for the unpriced), VORP on Total and on R1, VORP rank, value. */
function bbCompute(players, repl) {
  var byField = players.slice().sort(function (a, b) {
    if ((a.adp == null) !== (b.adp == null)) return a.adp == null ? 1 : -1;
    if (a.adp != null) return a.adp - b.adp;
    return (b.ud_points == null ? -1 : b.ud_points) - (a.ud_points == null ? -1 : a.ud_points);
  });
  byField.forEach(function (p, i) { p.field_rank = i + 1; });
  [["vorp", "exp_total"], ["vorp_r1", "exp_r1"]].forEach(function (c) {
    BB_GROUPS.forEach(function (g) {
      var ps = players.filter(function (p) { return p.grp === g && p[c[1]] != null; });
      var vals = ps.map(function (p) { return p[c[1]]; }).sort(function (a, b) { return b - a; });
      var n = Math.max(1, Math.min(repl[g] || 1, vals.length));
      ps.forEach(function (p) { p[c[0]] = vals.length ? p[c[1]] - vals[n - 1] : null; });
    });
  });
  var ranked = players.filter(function (p) { return p.vorp != null; }).sort(function (a, b) { return b.vorp - a.vorp; });
  players.forEach(function (p) { p.vorp_rank = null; p.value = null; });
  ranked.forEach(function (p, i) { p.vorp_rank = i + 1; p.value = p.field_rank - p.vorp_rank; });
}

/** The 12 games with a box: per quarter the first-round game, then the bye team against each possible opponent.
    p is the market's P(a beats b), from the fitted strengths. */
function bbGames(teams) {
  var out = [], logi = function (a, b) { return 1 / (1 + Math.exp(b.strength - a.strength)); };
  [1, 2, 3, 4].forEach(function (q) {
    var t = teams.filter(function (x) { return x.quadrant === q; }).sort(function (a, b) { return a.seed - b.seed; });
    [[t[1], t[2], "r1"], [t[0], t[1], "qf"], [t[0], t[2], "qf"]].forEach(function (g) {
      out.push({ key: g[0].seed + "-" + g[1].seed, a: g[0], b: g[1], round: g[2], quadrant: q, p: logi(g[0], g[1]) });
    });
  });
  return out;
}
/** Strengths (seed -> strength) refitted to my boxes: least squares on the 12 games' log-odds, pulled very lightly
    to the market's strengths. The boxes only tie teams inside a quarter, so the pull is what places the quarters
    against each other: a quarter keeps its market average and the change is shared inside it. */
function bbFit(teams, my) {
  var seeds = teams.map(function (t) { return t.seed; }), n = seeds.length, lam = 1e-3, M = [], k, i, j;
  for (i = 0; i < n; i++) { M.push(new Array(n + 1).fill(0)); M[i][i] = lam; M[i][n] = lam * teams[i].strength; }
  bbGames(teams).forEach(function (g) {
    var p = Math.min(0.99, Math.max(0.01, my[g.key] == null ? g.p : my[g.key])), y = Math.log(p / (1 - p));
    var a = seeds.indexOf(g.a.seed), b = seeds.indexOf(g.b.seed);
    M[a][a]++; M[b][b]++; M[a][b]--; M[b][a]--; M[a][n] += y; M[b][n] -= y;
  });
  for (i = 0; i < n; i++) {                                   // Gauss-Jordan; the matrix is positive definite
    for (k = i + 1, j = i; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[j][i])) j = k;
    k = M[i]; M[i] = M[j]; M[j] = k;
    for (k = 0; k < n; k++) if (k !== i) { var f = M[k][i] / M[i][i]; for (j = i; j <= n; j++) M[k][j] -= f * M[i][j]; }
  }
  var out = {};
  seeds.forEach(function (s, x) { out[s] = M[x][n] / M[x][x]; });
  return out;
}
/** Exact chances on the bracket (seed -> { p_win_r1, p_qf, p_sf, p_final, p_champ, exp_games }): a boxed game uses
    my number (or the market's), any other game the strengths. Quarters 1+2 and 3+4 meet in the semifinals. */
function bbReach(teams, strength, my) {
  var box = {};
  bbGames(teams).forEach(function (g) { box[g.key] = my[g.key] == null ? g.p : Math.min(0.99, Math.max(0.01, my[g.key])); });
  function win(a, b) {
    if (box[a + "-" + b] != null) return box[a + "-" + b];
    if (box[b + "-" + a] != null) return 1 - box[b + "-" + a];
    return 1 / (1 + Math.exp(strength[b] - strength[a]));
  }
  function meet(A, B) {
    var out = {}, a, b;
    for (a in A) out[a] = 0;
    for (b in B) out[b] = 0;
    for (a in A) for (b in B) { out[a] += A[a] * B[b] * win(a, b); out[b] += A[a] * B[b] * win(b, a); }
    return out;
  }
  var one = function (s) { var o = {}; o[s] = 1; return o; }, res = {}, qf = [];
  [1, 2, 3, 4].forEach(function (q) {
    var t = teams.filter(function (x) { return x.quadrant === q; }).sort(function (a, b) { return a.seed - b.seed; });
    var r1 = meet(one(t[1].seed), one(t[2].seed));
    res[t[0].seed] = { p_win_r1: null, p_qf: 1 };
    [t[1], t[2]].forEach(function (x) { res[x.seed] = { p_win_r1: r1[x.seed], p_qf: r1[x.seed] }; });
    qf.push(meet(one(t[0].seed), r1));
  });
  var sf = [meet(qf[0], qf[1]), meet(qf[2], qf[3])], champ = meet(sf[0], sf[1]);
  teams.forEach(function (t) {
    var r = res[t.seed], s = t.seed;
    r.p_sf = qf[t.quadrant - 1][s]; r.p_final = sf[t.half - 1][s]; r.p_champ = champ[s];
    r.exp_games = (t.bye ? 0 : 1) + r.p_qf + r.p_sf + r.p_final;
  });
  return res;
}
/** A player's Total (null when the market file gives him none, exp_mkt) under team chances r: his first-round game, then per-game points x the chance of each later round. */
function bbTotal(p, r) { return p.exp_mkt == null ? null : (p.exp_r1 || 0) + (p.per_game || 0) * (r.p_qf + r.p_sf + r.p_final); }

function bbIsLine(x) { return typeof x === "string" && x.charAt(0) === BB_LINE; }
/** The players of a list, in order (tier lines dropped). */
function bbIds(items) { return items.filter(function (x) { return !bbIsLine(x); }); }
/** A well-formed list: it starts with a line, and two lines together (an empty tier) become one, a name winning
    over no name. A last line stays: it is the new tier the next added player lands in. No players = empty. */
function bbTidy(items) {
  var out = [];
  items.forEach(function (x) {
    var top = out[out.length - 1];
    if (bbIsLine(x) && out.length && bbIsLine(top)) { if (x.length > 1 || top.length === 1) out[out.length - 1] = x; return; }
    out.push(x);
  });
  if (out.length && !bbIsLine(out[0])) out.unshift(BB_LINE);
  return bbIds(out).length ? out : [];
}
/** The tier (1-based) of the item at index i. A line belongs to the tier it starts. */
function bbTierAt(items, i) {
  var t = 0;
  for (var k = 0; k <= i && k < items.length; k++) if (bbIsLine(items[k])) t++;
  return Math.max(t, 1);
}
function bbTierCount(items) { return items.filter(bbIsLine).length; }
/** Each tier's label, in order: the line's own name, else "Tier N". */
function bbTierNames(items) { return items.filter(bbIsLine).map(function (x, k) { return x.slice(1) || "Tier " + (k + 1); }); }
function bbMove(list, from, to) {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  var out = list.slice(), x = out.splice(from, 1)[0];
  out.splice(to, 0, x);
  return out;
}
/** The player at index i to the top of his own tier. */
function bbToTop(items, i) {
  var k = i;
  while (k > 0 && !bbIsLine(items[k - 1])) k--;
  return bbMove(items, i, k);
}
/** The player at index i to the bottom of tier `tier`; one past the last tier makes a new tier for him. */
function bbToTier(items, i, tier) {
  var out = items.slice(), x = out.splice(i, 1)[0], t = 0, k = 0;
  for (; k < out.length; k++) if (bbIsLine(out[k]) && ++t > tier) break;      // k = the line that starts the tier after
  if (k === out.length && t < tier) out.push(BB_LINE, x); else out.splice(k, 0, x);
  return out;
}
/** A tier line above the item at index i. */
function bbLineAbove(items, i) { var out = items.slice(); out.splice(i, 0, BB_LINE); return out; }
/** The line at index i renamed; an empty name goes back to "Tier N". */
function bbRename(items, i, name) { var out = items.slice(); out[i] = BB_LINE + String(name || "").replace(/[\r\n,"]/g, " ").trim().slice(0, 24); return out; }

function bbCsvCell(v) { v = v == null ? "" : String(v); return /[",\n]/.test(v) ? "\"" + v.replace(/"/g, "\"\"") + "\"" : v; }

/** The Underdog rankings upload: my ranks in order, then everyone else in field (ADP) order.
    On a player of my list `salary` carries his rank, `byeWeek` his tier's number and `lineupStatus` its name when
    it has one; all blank below the list. That is how an import finds the list and its tier lines.
    slotName is the real position, as Underdog has it. */
function bbExportCsv(players, items) {
  var by = {}, n = {}, on = {}, tier = {}, tname = {}, list = bbTidy(items), ids = bbIds(list), name = "";
  players.forEach(function (p) { by[p.ud_id] = p; });
  list.forEach(function (x, i) { if (bbIsLine(x)) name = x.slice(1); else { on[x] = 1; tier[x] = bbTierAt(list, i); tname[x] = name; } });
  var rest = players.filter(function (p) { return !on[p.ud_id]; }).sort(function (a, b) { return a.field_rank - b.field_rank; });
  var mine = ids.map(function (id) { return by[id]; }).filter(Boolean);
  var lines = [BB_UPLOAD_COLS.join(",")];
  mine.concat(rest).forEach(function (p, i) {
    n[p.pos] = (n[p.pos] || 0) + 1;
    var m = i < mine.length;
    lines.push([p.app_id, p.ud_id, p.first, p.last, p.adp, p.ud_points, m ? i + 1 : "", p.pos + n[p.pos], p.pos, p.team_name, m ? tname[p.ud_id] : "", m ? tier[p.ud_id] : ""].map(bbCsvCell).join(","));
  });
  return lines.join("\n") + "\n";
}

function bbCsvRows(text) {
  var rows = [], row = [], cell = "", q = false;
  String(text || "").replace(/\r/g, "").split("").forEach(function (ch, i, a) {
    if (q) { if (ch === "\"") { if (a[i + 1] === "\"") { cell += "\""; a[i + 1] = ""; } else q = false; } else cell += ch; }
    else if (ch === "\"") q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  });
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** An exported file back to a list (players and tier lines). Rows with a `salary` are the list, `byeWeek` their
    tier and `lineupStatus` its name; a file with no salary anywhere (an id-only upload, an Underdog export) is taken whole, untiered. */
function bbParseImport(text, players) {
  var byApp = {};
  players.forEach(function (p) { byApp[p.app_id] = p.ud_id; });
  var rows = bbCsvRows(text).filter(function (r) { return r.length && r[0].trim(); });
  if (!rows.length) return { items: [], unknown: 0 };
  var head = rows[0].map(function (c) { return c.trim().toLowerCase(); });
  var hasHead = head[0] === "id", sal = hasHead ? head.indexOf("salary") : -1, bye = hasHead ? head.indexOf("byeweek") : -1,
    nm = hasHead ? head.indexOf("lineupstatus") : -1;
  var body = hasHead ? rows.slice(1) : rows;
  var marked = sal >= 0 && body.some(function (r) { return (r[sal] || "").trim() !== ""; });
  var seen = {}, items = [], unknown = 0, last = null;
  body.forEach(function (r) {
    if (marked && (r[sal] || "").trim() === "") return;
    var id = byApp[r[0].trim()];
    if (!id) { unknown++; return; }
    if (seen[id]) return;
    var t = marked && bye >= 0 ? parseInt(r[bye], 10) : NaN;
    if (!isNaN(t) && (last == null || t > last)) { items.push(BB_LINE + (nm >= 0 ? (r[nm] || "").trim() : "")); last = t; }
    seen[id] = 1; items.push(id);
  });
  return { items: bbTidy(items), unknown: unknown };
}

/** The hub's tier file ({tiers: [{name, members: [player names]}]}) as a list. Names it cannot place are returned. */
function bbFromTiers(file, players) {
  var byName = {}, items = [], missing = [], seen = {};
  var key = function (s) { return String(s).toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim(); };
  players.forEach(function (p) { (byName[key(p.name)] = byName[key(p.name)] || []).push(p); });
  (file.tiers || []).forEach(function (t, ti) {
    var got = [];
    (t.members || []).forEach(function (m) {
      var abbr = (/\(([A-Z]+)\)\s*$/.exec(m) || [])[1], c = byName[key(m.replace(/\([A-Z]+\)\s*$/, ""))] || [];
      if (abbr) c = c.filter(function (p) { return p.abbr === abbr; });
      if (c.length !== 1 || seen[c[0].ud_id]) { missing.push(m); return; }
      seen[c[0].ud_id] = 1; got.push(c[0].ud_id);
    });
    if (got.length) items = items.concat([BB_LINE + (t.name || "")], got);
  });
  return { items: items, missing: missing };
}

// ---------------------------------------------------------------- storage
function bbLoad(key, dflt) { try { var v = localStorage.getItem(key); return v == null ? dflt : JSON.parse(v); } catch (e) { return dflt; } }
function bbSave(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* private mode: nothing saved */ } }
function bbRanksKey() { return "cfp:ranks:" + DATA.slate_id; }
function bbSet(items) { BB.items = bbTidy(items); bbSave(bbRanksKey(), BB.items); bbRenderBoard(); }

// ---------------------------------------------------------------- render
/** WR and TE are one group in this contest (the W/T slots); a TE keeps a small tag. Export keeps the real position. */
function bbPos(p) { return esc(p.grp) + (p.pos === "TE" ? " <small>TE</small>" : ""); }
function f0(x) { return x == null ? "–" : Math.round(x); }

/** The chances in use, by seed: the market's (the file's team rows), or mine once a box differs from the market. */
function bbOdds() {
  var out = {};
  if (bbMine()) return bbReach(DATA.teams, bbFit(DATA.teams, BB.odds.p), BB.odds.p);
  DATA.teams.forEach(function (t) { out[t.seed] = t; });
  return out;
}
function bbMine() { return BB.odds.on && Object.keys(BB.odds.p).length > 0; }
function bbRenderTeams() {
  var my = bbMine(), odds = bbOdds();
  var head = "<tr><th>Team</th><th class=\"l\">Round 1</th><th>QF</th><th>SF</th><th>Final</th><th>Champ</th><th>Games</th><th class=\"l\">Can meet in R3</th><th class=\"l\">Can meet in final</th></tr>";
  function cell(t, c, fmt) {   // my number, with the market's beside it when they differ
    var v = fmt(odds[t.seed][c]), m = fmt(t[c]);
    return "<td>" + v + (my && v !== m ? " <span class=\"mkt\">" + m + "</span>" : "") + "</td>";
  }
  var g2 = function (x) { return (+x).toFixed(2); };
  function rows(bye) {
    return DATA.teams.filter(function (t) { return t.bye === bye; }).sort(function (a, b) { return a.half - b.half || a.quadrant - b.quadrant || a.seed - b.seed; }).map(function (t) {
      var w = odds[t.seed].p_win_r1;
      return "<tr><td class=\"nm\">" + t.seed + " " + esc(t.team) + " <span class=\"dim\">· half " + t.half + "</span></td>" +
        "<td class=\"l\">" + (bye ? "bye" : (w > 0.5 ? "<b>fav</b> " : "") + "v " + esc(t.r1_opp) + " " + pct(w)) + "</td>" +
        cell(t, "p_qf", pct) + cell(t, "p_sf", pct) + cell(t, "p_final", pct) + cell(t, "p_champ", pct) + cell(t, "exp_games", g2) +
        "<td class=\"meet\">" + esc(t.sf_opps) + "</td><td class=\"meet\">" + esc(t.final_opps) + "</td></tr>";
    }).join("");
  }
  $("teams").className = "";
  $("teams").innerHTML = "<div class=\"bbwrap\"><table class=\"bb\">" + head +
    "<tr class=\"sep\"><td colspan=\"9\">Bye teams: 0 points in round 1, 3 rounds max" + (my ? " · <b>my odds</b>, market in grey where it differs" : "") + "</td></tr>" + rows(true) +
    "<tr class=\"sep\"><td colspan=\"9\">Round-1 teams: can play all 4 rounds</td></tr>" + rows(false) + "</table></div>";
}
/** The 12 boxes, a quarter to a card. A box holds my % when I changed it, else the market's. */
function bbRenderOdds() {
  var el = $("bbOdds"), games = bbGames(DATA.teams), n = Object.keys(BB.odds.p).length;
  el.hidden = !BB.odds.on;
  Array.prototype.forEach.call($("bbOddsSeg").querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", String((x.dataset.odds === "my") === BB.odds.on)); });
  if (!BB.odds.on) return;
  el.innerHTML = "<p class=\"oddshead\"><b>My odds</b> <span class=\"dim\">chance the first team wins, %. " + (n ? n + " changed from the market." : "All at the market: change a box.") +
    " Total, VORP and Value below follow these.</span> <button type=\"button\" class=\"btn\" id=\"bbOddsReset\"" + (n ? "" : " disabled") + ">Reset to market</button></p><div class=\"oddsgrid\">" +
    [1, 2, 3, 4].map(function (q) {
      return "<div class=\"oddscard\">" + games.filter(function (g) { return g.quadrant === q; }).map(function (g) {
        var mine = BB.odds.p[g.key], m = Math.round(g.p * 100);
        return "<label" + (mine == null ? "" : " class=\"chg\"") + "><span>" + (g.round === "r1" ? "R1" : "QF") + " · " + g.a.seed + " " + esc(g.a.abbr) + " beats " + g.b.seed + " " + esc(g.b.abbr) + "</span>" +
          "<input type=\"number\" inputmode=\"numeric\" min=\"1\" max=\"99\" class=\"inp\" data-game=\"" + g.key + "\" data-mkt=\"" + m + "\" value=\"" + (mine == null ? m : Math.round(mine * 100)) + "\">" +
          "<small>" + (mine == null ? "" : "mkt " + m) + "</small></label>";
      }).join("") + "</div>";
    }).join("") + "</div>";
}
/** Team odds changed (or switched): players' Totals, then everything drawn from them. */
function bbApplyOdds() {
  var odds = bbOdds();
  DATA.players.forEach(function (p) { p.exp_total = bbMine() ? bbTotal(p, odds[p.seed]) : p.exp_mkt; });
  bbSave("cfp:odds:" + DATA.slate_id, BB.odds);
  bbRenderTeams(); bbRecompute();
}

function bbFiltered() { return BB.q.trim().length >= 2 || POS !== "ALL" || BB.scope !== "ALL" || !!BB.team; }
/** Does the toolbar show this player? A search reaches the whole slate and overrides the other filters. */
function bbShown(p) {
  var q = BB.q.trim().toLowerCase();
  if (q.length >= 2) return p.name.toLowerCase().indexOf(q) >= 0;
  if (POS !== "ALL" && p.grp !== (POS === "WR" ? "WR/TE" : POS)) return false;   // the WR button is WR/TE here
  if (BB.scope === "BYE" && p.seed > 4) return false;
  if (BB.scope === "R1" && p.seed <= 4) return false;
  return !BB.team || p.abbr === BB.team;
}
/** Everyone not on my board that the toolbar shows, in the table's sort. Without a search: players with a Total of 5+. */
function bbPool() {
  var asc = BB.sort === "vorp_rank" || BB.sort === "field_rank" || BB.sort === "name", on = {}, q = BB.q.trim().length >= 2;
  bbIds(BB.items).forEach(function (id) { on[id] = 1; });
  return DATA.players.filter(function (p) {
    return !on[p.ud_id] && bbShown(p) && (q || (p.exp_total != null && p.exp_total >= 5));
  }).sort(function (a, b) {
    var x = a[BB.sort], y = b[BB.sort];
    if (x == null || y == null) return (x == null) - (y == null);
    return (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1);
  });
}

var BB_COLS = [["vorp_rank", "VORP #"], ["name", "Player"], ["field_rank", "ADP"], ["value", "Value"], ["per_game", "Per game"], ["exp_r1", "R1"], ["exp_total", "Total"], ["vorp", "VORP"], ["vorp_r1", "VORP R1"]];
/** A player's cells from VORP # to VORP R1, the same on my board and below it. */
function bbCells(p) {
  return "<td>" + f0(p.vorp_rank) + "</td><td class=\"nm\"><span class=\"name\">" + esc(p.name) + "</span> <span class=\"team\">" + bbPos(p) + " · " + esc(p.abbr) + (p.seed <= 4 ? " · bye" : "") + "</span>" +
    (p.flag ? "<span class=\"note\">" + esc(p.flag) + "</span>" : "") + "</td>" +
    "<td>" + (p.adp == null ? "<span class=\"dim\">" + f0(p.field_rank) + "</span>" : f1(p.adp)) + "</td>" +
    "<td class=\"" + (p.value > 0 ? "up" : p.value < 0 ? "dn" : "") + "\">" + (p.value > 0 ? "+" : "") + f0(p.value) + "</td>" +
    "<td>" + f1(p.per_game) + "</td><td>" + f1(p.exp_r1) + "</td><td>" + f1(p.exp_total) + "</td><td>" + f1(p.vorp) + "</td><td>" + f1(p.vorp_r1) + "</td>";
}
/** The board: my tiers (a header row, then its players in my order), then "Not ranked" with a + on each row.
    With a filter or a search on, my tiers show only the matching players and the order is locked (moving one
    place among hidden rows would be a guess); move to a tier, top of tier and remove still work. */
function bbRenderBoard() {
  var items = BB.items, n = bbIds(items).length, names = bbTierNames(items), last = items.length - 1, lock = bbFiltered();
  var span = BB_COLS.length + 3, rank = 0, tier = 0, counts = names.map(function () { return 0; }), t = -1;
  items.forEach(function (x) { if (bbIsLine(x)) t++; else counts[t]++; });
  $("bbCount").textContent = n;
  $("bbExport").disabled = !n;
  var html = "<table class=\"bb board\"><tr><th></th><th>Rank</th>" + BB_COLS.map(function (c) { return "<th class=\"s" + (c[0] === BB.sort ? " on" : "") + (c[0] === "name" ? " l" : "") + "\" data-sort=\"" + c[0] + "\">" + c[1] + "</th>"; }).join("") + "<th class=\"mv\"></th></tr>";
  if (!items.length) html += "<tr class=\"none\"><td colspan=\"" + span + "\">No tiers yet: press + on a player below to start your board" + (BB.hub ? ", or Load hub tiers" : "") + ".</td></tr>";
  items.forEach(function (x, i) {
    var col = BB_TIER_COLORS[Math.min(Math.max(tier, 1), BB_TIER_COLORS.length) - 1];
    if (bbIsLine(x)) {
      tier++;
      col = BB_TIER_COLORS[Math.min(tier, BB_TIER_COLORS.length) - 1];
      var nm = esc(names[tier - 1]);
      html += "<tr class=\"tierhd" + (i === 0 ? " fixed" : "") + "\"" + (i === 0 || lock ? "" : " draggable=\"true\"") + " data-i=\"" + i + "\" style=\"--tc:" + col + "\"><td colspan=\"" + span + "\">" +
        "<span class=\"tiertag" + (tier >= 5 ? " lt" : "") + "\">" + nm + "</span> <span class=\"dim\">" + counts[tier - 1] + "</span><span class=\"tbtns\">" +
        (i === 0 ? "" : "<button type=\"button\" data-up=\"" + i + "\" aria-label=\"Move the " + nm + " line up\"" + (lock ? " disabled" : "") + ">▲</button>" +
          "<button type=\"button\" data-down=\"" + i + "\" aria-label=\"Move the " + nm + " line down\"" + (lock || i === last ? " disabled" : "") + ">▼</button>") +
        "<button type=\"button\" data-ren=\"" + i + "\" aria-label=\"Rename " + nm + "\">✎</button>" +
        (i === 0 ? "" : "<button type=\"button\" data-del=\"" + i + "\" aria-label=\"Delete the " + nm + " line\">✕</button>") + "</span></td></tr>";
      return;
    }
    var p = BB.byId[x];
    rank++;
    if (!bbShown(p)) return;
    html += "<tr class=\"pl" + (BB.sel === x ? " sel" : "") + "\"" + (lock ? "" : " draggable=\"true\"") + " data-i=\"" + i + "\" data-id=\"" + x + "\" style=\"--tc:" + col + "\">" +
      "<td class=\"hd\"><span class=\"handle\">∷</span></td><td class=\"rk\">" + rank + "</td>" + bbCells(p) +
      "<td class=\"mv\"><button type=\"button\" data-up=\"" + i + "\" aria-label=\"Move up\"" + (lock || i <= 1 ? " disabled" : "") + ">▲</button>" +
      "<button type=\"button\" data-down=\"" + i + "\" aria-label=\"Move down\"" + (lock || i === last ? " disabled" : "") + ">▼</button>" +
      "<button type=\"button\" data-del=\"" + i + "\" aria-label=\"Remove " + esc(p.name) + "\">✕</button></td></tr>";
  });
  var pool = bbPool();
  html += "<tr class=\"sep poolhd\"><td colspan=\"" + span + "\">Not ranked · " + pool.length + (lock ? " shown" : "") + " · + adds a player to the bottom of your board" +
    (lock && n ? " · a filter is on: clear it to reorder your tiers" : "") + "</td></tr>";
  html += pool.map(function (p) {
    return "<tr class=\"un\"><td class=\"hd\"><button type=\"button\" class=\"add\" data-add=\"" + p.ud_id + "\" aria-label=\"Add " + esc(p.name) + " to my board\">+</button></td><td class=\"rk\"></td>" + bbCells(p) + "<td class=\"mv\"></td></tr>";
  }).join("");
  $("board").className = "bbwrap";
  $("board").innerHTML = html + "</table>";

  // the selected player's bar, fixed to the bottom of the screen like the NBA board's
  var si = BB.sel == null ? -1 : items.indexOf(BB.sel), bar = $("bbAct");
  document.body.classList.toggle("bbbar", si >= 0);
  if (si < 0) { BB.sel = null; bar.hidden = true; return; }
  var cur = bbTierAt(items, si), opts = "";
  for (var k = 1; k <= names.length + 1; k++) opts += "<option value=\"" + k + "\"" + (k === cur ? " selected" : "") + ">" + (k > names.length ? "New tier" : esc(names[k - 1])) + "</option>";
  bar.hidden = false;
  $("bbActName").textContent = BB.byId[BB.sel].name;
  $("bbActTier").innerHTML = opts;
  $("bbActUp").disabled = lock || si <= 1;
  $("bbActDown").disabled = lock || si === last;
  $("bbActTop").disabled = bbIsLine(items[si - 1]);
  $("bbActLine").disabled = lock || bbIsLine(items[si - 1]);
}

function bbRecompute() { bbCompute(DATA.players, BB.repl); bbRenderBoard(); }

// ---------------------------------------------------------------- wiring
function bbInit() {
  DATA.players.forEach(function (p) { BB.byId[p.ud_id] = p; p.exp_mkt = p.exp_total; });
  var saved = bbLoad("cfp:odds:" + DATA.slate_id, null);
  if (saved && saved.p && DATA.teams[0].strength != null) BB.odds = { on: !!saved.on, p: saved.p };
  $("bbOddsField").hidden = DATA.teams[0].strength == null;
  BB.repl = bbLoad("cfp:repl", null) || JSON.parse(JSON.stringify(DATA.repl_rank));
  BB.items = bbTidy(bbLoad(bbRanksKey(), []).filter(function (x) { return bbIsLine(x) || BB.byId[x]; }));
  var wr = $("posSeg").querySelector("button[data-pos=\"WR\"]");
  wr.textContent = "WR/TE";
  $("posSeg").querySelector("button[data-pos=\"TE\"]").hidden = true;
  $("bbTools").hidden = false;
  $("bbTeam").innerHTML = "<option value=\"\">All teams</option>" + DATA.teams.map(function (t) { return "<option value=\"" + esc(t.abbr) + "\">" + t.seed + " " + esc(t.team) + "</option>"; }).join("");
  BB_GROUPS.forEach(function (g, i) { $("bbRepl" + i).value = BB.repl[g]; });
  bbRenderOdds(); bbApplyOdds();

  $("bbOddsSeg").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-odds]");
    if (!b) return;
    BB.odds.on = b.dataset.odds === "my";
    bbRenderOdds(); bbApplyOdds();
  });
  $("bbOdds").addEventListener("change", function (e) {       // on leaving a box, so the box keeps focus while typing
    var inp = e.target.closest("input[data-game]");
    if (!inp) return;
    var v = Math.round(+inp.value);
    if (v >= 1 && v <= 99 && v !== +inp.dataset.mkt) BB.odds.p[inp.dataset.game] = v / 100; else delete BB.odds.p[inp.dataset.game];
    bbRenderOdds(); bbApplyOdds();
  });
  $("bbOdds").addEventListener("click", function (e) {
    if (!e.target.closest("#bbOddsReset")) return;
    BB.odds.p = {};
    bbRenderOdds(); bbApplyOdds();
  });

  var board = $("board");
  board.addEventListener("click", function (e) {
    var th = e.target.closest("th[data-sort]"), b = e.target.closest("button"), row = e.target.closest("tr.pl");
    if (th) { BB.sort = th.dataset.sort; bbRenderBoard(); }
    else if (b) {
      if (b.dataset.add != null) bbSet(BB.items.concat([b.dataset.add]));
      else if (b.dataset.ren != null) {
        var cur = bbTierNames(BB.items)[bbTierAt(BB.items, +b.dataset.ren) - 1], nm = prompt("Tier name (leave empty for the number)", BB.items[+b.dataset.ren].slice(1) || cur);
        if (nm != null) bbSet(bbRename(BB.items, +b.dataset.ren, /^tier \d+$/i.test(nm.trim()) ? "" : nm));
      }
      else if (b.dataset.up != null) bbSet(bbMove(BB.items, +b.dataset.up, +b.dataset.up - 1));
      else if (b.dataset.down != null) bbSet(bbMove(BB.items, +b.dataset.down, +b.dataset.down + 1));
      else if (b.dataset.del != null) bbSet(BB.items.filter(function (_, k) { return k !== +b.dataset.del; }));
    } else if (row) { BB.sel = BB.sel === row.dataset.id ? null : row.dataset.id; bbRenderBoard(); }   // a tap picks him for the bar
  });
  board.addEventListener("dragstart", function (e) { var r = e.target.closest("tr[draggable]"); if (r) { BB.drag = +r.dataset.i; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", r.dataset.i); } });
  board.addEventListener("dragover", function (e) { if (BB.drag != null && e.target.closest("tr[data-i]")) e.preventDefault(); });
  board.addEventListener("drop", function (e) {
    var r = e.target.closest("tr[data-i]");
    if (r && BB.drag != null) { e.preventDefault(); bbSet(bbMove(BB.items, BB.drag, Math.max(1, +r.dataset.i))); }   // onto the top line = the top of the board
    BB.drag = null;
  });
  board.addEventListener("dragend", function () { BB.drag = null; });
  $("bbScope").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-scope]");
    if (!b) return;
    BB.scope = b.dataset.scope;
    Array.prototype.forEach.call(this.querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    bbRenderBoard();
  });
  $("bbTeam").addEventListener("change", function () { BB.team = this.value; bbRenderBoard(); });
  $("bbSearch").addEventListener("input", function () { BB.q = this.value; bbRenderBoard(); });
  BB_GROUPS.forEach(function (g, i) {
    $("bbRepl" + i).addEventListener("input", function () {
      var v = parseInt(this.value, 10);
      if (!(v >= 1)) return;
      BB.repl[g] = v; bbSave("cfp:repl", BB.repl); bbRecompute();
    });
  });
  $("bbReplReset").addEventListener("click", function () {
    BB.repl = JSON.parse(JSON.stringify(DATA.repl_rank));
    try { localStorage.removeItem("cfp:repl"); } catch (e) { /* ignore */ }
    BB_GROUPS.forEach(function (g, i) { $("bbRepl" + i).value = BB.repl[g]; });
    bbRecompute();
  });

  var at = function () { return BB.items.indexOf(BB.sel); };
  $("bbActUp").addEventListener("click", function () { bbSet(bbMove(BB.items, at(), at() - 1)); });
  $("bbActDown").addEventListener("click", function () { bbSet(bbMove(BB.items, at(), at() + 1)); });
  $("bbActTop").addEventListener("click", function () { bbSet(bbToTop(BB.items, at())); });
  $("bbActTier").addEventListener("change", function () { bbSet(bbToTier(BB.items, at(), +this.value)); });
  $("bbActLine").addEventListener("click", function () { bbSet(bbLineAbove(BB.items, at())); });
  $("bbActDel").addEventListener("click", function () { var i = at(); BB.sel = null; bbSet(BB.items.filter(function (_, k) { return k !== i; })); });
  $("bbActDone").addEventListener("click", function () { BB.sel = null; bbRenderBoard(); });

  $("bbExport").addEventListener("click", function () {
    var a = document.createElement("a"), n = bbIds(BB.items).length;
    a.href = URL.createObjectURL(new Blob([bbExportCsv(DATA.players, BB.items)], { type: "text/csv" }));
    a.download = "cfp_ranks_" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
    $("bbMsg").textContent = "Exported " + n + " ranked, " + (DATA.players.length - n) + " after them in ADP order.";
  });
  $("bbImportBtn").addEventListener("click", function () { $("bbImport").click(); });
  $("bbImport").addEventListener("change", function () {
    var f = this.files[0], self = this;
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      var res = bbParseImport(rd.result, DATA.players), n = bbIds(res.items).length, have = bbIds(BB.items).length;
      self.value = "";
      if (!n) { $("bbMsg").textContent = "No players from this slate in that file."; return; }
      if (have && !confirm("Replace your " + have + " ranked players with the " + n + " in this file?")) return;
      BB.sel = null; bbSet(res.items);
      $("bbMsg").textContent = "Imported " + n + " players in " + bbTierCount(BB.items) + " tier(s)" + (res.unknown ? " (" + res.unknown + " rows not on this slate skipped)" : "") + ".";
    };
    rd.readAsText(f);
  });
  $("bbClear").addEventListener("click", function () {
    var have = bbIds(BB.items).length;
    if (have && confirm("Remove all " + have + " players from your ranks?")) { BB.sel = null; bbSet([]); $("bbMsg").textContent = ""; }
  });
  $("bbHub").addEventListener("click", function () {
    var res = bbFromTiers(BB.hub, DATA.players), n = bbIds(res.items).length, have = bbIds(BB.items).length;
    if (!n) { $("bbMsg").textContent = "The hub tiers file has no players from this slate."; return; }
    if (have && !confirm("Replace your " + have + " ranked players with the hub's " + n + " in " + bbTierCount(res.items) + " tier(s)?")) return;
    BB.sel = null; bbSet(res.items);
    $("bbMsg").textContent = "Loaded " + n + " players in " + bbTierCount(BB.items) + " tier(s) from the hub" + (res.missing.length ? "; not found: " + res.missing.join(", ") : "") + ".";
  });

  // the hub's tiers, when the file is there: the button only shows then
  fetch(BB_TIERS + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (t) {
    if (!t || !(t.tiers || []).length) return;
    BB.hub = t;
    $("bbHub").hidden = false;
    $("bbHub").title = "Hub tiers" + (t.updated ? ", updated " + t.updated : "");
  }).catch(function () { /* no hub tiers yet */ });

  // the day's ADP from the mirror, when it is newer than the build's
  fetch(BB_MIRROR + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (m) {
    if (!m || m.slate_id !== DATA.slate_id || !(m.snapshot_utc > DATA.adp_snapshot)) return;
    DATA.players.forEach(function (p) { p.adp = m.adp[p.ud_id] == null ? null : m.adp[p.ud_id]; });
    DATA.adp_snapshot = m.snapshot_utc;
    $("bbAdp").textContent = m.snapshot_utc;
    bbRecompute();
  }).catch(function () { /* no mirror file yet: the build's ADP stands */ });
}

if (typeof module !== "undefined") module.exports = { BB_LINE: BB_LINE, BB_UPLOAD_COLS: BB_UPLOAD_COLS, bbCompute: bbCompute, bbIds: bbIds, bbTidy: bbTidy, bbGames: bbGames, bbFit: bbFit, bbReach: bbReach, bbTotal: bbTotal, bbIsLine: bbIsLine, bbTierAt: bbTierAt, bbTierCount: bbTierCount, bbTierNames: bbTierNames, bbRename: bbRename,
  bbMove: bbMove, bbToTop: bbToTop, bbToTier: bbToTier, bbLineAbove: bbLineAbove, bbExportCsv: bbExportCsv, bbParseImport: bbParseImport, bbFromTiers: bbFromTiers };
