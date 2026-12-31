// The two late swap tools (2026-12-23, Jon; versions.csv cbb-2026-12-23-swap-tools; Process: Tags): NEWS SWAP (DKSwap.news: no
// simulation, only what changed since the baseline, raw projection, the tags hold) and POSITION SWAP (swapRun("pos"): the engine
// with fades banned, a 5-point give-up cap and a Solid / Mixed / Fragile verdict). Part 1: DKSwap.news on a made-up pool, no page.
// Part 2: the page on the page fixture, tagsOn forced (the fixture has no Gajewski file, so the projections are the page's own).
//   node tests/dk_swap_tools.js [root dir]
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const W = require(path.join(ROOT, "dk_swap.js"));
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 1200))); }

// ---------------- Part 1: DKSwap.news, pure ----------------
(function () {
  const AT = Date.parse("2026-12-23T20:00Z"), late = "2026-12-23T22:00Z", early = "2026-12-23T19:00Z";
  const by = {}, proj = {};
  for (let k = 0; k < 40; k++) { const id = "p" + k; by[id] = { name: "Player " + k, roster: "G/F", salary: 5000 + 10 * (k % 5), game_start: k < 6 ? early : late, status: "" }; proj[id] = 20 + (k % 10); }
  const mk = () => { const ours = []; for (let e = 0; e < 20; e++) { const ids = []; for (let j = 0; j < 8; j++) ids.push("p" + ((e + j * 3) % 30)); ours.push({ entryId: "E" + e, contestId: e < 10 ? "c1" : "c2", ids }); } return ours; };
  const started = id => Date.parse(by[id].game_start) < AT, run = o => W.news(Object.assign({ by, at: AT, proj, ours: mk(), cap: 0.4, min: 4, maxSwaps: 4 }, o));
  const cnt = (R, id) => R.proposals.filter(p => p.next.indexOf(id) >= 0).length, steps = R => [].concat(...R.proposals.map(p => p.steps));
  const legal = R => R.proposals.every(p => p.next && p.next.length === 8 && new Set(p.next).size === 8 && W.validate(p.ids, p.next, by, started).ok && p.ids.every((id, k) => !started(id) || p.next[k] === id));
  const noDup = R => { const s = {}; let ok = true; R.proposals.forEach((p, k) => { const key = (k < 10 ? "c1" : "c2") + "|" + p.next.slice().sort().join(","); if (s[key]) ok = false; s[key] = 1; }); return ok; };
  const sum = ids => ids.reduce((t, id) => t + (PJ[id] || 0), 0); let PJ = proj;

  const R0 = run({ changed: {} });
  check("news: nothing changed -> no swap in any entry", steps(R0).length === 0 && R0.proposals.length === 20 && R0.proposals.every(p => p.next.join() === p.ids.join()));
  // p35 (held by none) goes up: 3 points over the weakest player anyone holds (20) is under the bar, 8 over is not
  PJ = Object.assign({}, proj, { p35: 23 }); const R3 = run({ proj: PJ, changed: { p35: 1 } });
  check("news: a changed player worth under 4 points to every lineup -> nothing", steps(R3).length === 0, JSON.stringify(steps(R3).slice(0, 3)));
  PJ = Object.assign({}, proj, { p35: 60 }); const R8 = run({ proj: PJ, changed: { p35: 1 } });
  const anchored = (R, f) => R.proposals.every(p => !p.steps.length || p.steps.some(f)), upOnly = (R, f) => steps(R).every(s => f(s) ? s.kind === "news" : s.kind === "up");
  check("news: worth 4+ -> proposed: every touched entry has its news swap (the changed player in), every other swap is an upgrade alongside (kind up, 1+ point each), each swapped lineup gains 4+, the lineups legal (started players where they were), no two of a contest's entries the same",
        steps(R8).length > 0 && anchored(R8, s => s.kind === "news" && s.swap[1] === "p35") && upOnly(R8, s => s.swap[1] === "p35") && steps(R8).filter(s => s.kind === "up").every(s => s.gain >= 1 - 1e-9) && R8.proposals.every(p => !p.steps.length || sum(p.next) - sum(p.ids) >= 4 - 1e-9) && legal(R8) && noDup(R8),
        JSON.stringify([steps(R8).length, legal(R8), noDup(R8)]));
  // up to four players an entry (2026-12-24): 3- and 4-swap entries exist, only where the news is; two swaps when asked; no anchor -> nothing though upgrades exist everywhere
  const n34 = R8.proposals.filter(p => p.steps.length >= 3).length, R82 = run({ proj: PJ, changed: { p35: 1 }, maxSwaps: 2 });
  check("news: up to four swaps an entry (3- and 4-swap entries, each with its news swap and never more than four); maxSwaps 2 keeps it to two",
        n34 > 0 && R8.proposals.every(p => p.steps.length <= 4) && R82.proposals.every(p => p.steps.length <= 2) && steps(R82).length > 0 && anchored(R82, s => s.kind === "news"), JSON.stringify([n34, R8.proposals.map(p => p.steps.length)]));
  const upgradesExist = mk().some(r => r.ids.some(id => !started(id) && proj[id] <= 22));
  check("news: no anchor, nothing moves, though upgrades exist (nothing changed; and a riser worth under the bar to every lineup unlocks nothing)", upgradesExist && steps(run({ changed: {} })).length === 0 && steps(R3).length === 0);
  const before = {}; mk().forEach(r => r.ids.forEach(id => { before[id] = (before[id] || 0) + 1; }));
  const after8 = {}; R8.proposals.forEach(p => p.next.forEach(id => { after8[id] = (after8[id] || 0) + 1; }));
  check("news: across the multi-swaps no untagged player passes 40% of the entries through a swap (8 of 20), upgrades alongside included",
        Object.keys(after8).every(id => after8[id] <= Math.max(8, before[id] || 0)), JSON.stringify(Object.keys(after8).filter(id => after8[id] > Math.max(8, before[id] || 0)).map(id => [id, before[id] || 0, after8[id]])));
  // order: the result does not depend on the file's order (largest gain first, ties by entry id)
  const rev = W.news({ by, at: AT, proj: PJ, ours: mk().reverse(), cap: 0.4, min: 4, maxSwaps: 4, changed: { p35: 1 } }), keyOf = R => R.proposals.map(p => p.entryId + ":" + p.next.slice().sort().join(",")).sort().join("|");
  check("news: the same result whatever order the entries file is in", keyOf(rev) === keyOf(R8));
  check("news: the 40% cap: the changed, untagged player comes into at most 8 of the 20 entries", cnt(R8, "p35") === 8 && R8.stats.capLim === 8, String(cnt(R8, "p35")));
  const R8k = run({ proj: PJ, changed: { p35: 1 }, keep: { p35: 1 } });
  check("news: a tagged player is free of the cap", cnt(R8k, "p35") > 8, String(cnt(R8k, "p35")));
  // the weakest unstarted players are cores / pieces: never the one swapped out
  const keep = {}; Object.keys(by).forEach(id => { if (!started(id) && proj[id] <= 21) keep[id] = 1; });
  const RK = run({ proj: PJ, changed: { p35: 1 }, keep });
  check("news: a core or piece is never swapped out", steps(RK).length > 0 && steps(RK).every(s => !keep[s.swap[0]]), JSON.stringify(steps(RK).filter(s => keep[s.swap[0]])));
  const RB = run({ proj: PJ, changed: { p35: 1 }, ban: { p35: 1 } });
  check("news: a fade never comes in, whatever his number", cnt(RB, "p35") === 0 && steps(RB).length === 0);
  // a changed player going down (p10: 20 -> 2) is swapped out where a 4+ upgrade exists
  PJ = Object.assign({}, proj, { p10: 2 }); const RD = run({ proj: PJ, changed: { p10: -1 } }), had = mk().filter(r => r.ids.indexOf("p10") >= 0).length;
  check("news: a changed player whose number fell leaves the lineups that hold him", had > 0 && cnt(RD, "p10") === 0 && anchored(RD, s => s.swap[0] === "p10" && s.kind === "news") && upOnly(RD, s => s.swap[0] === "p10") && legal(RD), JSON.stringify([had, cnt(RD, "p10")]));
  // a started player's news changes nothing (p2 started)
  PJ = Object.assign({}, proj, { p2: 0 }); const RS = run({ proj: PJ, changed: { p2: -1 } });
  check("news: a player whose game has started never moves", steps(RS).length === 0);
  // stands
  PJ = proj; const RP = run({ changed: { p36: 0 }, keep: { p36: 1 }, bring: [{ id: "p36", share: 0.10 }] });
  const costs = steps(RP).filter(s => s.kind === "stand").map(s => -s.gain);
  check("stand: a player tagged piece after the baseline reaches 10% of the entries (2 of 20), in the cheapest lineups, whatever the 4-point bar",
        cnt(RP, "p36") === 2 && steps(RP).filter(s => s.kind === "stand").length === 2 && steps(RP).every(s => s.kind === "stand" ? s.swap[1] === "p36" : s.kind === "up") && Math.max(...costs) <= 20 - proj.p36 + 1e-9 && legal(RP) && noDup(RP), JSON.stringify([cnt(RP, "p36"), costs]));
  const RC = run({ changed: { p36: 0 }, keep: { p36: 1 }, bring: [{ id: "p36", share: 0.60 }] });
  check("stand: tagged core -> 60% (12 of 20)", cnt(RC, "p36") === 12 && !RC.stats.short.length, JSON.stringify([cnt(RC, "p36"), RC.stats.short]));
  const RSt = run({ changed: { p3: 0 }, keep: { p3: 1 }, bring: [{ id: "p3", share: 0.60 }] });
  check("stand: a player whose game has started cannot be brought in, and the run says he is short", steps(RSt).length === 0 && RSt.stats.short.length === 1 && RSt.stats.short[0].id === "p3");
  const hadF = mk().filter(r => r.ids.indexOf("p12") >= 0).length, RF = run({ changed: { p12: 0 }, ban: { p12: 1 }, drop: { p12: 1 } });
  check("stand: a player faded after the baseline leaves every lineup (the best replacement by projection, cap and all), nothing stuck",
        hadF > 0 && cnt(RF, "p12") === 0 && steps(RF).filter(s => s.kind === "fade").length === hadF && !RF.stats.stuck.length && legal(RF) && noDup(RF), JSON.stringify([hadF, cnt(RF, "p12"), RF.stats.stuck]));
  // the tighter rule behind the flag (free: false): an upgrade alongside must use salary the news freed (or supply salary it needs)
  const b2 = {}, p2 = {}, add = (id, sal, pr, st) => { b2[id] = { name: id, roster: "G/F", salary: sal, game_start: st ? early : late, status: "" }; p2[id] = pr; };
  ["L1", "L2", "L3", "L4"].forEach(id => add(id, 6250, 25, true));
  add("A", 8000, 5); add("B", 5000, 20); add("C", 6000, 25); add("D", 6000, 25);          // the lineup's four open players: A fell (30 -> 5), the cap is spent
  add("N", 5000, 28); add("U", 8000, 40); add("V", 6000, 30); add("W", 6000, 29);          // N rose; U costs 3,000 more than B (affordable only once A -> N frees it); V and W are same-salary upgrades
  const one = [{ entryId: "T1", contestId: "c", ids: ["L1", "L2", "L3", "A", "L4", "B", "C", "D"] }], st2 = id => Date.parse(b2[id].game_start) < AT;
  const mk2 = o => W.news(Object.assign({ by: b2, at: AT, proj: p2, ours: one.map(r => Object.assign({}, r, { ids: r.ids.slice() })), min: 4, maxSwaps: 4, changed: { A: -1, N: 1 } }, o)).proposals[0];
  const fr = mk2({}), ti = mk2({ free: false }), sw = q => q.steps.map(x => x.swap.join(">") + ":" + x.kind).sort().join(" "), salOf2 = ids => ids.reduce((t, id) => t + b2[id].salary, 0);
  check("news, any upgrade (free, the default): the news swap A -> N plus three upgrades alongside, four players, under the cap",
        fr.steps.length === 4 && fr.steps.filter(x => x.kind === "news").length === 1 && fr.steps.some(x => x.swap[0] === "A" && x.swap[1] === "N" && x.kind === "news") && ["U", "V", "W"].every(id => fr.next.indexOf(id) >= 0) && salOf2(fr.next) <= 50000 && W.validate(fr.ids, fr.next, b2, st2).ok, sw(fr));
  check("news, the tighter rule (free: false): only upgrades that spend the salary the news freed (U in); the same-salary upgrades the lineup could always afford are left (D stays)",
        ti.steps.some(x => x.swap[0] === "A" && x.swap[1] === "N") && ti.next.indexOf("U") >= 0 && ti.next.indexOf("D") >= 0 && ti.steps.length < 4 && salOf2(ti.next) <= 50000 && W.validate(ti.ids, ti.next, b2, st2).ok, sw(ti));
  check("news: with no news in the lineup (nothing changed) the same upgrades are not made, in either mode", mk2({ changed: {} }).steps.length === 0 && mk2({ changed: {}, free: false }).steps.length === 0);
  // two entries of one contest whose best sets would make the same lineup: the later-settled one takes its next best
  const two = [{ entryId: "T1", contestId: "c", ids: ["L1", "L2", "L3", "A", "L4", "B", "C", "D"] }, { entryId: "T2", contestId: "c", ids: ["L1", "L2", "L3", "A", "L4", "B", "C", "W"] }];
  const R2 = W.news({ by: b2, at: AT, proj: p2, ours: two, min: 4, maxSwaps: 4, changed: { A: -1, N: 1 } }), k2 = R2.proposals.map(q => q.next.slice().sort().join(","));
  check("news: no two of a contest's entries end the same lineup (the second takes its next best set)", k2[0] !== k2[1] && R2.proposals.every(q => q.steps.length > 0 && W.validate(q.ids, q.next, b2, st2).ok), JSON.stringify(k2));
  // together (2026-12-30, Jon: "I shouldn't break up my lineups across contests with news swaps"): the copies of a lineup take the same swaps or none
  const mkT = () => { const o = []; for (let e = 0; e < 10; e++) for (let k = 0; k < (e % 3) + 1; k++) { const ids = []; for (let j = 0; j < 8; j++) ids.push("p" + ((e * 3 + j * 3) % 30)); o.push({ entryId: "T" + e + "_" + k, contestId: "c" + k, ids: k === 1 ? ids.map((id, j) => started(id) ? id : null).map((id, j, a) => id || ids.filter(x => !started(x))[ids.filter(x => !started(x)).length - 1 - a.slice(0, j).filter(x => !x).length]) : ids }); } return o; };
  const T0 = mkT(), NT = T0.length, runT = o => W.news(Object.assign({ by, at: AT, proj, ours: mkT(), cap: 0.4, min: 4, maxSwaps: 4, together: true }, o));
  const setOf = ids => ids.slice().sort().join(","), apart = R => { const g = {}; R.proposals.forEach(p => { (g[p.entryId.split("_")[0]] = g[p.entryId.split("_")[0]] || {})[setOf(p.next)] = 1; }); return Object.keys(g).filter(k => Object.keys(g[k]).length > 1); };
  const legT = R => R.proposals.length === NT && R.proposals.every((p, i) => p.entryId === T0[i].entryId && p.next.length === 8 && W.validate(p.ids, p.next, by, started).ok && p.ids.every((id, k) => !started(id) || p.next[k] === id));
  const nT = {}; T0.forEach(r => r.ids.forEach(id => { nT[id] = (nT[id] || 0) + 1; }));
  const capT = (R, lim) => { const c = {}; R.proposals.forEach(p => p.next.forEach(id => { c[id] = (c[id] || 0) + 1; })); return Object.keys(c).filter(id => c[id] > Math.max(lim, nT[id] || 0)); };
  PJ = Object.assign({}, proj, { p35: 60, p38: 45 });
  const A1 = runT({ proj: PJ, changed: { p35: 1, p38: 1 } }), A0 = runT({ proj: PJ, changed: { p35: 1, p38: 1 }, together: false });
  check("together: every copy of a lineup across contests (its players in other slots included) ends the same lineup; off, the same run splits them", steps(A1).length > 0 && !apart(A1).length && apart(A0).length > 0 && legT(A1), JSON.stringify([steps(A1).length, apart(A1), apart(A0), legT(A1)]));
  check("together: no untagged player passes 40% of the entries, every copy counted", !capT(A1, Math.floor(0.4 * NT)).length && cnt(A1, "p35") > 0, JSON.stringify([NT, cnt(A1, "p35"), capT(A1, Math.floor(0.4 * NT))]));
  const A2 = runT({ changed: { p36: 0 }, keep: { p36: 1 }, bring: [{ id: "p36", share: 0.30 }] }), tg = Math.ceil(0.30 * NT - 1e-9);
  check("together: a new tag reaches his share, past it by less than one lineup's copies", cnt(A2, "p36") >= tg && cnt(A2, "p36") < tg + 3 && !apart(A2).length && A2.stats.kinds.stand === cnt(A2, "p36"), JSON.stringify([tg, cnt(A2, "p36"), A2.stats.kinds]));
  const A3 = runT({ changed: { p36: 0 }, keep: { p36: 1 }, capOf: { p36: 0.20 }, floorOf: { p36: 0.10 }, bring: [{ id: "p36", share: 0.10 }] });
  check("together: a capped piece never passes his ceiling", cnt(A3, "p36") >= Math.ceil(0.1 * NT - 1e-9) && cnt(A3, "p36") <= Math.floor(0.2 * NT) && !apart(A3).length, String(cnt(A3, "p36")));
  // three copies, an Out player, and room for only two more of the one replacement: he leaves two of them, the third says he is stuck
  const b3 = {}, p3 = {}; ["L1", "L2", "L3", "L4", "M1", "M2", "M3"].forEach(id => { b3[id] = { name: id, roster: "G/F", salary: 5000, game_start: early, status: "" }; p3[id] = 20; });
  ["A", "N"].forEach(id => { b3[id] = { name: id, roster: "G/F", salary: 5000, game_start: late, status: "" }; p3[id] = id === "N" ? 25 : 0; });
  const three = [0, 1, 2].map(k => ({ entryId: "Z" + k, contestId: "c" + k, ids: ["L1", "L2", "L3", "L4", "M1", "M2", "M3", "A"] }));
  const A4 = W.news({ by: b3, at: AT, proj: p3, ours: three, cap: 0.7, min: 4, maxSwaps: 4, changed: { A: -1 }, drop: { A: 1 }, dropKind: { A: "out" }, ban: { A: 1 }, together: true });
  check("together: a player who must go leaves the copies there is room for, one by one, and only the rest are stuck", cnt(A4, "N") === 2 && cnt(A4, "A") === 1 && A4.stats.stuck.length === 1, JSON.stringify([cnt(A4, "N"), cnt(A4, "A"), A4.stats.stuck]));
})();

// ---------------- Part 2: the page ----------------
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
  const off = await pg.evaluate(() => { renderSwapList(); return [$("swapNews").hidden, $("swapPos").hidden, $("swapRun").hidden, $("swapTools").hidden]; });
  check("off (any process but Tags): LATE SWAP alone, the two tools and their line hidden", JSON.stringify(off) === "[true,true,false,true]", JSON.stringify(off));
  await pg.setInputFiles("#swapStand", { name: "contest-standings-" + swIn.cid + ".csv", mimeType: "text/csv", buffer: Buffer.from(swIn.stand) });
  // the old button first, untouched by the tools
  await pg.setInputFiles("#swapEnt", { name: "DKEntries.csv", mimeType: "text/csv", buffer: Buffer.from(swIn.ent) });
  await pg.waitForFunction(() => SWAP.ent && SWAP.ent.rows.length);
  await pg.click("#swapRun");
  await pg.waitForFunction(() => !document.getElementById("swapRun").disabled && /entr/.test(document.getElementById("swapStatus").textContent), null, { timeout: 180000 });
  const old = await pg.evaluate(() => ({ ins: [].concat(...SWAP.res.map(p => p.steps.map(x => x.swap[1]))), tool: SWAP.tool, n: SWAP.res.length, withSw: SWAP.res.filter(p => p.steps.length).length, acc: Object.keys(SWAP.acc).length, verdict: SWAP.res.some(p => p.verdict), head: document.querySelector('#swapTbl th[data-ss="top1"]').textContent,
    base: newsBase() && newsBase().why }));
  check("LATE SWAP as before: no tool, no verdict, every proposal ticked, the Top 1% column", old.tool == null && old.n === NE && old.acc === old.withSw && !old.verdict && /^Top 1%/.test(old.head), JSON.stringify(old));
  check("an entries file first added after lock saves no baseline (the fallback runs)", old.base == null, String(old.base));
  // no baseline: a typed Proj is the news, a piece your entries don't hold is brought in, a fade still held is taken out
  const fb = await pg.evaluate(() => { window.tagsOn = () => true; if (!state.pieces) state.pieces = {}; state.stars = {}; const at = swapNow(), st = r => Date.parse(r.game_start || "") < at, held = {}; SWAP.ent.rows.forEach(r => r.ids.forEach(id => { held[id] = (held[id] || 0) + 1; }));
    const un = rows.filter(r => usable(r) && !st(r)), free = un.filter(r => !held[r.id]).sort((a, b) => a.salary - b.salary), D = un.filter(r => held[r.id]).sort((a, b) => held[b.id] - held[a.id])[0];
    state.proj[free[0].id] = proj(free[0]) + 1; state.pieces[free[1].id] = 1; state.excl[D.id] = 1; save(); renderPlayers(); renderSwapList();
    const C = newsChanged(), line = $("newsLine").textContent;
    return swapNewsRun().then(msg => { const cnt = {}; SWAP.res.forEach(p => p.next.forEach(id => { cnt[id] = (cnt[id] || 0) + 1; }));
      const r = { base: C.base, chg: C.changed, bring: C.bring, drop: Object.keys(C.drop), X: free[0].id, Z: free[1].id, D: D.id, dHeld: held[D.id], cz: cnt[free[1].id] || 0, cd: cnt[D.id] || 0, line, msg };
      delete state.proj[free[0].id]; state.pieces = {}; delete state.excl[D.id]; save(); newsBaseSave("entries file added"); return r; }); });
  check("no baseline: a typed Proj is the news; a piece your entries hold under 10% of is brought in and a fade still in a lineup is taken out (said on the line and in the result, with the counts)",
        fb.base === null && fb.chg[fb.X] === 1 && fb.bring.length === 1 && fb.bring[0].id === fb.Z && fb.drop.join() === fb.D && fb.cz >= 2 && fb.cd < fb.dHeld && /no baseline saved/.test(fb.line) && /piece, in 0 of 12 entries/.test(fb.line) &&
        /your tag in: .* 0 \u2192 \d+ of your 12 entries \(his tag asks for 2\)/.test(fb.msg) && /your fade out: /.test(fb.msg) && /no baseline was saved/.test(fb.msg), JSON.stringify(fb));

  // ---- tools on ----
  const on = await pg.evaluate(() => { window.tagsOn = () => true; if (!state.pieces) state.pieces = {}; state.stars = {}; renderSwapList();
    return { vis: [$("swapNews").hidden, $("swapPos").hidden, $("swapRun").hidden, $("swapTools").hidden], ready: $("swapReadyLine").textContent, news: $("newsLine").textContent, r: swapReady() }; });
  check("Process: Tags: NEWS SWAP and POSITION SWAP in LATE SWAP's place, the readiness line (final / in progress / to tip, the share of your players with real ownership) and the News line with its baseline",
        JSON.stringify(on.vis) === "[false,false,true,false]" && /Position swap: (Ready|Early|Late)/.test(on.ready) && /final, \d+ in progress, \d+ to tip/.test(on.ready) && /real ownership known for \d+% of your players/.test(on.ready) && on.r.fin + on.r.prog > 0 && on.r.known > 0 &&
        /baseline .*entries file added/.test(on.news) && /changed: nothing/.test(on.news), JSON.stringify(on));
  const run = async sel => { await pg.click(sel); await pg.waitForFunction(s => !document.querySelector(s).disabled && document.getElementById("swapStatus").textContent.length > 5, sel, { timeout: 240000 }); return pg.evaluate(() => document.getElementById("swapStatus").textContent); };
  const snap = () => pg.evaluate(() => { const at = SWAP.at, st = id => Date.parse(byId(id).game_start || "") < at, PJ = swapHoldProj(), sum = ids => ids.reduce((t, id) => t + (PJ[id] || 0), 0), n = SWAP.res.length, cnt = {};
    SWAP.res.forEach(p => p.next.forEach(id => { cnt[id] = (cnt[id] || 0) + 1; }));
    return { tool: SWAP.tool, n, steps: [].concat(...SWAP.res.map(p => p.steps.map(x => ({ e: p.entryId, out: x.swap[0], in: x.swap[1], kind: x.kind, gain: x.gain })))), gains: SWAP.res.filter(p => p.steps.length).map(p => sum(p.next) - sum(p.ids)), cnt,
             acc: Object.keys(SWAP.acc).length, withSw: SWAP.res.filter(p => p.steps.length).length, lockedOk: SWAP.res.every(p => p.ids.every((id, k) => !st(id) || p.next[k] === id)),
             exp: (() => { const x = DKSwap.exportEntries(SWAP.ent, swapEdits(), SWAP.by, id => !!SWAP.by[id] && Date.parse(SWAP.by[id].game_start || "") < SWAP.at); return [!!x.csv, x.n, x.errors]; })(),
             why: [...document.querySelectorAll('#swapTbl tr.swr:not([hidden]) td[data-c="top1"]')].map(td => td.textContent), head: document.querySelector('#swapTbl th[data-ss="top1"]').textContent, evHidden: $("swapEV").hidden, sum: $("swapSum").textContent }; });
  const m0 = await run("#swapNews"), s0 = await snap();
  check("news: nothing changed since the baseline -> \"No news: nothing to do\", no swap", /^No news: nothing to do/.test(m0) && s0.tool === "news" && s0.steps.length === 0, m0);
  // the player to bump: unstarted, in the pool, held by none of ours, cheap; the floor: the weakest unstarted player ours hold
  const pick = await pg.evaluate(() => { const at = swapNow(), st = r => Date.parse(r.game_start || "") < at, held = {}; SWAP.ent.rows.forEach(r => r.ids.forEach(id => { held[id] = (held[id] || 0) + 1; }));
    const un = rows.filter(r => usable(r) && !st(r)), heldUn = un.filter(r => held[r.id]), lo = Math.min(...heldUn.map(r => proj(r)));
    const X = un.filter(r => !held[r.id]).sort((a, b) => a.salary - b.salary)[0], Z = un.filter(r => !held[r.id] && r.id !== X.id).sort((a, b) => a.salary - b.salary)[0];
    const D = heldUn.slice().sort((a, b) => held[b.id] - held[a.id])[0];
    return { X: X.id, Z: Z.id, D: D.id, dHeld: held[D.id], lo, px: proj(X) }; });
  await pg.evaluate(([id, v]) => { state.proj[id] = v; save(); renderPlayers(); swapToolsPaint(); }, [pick.X, pick.lo + 3]);
  const line1 = await pg.evaluate(() => $("newsLine").textContent);
  const m1 = await run("#swapNews"), s1 = await snap();
  check("news: a bumped player worth under 4 points to any lineup -> listed as changed, nothing proposed", /changed: (?!nothing)/.test(line1) && s1.steps.length === 0 && /1 changed player/.test(m1), JSON.stringify([line1.slice(0, 160), m1.slice(0, 200)]));
  await pg.evaluate(([id, v]) => { state.proj[id] = v; save(); renderPlayers(); swapToolsPaint(); }, [pick.X, pick.lo + 40]);
  const m2 = await run("#swapNews"), s2 = await snap();
  check("news: worth 4+ -> proposed: every step brings the changed player in, each swapped lineup gains 4+, started players where they were, the export valid, every news swap ticked",
        s2.steps.length > 0 && s2.steps.every(x => x.in === pick.X ? x.kind === "news" : x.kind === "up") && [...new Set(s2.steps.map(x => x.e))].every(e => s2.steps.some(x => x.e === e && x.in === pick.X)) && s2.gains.every(g => g >= 4 - 1e-6) && s2.lockedOk && s2.exp[0] && s2.exp[1] === s2.withSw && s2.acc === s2.withSw, JSON.stringify([s2.steps.length, s2.gains, s2.exp]));
  check("news: up to four players an entry: the row marks the upgrades alongside the news, the summary counts the 3- and 4-swap entries and names the players brought in most with their share before -> after",
        /up to 4 players an entry: \d+ with 3 swaps, \d+ with 4/.test(m2) && /brought in most: .+ \d+% \u2192 \d+% of your entries/.test(m2) && /\d+ upgrades? alongside/.test(m2) && (!s2.steps.some(x => x.kind === "up") || s2.why.some(t => /upgrade alongside \+\d/.test(t))), m2.slice(0, 500));
  check("news: the 40% cap: an untagged player comes into at most 40% of the entries", (s2.cnt[pick.X] || 0) <= Math.floor(0.4 * NE) && (s2.cnt[pick.X] || 0) > 0, String(s2.cnt[pick.X]));
  check("news: the table says why (\"news +x.x\"), the column reads Why, no P&L line, the summary names the tool", s2.why.length > 0 && s2.why.every(t => /news \+\d/.test(t)) && /^Why/.test(s2.head) && s2.evHidden && /^News swap/.test(s2.sum), JSON.stringify([s2.why.slice(0, 3), s2.head, s2.sum.slice(0, 60)]));
  // the tags hold: the players the run swapped out become a core and a piece (before a fresh baseline), a fade gets a huge number after it
  const outs = [...new Set(s2.steps.map(x => x.out))];
  const hold = await pg.evaluate(([outs, X, Y, lo]) => { state.stars[outs[0]] = 1; if (outs[1]) state.pieces[outs[1]] = 1; state.excl[Y] = 1; delete state.proj[X]; save(); newsBaseSave("test");
    state.proj[X] = lo + 40; state.proj[Y] = 500; save(); renderPlayers(); swapToolsPaint(); return { keep: Object.keys(swapTagKeep()), ban: !!swapBan()[Y], chg: newsChanged().list.map(x => x.id) }; }, [outs, pick.X, pick.Z, pick.lo]);
  const m3 = await run("#swapNews"), s3 = await snap();
  check("news: your tags hold: a core or a piece is never swapped out, a fade never comes in (however high his number)",
        hold.keep.length >= 1 && hold.ban && hold.chg.indexOf(pick.X) >= 0 && hold.chg.indexOf(pick.Z) >= 0 && s3.steps.every(x => hold.keep.indexOf(x.out) < 0 && x.in !== pick.Z) && !s3.cnt[pick.Z], JSON.stringify([hold, s3.steps.slice(0, 4)]));
  // stands: Z un-faded and tagged piece after the baseline; D faded after it
  await pg.evaluate(([X, Z, D]) => { delete state.excl[Z]; delete state.proj[Z]; delete state.proj[X]; state.stars = {}; state.pieces = {}; save(); newsBaseSave("test 2");
    state.pieces[Z] = 1; state.excl[D] = 1; save(); renderPlayers(); swapToolsPaint(); }, [pick.X, pick.Z, pick.D]);
  const m4 = await run("#swapNews"), s4 = await snap();
  check("stand: a player tagged piece after the baseline is brought in to 10% of the entries (\"your tag in\"), whatever the 4-point bar",
        (s4.cnt[pick.Z] || 0) >= Math.ceil(0.1 * NE) && s4.steps.filter(x => x.kind === "stand" && x.in === pick.Z).length >= Math.ceil(0.1 * NE) && s4.why.some(t => /your tag in/.test(t)), JSON.stringify([s4.cnt[pick.Z], m4.slice(0, 260)]));
  const stuck = (/(\d+) lineup\(s\) still hold a faded player/.exec(m4) || [0, 0])[1];
  check("stand: a player faded after the baseline leaves every lineup it legally can (\"your fade out\"); any left are counted", pick.dHeld > 0 && (s4.cnt[pick.D] || 0) === +stuck && s4.steps.filter(x => x.kind === "fade" && x.out === pick.D).length === pick.dHeld - stuck && s4.lockedOk && s4.exp[0],
        JSON.stringify([pick.dHeld, s4.cnt[pick.D], stuck, s4.exp]));
  // minutes news: Proj = minutes x Gajewski's rate
  const mn = await pg.evaluate(X => { const r = byId(X); BLEND = BLEND || {}; BLEND.per = BLEND.per || {}; BLEND.per[X] = Object.assign({}, BLEND.per[X], { gajewski: { min: 20, fp: 15 } });
    swcSetMin(X, 28); return { p: state.proj[X], msg: NEWS_TEAM.msg }; }, pick.X);
  check("minutes news: his Proj becomes the minutes x Gajewski's rate (28 x 15/20 = 21.0)", Math.abs(mn.p - 21) < 1e-9 && /28 min x 0\.75 = 21\.0/.test(mn.msg), JSON.stringify(mn));

  // a whole team from the minutes sheet (2026-12-29): his minutes x Gajewski's rate for every row of the team, Gajewski's own number at Gajewski's minutes, undone in one tap
  const tm = await pg.evaluate(async () => {
    const T0 = newsTeams().find(t => rows.filter(r => r.team === t && r.status !== "Out").length >= 5), L = rows.filter(r => r.team === T0 && r.status !== "Out").slice(0, 5), keep = JSON.stringify(state.proj), per = BLEND.per, sl = sheetLoad, S0 = SHEET;
    BLEND.per = Object.assign({}, per); L.forEach((r, i) => { BLEND.per[r.id] = Object.assign({}, per[r.id], { gajewski: i === 4 ? { min: 0, fp: 0 } : { min: 20, fp: 15 } }); });
    const mins = [28, 20, 0, 25, 10], pl = {}; L.forEach((r, i) => { pl[r.id] = { team: T0, min: mins[i], ppm: i === 4 ? 0.5 : 0.75 }; });
    state.proj[L[1].id] = 99; const was = JSON.stringify(state.proj); let read = 0;
    sheetLoad = async () => { read++; SHEET = { key: "x", doc: { players: pl, teams: { [T0]: "2026-12-29T00:13:00.000Z" } }, why: "" }; };
    await newsTeamMinutes(T0); const o = { read, p: L.map(r => state.proj[r.id]), msg: NEWS_TEAM.msg, sel: NEWS_TEAM.t === T0, undo: SWC.undo.length > 0, others: rows.filter(r => r.team !== T0).every(r => state.proj[r.id] === JSON.parse(was)[r.id]) };
    swcUndo(); o.back = JSON.stringify(state.proj) === was || Object.keys(JSON.parse(was)).every(k => state.proj[k] === JSON.parse(was)[k]) && Object.keys(state.proj).length === Object.keys(JSON.parse(was)).length;
    sheetLoad = async () => { SHEET = { key: "x", doc: { players: pl, teams: {} }, why: "" }; }; await newsTeamMinutes(T0); o.unsaved = NEWS_TEAM.msg;
    sheetLoad = sl; SHEET = S0; BLEND.per = per; state.proj = JSON.parse(keep); NEWS_TEAM = { t: "", msg: "" }; save(); renderPlayers(); swapToolsPaint(); return o; });
  check("a team from the sheet: read fresh, 28 x 0.75 = 21, his own number at Gajewski's minutes, 0 at 0, the sheet's rate for one Gajewski has at 0; no other team touched; Undo puts it back; an unsaved team says so",
        tm.read === 1 && tm.p[0] === 21 && tm.p[1] == null && tm.p[2] === 0 && tm.p[3] === 18.8 && tm.p[4] === 5 && tm.sel && tm.undo && tm.others && tm.back && /isn't saved/.test(tm.unsaved), JSON.stringify(tm));

  // the tightened page (2026-12-30): what changed, His / Mine, team buttons, one row for the same swap, tick by gain
  const pg2 = await pg.evaluate(async () => {
    const keep = { proj: JSON.stringify(state.proj), per: BLEND.per, sheet: SHEET, gm: gjModeOn, gf: gjFileOn, own: state.ownSet, ent: SWAP.ent, fb: fieldBtnMode, base: localStorage.getItem(newsKey()) }, o = {};
    gjModeOn = () => true; gjFileOn = () => true; fieldBtnMode = () => true; const un = rows.filter(r => r.status !== "Out" && !tipped(r)), T0 = un[0].team, L = un.filter(r => r.team === T0).slice(0, 4);
    BLEND.per = {}; rows.forEach(r => { BLEND.per[r.id] = { gajewski: { min: 20, fp: 15 } }; }); const his = [26, 14, 32, 35], old = [8, 6, 30, 35], mine = [22, 30, 28, 37], pl = {};
    L.forEach((r, i) => { BLEND.per[r.id] = { gajewski: { min: his[i], fp: his[i] } }; pl[r.id] = { team: T0, min: mine[i], gj_min: old[i], gj_fp: old[i] }; }); SHEET = { key: "x", doc: { players: pl, teams: { [T0]: "2026-12-29T00:13:00.000Z" } }, why: "" };
    state.proj = {}; state.mm = {}; state.ownSet = {}; L.forEach((r, i) => { state.proj[r.id] = mine[i]; }); state.ownSet[L[0].id] = 33; SWC.undo = []; SWC.was = {}; NEWS_TEAM.t = ""; adjustField(); renderPlayers(); swapToolsPaint();
    o.up = swcRows().filter(x => x.up).map(x => L.indexOf(x.r)); o.n = document.querySelectorAll("#players .row").length; o.bars = [document.querySelectorAll("#swcBar [data-swall]").length, /Changed \(\d+\)/.test($("swcBar").textContent), getComputedStyle($("teamBar")).display, getComputedStyle($("team")).display, !document.querySelector("#players .col-mine"), [...document.querySelectorAll("#players .head [data-sort]")].map(e => e.dataset.sort).join()]; document.querySelector('[data-swall="1"]').click(); o.all = document.querySelectorAll("#players .row").length; document.querySelector('[data-swall="0"]').click(); o.back = document.querySelectorAll("#players .row").length; document.querySelector('#players [data-sort="value"]').click(); o.byVal = [...document.querySelectorAll("#players .row")].map(e => value(byId(e.dataset.id))); document.querySelector('[data-swall="0"]').click(); o.own0 = own(L[0]); $("swcUp").click();
    o.his = [state.proj[L[0].id], state.ownSet[L[0].id], proj(L[0]), own(L[0]) !== 33, state.proj[L[1].id]]; swcUndo(); o.undo = [state.proj[L[0].id], state.ownSet[L[0].id], own(L[0])];
    const b = u => document.querySelector('#players [data-swuse="' + u + '"][data-id="' + L[0].id + '"]'); b("his").click(); b("mine").click(); o.mine = state.proj[L[0].id];
    const inp = document.querySelector('#players .swcMin[data-id="' + L[1].id + '"]'); inp.value = "22"; inp.dispatchEvent(new Event("change", { bubbles: true })); o.typed = state.proj[L[1].id]; { const i2 = document.querySelector('#players .swcMin[data-id="' + L[2].id + '"]'); i2.value = "29"; i2.dispatchEvent(new Event("change", { bubbles: true })); o.shown = document.querySelector('#players .swcMin[data-id="' + L[2].id + '"]').value; }
    document.querySelector('[data-swteam="' + T0 + '"]').click(); o.team = [view.team === T0, [...document.querySelectorAll("#players .row")].every(t => byId(t.dataset.id).team === T0), !!$("newsTeamSet")]; document.querySelector('[data-swteam="' + T0 + '"]').click(); o.teamOff = view.team;
    document.querySelector('[data-swall="1"]').click(); const cell = document.querySelector('#players [data-ownset="' + L[0].id + '"]'), tip = rows.find(r => tipped(r) && r.status !== "Out"); o.ownAfter = [!!cell, !!document.querySelector('#players [data-ownset="' + tip.id + '"]')];
    // the same lineup in two contests: one row, one tick
    state.proj = {}; state.ownSet = {}; const E = SWAP.ent, two = Object.assign({}, E, { rows: E.rows.concat(E.rows.map(r => Object.assign({}, r, { entryId: "9" + r.entryId, contestId: "777" }))) }); SWAP.ent = two; newsBaseSave("t"); const held = {}; E.rows.forEach(r => r.ids.forEach(id => { held[id] = 1; }));
    const X = rows.filter(r => usable(r) && !tipped(r) && !held[r.id]).sort((a, b) => a.salary - b.salary)[0]; state.stars = {}; state.pieces = {}; const cap0 = TAGS.cap; TAGS.cap = 1; state.proj[X.id] = 60; await swapNewsRun(); TAGS.cap = cap0;
    const sw = SWAP.res.filter(p => p.steps.length), vis = () => [...document.querySelectorAll("#swapTbl tr.swr:not([hidden])")]; o.grp = { sw: sw.length, rows: vis().length, txt: vis()[0].textContent, salary: vis().every(e => { const p = SWAP.res.find(x => x.entryId === e.dataset.eid), n = p.steps[p.steps.length - 1].ids, v = i => 50000 - i.reduce((t, id) => t + byId(id).salary, 0), c = e.querySelector('[data-c="left"]').textContent; return c.endsWith("$" + v(n).toLocaleString()) && (v(n) > 1000) === !!e.querySelector('[data-c="left"] .neg'); }) };
    const cb = vis()[0].querySelector(".swapAcc"); cb.click(); o.grp.left = Object.keys(SWAP.acc).length; $("swapGain").value = "1000"; $("swapGainGo").click(); o.grp.none = Object.keys(SWAP.acc).length; $("swapGain").value = "4"; $("swapGainGo").click(); o.grp.all = Object.keys(SWAP.acc).length;
    const fs = fieldStarted; fieldStarted = () => true; const ts = tonightShare(); fieldStarted = fs; o.ton = [ts.n, ts.c[E.rows[0].ids[0]] >= 2]; o.top = $("swapTop").textContent;
    gjModeOn = keep.gm; gjFileOn = keep.gf; fieldBtnMode = keep.fb; BLEND.per = keep.per; SHEET = keep.sheet; state.proj = JSON.parse(keep.proj); state.ownSet = keep.own; state.mm = {}; SWAP.ent = keep.ent; swapDone(); localStorage.setItem(newsKey(), keep.base); save(); adjustField(); renderPlayers(); swapToolsPaint(); return o; });
  check("what changed: caught up = Gajewski moved my way to within 2 minutes or past me (22 with 8 \u2192 26: yes; 30 with 6 \u2192 14, 28 with 30 \u2192 32 and 37 with 35 as before: no); one press clears his Proj and Own, Undo brings both back, Mine puts the Proj back",
        JSON.stringify(pg2.up) === "[0]" && pg2.n >= 4 && pg2.own0 === 33 && pg2.his[0] == null && pg2.his[1] == null && pg2.his[2] === 26 && pg2.his[3] && pg2.his[4] === 30 && JSON.stringify(pg2.undo) === "[22,33,33]" && pg2.mine === 22, JSON.stringify(pg2));
  check("one board: Changed / All and one set of team buttons, the usual ones hidden; the list's columns; All shows everyone; a header sorts", pg2.bars[0] === 2 && pg2.bars[1] && pg2.bars[2] === "none" && pg2.bars[3] === "none" && pg2.bars[4] && /tag,name,.*salary,value,mymin,hism,proj,hisp,own,tnt,tdel,act,dact,chg/.test(pg2.bars[5]) && pg2.all > pg2.n && pg2.back === pg2.n && pg2.byVal.every((v, i) => !i || pg2.byVal[i - 1] >= v - 1e-9), JSON.stringify([pg2.bars, pg2.all, pg2.n, pg2.back, pg2.byVal]));
  check("what changed: a minutes box sets the Proj at Gajewski's rate; a team button shows that team here and on the board, again for everyone; Own can be set after the first lock for a game still to tip only", pg2.typed === 22 && pg2.shown === "29" && pg2.team.every(Boolean) && pg2.teamOff === "" && pg2.ownAfter[0] && !pg2.ownAfter[1], JSON.stringify(pg2));
  check("the same swap in the same lineup of two contests is one row (2 entries), its tick is both; Tick gains of N; after lock Tonight reads the entries file; the top line", pg2.grp.sw > 0 && pg2.grp.salary && pg2.grp.rows * 2 === pg2.grp.sw && /2 entries/.test(pg2.grp.txt) && pg2.grp.left === pg2.grp.sw - 2 && pg2.grp.none === 0 && pg2.grp.all === pg2.grp.sw && pg2.ton[0] === 24 && pg2.ton[1] && /Files .* entries.*Next lock/.test(pg2.top), JSON.stringify(pg2));

  // ---- the Position swap ----
  const FADE = old.ins.slice().sort((a, b) => old.ins.filter(x => x === b).length - old.ins.filter(x => x === a).length)[0];      // the player LATE SWAP brought in most: faded now
  await pg.evaluate(([X, D, Z, FADE]) => { delete state.proj[X]; delete state.excl[D]; delete state.excl[Z]; delete state.proj[Z]; state.pieces = {}; state.stars = {}; state.excl[FADE] = 1; save(); renderPlayers(); }, [pick.X, pick.D, pick.Z, FADE]);
  await pg.evaluate(() => { SWAP_TOOLS.posCards = false; });      // the table of before (NBA's still); the cards: tests/dk_swap_cards.js
  const t0 = Date.now(); const m5 = await run("#swapPos"); const tPos = Date.now() - t0;
  const pos = async () => pg.evaluate(() => { const PJ = swapHoldProj(), sum = ids => ids.reduce((t, id) => t + (PJ[id] || 0), 0), W = SWAP.res.filter(p => p.steps.length);
    return { tool: SWAP.tool, n: SWAP.res.length, withSw: W.length, cls: W.map(p => p.verdict && p.verdict.cls), views: W.map(p => p.verdict && [p.verdict.n, p.verdict.of]), accOk: W.every(p => !!SWAP.acc[p.entryId] === (p.verdict.cls === "solid")),
      give: W.map(p => sum(p.ids) - sum(p.next)), ins: [].concat(...W.map(p => p.steps.map(x => x.swap[1]))), outs: [].concat(...W.map(p => p.steps.map(x => x.swap[0]))), alt: SWAP.res.some(p => p.alt),
      rows: [...document.querySelectorAll("#swapTbl tr.swr[data-verdict]")].map(tr => [tr.dataset.verdict, tr.style.opacity, !!tr.querySelector(".swapAcc") && tr.querySelector(".swapAcc").checked, tr.querySelector(".swv").textContent, !!tr.querySelector(".swEv")]),
      maxSteps: Math.max(0, ...SWAP.res.map(p => p.steps.length)), head: document.querySelector('#swapTbl th[data-ss="top1"]').textContent, tagOut: SWAP.res.filter(p => p.tagOut && p.tagOut.length).length, marks: document.querySelectorAll("#swapTbl .swTagOut").length, skipGive: SWAP.res.filter(p => (p.skipped || []).some(k => k.why.kind === "give")).length }; });
  const p5 = await pos();
  check("position: the engine's proposals, each with a verdict from the four views (the run, the other chalk, full-value points when the 0.90 cut is on, your entries marked down)",
        p5.tool === "pos" && p5.n === NE && p5.withSw > 0 && p5.maxSteps <= 2 && p5.cls.every(c => ["solid", "mixed", "fragile"].indexOf(c) >= 0) && p5.views.every(v => v[1] >= 3 && v[0] >= 0 && v[0] <= v[1]) && !p5.alt && /Position swap: \d+ Solid \(ticked\), \d+ Mixed, \d+ Fragile/.test(m5),
        JSON.stringify([p5.withSw, p5.cls, p5.views, m5.slice(0, 200)]));
  check("position: only Solid is ticked; Mixed and Fragile are not, Fragile is dim; the row shows the win chance with the dollars small under it",
        p5.accOk && p5.rows.length === p5.withSw && p5.rows.every(r => (r[0] === "solid") === r[2] && (r[0] === "fragile") === (r[1] === "0.55") && r[3].toLowerCase() === r[0] && r[4]) && /^Win chance/.test(p5.head), JSON.stringify([p5.rows, p5.head]));
  check("position: a fade never comes in (the player LATE SWAP brought in most, faded), and no proposed lineup gives up 5 or more projected points", !!FADE && p5.ins.indexOf(FADE) < 0 && p5.give.every(g => g < 5), JSON.stringify([FADE, p5.ins.indexOf(FADE), p5.give]));
  // the cap (2026-12-25, Jon): the ticked swaps take no one who is not a core or piece past 40% of the entries; with the cap at nothing every swap is held for it
  const cap = await pg.evaluate(async () => {
    const keep = swapTagKeep(), all = SWAP.ent.rows, lim = Math.floor(TAGS.cap * all.length + 1e-9), c0 = {}, c1 = {};
    all.forEach(r => r.ids.forEach(id => { c0[id] = (c0[id] || 0) + 1; }));
    all.forEach(r => { const p = SWAP.res.find(x => x.entryId === r.entryId), ids = p && SWAP.acc[r.entryId] && p.steps.length ? p.steps[p.steps.length - 1].ids : r.ids; ids.forEach(id => { c1[id] = (c1[id] || 0) + 1; }); });
    const over = Object.keys(c1).filter(id => !keep[id] && c1[id] > Math.max(c0[id] || 0, lim));
    const was = TAGS.cap; TAGS.cap = 0; $("swapPos").click(); await new Promise(r => setTimeout(r, 300)); while (/…|searched/.test($("swapStatus").textContent)) await new Promise(r => setTimeout(r, 200));
    const held = SWAP.res.filter(p => p.held && p.held.kind === "cap").length, sw = SWAP.res.filter(p => p.steps.length).length, txt = /past the 0% cap/.test($("swapTbl").textContent); TAGS.cap = was;
    const w1 = swapReady().word, sa = window.swapActual; window.swapActual = () => ({ games: {} }); const w2 = swapReady().word; window.swapActual = sa;
    return { over, held, sw, txt, w1, w2 }; });
  check("position: the News swap's 40% cap holds here too (no ticked swap takes a non-core past it); with the cap at nothing every swap is held for it and says so", cap.over.length === 0 && cap.held > 0 && cap.sw === 0 && cap.txt, JSON.stringify(cap));
  check("position: Ready needs standings that show the started games (stale files: it says to add fresh standings)", cap.w1 !== "Ready" || /^Add fresh standings first/.test(cap.w2), JSON.stringify([cap.w1, cap.w2]));
  // a core is never swapped out (2026-12-25, Jon; PREVIOUS: allowed and marked): tag the player the run took out most, run again
  const O = p5.outs.sort((a, b) => p5.outs.filter(x => x === b).length - p5.outs.filter(x => x === a).length)[0];
  await pg.evaluate(O => { state.stars[O] = 1; save(); renderPlayers(); }, O);
  await run("#swapPos"); const p6 = await pos();
  check("position: a core is never swapped out (the News swap's tags hold here too)", p6.outs.indexOf(O) < 0 && p6.tagOut === 0 && p6.marks === 0, JSON.stringify([O, p6.outs.indexOf(O), p6.tagOut, p6.marks]));
  const lg = await pg.evaluate(() => { swapLog(swapEdits()); const L = store("dkcbb-swaplog:" + slate.draft_group_id), e = L[L.length - 1]; return { tool: e.tool, give: e.give, v: e.entries.filter(x => x.verdict).length, w: e.entries.filter(x => x.steps.length).length, tagOut: e.entries.some(x => x.tag_out) }; });
  check("the log keeps the tool and each swap's verdict; no core / piece is taken out", lg.tool === "pos" && lg.give === 5 && lg.v === lg.w && lg.w > 0 && !lg.tagOut, JSON.stringify(lg));
  await pg.evaluate(() => { SWAP_TOOLS.posGive = -999; state.stars = {}; });
  await run("#swapPos"); const p7 = await pos();
  check("position: the give-up cap refuses (set to refuse everything: no swap, the best swaps passed over for it)", p7.withSw === 0 && p7.skipGive > 0, JSON.stringify([p7.withSw, p7.skipGive]));
  await pg.evaluate(() => { SWAP_TOOLS.posGive = 5; });
  // Uploaded ✓ moves the baseline; the news log
  const up = await pg.evaluate(([X, lo]) => { state.proj[X] = lo + 40; save(); return swapNewsRun().then(() => { const w = SWAP.res.filter(p => p.steps.length).length; swapLog(swapEdits()); const L = store("dkcbb-swaplog:" + slate.draft_group_id), e = L[L.length - 1];
    SWAP.pend = { ent: SWAP.ent, text: SWAP.entText }; renderSwapUp(); renderSwap(); renderSteps(); const cnt = () => document.querySelector('#stepBar [data-step="swap"]').textContent, had = !!$("swapTbl") && /\d/.test(cnt()); $("swapUploaded").click();
    const gone = had && !$("swapTbl") && $("swapActs").hidden && $("swapSum").hidden && !SWAP.res && !Object.keys(swapEdits()).length && !/\d/.test(cnt());
    return { gone, w, tool: e.tool, news: e.news && e.news.changed.length, reason: e.entries.filter(x => x.reason).length, why: newsBase().why, chg: newsChanged().list.length }; }); }, [pick.X, pick.lo]);
  check("the news log keeps the tool, the changed players and each swap's reason; Uploaded \u2713 moves the baseline (nothing is changed after it)", up.w > 0 && up.tool === "news" && up.news >= 1 && up.reason === up.w && /Uploaded/.test(up.why) && up.chg === 0, JSON.stringify(up));
  check("Uploaded ✓ clears the finished swap: no list, no ticks, no count", up.gone, JSON.stringify(up));
  console.log("position swap run: " + tPos + " ms for " + NE + " entries");
  check("no page errors", errors.length === 0, errors.join(" | "));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
