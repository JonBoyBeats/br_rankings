// Late swap by contest type (2026-12-12, Jon via the hub, the late swap audit; college only): dk.html on the page fixture
// (tests/dk_fixture, the 2026-11-16 slate, 156660) with a MADE-UP entries file (8-digit made-up entry IDs, the page's own field
// lineups) in a Pull Up Jumper (Flagship), the And-One and Quarter Jukebox (Mains), the High Five (Small) and the Swish (Sharp).
// Checks: the Projected ownership field draws toward the contest type's field gamma (1.00 / 1.05 / 1.10 / 1.20) through the
// fill's own ownTarget, Contest standings' ownership is unchanged; the type's Max exposure holds across its entries after the
// proposed swaps (a swap bringing a player past it passed over for the next best and named), Small and Sharp uncapped.
//   node tests/dk_swap_types.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "swtypes-")), { viewport: { width: 1440, height: 1000 }, timezoneId: "UTC" });
  await ctx.addInitScript(() => { let a = 20261212; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/raw\.githubusercontent|api\.github\.com|site\.api\.espn\.com|dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|bank_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0 && fieldOf() && fieldOf().field && fieldOf().field.length, null, { timeout: 60000 });

  // the entries file and a spy on DKSwap.run (each call's contest, ownership and hooks)
  const setup = await pg.evaluate(() => {
    const by = {}; rows.forEach(r => { by[r.id] = r; });
    const F = fieldOf(), cx = ctx(), at = Date.parse("2026-11-17T01:30Z"), isSt = id => Date.parse(by[id].game_start || "") < at;
    const want = [[/Pull Up Jumper/, 3], [/And-One/, 3], [/Quarter Jukebox/, 3], [/High Five/, 2], [/Swish/, 2]];
    const ent = ["Entry ID,Contest Name,Contest ID,Entry Fee,G,G,G,F,F,F,UTIL,UTIL,,Instructions"], cs = [];
    let n = 0, j = 0;
    want.forEach(([re, k]) => { const c = slate.contests.find(x => re.test(x.name)); cs.push([String(c.id), c.name, contestType(c)]);
      for (let e = 0; e < k; e++) { const ids = DKSim.assign(cx, F.field[j++]);
        ent.push([String(93000000 + n++), '"' + c.name + '"', c.id, "$" + c.entry_fee].concat(ids.map(id => by[id].name + " (" + id + ")" + (isSt(id) ? " (LOCKED)" : ""))).join(",") + ","); } });
    window.__ENT = ent.join("\n") + "\n";
    window.__spy = []; const run0 = DKSwap.run;
    DKSwap.run = function (o) { const cid = o.ours && o.ours[0] && o.ours[0].contestId; window.__spy.push({ cid, own: o.own, standings: !!o.standings, check: !!o.check, commit: !!o.commit }); return run0(o); };
    return { cs, gammas: cs.map(([cid]) => typeFieldGamma(contestOf(cid))) };
  });
  check("the fixture's contests are one of each type: Flagship, Mains x2, Small, Sharp",
        JSON.stringify(setup.cs.map(c => c[2])) === JSON.stringify(["flagship", "mains", "mains", "small", "sharp"]), JSON.stringify(setup.cs));
  check("typeFieldGamma: Mains 1.00, Flagship 1.05 (OWN_GAMMA.flagship), Small 1.10, Sharp 1.20 (smallGamma), as the fill's fields",
        JSON.stringify(setup.gammas) === JSON.stringify([1.05, 1, 1, 1.1, 1.2]), JSON.stringify(setup.gammas));

  // the Swap step's order (S4): the Flagship type first, then the rest by contest id (Small / Sharp no longer pulled up with it)
  const ord = await pg.evaluate(() => { const f = re => String(slate.contests.find(x => re.test(x.name)).id);
    const L = [f(/And-One/), f(/High Five/), f(/Pull Up Jumper/), f(/Swish/), f(/Quarter Jukebox/)];
    const perms = [L, L.slice().reverse(), L.slice(2).concat(L.slice(0, 2)), [L[3], L[0], L[4], L[2], L[1]]].map(P => swapFlagFirst(P, x => x).join());
    const rest = swapFlagFirst(L, x => x).slice(1), byNum = rest.slice().sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
    const r1 = swapRnd(L[0]), r2 = swapRnd(L[0]), r3 = swapRnd(L[1]), a1 = [r1(), r1(), r1()], a2 = [r2(), r2(), r2()], a3 = [r3(), r3(), r3()];
    return { got: swapFlagFirst(L, x => x).map(cid => contestType(contestOf(cid))), prof: L.map(cid => profileOf(contestOf(cid))),
             perms, restById: JSON.stringify(rest) === JSON.stringify(byNum), rnd: { same: JSON.stringify(a1) === JSON.stringify(a2), differ: JSON.stringify(a1) !== JSON.stringify(a3) } }; });
  check("swapFlagFirst: Flagship first, then the rest by contest id (Mains, Mains, Sharp, Small here; each of Small / Sharp profiles flagship, no longer first)",
        JSON.stringify(ord.got) === JSON.stringify(["flagship", "mains", "mains", "sharp", "small"]) && ord.prof[1] === "flagship" && ord.prof[3] === "flagship", JSON.stringify(ord));
  // S4 seeding (2026-12-12): the rest by contest id, so any input order gives the same Swap order; each contest's own random stream
  check("swapFlagFirst (college): the Flagship first, the rest by contest id; four input orders give one order",
        ord.restById && new Set(ord.perms).size === 1, JSON.stringify(ord.perms));
  check("swapRnd: one stream per contest id, the same on each call, a different one for another contest", ord.rnd.same && ord.rnd.differ, JSON.stringify(ord.rnd));

  const runOwn = async (field, mainsCap) => pg.evaluate(async ([field, mainsCap]) => {
    SWAP.ent = DKSwap.parseEntries(window.__ENT); SWAP.entText = window.__ENT; SWAP.pend = null; SWAP.stand = [];
    if (field === "stand") {      // made-up standings for the Pull Up Jumper: field lineups, the unstarted slots LOCKED
      const by = {}; rows.forEach(r => { by[r.id] = r; }); const at = Date.parse("2026-11-17T01:30Z"), isSt = id => Date.parse(by[id].game_start || "") < at;
      const c = slate.contests.find(x => /Pull Up Jumper/.test(x.name)), cx = ctx(), ours = SWAP.ent.rows.filter(r => r.contestId === String(c.id));
      // with the Player / %Drafted columns: every drafted player's real ownership (window.__stOwn "all"), or the started players' only ("started")
      const st = ["Rank,EntryId,EntryName,TimeRemaining,Points,Lineup,,Player,Roster Position,%Drafted"], L = ours.map(r => r.ids).concat(fieldOf().field.slice(20, 220).map(x => DKSim.assign(cx, x)));
      const cnt = {}; L.forEach(ids => ids.forEach(id => { cnt[id] = (cnt[id] || 0) + 1; }));
      const pl = Object.keys(cnt).filter(id => window.__stOwn === "all" || isSt(id)); window.__stPct = {};
      L.forEach((ids, i) => { const p = pl[i]; if (p) window.__stPct[p] = Math.round(10000 * cnt[p] / L.length) / 100;
        st.push([i + 1, i < ours.length ? ours[i].entryId : String(94000000 + i), "user" + i + " (1/1)", 0, 0, '"' + ids.map((id, k) => DKSwap.SLOTS[k] + " " + (isSt(id) ? by[id].name : "LOCKED")).join(" ") + '"',
                 "", p ? '"' + by[p].name + '"' : "", p ? by[p].roster : "", p ? window.__stPct[p].toFixed(2) + "%" : ""].join(",")); });
      SWAP.stand = [{ name: "contest-standings-" + c.id + ".csv", text: st.join("\n") + "\n", at: Date.now() }];
    }
    $("tfX_mains").value = mainsCap;
    $("swapField").value = field; swapFieldUi();
    $("swapAt").value = "2026-11-17T01:30"; $("swapNights").value = 200; $("swapChalk").value = "1"; $("swapOnly").value = "";
    window.__spy = [];
    const msg = await swapRun(), at = Date.parse("2026-11-17T01:30Z"), base = swapOwn(at);
    const same = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => Math.abs(a[k] - b[k]) < 1e-12);
    const spy = window.__spy.map(s => { const c = contestOf(s.cid), g = typeFieldGamma(c);
      return { cid: s.cid, type: contestType(c), standings: s.standings, hooks: s.check && s.commit, asIs: same(s.own, base), typed: same(s.own, g === 1 ? base : ownTarget(base, g)) }; });
    const typeOf = {}; SWAP.ent.rows.forEach(r => { typeOf[r.entryId] = contestType(contestOf(r.contestId)); });
    const cnt = (t, k) => { const n = {}; SWAP.res.filter(p => typeOf[p.entryId] === t).forEach(p => p[k].forEach(id => { n[id] = (n[id] || 0) + 1; })); return n; };
    // the rules and flags marked on each proposal, recomputed here from FILL_RULES / ruleFails on the ownership said
    const ownPct = id => { const p = window.__stPct || {}; if (id in p) return p[id]; if (window.__stOwn === "all") return 0; const r = byId(id); return r ? own(r) : 0; };
    const rules = SWAP.res.map(p => { const c = contestOf(p.cid), set = rulesFor(c), R = p.rules, of = R && R.own !== "page" ? ownPct : null;
      return { type: contestType(c), src: R && R.own, ok: !!R && R.set === set && R.before.fails === ruleFails(FILL_RULES[set], p.ids, of) && R.after.fails === ruleFails(FILL_RULES[set], p.next, of) &&
        (contestType(c) === "flagship" ? JSON.stringify(R.after.flags) === JSON.stringify(flagshipFlags(p.next, of)) && JSON.stringify(R.before.flags) === JSON.stringify(flagshipFlags(p.ids, of)) : R.after.flags === null),
        steps: p.steps.map(x => x.swap.join(">")).join(",") }; });
    const ruleHtml = [...document.querySelectorAll("#swapBox .swapRules")].map(x => x.textContent);
    return { rules, ruleHtml, msg, spy, before: cnt("mains", "ids"), after: cnt("mains", "next"), nMains: SWAP.res.filter(p => typeOf[p.entryId] === "mains").length,
             skips: SWAP.res.map(p => [p.entryId, typeOf[p.entryId], (p.skipped || []).map(k => k.why)]), html: [...document.querySelectorAll("#swapBox .swapSkip")].map(x => x.textContent),
             lim: typeExpoLimit(typeExpo("mains"), 6), small: typeExpo("small"), sharp: typeExpo("sharp"), stepsIn: SWAP.res.filter(p => typeOf[p.entryId] === "mains").map(p => p.steps.map(x => x.swap[1])) };
  }, [field, mainsCap]);

  const own = await runOwn("own", "75");
  // a contest with no payouts (S6): the Swish lists none in the lobby; a red warning names it, its cards say why there's no swap
  const np = await pg.evaluate(() => { const sw = slate.contests.find(x => /Swish/.test(x.name));
    return { name: sw.name, pays: !!(sw.payouts && sw.payouts.length), html: swapNoLiveHtml(), steps: SWAP.res.filter(p => p.cid === String(sw.id)).map(p => p.steps.length),
             cards: [...document.querySelectorAll("#swapBox .swapNoPayCard")].length, others: SWAP.nopay.length }; });
  check("no payouts: a red warning names the contest, its entries get no swap and their cards say why; contests with payouts not named",
        !np.pays && np.others === 1 && /id="swapNoPay"><b>No payouts for /.test(np.html) && np.html.indexOf(np.name.replace(/&/g, "&amp;")) >= 0 && /proposes none/.test(np.html) &&
        np.steps.length === 2 && np.steps.every(n => n === 0) && np.cards === 2, JSON.stringify(np));
  check("Projected ownership: each contest's field drawn toward its type's gamma (ownTarget of the ownership, the fill's), Mains the ownership as is",
        own.spy.length === 5 && own.spy.every(s => !s.standings && s.typed) && own.spy.filter(s => s.type === "mains").every(s => s.asIs) && own.spy.filter(s => s.type !== "mains").every(s => !s.asIs) &&
        /\^ 1\.05 \(Flagship\)/.test(own.msg) && /\^ 1\.10 \(Small\)/.test(own.msg) && /\^ 1\.20 \(Sharp\)/.test(own.msg), JSON.stringify([own.spy, own.msg.slice(0, 600)]));
  const heldNoPay = () => pg.evaluate(() => { const held = new Set(SWAP.ent.rows.map(r => r.contestId)), cs = slate.contests || [];
    return { warned: SWAP.nopay.slice().sort(), held: cs.filter(c => held.has(String(c.id)) && !(c.payouts && c.payouts.length)).map(c => c.name).sort(),
             lobby: cs.filter(c => !(c.payouts && c.payouts.length)).length }; });
  const npOwn = await heldNoPay();
  const st = await runOwn("stand", "75");
  const npSt = await heldNoPay();
  check("no payouts: under both fields the warned contests are exactly the held ones without payouts (a held contest without standings included), never the lobby's others",
        [npOwn, npSt].every(x => x.held.length === 1 && JSON.stringify(x.warned) === JSON.stringify(x.held)), JSON.stringify([npOwn, npSt]));
  check("Contest standings: unchanged, the ownership as is (no gamma); the exposure hooks passed", st.spy.length === 2 && st.spy.every(s => s.standings && s.asIs && s.hooks), JSON.stringify(st.spy));

  // the mains' Max exposure: uncapped (blank) the swaps bring a player into 2+ of the 6 mains entries; at 1% (a limit of 1 entry)
  // none goes past max(1, as entered), the passed-over swaps named; Small and Sharp have no cap
  const free = await runOwn("own", ""), capped = await runOwn("own", "1");
  const over = (r) => Object.keys(r.after).filter(id => r.after[id] > Math.max(r.lim, r.before[id] || 0));
  const freeOver = Object.keys(free.after).filter(id => free.after[id] > Math.max(1, free.before[id] || 0));
  const exSkips = capped.skips.filter(s => s[2].some(w => w.kind === "expo"));
  check("Max exposure: uncapped, the mains' swaps take a player past one entry (the case the cap bites)", free.nMains === 6 && freeOver.length > 0, JSON.stringify([free.before, free.after]));
  check("Max exposure: at 1% (1 of 6 entries) no mains player goes past max(the limit, his entries as entered); the passed-over swaps are Mains entries, named on the cards",
        capped.lim === 1 && over(capped).length === 0 && exSkips.length > 0 && exSkips.every(s => s[1] === "mains" && s[2].every(w => w.kind !== "expo" || (w.type === "mains" && w.cap === 1 && w.lim === 1 && w.n === 6))) &&
        capped.html.some(t => /would pass the Mains Max exposure \(1%: 1 of your 6 Mains entries\)/.test(t)) && /passed over at the contest type's Max exposure \(Mains 1%: 1 of 6 entries/.test(capped.msg),
        JSON.stringify([over(capped), exSkips, capped.html.slice(0, 3)]));
  check("Max exposure: Small and Sharp have none (no expo skip there)", capped.small === null && capped.sharp === null && capped.skips.filter(s => s[1] === "small" || s[1] === "sharp").every(s => s[2].every(w => w.kind !== "expo")),
        JSON.stringify(capped.skips));
  check("Max exposure at the default (75%: 4 of 6) proposes as uncapped here unless a player passes 4", JSON.stringify(own.stepsIn) === JSON.stringify(free.stepsIn) || Object.values(free.after).some(v => v > 4), JSON.stringify([own.stepsIn, free.stepsIn]));
  // the type's rules and flags on each proposal (S2): a warning only, the same proposals with the marking off
  check("rules: every proposal marked with its type's rule failures as entered and after (ruleFails), flagship flags on the Flagship only, on the page's ownership without standings; shown on the cards",
        own.rules.length === 13 && own.rules.every(r => r.ok && r.src === "page") && own.ruleHtml.length > 0 && own.ruleHtml.every(t => /rules broken: .* as entered → .* after · .*on the page's ownership \(projected\)/.test(t)),
        JSON.stringify([own.rules, own.ruleHtml.slice(0, 2)]));
  await pg.evaluate(() => { window.__mark = swapRuleMark; swapRuleMark = function () {}; });
  const unmarked = await runOwn("own", "75");
  await pg.evaluate(() => { swapRuleMark = window.__mark; });
  check("rules: a warning, never a block (the same proposals with the marking off)", JSON.stringify(unmarked.rules.map(r => r.steps)) === JSON.stringify(own.rules.map(r => r.steps)) && !unmarked.ruleHtml.length,
        JSON.stringify([unmarked.rules.map(r => r.steps), own.rules.map(r => r.steps)]));
  await pg.evaluate(() => { window.__stOwn = "all"; });
  const stAll = await runOwn("stand", "75");
  await pg.evaluate(() => { window.__stOwn = "started"; });
  const stSome = await runOwn("stand", "75");
  check("rules after lock: on the standings' real ownership (every player listed: 'real ownership (standings)'; the started players only: theirs real, the page's for the rest, said so)",
        stAll.rules.length === 3 && stAll.rules.filter(r => r.type === "flagship").every(r => r.ok && r.src === "standings") && stSome.rules.filter(r => r.type === "flagship").every(r => r.ok && r.src === "standings+page") &&
        stAll.ruleHtml.some(t => /on real ownership \(standings\)/.test(t)) && stSome.ruleHtml.some(t => /real ownership for the started players \(standings\), the page's for the rest/.test(t)),
        JSON.stringify([stAll.rules.slice(0, 3), stSome.rules.slice(0, 3), stAll.ruleHtml.slice(0, 1)]));
  // the swap log (S3): each entry's contest type, its rule failures and flags as entered and after, and the ownership they were on
  await runOwn("own", "75");
  const lg = await pg.evaluate(() => {
    try { localStorage.removeItem("dkcbb-swaplog:" + slate.draft_group_id); } catch (e) {}
    SWAP.acc = {}; SWAP.res.filter(p => p.steps.length).forEach(p => { SWAP.acc[p.entryId] = 1; });
    swapExport();
    const e = (JSON.parse(localStorage.getItem("dkcbb-swaplog:" + slate.draft_group_id) || "[]").pop() || {}).entries || [];
    return { n: e.length, ok: e.every((x, k) => { const p = SWAP.res[k], R = p.rules;
      return x.type === contestType(contestOf(x.contest)) && x.rules && x.rules.own === "page" && x.rules.set === rulesFor(contestOf(x.contest)) &&
        JSON.stringify(x.rules.before) === JSON.stringify(R.before) && JSON.stringify(x.rules.after) === JSON.stringify(R.after); }),
      types: [...new Set(e.map(x => x.type))].sort(), flags: e.filter(x => x.type === "flagship").every(x => Array.isArray(x.rules.after.flags)) };
  });
  check("swap log: every entry's contest type, rule failures and flagship flags as entered and after, and the ownership used", lg.n === 13 && lg.ok && lg.flags &&
        JSON.stringify(lg.types) === JSON.stringify(["flagship", "mains", "sharp", "small"]), JSON.stringify(lg));
  check("no page errors", errors.length === 0, JSON.stringify(errors));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
