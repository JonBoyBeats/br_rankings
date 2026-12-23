// Tonight's estimate on the Live page (2026-12-23, Jon; dk_live_ev.js): the engine on a made-up finished night (the payout it
// must state exactly), then the card on the DK page's fixture slate with a made-up standings file, entries file and minutes
// sheet in the sync repo and made-up live games, at phone width.
//   node tests/live_ev.js [screenshot.png]
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const R = path.join(__dirname, ".."), FIX = R + "/tests/dk_fixture";
const DKSwap = require(R + "/dk_swap.js"), EV = require(R + "/dk_live_ev.js");
const morning = JSON.parse(fs.readFileSync(FIX + "/dk_cbb_morning.json")), sl = morning.slates[0], P = sl.players, DG = String(sl.draft_group_id);
const Z = JSON.parse(fs.readFileSync(FIX + "/dk_cbb_field.json")).z;
const bank = JSON.parse(fs.readFileSync(R + "/analysis/cbb/dk/builds/dk_bank_2026-11-16_" + DG + ".json"));
const C = sl.contests.find(c => /And-One/.test(c.name) && c.payouts), CID = String(C.id);
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
// seat 8 players in G G G F F F UTIL UTIL (the bank keeps a lineup's ids unordered)
const isG = id => /(^|\/)G(\/|$)/.test(P[id].roster), isF = id => /(^|\/)F(\/|$)/.test(P[id].roster);
function seat(ids) {
  for (let m = 0; m < 256; m++) {
    const g = ids.filter((id, i) => m >> i & 1); if (g.length !== 3 || !g.every(isG)) continue;
    const rest = ids.filter((id, i) => !(m >> i & 1));
    for (let k = 0; k < 32; k++) { const f = rest.filter((id, i) => k >> i & 1); if (f.length !== 3 || !f.every(isF)) continue; return g.concat(f, rest.filter((id, i) => !(k >> i & 1))); }
  }
  return null;
}
const SLOTS = ["G", "G", "G", "F", "F", "F", "UTIL", "UTIL"], T0 = Date.parse(sl.start), AT = T0 + 80 * 60e3;
// lineups whose every name finds one player (a field entry with an unmatched name is left out by late swap, as on the page)
const nmOk = (() => { const m = DKSwap.matchNames(Object.values(P).map(c => c.name), Object.keys(P).map(id => ({ id, name: P[id].name }))); return id => m.ids[P[id].name] === id; })();
const seated = bank.pool.map(seat).filter(Boolean).filter(l => l.every(nmOk)), mineL = seated.slice(0, 6), fieldL = seated.slice(200, 260);
const started = (id, at) => Date.parse(P[id].game_start) < at;
// made-up points so far: half his projection in a game an hour in, a fifth in one that just tipped (whole at the final)
const ptsAt = (id, at, fin) => !started(id, at) ? 0 : fin ? Math.round(P[id].fp_dk * 100) / 100 : Math.round(P[id].fp_dk * (Date.parse(P[id].game_start) === T0 ? 0.5 : 0.2) * 100) / 100;
function files(at, fin, noStand) {
  const all = mineL.map((ids, i) => ({ id: String(9000000001 + i), user: "jonboyjackson", ids })).concat(fieldL.map((ids, i) => ({ id: String(8000000001 + i), user: "field" + i, ids })));
  all.forEach(e => { e.pts = e.ids.reduce((t, id) => t + ptsAt(id, at, fin), 0); });
  const order = all.slice().sort((a, b) => b.pts - a.pts); order.forEach((e, i) => { e.rank = i + 1; });
  const shown = {}; all.forEach(e => e.ids.forEach(id => { if (started(id, at)) shown[id] = (shown[id] || 0) + 1; }));
  const tbl = Object.keys(shown).map(id => [P[id].name, P[id].roster.split("/")[0], (100 * shown[id] / all.length).toFixed(2) + "%", ptsAt(id, at, fin)]);
  const lines = ["Rank,EntryId,EntryName,TimeRemaining,Points,Lineup,,Player,Roster Position,%Drafted,FPTS"];
  order.forEach((e, i) => { const lu = e.ids.map((id, k) => SLOTS[k] + " " + (started(id, at) ? P[id].name : "")).join(" ").replace(/\s+/g, " ").trim();
    lines.push([e.rank, e.id, e.user, 0, e.pts.toFixed(2), '"' + lu + '"', ""].concat(tbl[i] || ["", "", "", ""]).join(",")); });
  for (let i = order.length; i < tbl.length; i++) lines.push(["", "", "", "", "", "", ""].concat(tbl[i]).join(","));      // the player table runs past the entries
  const ent = ["Entry ID,Contest Name,Contest ID,Entry Fee,G,G,G,F,F,F,UTIL,UTIL,,Instructions"].concat(mineL.map((ids, i) =>
    [9000000001 + i, C.name, CID, "$" + C.entry_fee].concat(ids.map(id => P[id].name + " (" + id + ")" + (started(id, at) ? " (LOCKED)" : "")), ["", ""]).join(","))).join("\r\n") + "\r\n";
  return { swap: { at: at - 60e3, stand: noStand ? [] : [{ name: "contest-standings-" + CID + ".csv", text: lines.join("\r\n") + "\r\n", at: at - 60e3, contest: C.name }], ent }, order };
}
const table = {}; C.payouts.forEach(p => { for (let q = p[0]; q <= p[1]; q++) table[q] = p[2]; });
const gstatAt = (at, fin) => { const g = {}; Object.values(P).forEach(c => { if (Date.parse(c.game_start) < at) g[c.event] = fin ? { period: 2, clock: "0:00", done: true, state: "post" } : { period: 2, clock: "10:00", done: false, state: "in" }; }); return g; };
const projGj = {}; Object.keys(P).forEach(id => { projGj[id] = Math.round(P[id].fp_dk * 1.1 * 100) / 100; });

// ---- the engine, pure ----
{
  const at = T0 + 8 * 3600e3, F = files(at, true), g = gstatAt(at, true), plays = {}; Object.keys(g).forEach(e => { plays[e] = null; });
  const base = { dg: DG, at, S: 300, players: P, proj: projGj, scale: 0.9, z: Z, contests: [C], stand: F.swap.stand, entText: F.swap.ent, own: {}, plays, roster: {}, gstat: g };
  const r = EV.compute(Object.assign({ hc: 0 }, base));
  // late swap's board gives entries level on points the best of their places (no split), so the same here
  const place = e => 1 + F.order.filter(x => Math.round(x.pts * 100) > Math.round(e.pts * 100)).length;
  const want = F.order.filter(e => e.user === "jonboyjackson").reduce((t, e) => t + (table[place(e)] || 0), 0);
  ok(!r.error && r.entries === 6 && Math.abs(r.fees - 6 * C.entry_fee) < 1e-9, "a finished night: 6 entries, fees $" + (6 * C.entry_fee) + " (" + r.entries + ", " + r.fees + ")");
  ok(Math.abs(r.ev - want) < 1e-6 && Math.abs(r.p10 - want) < 1e-6 && Math.abs(r.p90 - want) < 1e-6, "a finished night: the estimate is the payout the final ranks pay, with no range ($" + want.toFixed(2) + " vs " + r.ev.toFixed(2) + ", " + r.p10.toFixed(2) + "-" + r.p90.toFixed(2) + ")");
  ok(r.firm > 0.999 && r.firmLabel === "close" && (r.pProfit === 0 || r.pProfit === 1) && r.pProfit === (want > r.fees ? 1 : 0), "a finished night: 100% scored, close; the chance of a profit is 0 or 1 (" + r.firm.toFixed(3) + ", " + r.pProfit + ")");
  const mid = files(AT, false), gm = gstatAt(AT, false), pm = {}; Object.keys(gm).forEach(e => { pm[e] = null; });
  const live = Object.assign({}, base, { at: AT, stand: mid.swap.stand, entText: mid.swap.ent, plays: pm, gstat: gm });
  const a = EV.compute(live), b = EV.compute(live);
  ok(a.p10 <= a.p50 && a.p50 <= a.p90 && a.p10 <= a.ev + 1e-9 && a.pProfit >= 0 && a.pProfit <= 1 && a.contests.length === 1 && a.contests[0].n === 6 && a.top.length === 5 && a.top[0].ev >= a.top[4].ev,
     "mid-slate: a range around the expected payout, one contest row, the five best entries in order (" + [a.p10, a.ev, a.p90].map(x => x.toFixed(2)).join(" / ") + ")");
  ok(JSON.stringify([a.ev, a.p10, a.p90, a.pProfit, a.firm]) === JSON.stringify([b.ev, b.p10, b.p90, b.pProfit, b.firm]), "the same inputs give the same estimate");
  // the engine is late swap's scoring: each entry's expected payout is DKSwap.run's with no search, on the same nights and field
  const DKSim = require(R + "/dk_sim.js"), by = {}; Object.keys(P).forEach(id => { by[id] = Object.assign({}, P[id], { id, status: P[id].status === "Out" ? "Out" : P[id].status || "" }); });
  const rows = Object.keys(by).map(id => ({ id, team: by[id].team, game: by[id].game, status: by[id].status, miss_dk: by[id].miss_dk, proj: by[id].status === "Out" ? 0 : projGj[id] * 0.9 }));
  const ids = rows.map(x => x.id), cx = { rows, proj: x => x.proj, random: DKSim.seeded(((+DG || 1) ^ (AT / 60000 | 0)) >>> 0) }, nights = [];
  for (let k = 0; k < 300; k++) { const pp = DKSim.nightPoints(cx, Z, 1); nights.push(ids.map(id => pp[id] || 0)); }
  const st = DKSwap.parseStandings(mid.swap.stand[0].text), ours = DKSwap.parseEntries(mid.swap.ent).rows, fp = {};
  const mt = DKSwap.matchNames(Object.keys(st.fpts), Object.keys(by).map(id => by[id])); Object.keys(mt.ids).forEach(nm => { fp[mt.ids[nm]] = st.fpts[nm]; });
  const ref = DKSwap.run({ by, own: {}, standings: st, ours, plays: pm, roster: {}, fb: { fpts: fp, gstat: gm }, at: AT, nights, ids, table, M: 6, random: DKSim.seeded((20261121 ^ Number(CID)) >>> 0), maxSwaps: 2, chalk: 1, hc: EV.HC, deadline: 1 });
  const refEv = ref.proposals.reduce((t, p) => t + p.cur.ev, 0);
  ok(Math.abs(refEv - a.ev) < 1e-9 && ref.proposals.every(p => !p.steps.length), "the expected payout is the sum of late swap's own per-entry figures, no swap searched (" + refEv.toFixed(4) + " vs " + a.ev.toFixed(4) + ")");
  ok(a.firm > 0.05 && a.firm < 0.7 && a.firmLabel === EV.firmLabel(a.firm) && EV.firmLabel(0.1) === "rough" && EV.firmLabel(0.5) === "firming" && EV.firmLabel(0.9) === "close", "how firm: the share of your projected points already scored (" + a.firm.toFixed(2) + " " + a.firmLabel + "); under 30% rough, to 70% firming, then close");
  const ns = EV.compute(Object.assign({}, live, { stand: [] }));
  ok(ns.field === "projected ownership" && ns.contests.length === 1 && ns.contests[0].field === "projected ownership" && ns.entries === 6, "no standings on record: the field is drawn from projected ownership, and says so");
  ok(EV.compute(Object.assign({}, live, { entText: null })).error && EV.compute(Object.assign({}, live, { contests: [] })).entries === 0, "no entries file: an error; no payout table: the contest is left out and named");
}

// ---- the card ----
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }), pg = await ctx.newPage();
  const errs = []; pg.on("pageerror", e => errs.push(e.message));
  const F = files(AT, false), gm = gstatAt(AT, false);
  const sheet = { kind: "sheet", slate: sl.day + "_" + DG, saved_at: "2026-11-16T20:00:00Z", gj_scale: 0.9, teams: {}, players: {} };
  Object.keys(P).forEach(id => { sheet.teams[P[id].team] = "x"; sheet.players[id] = { team: P[id].team, gj_fp: projGj[id], bump: null }; });
  const firstId = mineL[0][0]; sheet.players[firstId].bump = 1.5;
  const store = { ["cbb/" + DG + "/swap.json"]: F.swap, ["cbb/" + DG + "/sheet.json"]: sheet };
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/br-adp-mirror/, r => {
    const u = r.request().url();
    if (/dk_cbb_morning/.test(u)) return r.fulfill({ path: FIX + "/dk_cbb_morning.json", contentType: "application/json" });
    if (/dk_cbb_field/.test(u)) return r.fulfill({ body: JSON.stringify({ z: Z, slates: {} }), contentType: "application/json" });
    if (/dk_cbb_own_shown/.test(u)) return r.fulfill({ status: 404, body: "" });
    if (/nba_tonight/.test(u)) return r.fulfill({ body: JSON.stringify({ slates: [{ slate_id: "nba1", label: "nba_mon_main", title: "Main Slate", sport: "nba", cutoff: sl.start,
      players: [{ player_id: "p1", appearance_id: "a1", first_name: "Test", last_name: "Guard", team: "LAL", adp: 1.5 }] }] }), contentType: "application/json" });
    return r.fulfill({ body: JSON.stringify({ slates: [], players: {} }), contentType: "application/json" });
  });
  await pg.route(/expo\.json/, r => r.fulfill({ status: 404, body: "{}" }));
  await pg.route(/api\.github\.com/, r => { const m = /contents\/(.+?)(\?|$)/.exec(r.request().url()), d = m && store[decodeURIComponent(m[1])];
    return d ? r.fulfill({ body: JSON.stringify({ content: Buffer.from(JSON.stringify(d)).toString("base64") }), contentType: "application/json" }) : r.fulfill({ status: 404, body: "{}" }); });
  await pg.route(/dk_bank_/, r => r.fulfill({ path: R + "/analysis/cbb/dk/builds/dk_bank_2026-11-16_" + DG + ".json", contentType: "application/json" }));
  await pg.route(/espn\.com/, r => { const u = r.request().url(), m = /summary\?event=(\d+)/.exec(u), g = m && gm[m[1]];
    return r.fulfill({ body: JSON.stringify(m ? { header: { competitions: [{ status: g ? { period: g.period, displayClock: g.clock, type: { completed: g.done, state: g.state } } : {} }] }, boxscore: { players: [] } } : { events: [] }), contentType: "application/json" }); });
  await pg.clock.setFixedTime(new Date(AT));
  await pg.goto("file://" + R + "/nba_live.html");
  await pg.waitForFunction(() => /Updated/.test(document.getElementById("status").textContent), null, { timeout: 30000 });
  await pg.click('#sportBtns [data-sport="nba"]');
  ok(await pg.$eval("#liveEv", e => e.hidden), "an NBA slate: no estimate card");
  await pg.click('#sportBtns [data-sport="cbb"]');
  const waitCard = () => pg.waitForFunction(() => !LIVE_EV.busy && LIVE_EV.cur && (LIVE_EV.cur.res || LIVE_EV.cur.why) && document.querySelector("#liveEv [data-ev]"), null, { timeout: 60000 });
  const redo = async () => { await pg.evaluate(() => { state.syncFiles = {}; LIVE_EV.cur = null; render(); }); await pg.waitForTimeout(400); await pg.evaluate(() => render()); await waitCard(); };
  await pg.waitForFunction(() => state.slate && state.slate.dk);
  await redo(); await redo();        // the sync files arrive, then the card is worked out on them
  const card = await pg.evaluate(() => { const q = k => (document.querySelector('#liveEv [data-ev="' + k + '"]') || {}).textContent || "", r = LIVE_EV.cur.res, e = DKLiveEV.compute(LIVE_EV.last);
    return { profit: q("profit"), pay: q("pay"), band: q("band"), firm: q("firm"), foot: q("foot"), cal: q("cal"), r: { ev: r.ev, fees: r.fees, p10: r.p10, p90: r.p90, pp: r.pProfit, firm: r.firm, label: r.firmLabel, entries: r.entries, field: r.field },
             e: { ev: e.ev, fees: e.fees, p10: e.p10, p90: e.p90, pp: e.pProfit }, rowsC: document.querySelectorAll("#liveEv [data-evc]").length, rowsE: document.querySelectorAll("#liveEv [data-eve]").length,
             cRow: [...document.querySelector("#liveEv [data-evc]").children].map(x => x.textContent), proj: [LIVE_EV.last.proj, LIVE_EV.last.scale], btn: document.querySelectorAll("#liveEv button, #liveEv input, #liveEv a").length,
             wide: document.documentElement.scrollWidth, hidden: document.getElementById("liveEv").hidden }; });
  const money = v => (v < 0 ? "\u2212" : "") + "$" + Math.abs(v).toFixed(Math.abs(v) >= 100 ? 0 : 2), R0 = card.r;
  ok(!card.hidden && card.rowsC === 1 && card.rowsE === 5 && R0.entries === 6 && R0.field === "standings", "the DraftKings college slate: the card, one contest row, the five best entries (" + card.rowsC + ", " + card.rowsE + ")");
  ok(Math.abs(card.e.ev - R0.ev) < 1e-9 && Math.abs(card.e.p10 - R0.p10) < 1e-9 && Math.abs(card.e.p90 - R0.p90) < 1e-9 && card.e.pp === R0.pp && card.e.fees === R0.fees, "the card's figures are the engine's for the same inputs (" + JSON.stringify(card.e) + ")");
  ok(card.profit.replace(/\s+/g, " ") === (R0.ev - R0.fees >= 0 ? "+" : "") + money(R0.ev - R0.fees) + " expected profit" || card.profit.replace(/\s+/g, "") === ((R0.ev - R0.fees >= 0 ? "+" : "") + money(R0.ev - R0.fees) + "expectedprofit"), "headline: the expected profit (" + card.profit.replace(/\s+/g, " ") + ")");
  ok(card.pay === "expected payout " + money(R0.ev) + " on " + money(R0.fees) + " in fees \u00b7 6 entries", "the expected payout against the fees (" + card.pay + ")");
  ok(card.band === "likely payout " + money(R0.p10) + " to " + money(R0.p90) + " (8 nights in 10) \u00b7 chance of a profit " + Math.round(100 * R0.pp) + "%", "the 10th to 90th percentile and the chance of a profit (" + card.band + ")");
  ok(card.firm === R0.label + " \u00b7 " + Math.round(100 * R0.firm) + "% scored" && ["rough", "firming", "close"].includes(R0.label), "how firm it is, by the share of points scored (" + card.firm + ")");
  ok(/field: the standings loaded \d+:\d\d/.test(card.foot) && /live scores \d+:\d\d/.test(card.foot) && /Gajewski's numbers from your sheet x 0\.90/.test(card.foot) && /800 simulated nights/.test(card.foot), "the footer says how old each input is and where the projection comes from (" + card.foot.split("\n")[0] + ")");
  ok(/Checked on 16 past nights: early estimates ran about 33% above what the entries won, and the likely range held the result on 13 of 16\. For watching only\./.test(card.cal), "the footer states the replay's result, not hidden (" + card.cal + ")");
  ok(Math.abs(card.proj[0][firstId] - (projGj[firstId] + 1.5)) < 1e-9 && card.proj[1] === 0.9, "points still to come: the sheet's Gajewski number plus your bump, x 0.90");
  ok(card.cRow[1] === "6" && card.cRow[2] === money(R0.ev) && /^#\d+\/66$/.test(card.cRow[4]), "the contest row: entries, expected payout, cash chance, best rank now (" + card.cRow.join(" | ") + ")");
  ok(card.btn === 0, "nothing on the card acts on a lineup (no button, input or link)");
  ok(card.wide <= 390, "no sideways scroll at 390px (" + card.wide + ")");
  const shot = process.argv[2]; if (shot) { await pg.evaluate(() => window.scrollTo(0, 0)); await pg.locator("#liveEv").screenshot({ path: shot }); await pg.screenshot({ path: shot.replace(/\.png$/, "_page.png") }); }
  // a typed Proj on the DK page (marks.json) wins over the sheet
  store["cbb/" + DG + "/marks.json"] = { at: AT, proj: { [firstId]: 9 }, outs: {} };
  await redo(); await redo();
  ok(await pg.evaluate(id => LIVE_EV.last.proj[id] === 9, firstId), "a Proj typed on the DK page wins over the sheet's number");
  // no sheet saved: our own projections, unscaled, and it says so
  delete store["cbb/" + DG + "/sheet.json"]; delete store["cbb/" + DG + "/marks.json"];
  await redo(); await redo();
  const closed = await pg.evaluate(() => { const d = document.querySelector('#liveEv details[data-ev="more"]'); return [d.open, d.contains(document.querySelector('#liveEv [data-ev="foot"]')), !!document.querySelector('#liveEv [data-ev="profit"]').offsetParent]; });
  ok(closed[0] === false && closed[1] === true && closed[2] === true, "the headline shows; the tables and the footer are in one dropdown, closed by default (" + closed.join() + ")");
  const ns = await pg.evaluate(id => [LIVE_EV.last.scale, LIVE_EV.last.proj[id], document.querySelector('#liveEv [data-ev="foot"]').textContent], firstId);
  ok(ns[0] === 1 && ns[1] === P[firstId].fp_dk && /our own projections \(no minutes sheet saved for this slate\)/.test(ns[2]), "no sheet saved: our own projections, unscaled, said on the card");
  // no standings: the weaker estimate, labelled
  store["cbb/" + DG + "/swap.json"] = files(AT, false, true).swap;
  await redo(); await redo();
  const w = await pg.evaluate(() => [LIVE_EV.cur.res && LIVE_EV.cur.res.field, document.querySelector('#liveEv [data-ev="foot"]').textContent]);
  ok(w[0] === "projected ownership" && /field: guessed from projected ownership \(no standings loaded\): weaker/.test(w[1]), "no standings on record: the weaker estimate from projected ownership, labelled (" + w[1].split("\n")[0].slice(0, 80) + ")");
  // nothing on record: what to load
  store["cbb/" + DG + "/swap.json"] = { at: AT, stand: [], ent: null };
  await redo(); await redo();
  const why = await pg.evaluate(() => [!!LIVE_EV.cur.res, (document.querySelector('#liveEv [data-ev="why"]') || {}).innerText || ""]);
  ok(!why[0] && /Load your entries file .* on the DK page's Swap step; after a late swap, press Uploaded/.test(why[1]), "no entries file on record: the card says what to load (" + why[1].slice(0, 70) + ")");
  ok(!errs.length, "no page errors (" + errs.slice(0, 2).join("; ") + ")");
  await b.close();
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
