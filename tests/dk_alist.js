// The A-list fill (2026-12-22, Jon; versions.csv fill-2026-12-22-alist): alistPlan on made-up lineups, then a whole fill on the page
// fixture with the fill's start date moved back: the Pull Up Jumper and the mains filled as one group, the same A-list in each,
// the core players' share, the spread's differences, a left-out (X) player in none, and Per type (previous) untouched.
//   node tests/dk_alist.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 1200))); }
(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "alist-")), { viewport: { width: 1440, height: 1000 } });
  await ctx.addInitScript(() => { let a = 20261222; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va|contest_library/, r => r.fulfill({ status: 404, body: "" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");

  // ---- the plan, pure ----
  const P = await pg.evaluate(() => {
    let a = 7; const rnd = () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; };
    const mk = (n, hot) => Array.from({ length: n }, (_, k) => { const s = new Set(); (hot || []).forEach(([id, p]) => { if (rnd() < p) s.add(id); }); while (s.size < 8) s.add("p" + Math.floor(rnd() * 45)); return { bi: k, ids: [...s] }; });
    const share = (x, y) => x.filter(id => y.indexOf(id) >= 0).length;
    const C = mk(600, [["A", 0.35], ["B", 0.25], ["Z", 0.5]]), by = {}; C.forEach(x => { by[x.bi] = x.ids; });
    const sizes = [6, 20, 20, 15], aSeats = [false, true, true, true];
    const p = alistPlan(C, sizes, { n: 10, cores: ["A", "B"], core: 0.6, share: 5, spreadCore: 0.3, look: 60, maxShare: 0.75, aSeats });
    const p0 = alistPlan(C, sizes, { n: 10, cores: ["A", "B"], core: 0.6, share: 5, maxShare: 0.75, aSeats });
    const al = p.alist, inA = new Set(al), spread = [].concat(...p.into.map(L => L.filter(bi => !inA.has(bi)))), all = al.concat(spread);
    let worst = 0; for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (!(inA.has(all[i]) && inA.has(all[j]))) worst = Math.max(worst, share(by[all[i]], by[all[j]]));
    const cnt = {}, cntA = {}; spread.forEach(bi => by[bi].forEach(id => { cnt[id] = (cnt[id] || 0) + 1; })); al.forEach(bi => by[bi].forEach(id => { cntA[id] = (cntA[id] || 0) + 1; }));
    const none = alistPlan(mk(300), [10, 20], { n: 10, cores: [], core: 0.6, share: 5 });
    const rare = alistPlan(mk(300, [["A", 0.5]]), [10, 20], { n: 10, cores: ["A", "NOBODY"], core: 0.6, share: 5 });
    const tight = alistPlan(mk(40, [["A", 0.9], ["B", 0.9], ["Z", 0.9]]), [20, 20], { n: 10, cores: [], core: 0.6, share: 3 });
    const twice = alistPlan(C, sizes, { n: 10, cores: ["A", "B"], core: 0.6, share: 5, spreadCore: 0.3, look: 60, maxShare: 0.75, aSeats });
    const sc = id => spread.filter(bi => by[bi].indexOf(id) >= 0).length;
    return { sp: [spread.length, sc("A"), sc("B"), p.spreadNeed, p.spreadCores], sp0: [p0.spreadNeed, p0.spread], p, al, coreA: al.filter(bi => by[bi].indexOf("A") >= 0).length, coreB: al.filter(bi => by[bi].indexOf("B") >= 0).length,
             everyHasA: p.into.map((L, i) => al.slice(0, sizes[i]).every(bi => L.indexOf(bi) >= 0)), lens: p.into.map(L => L.length), flagOnlyA: p.into[0].every(bi => inA.has(bi)),
             spreadOnce: new Set(spread).size === spread.length, worst, maxNonCore: Math.max(...Object.keys(cnt).filter(id => id !== "A" && id !== "B").map(id => cnt[id])), lim: Math.floor(0.75 * spread.length),
             maxNonCoreA: Math.max(...Object.keys(cntA).filter(id => id !== "A" && id !== "B").map(id => cntA[id])),
             noneTop: JSON.stringify(none.alist) === JSON.stringify([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), rare: [rare.cores.A, rare.cores.NOBODY, rare.need], tight: [tight.loosened, tight.short, tight.spread],
             same: JSON.stringify(twice.into) === JSON.stringify(p.into), noMarks: C.every(x => !("_used" in x)) };
  });
  check("plan: 10 lineups on the A-list, each core player in 6+ of them", P.al.length === 10 && P.coreA >= 6 && P.coreB >= 6 && P.p.need === 6, JSON.stringify([P.al.length, P.coreA, P.coreB, P.p.need]));
  check("plan: the A-list is in every contest (a 6-seat contest takes its top 6), every seat filled", P.everyHasA.every(Boolean) && JSON.stringify(P.lens) === JSON.stringify([6, 20, 20, 15]), JSON.stringify([P.everyHasA, P.lens]));
  check("plan: the flagship's seats are A-list only; each spread lineup is used once", P.flagOnlyA && P.spreadOnce);
  check("plan: a spread lineup shares at most 5 players with any other chosen lineup", P.worst <= 5 && P.p.loosened === 5, JSON.stringify([P.worst, P.p.loosened]));
  check("plan: each core player is in 30%+ of the spread lineups (the count the plan reports); without the setting none is asked",
        P.sp[1] >= P.sp[3] && P.sp[2] >= P.sp[3] && P.sp[3] === Math.ceil(0.3 * P.sp[0]) && P.sp[4].A === P.sp[1] && P.sp0[0] === 0, JSON.stringify([P.sp, P.sp0]));
  check("plan: a non-core player stays within 75% of the A-list (7 of 10) and 75% of the spread; a core player is exempt", P.maxNonCore <= P.lim && P.maxNonCoreA <= 7, JSON.stringify([P.maxNonCoreA, P.maxNonCore, P.lim]));
  check("plan: no core players: the A-list is the top 10 by rank", P.noneTop);
  check("plan: a core player no lineup holds is reported short (0 of the count), the other still met", P.rare[0] >= 6 && P.rare[1] === 0 && P.rare[2] === 6, JSON.stringify(P.rare));
  check("plan: a pool too alike loosens the share limit one player at a time and says so", P.tight[0] > 3, JSON.stringify(P.tight));
  check("plan: deterministic, and leaves no marks on the candidates", P.same && P.noMarks);

  // ---- a whole fill on the page ----
  const live0 = await pg.evaluate(() => alistLive());
  check("the fixture slate (before 2026-12-22) is not on the A-list fill", live0 === false);
  await pg.evaluate(() => {
    const set = (id, v) => { const i = document.querySelector('#entriesBox input[data-cid="' + id + '"]'); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); };
    for (const [nm, v] of [[/Pull Up Jumper/, 10], [/And-One/, 20], [/Quarter Jukebox/, 12]]) { const x = slate.contests.find(c => nm.test(c.name) && document.querySelector('#entriesBox input[data-cid="' + c.id + '"]')); if (x) set(x.id, v); }
  });
  await pg.click('#stepBar button[data-step="bank"]'); await pg.evaluate(() => { $("apBox").open = true; AP2.small = { base: 220, bust: 40, shock: 40 }; AP2.big = { base: 220, bust: 40, shock: 40 }; });
  await pg.click("#apRun");
  await pg.waitForFunction(() => !apRun.on && /Autopilot: /.test($("apStatus").textContent), null, { timeout: 300000 });
  const F = await pg.evaluate(async () => {
    $("cutKeep").value = 200; $("cutNights").value = 300; await cutAndVariants();
    const prev = {}; const prevMsg = await pickPortfolios(prev);
    ALIST.from = "2026-11-01";
    // two core players (the two most common in the kept pool's top 60 by projection that are not in every lineup) and one fade
    const pOf = {}; rows.forEach(r => { pOf[r.id] = r.status === "Out" ? 0 : (proj(r) || 0); });
    const keep = finalIdx().slice().sort((a, b) => BANK.lineups[b].ids.reduce((t, id) => t + pOf[id], 0) - BANK.lineups[a].ids.reduce((t, id) => t + pOf[id], 0));
    const cnt = {}; keep.forEach(bi => BANK.lineups[bi].ids.forEach(id => { cnt[id] = (cnt[id] || 0) + 1; }));
    const mid = Object.keys(cnt).filter(id => cnt[id] / keep.length > 0.2 && cnt[id] / keep.length < 0.6).sort((a, b) => cnt[b] - cnt[a]);
    const cores = mid.slice(0, 2), fade = Object.keys(cnt).filter(id => cores.indexOf(id) < 0).sort((a, b) => cnt[b] - cnt[a])[0];
    state.stars = {}; cores.forEach(id => { state.stars[id] = 1; }); state.excl[fade] = 1;
    const msg = await pickPortfolios(); const into = PF;      // into the page's portfolios, so the fill's record (LAST_ALIST) is kept
    const cOf = re => String(slate.contests.find(c => re.test(c.name) && entriesN()[String(c.id)]).id);
    const puj = cOf(/Pull Up Jumper/), ao = cOf(/And-One/), qj = cOf(/Quarter Jukebox/), A = (LAST_ALIST || {}).alist || [];
    const seats = cid => { const c = slate.contests.find(x => String(x.id) === cid); return Math.min(entriesN()[cid], c.max_per_user || 1); };
    const ids = bi => BANK.lineups[bi].ids, share = (x, y) => ids(x).filter(id => ids(y).indexOf(id) >= 0).length;
    const all = [...new Set([].concat(into[puj] || [], into[ao] || [], into[qj] || []))], inA = new Set(A);
    let worst = 0; all.forEach((x, i) => all.slice(i + 1).forEach(y => { if (!(inA.has(x) && inA.has(y))) worst = Math.max(worst, share(x, y)); }));
    const doc = buildDoc ? buildDoc() : null;
    const mine = JSON.parse(JSON.stringify({ [puj]: into[puj], [ao]: into[ao], [qj]: into[qj] }));
    $("alistMode").value = "types"; const back = {}; await pickPortfolios(back); $("alistMode").value = "alist";
    return { msg: String(msg), live: alistLive(), A, puj: into[puj].slice(), ao: into[ao].slice(), qj: into[qj].slice(), seats: [seats(puj), seats(ao), seats(qj)], cores, fade, coreN: cores.map(id => A.filter(bi => ids(bi).indexOf(id) >= 0).length),
             fadeIn: all.filter(bi => ids(bi).indexOf(fade) >= 0).length, worst, loosened: (LAST_ALIST || {}).loosened, spreadOnce: (into[ao] || []).filter(bi => !inA.has(bi)).every(bi => (into[qj] || []).indexOf(bi) < 0),
             rec: doc && doc.pick ? doc.pick.alist : (doc ? doc.alist : null), backSame: JSON.stringify(back) === JSON.stringify(prev), prevDiffers: JSON.stringify({ [puj]: prev[puj], [ao]: prev[ao], [qj]: prev[qj] }) !== JSON.stringify(mine), kept: keep.length };
  });
  check("fill: the A-list fill is live once the slate is on or after its start", F.live === true && F.A.length === 10, JSON.stringify([F.live, F.A.length, F.kept]));
  check("fill: the Pull Up Jumper holds the top of the A-list; each main holds the A-list (as far as its seats go) and is full",
        F.puj.every(bi => F.A.indexOf(bi) >= 0) && F.puj.length === Math.min(F.seats[0], 10) && F.A.slice(0, F.seats[1]).every(bi => F.ao.indexOf(bi) >= 0) && F.A.slice(0, F.seats[2]).every(bi => F.qj.indexOf(bi) >= 0) &&
        F.ao.length === F.seats[1] && F.qj.length === F.seats[2], JSON.stringify([F.puj.length, F.ao.length, F.qj.length, F.seats]));
  check("fill: each starred core player is in 6+ of the 10 A-list lineups", F.coreN.every(n => n >= 6), JSON.stringify([F.cores, F.coreN]));
  check("fill: the left-out (X) player is in no entered lineup", F.fadeIn === 0, String(F.fadeIn));
  check("fill: spread lineups differ from the A-list and each other by the limit said, each used once", F.worst <= F.loosened && F.spreadOnce, JSON.stringify([F.worst, F.loosened]));
  check("fill: the fill line names the A-list, the core counts and the spread", /A-list \(10 lineups/.test(F.msg) && /core /.test(F.msg) && /Spread: /.test(F.msg), F.msg.slice(0, 600));
  check("fill: Per type (previous) gives the fill as before, and the A-list fill differs from it", F.backSame && F.prevDiffers);
  // ---- per-player targets (o.min / o.max; the NBA leans, 2026-12-22): absent they change nothing (the checks above) ----
  const M = await pg.evaluate(() => {
    let a = 11; const rnd = () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; };
    const mk = (n, hot) => Array.from({ length: n }, (_, k) => { const s = new Set(); (hot || []).forEach(([id, p]) => { if (rnd() < p) s.add(id); }); while (s.size < 8) s.add("p" + Math.floor(rnd() * 45)); return { bi: k, ids: [...s] }; });
    const C = mk(800, [["A", 0.35], ["M", 0.4], ["X", 0.45], ["Y", 0.3]]), by = {}; C.forEach(x => { by[x.bi] = x.ids; });
    const sizes = [20, 20, 20], base = { n: 10, cores: ["A"], core: 0.6, share: 5, spreadCore: 0.3, look: 60 };
    const p = alistPlan(C, sizes, Object.assign({ min: { M: 0.5, A: 0.8 }, max: { X: 0.1, Y: 0.02 } }, base)), q = alistPlan(C, sizes, base), q2 = alistPlan(C, sizes, Object.assign({ min: {}, max: {} }, base));
    const inA = new Set(p.alist), spread = [].concat(...p.into.map(L => L.filter(bi => !inA.has(bi)))), cA = id => p.alist.filter(bi => by[bi].indexOf(id) >= 0).length, cS = id => spread.filter(bi => by[bi].indexOf(id) >= 0).length;
    const hard = alistPlan(mk(60, [["X", 0.97]]), [20, 20], { n: 10, cores: [], core: 0.6, share: 5, max: { X: 0.1 } });
    return { a: { A: cA("A"), M: cA("M"), X: cA("X"), Y: cA("Y") }, s: { A: cS("A"), M: cS("M"), X: cS("X"), Y: cS("Y") }, seats: p.seats, sp: spread.length, needs: p.needs, sneeds: p.spreadNeeds, over: p.over, lens: p.into.map(L => L.length),
             same: JSON.stringify(q.into) === JSON.stringify(q2.into), keys: [q.need, q.spreadNeed, Object.keys(q.cores).join()], hard: [hard.over, hard.short, hard.into.map(L => L.length), hard.expoLoosened] };
  });
  check("targets: a min player is paced to ceil(share x size) in the A-list and in the spread; a core with a min takes the larger",
        M.needs.M === 5 && M.a.M >= 5 && M.sneeds.M === Math.ceil(0.5 * M.seats) && M.s.M >= M.sneeds.M && M.needs.A === 8 && M.a.A >= 8 && M.s.A >= Math.ceil(0.8 * M.seats), JSON.stringify(M));
  check("targets: a max player stays at or under ceil(share x size) in each part, and at 0 when that is under half a lineup",
        M.a.X <= 1 && M.s.X <= Math.ceil(0.1 * M.seats) && M.a.Y === 0 && M.s.Y <= Math.ceil(0.02 * M.seats) && M.over.length === 0 && M.lens.join() === "20,20,20", JSON.stringify([M.a, M.s, M.over, M.lens]));
  check("targets: empty min / max is the plan as before", M.same && M.keys[0] === 6 && M.keys[2] === "A", JSON.stringify(M.keys));
  check("targets: a ceiling the pool cannot hold is loosened to fill the seats, and said (over, expoLoosened)", M.hard[0].join() === "X" && M.hard[1] === 0 && M.hard[2].join() === "20,20" && (M.hard[3][0] > 0 || M.hard[3][1] > 0), JSON.stringify(M.hard));
  check("no page errors", !errors.length, JSON.stringify(errors));
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(`${passes.length} passed, ${fails.length} failed`);
  await ctx.close();
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
