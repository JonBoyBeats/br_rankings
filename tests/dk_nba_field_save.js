// The NBA field saved to the private repo, and NBA's own_model (2026-12-10, the hub: record only; NBA mode only).
// dk.html?sport=nba on the NBA fixture slate (tests/nba_swap_fixture, public ESPN players) with a MADE-UP ETR file (every
// number invented here), the GitHub API mocked (no network). Checks: own_model before and after ETR's file (settings and
// counts only, no per-player number); with no token the field isn't sent anywhere; with tokens, a build write sends the
// field to the private repo at data/dk/nba/field/<day>_<group>.json (ETR's Own as applied, pool, the P+D field per type,
// settings, field_own), never to the sync repo; the NBA build doc carries field_own and the board's "own" as CBB's does
// (2026-12-11, the owner: NBA builds save like CBB; the hub's option 3 of 2026-12-10, which took them out, undone); the same
// field isn't sent twice; the picks' inputs untouched by the save; and in CBB mode the build doc is unchanged (board own
// kept: our ownership there).
//   node tests/dk_nba_field_save.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "nba_swap_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const TOKEN = "github_pat_TESTTOKEN_nbafield", PRIV = "JonBoyBeats/battle-royale-research", SYNC = "me/dk-sync";
const blob = t => { const b = Buffer.from(t, "utf8"); return crypto.createHash("sha1").update(Buffer.concat([Buffer.from("blob " + b.length + "\0"), b])).digest("hex"); };

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "nbafield-")), { viewport: { width: 1440, height: 1000 } });
  const pg = await ctx.newPage(), errors = [];
  await pg.clock.setFixedTime(new Date("2026-12-06T18:00:00Z"));
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/raw\.githubusercontent|dk_cbb|cbb_news|gate\.json|own_watch|field_fit|lab\.json|bank_noise|nba_noise|noise\.json|triangulation|own_va|espn/, r => r.fulfill({ status: 404, body: "" }));
  await pg.route(/dk_nba_latest/, r => r.fulfill({ path: path.join(FIX, "dk_nba_slate.json"), contentType: "application/json" }));
  const store = {}, puts = [];
  await pg.route(/api\.github\.com/, async r => {
    const u = new URL(r.request().url()), m = r.request().method(), auth = r.request().headers()["authorization"] || "";
    const repo = u.pathname.startsWith("/repos/" + PRIV) ? PRIV : u.pathname.startsWith("/repos/" + SYNC) ? SYNC : null;
    if (!repo) return r.fulfill({ status: 404, body: "{}" });
    if (auth !== "Bearer " + TOKEN) return r.fulfill({ status: 401, body: "{}" });
    const rest = u.pathname.slice(("/repos/" + repo).length);
    if (rest === "") return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ full_name: repo, private: repo === PRIV }) });
    const p = repo + ":" + decodeURIComponent(rest.replace(/^\/contents\//, ""));
    if (m === "GET") return store[p] != null ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sha: blob(store[p]), content: Buffer.from(store[p]).toString("base64") }) }) : r.fulfill({ status: 404, body: "{}" });
    if (m === "PUT") { const j = JSON.parse(r.request().postData()), t = Buffer.from(j.content, "base64").toString("utf8"); puts.push({ p, t }); store[p] = t;
      return r.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ content: { sha: blob(t) } }) }); }
    return r.fulfill({ status: 405, body: "{}" });
  });
  await pg.goto("file://" + path.join(ROOT, "dk.html") + "?sport=nba");
  await pg.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0, null, { timeout: 30000 });

  // a one-lineup bank, so buildDoc has something to write; before ETR's file
  const before = await pg.evaluate(() => {
    var ids = rows.slice(0, 8).map(r => r.id);
    BANK = { lineups: [{ ids: ids, slots: ids }], tags: [[]], tagRules: {}, groups: {} };
    return { cbb: CBB_ONLY, om: buildDoc().own_model, saved: nbaFieldSave() };
  });
  check("NBA mode", before.cbb === false);
  check("own_model before ETR's file: none, said why (not CBB's 'no Gajewski file')", before.om.model === "none" && /no ETR file/.test(before.om.why) && before.om.etr_players === 0, JSON.stringify(before.om));
  check("no field yet: nothing to save", before.saved === false && puts.length === 0);

  // a made-up ETR file on the fixture players (smaller field sizes so the test is quick), the field built
  await pg.evaluate(() => {
    NBA_FIELD.n = 200; NBA_FIELD.pool = 300;
    // the fixture's players all carry PG/G/UTIL (it was made for live points): spread them over the five positions
    var RP = ["PG/G/UTIL", "SG/G/UTIL", "SF/F/UTIL", "PF/F/UTIL", "C/UTIL"];
    Object.keys(slate.players).forEach((id, i) => { slate.players[id].roster = RP[i % 5]; });
    var lines = ["Player,DKName,Team,DKSlateID,FPTS,ProjOwn,Ceiling,Scenario"];
    rows.forEach((r, i) => lines.push([r.name, r.name, r.team, r.id, (10 + (i * 7) % 40).toFixed(1), ((i * 13) % 50).toFixed(1), (20 + (i * 7) % 40).toFixed(1), "Default"].join(",")));
    window.__etr = lines.join("\n") + "\n";
    etrIngest(window.__etr, "etr_test.csv");
  });
  await pg.waitForFunction(() => { var F = fieldDoc.slates[String(slate.draft_group_id)]; return F && F.field && F.field.length; }, null, { timeout: 120000 });
  const pickBefore = await pg.evaluate(() => JSON.stringify([BANK.lineups.map(L => L.ids), PF, CUT]));

  // no token anywhere: the field is not sent (the ETR file's own banking says so too)
  const noTok = await pg.evaluate(async () => { localStorage.removeItem("dkcbb:srcbank"); localStorage.removeItem("dkcbb:sync"); NBA_FIELD_SAVED = {};
    nbaFieldSave(); await new Promise(r => setTimeout(r, 500)); return { line: $("srcBankLine").textContent, ok: await buildWrite(true) }; });
  check("no token: the field isn't sent, the line says not banked, the build write refused", puts.length === 0 && /not banked: no token/.test(noTok.line) && noTok.ok === false, JSON.stringify([noTok, puts.map(x => x.p)]));

  // tokens set (sync and private): a build write sends the build to the sync repo and the field to the private repo
  const om = await pg.evaluate(async t => {
    localStorage.setItem("dkcbb:sync", JSON.stringify({ repo: "me/dk-sync", token: t })); NBA_FIELD_SAVED = {};
    AUTOSAVE.changedAt = Date.now(); var ok = await buildWrite(true);
    for (var i = 0; i < 50 && !/NBA field: (banked|already)/.test($("srcBankLine").textContent); i++) await new Promise(r => setTimeout(r, 100));
    return { ok: ok, om: buildDoc().own_model, line: $("srcBankLine").textContent, day: slate.day, dg: String(slate.draft_group_id) };
  }, TOKEN);
  const fp = PRIV + ":data/dk/nba/field/" + om.day + "_" + om.dg + ".json", fput = puts.find(x => x.p === fp);
  const bput = puts.find(x => x.p === SYNC + ":builds/dk_bank_" + om.day + "_" + om.dg + ".json");
  check("the build went to the sync repo as before", om.ok === true && !!bput, JSON.stringify(puts.map(x => x.p)));
  check("the field went to the private repo, data/dk/nba/field/<day>_<group>.json", !!fput && /NBA field: banked to private repo/.test(om.line), JSON.stringify([puts.map(x => x.p), om.line]));
  const F = fput ? JSON.parse(fput.t) : {};
  check("the saved field: kind, group, ETR's time, Own as applied, pool, P+D per type (main, flagship), settings, noise",
        F.kind === "nba-field" && F.draft_group === om.dg && !!F.etr_at && Object.keys(F.own || {}).length > 0 && F.field_pool.length > 0 &&
        F.types.main.length === 200 && F.types.flagship.length === 200 && F.field.length === 200 && F.pd.main.r === 0.10 && F.size.pool === 300 && !!F.noise && F.z.length === 100,
        JSON.stringify(Object.keys(F)));
  check("nothing of the field in the sync repo (public): no file there but the build, the build carries no field lineups",
        puts.filter(x => x.p.startsWith(SYNC)).every(x => x === bput || !/field/.test(x.p)) && !!bput && !/"field_pool"|"types"/.test(bput.t), JSON.stringify(puts.map(x => x.p)));
  check("own_model after ETR's file: ETR+PD, the P+D settings, the field's size, noise; no per-player number",
        om.om.model === "ETR+PD" && om.om.field === "pd" && om.om.etr_players > 0 && om.om.pd.flagship.q === 0.06 && om.om.size.n === 200 && !!om.om.noise &&
        Object.values(om.om).every(v => typeof v !== "object" || v === null || Object.keys(v).length < 10), JSON.stringify(om.om));
  check("the build file's own_model is the same", !!bput && JSON.parse(bput.t).own_model.model === "ETR+PD");

  const pickAfter = await pg.evaluate(() => JSON.stringify([BANK.lineups.map(L => L.ids), PF, CUT]));
  check("the bank, portfolios and cut unchanged by the save", pickAfter === pickBefore);
  // 2026-12-11 (option 3 undone): an NBA build written to the sync repo carries field_own and the board's "own", as CBB's
  const strip = await pg.evaluate(async () => {
    CUT = { keep: [0], rounds: [], settings: {}, board: { rows: [{ idea: "a", kept: 1, roi: 0.5, own: 140.2, cores: 1 }], values: [0.3] } };
    var d = buildDoc(), raw = JSON.stringify(d);
    return { nba: d.nba, ib: d.idea_board.rows[0], cs: d.cut_state.board.rows[0], keep: d.cut_state.keep, vals: d.cut_state.board.values,
             cutOwn: CUT.board.rows[0].own, same: d.cut_state === CUT && d.idea_board === CUT.board, fo: nbaFieldOwn(fieldOf()) };
  });
  check("NBA build doc: the nba block with field_own (each player's share of the field, as the private file's), size, noise, ETR time",
        !!strip.nba && JSON.stringify(strip.nba.field_own) === JSON.stringify(strip.fo) && Object.keys(strip.nba.field_own).length > 0 && strip.nba.field_n === 200 && !!strip.nba.etr_at, JSON.stringify(strip.nba).slice(0, 300));
  check("NBA build doc: the board's own in cut_state.board.rows and idea_board.rows (the CUT objects themselves, as CBB's)",
        strip.ib.own === 140.2 && strip.cs.own === 140.2 && strip.same && strip.cs.roi === 0.5 && strip.keep[0] === 0 && strip.vals[0] === 0.3, JSON.stringify(strip));
  check("the page keeps the board's own in memory (the Ideas table)", strip.cutOwn === 140.2);
  check("the private field file carries field_own too", F.field_own && Object.keys(F.field_own).length > 0 &&
        Math.abs(Object.values(F.field_own).reduce((a, b) => a + b, 0) - 800) < 5, JSON.stringify(F.field_own).slice(0, 200));

  // the same field again: not sent again
  const n0 = puts.filter(x => x.p.startsWith(PRIV)).length;
  await pg.evaluate(async () => { nbaFieldSave(); await new Promise(r => setTimeout(r, 500)); });
  check("the same field again: not sent", puts.filter(x => x.p.startsWith(PRIV)).length === n0);
  check("no page errors", errors.length === 0, JSON.stringify(errors));

  // CBB mode: the build doc unchanged, the board's own still in it (our ownership there)
  const cb = await ctx.newPage(), cerr = []; cb.on("pageerror", e => cerr.push(e.message));
  const CF = path.join(__dirname, "dk_fixture");
  await cb.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await cb.route(re, r => r.fulfill({ path: path.join(CF, f), contentType: "application/json" }));
  await cb.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
  await cb.goto("file://" + path.join(ROOT, "dk.html"));
  await cb.waitForSelector(".row");
  const c = await cb.evaluate(() => {
    var ids = rows.filter(r => r.status !== "Out").slice(0, 8).map(r => r.id);
    BANK = { lineups: [{ ids: ids, slots: ids }], tags: [[]], tagRules: {}, groups: {} };
    CUT = { keep: [0], rounds: [], settings: {}, board: { rows: [{ idea: "a", kept: 1, own: 140.2 }], values: [0.3] } };
    var d = buildDoc();
    return { cbb: CBB_ONLY, nba: "nba" in d, ib: d.idea_board.rows[0].own, cs: d.cut_state.board.rows[0].own, same: d.cut_state === CUT && d.idea_board === CUT.board,
             om: d.own_model, saved: nbaFieldSave() };
  });
  check("CBB build doc: unchanged, the board's own in cut_state and idea_board (the CUT objects themselves), no nba block, VA own_model, no field save",
        c.cbb === true && !c.nba && c.ib === 140.2 && c.cs === 140.2 && c.same && c.om.model !== "ETR+PD" && c.saved === false && !cerr.length, JSON.stringify([c, cerr]));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
