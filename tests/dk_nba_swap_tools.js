// NBA on Process: Lean / Core (the previous process from 2026-12-27; Tags: tests/dk_nba_tags.js): the two late swap tools (2026-12-23, Jon: "add the two tool late swap ... extra important for nba the news swap").
// dk.html?sport=nba on the NBA guard's slate (tests/nba_guard_fixture, public DraftKings data) with MADE-UP ETR files and
// Process: Lean / Core forced on (NBA_PAR.from moved back). The NEWS is a fresher ETR file against the saved baseline:
// nothing changed -> nothing; a player ETR zeroes (Out) and you hold -> replaced wherever he can be; a small rise -> nothing,
// a big one -> proposed; a core (C+) is never swapped out; an X never comes in; an X made after the baseline leaves every
// lineup; the export is a valid entries file; a started player never moves; Process: Previous keeps LATE SWAP.
//   node tests/dk_nba_swap_tools.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "nba_guard_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 1200))); }

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "nbatools-")), { viewport: { width: 1440, height: 1000 }, timezoneId: "UTC" });
  const pg = await ctx.newPage(), errors = [];
  await pg.clock.setFixedTime(new Date("2026-12-10T22:00:00Z"));
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/raw\.githubusercontent|api\.github\.com|site\.api\.espn\.com|dk_cbb|cbb_news|gate\.json|own_watch|field_fit|lab\.json|bank_noise|nba_noise|noise\.json|triangulation|own_va/,
    r => r.fulfill({ status: 404, body: "" }));
  await pg.route(/dk_nba_latest/, r => r.fulfill({ path: path.join(FIX, "dk_nba_slate.json"), contentType: "application/json" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html") + "?sport=nba");
  await pg.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0, null, { timeout: 60000 });
  // the page helpers: an ETR file from a base map with changes; the entries; the tools on
  await pg.evaluate(() => {
    NBA_FIELD.n = 100; NBA_FIELD.pool = 150;
    window.T = { fp: {} };
    rows.forEach((r, i) => { T.fp[r.id] = Math.max(0, Math.round(100 * (r.dk_avg || 0) * (1 + 0.2 * Math.sin(i))) / 100); });
    T.csv = mods => { const L = ["Player,DKName,Team,DKSlateID,FPTS,ProjOwn,Ceiling,Scenario"];
      rows.forEach(r => { const fp = mods && mods[r.id] != null ? mods[r.id] : T.fp[r.id]; L.push([r.name, r.name, r.team, r.id, fp.toFixed(2), (Math.min(60, T.fp[r.id] * T.fp[r.id] / 40)).toFixed(1), (fp * 1.35).toFixed(2), "Default"].join(",")); });
      return L.join("\n") + "\n"; };
    T.on = () => { NBA_PAR.from = "2026-12-01"; if (typeof nbaParPaint === "function") nbaParPaint(); $("nbaPar").value = "cf"; };
    T.on(); etrIngest(T.csv(), "etr_v1.csv");
  });
  await pg.waitForFunction(() => { const F = fieldDoc.slates[String(slate.draft_group_id)]; return F && F.field && F.field.length; }, null, { timeout: 120000 });
  const ingest = async (mods, name, probe) => {
    await pg.evaluate(([m, n]) => { T.on(); etrIngest(T.csv(m), n); }, [mods, name]);
    await pg.waitForFunction(([id, v, n]) => typeof rows !== "undefined" && rows && rows.length && ETR && ETR.name === n && byId(id) && Math.abs((byId(id).fp_dk || 0) - v) < 0.006, [probe, mods[probe], name], { timeout: 60000 });
    await pg.evaluate(() => { T.on(); T.ent(); showStep("swap"); swapToolsPaint(); });
  };
  const setup = await pg.evaluate(() => {
    T.on();
    const by = {}; rows.forEach(r => { by[r.id] = r; });
    const F = fieldDoc.slates[String(slate.draft_group_id)], cx = ctx(), cs = slate.contests.slice(0, 2);
    const ent = ["Entry ID,Contest Name,Contest ID,Entry Fee," + DKSim.SLOTS.join(",") + ",,Instructions"], seen = {}; let k = 0;
    F.field.forEach(L => { if (k >= 12) return; const key = L.slice().sort().join(","); if (seen[key]) return; seen[key] = 1; const c = cs[k % 2], ids = DKSim.assign(cx, L);
      ent.push([String(90000001 + k), '"' + c.name + '"', c.id, "$" + c.entry_fee].concat(ids.map(id => by[id].name + " (" + id + ")")).join(",") + ","); k++; });
    T.entText = ent.join("\n") + "\n";
    T.ent = () => { SWAP.ent = DKSwap.parseEntries(T.entText); SWAP.entText = T.entText; SWAP.stand = []; SWAP.pend = null; $("swapAt").value = ""; $("swapOnly").value = ""; };
    T.ent(); showStep("swap"); swapToolsPaint();
    const cnt = {}; SWAP.ent.rows.forEach(r => r.ids.forEach(id => { cnt[id] = (cnt[id] || 0) + 1; }));
    T.cnt = cnt;
    T.after = () => { const c = {}; SWAP.res.forEach(p => p.next.forEach(id => { c[id] = (c[id] || 0) + 1; })); return c; };
    T.steps = () => [].concat(...SWAP.res.map(p => p.steps.map(s => ({ swap: s.swap, kind: s.kind, gain: s.gain }))));
    return { n: SWAP.ent.rows.length, news: !$("swapNews").hidden, pos: !$("swapPos").hidden, run: $("swapRun").hidden, on: swapToolsOn(), nb: nbaToolsOn(), base0: !!newsBase(),
             line: $("newsLine").textContent, etr: $("newsEtr") ? $("newsEtr").textContent : "", setMin: !!$("newsSet"), loadBtn: !!$("newsEtrLoad") };
  });
  check("NBA, Process: Lean / Core: NEWS SWAP and POSITION SWAP in LATE SWAP's place; no Set minutes; the ETR line names the loaded file and offers a fresher one",
        setup.n === 12 && setup.news && setup.pos && setup.run && setup.on && setup.nb && !setup.setMin && setup.loadBtn && /etr_v1\.csv/.test(setup.etr), JSON.stringify(setup));
  check("no baseline yet: the News line says so, in NBA's words", !setup.base0 && /no baseline saved/.test(setup.line) && /fresher ETR file/.test(setup.line), setup.line);

  // a baseline, then nothing changed
  const r0 = await pg.evaluate(async () => { newsBaseSave("test"); const msg = await swapNewsRun(); return { msg, steps: T.steps().length, base: newsBase().why, key: newsKey() }; });
  check("baseline saved (its own NBA key); nothing changed -> No news, no swap", r0.base === "test" && /^dknba-newsbase:/.test(r0.key) && /^No news/.test(r0.msg) && r0.steps === 0, JSON.stringify(r0));

  // the players the checks use: H the most-held player, W a weak held one, C a cheap player nobody holds
  const pick = await pg.evaluate(() => {
    const held = Object.keys(T.cnt).sort((a, b) => T.cnt[b] - T.cnt[a]), H = held[0];
    const minHeld = Math.min(...held.map(id => T.fp[id]));
    const free = rows.filter(r => !T.cnt[r.id] && T.fp[r.id] > 0).sort((a, b) => a.salary - b.salary || T.fp[a.id] - T.fp[b.id]);
    const C = free.find(r => T.fp[r.id] + 1 < minHeld + 4) || free[0];
    return { H, nH: T.cnt[H], C: C.id, fpC: T.fp[C.id], minHeld, hName: byId(H).name };
  });

  // ETR zeroes a player you hold: the fresher file is the news, he is replaced everywhere
  await ingest({ [pick.H]: 0 }, "etr_v2_out.csv", pick.H);
  const out = await pg.evaluate(async (P) => {
    const C = newsChanged(), line = $("newsLine").textContent, msg = await swapNewsRun(), a = T.after(), st = T.steps();
    const acc = Object.keys(SWAP.acc).length, x = DKSwap.exportEntries(SWAP.ent, swapEdits(), SWAP.by, id => !!SWAP.by[id] && Date.parse(SWAP.by[id].game_start || "") < SWAP.at);
    const pe = x.csv ? DKSwap.parseEntries(x.csv) : null;
    return { status: byId(P.H).status, listed: C.list.some(x2 => x2.id === P.H), drop: !!C.drop[P.H], kind: C.dropKind[P.H], line, msg, left: a[P.H] || 0, kinds: st.map(s => s.kind), outs: st.filter(s => s.swap[0] === P.H).length,
             base: C.base && C.base.why, acc, n: x.n, errs: x.errors, csv: !!x.csv, rowsOut: pe && !pe.error ? pe.rows.length : 0, stillH: pe && !pe.error ? pe.rows.filter(r => r.ids.indexOf(P.H) >= 0).length : -1,
             tool: SWAP.tool, sal: SWAP.res.every(p => p.next.reduce((t, id) => t + byId(id).salary, 0) <= 50000 && new Set(p.next).size === 8) };
  }, pick);
  check("a fresher ETR file zeroes a player you hold: he reads Out, the News line lists him against the baseline, and NEWS SWAP replaces him in every lineup that held him (legal lineups under the cap)",
        out.status === "Out" && out.listed && out.drop && out.kind === "out" && out.left === 0 && out.outs === pick.nH && out.sal && /an Out player replaced/.test(out.msg) && out.tool === "news" && out.base === "test", JSON.stringify(out));
  check("the swapped entries export as a valid DraftKings entries file (every entry, the Out player in none)", out.csv && !out.errs.length && out.n === out.acc && out.acc === pick.nH && out.rowsOut === 12 && out.stillH === 0, JSON.stringify([out.n, out.acc, out.errs, out.rowsOut, out.stillH]));

  // back to the first file, the baseline reset; a small rise is under the bar, a big one is proposed
  await ingest({ [pick.C]: pick.fpC }, "etr_v3_same.csv", pick.C);
  await pg.evaluate(() => { newsBaseSave("test 2"); });
  await ingest({ [pick.C]: pick.fpC + 1 }, "etr_v4_small.csv", pick.C);
  const small = await pg.evaluate(async (P) => { const C = newsChanged(), msg = await swapNewsRun(); return { ch: C.changed[P.C], n: C.list.length, steps: T.steps().length, msg }; }, pick);
  check("a small move in a fresher file (1 point, under the 2 points an ETR change needs to be news): not listed, no swap", small.ch === undefined && small.n === 0 && small.steps === 0, JSON.stringify(small));
  // What changed (2026-12-30): ETR's move since the baseline, my number against it, one press back to ETR, Undo, the box, the team button
  await pg.evaluate(([C, v]) => { state.proj[C] = v; save(); renderPlayers(); }, [pick.C, pick.fpC + 20]);
  await ingest({ [pick.C]: pick.fpC + 10 }, "etr_v4b.csv", pick.C); await ingest({ [pick.C]: pick.fpC + 19 }, "etr_v4c.csv", pick.C);
  const wc = await pg.evaluate(([C, f]) => { showStep("swap"); renderPlayers(); swapToolsPaint(); const tr = () => document.querySelector('#players .row[data-id="' + C + '"]'), o = { up: swcRows().filter(x => x.up).map(x => x.r.id).join(), old: swcRows().find(x => x.r.id === C).old, txt: tr().textContent, own: !!document.querySelector("#players [data-ownset]"), mins: !!document.querySelector(".swcMin") || !!$("newsTeamSet") || !!$("swcLoad") };
    $("swcUp").click(); o.etr = [state.proj[C] == null, proj(byId(C))]; tr().querySelector('[data-swuse="mine"]').click(); o.mine = proj(byId(C)); swcUndo(); swcUndo(); o.undo = proj(byId(C));
    const i = tr().querySelector("input.proj"); i.value = "33.5"; i.dispatchEvent(new Event("change", { bubbles: true })); o.typed = state.proj[C];
    const t = byId(C).team; document.querySelector('[data-swteam="' + t + '"]').click(); o.team = view.team === t && document.querySelectorAll("#players .row").length > 4 && [...document.querySelectorAll("#players .row")].every(e => byId(e.dataset.id).team === t); document.querySelector('[data-swteam="' + t + '"]').click(); o.off = view.team;
    delete state.proj[C]; SWC.undo = []; SWC.was = {}; NEWS_TEAM.msg = ""; save(); renderPlayers(); swapToolsPaint(); o.pub = /"etr"/.test(JSON.stringify(state)); return o; }, [pick.C, pick.fpC]);
  check("What changed on NBA: ETR's number at the baseline -> now across two files; caught up within 2 points of mine; ETR / Mine, Undo, the Proj box and the team button; no minutes, no Own box", wc.up === pick.C && Math.abs(wc.old - pick.fpC) < 1e-9 && /caught up/.test(wc.txt) && /\u2192/.test(wc.txt) && !wc.own && !wc.mins && wc.etr[0] && Math.abs(wc.etr[1] - pick.fpC - 19) < 1e-9 && Math.abs(wc.mine - pick.fpC - 20) < 0.06 && Math.abs(wc.undo - pick.fpC - 20) < 0.06 && wc.typed === 33.5 && wc.team && wc.off === "" && !wc.pub, JSON.stringify([wc, pick.fpC]));
  await ingest({ [pick.C]: 95 }, "etr_v5_big.csv", pick.C);
  const big = await pg.evaluate(async (P) => {
    const msg = await swapNewsRun(), st = T.steps(), a = T.after();
    const gains = SWAP.res.filter(p => p.steps.length).map(p => p.gain);
    const W = SWAP.res.filter(p => p.steps.length);
    const capN = Math.floor(TAGS.cap * SWAP.ent.rows.length + 1e-9), over = Object.keys(a).filter(id => !(state.stars && state.stars[id]) && a[id] > Math.max(T.cnt[id] || 0, capN));
    return { msg, capN, over, n: st.length, allC: st.every(s => s.swap[1] === P.C ? s.kind === "news" : s.gain < 0 ? s.kind === "room" : s.kind === "up"), anch: W.every(p => p.steps.some(s => s.swap[1] === P.C && s.kind === "news")), nNews: st.filter(s => s.kind === "news").length,
             maxSteps: Math.max(0, ...W.map(p => p.steps.length)), n34: W.filter(p => p.steps.length >= 3).length, upMin: Math.min(...st.filter(s => s.kind === "up").map(s => s.gain).concat([99])),
             legal: W.every(p => p.next.reduce((t, id) => t + byId(id).salary, 0) <= 50000 && new Set(p.next).size === 8), dup: (() => { const k = {}; let d = 0; SWAP.res.forEach(p => { const c = (SWAP.ent.rows.find(r => r.entryId === p.entryId) || {}).contestId, key = c + "|" + p.next.slice().sort().join(","); if (k[key]) d++; k[key] = 1; }); return d; })(),
             inC: a[P.C] || 0, minGain: gains.length ? Math.min(...gains) : null, outIds: [...new Set(st.map(s => s.swap[0]))] };
  }, pick);
  check("a big rise: proposed; every touched entry has its news swap (him in), every other swap is an upgrade alongside (or a cheaper player in to make room, marked so), each swapped lineup gains 4+",
        big.n > 0 && big.allC && big.anch && big.inC === big.nNews && big.minGain >= 4 - 1e-9 && big.upMin >= 0, JSON.stringify(big));
  check("up to four players an entry on NBA: never more than four, legal lineups under the cap, no two of a contest's entries the same, and the summary counts the 3- and 4-swap entries and the players brought in most",
        big.maxSteps <= 4 && big.legal && big.dup === 0 && /up to 4 players an entry: \d+ with 3 swaps, \d+ with 4/.test(big.msg) && /brought in most: /.test(big.msg) && /upgrades? alongside/.test(big.msg), JSON.stringify([big.maxSteps, big.n34, big.dup, big.msg.slice(0, 300)]));

  check("college's 40% cap carries over (2026-12-24, Jon): no swap takes a player who is not a core past 40% of the entries", big.over.length === 0, JSON.stringify([big.capN, big.over]));

  // tags hold: a core (C+) in the baseline is never the one swapped out; an X never comes in
  const core = big.outIds[0];
  await ingest({ [pick.C]: pick.fpC }, "etr_v6_same.csv", pick.C);
  await pg.evaluate((id) => { state.stars = state.stars || {}; state.stars[id] = 1; save(); newsBaseSave("test 3"); }, core);
  await ingest({ [pick.C]: 95 }, "etr_v7_big.csv", pick.C);
  const keep = await pg.evaluate(async ([P, id]) => {
    const tag = newsTag(id), msg = await swapNewsRun(), st = T.steps(), a = T.after();
    state.excl[P.C] = 1; const C2 = newsChanged(), msg2 = await swapNewsRun(), st2 = T.steps(), a2 = T.after(); delete state.excl[P.C];
    return { tag, n: st.length, coreOut: st.filter(s => s.swap[0] === id).length, coreKept: (a[id] || 0) >= T.cnt[id], coreN: [T.cnt[id], a[id] || 0], xTag: C2.list.filter(x => x.id === P.C).map(x => x.t1)[0], xIn: a2[P.C] || 0, n2: st2.length, msg2 };
  }, [pick, core]);
  check("a core (C+) is never swapped out, whatever the news", keep.tag === "c" && keep.n > 0 && keep.coreOut === 0 && keep.coreKept, JSON.stringify(keep));
  check("a player out of the pool (X) never comes in, whatever his number", keep.xTag === "x" && keep.xIn === 0 && keep.n2 === 0, JSON.stringify(keep));

  // an X made after the baseline: out of every lineup; a started player never moves
  await ingest({ [pick.C]: pick.fpC }, "etr_v8_same.csv", pick.C);
  const xo = await pg.evaluate(async (P) => {
    state.stars = {}; save(); newsBaseSave("test 4");
    const held = Object.keys(T.cnt).filter(id => id !== P.H).sort((a, b) => T.cnt[b] - T.cnt[a]), X = held[0];
    state.excl[X] = 1; const C = newsChanged(), msg = await swapNewsRun(), a = T.after(), st = T.steps();
    const r = { X, had: T.cnt[X], drop: !!C.drop[X], left: a[X] || 0, kinds: [...new Set(st.map(s => s.kind))], msg };
    delete state.excl[X];
    // the late games only: a held player whose game has started, zeroed by hand (Out), stays where he is
    newsBaseSave("test 5"); $("swapAt").value = "2026-12-11T03:10";
    const early = Object.keys(T.cnt).find(id => byId(id).game_start === "2026-12-11T03:00Z"); state.outs = state.outs || {};
    const row = byId(early), s0 = row.status; row.status = "Out"; const msg5 = await swapNewsRun(), st5 = T.steps(); row.status = s0; $("swapAt").value = "";
    return Object.assign(r, { early: !!early, moved5: st5.filter(s => s.swap[0] === early).length, msg5 });
  }, pick);
  check("an X made after the baseline leaves every lineup that held him (your X out), legal replacements", xo.had > 0 && xo.drop && xo.left === 0 && xo.kinds.indexOf("fade") >= 0 && xo.kinds.every(k => k === "fade" || k === "up" || k === "room") && /your X out/.test(xo.msg), JSON.stringify(xo));
  check("a player whose game has started never moves, Out or not", xo.early && xo.moved5 === 0, JSON.stringify([xo.early, xo.moved5, xo.msg5]));

  // the baseline moves on its own: with none, loading a fresher file after the entries are in keeps the page as it stood
  const auto = await (async () => {
    await pg.evaluate(() => { localStorage.removeItem(newsKey()); });
    await ingest({ [pick.H]: 0 }, "etr_v9_out.csv", pick.H);
    return pg.evaluate((P) => { const B = newsBase(), C = newsChanged(); return { why: B && B.why, p0: B && B.p[P.H][0], listed: C.list.filter(x => x.id === P.H).map(x => [x.p0, x.p1, x.s1])[0] }; }, pick);
  })();
  check("no baseline, the entries in, a fresher ETR file read: the page as it stood before the file becomes the baseline, so the file is the news",
        /^before the ETR file read/.test(auto.why || "") && auto.p0 > 0 && auto.listed && auto.listed[0] > 0 && auto.listed[1] === 0 && auto.listed[2] === "Out", JSON.stringify(auto));

  // POSITION SWAP on NBA: the engine on projected ownership at 03:10 (three games tipped), an X never in, a verdict on every swap, only Solid ticked
  const pos = await pg.evaluate(async (P) => {
    state.stars = {}; save(); newsBaseSave("test 6");
    const f = $("swapField"); f.value = "own"; f.dispatchEvent(new Event("change"));
    $("swapAt").value = "2026-12-11T03:10"; $("swapNights").value = 200; $("swapOnly").value = "";
    const late = rows.filter(r => r.game_start === "2026-12-11T03:30Z" && usable(r) && !T.cnt[r.id]).sort((a, b) => proj(b) - proj(a))[0];
    state.excl[late.id] = 1; const ready = swapReady();
    const msg = await swapRun("pos"); delete state.excl[late.id];
    const sw = SWAP.res.filter(p => p.steps.length), a = T.after();
    return { msg, tool: SWAP.tool, n: SWAP.res.length, sw: sw.length, verd: sw.every(p => p.verdict && /^(solid|mixed|fragile)$/.test(p.verdict.cls)), views: sw.length ? sw[0].verdict.of : null, viewKeys: sw.length ? Object.keys(sw[0].verdict.k).filter(k => sw[0].verdict.k[k] !== null) : [],
             ticked: sw.every(p => !!SWAP.acc[p.entryId] === (p.verdict.cls === "solid")), xIn: a[late.id] || 0, word: ready.word,
             give: sw.every(p => { const g = p.next.reduce((t, id) => t + proj(byId(id)), 0) - p.ids.reduce((t, id) => t + proj(byId(id)), 0); return g > -5 - 1e-6; }) };
  }, pick);
  check("NBA POSITION SWAP: the engine runs, an X never comes in, no swap gives up 5+ points, every proposed swap has a verdict and only Solid is ticked (" + pos.sw + " swaps, views: " + pos.viewKeys.join(", ") + ")",
        pos.tool === "pos" && pos.n === 12 && pos.xIn === 0 && pos.verd && pos.ticked && pos.give && /Position swap: \d+ Solid/.test(pos.msg), JSON.stringify(pos));
  await pg.evaluate(() => { $("swapAt").value = ""; const f = $("swapField"); f.value = "stand"; f.dispatchEvent(new Event("change")); });

  // Process: Previous: LATE SWAP as it was
  await pg.evaluate(() => { document.getElementById("topSet").hidden = false; }); await pg.selectOption("#nbaPar", "prev");
  const prev = await pg.evaluate(() => { swapToolsPaint(); return { on: swapToolsOn(), run: !$("swapRun").hidden, news: $("swapNews").hidden, tools: $("swapTools").hidden }; });
  check("Process: Previous: the one LATE SWAP button, no tools", !prev.on && prev.run && prev.news && prev.tools, JSON.stringify(prev));
  check("no page errors", errors.length === 0, errors.join(" | "));

  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  await ctx.close(); process.exit(fails.length ? 1 : 0);
})();
