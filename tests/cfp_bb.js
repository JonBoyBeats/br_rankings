// The CFP best-ball page's board (cfp.html + cfp_bb.js): the tier logic as plain functions, then the page in a
// headless browser at desktop and at a phone: one board (my tiers, then everyone not ranked), add, reorder, tiers
// (header rows, drag, move to tier, top of tier),
// filters, the VORP replacement boxes, export / import round trip with tiers, "Load hub tiers", saved in the
// browser, and the NFL playoff view left alone. Files are served from the checkout; nothing is fetched.
//
//   node tests/cfp_bb.js [screenshot dir]
const { chromium, devices } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const m = require("../cfp_bb.js");

const ROOT = path.join(__dirname, ".."), SHOTS = process.argv[2] || null, L = m.BB_LINE;
let fails = 0, passes = 0;
const ok = (c, t) => { c ? passes++ : (fails++, console.log("FAIL " + t)); };
const eq = (a, b, t) => ok(JSON.stringify(a) === JSON.stringify(b), t + " got " + JSON.stringify(a));

// ---- tier logic
eq(m.bbTidy(["a", L, L + "B", "b", L]), [L, "a", L + "B", "b", L], "tidy starts with a line, merges doubled lines (a name wins), keeps a last one");
eq(m.bbTidy([L + "A"]), [], "a list with no players is empty");
eq(m.bbTierAt([L, "a", L, "b", "c", L, "d"], 4), 2, "tier of an item");
eq(m.bbToTop([L, "a", L, "b", "c", "d"], 5), [L, "a", L, "d", "b", "c"], "top of tier");
eq(m.bbToTier([L, "a", L + "B", "b", "c", L, "d"], 6, 1), [L, "a", "d", L + "B", "b", "c", L], "to the bottom of tier 1");
eq(m.bbToTier([L, "a", "b"], 2, 2), [L, "a", L, "b"], "to a new tier");
eq(m.bbTierNames([L + "Tier 1A", "a", L, "b"]), ["Tier 1A", "Tier 2"], "tier names: its own, else the number");
eq(m.bbRename([L, "a"], 0, " My, top "), [L + "My  top", "a"], "rename keeps the name CSV-safe");
eq(m.bbLineAbove(["a", "b", "c"], 2), ["a", "b", L, "c"], "line above");
const P = [["a", "A1", 1], ["b", "B1", 2], ["c", "C1", 3], ["d", "D1", null]].map(([id, app, adp]) => ({ ud_id: id, app_id: app, first: id, last: id.toUpperCase(),
  name: id + " " + id.toUpperCase(), abbr: "X", adp, ud_points: 1, pos: "WR", grp: "WR/TE", team_name: "T", exp_total: 1, exp_r1: 1 }));
m.bbCompute(P, { QB: 1, RB: 1, "WR/TE": 1 });
const csv0 = m.bbExportCsv(P, [L + "Tier 1A", "c", L, "a"]);
eq(csv0.trim().split("\n").slice(1).map(l => l.split(",")).map(r => [r[0], r[6], r[11]]), [["C1", "1", "1"], ["A1", "2", "2"], ["B1", "", ""], ["D1", "", ""]],
  "export: flat order, rank in salary, tier in byeWeek, the rest by ADP");
eq(m.bbParseImport(csv0, P).items, [L + "Tier 1A", "c", L, "a"], "import restores the list, its tier lines and their names");
eq(m.bbParseImport("id\nB1\nA1\n", P).items, [L, "b", "a"], "an id-only file imports whole, untiered");
eq(m.bbFromTiers({ tiers: [{ name: "1", members: ["c C", "zz"] }, { name: "2", members: ["a A (X)"] }] }, P), { items: [L + "1", "c", L + "2", "a"], missing: ["zz"] }, "hub tiers file to a list");

// ---- my odds: the bracket model on the real file
{
  const T = require("../analysis/cfp.json").teams, sum = (r, c) => T.reduce((a, t) => a + r[t.seed][c], 0);
  eq(m.bbGames(T).map(g => g.key).join(" "), "8-9 1-8 1-9 5-12 4-5 4-12 7-10 2-7 2-10 6-11 3-6 3-11", "12 boxes: each quarter's first-round game and its two possible quarterfinals");
  const r0 = m.bbReach(T, m.bbFit(T, {}), {});
  ok(T.every(t => ["p_qf", "p_sf", "p_final", "p_champ", "exp_games"].every(c => Math.abs(r0[t.seed][c] - t[c]) < 0.002)), "untouched boxes give the market's numbers back");
  const my = { "1-8": 0.5, "1-9": 0.5, "8-9": 0.7 }, r1 = m.bbReach(T, m.bbFit(T, my), my);
  eq(["p_qf", "p_sf", "p_final", "p_champ"].map(c => +sum(r1, c).toFixed(6)), [8, 4, 2, 1], "my odds: each round still sums to its slots");
  ok(Math.abs(r1[1].p_sf - 0.5) < 1e-9 && Math.abs(r1[8].p_qf - 0.7) < 1e-9, "boxed games use my numbers as typed");
  ok(r1[1].p_final < T.find(t => t.seed === 1).p_final - 0.2 && Math.abs(r1[3].p_sf - T.find(t => t.seed === 3).p_sf) < 0.002, "Georgia marked down falls in later rounds; the other half's quarterfinals do not move");
  eq(m.bbTotal({ exp_mkt: 9, exp_r1: 10, per_game: 20 }, { p_qf: 0.5, p_sf: 0.25, p_final: 0.1 }), 27, "player Total = round-1 game + per game x later-round chances");
  eq(m.bbTotal({ exp_mkt: null, exp_r1: null, per_game: null }, r1[1]), null, "a player with no numbers stays blank");
}

// ---- the page
const HUB = { updated: "test", tiers: [{ name: "Tier 1A", members: ["Malachi Toney", "Arch Manning"] }, { name: "Tier 1B", members: ["DeSean Bishop", "Nobody Atall"] }] };
async function open(browser, opts, hub) {
  const ctx = await browser.newContext(Object.assign({ acceptDownloads: true }, opts));
  const pg = await ctx.newPage(), errs = [];
  pg.on("pageerror", e => errs.push(e.message));
  pg.on("dialog", d => d.type() === "prompt" ? d.accept("Studs") : d.accept());
  await ctx.route("**/*", r => {
    const u = new URL(r.request().url());
    if (u.hostname !== "site.test") return r.abort();
    if (u.pathname === "/analysis/cfp_tiers.json") return hub ? r.fulfill({ json: HUB }) : r.fulfill({ status: 404, body: "" });
    const f = path.join(ROOT, u.pathname);
    return fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: "" });
  });
  await pg.goto("http://site.test/cfp.html");
  await pg.waitForSelector("button[data-add]");
  return { ctx, pg, errs };
}
/** the list as text: player surnames and "|" for a tier line */
const shape = async pg => (await pg.locator("#board tr.pl, #board tr.tierhd:not(.fixed)").evaluateAll(els => els
  .map(e => e.classList.contains("tierhd") ? "|" : e.querySelector(".name").textContent.split(" ").pop()))).join(" ");
const add = (pg, n) => pg.locator("#board tr", { hasText: n }).locator("button[data-add]").click();
const shot = async (pg, name) => { if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, name) }); };

(async () => {
  const browser = await chromium.launch();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cfpbb-"));

  // ---------------- desktop
  let { ctx, pg, errs } = await open(browser, { viewport: { width: 1400, height: 1300 } }, true);
  ok(await pg.locator("#bbRanks, #bbTabs, #bbList").count() === 0 && await pg.locator("#board tr.poolhd").count() === 1, "one board: no side panel, no tabs, a Not ranked section");
  ok(await pg.locator("#bbTools #bbExport").count() === 1 && await pg.locator("#bbTools #bbImportBtn").count() === 1 && await pg.locator("#bbTools #bbClear").count() === 1 && await pg.locator("#bbTools #bbHub").count() === 1, "Export, Import, Clear and Load hub tiers are in the toolbar");
  const pool0 = await pg.locator("#board tr.un").count();
  for (const n of ["Malachi Toney", "DeSean Bishop", "Bear Bachmeier", "Arch Manning", "Ryan Wingo"]) await add(pg, n);
  eq(await shape(pg), "Toney Bishop Bachmeier Manning Wingo", "desktop: + adds to the bottom, in order");
  ok(await pg.locator("#board tr.un").count() === pool0 - 5 && await pg.locator("#board tr.un", { hasText: "Malachi Toney" }).count() === 0, "a ranked player leaves the Not ranked section");
  ok(await pg.evaluate(() => { const r = [...document.querySelectorAll("#board tr")]; return r.findIndex(e => e.classList.contains("poolhd")) > r.findIndex(e => e.classList.contains("pl")); }), "my tiers are above the Not ranked section");
  eq((await pg.locator("#board tr.pl >> nth=0 >> td").allInnerTexts()).length, (await pg.locator("#board tr.un >> nth=0 >> td").allInnerTexts()).length, "a ranked row has the same columns as a not-ranked row");
  ok(/bye/.test(await pg.locator("#board tr", { hasText: "Devon Dampier" }).locator("td.nm").innerText()) && await pg.locator("#board tr.pl", { hasText: "DeSean Bishop" }).locator(".note").count() === 1, "the bye tag and injury notes are kept");
  await pg.click("#board tr.pl >> nth=2");                                   // select Bachmeier
  ok(await pg.locator("#bbAct").isVisible() && (await pg.locator("#bbActName").innerText()) === "Bear Bachmeier", "selecting a player opens his action bar");
  await pg.click("#bbActLine");
  eq(await shape(pg), "Toney Bishop | Bachmeier Manning Wingo", "tier line above the selected player");
  ok((await pg.locator("#board tr.tierhd .tiertag").allInnerTexts()).join() === "TIER 1,TIER 2" || (await pg.locator("#board tr.tierhd .tiertag").allInnerTexts()).join() === "Tier 1,Tier 2", "tier labels");
  await pg.click("#board tr.pl >> nth=4");                                   // Wingo
  await pg.selectOption("#bbActTier", "1");
  eq(await shape(pg), "Toney Bishop Wingo | Bachmeier Manning", "move to tier 1 puts him at the bottom of it");
  await pg.click("#bbActTop");
  eq(await shape(pg), "Wingo Toney Bishop | Bachmeier Manning", "top of tier");
  await pg.selectOption("#bbActTier", "3");
  eq(await shape(pg), "Toney Bishop | Bachmeier Manning | Wingo", "move to a new tier");
  await pg.locator("#board tr.pl", { hasText: "Arch Manning" }).dragTo(pg.locator("#board tr.pl", { hasText: "DeSean Bishop" }));
  eq(await shape(pg), "Toney Manning Bishop | Bachmeier | Wingo", "drag a player across a tier line");
  await pg.locator("#board tr.tierhd:not(.fixed) >> nth=0").dragTo(pg.locator("#board tr.pl", { hasText: "Arch Manning" }));
  eq(await shape(pg), "Toney | Manning Bishop Bachmeier | Wingo", "drag a tier line");
  await pg.click("#board tr.tierhd:not(.fixed) >> nth=1 >> button[data-del]");
  eq(await shape(pg), "Toney | Manning Bishop Bachmeier Wingo", "delete a tier line");
  await pg.click("#board tr.pl >> nth=1 >> button[data-up]");
  eq(await shape(pg), "Toney Manning | Bishop Bachmeier Wingo", "the arrow carries a player over a line into the tier above");
  await pg.click("#board tr.pl >> nth=4 >> button[data-del]");
  eq(await shape(pg), "Toney Manning | Bishop Bachmeier", "remove a player");
  ok(await pg.locator("#board tr.un", { hasText: "Ryan Wingo" }).count() === 1 && await pg.locator("#board tr.un").count() === pool0 - 4, "a removed player goes back to Not ranked");
  await pg.click('button[data-pos="QB"]');
  eq(await shape(pg), "Manning | Bachmeier", "a position filter shows only those players inside my tiers");
  ok(await pg.locator("#board tr.pl[draggable]").count() === 0 && await pg.locator("#board tr.pl button[data-up]:not(:disabled)").count() === 0 && /clear it to reorder/.test(await pg.locator("#board tr.poolhd").innerText()), "with a filter on, the order is locked and the board says so");
  eq((await pg.locator("#board tr.pl td.rk").allInnerTexts()).join(), "2,4", "filtered rows keep their real rank");
  await pg.click('button[data-pos="ALL"]');
  eq(await shape(pg), "Toney Manning | Bishop Bachmeier", "clearing the filter shows the whole board again");

  // the column headings stay in view (desktop: stuck to the top of the page)
  await pg.locator("#board tr.un >> nth=30").scrollIntoViewIfNeeded(); await pg.evaluate(() => scrollBy(0, 300));
  ok(await pg.evaluate(() => { const h = document.querySelector("#board th[data-sort=exp_total]").getBoundingClientRect(), b = document.getElementById("board").getBoundingClientRect();
    return b.top < -200 && Math.abs(h.top) <= 1; }), "desktop: the column header sticks to the top of the page while the board scrolls");
  await pg.evaluate(() => scrollTo(0, 0));

  // filters, search, replacement boxes
  await pg.click('button[data-scope="BYE"]');
  ok((await pg.locator("#board td.nm").allInnerTexts()).every(t => /bye/.test(t)), "Bye filter");
  await pg.click('button[data-scope="ALL"]');
  ok(await pg.locator('button[data-pos="TE"]').isHidden() && (await pg.locator('button[data-pos="WR"]').innerText()) === "WR/TE", "one WR/TE button");
  await pg.click('button[data-pos="WR"]');
  const wt = await pg.locator("#board td.nm .team").allInnerTexts();
  ok(wt.length > 20 && wt.every(t => /^WR\/TE/.test(t)), "WR/TE filter shows the group together");
  await pg.click('button[data-pos="ALL"]');
  await pg.selectOption("#bbTeam", "TENN");
  ok((await pg.locator("#board td.nm").allInnerTexts()).every(t => /TENN/.test(t)), "team filter");
  await pg.selectOption("#bbTeam", "");
  await pg.fill("#bbSearch", "faizon");
  ok(await pg.locator("#board tr", { hasText: "Faizon Brandon" }).count() === 1, "search reaches a player left out of the pool");
  await pg.fill("#bbSearch", "");
  const vorp = () => pg.locator("#board tr", { hasText: "Darian Mensah" }).locator("td").nth(9).innerText();
  const v0 = +(await vorp());
  await pg.fill("#bbRepl0", "11");
  ok(+(await vorp()) > v0, "a deeper QB replacement rank raises a QB's VORP");
  await pg.click("#bbReplReset");
  ok(+(await vorp()) === v0, "Reset restores the default replacement ranks");

  // my odds
  const total = n => pg.locator("#board tr", { hasText: n }).locator("td").nth(8).innerText().then(Number);
  const uga = () => pg.locator("#teams tr", { hasText: "Georgia" }).locator("td").nth(3).innerText();
  const [tGa, tMia, sf0] = [await total("Gunner Stockton"), await total("Malachi Toney"), await uga()];
  ok(await pg.locator("#bbOdds").isHidden() && await pg.locator('#bbOddsSeg button[data-odds="mkt"]').getAttribute("aria-pressed") === "true", "Market is the default; no boxes show");
  await pg.click('#bbOddsSeg button[data-odds="my"]');
  ok(await pg.locator("#bbOdds input[data-game]").count() === 12, "My odds shows 12 boxes");
  ok(await pg.inputValue('#bbOdds input[data-game="1-8"]') === await pg.getAttribute('#bbOdds input[data-game="1-8"]', "data-mkt") && await pg.locator("#teams .mkt").count() === 0, "boxes start at the market; nothing differs yet");
  ok(await total("Gunner Stockton") === tGa, "untouched my odds leave a Total where it was");
  for (const g of ["1-8", "1-9"]) { await pg.fill(`#bbOdds input[data-game="${g}"]`, "50"); await pg.locator(`#bbOdds input[data-game="${g}"]`).blur(); }
  ok(/^50%\s*82%$/.test((await uga()).trim()), "teams table: my number with the market's beside it, got " + await uga());
  ok(await total("Gunner Stockton") < tGa - 3 && Math.abs(await total("Malachi Toney") - tMia) <= 0.2, "a Georgia player's Total falls; a Miami player's does not move");
  ok(/2 changed/.test(await pg.locator("#bbOdds .oddshead").innerText()) && await pg.locator("#bbOdds label.chg").count() === 2, "changed boxes are counted and marked");
  await shot(pg, "cfp_odds_desktop.png");
  await pg.reload(); await pg.waitForSelector("button[data-add]");
  ok(await pg.inputValue('#bbOdds input[data-game="1-8"]') === "50" && await total("Gunner Stockton") < tGa - 3, "my odds survive a reload");
  await pg.click('#bbOddsSeg button[data-odds="mkt"]');
  ok(await total("Gunner Stockton") === tGa && (await uga()) === sf0 && await pg.locator("#bbOdds").isHidden(), "Market puts every number back");
  await pg.click('#bbOddsSeg button[data-odds="my"]');
  await pg.click("#bbOddsReset");
  ok(await pg.inputValue('#bbOdds input[data-game="1-8"]') !== "50" && await pg.locator("#teams .mkt").count() === 0, "Reset to market clears my boxes");
  await pg.click('#bbOddsSeg button[data-odds="mkt"]');

  // export / import with tiers, saved in the browser
  const [dl] = await Promise.all([pg.waitForEvent("download"), pg.click("#bbExport")]);
  const file = path.join(tmp, "export.csv"); await dl.saveAs(file);
  const rows = fs.readFileSync(file, "utf8").trim().split("\n").map(l => l.split(","));
  const slate = JSON.parse(fs.readFileSync(path.join(ROOT, "analysis/cfp.json"), "utf8")).players.length;
  eq(rows[0], m.BB_UPLOAD_COLS, "export header is the cfb/uploads header");
  ok(rows.length - 1 === slate && new Set(rows.slice(1).map(r => r[0])).size === slate, "export has every player on the slate once");
  eq(rows.slice(1, 5).map(r => [r[3], r[6], r[11]]), [["Toney", "1", "1"], ["Manning", "2", "1"], ["Bishop", "3", "2"], ["Bachmeier", "4", "2"]], "my list first, flat, with rank and tier");
  const adps = rows.slice(5).map(r => r[4]).filter(x => x !== "").map(Number);
  ok(adps.every((x, i) => i === 0 || x >= adps[i - 1]) && rows.slice(5).every(r => r[6] === "" && r[11] === ""), "the rest follow in ADP order, unmarked");
  ok(rows.slice(1).some(r => r[8] === "TE"), "export keeps the real position (TE)");
  await pg.click("#bbClear");
  eq(await shape(pg), "", "clear");
  await pg.setInputFiles("#bbImport", file);
  await pg.waitForSelector("#board tr.pl");
  eq(await shape(pg), "Toney Manning | Bishop Bachmeier", "import restores my list and its tiers, not all " + slate);
  await pg.reload(); await pg.waitForSelector("#board tr.pl");
  eq(await shape(pg), "Toney Manning | Bishop Bachmeier", "list and tiers survive a reload");

  // hub tiers
  ok(await pg.locator("#bbHub").isVisible(), "Load hub tiers shows when the tiers file is there");
  await pg.click("#bbHub");                                                    // confirm is accepted by the dialog handler
  eq(await shape(pg), "Toney Manning | Bishop", "hub tiers replace the list after a confirm");
  ok(/not found: Nobody Atall/.test(await pg.locator("#bbMsg").innerText()), "a hub name that is not on the slate is reported");
  const labels = async () => (await pg.locator("#board tr.tierhd .tiertag").allTextContents()).join();
  eq(await labels(), "Tier 1A,Tier 1B", "hub tier names show on the lines");
  await pg.click("#board tr.tierhd.fixed button[data-ren]");
  eq(await labels(), "Studs,Tier 1B", "rename a tier line");
  await pg.click("#board tr.pl >> nth=0 >> td.nm");
  eq((await pg.locator("#bbActTier option").allTextContents()).join(), "Studs,Tier 1B,New tier", "names in the move-to-tier picker");
  await pg.reload(); await pg.waitForSelector("#board tr.pl");
  eq(await labels(), "Studs,Tier 1B", "names survive a reload");
  await shot(pg, "cfp_tiers_desktop.png");
  ok(errs.length === 0, "desktop: no page errors " + JSON.stringify(errs));
  await ctx.close();

  // a dismissed confirm leaves the list alone; no tiers file = no button
  ({ ctx, pg, errs } = await open(browser, { viewport: { width: 1400, height: 900 } }, true));
  await add(pg, "Bear Bachmeier");
  pg.removeAllListeners("dialog"); pg.on("dialog", d => d.dismiss());
  await pg.click("#bbHub");
  eq(await shape(pg), "Bachmeier", "declining the confirm keeps my ranks");
  await ctx.close();
  ({ ctx, pg } = await open(browser, { viewport: { width: 1400, height: 900 } }, false));
  ok(await pg.locator("#bbHub").isHidden(), "no hub tiers file: no button");
  await ctx.close();

  // ---------------- phone
  ({ ctx, pg, errs } = await open(browser, devices["iPhone 13"], false));
  ok(await pg.locator("#board").isVisible() && await pg.locator("#bbTabs").count() === 0, "phone: one board, no tabs");
  for (const n of ["Malachi Toney", "DeSean Bishop", "Bear Bachmeier", "Arch Manning"]) { await pg.locator("#board tr", { hasText: n }).locator("button[data-add]").tap(); }
  ok((await pg.locator("#bbCount").innerText()) === "4", "phone: the toolbar counts what was added");
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "phone: the board does not widen the page");
  ok(await pg.evaluate(() => { const b = document.getElementById("board"); b.scrollIntoView(); b.scrollTop = 600; b.scrollLeft = 150;
    const br = b.getBoundingClientRect(), h = document.querySelector("#board th[data-sort=field_rank]").getBoundingClientRect(), row = [...document.querySelectorAll("#board tr.un")].find(r => r.getBoundingClientRect().top > br.top + 60);
    const c = row.children[4].getBoundingClientRect();
    return b.scrollTop === 600 && b.scrollLeft === 150 && Math.abs(h.top - br.top) <= 2 && Math.abs(h.right - c.right) <= 1; }), "phone: the header sticks to the top of the board's box and stays lined up with its columns when scrolled sideways");
  await shot(pg, "cfp_sticky_phone.png");
  await pg.evaluate(() => { const b = document.getElementById("board"); b.scrollTop = 0; b.scrollLeft = 0; scrollTo(0, 0); });
  await shot(pg, "cfp_tiers_phone_pool.png");
  await pg.locator('#bbOddsSeg button[data-odds="my"]').tap();
  await pg.fill('#bbOdds input[data-game="4-5"]', "60"); await pg.locator('#bbOdds input[data-game="4-5"]').blur();
  ok(await pg.locator("#bbOdds label.chg").count() === 1 && await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "phone: my odds boxes work and do not widen the page");
  await pg.locator("#bbOdds").scrollIntoViewIfNeeded(); await shot(pg, "cfp_odds_phone.png");
  await pg.locator('#bbOddsSeg button[data-odds="mkt"]').tap();
  await pg.locator("#board tr.pl >> nth=2 >> td.nm").tap();                    // Bachmeier
  const box = async sel => pg.locator(sel).boundingBox();
  for (const sel of ["#bbActUp", "#bbActDown", "#bbActTop", "#bbActLine", "#bbActDel"]) { const b = await box(sel); ok(b && b.height >= 44 && b.width >= 80, "phone: " + sel + " is a big button (" + (b && Math.round(b.width) + "x" + Math.round(b.height)) + ")"); }
  await pg.locator("#bbActLine").tap();
  await pg.locator("#bbActUp").tap();
  eq(await shape(pg), "Toney Bishop Bachmeier | Manning", "phone: line above, then Up carries him over it");
  await pg.locator("#bbActUp").tap();
  await pg.locator("#bbActDown").tap(); await pg.locator("#bbActDown").tap();
  eq(await shape(pg), "Toney Bishop | Bachmeier Manning", "phone: Down carries him back under the line");
  await pg.selectOption("#bbActTier", "1");
  await pg.locator("#bbActTop").tap();
  eq(await shape(pg), "Bachmeier Toney Bishop | Manning", "phone: move to tier 1, then top of tier");
  await pg.locator("#board tr.tierhd:not(.fixed) >> button[data-up]").tap();
  eq(await shape(pg), "Bachmeier Toney | Bishop Manning", "phone: a line's arrow moves the line");
  const inView = await pg.locator("#bbAct").evaluate(e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1; });
  ok(inView, "phone: the action bar stays on screen");
  ok(await pg.evaluate(() => { const b = document.getElementById("board"); b.scrollIntoView(); return b.getBoundingClientRect().bottom <= document.getElementById("bbAct").getBoundingClientRect().top + 1; }), "phone: with the bar open the board's box ends above it");
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "phone: the page does not scroll sideways with the bar open");
  await shot(pg, "cfp_tiers_phone_ranks.png");
  await pg.locator("#bbActDel").tap();
  eq(await shape(pg), "Toney | Bishop Manning", "phone: remove");
  ok(await pg.locator("#bbAct").isHidden(), "phone: the bar closes when its player is gone");
  ok(errs.length === 0, "phone: no page errors " + JSON.stringify(errs));
  await ctx.close();

  // ---------------- the NFL playoff view is as it was
  ({ ctx, pg, errs } = await open(browser, { viewport: { width: 1100, height: 900 } }, false).catch(() => ({})));
  if (pg) await ctx.close();
  ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  pg = await ctx.newPage(); errs = [];
  pg.on("pageerror", e => errs.push(e.message));
  await ctx.route("**/*", r => { const u = new URL(r.request().url()), f = path.join(ROOT, u.pathname); return u.hostname === "site.test" && fs.existsSync(f) ? r.fulfill({ path: f }) : r.abort(); });
  await pg.goto("http://site.test/cfp.html?league=nfl"); await pg.waitForSelector("#board .row");
  ok(await pg.locator("#bbTools").isHidden() && await pg.locator("#bbRanks").isHidden() && await pg.locator("#bbTabs").isHidden(), "NFL view: no builder");
  ok(await pg.locator('button[data-pos="TE"]').isVisible() && (await pg.locator('button[data-pos="WR"]').innerText()) === "WR", "NFL view: separate WR and TE");
  ok(errs.length === 0, "NFL view: no page errors " + JSON.stringify(errs));
  await browser.close();
  console.log(`${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();
