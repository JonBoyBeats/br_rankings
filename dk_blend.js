/* The source blend (2026-11-28, the operator; PROVISIONAL on the projection arm, analysis/cbb/dk/ideas.md).
 *
 * The operator's outside projection files (Gajewski's TSV, RotoWire's CSV) are picked in the browser and read here,
 * never uploaded or fetched: they are paid content and this page is public. Each player's blended DraftKings points:
 *   - the MEDIAN of the projections he has (ours fp_dk, each source's DK points); with two, their mean; ours alone: ours;
 *   - an in/out split (a projection under 8 minutes while another is at 10+), flagged "news: sources split on whether
 *     he plays" (an out is never averaged with a 25-minute projection): since 2026-11-30 the sources decide, ours left
 *     out: every source plays him (8+ min) -> the median of theirs; none does -> 0; they split -> 0.5 x the median of
 *     the ones that play him. (Before 2026-11-30: ours.)
 *   - Out players: ours.
 * The page scales its projection by blend / fp_dk (the Questionable gate and Mark-out minutes stay as they are); the
 * field's ownership keeps reading ours.
 *
 * The parsing and matching mirror battle-royale-research scripts/dk_source.py (read_source, match, match_nosalary),
 * whose blend() is this rule in Python; its tests check both give the same blend on the banked files.
 */
(function (root) {
  "use strict";
  var G5_LOW = 8, G5_HIGH = 10;
  var COLS = { name: ["player", "name", "playername"], team: ["team", "teamabbrev", "tm"], salary: ["salary", "sal", "dksalary"],
    pos: ["pos", "position"], opp: ["opp", "opponent"],
    fp: ["fpts", "fp", "dkpts", "dkfpts", "proj", "projection", "projpts", "points"], min: ["ttlmin", "min", "mins", "minutes", "projmin"],
    own: ["own", "ownpct", "pown", "projown", "ownership", "projectedownership"],
    pts: ["pts"], tov: ["tov", "to", "turnovers"], blk: ["blk", "blocks"], stl: ["stl", "steals"], reb: ["trb", "reb", "rebounds"],
    ast: ["ast", "assists"], tpm: ["3pt", "3pm", "tpm", "threes"] };
  var CATS = ["pts", "reb", "ast", "stl", "blk", "tov", "tpm"];
  var DKW = { pts: 1.0, tpm: 0.5, reb: 1.25, ast: 1.5, stl: 2.0, blk: 2.0, tov: -0.5 };

  function joinInitials(w) {
    var out = [], buf = "";
    w.forEach(function (x) {
      if (x.length === 1 && /[a-z]/.test(x)) { buf += x; return; }
      if (buf) { out.push(buf); buf = ""; }
      out.push(x);
    });
    if (buf) out.push(buf);
    return out;
  }
  function norm(s) {
    s = String(s == null ? "" : s).normalize("NFKD").replace(/[^\x00-\x7f]/g, "").toLowerCase();
    s = s.replace(/[^a-z0-9 ]+/g, " ").replace(/\b(jr|sr|ii|iii|iv|v)\b/g, " ");
    return joinInitials(s.split(/\s+/).filter(Boolean)).join(" ");
  }
  function key(h) { return String(h).toLowerCase().replace(/%/g, "pct").replace(/[^a-z0-9]+/g, ""); }
  function num(v) {
    if (v == null) return null;
    var t = String(v).replace(/%/g, "").replace(/,/g, "").trim();
    if (t === "") return null;
    var x = Number(t);
    return isFinite(x) ? x : null;
  }
  // a CSV line (quoted fields allowed) or a tab-split line
  function splitLine(l, d) {
    if (d === "\t") return l.split("\t");
    var out = [], cur = "", q = false;
    for (var i = 0; i < l.length; i++) {
      var c = l[i];
      if (q) { if (c === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === ",") { out.push(cur); cur = ""; }
      else cur += c;
    }
    out.push(cur);
    return out;
  }
  function readSource(text) {
    var lines = String(text).replace(/^﻿/, "").split(/\r\n|\r|\n/);
    while (lines.length && lines[lines.length - 1] === "") lines.pop();
    var head = lines.slice(0, 5).join("\n"), tabs = (head.match(/\t/g) || []).length, commas = (head.match(/,/g) || []).length;
    var d = tabs >= commas ? "\t" : ",";
    var rows = lines.map(function (l) { return splitLine(l, d); });
    var known = {}; Object.keys(COLS).forEach(function (f) { COLS[f].forEach(function (n) { known[n] = 1; }); });
    var h0 = 0;
    for (var i = 0; i < Math.min(10, rows.length); i++) {
      var r = rows[i], hasName = r.some(function (c) { return COLS.name.indexOf(key(c)) >= 0; }),
          nk = r.filter(function (c) { return known[key(c)]; }).length;
      if (hasName && nk >= 3) { h0 = i; break; }
    }
    rows = rows.slice(h0);
    var hdr = (rows[0] || []).map(key), col = {};
    Object.keys(COLS).forEach(function (f) {
      for (var j = 0; j < hdr.length; j++) if (COLS[f].indexOf(hdr[j]) >= 0 && col[f] == null) { col[f] = j; break; }
    });
    var out = [];
    rows.slice(1).forEach(function (r) {
      if (!r.length || !r.some(function (x) { return String(x).trim(); })) return;
      var g = function (f) { return col[f] != null && col[f] < r.length ? r[col[f]] : null; };
      var o = { name: g("name"), team: String(g("team") || "").trim(), salary: num(g("salary")), fp: num(g("fp")), min: num(g("min")), own: num(g("own")) };
      CATS.forEach(function (c) { o[c] = num(g(c)); });
      if (o.fp == null && o.pts != null) {
        var s = 0; Object.keys(DKW).forEach(function (c) { s += DKW[c] * (o[c] || 0); });
        o.fp = Math.round(s * 100) / 100; o.fp_from = "categories";
      }
      out.push(o);
    });
    return { rows: out, col: col };
  }

  // ids: [[dk id, normalized name, team, salary]]
  function teamAlias(src, ids) {
    var byName = {};
    ids.forEach(function (x) { (byName[x[1]] = byName[x[1]] || {})[x[2]] = 1; });
    var votes = {};
    src.forEach(function (r) {
      var ts = byName[norm(r.name)], k = ts && Object.keys(ts);
      if (k && k.length === 1) { var v = votes[r.team] = votes[r.team] || {}; v[k[0]] = (v[k[0]] || 0) + 1; }
    });
    var out = {};
    Object.keys(votes).forEach(function (st) {
      var best = null, n = 0;
      Object.keys(votes[st]).forEach(function (t) { if (votes[st][t] > n) { n = votes[st][t]; best = t; } });
      if (n >= 2) out[st] = best;
    });
    return out;
  }
  function matchNoSalary(src, ids) {
    var alias = teamAlias(src, ids), nt = {}, nm = {}, byTeam = {};
    ids.forEach(function (x) { nt[x[1] + "|" + x[2]] = x[0]; (nm[x[1]] = nm[x[1]] || []).push(x[0]); (byTeam[x[2]] = byTeam[x[2]] || []).push([x[0], x[1]]); });
    var out = {}, how = { "name+team": 0, "last name + initial, team": 0, "name only": 0, none: 0 };
    src.forEach(function (r) {
      var n = norm(r.name), t = alias[r.team], i = nt[n + "|" + t];
      if (!i && t && n) {
        var last = n.split(" ").pop(), c = (byTeam[t] || []).filter(function (p) { return p[1].split(" ").pop() === last && p[1][0] === n[0]; });
        i = c.length === 1 ? c[0][0] : null;
        if (i) { how["last name + initial, team"]++; out[i] = r; return; }
      }
      if (i) how["name+team"]++;
      else {
        var c2 = nm[n] || [];
        i = c2.length === 1 && !(r.team in alias) ? c2[0] : null;
        how[i ? "name only" : "none"]++;
      }
      if (i) out[i] = r;
    });
    return { map: out, how: how };
  }
  function match(src, ids) {
    if (!src.some(function (r) { return r.salary; })) return matchNoSalary(src, ids);
    var full = {}, loose = {};
    ids.forEach(function (x) { full[x[1] + "|" + x[2] + "|" + x[3]] = x[0]; (loose[x[1] + "|" + x[3]] = loose[x[1] + "|" + x[3]] || []).push(x[0]); });
    var out = {}, how = { full: 0, "name+salary": 0, none: 0 };
    src.forEach(function (r) {
      var n = norm(r.name), i = full[n + "|" + String(r.team).toUpperCase() + "|" + r.salary];
      if (i) how.full++;
      else { var c = loose[n + "|" + r.salary] || []; i = c.length === 1 ? c[0] : null; how[i ? "name+salary" : "none"]++; }
      if (i) out[i] = r;
    });
    return { map: out, how: how };
  }

  // a file's label: RotoWire by its name, else Gajewski when it carries DK points and salaries, else RotoWire-like
  function labelOf(fileName, parsed) {
    if (/rotowire/i.test(fileName || "")) return "rotowire";
    if (/gajewski|gaj/i.test(fileName || "")) return "gajewski";
    return parsed.col.fp != null && parsed.col.salary != null ? "gajewski" : "rotowire";
  }

  function median(v) { var s = v.slice().sort(function (a, b) { return a - b; }), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  // an in/out split (2026-11-30): the SOURCES decide, ours is left out (our in/out calls were the weakest). A source
  // "plays" him at 8+ minutes (G5_LOW). All sources play him: the median of their points; none does: 0; they split
  // among themselves: half the median of the ones that play him (a 50/50 might-play).
  function g5(srcs, us) {
    var ss = srcs.filter(function (s) { return s.fp != null && s.min != null; });
    if (!ss.length) return us.fp;
    var plays = ss.filter(function (s) { return s.min >= G5_LOW; }).map(function (s) { return s.fp; });
    if (!plays.length) return 0;
    var m = median(plays) * (plays.length === ss.length ? 1 : 0.5);
    return Math.round(m * 100) / 100;
  }
  // one player's blend: us = {min, fp}; srcs = [{min, fp}] (the sources that have him)
  function blendOne(us, srcs, out) {
    if (out) return { fp: us.fp, split: false };
    var all = [us].concat(srcs.filter(function (s) { return s.fp != null; }));
    var ms = all.map(function (s) { return s.min; }).filter(function (m) { return m != null; });
    if (ms.length >= 2 && Math.min.apply(null, ms) < G5_LOW && Math.max.apply(null, ms) >= G5_HIGH) return { fp: g5(srcs, us), split: true };
    if (all.length === 1) return { fp: us.fp, split: false };
    return { fp: Math.round(median(all.map(function (s) { return s.fp; })) * 100) / 100, split: false };
  }

  /* The source rules (2026-12-15, Jon: "build this now", over the freeze for these pieces; versions.csv proj-2026-12-15-src-rules;
     20 past slates 11-27 to 12-14, in-sample). PREVIOUS: blendOne above for every player (build without opts.rules true). Per player,
     us = {min, fp, gp, status}, gj / rw = the source's row ({min, fp}) or null:
       DK Out                                  ours (as before)
       1  out    GJ 0 and ours 8 or under (ours and GJ both 0 inside it)    -> 0, out of the pool (GJ 0 + RW 0 with ours
                 above 8 is not: rule 2 / 5)
       5  q0     DraftKings Questionable and GJ 0                             -> 0 (GJ's 0), out of the pool
       2  x      GJ under 6 minutes                                           -> out of the pool by default (one tap back),
                                                                               Proj by rule 3's formula
       3  gjmin  GJ 6 to under 15, or ours under 8 with GJ over 8, or under 5 games (our gp), GJ listing him
                                                                            -> GJ minutes x our points a minute; no rate of
                                                                               ours (no minutes): GJ's points x 0.87
       4  median GJ 15+                                                       -> the median of ours, GJ and RW (no split rule)
       -  GJ doesn't list him                                                 -> blendOne (ours and RW as before)
     flag (display): untagged, ours 15+ and GJ 0: a news check. gjOff: GJ lists him under 6 minutes (the sources knew;
     the page's Mark out then refits no teammate). battle-royale-research scripts/dk_source.py rules_one is the same rule. */
  var RULES = { outMax: 8, xMin: 6, gjLo: 6, gjHi: 15, splitUs: 8, splitGj: 8, gpMin: 5, noRate: 0.87, flagUs: 15 };
  function rulesOne(us, gj, rw) {
    var R = RULES, r2 = function (x) { return Math.round(x * 100) / 100; };
    if (us.status === "Out") return { fp: us.fp, rule: "dkout" };
    if (!gj || gj.min == null || gj.fp == null) { var b = blendOne(us, rw && rw.fp != null ? [rw] : [], false); return { fp: b.fp, split: b.split, rule: "nogj" }; }
    var um = us.min == null ? 0 : us.min, gm = gj.min, o = { gjOff: gm < R.xMin };
    if (um <= R.outMax && gm === 0) return Object.assign(o, { fp: 0, rule: "out", out: true });      // ours and GJ both 0 is inside this (Q1, 2026-12-15)
    if (us.status === "Questionable" && gm === 0) return Object.assign(o, { fp: 0, rule: "q0", out: true });
    if (!us.status && um >= R.flagUs && gm === 0) o.flag = true;
    var x = gm < R.xMin;
    if (x || (gm >= R.gjLo && gm < R.gjHi) || (um < R.splitUs && gm > R.splitGj) || (us.gp != null && us.gp < R.gpMin)) {
      var fp = um > 0 && us.fp != null ? gm * us.fp / um : gj.fp * R.noRate;
      return Object.assign(o, { fp: r2(fp), rule: x ? "x" : "gjmin", x: x });
    }
    var v = [us.fp, gj.fp].concat(rw && rw.fp != null ? [rw.fp] : []);
    return Object.assign(o, { fp: r2(median(v)), rule: "median" });
  }

  // rows: the page's players [{id, name, team, salary, min, fp_dk, status, gp}]; files: [{name, text}]; opts.rules true: the source rules, else PREVIOUS (the blend)
  // agreement (display only, 2026-11-30): dk_triangulate's groups. G1 = minutes range/mean <= 15% AND ppm range/mean
  // <= 10% over the sources listing him at 8+ min; the page's "3✓" badge needs G1 with all THREE (ours, GJ, RW).
  var MIN_AGREE = 0.15, PPM_AGREE = 0.10;
  function spread(xs) { var m = xs.reduce(function (a, b) { return a + b; }, 0) / xs.length; return m > 0 ? (Math.max.apply(null, xs) - Math.min.apply(null, xs)) / m : 0; }
  function classify(list) {
    var mins = list.map(function (s) { return s.min || 0; });
    if (Math.max.apply(null, mins) < G5_HIGH) return null;
    if (mins.some(function (m) { return m < G5_LOW; })) return { group: "G5", n: list.length };
    var v = list.filter(function (s) { return (s.min || 0) >= G5_LOW; });
    if (v.length < 2) return { group: "U", n: v.length };
    var ma = spread(v.map(function (s) { return s.min; })) <= MIN_AGREE + 1e-9,
        pa = spread(v.map(function (s) { return s.fp / s.min; })) <= PPM_AGREE + 1e-9;
    return { group: ma && pa ? "G1" : pa ? "G2" : ma ? "G3" : "G4", n: v.length };
  }

  function build(rows, files, opts) {
    var useRules = !!(opts && opts.rules === true);      // the page passes rulesOn(); every other caller keeps the blend
    var ids = rows.map(function (r) { return [String(r.id), norm(r.name), String(r.team || "").toUpperCase(), r.salary == null ? null : +r.salary]; });
    var bySrc = {}, report = [];
    (files || []).forEach(function (f) {
      var p = readSource(f.text), lab = labelOf(f.name, p), m = match(p.rows.map(function (r) { return Object.assign({}, r); }), ids);
      bySrc[lab] = m.map;
      report.push({ source: lab, file: f.name || "", rows: p.rows.length, matched: Object.keys(m.map).length, how: m.how });
    });
    var blend = {}, split = {}, changed = 0, agree = {}, group = {}, per = {}, rule = {}, out = {}, x = {}, flag = {}, gjOff = {};
    rows.forEach(function (r) {
      if (r.fp_dk == null) return;
      var srcs = [];
      Object.keys(bySrc).sort().forEach(function (s) { var x = bySrc[s][String(r.id)]; if (x) { srcs.push({ min: x.min, fp: x.fp }); (per[r.id] = per[r.id] || {})[s] = { min: x.min, fp: x.fp }; } });
      var us = { min: r.min == null ? null : +r.min, fp: +r.fp_dk }, b;
      if (useRules) {
        var pp = per[r.id] || {};
        b = rulesOne({ min: us.min, fp: us.fp, gp: r.gp == null ? null : +r.gp, status: r.status || null }, pp.gajewski || null, pp.rotowire || null);
        rule[r.id] = b.rule; if (b.out) out[r.id] = 1; if (b.x) x[r.id] = 1; if (b.flag) flag[r.id] = 1; if (b.gjOff) gjOff[r.id] = 1;
      } else b = blendOne(us, srcs, r.status === "Out");
      if (b.split) split[r.id] = 1;
      if (r.status !== "Out") {
        var c = classify([{ min: r.min == null ? 0 : +r.min, fp: +r.fp_dk }].concat(srcs.map(function (x) { return { min: x.min == null ? 0 : x.min, fp: x.fp || 0 }; })));
        if (c) { group[r.id] = c.group; if (c.group === "G1" && c.n === 3 && srcs.length === 2) agree[r.id] = 1; }
      }
      if (Math.abs(b.fp - r.fp_dk) >= 0.005) { blend[r.id] = b.fp; changed++; }
    });
    return { sources: report, blend: blend, split: split, changed: changed, splits: Object.keys(split).length,
             agree: agree, group: group, agrees: Object.keys(agree).length, per: per,
             rules: useRules, rule: rule, out: out, x: x, flag: flag, gjOff: gjOff };
  }

  /* What changed in a source's new file (2026-11-30, the operator: "every time I upload Gajewski or RotoWire stuff,
     summarize any big changes"; display only). files: the current set (the new file for `source` in it); prev: the file
     it replaced. On tonight's slate players only: IN -> OUT (8+ min to under 8), OUT -> IN, a player the new file
     drops (was 8+), and big moves: minutes |d| >= 5 or >= 25% of 10+; DK points |d| >= 4 or >= 20% of 5+. Each with
     the blend before and after and the agreement group before and after. Sorted: flips first, then |d blend|. */
  var BIG_MIN = 5, BIG_MIN_PCT = 0.25, BIG_FP = 4, BIG_FP_PCT = 0.20;
  function sameText(a, b) { var n = function (s) { return String(s || "").replace(/\r\n?/g, "\n").trim(); }; return n(a) === n(b); }
  function groupLabel(b, id) {
    if (b.split[id]) return "split";
    if (b.agree[id]) return "3✓";
    var g = b.group[id];
    return g === "G2" || g === "G3" || g === "G4" ? "mixed" : g === "G1" ? "agree" : "";
  }
  function compare(rows, files, source, prev) {
    var cur = (files || []).filter(function (f) { return labelOf(f.name, readSource(f.text)) === source; })[0];
    if (!cur) return null;
    var out = { source: source, at: cur.at || "", prevAt: prev ? prev.at || "" : "", rows: [], out: 0, back: 0, big: 0 };
    if (!prev) { out.first = true; return out; }
    if (sameText(prev.text, cur.text)) { out.identical = true; return out; }
    var bn = build(rows, files), bo = build(rows, files.map(function (f) { return f === cur ? prev : f; }));
    rows.forEach(function (r) {
      var o = bo.per[r.id] && bo.per[r.id][source], n = bn.per[r.id] && bn.per[r.id][source];
      if (!o && !n) return;
      var om = o ? o.min || 0 : null, nm = n ? n.min || 0 : null, flip = "";
      if (o && n) flip = om >= G5_LOW && nm < G5_LOW ? "out" : om < G5_LOW && nm >= G5_LOW ? "in" : "";
      else if (o && om >= G5_LOW) flip = "gone";
      else if (n && nm >= G5_LOW) flip = "in";
      var dm = o && n ? nm - om : 0, df = o && n ? (n.fp || 0) - (o.fp || 0) : 0;
      var bigMin = Math.abs(dm) >= BIG_MIN || (om >= 10 && Math.abs(dm) / om >= BIG_MIN_PCT);
      var bigFp = Math.abs(df) >= BIG_FP || (o && o.fp >= 5 && Math.abs(df) / o.fp >= BIG_FP_PCT);
      if (!flip && !bigMin && !bigFp) return;
      var bOld = bo.blend[r.id] != null ? bo.blend[r.id] : +r.fp_dk, bNew = bn.blend[r.id] != null ? bn.blend[r.id] : +r.fp_dk;
      out.rows.push({ id: String(r.id), name: r.name, team: r.team, salary: r.salary, flip: flip,
                      minOld: om, minNew: nm, fpOld: o ? o.fp : null, fpNew: n ? n.fp : null,
                      blendOld: bOld, blendNew: bNew, dBlend: Math.round((bNew - bOld) * 100) / 100,
                      groupOld: groupLabel(bo, r.id), groupNew: groupLabel(bn, r.id) });
      if (flip === "out" || flip === "gone") out.out++; else if (flip === "in") out.back++; else out.big++;
    });
    var rank = { out: 0, gone: 1, "in": 2, "": 3 };
    out.rows.sort(function (a, b) { return rank[a.flip] - rank[b.flip] || Math.abs(b.dBlend) - Math.abs(a.dBlend); });
    return out;
  }

  /* VA, the ownership arm's PROVISIONAL change (2026-12-01, the operator; ideas.md): the simulated field's raw ownership
     + c0 + b x features (chalk_team: live teammates the raw field owns coef.chalk%+, him included; big: last game's DK
     points >= DK average + coef.big_pts; q: Questionable; val_gj: Gajewski's DK points per $1k, ours where he has no
     row) on players the raw field owns coef.from%+, clipped at 0, then all scaled so the slate sums to 800. The same
     rule as battle-royale-research scripts/dk_own_va.py own_va (its tests check both agree). players {id: row};
     raw {id: own}; coef from the mirror's dk_cbb_own_va.json (coefficients only); gjFp {id: Gajewski's DK points}. */
  // the game total term (2026-12-03, own-2026-12-03-va-total; battle-royale-research dk_own_va.ou_centred): his game's
  // over/under minus the mean over the slate's games with a line, 0 where his game has none; nol = games without a line
  function ouCentred(players) {
    var games = {}, seen = {}, out = {}, n = 0, m = 0, nol = 0;
    Object.keys(players).forEach(function (k) { var r = players[k], g = r.game, ou = r.ou == null || r.ou === "" ? NaN : Number(r.ou);
      if (g == null) return; seen[g] = 1; if (isFinite(ou)) games[g] = ou; });
    Object.keys(games).forEach(function (g) { m += games[g]; n++; });
    m = n ? m / n : 0;
    Object.keys(seen).forEach(function (g) { if (!(g in games)) nol++; });
    Object.keys(players).forEach(function (k) { var g = players[k].game; out[k] = g in games ? games[g] - m : 0; });
    return { c: out, noLine: nol };
  }
  // Layer 1, the implied team total (the owner, 2026-12-09, over the ownership freeze; own-2026-12-10-va-total-imp;
  // battle-royale-research dk_own_va.team_imp / team_imp_shift, the same rule). imp = (game O/U - the team's own spread) / 2,
  // the spread negative for a favourite (O/U 150, -6 -> 78; the opponent at +6 -> 72); imp_c = imp - the mean of imp over
  // the slate's teams with a line (a team with no line: none, imp_c 0). After the VA terms and their clip, before the scale
  // to 800: adj = TEAM_IMP_COEF x imp_c ownership points for the team, spread over its live players (not Out, with a raw
  // ownership) in proportion to their ownership, own_i *= 1 + adj / team_own, each clipped at 0; a team with no line or
  // team_own 0 is left as it is. The coefficient is defined here only.
  var TEAM_IMP_COEF = 1.0;
  function teamImp(players) {
    var imp = {}, seen = {}, c = {}, n = 0, m = 0, nol = 0;
    Object.keys(players).forEach(function (k) { var r = players[k], t = r.team;
      if (t == null) return; seen[t] = 1;
      var ou = r.ou == null || r.ou === "" ? NaN : Number(r.ou), sp = r.spread == null || r.spread === "" ? NaN : Number(r.spread);
      if (isFinite(ou) && isFinite(sp)) imp[t] = (ou - sp) / 2; });
    Object.keys(imp).forEach(function (t) { m += imp[t]; n++; });
    m = n ? m / n : 0;
    Object.keys(imp).forEach(function (t) { c[t] = imp[t] - m; });
    Object.keys(seen).forEach(function (t) { if (!(t in imp)) nol++; });
    return { c: c, mean: m, noLine: nol };
  }
  function teamImpShift(players, own, live, coef) {
    var ic = teamImp(players).c, teamOwn = {}, b = coef == null ? TEAM_IMP_COEF : coef;
    Object.keys(live).forEach(function (k) { var t = players[k].team; teamOwn[t] = (teamOwn[t] || 0) + own[k]; });
    Object.keys(live).forEach(function (k) { var t = players[k].team;
      if (t in ic && teamOwn[t] > 0) own[k] = Math.max(0, own[k] * (1 + b * ic[t] / teamOwn[t])); });
    return own;
  }
  // The rest of the 12-10 stack (own-2026-12-10-va-stack; the owner via the hub, 2026-12-09, over the ownership freeze;
  // battle-royale-research reports/2026/cbb/own_study; dk_own_va.py gap_layer / nearly_out / value_floor / cap_own, the same
  // rules and constants). After layer 1: layer 2, the GJ value gap (players GJ lists: own x (1 + gap x (GJ value - our
  // value)), clipped at 0); layer 3, the nearly-out cut (a live player who is Questionable, or not listed by GJ while a GJ
  // file is loaded, keeps 40%; his team's live players not cut take the rest by own share, Out players none; a team all
  // cut keeps the loss and the scale returns it); the slate scaled to 800; the value floor on that slate (a live player GJ
  // lists: + floorCoef x (GJ value - floorFrom) own points where positive); scaled to 800 again; then capOwn at cap (80).
  // GJ lists him = his GJ DK points are there and not 0. Values are DK points per $1k of DK salary; ours is fp_dk.
  var STACK = { gap: 0.25, keep: 0.4, floorFrom: 3.0, floorCoef: 1.0, cap: 80 };
  function gjListed(gjFp, k) { return gjFp[k] != null && gjFp[k] !== 0; }
  function val(fp, sal) { return (fp || 0) / (sal / 1000); }
  function gapLayer(players, own, gjFp, info) {
    var n = 0;
    Object.keys(own).forEach(function (k) { var r = players[k] || {};
      if (gjListed(gjFp, k) && r.salary) { own[k] = Math.max(0, own[k] * (1 + STACK.gap * (val(gjFp[k], r.salary) - val(r.fp_dk, r.salary)))); n++; } });
    if (info) info.l2 = n;
    return own;
  }
  // gjCut (display only, 2026-12-10): if given, each player cut as not listed by GJ -> his ownership just before the cut, as a
  // share of that moment's slate scaled to 800 (the page names those at 5%+); changes no number
  function nearlyOut(players, own, live, gjFp, info, gjCut, keep) {      // keep: STACK.keep unless given (the field's-view set)
    keep = keep == null ? STACK.keep : keep;
    var loaded = Object.keys(gjFp).length > 0, cut = {}, teams = {}, nq = 0, ng = 0, s0 = 0;
    if (gjCut) Object.keys(own).forEach(function (k) { s0 += own[k]; });
    Object.keys(live).forEach(function (k) { var r = players[k];
      if (r.status === "Questionable" || (loaded && !gjListed(gjFp, k))) { cut[k] = 1; if (r.status === "Questionable") nq++; if (loaded && !gjListed(gjFp, k)) { ng++; if (gjCut) gjCut[k] = s0 > 0 ? own[k] * 800 / s0 : 0; } }
      (teams[r.team] = teams[r.team] || []).push(k); });
    Object.keys(teams).forEach(function (t) {
      var ix = teams[t], gone = 0, so = 0, oth = ix.filter(function (k) { return !cut[k]; });
      ix.forEach(function (k) { if (cut[k]) gone += own[k] * (1 - keep); });
      oth.forEach(function (k) { so += own[k]; });
      ix.forEach(function (k) { if (cut[k]) own[k] *= keep; });
      if (so > 0) oth.forEach(function (k) { own[k] *= 1 + gone / so; });
    });
    if (info) { info.l3 = Object.keys(cut).length; info.l3_q = nq; info.l3_gj = ng; }
    return own;
  }
  function valueFloor(players, own, live, gjFp, info, frm, coef) {      // frm / coef: STACK's unless given (the field's-view set)
    var n = 0; frm = frm == null ? STACK.floorFrom : frm; coef = coef == null ? STACK.floorCoef : coef;
    Object.keys(live).forEach(function (k) { var r = players[k];
      if (gjListed(gjFp, k) && r.salary) { var add = coef * (val(gjFp[k], r.salary) - frm); if (add > 0) { own[k] += add; n++; } } });
    if (info) info.floor = n;
    return own;
  }
  /* Step 6b, the GJ-outlier set-and-hold (own-2026-12-12-gj-outlier-sal; the owner via the hub, 2026-12-12; battle-royale-research
     research/gj_outliers/fit4.py, dk_own_va.py gj_outlier the same rule and constants). On the slate scaled to 800, after the value
     floor: gap = GJ FP - our fp_dk, gv = gap per $1k; both centred on their median over the players GJ projects above hiFp (of those
     GJ lists, with a salary). Effective gap e: under s1 the centred points gap; s1 to under s2 the centred value gap x 6 (points at
     $6K); s2 and up STAR x that. A live player GJ lists with GJ value >= vMin and e >= eMin targets K x (e + G0); where that is above
     his ownership he is lifted to it and held, the lifts scaled down together if their sum passes LMAX, and the others rescaled so
     the slate keeps its total. capOwn (80) after, as before. K null: no step. */
  var GJO = { hiFp: 15, s1: 6000, s2: 7500, vMin: 4.0, eMin: 2.0, K: 1.25, G0: 4.0, STAR: 0.33, LMAX: 33.5 };      // fit4, the hub 12-12 12:25Z (LMAX fixed)
  function median(a) { if (!a.length) return NaN; var b = a.slice().sort(function (x, y) { return x - y; }), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
  function gjOutlier(players, own, live, gjFp, info) {
    var G = GJO, gap = {}, gv = {}, hp = [], hv = [], lift = {}, held = {}, nq = 0, sum = 0, tot = 0, hs = 0, rest = 0;
    if (G.K == null) { if (info) { info.gjo = 0; info.gjo_lift = 0; } return own; }
    Object.keys(own).forEach(function (k) { var r = players[k] || {};
      if (!gjListed(gjFp, k) || !r.salary) return;
      gap[k] = gjFp[k] - (r.fp_dk || 0); gv[k] = gap[k] / r.salary * 1000;
      if (gjFp[k] > G.hiFp) { hp.push(gap[k]); hv.push(gv[k]); } });
    var mp = median(hp), mv = median(hv);
    Object.keys(live).forEach(function (k) { var r = players[k];
      if (!(k in gap)) return;
      var gp = gap[k] - mp, gvc = gv[k] - mv, e = r.salary < G.s1 ? gp : r.salary < G.s2 ? gvc * 6 : G.STAR * gvc * 6;
      if (!(val(gjFp[k], r.salary) >= G.vMin && e >= G.eMin)) return;
      nq++; var t = G.K * (e + G.G0);
      if (t > own[k]) { held[k] = 1; lift[k] = t - own[k]; sum += lift[k]; } });
    var f = G.LMAX != null && sum > G.LMAX ? G.LMAX / sum : 1;
    Object.keys(own).forEach(function (k) { tot += own[k]; });
    Object.keys(held).forEach(function (k) { own[k] += lift[k] * f; hs += own[k]; });
    Object.keys(own).forEach(function (k) { if (!held[k]) rest += own[k]; });
    var sc = rest > 0 ? Math.max(0, tot - hs) / rest : 0;
    Object.keys(own).forEach(function (k) { if (!held[k]) own[k] *= sc; });
    if (info) { info.gjo_q = nq; info.gjo = Object.keys(held).length; info.gjo_raw = sum; info.gjo_lift = sum * f; info.gjo_scale = sc; }
    return own;
  }
  function scale800(own) { var s = 0; Object.keys(own).forEach(function (k) { s += own[k]; }); s = s || 1; Object.keys(own).forEach(function (k) { own[k] *= 800 / s; }); return own; }
  // opts.outlier (true from own-2026-12-12-gj-outlier-sal, the page's day gate): step 6b after the floor (gjOutlier); absent or false: PREVIOUS
  // (own-2026-12-10-va-stack).
  // opts.imp === false: PREVIOUS (own-2026-12-03-va-total: no layer 1, no stack); otherwise the 12-10 stack (the live rule);
  // opts.layers === false: layer 1 only (analysis). opts.info, if given, gets each step's player count; opts.gjCut (display
  // only) gets layer 3's not-listed cuts with their ownership before it (nearlyOut).
  function ownVA(players, raw, coef, gjFp, opts) {
    var live = {}, teamN = {}, out = {}, tot = 0, ouc = coef.b && "ou_c" in coef.b ? ouCentred(players).c : {};
    Object.keys(raw).forEach(function (k) { var r = players[k]; if (r && r.status !== "Out" && raw[k] != null) live[k] = 1; });
    Object.keys(live).forEach(function (k) { if (raw[k] >= coef.chalk) { var t = players[k].team; teamN[t] = (teamN[t] || 0) + 1; } });
    Object.keys(raw).forEach(function (k) {
      var v = raw[k], r = players[k] || {};
      if (live[k] && v >= coef.from) {
        var sal = r.salary || 0, fp = sal ? (gjFp[k] != null ? gjFp[k] : (r.fp_dk || 0)) : 0, last = (r.last5 || [null])[(r.last5 || [null]).length - 1];
        var big = Array.isArray(last) && last.length > 2 && r.dk_avg != null && last[2] != null && last[2] >= r.dk_avg + (coef.big_pts != null ? coef.big_pts : 10);
        var x = { chalk_team: teamN[r.team] || 0, big: big ? 1 : 0, q: r.status === "Questionable" ? 1 : 0, val_gj: sal ? fp / (sal / 1000) : 0, ou_c: ouc[k] || 0 };
        v = coef.c0; Object.keys(coef.b).forEach(function (t) { v += coef.b[t] * (x[t] || 0); }); v = Math.max(0, raw[k] + v);
      }
      out[k] = v;
    });
    var info = opts && opts.info;
    if (!opts || opts.imp !== false) {
      teamImpShift(players, out, live);
      if (info) { var ic = teamImp(players).c; info.l1 = Object.keys(live).filter(function (k) { return players[k].team in ic; }).length; }
      if (!opts || opts.layers !== false) {
        var loaded = Object.keys(gjFp).length > 0, st = (opts && opts.stack) || {};      // opts.stack: the field's-view set's layers (gap, keep, floor_from, floor_coef)
        if (loaded && st.gap !== false) gapLayer(players, out, gjFp, info);
        nearlyOut(players, out, live, gjFp, info, opts && opts.gjCut, st.keep);
        if (loaded) { scale800(out); valueFloor(players, out, live, gjFp, info, st.floor_from, st.floor_coef); }
        if (loaded && opts && opts.outlier) { scale800(out); gjOutlier(players, out, live, gjFp, info); }     // step 6b (2026-12-12)
      }
    }
    Object.keys(out).forEach(function (k) { tot += out[k]; });
    var s = tot || 1; Object.keys(out).forEach(function (k) { out[k] = Math.round(out[k] * 800 / s * 100) / 100; });
    return out;
  }

  // the ownership cap (2026-12-03 hotfix, the operator): VA's scale to 800 put a 3-game slate's chalk over 100%
  // (Dalton 109%). No player above cap (85%: the most any player has been owned in our 116 real standings files,
  // the tiny-field contests aside, is 80.7%); the excess goes to the others in proportion to their ownership, capping
  // again where that pushes one over, so the slate still sums to its total when it can.
  var OWN_CAP = 85;
  function capOwn(own, cap) {
    cap = cap == null ? OWN_CAP : cap;
    var out = Object.assign({}, own), keys = Object.keys(out), total = 0, fixed = {};
    keys.forEach(function (k) { total += out[k] || 0; });
    for (var it = 0; it < keys.length; it++) {
      var over = keys.filter(function (k) { return !fixed[k] && out[k] > cap; });
      if (!over.length) break;
      over.forEach(function (k) { out[k] = cap; fixed[k] = 1; });
      var free = keys.filter(function (k) { return !fixed[k]; }), fs = 0, left = total - cap * Object.keys(fixed).length;
      free.forEach(function (k) { fs += out[k] || 0; });
      if (fs <= 0) break;
      free.forEach(function (k) { out[k] = (out[k] || 0) * left / fs; });
    }
    keys.forEach(function (k) { out[k] = Math.round(Math.min(out[k], cap) * 100) / 100; });
    return out;
  }

  var api = { norm: norm, readSource: readSource, match: match, blendOne: blendOne, rulesOne: rulesOne, RULES: RULES, build: build, classify: classify, labelOf: labelOf, compare: compare, sameText: sameText, ownVA: ownVA, GJO: GJO, gjOutlier: gjOutlier, teamImp: teamImp, teamImpShift: teamImpShift, TEAM_IMP_COEF: TEAM_IMP_COEF, STACK: STACK, gjListed: gjListed, gapLayer: gapLayer, nearlyOut: nearlyOut, valueFloor: valueFloor, capOwn: capOwn, OWN_CAP: OWN_CAP, ouCentred: ouCentred, G5_LOW: G5_LOW, G5_HIGH: G5_HIGH };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DKBlend = api;
})(this);
