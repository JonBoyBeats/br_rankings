// The small-field contest type (2026-12-12, Jon's decision; versions.csv fill-2026-12-12-small-rules). On the CBB fixture slate,
// seeded, after Autopilot v2 and the cut, with two small contests given made-up payout tables (the fixture's have none):
//   classification (Small contests' default, the fee rule): the $222 Slam Jam Special is small (type "small", profile flagship, field
//   class "small"), as the High Five, Big Five, FCP and a satellite; $1 And-One variants, Quarter Jukebox, a $2 contest main; PUJs flagship;
//   the rules (a)-(d) on hand-built lineups, every edge as battle-royale-research check_lineup.py (rules 1, 2, 3, 5);
//   the fill: every lineup in a small contest passes the rules, best first by projection order, a short contest says
//   "short by N: only M kept lineups pass" in red, Auto top-up adds no failing lineup, and the rules are never relaxed;
//   the shadow switch (SMALL_RULES.off): the same fill without the rules;
//   Max small per lineup: 10 fills exactly as no type cap, 1 keeps every lineup to one small contest; saved only when not 10;
//   the small field's shape: its own (^1.10) by default, the Pull Up Jumper's on the previous setting.
//   node tests/dk_small_fill.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }

async function routes(pg) {
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
}

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "smallfill-")), { viewport: { width: 1440, height: 1000 } });
  await ctx.addInitScript(() => { let a = 20261212; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await routes(pg);
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  // (2026-12-16) contest value (FILL_CV): this test is about projection order, so the switch is pinned off whatever its default
  await pg.evaluate(() => { if (typeof fillCVOff === "function") fillCVOff(); });

  // classification and the rules (no bank needed)
  const k = await pg.evaluate(() => {
    const sj = { id: 198716902, name: "CBB $20K Slam Jam Special", size: 100, entry_fee: 222, max_per_user: 3 };
    const cls = c => [isSmallC(c), useType(c), profileAuto(c)].join("/");
    const out = { def: SMALL_CUT.rule, sj: [isSmallC(sj), useType(sj), profileAuto(sj), fieldClass(sj)],
                  small: [{ name: "CBB $500 High Five [Single Entry]", size: 237, entry_fee: 5, max_per_user: 1 }, { name: "CBB $300 Big Five [3 Entry Max]", size: 71, entry_fee: 5, max_per_user: 3 },
                          { name: "CBB $1K Full Court Press [2 Entry Max]", size: 35, entry_fee: 33, max_per_user: 2 }, { name: "CBB Satellite to CBB 12-12 $222 Slam Jam Special", size: 6, entry_fee: 20, max_per_user: 1 },
                          { name: "CBB $3 Buzzer Beater", size: 39, entry_fee: 3, max_per_user: 3 }].map(cls),
                  main: [{ name: "CBB $75 And-One", size: 89, entry_fee: 1, max_per_user: 3 }, { name: "CBB $200 And-One", size: 237, entry_fee: 1, max_per_user: 7 },
                         { name: "CBB $25 Quarter Jukebox", size: 95, entry_fee: 0.25, max_per_user: 5 }, { name: "CBB $1 Quarter Jukebox", size: 95, entry_fee: 1, max_per_user: 5 },
                         { name: "CBB $1M And-One", size: 47000, entry_fee: 1, max_per_user: 150 }, { name: "CBB $50 Dime Time", size: 594, entry_fee: 0.1, max_per_user: 17 },
                         { name: "CBB $100 Two Dollar Special", size: 50, entry_fee: 2, max_per_user: 1 }, { name: "CBB FREE 20-Player", size: 20, entry_fee: 0, max_per_user: 1 }].map(cls),
                  // each PUJ the only one on its slate (the lobby list swapped for the check): flagship
                  puj: [{ id: 1, name: "CBB $6K Pull Up Jumper [$2K to 1st]", size: 470, entry_fee: 15, max_per_user: 14 }, { id: 2, name: "CBB $1K Early Pull Up Jumper", size: 100, entry_fee: 15, max_per_user: 1 },
                        { id: 3, name: "CBB $3K Pull-Up [$1K to 1st]", size: 235, entry_fee: 15, max_per_user: 7 }, { id: 4, name: "CBB $250 Pull Up Jumper", size: 24, entry_fee: 15, max_per_user: 1 }]
                    .map(c => { const s0 = slate.contests; slate.contests = [c]; try { return cls(c); } finally { slate.contests = s0; } }),
                  // a 24-entry PUJ beside a 300+ one: the 300+ one flagship, the 24 small-sharp (24 x 0.45 = 10.8); a tie: the first in lobby order
                  pujPair: (() => { const big = { id: 11, name: "CBB $6K Pull Up Jumper", size: 320, entry_fee: 15, max_per_user: 10 }, sm = { id: 12, name: "CBB $250 Pull Up Jumper", size: 24, entry_fee: 15, max_per_user: 1 };
                    const t1 = { id: 13, name: "CBB $1K Pull Up Jumper A", size: 300, entry_fee: 15 }, t2 = { id: 14, name: "CBB $1K Pull Up Jumper B", size: 300, entry_fee: 15 };
                    const s0 = slate.contests; slate.contests = [sm, big];
                    try { const t = contestTier(sm); const o = [cls(big), cls(sm), t && t.tier, smallGamma(sm), Math.round(10 * expectedUsers(sm)) / 10];
                      slate.contests = [t1, t2]; o.push(cls(t1), cls(t2)); return o; } finally { slate.contests = s0; } })(),
                  tiers: [["CBB $20K Slam Jam Special", 100, 222], ["CBB Satellite to CBB 12-12 $222 Slam Jam Special", 6, 20], ["CBB $1K Full Court Press [2 Entry Max]", 35, 33],
                          ["CBB $300 Big Five [3 Entry Max]", 47, 5], ["CBB $500 High Five [Single Entry]", 59, 5], ["CBB $300 Big Five [3 Entry Max]", 118, 5],
                          ["CBB $500 High Five [Single Entry]", 118, 5], ["CBB $500 High Five [Single Entry]", 237, 5], ["CBB $3 Buzzer Beater", 101, 3]]
                    .map(([name, size, entry_fee]) => { const c = { name, size, entry_fee, max_per_user: 1 }, t = contestTier(c); return [t.tier, smallGamma(c), Math.round(10 * expectedUsers(c)) / 10, isSmallC(c)].join("/"); }),
                  noFee: [isSmallC({ name: "CBB $1K Full Court Press", size: 35 }), isSmallC({ name: "CBB Late Add", size: 300 })] };
    SMALL_CUT.rule = "prev";
    out.prev = [isSmallC(sj), isSmallC({ name: "CBB $500 High Five [Single Entry]", size: 237, entry_fee: 5, max_per_user: 1 }), profileAuto({ name: "CBB $500 High Five [Single Entry]", size: 237, entry_fee: 5 }),
                isSmallC({ name: "CBB $75 And-One", size: 89, entry_fee: 1, max_per_user: 1 }), isSmallC({ name: "CBB $1K Full Court Press", size: 35, entry_fee: 33, max_per_user: 2 })];
    SMALL_CUT.rule = "fee3";
    // hand-built lineups: ids 1..8, own and salary per id; F returns the failing letters
    const F = (own, sal) => smallRuleFails([1, 2, 3, 4, 5, 6, 7, 8], id => own[id - 1], id => sal[id - 1]);
    const S = [8000, 7000, 6500, 6000, 6000, 5500, 5500, 5500];        // 50,000: $0 left
    out.rules = {
      pass: F([25, 40, 30, 15, 12, 35, 10, 50], S),                           // $8K at exactly 25%: not under 25; one 10-20 at 10 inclusive
      a: F([24.9, 40, 30, 15, 12, 35, 18, 50], S),                            // $8K under 25%
      a7999: F([5, 40, 30, 15, 12, 35, 18, 50], [7999, 7000, 6500, 6000, 6000, 5500, 5500, 5500]),   // $7,999 at 5%: not (a); one under 10 is fine
      b: F([30, 9.9, 5, 15, 12, 35, 18, 50], S),                              // two under 10
      b10: F([30, 10, 9.99, 15, 12, 35, 18, 50], S),                          // 10 is not under 10: one under 10
      c300: F([30, 40, 30, 15, 12, 35, 18, 50], [8000, 7000, 6500, 6000, 6000, 5500, 5500, 5200]),     // $300 left: fails (under 300 only)
      c299: F([30, 40, 30, 15, 12, 35, 18, 50], [8000, 7000, 6500, 6000, 6000, 5500, 5500, 5201]),     // $299 left: passes
      cOver: F([30, 40, 30, 15, 12, 35, 18, 50], [8000, 7000, 6500, 6000, 6000, 5500, 5500, 5600]),    // over the cap: fails
      d20: F([30, 40, 30, 15, 20, 35, 22, 50], S),                            // 20 is not in 10-20: one in the band
      dBand: F([30, 40, 30, 19.99, 10, 35, 22, 50], S),                       // 10 and 19.99: two
      all: F([5, 5, 5, 25, 25, 25, 25, 25], [9000, 9000, 9000, 6000, 6000, 3000, 3000, 3000]) };
    return out;
  });
  check("Small contests defaults to the fee rule (SMALL_CUT.rule fee3), tiers flagship / small / main", k.def === "fee3", k.def);
  check("the $222 Slam Jam Special (contest 198716902: 100 entries, max 3) is small: type small, profile flagship, field class small", JSON.stringify(k.sj) === JSON.stringify([true, "small", "flagship", "small"]), JSON.stringify(k.sj));
  check("small ($3+): the High Five ($5, 237 single entry; moved from main), the Big Five, the FCP, a 6-entry satellite, the $3 Buzzer Beater", k.small.every(x => x === "true/small/flagship"), JSON.stringify(k.small));
  check("main: the 89- and 237-entry $1 And-One variants, a 95-entry Quarter Jukebox ($0.25 and $1), the big And-One, Dime Time, a $2 contest ($1-$3 uncovered: main), a free contest",
        k.main.every(x => x === "false/main/main"), JSON.stringify(k.main));
  check("flagship: a PUJ alone on its slate at 470, 100 (the Early PUJ), 235 ('Pull-Up') and 24 entries, never small", k.puj.every(x => x === "false/flag/flagship"), JSON.stringify(k.puj));
  check("two PUJs on a slate: the 320-entry one flagship, the 24-entry one small-sharp at 1.20 (24 x 0.45 = 10.8); a tie on seats: the first in lobby order flagship",
        JSON.stringify(k.pujPair) === JSON.stringify(["false/flag/flagship", "true/small/flagship", "small-sharp", 1.2, 10.8, "false/flag/flagship", "true/small/flagship"]), JSON.stringify(k.pujPair));
  const TX = ["small-sharp/1.2/60/true", "small-sharp/1.2/3.7/true", "small-sharp/1.2/24.2/true", "small-sharp/1.2/26.3/true", "small-sharp/1.2/59/true",
              "small/1.1/66.1/true", "small/1.1/118/true", "small/1.1/237/true", "small/1.1/60.6/true"];
  [["the Slam Jam, 100 seats x 0.6 = 60: small-sharp, 1.20 (60 inclusive)", 0], ["a 6-seat satellite: small-sharp, 1.20", 1], ["the FCP, 35 seats: small-sharp, 1.20", 2],
   ["the Big Five, 47 seats: small-sharp, 1.20", 3], ["the High Five, 59 seats: small-sharp, 1.20", 4], ["the Big Five, 118 seats: small, 1.10", 5],
   ["the High Five, 118 seats: small, 1.10", 6], ["the High Five, 237 seats: small, 1.10", 7], ["a $3 Buzzer Beater, 101 seats x 0.6 = 60.6: small, 1.10", 8]]
    .forEach(([nm, i]) => check("tiers: " + nm, k.tiers[i] === TX[i], k.tiers[i]));
  check("no entry fee in the lobby: the previous rule (the FCP small, a 300 late add not)", JSON.stringify(k.noFee) === JSON.stringify([true, false]), JSON.stringify(k.noFee));
  check("Small contests: Previous is the 12-07 rule (Slam Jam at 100 not small, the High Five main, under 100 and the FCP small)",
        JSON.stringify(k.prev) === JSON.stringify([false, false, "main", true, true]), JSON.stringify(k.prev));
  const R = k.rules;
  check("rules: a lineup meeting all four passes (25% at $8K, 10% inclusive in the band)", R.pass === "", R.pass);
  check("rule (a): $8K+ under 25% fails; $7,999 does not count", R.a === "a" && R.a7999 === "", JSON.stringify([R.a, R.a7999]));
  check("rule (b): two under 10% fail; exactly 10% is not under 10", R.b === "b" && R.b10 === "", JSON.stringify([R.b, R.b10]));
  check("rule (c): $300 left fails, $299 passes, over the cap fails (0 <= left < 300, check_lineup rule 3)", R.c300 === "c" && R.c299 === "" && R.cOver === "c", JSON.stringify([R.c300, R.c299, R.cOver]));
  check("rule (d): 20% is outside 10-20 (one in the band fails); 10 and 19.99 make two", R.d20 === "d" && R.dBand === "", JSON.stringify([R.d20, R.dBand]));
  check("all four can fail together", R.all === "abcd", R.all);

  // the bank and the cut, with a night entered: the Pull Up Jumper 3, the And-One 5, the Full Court Press 2, the Big Five 12
  await pg.evaluate(() => {
    slate.contests.filter(c => /Full Court Press|Big Five/.test(c.name)).forEach(c => { c.payouts = [[1, 1, 20 * c.entry_fee], [2, 5, 2 * c.entry_fee]]; if (/Big Five/.test(c.name)) c.max_per_user = 12; });
    renderEntries();
    const set = (id, v) => { const i = document.querySelector('#entriesBox input[data-cid="' + id + '"]'); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); };
    for (const [nm, v] of [[/Pull Up Jumper/, 3], [/And-One/, 5], [/Full Court Press/, 2], [/Big Five/, 12]]) { const x = slate.contests.find(c => nm.test(c.name) && document.querySelector('#entriesBox input[data-cid="' + c.id + '"]')); if (x) set(x.id, v); }
  });
  await pg.click('#stepBar button[data-step="bank"]'); await pg.evaluate(() => { $("apBox").open = true; });
  await pg.evaluate(() => { AP2.small = { base: 40, bust: 12, shock: 12 }; AP2.big = { base: 40, bust: 12, shock: 12 }; });
  await pg.click("#apRun");
  await pg.waitForFunction(() => !apRun.on && /Autopilot: /.test($("apStatus").textContent), null, { timeout: 300000 });
  const r = await pg.evaluate(async () => {
    $("cutKeep").value = 60; $("cutNights").value = 300;
    const small = slate.contests.filter(c => /Full Court Press|Big Five/.test(c.name) && entriesN()[String(c.id)]);
    await runCut();
    const fill = async () => { const into = {}; const msg = await pickPortfolios(into); return { into, msg }; };
    const ids = bi => BANK.lineups[bi].ids, fails = bi => smallRuleFails(ids(bi));
    const pOf = {}; rows.forEach(r0 => { pOf[r0.id] = r0.status === "Out" ? 0 : (proj(r0) || 0); });
    const pj = bi => ids(bi).reduce((t, id) => t + (pOf[id] || 0), 0);
    const sc = small.map(c => String(c.id)), all = finalIdx(), passN = all.filter(bi => !fails(bi)).length;
    const def = await fill();
    const def2 = await fill();
    // projection order: the first lineup each small contest took is the highest-projected passing kept lineup
    const top = all.filter(bi => !fails(bi) && !isTest(bi)).sort((a, b) => pj(b) - pj(a))[0];
    const firstTop = sc.map(cid => (def.into[cid] || [])[0] === top);
    // the page fill: RULE_REC, the red short line, Auto top-up
    const PF0 = PF; PF = JSON.parse(JSON.stringify(def.into)); RULE_REC = {};
    const m = await pickPortfolios(PF); const rec = JSON.parse(JSON.stringify(RULE_REC));
    const topup = autoTopUp(); fillMsg(m, topup);
    const red = [...document.querySelectorAll("#cutStatus .smallShort")].map(e => e.textContent);
    const afterTop = sc.map(cid => (PF[cid] || []).filter(fails).length);
    const shortAfter = sc.map(cid => entriesN()[cid] - (PF[cid] || []).length);
    const pick = buildDoc().pick, sig10 = fillSig();
    PF = PF0;
    // the shadow switch: no rules
    SMALL_RULES.off = true; TYPE_FILL.on = false; const off = await fill(); SMALL_RULES.off = false; TYPE_FILL.on = true;      // as the shadow runs it: today's fill (2026-12-12)
    // Max small per lineup: off (no type cap) vs 10 vs 1
    const real = typeCap; window.typeCap = t => t === "small" ? Infinity : real(t); const noCap = await fill(); window.typeCap = real;
    $("maxUseSmall").value = 1; const one = await fill(); const pick1 = buildDoc().pick, sig1 = fillSig(); fillSetText(); const sum1 = ($("fillSetSum").title || $("fillSetSum").textContent);
    $("maxUseSmall").value = 10; fillSetText(); const sum10 = ($("fillSetSum").title || $("fillSetSum").textContent);
    const smallUses = into => { const u = {}; sc.forEach(cid => (into[cid] || []).forEach(bi => { u[bi] = (u[bi] || 0) + 1; })); return Object.values(u); };
    // the previous Small fill: the small group's pick (no rules)
    SMALL_FILL.mode = "pick"; const prevPick = await fill(); SMALL_FILL.mode = "rules";
    // the small field's shape
    const F0 = { own: { a: 50, b: 30, c: 20 }, types: { flagship: [["x"]] }, small_src: { pool: [["a", "b"], ["a", "c"], ["b", "c"]], n: 3 } };
    const sjC = { name: "CBB $20K Slam Jam Special", size: 100, entry_fee: 222, max_per_user: 3 }, hfC = { name: "CBB $500 High Five", size: 237, entry_fee: 5, max_per_user: 1 };
    const sharp = smallField(F0, sjC), g110 = smallField(F0, hfC), again = smallField(F0, hfC), againS = smallField(F0, sjC);
    SMALL_FIELD.shape = "g110"; const oneT = [smallField(F0, sjC) === g110, smallGamma(sjC)];
    SMALL_FIELD.shape = "flag"; const prevF = smallField(F0, sjC); SMALL_FIELD.shape = "tiers";
    return { sc, passN, nKept: all.length, n: sc.map(cid => entriesN()[cid]), got: sc.map(cid => (def.into[cid] || []).length), det: JSON.stringify(def) === JSON.stringify(def2),
             failIn: sc.map(cid => (def.into[cid] || []).filter(fails).length), firstTop, msg: def.msg, rec, red, topup, afterTop, shortAfter,
             pick: { smallFill: pick.smallFill, small: pick.small, maxUseSmall: pick.maxUseSmall }, pick1: pick1.maxUseSmall, sigSame: sig10 === fillSig(), sig1Diff: sig1 !== sig10, sum1, sum10,
             offGot: sc.map(cid => (off.into[cid] || []).length), offFail: sc.map(cid => (off.into[cid] || []).filter(fails).length), offMsg: off.msg,
             offOrder: sc.map(cid => { const L = off.into[cid] || []; return L.length ? L[0] === all.filter(bi => !isTest(bi)).sort((a, b) => pj(b) - pj(a))[0] : null; }),
             capSame: JSON.stringify(noCap) === JSON.stringify(def), oneUses: smallUses(one.into), defUses: smallUses(def.into),
             prevFail: sc.map(cid => (prevPick.into[cid] || []).filter(fails).length), prevGot: sc.map(cid => (prevPick.into[cid] || []).length),
             shape: { def: g110 !== F0.types.flagship && Array.isArray(g110) && g110.length === 3 && Array.isArray(sharp) && sharp !== g110 && F0.types.small === g110 && F0.types.small_sharp === sharp,
                      cached: again === g110 && againS === sharp, one: oneT[0] && oneT[1] === 1.1, prev: prevF === F0.types.flagship } };
  });
  check("two small contests entered with payouts", r.sc.length === 2, JSON.stringify(r.sc));
  check("the small fill is deterministic", r.det);
  check("every lineup entered in a small contest passes the small-field rules", r.failIn.every(x => x === 0), JSON.stringify(r.failIn));
  check("projection order: each small contest's first pick is the highest-projected passing kept lineup", r.firstTop.every(Boolean), JSON.stringify(r.firstTop));
  check("the fill message names the small fill", /(Small|Sharp) \(small-field rules, projection order\)/.test(r.msg) && /the small-field rules, projection order, its own caps/.test(r.msg), r.msg.slice(-600));
  const shortI = r.got.map((g, i) => r.n[i] - g);
  check("a contest the rules leave short says short by N with the passing count (the Big Five, 12 seats)", shortI.some(x => x > 0) && /short by \d+: (only \d+ kept lineups? pass the small-field rules|\d+ kept lineups pass the small-field rules; the caps leave it short)/.test(r.msg),
        JSON.stringify({ n: r.n, got: r.got, pass: r.passN, kept: r.nKept }) + " " + r.msg.slice(r.msg.indexOf("small group"), r.msg.indexOf("small group") + 1500));
  check("RULE_REC records n, pass and got per small contest", r.sc.every((cid, i) => r.rec[cid] && r.rec[cid].n === r.n[i] && r.rec[cid].pass === r.passN), JSON.stringify(r.rec));
  check("the page shows the short line in red after the fill (and after Auto top-up)", r.shortAfter.some(x => x > 0) ? r.red.length >= 1 && r.red.every(t => /short by \d+: /.test(t)) : true, JSON.stringify([r.red, r.shortAfter]));
  check("Auto top-up adds no lineup failing the rules to a small contest", r.afterTop.every(x => x === 0), JSON.stringify([r.afterTop, r.topup]));
  check("the build records Small fill rules, the cutoff, the shape (gamma 1.10) and each small contest", r.pick.smallFill === "rules" && r.pick.small && r.pick.small.cut === "fee3" && r.pick.small.shape === "tiers" &&
        r.pick.small.gamma === 1.1 && r.pick.small.gamma_sharp === 1.2 && r.sc.every(cid => !r.pick.small.contests[cid] || r.pick.small.contests[cid].pass === r.passN), JSON.stringify(r.pick));
  check("shadow switch (no rules): the same fill without (a)-(d), in projection order over the whole kept pool", r.offGot.every((g, i) => g >= r.got[i]) && r.offOrder.every(x => x !== false) &&
        /(Small|Sharp) \(no rules, projection order\)/.test(r.offMsg), JSON.stringify([r.offGot, r.got, r.offOrder]));
  check("shadow switch: lets failing lineups in (the rules have work to do on this slate)", r.offFail.some(x => x > 0), JSON.stringify(r.offFail));
  check("Max small per lineup 10: the fill exactly as with no small cap", r.capSame);
  check("Max small per lineup 1: no lineup in more than one small contest (at 10 some lineup is in two)", r.oneUses.every(x => x <= 1) && r.defUses.some(x => x > 1), JSON.stringify([r.oneUses.filter(x => x > 1), r.defUses.filter(x => x > 1).length]));
  check("Max small per lineup: saved only when not 10, the fill line and the confirmation as the other type caps", r.pick.maxUseSmall === undefined && r.pick1 === 1 && r.sigSame && r.sig1Diff &&
        / · max 1 small/.test(r.sum1) && !/max \d+ small/.test(r.sum10), JSON.stringify([r.pick.maxUseSmall, r.pick1, r.sum1]));
  check("Small-group pick (previous) fills without the rules", r.prevGot.every(g => g > 0) && r.prevFail.some(x => x > 0), JSON.stringify([r.prevGot, r.prevFail]));
  check("the small field: small ^ 1.10 and small-sharp ^ 1.20 by default (each built once); One small tier ^ 1.10 (previous) puts the Slam Jam on the 1.10 field; the Pull Up Jumper's on 12-11's",
        r.shape.def && r.shape.cached && r.shape.one && r.shape.prev, JSON.stringify(r.shape));
  // rule (a)'s top-3 escape (2026-12-12, Jon via the hub; versions.csv fill-2026-12-12-rule-a-top3): made-up ownership on the slate's
  // $8K+ players (all under 25%), the top 3 by it escape (a) and the "8K<25" flag, the 4th doesn't; PREVIOUS (RULE_A_TOP.on false) none
  const ra = await pg.evaluate(() => {
    const big = rows.filter(r => r.status !== "Out" && +r.salary >= 8000).map(r => r.id);
    if (big.length < 4) return { n: big.length };
    const o = {}; big.forEach((id, i) => { o[id] = 20 - i; }); const of = id => o[id] != null ? o[id] : 30;
    const cheap = rows.filter(r => r.status !== "Out" && +r.salary < 8000).slice(0, 7).map(r => r.id);
    const L = id => [id].concat(cheap), a = id => ruleFails(FILL_RULES.small, L(id), of).indexOf("a") >= 0, fl = id => flagshipFlags(L(id), of).indexOf("8K<25") >= 0;
    const top = Object.keys(ruleATop(8000, of)).sort(), want = big.slice(0, 3).map(String).sort();
    const live = { top: JSON.stringify(top) === JSON.stringify(want), a: big.slice(0, 4).map(a), flag: big.slice(0, 4).map(fl), at25: ruleFails(FILL_RULES.small, L(big[5] || big[3]), id => id === (big[5] || big[3]) ? 25 : of(id)).indexOf("a") };
    RULE_A_TOP.on = false; const prev = { a: big.slice(0, 4).map(a), flag: big.slice(0, 4).map(fl) }; RULE_A_TOP.on = true;
    const gone = String(big[0]), rr = byId(gone), st = rr.status; rr.status = "Out"; const outTop = Object.keys(ruleATop(8000, of)).sort(); rr.status = st;
    return { n: big.length, live, prev, outShift: outTop.indexOf(gone) < 0 && outTop.indexOf(String(big[3])) >= 0, k: RULE_A_TOP.k, on: RULE_A_TOP.on };
  });
  check("rule (a) top 3 (K 3, on): the 3 most-owned $8K+ players under 25% pass (a) and carry no 8K<25 flag; the 4th fails both; 25% passes",
        ra.n >= 4 && ra.k === 3 && ra.on && ra.live.top && JSON.stringify(ra.live.a) === "[false,false,false,true]" && JSON.stringify(ra.live.flag) === "[false,false,false,true]" && ra.live.at25 < 0, JSON.stringify(ra));
  check("rule (a) PREVIOUS (RULE_A_TOP.on false): every $8K+ player under 25% fails (a) and is flagged", ra.n >= 4 && JSON.stringify(ra.prev.a) === "[true,true,true,true]" && JSON.stringify(ra.prev.flag) === "[true,true,true,true]", JSON.stringify(ra));
  check("rule (a) top 3: an Out player is not one of them (the next one moves up)", ra.outShift, JSON.stringify(ra));
  check("no page errors", !errors.length, errors.join(" | "));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
