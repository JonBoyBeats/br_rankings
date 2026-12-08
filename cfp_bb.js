/* CFP best ball view of cfp.html: teams, the player pool, and a rankings builder ("My ranks").
   Data: analysis/cfp.json (format "bestball", battle-royale-research scripts/cfp_bestball.py) and, when it is
   there, the mirror's cfp_adp.json for the day's ADP. Uses cfp.html's DATA, POS, $, esc, pct, f1.
   VORP is computed here so the replacement ranks can be changed on the page. */
"use strict";
var BB_MIRROR = "https://raw.githubusercontent.com/JonBoyBeats/br-adp-mirror/main/cfp_adp.json";
var BB_GROUPS = ["QB", "RB", "WR/TE"];
var BB_UPLOAD_COLS = ["id", "playerId", "firstName", "lastName", "adp", "projectedPoints", "salary", "positionRank", "slotName", "teamName", "lineupStatus", "byeWeek"];
var BB = { sort: "vorp_rank", scope: "ALL", team: "", q: "", repl: {}, ranks: [], byId: {}, drag: null };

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

function bbCsvCell(v) { v = v == null ? "" : String(v); return /[",\n]/.test(v) ? "\"" + v.replace(/"/g, "\"\"") + "\"" : v; }

/** The Underdog rankings upload: my ranks in order, then everyone else in field (ADP) order.
    `salary` carries the rank of a player on my list and is blank below it: that is how an import finds the list. */
function bbExportCsv(players, ranks) {
  var by = {}, n = {};
  players.forEach(function (p) { by[p.ud_id] = p; });
  var on = {};
  ranks.forEach(function (id) { on[id] = 1; });
  var rest = players.filter(function (p) { return !on[p.ud_id]; }).sort(function (a, b) { return a.field_rank - b.field_rank; });
  var order = ranks.map(function (id) { return by[id]; }).filter(Boolean).concat(rest);
  var lines = [BB_UPLOAD_COLS.join(",")];
  order.forEach(function (p, i) {
    n[p.pos] = (n[p.pos] || 0) + 1;
    lines.push([p.app_id, p.ud_id, p.first, p.last, p.adp, p.ud_points, i < ranks.length ? i + 1 : "", p.pos + n[p.pos], p.pos, p.team_name, "", ""].map(bbCsvCell).join(","));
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

/** An exported file back to a list of player ids. Rows with a `salary` are the list; a file with none
    (an id-only upload, an Underdog export) is taken whole, in its order. */
function bbParseImport(text, players) {
  var byApp = {};
  players.forEach(function (p) { byApp[p.app_id] = p.ud_id; });
  var rows = bbCsvRows(text).filter(function (r) { return r.length && r[0].trim(); });
  if (!rows.length) return { ranks: [], unknown: 0 };
  var head = rows[0].map(function (c) { return c.trim().toLowerCase(); });
  var hasHead = head[0] === "id", sal = hasHead ? head.indexOf("salary") : -1;
  var body = hasHead ? rows.slice(1) : rows;
  var marked = sal >= 0 && body.some(function (r) { return (r[sal] || "").trim() !== ""; });
  var seen = {}, ranks = [], unknown = 0;
  body.forEach(function (r) {
    if (marked && (r[sal] || "").trim() === "") return;
    var id = byApp[r[0].trim()];
    if (!id) { unknown++; return; }
    if (!seen[id]) { seen[id] = 1; ranks.push(id); }
  });
  return { ranks: ranks, unknown: unknown };
}

function bbMove(list, from, to) {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  var out = list.slice(), x = out.splice(from, 1)[0];
  out.splice(to, 0, x);
  return out;
}

// ---------------------------------------------------------------- storage
function bbLoad(key, dflt) { try { var v = localStorage.getItem(key); return v == null ? dflt : JSON.parse(v); } catch (e) { return dflt; } }
function bbSave(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* private mode: nothing saved */ } }
function bbRanksKey() { return "cfp:ranks:" + DATA.slate_id; }
function bbSetRanks(r) { BB.ranks = r; bbSave(bbRanksKey(), r); bbRenderPool(); bbRenderRanks(); }

// ---------------------------------------------------------------- render
/** WR and TE are one group in this contest (the W/T slots); a TE keeps a small tag. Export keeps the real position. */
function bbPos(p) { return esc(p.grp) + (p.pos === "TE" ? " <small>TE</small>" : ""); }
function f0(x) { return x == null ? "–" : Math.round(x); }

function bbRenderTeams() {
  var head = "<tr><th>Team</th><th class=\"l\">Round 1</th><th>QF</th><th>SF</th><th>Final</th><th>Champ</th><th>Games</th><th class=\"l\">Can meet in R3</th><th class=\"l\">Can meet in final</th></tr>";
  function rows(bye) {
    return DATA.teams.filter(function (t) { return t.bye === bye; }).sort(function (a, b) { return a.half - b.half || a.quadrant - b.quadrant || a.seed - b.seed; }).map(function (t) {
      return "<tr><td class=\"nm\">" + t.seed + " " + esc(t.team) + " <span class=\"dim\">· half " + t.half + "</span></td>" +
        "<td class=\"l\">" + (bye ? "bye" : (t.r1_fav ? "<b>fav</b> " : "") + "v " + esc(t.r1_opp) + " " + pct(t.p_win_r1)) + "</td>" +
        "<td>" + pct(t.p_qf) + "</td><td>" + pct(t.p_sf) + "</td><td>" + pct(t.p_final) + "</td><td>" + pct(t.p_champ) + "</td><td>" + (+t.exp_games).toFixed(2) + "</td>" +
        "<td class=\"meet\">" + esc(t.sf_opps) + "</td><td class=\"meet\">" + esc(t.final_opps) + "</td></tr>";
    }).join("");
  }
  $("teams").className = "";
  $("teams").innerHTML = "<div class=\"bbwrap\"><table class=\"bb\">" + head +
    "<tr class=\"sep\"><td colspan=\"9\">Bye teams: 0 points in round 1, 3 rounds max</td></tr>" + rows(true) +
    "<tr class=\"sep\"><td colspan=\"9\">Round-1 teams: can play all 4 rounds</td></tr>" + rows(false) + "</table></div>";
}

function bbPool() {
  var q = BB.q.trim().toLowerCase(), asc = BB.sort === "vorp_rank" || BB.sort === "field_rank" || BB.sort === "name";
  return DATA.players.filter(function (p) {
    if (q.length >= 2) return p.name.toLowerCase().indexOf(q) >= 0;      // a search reaches the whole slate
    if (p.exp_total == null || p.exp_total < 5) return false;
    if (POS !== "ALL" && p.grp !== (POS === "WR" ? "WR/TE" : POS)) return false;   // the WR button is WR/TE here
    if (BB.scope === "BYE" && p.seed > 4) return false;
    if (BB.scope === "R1" && p.seed <= 4) return false;
    return !BB.team || p.abbr === BB.team;
  }).sort(function (a, b) {
    var x = a[BB.sort], y = b[BB.sort];
    if (x == null || y == null) return (x == null) - (y == null);
    return (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1);
  });
}

function bbRenderPool() {
  var cols = [["vorp_rank", "#"], ["name", "Player"], ["field_rank", "ADP"], ["value", "Value"], ["per_game", "Per game"], ["exp_r1", "R1"], ["exp_total", "Total"], ["vorp", "VORP"], ["vorp_r1", "VORP R1"]];
  var on = {};
  BB.ranks.forEach(function (id, i) { on[id] = i + 1; });
  var html = "<table class=\"bb\"><tr><th></th>" + cols.map(function (c) { return "<th class=\"s" + (c[0] === BB.sort ? " on" : "") + (c[0] === "name" ? " l" : "") + "\" data-sort=\"" + c[0] + "\">" + c[1] + "</th>"; }).join("") + "</tr>";
  html += bbPool().map(function (p) {
    return "<tr" + (on[p.ud_id] ? " class=\"picked\"" : "") + "><td>" + (on[p.ud_id] ? "<span class=\"mine\">" + on[p.ud_id] + "</span>" : "<button type=\"button\" class=\"add\" data-add=\"" + p.ud_id + "\" aria-label=\"Add " + esc(p.name) + " to my ranks\">+</button>") + "</td>" +
      "<td>" + f0(p.vorp_rank) + "</td><td class=\"nm\">" + esc(p.name) + " <span class=\"team\">" + bbPos(p) + " · " + esc(p.abbr) + (p.seed <= 4 ? " · bye" : "") + "</span>" +
      (p.flag ? "<span class=\"note\">" + esc(p.flag) + "</span>" : "") + "</td>" +
      "<td>" + (p.adp == null ? "<span class=\"dim\">" + f0(p.field_rank) + "</span>" : f1(p.adp)) + "</td>" +
      "<td class=\"" + (p.value > 0 ? "up" : p.value < 0 ? "dn" : "") + "\">" + (p.value > 0 ? "+" : "") + f0(p.value) + "</td>" +
      "<td>" + f1(p.per_game) + "</td><td>" + f1(p.exp_r1) + "</td><td>" + f1(p.exp_total) + "</td><td>" + f1(p.vorp) + "</td><td>" + f1(p.vorp_r1) + "</td></tr>";
  }).join("");
  $("board").className = "bbwrap";
  $("board").innerHTML = html + "</table>";
}

function bbRenderRanks() {
  var n = { bye: 0 };
  $("bbCount").textContent = BB.ranks.length;
  $("bbList").innerHTML = BB.ranks.length ? BB.ranks.map(function (id, i) {
    var p = BB.byId[id];
    if (!p) return "";
    if (p.seed <= 4) n.bye++;
    return "<li draggable=\"true\" data-i=\"" + i + "\"><span class=\"rk\">" + (i + 1) + "</span>" +
      "<span class=\"who\"><span class=\"name\">" + esc(p.name) + "</span><span class=\"team\">" + bbPos(p) + " · " + esc(p.abbr) + (p.seed <= 4 ? " · bye" : "") + " · ADP " + (p.adp == null ? "–" : f1(p.adp)) + "</span></span>" +
      "<button type=\"button\" data-up=\"" + i + "\" aria-label=\"Move up\"" + (i === 0 ? " disabled" : "") + ">▲</button>" +
      "<button type=\"button\" data-down=\"" + i + "\" aria-label=\"Move down\"" + (i === BB.ranks.length - 1 ? " disabled" : "") + ">▼</button>" +
      "<button type=\"button\" data-del=\"" + i + "\" aria-label=\"Remove " + esc(p.name) + "\">✕</button></li>";
  }).join("") : "<li class=\"none\">Press + on a player to start your list.</li>";
  $("bbExport").disabled = !BB.ranks.length;
}

function bbRecompute() { bbCompute(DATA.players, BB.repl); bbRenderPool(); bbRenderRanks(); }

// ---------------------------------------------------------------- wiring
function bbInit() {
  DATA.players.forEach(function (p) { BB.byId[p.ud_id] = p; });
  BB.repl = bbLoad("cfp:repl", null) || JSON.parse(JSON.stringify(DATA.repl_rank));
  BB.ranks = bbLoad(bbRanksKey(), []).filter(function (id) { return BB.byId[id]; });
  var wr = $("posSeg").querySelector("button[data-pos=\"WR\"]");
  wr.textContent = "WR/TE";
  $("posSeg").querySelector("button[data-pos=\"TE\"]").hidden = true;
  $("bbTools").hidden = false; $("bbRanks").hidden = false; $("bbGrid").classList.add("on");
  $("bbTeam").innerHTML = "<option value=\"\">All teams</option>" + DATA.teams.map(function (t) { return "<option value=\"" + esc(t.abbr) + "\">" + t.seed + " " + esc(t.team) + "</option>"; }).join("");
  BB_GROUPS.forEach(function (g, i) { $("bbRepl" + i).value = BB.repl[g]; });
  bbRenderTeams(); bbRecompute();

  $("board").addEventListener("click", function (e) {
    var th = e.target.closest("th[data-sort]"), add = e.target.closest("button[data-add]");
    if (th) { BB.sort = th.dataset.sort; bbRenderPool(); }
    if (add) bbSetRanks(BB.ranks.concat([add.dataset.add]));
  });
  $("bbScope").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-scope]");
    if (!b) return;
    BB.scope = b.dataset.scope;
    Array.prototype.forEach.call(this.querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    bbRenderPool();
  });
  $("bbTeam").addEventListener("change", function () { BB.team = this.value; bbRenderPool(); });
  $("bbSearch").addEventListener("input", function () { BB.q = this.value; bbRenderPool(); });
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

  var list = $("bbList");
  list.addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.up != null) bbSetRanks(bbMove(BB.ranks, +b.dataset.up, +b.dataset.up - 1));
    else if (b.dataset.down != null) bbSetRanks(bbMove(BB.ranks, +b.dataset.down, +b.dataset.down + 1));
    else if (b.dataset.del != null) bbSetRanks(BB.ranks.filter(function (_, i) { return i !== +b.dataset.del; }));
  });
  list.addEventListener("dragstart", function (e) { var li = e.target.closest("li[data-i]"); if (li) { BB.drag = +li.dataset.i; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", li.dataset.i); } });
  list.addEventListener("dragover", function (e) { if (BB.drag != null && e.target.closest("li[data-i]")) e.preventDefault(); });
  list.addEventListener("drop", function (e) {
    var li = e.target.closest("li[data-i]");
    if (li && BB.drag != null) { e.preventDefault(); bbSetRanks(bbMove(BB.ranks, BB.drag, +li.dataset.i)); }
    BB.drag = null;
  });
  list.addEventListener("dragend", function () { BB.drag = null; });

  $("bbExport").addEventListener("click", function () {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([bbExportCsv(DATA.players, BB.ranks)], { type: "text/csv" }));
    a.download = "cfp_ranks_" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
    $("bbMsg").textContent = "Exported " + BB.ranks.length + " ranked, " + (DATA.players.length - BB.ranks.length) + " after them in ADP order.";
  });
  $("bbImportBtn").addEventListener("click", function () { $("bbImport").click(); });
  $("bbImport").addEventListener("change", function () {
    var f = this.files[0], self = this;
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      var res = bbParseImport(rd.result, DATA.players);
      self.value = "";
      if (!res.ranks.length) { $("bbMsg").textContent = "No players from this slate in that file."; return; }
      if (BB.ranks.length && !confirm("Replace your " + BB.ranks.length + " ranked players with the " + res.ranks.length + " in this file?")) return;
      bbSetRanks(res.ranks);
      $("bbMsg").textContent = "Imported " + res.ranks.length + " players" + (res.unknown ? " (" + res.unknown + " rows not on this slate skipped)" : "") + ".";
    };
    rd.readAsText(f);
  });
  $("bbClear").addEventListener("click", function () {
    if (BB.ranks.length && confirm("Remove all " + BB.ranks.length + " players from your ranks?")) { bbSetRanks([]); $("bbMsg").textContent = ""; }
  });

  // the day's ADP from the mirror, when it is newer than the build's
  fetch(BB_MIRROR + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (m) {
    if (!m || m.slate_id !== DATA.slate_id || !(m.snapshot_utc > DATA.adp_snapshot)) return;
    DATA.players.forEach(function (p) { p.adp = m.adp[p.ud_id] == null ? null : m.adp[p.ud_id]; });
    DATA.adp_snapshot = m.snapshot_utc;
    $("bbAdp").textContent = m.snapshot_utc;
    bbRecompute();
  }).catch(function () { /* no mirror file yet: the build's ADP stands */ });
}

if (typeof module !== "undefined") module.exports = { bbCompute: bbCompute, bbExportCsv: bbExportCsv, bbParseImport: bbParseImport, bbMove: bbMove, BB_UPLOAD_COLS: BB_UPLOAD_COLS };
