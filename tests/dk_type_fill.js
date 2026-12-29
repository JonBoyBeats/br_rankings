// The per-type fill (2026-12-12, Jon via the hub; versions.csv fill-2026-12-12-type-fill). On the CBB fixture slate:
//   typeFillPlan (pure, made-up lineups): Mains with 60 entries over 3 contests -> U 24 uniques, none twice in a contest, max
//   exposure <= 75%, the top lineups in more contests and every unique used; the exposure cap holds against a player in 82% of
//   the pool; Sharp with the Slam Jam (3) + the FCP (3) + satellites -> U 5, each contest distinct; a contest whose entries
//   exceed the default raises U; a lineup at Max contests per lineup is skipped for the next (and counted);
//   the page fill (seeded, Autopilot v2 and the cut): each type's U line in the fill message, the build's record, Max contests
//   per lineup 1 across every pass (a Small High Five never reuses a lineup the PUJ or the And-One holds); TYPE_FILL.on false is
//   the previous fill; Max core and Max mains per lineup gone from the college UI.
//   node tests/dk_type_fill.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 1500))); }

async function routes(pg) {
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
}

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "typefill-")), { viewport: { width: 1440, height: 1000 } });
  await ctx.addInitScript(() => { let a = 20261215; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  pg.on("dialog", d => d.accept());
  await routes(pg);
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  // (2026-12-16) contest value (FILL_CV): this test is about projection order, so the switch is pinned off whatever its default
  await pg.evaluate(() => { if (typeof fillCVOff === "function") fillCVOff(); });

  // the plan, on made-up lineups (8 players each from 40; a seeded draw)
  // (2026-12-16) the unit checks below are the PREVIOUS U rule and cycle (TYPE_DEAL off); the deal has tests/dk_type_deal.js
  const u = await pg.evaluate(() => {
    const deal0 = TYPE_DEAL.on; TYPE_DEAL.on = false;
    let a = 7; const rnd = () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; };
    const mk = (n, hot) => Array.from({ length: n }, (_, k) => { const s = new Set(hot && rnd() < hot ? ["X"] : []); while (s.size < 8) s.add("p" + Math.floor(rnd() * 40)); return { bi: k, ids: [...s] }; });
    const inC = p => p.into.every(L => new Set(L).size === L.length);
    const cnt = (p, id, C) => p.into.flat().filter(bi => C[bi].ids.includes(id)).length;
    const out = {};
    // Mains: 60 entries over 3 contests of 20
    const C = mk(300), sz = [20, 20, 20], U = typeU("mains", sz), p = typeFillPlan(C, sz, U, { limit: Math.floor(0.75 * 60 + 1e-9), minUnique: 1 });
    const usedBy = {}; p.into.forEach(L => L.forEach(bi => { usedBy[bi] = (usedBy[bi] || 0) + 1; }));
    out.mains = { U, uniq: p.uniques, got: p.got, inC: inC(p), maxExpo: p.maxExpo, top3: usedBy[p.chosen[0]], lastUsed: usedBy[p.chosen[p.chosen.length - 1]], allUsed: p.chosen.every(bi => usedBy[bi] >= 1),
                 orderOk: p.chosen.every((bi, k) => k === 0 || usedBy[p.chosen[k - 1]] >= usedBy[bi]) };
    // a player in ~82% of the pool: held to 75% of the 60 entries
    const H = mk(300, 0.82), ph = typeFillPlan(H, sz, U, { limit: 45, minUnique: 1 });
    out.hot = { x: cnt(ph, "X", H), got: ph.got, inC: inC(ph), share: H.filter(L => L.ids.includes("X")).length / H.length, short: ph.got < 60 };
    // Sharp: the Slam Jam (3) + the FCP (3) + two satellites (1 each)
    const sh = [3, 3, 1, 1], Us = typeU("sharp", sh), ps = typeFillPlan(mk(50), sh, Us, { minUnique: 1 });
    out.sharp = { U: Us, uniq: ps.uniques, got: ps.got, inC: inC(ps) };
    out.small = typeU("small", [1]);      // a lone 1-entry Small contest: U capped at its entries
    // a contest above the default raises U
    out.raise = [typeU("mains", [30, 5, 5]), typeU("sharp", [7, 2]), typeU("small", [9, 3])];
    // Max contests per lineup: room 1 each -> no lineup twice, the skips counted
    const R1 = mk(300).map(x => Object.assign(x, { room: 1 })), pr = typeFillPlan(R1, sz, U, { minUnique: 1 }), use1 = {};
    pr.into.flat().forEach(bi => { use1[bi] = (use1[bi] || 0) + 1; });
    out.room = { max: Math.max(...Object.values(use1)), uniq: pr.uniques, got: pr.got, skips: pr.skips.room };
    // the setting: Unique lineups typed wins (still at least one contest's entries)
    $("tfU_mains").value = 30; out.set = [typeU("mains", sz), typeU("mains", [40, 5])]; $("tfU_mains").value = "";
    out.ui = { core: $("maxCore").closest("label").hidden, mainsCap: $("maxUseMain").closest("label").hidden, tf: !$("typeFillSet").hidden,
               x: ["mains", "flagship", "small", "sharp"].map(typeExpo) };
    TYPE_DEAL.on = deal0;
    return out;
  });
  check("Mains, 60 entries over 3 contests: U = 24 (max(20, 40% of 60, 20)), 24 uniques, all 60 filled, none twice in a contest, max exposure <= 75%",
        u.mains.U === 24 && u.mains.uniq === 24 && u.mains.got === 60 && u.mains.inC && u.mains.maxExpo <= 0.75, JSON.stringify(u.mains));
  check("the cycle: rank order, the top lineup in all 3 contests, every unique used, no lower lineup in more contests than a higher one",
        u.mains.top3 === 3 && u.mains.lastUsed >= 1 && u.mains.allUsed && u.mains.orderOk, JSON.stringify(u.mains));
  check("Max exposure 75% holds against a player in ~82% of the pool (never relaxed)", u.hot.x <= 45 && u.hot.inC && u.hot.share > 0.75, JSON.stringify(u.hot));
  check("Sharp, the Slam Jam (3) + the FCP (3) + two satellites: U = 5, 5 uniques, every entry filled, each contest distinct", u.sharp.U === 5 && u.sharp.uniq === 5 && u.sharp.got === 8 && u.sharp.inC, JSON.stringify(u.sharp));
  check("U never over the type's entries (a lone 1-entry Small: 1)", u.small === 1, u.small);
  check("a contest's entries above the default raise U (Mains 30 of 40, Sharp 7, Small 9)", JSON.stringify(u.raise) === "[30,7,9]", JSON.stringify(u.raise));
  check("Max contests per lineup: a lineup at its limit is skipped for the next, the next lineups take its slots (none in two contests; 60 uniques past U 24)", u.room.max === 1 && u.room.got === 60 && u.room.uniq === 60 && u.room.skips > 0, JSON.stringify(u.room));
  check("Unique lineups typed wins, but never under one contest's entries", JSON.stringify(u.set) === "[30,40]", JSON.stringify(u.set));
  check("the college UI: per-type Unique lineups / Max exposure (75, 70, none, none); Max core and Max mains per lineup gone",
        u.ui.core && u.ui.mainsCap && u.ui.tf && JSON.stringify(u.ui.x) === "[75,70,null,null]", JSON.stringify(u.ui));

  // the page fill: the PUJ 1, the And-One 5, the High Five 1 (Small), Max contests per lineup 1
  await pg.evaluate(() => {
    const set = (id, v) => { const i = document.querySelector('#entriesBox input[data-cid="' + id + '"]'); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); };
    set("197791872", 1); set("197791874", 5); set("197791877", 1);
  });
  await pg.click('#stepBar button[data-step="bank"]'); await pg.evaluate(() => { $("apBox").open = true; });
  await pg.evaluate(() => { AP2.small = { base: 60, bust: 15, shock: 15 }; AP2.big = { base: 60, bust: 15, shock: 15 }; });
  await pg.click("#apRun");
  await pg.waitForFunction(() => !apRun.on && /Autopilot: /.test($("apStatus").textContent), null, { timeout: 300000 });
  const r = await pg.evaluate(async () => {
    $("cutKeep").value = 80; $("cutNights").value = 300;
    await runCut();
    const out = {}, fill = async () => { const into = {}; const msg = await pickPortfolios(into); return { into, msg }; };
    $("maxUse").value = 1;
    const a = await fill(), a2 = await fill();
    out.det = JSON.stringify(a.into) === JSON.stringify(a2.into);
    const night = (a.into["197791872"] || []).concat(a.into["197791874"] || []), hf = a.into["197791877"] || [];
    out.cross = { hf: hf.length, reused: hf.filter(bi => night.includes(bi)).length, night: night.length, nightDistinct: new Set(night).size === night.length };
    out.msg = { mains: /Mains \(1 contest\): \d+ of \d+ unique lineups \(U\), \d+ of 5 entries, max exposure \d+% \(cap 75%\)/.test(a.msg),
                flag: /Flagship \(1 contest\): \d+ of 1 unique lineups \(U\), \d+ of 1 entries/.test(a.msg), small: /Small \(1 contest\): \d+ of 1 unique/.test(a.msg),
                ao: /And-One[^\[]*\[Main \(mains rule, projection order\)\]: \d of 5 \(Mains U \d+\)/.test(a.msg) };
    // the previous fill: per contest, Max contests per pass
    TYPE_FILL.on = false; const p = await fill(); TYPE_FILL.on = true;
    out.prev = { noU: !/unique lineups \(U\)/.test(p.msg), differs: JSON.stringify(p.into) !== JSON.stringify(a.into) };
    // the page's own fill: the record in the build
    PF = {}; const m = await pickPortfolios(PF); fillMsg(m, autoTopUp()); fillSetText();
    const pick = buildDoc().pick;
    out.rec = pick.type_fill ? { on: pick.type_fill.on, mains: pick.type_fill.types.mains, set: pick.type_fill.settings.mains } : null;
    out.sum = / · per-type U/.test(($("fillSetSum").title || $("fillSetSum").textContent));
    $("maxUse").value = 10;
    return out;
  });
  check("the page fill is deterministic", r.det);
  check("Max contests per lineup 1 across every pass: the Small High Five reuses no lineup the PUJ or the And-One holds", r.cross.hf >= 0 && r.cross.reused === 0 && r.cross.nightDistinct, JSON.stringify(r.cross));
  check("the fill message: each type's U line (Mains cap 75%), each contest's rule and U", r.msg.mains && r.msg.flag && r.msg.ao, JSON.stringify(r.msg));
  check("TYPE_FILL.on false: the previous fill (no U lines, different picks)", r.prev.noU && r.prev.differs, JSON.stringify(r.prev));
  check("the build records type_fill: on, the settings (U auto, exposure 75) and each type's U / entries / max exposure",
        r.rec && r.rec.on && r.rec.mains && r.rec.mains.target >= 1 && r.rec.mains.n === 5 && r.rec.set.u === null && r.rec.set.expo === 75 && r.sum, JSON.stringify([r.rec, r.sum]));
  check("no page errors", !errors.length, errors.join(" | "));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
