// The deal (2026-12-16, Jon via the hub; versions.csv fill-2026-12-16-deal): mains and sharp U = half the type's entries rounded up
// (mains at most 40, sharp at most Sharp max U, default 8), never under the biggest contest's entries; each lineup's contest count
// entries / U (the top ranks one more for the remainder); dealt in rank order over balanced contest pairs, ties rotating with the
// rank. typeFillPlan on made-up lineups: 60 / 50 / 30 mains entries, 6 / 8 / 13 / 20 sharp entries; each lineup's contest count,
// the lineups per contest pair, the rank spread across pairs; every check kept (one lineup per contest, Max contests per lineup,
// Max exposure, deterministic); TYPE_DEAL off is the previous U rule.
//   node tests/dk_type_deal.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 1500))); }
(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "typedeal-")), { viewport: { width: 1440, height: 1000 } });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va|contest_library/, r => r.fulfill({ status: 404, body: "" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  const R = await pg.evaluate(() => {
    let a = 11; const rnd = () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; };
    const mk = (n, hot) => Array.from({ length: n }, (_, k) => { const s = new Set(hot && rnd() < hot ? ["X"] : []); while (s.size < 8) s.add("p" + Math.floor(rnd() * 40)); return { bi: k, ids: [...s] }; });
    const run = (t, sz, o) => {
      const U = typeU(t, sz), C = mk(400, o && o.hot), p = typeFillPlan(o && o.room ? C.map(x => Object.assign(x, { room: o.room })) : C, sz, U, Object.assign({ deal: typeDeal(t), minUnique: 1 }, o || {}));
      const cIn = {}; p.into.forEach((L, i) => L.forEach(bi => { (cIn[bi] = cIn[bi] || []).push(i); }));
      const rank = {}; p.chosen.forEach((bi, k) => { rank[bi] = k; });
      const counts = p.chosen.map(bi => (cIn[bi] || []).length), pairs = {};
      p.chosen.forEach(bi => { const k = (cIn[bi] || []).slice().sort().join("+"); (pairs[k] = pairs[k] || []).push(rank[bi]); });
      const pairOut = {}; Object.keys(pairs).sort().forEach(k => { const r = pairs[k]; pairOut[k] = { n: r.length, first: Math.min(...r), mean: Math.round(10 * r.reduce((x, y) => x + y, 0) / r.length) / 10 }; });
      const hot = p.into.flat().filter(bi => C[bi].ids.includes("X")).length;
      return { U, uniq: p.uniques, got: p.got, N: p.N, distinct: p.into.every(L => new Set(L).size === L.length), counts, pairs: pairOut, deal: p.deal, moved: p.skips.moved, roomSk: p.skips.room, hot,
               sizes: p.into.map(L => L.length), again: JSON.stringify(typeFillPlan(o && o.room ? C : C, sz, U, Object.assign({ deal: typeDeal(t), minUnique: 1 }, o || {})).into) === JSON.stringify(p.into) };
    };
    const out = {};
    out.m60 = run("mains", [20, 20, 20]); out.m50 = run("mains", [25, 15, 10]); out.m30 = run("mains", [10, 10, 10]);
    out.m100 = run("mains", [40, 30, 30]); out.m4 = run("mains", [20, 20, 20, 20]);      // past 80: some in 3; a second And-One
    out.s6 = run("sharp", [3, 3]); out.s8 = run("sharp", [3, 3, 1, 1]); out.s13 = run("sharp", [5, 4, 2, 2]); out.s20 = run("sharp", [7, 7, 3, 3]);
    $("tfM_sharp").value = 6; out.s13six = typeU("sharp", [5, 4, 2, 2]); out.s20six = typeU("sharp", [7, 7, 3, 3]); $("tfM_sharp").value = 8;
    out.hot = run("mains", [20, 20, 20], { limit: 45, hot: 0.82 });
    out.room1 = run("mains", [20, 20, 20], { room: 1 });
    $("tfU_mains").value = 24; out.set = typeU("mains", [20, 20, 20]); $("tfU_mains").value = "";
    TYPE_DEAL.on = false; out.prev = [typeU("mains", [20, 20, 20]), typeU("sharp", [5, 4, 2, 2]), typeDeal("mains")]; TYPE_DEAL.on = true;
    out.flag = [typeDeal("flagship"), typeDeal("small")];
    return out;
  });
  const all2 = r => r.counts.every(c => c === 2), spread = r => Object.values(r.pairs).every(x => x.first < Object.keys(r.pairs).length + 1);
  check("Mains 60 over 20/20/20: U 30, each lineup in exactly 2 mains, 60 filled, 10 per pair (A+B, A+C, B+C), each pair holds a top-3 rank, means close",
        R.m60.U === 30 && R.m60.uniq === 30 && R.m60.got === 60 && R.m60.distinct && all2(R.m60) && Object.values(R.m60.pairs).every(x => x.n === 10 && x.first <= 2) &&
        Math.max(...Object.values(R.m60.pairs).map(x => x.mean)) - Math.min(...Object.values(R.m60.pairs).map(x => x.mean)) <= 2, JSON.stringify(R.m60));
  check("Mains 50 over 25/15/10: U 25, each in exactly 2, every contest's entries met (pair counts forced by the sizes: A+B 15, A+C 10)",
        R.m50.U === 25 && R.m50.got === 50 && all2(R.m50) && JSON.stringify(R.m50.sizes) === "[25,15,10]" && R.m50.pairs["0+1"].n === 15 && R.m50.pairs["0+2"].n === 10, JSON.stringify(R.m50));
  check("Mains 30 over 10/10/10: U 15, each in exactly 2, 5 per pair, each pair's first lineup a top-3 rank",
        R.m30.U === 15 && R.m30.got === 30 && all2(R.m30) && Object.values(R.m30.pairs).every(x => x.n === 5 && x.first <= 2), JSON.stringify(R.m30));
  check("Mains 100 over 40/30/30: U 40 (the max), the top 20 in all 3, the rest in 2, all 100 filled",
        R.m100.U === 40 && R.m100.got === 100 && R.m100.counts.slice(0, 20).every(c => c === 3) && R.m100.counts.slice(20).every(c => c === 2), JSON.stringify(R.m100).slice(0, 600));
  check("Mains over 4 contests (a second And-One): 80 entries, U 40, each in 2, all six pairs used, every contest met",
        R.m4.U === 40 && R.m4.got === 80 && all2(R.m4) && Object.keys(R.m4.pairs).length === 6 && JSON.stringify(R.m4.sizes) === "[20,20,20,20]", JSON.stringify(R.m4));
  check("Sharp 6 over 3/3: U 3, each in both", R.s6.U === 3 && R.s6.got === 6 && all2(R.s6), JSON.stringify(R.s6));
  check("Sharp 8 over 3/3/1/1: U 4, each in exactly 2, every contest met", R.s8.U === 4 && R.s8.got === 8 && all2(R.s8) && JSON.stringify(R.s8.sizes) === "[3,3,1,1]", JSON.stringify(R.s8));
  check("Sharp 13 over 5/4/2/2: U 7, the top 6 in 2 and rank 7 in 1, every contest met", R.s13.U === 7 && R.s13.got === 13 && JSON.stringify(R.s13.counts) === "[2,2,2,2,2,2,1]" && JSON.stringify(R.s13.sizes) === "[5,4,2,2]", JSON.stringify(R.s13));
  check("Sharp 20 over 7/7/3/3: U 8 (the max), the top 4 in 3, the rest in 2, every contest met", R.s20.U === 8 && R.s20.got === 20 && JSON.stringify(R.s20.counts) === "[3,3,3,3,2,2,2,2]" && JSON.stringify(R.s20.sizes) === "[7,7,3,3]", JSON.stringify(R.s20));
  check("Sharp max U 6 (the setting): 13 entries -> 6, 20 -> 7 (never under the biggest contest's 7)", R.s13six === 6 && R.s20six === 7, [R.s13six, R.s20six].join());
  check("every plan deterministic (a refill repeats) and no lineup twice in a contest", ["m60", "m50", "m30", "m100", "m4", "s6", "s8", "s13", "s20"].every(k => R[k].again && R[k].distinct && R[k].deal));
  check("Max exposure holds (75% of 60 = 45) against a player in ~82% of the pool, never relaxed", R.hot.hot <= 45, JSON.stringify({ hot: R.hot.hot, got: R.hot.got, moved: R.hot.moved }));
  check("Max contests per lineup 1: no lineup in two mains, the next valid lineups take the seats (60 uniques, all filled), counted",
        R.room1.got === 60 && R.room1.counts.every(c => c <= 1) && R.room1.roomSk > 0, JSON.stringify({ got: R.room1.got, uniq: R.room1.uniq, sk: R.room1.roomSk }));
  check("Unique lineups typed still wins (24)", R.set === 24, R.set);
  check("TYPE_DEAL off is the previous rule (mains 24 = max(20, 40% of 60, 20); sharp 5 = max(5, 5)); flagship and small never dealt",
        JSON.stringify(R.prev) === "[24,5,false]" && JSON.stringify(R.flag) === "[false,false]", JSON.stringify([R.prev, R.flag]));
  check("no page errors", !errors.length, errors.join("; "));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed"); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
