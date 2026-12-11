// The NBA guard (2026-12-11): a seeded run of dk.html?sport=nba on a fixed NBA slate, written as one JSON, the NBA twin of
// tests/dk_cbb_guard.js. Every later NBA page change must leave it byte-identical, or change tests/nba_guard_expected.json
// on purpose, with the reason in the commit.
//   node tests/dk_nba_guard.js [root dir] > out.json        (compare: cmp out.json tests/nba_guard_expected.json)
//   node tests/dk_nba_guard.js --check [root dir]           (runs it and compares; exit 1 on any difference)
// The slate: tests/nba_guard_fixture/dk_nba_slate.json (DraftKings' public slate 158098, 4 games, 4 contests kept). The
// projections and ownership are MADE UP here (an "ETR" file from each player's DraftKings average x 1 +- 0.2 sin of his
// row; no paid number). The run, all of it seeded (Math.random, the clock, UTC): the NBA field (200 lineups from a
// 300-lineup pool), Autopilot v2 at small sizes, the cut (30 kept), the fill over 4 contests (And-One 10, Fadeaway 3,
// High Five 1, Four Point Play 3), the late-swap slot order and slot assignment, then Late swap on the filled entries at 03:10 UTC
// (DEN@GSW, MIN@SAC and UTA@LAL tipped at 03:00, HOU@LAC at 03:30; no live score: the started games simulated in full), 200 nights:
//   the field from the Four Point Play's contest standings (made up: the NBA field's lineups, 0 points) - the default;
//   GUARD_SWAP_FIELD=own: the field from projected ownership at each contest's size (no standings; its expected output is
//   tests/nba_guard_expected_own.json).
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const args = process.argv.slice(2), CHECK = args[0] === "--check";
const ROOT = path.resolve((CHECK ? args[1] : args[0]) || path.join(__dirname, "..")), FIX = path.join(__dirname, "nba_guard_fixture");
const EXPECTED = path.join(__dirname, process.env.GUARD_SWAP_FIELD === "own" ? "nba_guard_expected_own.json" : "nba_guard_expected.json");
const ENTRIES = [[/And-One/, 10], [/Fadeaway/, 3], [/High Five/, 1], [/Four Point Play/, 3]];

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "nbaguard-")), { viewport: { width: 1440, height: 1000 }, timezoneId: "UTC" });
  await ctx.addInitScript(() => { let a = 20261211; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; });
  const pg = await ctx.newPage(), errors = [];
  await pg.clock.setFixedTime(new Date("2026-12-10T22:00:00Z"));      // the slate's morning: before its 03:00Z start
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/raw\.githubusercontent|api\.github\.com|site\.api\.espn\.com|dk_cbb|cbb_news|gate\.json|own_watch|field_fit|lab\.json|bank_noise|nba_noise|noise\.json|triangulation|own_va/,
    r => r.fulfill({ status: 404, body: "" }));
  await pg.route(/dk_nba_latest/, r => r.fulfill({ path: path.join(FIX, "dk_nba_slate.json"), contentType: "application/json" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html") + "?sport=nba");
  await pg.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0 && document.querySelector("#players .row"), null, { timeout: 60000 });

  // the made-up ETR file, the NBA field built from it (smaller than the page's 1,000 / 3,000 so the guard is quick)
  const etrMsg = await pg.evaluate(() => {
    NBA_FIELD.n = 200; NBA_FIELD.pool = 300;
    const L = ["Player,DKName,Team,DKSlateID,FPTS,ProjOwn,Ceiling,Scenario"];
    rows.forEach((r, i) => { const fp = Math.max(0, Math.round(100 * (r.dk_avg || 0) * (1 + 0.2 * Math.sin(i))) / 100);
      L.push([r.name, r.name, r.team, r.id, fp.toFixed(2), (Math.min(60, fp * fp / 40) * (1 + 0.3 * Math.cos(i))).toFixed(1), (fp * 1.35).toFixed(2), "Default"].join(",")); });
    return etrIngest(L.join("\n") + "\n", "etr_guard.csv");
  });
  await pg.waitForFunction(() => { const F = fieldDoc.slates[String(slate.draft_group_id)]; return F && F.field && F.field.length; }, null, { timeout: 300000 });
  const cids = await pg.evaluate(E => {
    const set = (id, v) => { const i = document.querySelector('#entriesBox input[data-cid="' + id + '"]'); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); };
    return E.map(([re, v]) => { const c = slate.contests.find(c => new RegExp(re).test(c.name) && document.querySelector('#entriesBox input[data-cid="' + c.id + '"]')); if (c) set(c.id, v); return c ? String(c.id) : null; });
  }, ENTRIES.map(([re, v]) => [re.source, v]));
  await pg.click('#stepBar button[data-step="bank"]'); await pg.evaluate(() => { $("apBox").open = true; });
  await pg.evaluate(() => { AP2.small = { base: 40, bust: 12, shock: 12 }; AP2.big = { base: 40, bust: 12, shock: 12 }; });
  await pg.click("#apRun");
  await pg.waitForFunction(() => !apRun.on && /Autopilot: /.test($("apStatus").textContent), null, { timeout: 300000 });
  const out = await pg.evaluate(async () => {
    $("cutKeep").value = 30; $("cutNights").value = 300;
    const cutMsg = await cutAndVariants();      // 2026-12-11 (item 10): Re-sim & cut runs Variants of the top too
    const into = {}; const fillMsg = await pickPortfolios(into);
    const cx = ctx(), lines = BANK.lineups.map(L => L.ids), F = fieldDoc.slates[String(slate.draft_group_id)];
    return { dg: String(slate.draft_group_id), cbb: CBB_ONLY, entries: entriesN(), field: { n: F.field.length, pool: F.field_pool.length, first: F.field.slice(0, 5), check: nbaOwnCheck(F).text },
             bank: BANK.lineups.map(L => [L.ids, L.slots]), tags: BANK.tags, cut: CUT && CUT.keep, cutMsg: typeof cutMsg === "string" ? cutMsg : null,
             fill: into, fillMsg: typeof fillMsg === "string" ? fillMsg : null,
             late: lines.slice(0, 40).map(ids => DKSim.lateSlots(cx, ids)), assign: lines.slice(0, 40).map(ids => DKSim.assign ? DKSim.assign(cx, ids) : null),
             slots: DKSim.SLOTS };
  });
  out.etrMsg = etrMsg; out.cids = cids;
  // Late swap on the filled entries: a made-up entries file (8-digit made-up entry IDs) and the Four Point Play's standings
  out.swap = await pg.evaluate(async ([fieldMode, fpp, PF]) => {
    const by = {}; rows.forEach(r => { by[r.id] = r; });
    const cx = ctx(), pfIds = Object.keys(PF).filter(cid => (PF[cid] || []).length).sort();
    const cell = id => by[id].name + " (" + id + ")";
    const ent = ["Entry ID,Contest Name,Contest ID,Entry Fee," + DKSim.SLOTS.join(",") + ",,Instructions"];
    let k = 0; const mine = {};
    pfIds.forEach(cid => { const c = slate.contests.find(x => String(x.id) === cid); (PF[cid] || []).forEach(i => {
      const ids = DKSim.assign(cx, BANK.lineups[i].ids); const eid = String(90000001 + k++); mine[eid] = ids;
      ent.push([eid, '"' + c.name + '"', cid, "$" + c.entry_fee].concat(ids.map(cell)).join(",") + ","); }); });
    const F = fieldDoc.slates[String(slate.draft_group_id)], c4 = slate.contests.find(x => String(x.id) === fpp);
    const at = Date.parse("2026-12-11T03:10Z"), lu = ids => ids.map((id, j) => DKSim.SLOTS[j] + " " + (Date.parse(by[id].game_start) < at ? by[id].name : "LOCKED")).join(" ");   // the unstarted games' players hidden, as DraftKings shows them
    const st = ["Rank,EntryId,EntryName,TimeRemaining,Points,Lineup,,Player,Roster Position,%Drafted,FPTS"];
    const field = F.field.slice(0, (c4.size || 0) - 3).map(L => DKSim.assign(cx, L)).filter(Boolean);
    Object.keys(mine).filter(eid => ent.some(l => l.startsWith(eid + ",") && l.includes("," + fpp + ","))).forEach(eid => field.push(mine[eid]));
    field.forEach((ids, j) => { const eid = Object.keys(mine).find(e => mine[e] === ids); st.push([j + 1, eid || String(80000001 + j), (eid ? "guarduser" : "field" + (j % 97)) + " (1/1)", 384, 0, '"' + lu(ids) + '"'].join(",")); });
    const cnt = {}; field.forEach(ids => ids.forEach((id, j) => { const key = id + "|" + DKSim.SLOTS[j]; cnt[key] = (cnt[key] || 0) + 1; }));
    Object.keys(cnt).sort().forEach((key, j) => { const [id, sl] = key.split("|"); const s = st[j + 1] || ",,,,,"; st[j + 1] = s + ",," + by[id].name + "," + sl + "," + (100 * cnt[key] / field.length).toFixed(2) + "%,0"; });
    SWAP.ent = DKSwap.parseEntries(ent.join("\n") + "\n"); SWAP.entText = ent.join("\n") + "\n";
    SWAP.stand = [{ name: "contest-standings-" + fpp + ".csv", text: st.join("\n") + "\n" }];
    $("swapField").value = fieldMode; swapFieldUi();
    $("swapAt").value = "2026-12-11T03:10"; $("swapNights").value = 200; $("swapChalk").value = "auto"; $("swapOnly").value = "";
    const msg = await swapRun();
    return { field: fieldMode, b5: swapB5(), msg, entries: SWAP.ent.rows.length, standN: field.length,
             res: (SWAP.res || []).map(p => ({ id: p.entryId, cid: p.cid, chalk: p.chalk, ids: p.ids, cur: p.cur, steps: p.steps.map(x => [x.swap, x.score]), next: p.next, alt: p.alt ? p.alt.steps.map(x => x.swap) : null })) };
  }, [process.env.GUARD_SWAP_FIELD || "stand", cids[3], out.fill]);
  out.errors = errors;
  const text = JSON.stringify(out);
  await ctx.close();
  if (!CHECK) return process.stdout.write(text);
  const want = fs.existsSync(EXPECTED) ? fs.readFileSync(EXPECTED, "utf8") : null, same = want === text;
  console.log((same ? "PASS" : "FAIL") + " NBA guard byte-identical to tests/" + path.basename(EXPECTED) + " (" + text.length + " bytes" + (same ? ")" : ", expected " + (want ? want.length : "none") + ")"));
  console.log((errors.length ? "FAIL" : "PASS") + " no page errors" + (errors.length ? ": " + JSON.stringify(errors) : ""));
  process.exit(same && !errors.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
