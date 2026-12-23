// Late swap (dk_swap.js), the pieces without a page: the parsers, the slot-lock and validation rules.
// Fixtures: tests/swap_fixture (scripts/dk_swap_fixture.py: the 11-18 main slate, 157033, at the study's break 2, the
// decision at the 02:00Z tip with the 00:30Z and 01:00Z games started).
//   node tests/dk_swap.js
const fs = require("fs"), path = require("path");
const W = require(path.join(__dirname, "..", "dk_swap.js"));
const FIX = path.join(__dirname, "swap_fixture");
const C = JSON.parse(fs.readFileSync(path.join(FIX, "cards_157033.json"), "utf8"));
const by = {}; Object.entries(C.players).forEach(([id, r]) => { by[id] = Object.assign({ id }, r); });
const rows = Object.values(by), TIP = C.tip, started = id => (by[id] && by[id].game_start || "9") < TIP;
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }

// --- 1. parsers ---
const st = W.parseStandings(fs.readFileSync(path.join(FIX, "standings_157033_break2.csv"), "utf8"));
const e1 = st.entries[0];
check("standings: every entry, 8 slots each, the hidden players null, the user without the (k/n) count",
      st.entries.length === 528 && st.entries.every(e => e.slots.length === 8) && e1.user === "dbaggot3" && e1.entryId === "5343857091" &&
      e1.slots.filter(s => s.name === null).length === 2 && e1.slots.every(s => s.name === null || started(rows.find(r => r.name === s.name).id)),
      JSON.stringify(e1));
const ownNames = Object.keys(st.own);
check("standings: ownership for started players only, summed over a player's slot rows",
      ownNames.length > 0 && ownNames.every(n => started(rows.find(r => r.name === n).id)) && Math.abs(st.own["William Berg"] - (69.89 + 6.06)) < 0.01,
      JSON.stringify(ownNames.slice(0, 5)));
check("standings: a file that isn't one is refused", !!W.parseStandings("a,b\n1,2").error);
check("lineup cell: LOCKED, blank and missing slots read as hidden",
      JSON.stringify(W.lineupSlots("F A B F LOCKED G C D UTIL")) === JSON.stringify([{ slot: "F", name: "A B" }, { slot: "F", name: null }, { slot: "G", name: "C D" }, { slot: "UTIL", name: null }]));
const en = W.parseEntries(fs.readFileSync(path.join(FIX, "DKEntries_fake.csv"), "utf8"));
check("entries file: rows, contest, the 8 ids in slot order, DraftKings' (LOCKED) read as started",
      !en.error && en.rows.length === 3 && en.rows[0].contestId === "197938363" && en.rows.every(r => r.ids.every(id => by[id])) &&
      en.rows.every(r => r.ids.every((id, k) => r.locked[k] === started(id))), JSON.stringify(en.rows[0]));
check("entries file: a bare id and a name (id) cell both read; another file is refused",
      W.cellId("44995190") === "44995190" && W.cellId("Miles Sadler (44995190) (LOCKED)") === "44995190" && W.cellId("") === null && !!W.parseEntries("x,y\n").error);
const names = [...new Set(st.entries.flatMap(e => e.slots.map(s => s.name)).filter(Boolean))];
const mt = W.matchNames(names, rows);
check("names: every revealed standings name matches one card", mt.unknown.length === 0 && mt.ambiguous.length === 0 && Object.keys(mt.ids).length === names.length,
      JSON.stringify([mt.unknown, mt.ambiguous]));
const twin = rows.concat([{ id: "x1", name: "William Berg", team: "ZZZ" }]);
const mt2 = W.matchNames(["William Berg", "Nobody Here", "colben  landrew"], twin);
check("names: two cards with the name -> ambiguous (refused), none -> unknown, case / spacing -> matched",
      mt2.ambiguous[0] === "William Berg" && mt2.unknown[0] === "Nobody Here" && mt2.ids["colben  landrew"] === rows.find(r => r.name === "Colben Landrew").id, JSON.stringify(mt2));

// --- 2. the rules ---
const L = en.rows[0].ids.slice(), openK = L.map((id, k) => started(id) ? -1 : k).filter(k => k >= 0);
const v0 = W.validate(L, L, by, started);
check("rules: the entry as it stands is valid", v0.ok, JSON.stringify(v0.errors));
// an unstarted, eligible, affordable player for one open slot
const sal = ids => ids.reduce((t, id) => t + by[id].salary, 0);
const k0 = openK[0], room = W.CAP - sal(L) + by[L[k0]].salary;
const sub = rows.find(r => !started(r.id) && L.indexOf(r.id) < 0 && W.fits(W.SLOTS[k0], r) && r.salary <= room);
const L1 = L.slice(); L1[k0] = sub.id;
check("rules: an unstarted slot swapped for an unstarted, eligible player within the cap is valid", W.validate(L, L1, by, started).ok,
      JSON.stringify(W.validate(L, L1, by, started).errors));
const ks = L.findIndex(started), L2 = L.slice(); L2[ks] = sub.id;
check("rules: swapping out a started player is refused", !W.validate(L, L2, by, started).ok && /must stay/.test(W.validate(L, L2, by, started).errors.join()));
const L3 = L.slice(), ks2 = L.findIndex((id, k) => started(id) && k !== ks && W.fits(W.SLOTS[ks], by[id]) && W.fits(W.SLOTS[k], by[L[ks]]));
if (ks2 >= 0) { L3[ks] = L[ks2]; L3[ks2] = L[ks]; }
check("rules: two started players trading slots is refused (each must stay in his exact slot)", ks2 >= 0 && !W.validate(L, L3, by, started).ok, String(ks2));
const inStarted = rows.find(r => started(r.id) && L.indexOf(r.id) < 0 && W.fits(W.SLOTS[k0], r)), L4 = L.slice(); L4[k0] = inStarted.id;
check("rules: a started player brought into an open slot is refused", !W.validate(L, L4, by, started).ok && /can't move into/.test(W.validate(L, L4, by, started).errors.join()));
const dear = rows.filter(r => !started(r.id) && L.indexOf(r.id) < 0 && W.fits(W.SLOTS[k0], r)).sort((a, b) => b.salary - a.salary)[0], L5 = L.slice(); L5[k0] = dear.id;
const v5 = W.validate(L, L5, by, started);
check("rules: over the cap is refused", sal(L5) <= W.CAP || (!v5.ok && /over \$50,000/.test(v5.errors.join())), sal(L5) + " " + JSON.stringify(v5.errors));
const L6 = L.slice(); L6[openK[0]] = L[openK[1]];
check("rules: a player twice is refused", openK.length > 1 && !W.validate(L, L6, by, started).ok && /twice/.test(W.validate(L, L6, by, started).errors.join()));
const gSlot = openK.find(k => W.SLOTS[k] === "G") ?? openK.find(k => W.SLOTS[k] === "F");
const misfit = rows.find(r => !started(r.id) && L.indexOf(r.id) < 0 && !W.fits(W.SLOTS[gSlot], r)), L7 = L.slice(); L7[gSlot] = misfit.id;
check("rules: a player in a slot he can't play is refused", !W.validate(L, L7, by, started).ok && /can't play/.test(W.validate(L, L7, by, started).errors.join()));
check("rules: an unknown id and a short lineup are refused", !W.validate(L, L.slice(0, 7), by, started).ok && !W.validate(L, L.slice(0, 7).concat(["123"]), by, started).ok);
// arrangeOpen: started players keep their slots; the latest-tipping unstarted players go to UTIL where positions allow
const A = W.arrangeOpen(L, by, started);
const utilOpen = [6, 7].filter(k => !started(L[k]));
const tip = id => Date.parse(by[id].game_start);
const lateOK = A && utilOpen.every(k => A.every((id, j) => started(id) || j >= 6 || tip(id) <= tip(A[k]) || !W.fits(W.SLOTS[k], by[id])));
check("rules: arrangeOpen keeps every started player in his slot, stays valid, and puts the latest tips in the open UTIL slots",
      !!A && L.every((id, k) => !started(id) || A[k] === id) && W.validate(L, A, by, started).ok && lateOK, JSON.stringify(A));
const Lg = L.slice(); const nonG = rows.filter(r => !started(r.id) && L.indexOf(r.id) < 0 && !/(^|\/)G(\/|$)/.test(r.roster)).slice(0, 8);
check("rules: arrangeOpen gives null when the open players can't fill the open slots",
      W.arrangeOpen(Lg.map((id, k) => started(id) ? id : null).map((id, k) => id || (W.SLOTS[k] === "G" && nonG[k] ? nonG[k].id : Lg[k])), by, started) === null ||
      !openK.some(k => W.SLOTS[k] === "G"), "");

// --- 3. live points ---
const PL = JSON.parse(fs.readFileSync(path.join(FIX, "plays_401920515.json"), "utf8")).plays;
const EXP = JSON.parse(fs.readFileSync(path.join(FIX, "sofar_expected.json"), "utf8"));
const e2d = {}; rows.forEach(r => { if (r.espn) e2d[String(r.espn)] = r.id; });
const same = Object.keys(EXP).every(t => { const g = W.soFar(PL, Date.parse(t), e2d), x = EXP[t];
  return g.done === x.done && Math.abs(g.left - x.left) < 1e-9 && Object.keys(x.pts).length === Object.keys(g.pts).length &&
         Object.keys(x.pts).every(id => Math.abs(g.pts[id] - x.pts[id]) < 1e-9); });
check("live points: soFar gives the study's so_far exactly (points, share left, done) at 01:00Z, 02:00Z and after the final", same,
      JSON.stringify(Object.keys(EXP).map(t => [t, W.soFar(PL, Date.parse(t), e2d).left, EXP[t].left])));
const fin = W.soFar(PL, Date.parse("2026-11-19T04:00Z"), e2d);
const box = {}; fs.readFileSync(path.join(__dirname, "..", "analysis", "cbb", "dk", "2026-11-18_157033.csv"), "utf8").trim().split(/\r?\n/).slice(1).forEach(l => {
  const c = W.parseCsv(l)[0], h = W.parseCsv(fs.readFileSync(path.join(__dirname, "..", "analysis", "cbb", "dk", "2026-11-18_157033.csv"), "utf8").split(/\r?\n/)[0])[0];
  box[c[h.indexOf("dk_id")]] = +c[h.indexOf("actual_dk")]; });
const ids = Object.keys(fin.pts), close = ids.filter(id => Math.abs(fin.pts[id] - box[id]) <= 0.5).length;
check("live points: at the final whistle the play-by-play matches the box score (within 0.5 for at least 90% of the game's players)",
      ids.length >= 15 && close / ids.length >= 0.9, close + " of " + ids.length);
const mid = W.soFar(PL, Date.parse("2026-11-19T02:00Z"), e2d);
check("live points: mid-game, points so far below the final and a share of regulation left", !mid.done && mid.left > 0.2 && mid.left < 0.8 &&
      ids.every(id => (mid.pts[id] || 0) <= fin.pts[id] + 2), JSON.stringify([mid.left]));
const ls = W.liveState(by, { "401920515": PL }, Date.parse(TIP));
const ku = rows.filter(r => r.event === "401920515"), wich = rows.filter(r => r.event === "401911232"), late = rows.filter(r => r.game_start > TIP);
check("live state at the 02:00Z tip: the in-progress game's players carry points and its share left; a started game without play-by-play counts as unknown (points null, the whole game simulated); unstarted games are absent",
      ku.every(r => ls.pts[r.id] != null && Math.abs(ls.left[r.id] - mid.left) < 1e-9) && wich.every(r => ls.pts[r.id] === null && ls.left[r.id] === 1) &&
      ls.unknown.join() === "401911232" && late.every(r => !(r.id in ls.pts)), JSON.stringify(ls.unknown));

// a started player with no ESPN id (2026-11-24, the late-swap calibration: he counted 0 so far): found by name in the
// game's box score athletes; with no single name match, listed in nolive (the page names him) and still 0
const kuTop = ku.filter(r => r.espn).sort((x, y) => (ls.pts[y.id] || 0) - (ls.pts[x.id] || 0))[0];
const by2 = Object.assign({}, by); by2[kuTop.id] = Object.assign({}, by[kuTop.id], { espn: "" });
const ros = { "401920515": ku.filter(r => r.espn).map(r => ({ id: String(r.espn), name: r.name, jersey: "", team: "" })) };
const lsNo = W.liveState(by2, { "401920515": PL }, Date.parse(TIP));
const lsName = W.liveState(by2, { "401920515": PL }, Date.parse(TIP), ros);
const dup = { "401920515": ros["401920515"].concat([{ id: "999999", name: kuTop.name, jersey: "", team: "" }]) };
const lsDup = W.liveState(by2, { "401920515": PL }, Date.parse(TIP), dup);
const ath = W.athletes({ boxscore: { players: [{ team: { abbreviation: "KU" }, statistics: [{ athletes: [{ athlete: { id: 7, displayName: "A B", jersey: "3" } }] }] }] } });
check("live points: a started player with no ESPN id gets his real points from the box score's names (same as by id); with no single match he is listed in nolive at 0",
      ls.pts[kuTop.id] > 0 && lsName.pts[kuTop.id] === ls.pts[kuTop.id] && lsName.nolive.length === 0 &&
      lsNo.nolive.indexOf(kuTop.id) >= 0 && lsNo.pts[kuTop.id] === 0 && lsDup.nolive.indexOf(kuTop.id) >= 0 &&
      ath.length === 1 && ath[0].id === "7" && ath[0].team === "KU" && ath[0].jersey === "3", JSON.stringify([kuTop.name, ls.pts[kuTop.id], lsName.pts[kuTop.id], lsNo.nolive]));

// no ESPN live stats (2026-12-12, the hub: GT@UF mid-game, plays 0 and an empty box score): a started game with no plays takes
// its players' points from the loaded standings' FPTS (0 if not listed) and its share left from the header's clock; without FPTS, unknown
const wf = {}; wich.slice(0, 3).forEach((r, i) => { wf[r.id] = 10 + i; });
const gst = { "401911232": { period: 2, clock: "18:17", done: false, state: "in" } };
const lsF = W.liveState(by, { "401920515": PL }, Date.parse(TIP), null, { fpts: wf, gstat: gst });
const lsG = W.liveState(by, { "401920515": PL }, Date.parse(TIP), null, { fpts: {}, gstat: gst });
const lfW = (40 - (20 + (20 - (18 + 17 / 60)))) / 40;
check("no live stats: a started game without plays takes the standings' FPTS as points so far (0 for players not listed) and the share left from ESPN's header clock; with no FPTS it stays unknown",
      wich.length > 3 && wich.every(r => lsF.pts[r.id] === (wf[r.id] != null ? wf[r.id] : 0) && Math.abs(lsF.left[r.id] - lfW) < 1e-9) &&
      lsF.fpts.join() === "401911232" && lsF.unknown.length === 0 && ku.every(r => lsF.pts[r.id] === ls.pts[r.id]) &&
      lsG.unknown.join() === "401911232" && lsG.fpts.length === 0 && wich.every(r => lsG.pts[r.id] === null),
      JSON.stringify([lfW, wich.map(r => [lsF.pts[r.id], lsF.left[r.id]]).slice(0, 4), lsF.fpts, lsG.unknown]));
check("headerLeft: final 0, pregame 1, 1st half 10:00 0.75, 2nd half 18:17 as elapsed gives, overtime 0.03",
      W.headerLeft({ done: true }) === 0 && W.headerLeft({ state: "pre" }) === 1 && Math.abs(W.headerLeft({ period: 1, clock: "10:00" }) - 0.75) < 1e-9 &&
      Math.abs(W.headerLeft(gst["401911232"]) - lfW) < 1e-9 && W.headerLeft({ period: 3, clock: "2:00" }) === 0.03,
      JSON.stringify([W.headerLeft({ period: 1, clock: "10:00" }), W.headerLeft(gst["401911232"]), W.headerLeft({ period: 3, clock: "2:00" })]));

// --- 4. the hidden field ---
const pre = C.own, hiddenIds = rows.filter(r => !started(r.id) && r.status !== "Out").map(r => r.id);
const mass = W.hiddenMass(st.entries), nulls = st.entries.reduce((t, e) => t + e.slots.filter(x => x.name === null).length, 0);
const ho = W.hiddenOwn(pre, hiddenIds, mass), hsum = Object.values(ho).reduce((a, b) => a + b, 0);
check("hidden ownership: the mass is 100 x hidden slots / entries, and the hidden players' scaled ownership sums to it in proportion to ours",
      Math.abs(mass - 100 * nulls / st.entries.length) < 1e-9 && mass > 100 && mass < 700 && Math.abs(hsum - mass) < 1e-6 &&
      hiddenIds.filter(id => pre[id] > 0).every(id => Math.abs(ho[id] / pre[id] - mass / hiddenIds.reduce((t, i) => t + (pre[i] || 0), 0)) < 1e-9), mass.toFixed(1));
// the real entries' hidden slots, drawn: eligible, no duplicates, within the salary left
let rs = 7; const rnd = () => { rs = (rs * 16807) % 2147483647; return rs / 2147483647; };
const pool = hiddenIds.map(id => by[id]), stats = {}, nameId = mt.ids;
let bad = [], over = 0, n = 0;
const freq = {};
st.entries.slice(0, 200).forEach(e => {
  const open = e.slots.filter(x => x.name === null).map(x => x.slot), have = e.slots.filter(x => x.name).map(x => nameId[x.name]);
  const left = W.CAP - have.reduce((t, id) => t + by[id].salary, 0);
  for (let k = 0; k < 5; k++) {
    const f0 = stats.fallback || 0, d = W.fieldDraw(rnd, open, left, pool, ho, stats); n++;
    if (!d) { bad.push("null"); continue; }
    if (new Set(d.concat(have)).size !== d.length + have.length) bad.push("dup");
    if (!d.every((id, j) => W.fits(open[j], by[id]) && !started(id))) bad.push("slot");
    if ((stats.fallback || 0) === f0 && d.reduce((t, id) => t + by[id].salary, 0) > left) over++;
    d.forEach(id => { freq[id] = (freq[id] || 0) + 1; });
  }
});
check("field draws: every hidden slot filled with an eligible, unstarted player, none twice, within the salary left (fallbacks aside), the fallbacks counted",
      !bad.length && over === 0 && stats.draws === n && (stats.fallback || 0) / n < 0.05, JSON.stringify({ bad: bad.slice(0, 3), over, n, fallback: stats.fallback || 0 }));
const top = Object.keys(ho).sort((a, b) => ho[b] - ho[a])[0], low = Object.keys(ho).filter(id => ho[id] > 0).sort((a, b) => ho[a] - ho[b])[0];
check("field draws: ownership-weighted (the most-owned hidden player drawn far more than the least)", (freq[top] || 0) > 5 * (freq[low] || 0) + 5, JSON.stringify([freq[top], freq[low]]));
const fb = {}; const tight = W.fieldDraw(rnd, ["G", "F", "UTIL"], 7000, pool, ho, fb);
check("field draws: with too little salary for any fill, the fallback fills the slots anyway (eligible, no duplicates) and is counted",
      fb.fallback === 1 && tight && new Set(tight).size === 3 && tight.every((id, j) => W.fits(["G", "F", "UTIL"][j], by[id])), JSON.stringify([fb, tight]));

// --- 5. the proposer: the study's own inputs (11-18, contest 197938363, break 2), its scores and its pick reproduced ---
const RP = JSON.parse(fs.readFileSync(path.join(FIX, "replay_157033_break2.json"), "utf8"));
const stR = {}; RP.started.forEach(id => { stR[id] = 1; });
const drawsR = {}; Object.entries(RP.imps).forEach(([e, v]) => { drawsR[+e] = v; });
const BR = W.board({ ids: RP.ids, nights: RP.nights, started: stR, base: RP.base, left: RP.left, lineups: RP.lineups, mine: RP.mine, draws: drawsR, table: RP.table });
const byR = {}; Object.entries(RP.cards).forEach(([id, r]) => { byR[id] = Object.assign({ id }, r); });
const poolR = RP.hidden.filter(id => byR[id].status !== "Out");
const eR = RP.mine[0], luR = RP.lineups[eR], cands = RP.cands[String(eR)];
// a standings lineup (F F F G G G UTIL UTIL, as the export lists it) in DraftKings' entries-file order (G G G F F F UTIL UTIL)
const toSlots = lu => ["G", "F", "UTIL"].flatMap(s_ => lu.filter(x => x[0] === s_).map(x => x[1]));
const sw = W.swaps(luR, stR, poolR, byR);
const key = x => x ? x.join(">") : "keep";
const studyKeys = cands.slice(1).map(c => key(c.swap)).sort(), jsKeys = sw.map(c => key(c.swap)).sort();
check("proposer: the same single-swap candidates as the study (" + cands.length + " with keep)", JSON.stringify(studyKeys) === JSON.stringify(jsKeys),
      studyKeys.length + " vs " + jsKeys.length);
let worst = 0;
cands.forEach(c => { const ids = c.swap ? luR.map(x => x[1] === c.swap[0] ? c.swap[1] : x[1]) : luR.map(x => x[1]); const sc = BR.score(eR, ids);
  worst = Math.max(worst, Math.abs(sc.ev - c.ev), 100 * Math.abs(sc.top1 - c.top1), 100 * Math.abs(sc.cash - c.cash)); });
check("proposer: every candidate's expected payout, top-1% and cash rates as the study scored them (within $0.50 / 0.5 point)", worst <= 0.5, "worst " + worst.toFixed(3));
console.log("  (largest gap to the study over the " + cands.length + " candidates: " + worst.toFixed(4) + ")");
const pr = W.propose(BR, eR, luR, stR, poolR, byR, 1), want = RP.picks.ev[String(eR)].swap;
check("proposer: one swap per entry picks the study's expected-payout swap", key(pr.steps[0] && pr.steps[0].swap) === key(want), key(pr.steps[0] && pr.steps[0].swap) + " vs " + key(want));
const pr2 = W.propose(BR, eR, luR, stR, poolR, byR, 2);
check("proposer: a second swap only on top of the first and only when it adds expected payout; every step's lineup valid",
      key(pr2.steps[0].swap) === key(want) && (pr2.steps.length === 1 || pr2.steps[1].score.ev > pr2.steps[0].score.ev) &&
      pr2.steps.every(st_ => { const isSt = id => !!stR[id], before = toSlots(luR), after = toSlots(luR.map(x => [x[0], st_.ids[luR.indexOf(x)]]));
        const A = W.arrangeOpen(after, byR, isSt); return !!A && W.validate(before, A, byR, isSt).ok; }),
      JSON.stringify(pr2.steps.map(x => [x.swap, x.score.ev.toFixed(2)])));

// --- 6. the export ---
const raw = fs.readFileSync(path.join(FIX, "DKEntries_fake.csv"), "utf8"), ENT = W.parseEntries(raw);
const r0 = ENT.rows[0], open0 = r0.ids.map((id, k) => started(id) ? -1 : k).filter(k => k >= 0);
const ko = open0[0], roomE = W.CAP - sal(r0.ids) + by[r0.ids[ko]].salary;
const inE = rows.find(r => !started(r.id) && r0.ids.indexOf(r.id) < 0 && r.status !== "Out" && W.fits(W.SLOTS[ko], r) && r.salary <= roomE);
const next0 = W.applySwaps(r0.ids, [[r0.ids[ko], inE.id]], by, started);
const ex = W.exportEntries(ENT, { [r0.entryId]: next0 }, by, started);
const back = ex.csv && W.parseEntries(ex.csv);
const b0 = back && back.rows.find(r => r.entryId === r0.entryId);
check("export: the edited entry's swap made and re-seated, its started cells byte for byte, the other entries and the header as read, and the file parses back",
      !!ex.csv && ex.n === 1 && !!b0 && JSON.stringify(b0.ids) === JSON.stringify(next0) && b0.ids.indexOf(inE.id) >= 0 &&
      r0.cells.every((c, k) => !started(r0.ids[k]) || b0.cells[k] === c) && back.rows.slice(1).every((r, j) => JSON.stringify(r.cells) === JSON.stringify(ENT.rows[j + 1].cells)) &&
      ex.csv.split("\r\n")[0] === raw.split(/\r?\n/)[0], JSON.stringify(ex.errors));
const exSame = W.exportEntries(ENT, {}, by, started);
check("export: with no edits the file comes back line for line", exSame.csv.trim().split("\r\n").join("\n") === raw.trim().split(/\r?\n/).join("\n"));
const badMove = r0.ids.slice(), ksE = r0.ids.findIndex(started), koE = open0[0]; badMove[ksE] = inE.id;
const exBad = W.exportEntries(ENT, { [r0.entryId]: badMove, [ENT.rows[1].entryId]: ENT.rows[1].ids }, by, started);
check("export: an edit taking out a started player refuses the whole file and names the entry", exBad.csv === null && exBad.errors.length === 1 && exBad.errors[0].indexOf(r0.entryId) >= 0 && /must stay/.test(exBad.errors[0]), JSON.stringify(exBad.errors));
const dearE = rows.filter(r => !started(r.id) && r0.ids.indexOf(r.id) < 0 && W.fits(W.SLOTS[ko], r)).sort((a, b) => b.salary - a.salary)[0], over0 = r0.ids.slice(); over0[ko] = dearE.id;
const exOver = W.exportEntries(ENT, { [r0.entryId]: over0 }, by, started);
check("export: an edit over the cap is refused", sal(over0) <= W.CAP || (exOver.csv === null && /over \$50,000/.test(exOver.errors.join())), sal(over0) + " " + JSON.stringify(exOver.errors));
check("export: applySwaps keeps every started player in his slot", next0.every((id, k) => !started(r0.ids[k]) || id === r0.ids[k]));

// --- 7. the replay: 11-18 break 2 end to end from the raw inputs (masked standings, the cards, ESPN's play-by-play as at
// 02:00Z, fresh seeded nights, the module's own field draws) through run and the export; it must land on the study's swap
const DKSim = require(path.join(__dirname, "..", "dk_sim.js"));
const AT = Date.parse(RP.decision);
const full = W.parseStandings(fs.readFileSync(path.join(__dirname, "..", "analysis", "cbb", "dk", "standings", "contest-standings-197938363.csv"), "utf8"));
const fullIds = e => e.slots.map(x => W.matchNames([x.name], rows).ids[x.name]).sort().join();
const ourIds = RP.lineups[RP.mine[0]].map(x => x[1]).sort().join(), ourE = full.entries.find(e => fullIds(e) === ourIds);
const con = C.contests[0], tableE = {};
con.payouts.forEach(([a, b, d]) => { for (let p = a; p <= b; p++) tableE[p] = d; });
check("replay: the operator's entry found in the standings by its lineup, and the contest's payout table as the study's",
      !!ourE && Object.keys(RP.table).every(p => Math.abs(RP.table[p] - tableE[p]) < 1e-9) && Object.keys(tableE).length === Object.keys(RP.table).length, ourE ? "" : "entry not found");
const isSt = id => (by[id].game_start || "9") < RP.decision;
const ourSlots = ["G", "F", "UTIL"].flatMap(sl_ => RP.lineups[RP.mine[0]].filter(x => x[0] === sl_).map(x => x[1]));
const entCsv = "Entry ID,Contest Name,Contest ID,Entry Fee,G,G,G,F,F,F,UTIL,UTIL\r\n" + [ourE.entryId, con.name, con.id, "$" + con.entry_fee]
  .concat(ourSlots.map(id => by[id].name + " (" + id + ")" + (isSt(id) ? " (LOCKED)" : ""))).map(W.csvCell).join(",") + "\r\n";
const OURS = W.parseEntries(entCsv);
const plays = { "401920515": PL, "401911232": JSON.parse(fs.readFileSync(path.join(FIX, "plays_401911232.json"), "utf8")).plays };
const simRows = rows.map(r => ({ id: r.id, team: r.team, game: r.game, status: r.status || "", miss_dk: r.miss_dk, proj: r.status === "Out" ? 0 : (r.fp_gate != null ? r.fp_gate : r.fp_dk || 0) }));
const ids7 = simRows.map(r => r.id), cx = { rows: simRows, proj: r => r.proj, random: DKSim.seeded(157033) }, nights7 = [];
for (let s_ = 0; s_ < 300; s_++) { const pp = DKSim.nightPoints(cx, C.z, 1); nights7.push(ids7.map(id => Math.round(100 * (pp[id] || 0)) / 100)); }
let rs7 = 20261121; const rnd7 = () => { rs7 = (rs7 * 16807) % 2147483647; return rs7 / 2147483647; };
const t7 = Date.now();
const R7 = W.run({ by, own: C.own, standings: st, ours: OURS.rows, plays, at: AT, nights: nights7, ids: ids7, table: tableE, M: 6, random: rnd7, maxSwaps: 2 });
const ms7 = Date.now() - t7, P7 = R7.proposals[0];
console.log("  replay: " + R7.stats.field + " field entries (" + R7.stats.unmatched + " unmatched), " + R7.stats.draws + " field draws, " + R7.stats.fallback +
            " fallbacks, unknown games " + JSON.stringify(R7.stats.unknownGames) + ", " + ms7 + " ms; EV $" + P7.cur.ev.toFixed(2) + " -> " +
            P7.steps.map(x => x.swap.join(">") + " $" + x.score.ev.toFixed(2)).join(", then "));
check("replay: from the raw inputs, the first swap is the study's (" + RP.picks.ev[String(RP.mine[0])].swap.join(" > ") + ") and it adds expected payout",
      R7.proposals.length === 1 && P7.steps.length >= 1 && P7.steps[0].swap.join() === RP.picks.ev[String(RP.mine[0])].swap.join() && P7.steps[0].score.ev > P7.cur.ev,
      JSON.stringify(P7.steps.map(x => x.swap)));
check("replay: every started game had play-by-play, the field matched, and the field draws rarely fell back",
      R7.stats.unknownGames.length === 0 && R7.stats.unmatched === 0 && R7.stats.fallback / R7.stats.draws < 0.01, JSON.stringify(R7.stats));
const ex7 = W.exportEntries(OURS, { [ourE.entryId]: P7.next }, by, isSt), back7 = ex7.csv && W.parseEntries(ex7.csv);
check("replay: the proposal exports: valid, its started cells byte for byte, the swaps in, the latest tips in the open UTIL slots",
      !!ex7.csv && back7.rows[0].ids.join() === P7.next.join() && OURS.rows[0].cells.every((c, k) => !isSt(OURS.rows[0].ids[k]) || back7.rows[0].cells[k] === c) &&
      P7.steps.every(x => P7.next.indexOf(x.swap[1]) >= 0 && P7.next.indexOf(x.swap[0]) < 0), JSON.stringify(ex7.errors));

// the standings file as ownership only (2026-11-23): run later than the file (a game tipped since its download), the
// field's hidden slots still draw from that game, at its live points, and ours swap only among players not yet started
{ const starts = Object.keys(by).map(id => Date.parse(by[id].game_start || "")).filter(t => t > AT).sort((a, b) => a - b);
  if (starts.length) {
    const later = starts[0] + 60000, stL = id => Date.parse(by[id].game_start || "") < later;
    let x = 3; const rnd = () => { x = (x * 16807) % 2147483647; return x / 2147483647; };
    const RL = W.run({ by, own: C.own, standings: st, ours: OURS.rows, plays, at: later, nights: nights7, ids: ids7, table: tableE, M: 6, random: rnd, maxSwaps: 2 });
    const PL_ = RL.proposals[0];
    check("standings as ownership: a game tipped since the download stays in the field's draws (counted), and our swaps take only players not yet started",
          RL.stats.tippedSince >= 1 && RL.stats.draws > 0 && PL_.steps.every(y => !stL(y.swap[0]) && !stL(y.swap[1])) && typeof PL_.now === "number", JSON.stringify(RL.stats));
  } }
// the coordinator's piece-4 additions: the salary-left share of the draws near the real 98.7%; the chalk power
{ let x = 11; const rnd = () => { x = (x * 16807) % 2147483647; return x / 2147483647; }; const L = [];
  st.entries.forEach(e => { const open = e.slots.filter(y => y.name === null).map(y => y.slot), have = e.slots.filter(y => y.name).map(y => mt.ids[y.name]);
    const lf = W.CAP - have.reduce((t, id) => t + by[id].salary, 0);
    for (let k = 0; k < 10; k++) { const d = W.fieldDraw(rnd, open, lf, pool, ho, {}); if (d) L.push(lf - d.reduce((t, id) => t + by[id].salary, 0)); } });
  const sh = L.filter(v => v <= 1000).length / L.length;
  check("field draws: the share leaving $1,000 or less within a point of real entries' 98.7%", Math.abs(sh - 0.987) <= 0.01, sh.toFixed(3)); }
{ const base7 = { by, own: C.own, standings: st, ours: OURS.rows, plays, at: AT, nights: nights7, ids: ids7, table: tableE, M: 6, maxSwaps: 1 };
  const seedR = () => { let x = 5; return () => { x = (x * 16807) % 2147483647; return x / 2147483647; }; };
  const a = W.run(Object.assign({ random: seedR(), chalk: 1 }, base7)), b = W.run(Object.assign({ random: seedR(), chalk: 2 }, base7));
  check("chalk: run takes the field's lean to the chalk (the weights to a power), records it, and moves the hidden field (the entry's scores differ)",
        a.stats.chalk === 1 && b.stats.chalk === 2 && Math.abs(a.proposals[0].cur.ev - b.proposals[0].cur.ev) > 1e-6, JSON.stringify([a.proposals[0].cur, b.proposals[0].cur])); }
// the display haircut (2026-12-04, LS2): hc re-scores the stated figures lower and never changes the swaps
{ const base7 = { by, own: C.own, standings: st, ours: OURS.rows, plays, at: AT, nights: nights7, ids: ids7, table: tableE, M: 6, maxSwaps: 2, chalk: 1 };
  const seedR = () => { let x = 5; return () => { x = (x * 16807) % 2147483647; return x / 2147483647; }; };
  const a = W.run(Object.assign({ random: seedR() }, base7)), b = W.run(Object.assign({ random: seedR(), hc: 7.17 }, base7));
  const sw = r => JSON.stringify(r.proposals.map(p => [p.steps.map(x => x.swap), p.next]));
  const pa = a.proposals[0], pb = b.proposals[0];
  check("display haircut: the same swaps and lineups, the unhaircut figures kept in raw, the stated EV no higher (hc 0 is the page before)",
        sw(a) === sw(b) && JSON.stringify(pb.raw.cur) === JSON.stringify(pa.cur) && pb.cur.ev <= pa.cur.ev && pb.cur.top1 <= pa.cur.top1 &&
        pb.steps.every((x, k) => x.score.ev <= pa.steps[k].score.ev + 1e-12) && pb.paysNow.length === pa.paysNow.length && !("raw" in pa),
        JSON.stringify([pa.cur, pb.cur])); }

// the late-swap build (2026-12-04, LS3 b5): no standings, the field o.field entries drawn whole from projected ownership
{ let x = 9; const rnd = () => { x = (x * 16807) % 2147483647; return x / 2147483647; };
  const N = 120, R = W.run({ by, own: C.own, ours: OURS.rows, field: N, plays, at: AT, nights: nights7, ids: ids7, table: tableE, M: 6, random: rnd, maxSwaps: 2 });
  const P = R.proposals[0], isSt = id => Date.parse(by[id].game_start || "") < AT;
  check("no standings (b5): ours plus the field's entries, every slot hidden (mass 800), 6 draws each, chalk 1; the swaps take only players not yet started and export",
        R.stats.entries === N + 1 && R.stats.field === N + 1 && R.stats.unmatched === 0 && R.stats.hiddenMass === 800 && R.stats.draws === 6 * N && R.stats.chalk === 1 &&
        R.proposals.length === 1 && P.steps.every(y => !isSt(y.swap[0]) && !isSt(y.swap[1])) && !!W.exportEntries(OURS, { [OURS.rows[0].entryId]: P.next }, by, isSt).csv,
        JSON.stringify(R.stats)); }
// canFill by matching = canFill over every order (the swaps' own calls on the replay entry, then random sets)
{ let n = 0, diff = 0; const stR2 = {}; RP.started.forEach(id => { stR2[id] = 1; });
  const open = luR.filter(y => !stR2[y[1]]), hid = open.map(y => y[1]), slots = open.map(y => y[0]);
  hid.forEach(o_ => poolR.forEach(i_ => { const nh = hid.filter(y => y !== o_).concat([i_]); n++; if (W.canFill(nh, slots, byR) !== W.canFillPermute(nh, slots, byR)) diff++; }));
  let x = 13; const rnd = () => { x = (x * 16807) % 2147483647; return x / 2147483647; }, ids8 = Object.keys(byR);
  for (let t = 0; t < 3000; t++) { const k = 1 + Math.floor(rnd() * 8), sl = [], ps = [];
    for (let j = 0; j < k; j++) { sl.push(W.SLOTS[Math.floor(rnd() * 8)]); ps.push(ids8[Math.floor(rnd() * ids8.length)]); }
    n++; if (W.canFill(ps, sl, byR) !== W.canFillPermute(ps, sl, byR)) diff++; }
  check("canFill (matching) gives canFillPermute's answer on every set (" + n + ")", diff === 0, diff + " of " + n); }

// no two of our entries in one contest the same lineup (2026-12-12, the late swap audit): three entries one player apart, the
// odd player the cheapest the slot takes, so alone each one's best swap lands on the same lineup; run together, each is
// proposed against the others as already proposed, so no two end the same, the passed-over swaps named (p.skipped)
{ const seedR = () => { let x = 21; return () => { x = (x * 16807) % 2147483647; return x / 2147483647; }; };
  const isSt = id => Date.parse(by[id].game_start || "") < AT, r0 = OURS.rows[0], N = 120;
  const base = { by, own: C.own, field: N, plays, at: AT, nights: nights7, ids: ids7, table: tableE, M: 6, maxSwaps: 1 };
  const alone = W.run(Object.assign({ random: seedR(), ours: [r0] }, base)).proposals[0], sw0 = alone.steps[0] && alone.steps[0].swap;
  const k0 = sw0 ? r0.ids.indexOf(sw0[0]) : -1, room = W.CAP - sal(r0.ids) + (k0 >= 0 ? by[r0.ids[k0]].salary : 0);
  const cheap = k0 < 0 ? [] : rows.filter(r => !isSt(r.id) && r.status !== "Out" && r0.ids.indexOf(r.id) < 0 && r.id !== sw0[1] && W.fits(W.SLOTS[k0], r) && r.salary <= room)
    .sort((a, b) => (C.own[a.id] || 0) - (C.own[b.id] || 0) || a.salary - b.salary).slice(0, 2);
  const mk = (id, n) => Object.assign({}, r0, { entryId: "9000000" + n, ids: r0.ids.map((x, k) => k === k0 ? id : x) });
  const three = [r0].concat(cheap.map((r, j) => mk(r.id, j + 1)));
  const key = ids => ids.slice().sort().join();
  const solo = three.map(r => W.run(Object.assign({ random: seedR(), ours: [r] }, base)).proposals[0]);
  const conv = solo.every(p => p.steps.length === 1 && key(p.steps[0].ids) === key(solo[0].steps[0].ids));
  const R3 = W.run(Object.assign({ random: seedR(), ours: three }, base)), fin = R3.proposals.map(p => key(p.next));
  const skip = R3.proposals.reduce((t, p) => t + (p.skipped || []).filter(k => k.why.kind === "dup").length, 0);
  check("duplicates: alone, each of 3 entries' best swap lands on the same lineup; together, no two end the same lineup, the first takes it, the others' passed-over swaps named",
        cheap.length === 2 && conv && new Set(fin).size === 3 && fin[0] === key(solo[0].next) && skip === 2 &&
        R3.proposals.slice(1).every(p => p.skipped[0].why.with === three[0].entryId && p.skipped[0].swap.join() === solo[three.indexOf(three.find(r => r.entryId === p.entryId))].steps[0].swap.join()),
        JSON.stringify({ conv, fin: fin.map(f => f.slice(0, 30)), skip, solo: solo.map(p => p.steps.map(x => x.swap)), joint: R3.proposals.map(p => [p.steps.map(x => x.swap), p.skipped]) }));
  // the export refuses an edit leaving two entries in one contest the same lineup (an entry's field assumption is picked apart)
  const csv3 = "Entry ID,Contest Name,Contest ID,Entry Fee,G,G,G,F,F,F,UTIL,UTIL\r\n" + three.map(r => [r.entryId, con.name, con.id, "$" + con.entry_fee]
    .concat(r.ids.map(id => by[id].name + " (" + id + ")" + (isSt(id) ? " (LOCKED)" : ""))).map(W.csvCell).join(",")).join("\r\n") + "\r\n";
  const E3 = W.parseEntries(csv3), same = solo[0].next;
  const exD = W.exportEntries(E3, { [three[1].entryId]: solo[1].next, [three[2].entryId]: solo[2].next }, by, isSt);
  const exOk = W.exportEntries(E3, Object.fromEntries(R3.proposals.filter(p => p.steps.length).map(p => [p.entryId, p.next])), by, isSt);
  check("export: edits leaving two entries in one contest the same lineup refuse the file, naming them; the joint proposals export",
        exD.csv === null && exD.errors.length === 1 && /the same lineup as entry/.test(exD.errors[0]) && !!exOk.csv && key(same) === key(solo[1].next),
        JSON.stringify([exD.errors, exOk.errors])); }

// the page's hooks (2026-12-12, the type's Max exposure): o.check refusing a player passes his swap over for the next best, named
// in p.skipped; o.commit hears each entry's lineup as entered and as proposed
{ const seedR = () => { let x = 21; return () => { x = (x * 16807) % 2147483647; return x / 2147483647; }; };
  const base = { by, own: C.own, field: 120, plays, at: AT, nights: nights7, ids: ids7, table: tableE, M: 6, maxSwaps: 1, ours: OURS.rows };
  const a = W.run(Object.assign({ random: seedR() }, base)).proposals[0], bar = a.steps[0] && a.steps[0].swap[1], heard = [];
  const b = W.run(Object.assign({ random: seedR(), check: (eid, ids, old) => ids.indexOf(bar) >= 0 && old.indexOf(bar) < 0 ? { kind: "expo", id: bar } : null,
    commit: (eid, old, ids) => heard.push([eid, old.slice().sort().join(), ids.slice().sort().join()]) }, base)).proposals[0];
  check("hooks: o.check refusing the best swap's player gives the next best without him (skipped names it); o.commit hears the entry as entered and as proposed",
        !!bar && b.steps.every(x => x.swap[1] !== bar) && b.skipped && b.skipped[0].why.kind === "expo" && b.skipped[0].swap.join() === a.steps[0].swap.join() &&
        heard.length === 1 && heard[0][0] === OURS.rows[0].entryId && heard[0][1] === OURS.rows[0].ids.slice().sort().join() && heard[0][2] === b.next.slice().sort().join(),
        JSON.stringify([a.steps.map(x => x.swap), b.steps.map(x => x.swap), b.skipped, heard.length])); }

// run() with the fallback: the Wichita game's plays gone, FPTS for its players in o.fb; it is no longer unknown, the proposals still come
{ const seedR = () => { let x = 21; return () => { x = (x * 16807) % 2147483647; return x / 2147483647; }; };
  const wr = rows.filter(r => r.event === "401911232"), fp = {}; wr.forEach((r, i) => { fp[r.id] = i % 3 ? 7.5 : 0; });
  const base = { by, own: C.own, field: 120, plays: { "401920515": PL }, at: AT, nights: nights7, ids: ids7, table: tableE, M: 6, maxSwaps: 1, ours: OURS.rows };
  const u = W.run(Object.assign({ random: seedR() }, base)), f = W.run(Object.assign({ random: seedR(), fb: { fpts: fp, gstat: { "401911232": { period: 2, clock: "5:00", state: "in" } } } }, base));
  check("run: a game with no plays and the standings' FPTS loaded counts as fptsGames (not unknown) and still proposes; without FPTS it is unknown",
        u.stats.unknownGames.join() === "401911232" && u.stats.fptsGames.length === 0 && f.stats.fptsGames.join() === "401911232" && f.stats.unknownGames.length === 0 &&
        f.proposals.length === u.proposals.length && f.proposals.length > 0, JSON.stringify([u.stats.unknownGames, f.stats.fptsGames, f.stats.unknownGames, f.proposals.length])); }

// the sampled field (2026-12-19, the NBA late-swap speed-up): a board at scale 1 scores exactly as without one; a run sampling the
// field keeps every one of ours, reports the sample, and spends the time budget by keeping entries as entered
{ const seedR = () => { let x = 21; return () => { x = (x * 16807) % 2147483647; return x / 2147483647; }; };
  const base = { by, own: C.own, field: 120, plays: { "401920515": PL }, at: AT, nights: nights7, ids: ids7, table: tableE, M: 6, maxSwaps: 1, ours: OURS.rows };
  const u = W.run(Object.assign({ random: seedR() }, base)), big = W.run(Object.assign({ random: seedR(), sample: 500 }, base));
  check("sample: at or above the field's size nothing changes (the same proposals, no sample reported)",
        JSON.stringify(big.proposals) === JSON.stringify(u.proposals) && big.stats.sampled === 0, JSON.stringify(big.stats));
  const sm = W.run(Object.assign({ random: seedR(), sample: 40 }, base));
  check("sample: 40 of the other entries stand in for the rest; every one of ours proposed",
        sm.stats.sampled === 40 && sm.stats.others === u.stats.field - OURS.rows.length && sm.proposals.length === u.proposals.length &&
        sm.proposals.every((p, i) => p.entryId === u.proposals[i].entryId), JSON.stringify([sm.stats.sampled, sm.stats.others, u.stats.field]));
  const late = W.run(Object.assign({ random: seedR(), deadline: 1 }, base));
  check("deadline: past it, each entry kept as entered (late, no steps), scored as the unhurried run scores it",
        late.proposals.every((p, i) => p.late && !p.steps.length && p.cur.ev === u.proposals[i].cur.ev && p.next.join() === p.ids.join()), JSON.stringify(late.proposals.map(p => [p.late, p.steps.length])));
  // a board at scale 1: the band is one place wide, so the same places, payouts, top 1% and cash
  const lus = [], S = nights7.length, pick = ids7.filter(id => by[id] && !(Date.parse(by[id].game_start || "") < AT));
  for (let e = 0; e < 30; e++) lus.push(W.SLOTS.map((sl, k) => [sl, pick[(e * 3 + k * 7) % pick.length]]));
  const bo = { ids: ids7, nights: nights7, started: {}, base: {}, left: {}, lineups: lus, mine: [0, 1, 2], draws: {}, table: tableE };
  const B0 = W.board(bo), B1 = W.board(Object.assign({ scale: 1 }, bo));
  const sc = [0, 1, 2].map(e => [B0.score(e, lus[e].map(x => x[1]), true), B1.score(e, lus[e].map(x => x[1]), true)]);
  check("board: scale 1 scores exactly as the plain board (" + S + " nights; some payout)", sc.some(([a]) => a.ev > 0) && sc.every(([a, b]) => a.ev === b.ev && a.top1 === b.top1 && a.cash === b.cash && a.pays.join() === b.pays.join()),
        JSON.stringify(sc.map(([a, b]) => [a.ev, b.ev, a.top1, b.top1, a.cash, b.cash]))); }

// the two holds (2026-12-21, Jon): a lineup with almost no shot at the top is left alone; a swap lowering the lineup's summed
// ownership by more than the limit is not made; limits nothing reaches change nothing
{ const seedR = () => { let x = 21; return () => { x = (x * 16807) % 2147483647; return x / 2147483647; }; };
  const base = { by, own: C.own, field: 120, plays: { "401920515": PL }, at: AT, nights: nights7, ids: ids7, table: tableE, M: 6, maxSwaps: 2, ours: OURS.rows };
  const u = W.run(Object.assign({ random: seedR() }, base));
  const off = W.run(Object.assign({ random: seedR(), hold: { top1: 0, drop: 10 } }, base));
  check("hold: limits nothing reaches leave every proposal as without them", u.proposals.some(p => p.steps.length) && JSON.stringify(off.proposals) === JSON.stringify(u.proposals));
  const dead = W.run(Object.assign({ random: seedR(), hold: { top1: 2, drop: null } }, base));
  check("hold: under hold.top1 every proposal is dropped: the entry kept as entered, held 'dead' with the swaps not made",
        dead.proposals.every(p => !p.steps.length && p.next.join() === p.ids.join() && (!p.held || (p.held.kind === "dead" && p.held.steps.length > 0 && p.held.top1 === p.cur.top1))) &&
        dead.proposals.filter(p => p.held).length > 0, JSON.stringify(dead.proposals.map(p => [p.steps.length, p.held && p.held.kind])));
  const ins = {}; u.proposals.forEach(p => p.steps.forEach(x => { ins[x.swap[1]] = 1; }));
  const own2 = {}; ids7.forEach(id => { own2[id] = ins[id] ? 0 : 1; });
  const sum = ids => ids.reduce((t, id) => t + (own2[id] || 0), 0);
  const dr = W.run(Object.assign({ random: seedR(), hold: { top1: 0, drop: 0.10, own: own2 } }, base));
  check("hold: a swap lowering the lineup's summed ownership by more than hold.drop is not made (held 'drop'); the ones made stay within it",
        dr.proposals.filter(p => p.held).length > 0 && dr.proposals.every(p => p.held ? (p.held.kind === "drop" && p.held.drop < -0.10 && !p.steps.length && p.next.join() === p.ids.join())
          : (!p.steps.length || (sum(p.steps[p.steps.length - 1].ids) - sum(p.ids)) / sum(p.ids) >= -0.10)), JSON.stringify(dr.proposals.map(p => [p.steps.length, p.held && [p.held.kind, p.held.drop]])));
  // the projection exception (2026-12-22, Jon): a dead lineup still takes a swap that raises its projection by hold.gain or more
  const g1 = W.run(Object.assign({ random: seedR(), hold: { top1: 2, drop: null, gain: 1e9, proj: {} } }, base));
  const g0 = W.run(Object.assign({ random: seedR(), hold: { top1: 2, drop: null, gain: -1e9, proj: {} } }, base));
  check("hold.gain: no swap reaching the projection gain leaves every dead lineup held as before; one that reaches it is made (q.gain set, not held)",
        JSON.stringify(g1.proposals) === JSON.stringify(dead.proposals) && g0.proposals.some(p => p.steps.length && p.gain != null && !p.held) && g0.proposals.every(p => !p.steps.length || p.gain != null),
        JSON.stringify(g0.proposals.map(p => [p.steps.length, p.gain, p.held && p.held.kind])));
  // a core player is never swapped out (2026-12-22, Jon): hold.keep
  const outId = u.proposals.find(p => p.steps.length).steps[0].swap[0], keep = {}; keep[outId] = 1;
  const kp = W.run(Object.assign({ random: seedR(), hold: { top1: 0, drop: 10, keep } }, base));
  check("keep: a core player is never the one swapped out, and the entries holding him still get their other swaps (the search skips him; nothing is held for it)",
        kp.proposals.every(p => p.steps.every(x => x.swap[0] !== outId)) && !kp.proposals.some(p => p.held && p.held.kind === "core") &&
        kp.proposals.some(p => p.ids.includes(outId) && p.steps.length) && kp.proposals.every((p, i) => p.ids.includes(outId) || JSON.stringify(p) === JSON.stringify(u.proposals[i])),
        JSON.stringify(kp.proposals.map(p => [p.ids.includes(outId), p.steps.length, p.held && p.held.kind]))); }

passes.forEach(p => console.log("PASS " + p));
fails.forEach(f => console.log("FAIL " + f));
console.log(`${passes.length} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
