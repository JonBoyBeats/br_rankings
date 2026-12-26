// The Position swap's cards (2026-12-26, Jon; versions.csv cbb-2026-12-26-pos-cards; DKSwap.cards, swapCardsRun). Part 1: the engine on
// a made-up contest, the search checked against every legal change done the slow way. Part 2: the page on the page fixture.
//   node tests/dk_swap_cards.js [root dir]
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const W = require(path.join(ROOT, "dk_swap.js"));
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 1200))); }

(function () {
  const AT = Date.parse("2026-12-23T20:00Z"), rnd = s => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }, r0 = rnd(5);
  const by = {}, proj = {}, own = {}, ids = [];
  for (let k = 0; k < 24; k++) { const id = "p" + k, late = k >= 10; ids.push(id); by[id] = { name: "Pl " + k, roster: k % 5 === 0 ? "G/F/UTIL" : k % 2 ? "G/UTIL" : "F/UTIL", salary: 5000 + 300 * (k % 7), game: late ? (k % 3 ? "C@D" : "E@F") : "A@B", event: late ? (k % 3 ? "2" : "3") : "1", team: "T" + k % 6, game_start: late ? "2026-12-23T22:00Z" : "2026-12-23T18:00Z", status: "" }; proj[id] = 15 + (k * 7) % 13; own[id] = 10 + (k * 5) % 40; }
  const st = id => Date.parse(by[id].game_start) < AT, mk = seed => { const r = rnd(seed), out = []; for (let s = 0; s < 300; s++) out.push(ids.map(id => proj[id] * (0.4 + 1.2 * r()))); return out; };
  const legalIds = () => { for (;;) { const L = [], sh = ids.slice().sort(() => r0() - 0.5); for (const slot of W.SLOTS) { const x = sh.find(id => L.indexOf(id) < 0 && by[id].roster.split("/").indexOf(slot) >= 0); if (!x) break; L.push(x); } if (L.length === 8 && L.reduce((t, id) => t + by[id].salary, 0) <= 50000 && L.filter(st).length >= 3 && L.filter(id => !st(id)).length >= 3) return L; } };
  const field = []; for (let e = 0; e < 60; e++) field.push(legalIds());
  const ours = field.slice(0, 4).map((L, e) => ({ entryId: "E" + e, contestId: "1", ids: L }));
  const standings = { entries: field.map((L, e) => ({ entryId: "E" + e, slots: L.map((id, k) => ({ slot: W.SLOTS[k], name: st(id) ? by[id].name : null })) })) };
  const table = { 1: 50, 2: 25, 3: 15, 4: 10, 5: 10 }, o = () => ({ by, own, standings, ours, plays: {}, at: AT, nights: mk(1), nights2: mk(2), ids, table, M: 4, random: rnd(3), random2: rnd(4), proj, cut: 0.06 });
  const K = W.cards(o()), X = W.run(Object.assign(o(), { probe: 1 })), togo = id => proj[id] * (st(id) ? (X.left[id] == null ? 1 : X.left[id]) : 1);
  // the slow way: every legal change of 1-3 players, each scored from the board itself
  const col = {}; ids.forEach((id, k) => col[id] = k);
  const slow = (e, L) => { let n = 0; for (let s = 0; s < 300; s++) { let x = X.F[s][e] - 0.06 * L.reduce((t, id) => t + togo(id), 0); ours[e].ids.filter(id => !st(id)).forEach(id => x -= X.nights[s][col[id]]); L.filter(id => !st(id)).forEach(id => x += X.nights[s][col[id]]); let up = 0; for (let j = 0; j < 60; j++) if (j !== e && X.F[s][j] > x + 1e-9) up++; if (up < 10) n++; } return n / 300; };
  const subs = (a, k) => !k ? [[]] : a.length < k ? [] : subs(a.slice(1), k - 1).map(z => [a[0], ...z]).concat(subs(a.slice(1), k));
  let same = true, legal = true, det = [];
  ours.forEach((r, e) => { const b = K.search(r.entryId), op = r.ids.filter(id => !st(id)), C = ids.filter(id => !st(id) && r.ids.indexOf(id) < 0); let top = slow(e, r.ids); const was = top;
    for (const k of [1, 2, 3]) subs(op, k).forEach(out => subs(C, k).forEach(inn => { const L = W.applySwaps(r.ids, out.map((id, q) => [id, inn[q]]), by, st); if (!L || !W.validate(r.ids, L, by, st).ok) return; const v = slow(e, L); if (v > top) top = v; }));
    const got = b.ids ? b.found : was; det.push([was, top, got]); if (Math.abs(got - top) > 1e-9) same = false;
    if (b.ids && (!W.validate(r.ids, b.ids, by, st).ok || b.out.length > 3 || b.out.some(st) || b.inn.some(st) || Math.abs(slow(e, b.ids) - b.found) > 1e-9)) legal = false; });
  check("engine: the search finds the same best chance as every legal 1, 2 and 3 player change scored the slow way", same, JSON.stringify(det));
  check("engine: what it returns is legal (salary, slots, started players where they were), three players at most", legal && det.some(d => d[1] > d[0]), JSON.stringify(det));
  const s0 = K.stats("E0", ours[0].ids, [ours[0].ids.filter(id => !st(id))[0]]), s1 = K.stats("E0", ours[0].ids), b0 = K.search("E0");
  check("engine: the numbers shown come from the second nights; the chances are ordered (1st <= top 1% <= top 10), and his best nights are kept to one in five", s0.top === s1.top && s0.first <= s0.top1 + 1e-9 && s0.top1 <= s0.top + 1e-9 && s0.big >= 0 && s0.big <= 1 && s0.ahead >= 0 && s0.ahead < 60 && Object.values(s0.with).every(v => v >= 0 && v <= s0.ahead + 1e-9) && K.T === 10 && K.T1 === 1, JSON.stringify([s0.top, s0.big, s0.ahead, s0.with]));
  if (b0.ids) { const key = b0.ids.slice().sort().join(), b2 = K.search("E0", L => L.slice().sort().join() === key); check("engine: a refused lineup (one you already have there) is passed over for the next best", !b2.ids || (b2.ids.slice().sort().join() !== key && b2.found <= b0.found), ""); }
  const P = (...x) => Int32Array.from(x), many = (v, n) => Array(n).fill(v);
  check("engine: clear reads nights gained less lost over the root of their sum", K.clear(P(...many(20, 9), 1), P(...many(3, 9), 1), 10) === 3 && K.clear(P(3, 20), P(20, 3), 10) === 0 && K.clear(P(1, 1, 1, 1), P(9, 9, 9, 9), 1) === -2, "");
  // the guard: an impossible-to-keep bar (every loss at places 1-3 counts) never lets through a swap that clearly costs them on the search's nights
  const plc = (e, L) => { const q = []; for (let s = 0; s < 300; s++) { let x = X.F[s][e] - 0.06 * L.reduce((t, id) => t + togo(id), 0); ours[e].ids.filter(id => !st(id)).forEach(id => x -= X.nights[s][col[id]]); L.filter(id => !st(id)).forEach(id => x += X.nights[s][col[id]]); let up = 0; for (let j = 0; j < 60; j++) if (j !== e && X.F[s][j] > x + 1e-9) up++; q.push(up + 1); } return q; };
  check("engine: a guarded search never returns a swap that clearly lowers a guarded place; a cash search aims at the cash place", ours.every((r, e) => { const g = K.search(r.entryId, null, 30, [10, 5, 1]); if (!g.ids) return true; const a = plc(e, r.ids), b = plc(e, g.ids); return [10, 5, 1].every(k => K.clear(a, b, k) > -2) && Math.abs(b.filter(v => v <= 30).length / 300 - g.found) < 1e-9 && g.found > g.was; }), "");
  const bn = b0.ids ? b0.inn[0] : null, K2 = W.cards(Object.assign(o(), { ban: { [bn]: 1 } })), b3 = K2.search("E0"); check("engine: a fade never comes in", !b3.ids || b3.inn.indexOf(bn) < 0, "");
  const b4 = W.cards(Object.assign(o(), { maxCombos: 1 })).search("E0"); check("engine: too many sets -> pairs at most, and it says so", b4.few && (!b4.ids || b4.out.length <= 2), "");
})();

const { chromium } = require("playwright");
(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "swtools-")), { viewport: { width: 1440, height: 1000 } });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va|contest_library/, r => r.fulfill({ status: 404, body: "" }));
  await pg.route(/site\.api\.espn\.com\/.*summary/, r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ plays: [] }) }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  const NE = 12;
  const swIn = await pg.evaluate((NE) => {
    const at = Date.parse("2026-11-17T01:30Z"), started = id => Date.parse(byId(id).game_start || "") < at;
    const F = fieldOf().field.slice(0, 80), c = slate.contests.find(x => x.payouts);
    const lines = ["Rank,EntryId,EntryName,TimeRemaining,Points,Lineup,,Player,Roster Position,%Drafted,FPTS"];
    F.forEach((ids, k) => { const sl = DKSim.assign(ctx(), ids), lab = DKSwap.SLOTS;
      lines.push([k + 1, 9100000001 + k, "user" + k, 0, "", sl.map((id, j) => lab[j] + " " + (started(id) ? byId(id).name : "LOCKED")).join(" ")].join(",")); });
    let ent = "Entry ID,Contest Name,Contest ID,Entry Fee,G,G,G,F,F,F,UTIL,UTIL\r\n";
    for (let k = 0; k < NE; k++) { const ours = DKSim.assign(ctx(), F[k]);
      ent += [String(9100000001 + k), '"' + c.name + '"', c.id, "$1"].concat(ours.map(id => '"' + byId(id).name + " (" + id + ")" + (started(id) ? " (LOCKED)" : "") + '"')).join(",") + "\r\n"; }
    const d = new Date(at), pad = x => String(x).padStart(2, "0");
    return { stand: lines.join("\r\n") + "\r\n", ent, cid: String(c.id), at, local: d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes()) };
  }, NE);
  await pg.evaluate(() => { showStep("swap"); const f = document.getElementById("swapField"); f.value = "stand"; f.dispatchEvent(new Event("change")); });
  await pg.evaluate(v => { document.getElementById("swapAt").value = v; }, swIn.local);
  await pg.setInputFiles("#swapStand", { name: "contest-standings-" + swIn.cid + ".csv", mimeType: "text/csv", buffer: Buffer.from(swIn.stand) });
  await pg.setInputFiles("#swapEnt", { name: "DKEntries.csv", mimeType: "text/csv", buffer: Buffer.from(swIn.ent) });
  await pg.waitForFunction(() => SWAP.ent && SWAP.ent.rows.length);
  await pg.evaluate(() => { window.tagsOn = () => true; if (!state.pieces) state.pieces = {}; renderSwapList(); swapToolsPaint(); });
  const run = async () => { await pg.click("#swapPos"); await pg.waitForFunction(() => !document.getElementById("swapPos").disabled && /entries read/.test(document.getElementById("swapStatus").textContent), null, { timeout: 180000 }); return pg.evaluate(() => $("swapStatus").textContent); };
  const m1 = await run();
  const r = await pg.evaluate(() => ({ n: SWAP.res.length, cards: SWAP.cards.length, cash: SWAP.cards.filter(d => d.cash).map(d => d.m.after.cash - d.m.keep.cash), top: SWAP.cards.filter(d => !d.cash).length, reads: SWAP.cards.map(d => d.read), sw: SWAP.cards.filter(d => d.eids).length, min: Math.min(...SWAP.cards.filter(d => !d.cash).map(d => d.m.keep.top)), acc: Object.keys(SWAP.acc).length, dom: document.querySelectorAll(".pcard").length, btn: document.querySelectorAll(".pcSwap").length, exp: $("swapExport").disabled, all: $("swapAll").hidden,
    rows: [...document.querySelectorAll("#swapCards .pcard")].filter(c => c.querySelector(".pcSwap")).map(c => c.querySelectorAll("tbody tr").length), up: SWAP.cards.every(d => !d.eids || (d.cash ? d.m.after.cash > d.m.keep.cash : d.m.after.top > d.m.keep.top)), k: SWAP.cards.map(d => (d.out || []).length), ev: !$("swapEV").hidden, txt: $("swapBox").textContent }));
  check("page: a card for each lineup with a 10%+ shot, one swap at most on it (1 to 3 players), better on the second nights; nothing picked, the export off", r.n === NE && r.cards > 0 && r.dom === r.cards && r.sw > 0 && r.btn === r.sw && r.min >= 0.10 && r.acc === 0 && r.exp && r.all && r.up && r.k.every(k => k <= 3), JSON.stringify(Object.assign({}, r, { txt: 0 })));
  check("page: the swap cards carry the mock-up's rows and the new ones (if he goes off, who ahead has him), and Your night so far still shows", r.rows.every(k => k === 8) && r.ev && /go(es)? off/.test(r.txt) && /likely have/.test(r.txt) && /Projected lines: 1st \d+, 10th \d+, cash \d+/.test(r.txt) && !/NaN|undefined/.test(r.txt), JSON.stringify(r).slice(0, 900));
  check("page: every cash line adds 5+ points of cash chance; every card is read Swap, Your call or Keep, and says it", r.cash.every(g => g >= 0.05) && r.reads.every(x => !x || ["swap", "call", "keep"].indexOf(x) >= 0) && (!r.cash.length || /Cash line only/.test(r.txt)) && /(Swap: top|Your call: top|Keep: )/.test(r.txt), JSON.stringify([r.cash, r.reads]));
  await pg.locator(".pcSwap").first().click();
  const a = await pg.evaluate(() => { const E = swapEdits(), d = SWAP.cards.find(x => x.eids), by = SWAP.by, st = id => Date.parse(by[id].game_start || "") < SWAP.at, x = DKSwap.exportEntries(SWAP.ent, E, by, st), again = x.csv && DKSwap.parseEntries(x.csv);
    swapLog(E); const L = store("dkcbb-swaplog:" + slate.draft_group_id), e = L[L.length - 1];
    return { n: Object.keys(E).length, want: d.eids.length, err: x.errors, exp: $("swapExport").disabled, same: d.eids.every(id => again.rows.find(z => z.entryId === id).ids.slice().sort().join() === d.next.slice().sort().join()), started: d.eids.every(id => SWAP.ent.rows.find(z => z.entryId === id).ids.every((p, k) => !st(p) || E[id][k] === p)),
      others: again.rows.filter(z => d.eids.indexOf(z.entryId) < 0).every(z => z.ids.join() === SWAP.ent.rows.find(y => y.entryId === z.entryId).ids.join()), log: [e.tool, e.cut, e.cards.length, e.cards.filter(c => c.taken).length], ids: /91000000\d\d/.test(JSON.stringify(e)) }; });
  check("page: Swap picks that card's entries only; the export is legal, carries the swapped lineup, and leaves the rest as entered", a.n === a.want && a.n > 0 && !a.err.length && !a.exp && a.same && a.started && a.others, JSON.stringify(a));
  check("page: the log keeps every card, taken or passed, with no entry IDs", a.log[0] === "pos" && a.log[1] === 0.06 && a.log[2] === r.cards && a.log[3] === 1 && !a.ids, JSON.stringify(a.log));
  await pg.locator(".pcKeep").first().click();
  check("page: Keep undoes it", await pg.evaluate(() => Object.keys(SWAP.acc).length === 0 && $("swapExport").disabled));
  const F = await pg.evaluate(() => { const n = {}; SWAP.cards.forEach(d => (d.inn || []).forEach(id => { n[id] = (n[id] || 0) + 1; })); const id = Object.keys(n).sort((a, b) => n[b] - n[a])[0], O = SWAP.cards.find(d => d.out).out[0]; state.excl[id] = 1; state.stars = { [O]: 1 }; save(); renderPlayers(); return id; });
  await run();
  const f2 = await pg.evaluate(F => ({ ins: SWAP.cards.some(d => (d.inn || []).indexOf(F) >= 0), marks: SWAP.cards.filter(d => (d.out || []).some(id => starOn(id))).length, said: (($("swapBox").textContent.match(/Takes out your core/g)) || []).length }), F);
  check("page: a fade never comes in; a card taking a core out says so", !f2.ins && f2.marks === f2.said, JSON.stringify(f2));
  await pg.evaluate(() => { SWAP_CARD.min = 1.01; }); await run();
  check("page: no lineup with a real shot -> says so, nothing to swap", await pg.evaluate(() => !!$("swapNoCards") && SWAP.cards.every(d => d.cash)));
  await pg.evaluate(() => { slate.contests.find(c => c.payouts && String(c.id) === SWAP.ent.rows[0].contestId).payouts = [[1, 1, 100], [2, 25, 10]]; });
  await pg.evaluate(() => { SWAP_CARD.cash = 0.001; SWAP_CARD.clear = 0.5; state.stars = {}; }); await run();
  const c9 = await pg.evaluate(() => { const b = $("swapCash") && $("swapCash").querySelector(".pcSwap"); if (!b) return { n: 0 }; b.click(); const d = SWAP.cards[+b.dataset.n]; return { n: SWAP.cards.length, dom: document.querySelectorAll("#swapCash .pcard").length, acc: Object.keys(swapEdits()).sort().join() === d.eids.slice().sort().join(), txt: $("swapCash").textContent.slice(0, 200) }; });
  check("page: the cash list (bars lowered to fill it) shows a line each, and its Swap picks its own entries", c9.n > 0 && c9.dom === c9.n && c9.acc && !/NaN|undefined/.test(c9.txt), JSON.stringify(c9));
  console.log(m1.slice(0, 200));
  check("no page errors", errors.length === 0, errors.join(" | "));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
