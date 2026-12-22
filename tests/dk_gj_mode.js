// Gajewski mode, the minutes sheet on the board and late swap's 10% (2026-12-23, Jon; versions.csv proj-2026-12-23-gajewski,
// sheet-2026-12-23-board, swap-2026-12-23-scale) on the page fixture, with the start date moved back, the slate made unstarted
// and made-up Gajewski / RotoWire files (each player's fp_dk x 1 +- 0.25 sin / cos of his row: no paid data).
//   node tests/dk_gj_mode.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 1200))); }
(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "gjmode-")), { viewport: { width: 1440, height: 1000 } });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|bank_noise|triangulation|own_va|contest_library/, r => r.fulfill({ status: 404, body: "" }));
  // the sync repo: only the sheet is there (when the test has put one)
  let sheet = null; const gets = [];
  await pg.route(/api\.github\.com/, r => {
    const q = r.request(), u = q.url();
    if (q.method() !== "GET") return r.fulfill({ contentType: "application/json", body: JSON.stringify({ content: { sha: "s" } }) });
    if (/\/contents\/cbb\/\d+\/sheet\.json/.test(u)) { gets.push(u);
      if (sheet) return r.fulfill({ contentType: "application/json", body: JSON.stringify({ sha: "sh", content: Buffer.from(JSON.stringify(sheet), "utf8").toString("base64") }) }); }
    return r.fulfill({ status: 404, body: "{}" });
  });
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");

  // ---- the page as it was: the fixture slate is before the start date ----
  const base = await pg.evaluate(() => {
    const off = { box: $("projSrcBox").hidden, on: gjModeOn(), hold: gjHold(), scale: swapScale() };
    SRC_RULES.from = "2026-11-01";                     // the 12-15 source rules on, as on a live slate
    const fut = new Date(Date.now() + 6 * 36e5).toISOString(); slate.locked = false; slate.start = fut; rows.forEach(r => { r.game_start = fut; });   // before lock
    // made-up files: one player unlisted, one at 0 minutes, one under 6; a Questionable player listed
    const live = rows.filter(r => r.fp_dk != null && r.status !== "Out" && (r.min || 0) >= 15).sort((a, b) => b.fp_dk - a.fp_dk);
    const pick = { unl: live[5].id, zero: live[9].id, low: live[12].id, core: live[0].id, fade: live[1].id, bump: live[2].id, mine: live[3].id, over: live[4].id, late: live[6].id };
    const q = rows.find(r => r.status === "Questionable" && r.fp_dk > 0); pick.q = q ? q.id : null;
    window.__gjRows = rows.filter(r => r.fp_dk != null && r.id !== pick.unl).map((r, i) => [r, i, r.id === pick.zero ? 0 : r.id === pick.low ? 4 : r.min == null ? 20 : Math.max(8, Math.round(r.min))]);
    window.__gjFp = {}; window.__gjMin = {};
    window.__gjRows.forEach(([r, i, m]) => { window.__gjFp[r.id] = Math.max(0, Math.round(100 * r.fp_dk * (1 + 0.25 * Math.sin(i))) / 100); window.__gjMin[r.id] = m; });
    const hd = "Player\tTeam\tSalary\tTTL Min\tFPTs", at = "2026-12-23T00:00:00Z";
    const T = f => [hd].concat(window.__gjRows.map(([r, i, m]) => [r.name, r.team, r.salary, m, Math.max(0, Math.round(100 * r.fp_dk * (1 + 0.25 * f(i))) / 100)].join("\t"))).join("\n");
    window.__files = [{ name: "gajewski.tsv", text: T(Math.sin), at }, { name: "rotowire.tsv", text: T(Math.cos), at }];
    localStorage.setItem(blendKey(), JSON.stringify(window.__files)); blendLoad(); renderPlayers();
    window.__pick = pick;
    const snap = () => rows.map(r => [r.id, Math.round(1e6 * proj(r)), r.deepOut ? 1 : 0, Math.round(1e6 * apMin(r))]);
    window.__snap = snap; window.__before = JSON.stringify(snap());
    return { off, pick, matched: BLEND.sources.map(x => [x.source, x.matched, x.rows]), rules: BLEND.rules, cols: minSrcCols().map(c => c[0]).join() };
  });
  check("before the start date: no Projection source box, the mode off, nothing held, late swap x 1",
        base.off && base.off.box === true && base.off.on === false && base.off.hold === null && base.off.scale === 1, JSON.stringify(base.off));
  check("the made-up files match the slate's players", base.matched && base.matched.every(m => m[1] > 20 && m[1] === m[2]) && base.rules === true, JSON.stringify(base.matched));

  // ---- no Gajewski file: held ----
  const hold = await pg.evaluate(() => {
    GJ_MODE.from = "2026-11-01"; SHEET_FROM = "2026-11-01";
    const keep = localStorage.getItem(blendKey());
    localStorage.setItem(blendKey(), JSON.stringify([window.__files[1]])); blendLoad(); renderPlayers();      // RotoWire alone
    const o = { on: gjModeOn(), box: $("projSrcBox").hidden, why: gjHold(), line: $("gjHoldLine").textContent, hidden: $("gjHoldLine").hidden, allZero: rows.every(r => proj(r) === 0) };
    const n0 = BANK && BANK.lineups ? BANK.lineups.length : 0;
    ["bankDraw", "cutRun", "pfRun", "swapRun"].forEach(id => { $(id).click(); });
    o.after = $("gjHoldLine").textContent; o.bank = (BANK && BANK.lineups ? BANK.lineups.length : 0) === n0;
    $("projSrc").value = "rules"; $("projSrc").dispatchEvent(new Event("change"));
    o.prevHold = gjHold(); o.prevHidden = $("gjHoldLine").hidden;
    $("projSrc").value = "gj"; $("projSrc").dispatchEvent(new Event("change"));
    localStorage.setItem(blendKey(), keep); blendLoad(); renderPlayers();
    o.loaded = gjHold(); o.loadedHidden = $("gjHoldLine").hidden;
    return o;
  });
  check("from the start date the mode is on by default and the selector shows", hold.on === true && hold.box === false, JSON.stringify(hold));
  check("no Gajewski file (RotoWire alone): said in red, and nobody is given a number", /No Gajewski file loaded/.test(hold.line) && hold.hidden === false && hold.allZero, JSON.stringify(hold));
  check("no Gajewski file: BANK / CUT / FILL / LATE SWAP are held with the message", /held\)/.test(hold.after) && /No Gajewski file loaded/.test(hold.after) && hold.bank, hold.after);
  check("the hold lifts on Source rules (previous), and when the file is loaded", hold.prevHold === null && hold.prevHidden === true && hold.loaded === null && hold.loadedHidden === true, JSON.stringify(hold));

  // ---- Gajewski's numbers as they are ----
  const gj = await pg.evaluate(() => {
    const p = window.__pick, fp = window.__gjFp, mn = window.__gjMin, by = id => rows.find(r => r.id === id);
    const listed = rows.filter(r => r.status !== "Out" && fp[r.id] != null && mn[r.id] > 0);
    const bad = listed.filter(r => proj(r) !== fp[r.id]).map(r => [r.name, proj(r), fp[r.id]]);
    const badMin = listed.filter(r => apMin(r) !== mn[r.id]).length;
    const rowOf = id => document.querySelector('#players .row[data-id="' + id + '"]');
    view.pool = "all"; renderPlayers();
    const o = { n: listed.length, bad, badMin, q: p.q ? [proj(by(p.q)), fp[p.q], by(p.q).status] : null,
      unl: [by(p.unl).deepOut, proj(by(p.unl)), usable(by(p.unl))], zero: [by(p.zero).deepOut, proj(by(p.zero))], low: [by(p.low).deepOut, proj(by(p.low)), fp[p.low]],
      unlTag: rowOf(p.unl) ? rowOf(p.unl).textContent : null, zeroTag: rowOf(p.zero) ? rowOf(p.zero).textContent : null,
      minCell: rowOf(p.core) ? rowOf(p.core).querySelector(".col-min").textContent : null, minWant: String(Math.round(mn[p.core])),
      cols: minSrcCols().map(c => c[0]).join(), line: $("srcLine").textContent, poolIn: [apV2In(by(p.core)), apV2In(by(p.unl)), apV2In(by(p.low))] };
    // tapped back in with nothing: 0 and the note; use ours: ours, only then
    togglePool(p.unl);
    o.back = [by(p.unl).deepOut, proj(by(p.unl)), /no number: set Proj by hand or use ours/.test(rowOf(p.unl).textContent), !!rowOf(p.unl).querySelector("button.gjours")];
    rowOf(p.unl).querySelector("button.gjours").click();
    const ours = DKSim.gatedProj(by(p.unl), gate) * (minScale[p.unl] || 1);
    o.ours = [proj(by(p.unl)), ours, /no number:/.test(rowOf(p.unl).textContent), Object.keys(state.gjOurs)];
    rowOf(p.unl).querySelector("button.gjours").click();
    o.oursOff = proj(by(p.unl));
    // his own typed Proj wins
    state.proj[p.bump] = 33.3; o.typed = proj(by(p.bump)); delete state.proj[p.bump];
    // the under-6 player tapped back: his own number
    togglePool(p.low); o.lowBack = [by(p.low).deepOut, proj(by(p.low)), fp[p.low]]; togglePool(p.low);
    return o;
  });
  check("Gajewski mode: every listed player's Proj is the file's FPTs exactly (" + gj.n + " players)", gj.n > 20 && gj.bad.length === 0, JSON.stringify(gj.bad.slice(0, 5)));
  check("Gajewski mode: a Questionable player carries his number undiscounted", !gj.q || gj.q[0] === gj.q[1], JSON.stringify(gj.q));
  check("Gajewski mode: the minutes used and shown are his", gj.badMin === 0 && gj.minCell === gj.minWant, JSON.stringify([gj.badMin, gj.minCell, gj.minWant]));
  check("a player he doesn't list: out of the pool, Proj 0, flagged", gj.unl[0] === true && gj.unl[1] === 0 && gj.unl[2] === false && /no Gajewski number/.test(gj.unlTag) && gj.poolIn[1] === false, JSON.stringify([gj.unl, gj.unlTag]));
  check("a player he has at 0 minutes: ruled Out (not X), Proj 0, tagged GJ 0 with a play button", gj.zero[1] === 0 && /GJ 0play/.test(gj.zeroTag) && /OUT/.test(gj.zeroTag), JSON.stringify([gj.zero, gj.zeroTag]));
  check("a player he has under 6 minutes: X by default; tapped back, his own number", gj.low[0] === true && gj.poolIn[2] === false && gj.lowBack[0] === false && gj.lowBack[1] === gj.lowBack[2], JSON.stringify([gj.low, gj.lowBack]));
  check("tapped back in with no sheet number: Proj stays 0 with the red note and a use ours tap", gj.back[0] === false && gj.back[1] === 0 && gj.back[2] && gj.back[3], JSON.stringify(gj.back));
  check("use ours: our number, only on the tap; undone, back to 0", gj.ours[0] === gj.ours[1] && gj.ours[1] > 0 && gj.ours[2] === false && gj.ours[3].length === 1 && gj.oursOff === 0, JSON.stringify([gj.ours, gj.oursOff]));
  check("a Proj typed on the page wins over his number", gj.typed === 33.3, gj.typed);
  check("the sources line says RotoWire is ignored and the field is built as before; the columns are You / Hand / vs GJ",
        /RotoWire is loaded and ignored/.test(gj.line) && /Projection source: Gajewski/.test(gj.line) && gj.cols === "jon,jgd,hand,hvg", JSON.stringify([gj.line, gj.cols]));

  // ---- the sheet on the board ----
  const mk = (players, at) => ({ kind: "sheet", slate: null, saved_at: at, gj_scale: 0.9, teams: { AAA: at, BBB: at }, players });
  const sheetRun = async (players, at, pre) => pg.evaluate(async ([pre]) => { if (pre) eval(pre); await sheetLoad(true); const p = window.__pick, by = id => rows.find(r => r.id === id);
    const rowOf = id => document.querySelector('#players .row[data-id="' + id + '"]');
    return { stars: Object.keys(state.stars || {}).sort(), excl: Object.keys(state.excl || {}).sort(), lock: Object.keys(state.lock || {}), set: state.sheetSet, over: state.sheetOver || {}, line: $("sheetLine").textContent,
      bump: [proj(by(p.bump)), window.__gjFp[p.bump], state.proj[p.bump] == null, rowOf(p.bump) && rowOf(p.bump).querySelector(".pbumped") ? rowOf(p.bump).querySelector(".pbumped").dataset.bump : null],
      zero: [by(p.zero).deepOut, proj(by(p.zero))], hand: rowOf(p.core) ? [...rowOf(p.core).querySelectorAll(".col-msrc")].map(x => x.textContent) : null, handWant: [sheetHand(p.core), window.__gjFp[p.core]],
      sum: JSON.stringify(sheetSummary()), src: JSON.stringify(projSourceSummary()) }; }, [pre || ""]);
  const P = base.pick, slateKey = await pg.evaluate(() => slate.day + "_" + slate.draft_group_id);
  const none = await sheetRun(null, null, 'localStorage.setItem("dkcbb:sync", JSON.stringify({ repo: "me/dk-sync", token: "t" })); state.stars = {}; state.stars[window.__pick.mine] = 1; state.lock[window.__pick.fade] = 1;');
  check("no sheet in the sync repo: the line says so, nothing marked", /no sheet saved for this slate/.test(none.line) && none.stars.join() === P.mine && gets.length >= 1, JSON.stringify([none.line, none.stars, gets.length]));
  const pl1 = { [P.core]: { team: "AAA", min: 30, min_blind: 28, ppm: 1.1, floor: 24, mark: "core", bump: null, gj_min: null, gj_fp: null },
                [P.mine]: { team: "AAA", min: 28, ppm: null, mark: "core", bump: null }, [P.over]: { team: "AAA", min: 27, ppm: 1, mark: "core", bump: null },
                [P.fade]: { team: "BBB", min: 31, ppm: 0.9, mark: "fade", bump: null }, [P.bump]: { team: "BBB", min: 29, ppm: 1.0, mark: null, bump: 1.5 },
                [P.zero]: { team: "BBB", min: 20, ppm: 0.8, mark: null, bump: null }, "999999999": { team: "ZZZ", min: 10, ppm: 1, mark: "core", bump: 2 } };
  sheet = mk(pl1, "2026-12-23T15:00:00Z"); sheet.slate = slateKey;
  const s1 = await sheetRun();
  check("the sheet's core gets a star, its fade an X with the lock off; a star tapped on the board is kept and not claimed",
        [P.core, P.mine, P.over].every(id => s1.stars.includes(id)) && s1.excl.includes(P.fade) && !s1.lock.includes(P.fade) && s1.set.stars[P.core] === 1 && !s1.set.stars[P.mine] && s1.set.excl[P.fade] === 1, JSON.stringify([s1.stars, s1.excl, s1.lock, s1.set]));
  check("the sheet's bump is added to Gajewski's number, shown beside Proj, never written as a typed Proj",
        Math.abs(s1.bump[0] - (s1.bump[1] + 1.5)) < 1e-9 && s1.bump[2] === true && s1.bump[3] === "+1.5", JSON.stringify(s1.bump));
  check("the status line: saved time, teams, cores, fades, bumps (a player not on the slate is not counted)", /^Sheet: saved .*, 2 teams, 3 cores, 1 fade, 1 bump$/.test(s1.line), s1.line);
  check("Hand and vs GJ columns: hand minutes x rate, and that minus his number x 0.90",
        s1.hand && s1.hand[2] === (33).toFixed(1) && s1.hand[3] === ((33 - 0.9 * s1.handWant[1]) > 0 ? "+" : "\u2212") + Math.abs(33 - 0.9 * s1.handWant[1]).toFixed(1), JSON.stringify([s1.hand, s1.handWant]));
  const tap = await pg.evaluate(() => { const p = window.__pick, by = id => rows.find(r => r.id === id); const a = [by(p.zero).status === "Out", proj(by(p.zero))]; document.querySelector('#players .row[data-id="' + p.zero + '"] .qout').click();
    const b = [by(p.zero).status === "Out" || poolOut(by(p.zero)), proj(by(p.zero)), /your hand number/.test(document.querySelector('#players .row[data-id="' + p.zero + '"]').textContent)];
    const cf = [...document.querySelectorAll('#players .row[data-id="' + p.zero + '"] .lx button')].map(x => x.textContent).slice(0, 2).join("");
    delete state.ins[p.zero]; applyOuts(); renderPlayers(); return { a, b, cf }; });
  check("the college board shows C and F in Gajewski mode", tap.cf === "CF", tap.cf);
  check("a zero-minute player with hand minutes and a rate on the sheet: ruled Out by default; Play brings him back, Proj = hand minutes x rate",
        tap.a[0] === true && tap.a[1] === 0 && tap.b[0] === false && Math.abs(tap.b[1] - 16) < 1e-9 && tap.b[2], JSON.stringify(tap));
  check("the build's record: the mode, counts and ids; no Gajewski number in it",
        /"mode":"gajewski"/.test(s1.src) && /"swap_scale":0.9/.test(s1.src) && /"cores":\[/.test(s1.sum) && !/gj_fp|gj_min|"fp"/.test(s1.sum + s1.src) && JSON.parse(s1.sum).cores.length === 3 && JSON.parse(s1.sum).fades.length === 1, s1.sum + s1.src);
  // he un-stars a sheet core on the board; the sheet drops two marks: only sheet-set marks clear
  const pl2 = JSON.parse(JSON.stringify(pl1)); pl2[P.core].mark = null; pl2[P.mine].mark = null; pl2[P.fade].mark = null;
  sheet = mk(pl2, "2026-12-23T16:00:00Z"); sheet.slate = slateKey;
  const s2 = await sheetRun(null, null, "starToggle(window.__pick.over);");
  check("a mark removed on the sheet clears the star / X the sheet set; his own star stays",
        !s2.stars.includes(P.core) && s2.stars.includes(P.mine) && !s2.excl.includes(P.fade), JSON.stringify([s2.stars, s2.excl]));
  check("a sheet core he un-starred on the board stays off on the next load", !s2.stars.includes(P.over) && s2.over[P.over] === 1, JSON.stringify([s2.stars, s2.over]));
  // after lock: the bump still reads, the marks are left alone
  const pl3 = JSON.parse(JSON.stringify(pl2)); pl3[P.late] = { team: "AAA", min: 25, ppm: 1, mark: "core", bump: null }; pl3[P.bump].bump = -2;
  sheet = mk(pl3, "2026-12-23T23:00:00Z"); sheet.slate = slateKey;
  const s3 = await sheetRun(null, null, "slate.locked = true;");
  check("after lock: a new core on the sheet sets no star; the bump still applies", !s3.stars.includes(P.late) && Math.abs(s3.bump[0] - (s3.bump[1] - 2)) < 1e-9 && s3.bump[3] === "\u22122.0" && /after lock/.test(s3.line), JSON.stringify([s3.stars, s3.bump, s3.line]));
  sheet = mk(pl3, "2026-12-23T23:00:00Z"); sheet.slate = "2026-01-01_1";
  const s4 = await sheetRun(null, null, "slate.locked = false;");
  check("a sheet saved for another slate is not read", /another slate/.test(s4.line) && s4.bump[0] === s4.bump[1], JSON.stringify([s4.line, s4.bump]));

  // ---- late swap: Proj x 0.90 in Gajewski mode, x 1 in previous; and previous is the page as it was ----
  const sw = await pg.evaluate(() => {
    const k = swapScale(), sr = swapRows(k), by = {}; rows.forEach(r => { by[r.id] = r; });
    const o = { k, ok: sr.every(x => Math.abs(x.proj - (by[x.id].status === "Out" ? 0 : 0.9 * proj(by[x.id]))) < 1e-9), some: sr.filter(x => x.proj > 0).length };
    state.gjOurs = {}; state.deepIn = {}; state.excl = {}; state.stars = {}; state.lock = {}; SHEET = { key: SHEET.key, doc: null, why: "" };
    $("projSrc").value = "rules"; $("projSrc").dispatchEvent(new Event("change"));
    const k2 = swapScale(), sr2 = swapRows(k2);
    o.prev = { k: k2, ok: sr2.every(x => x.proj === (by[x.id].status === "Out" ? 0 : proj(by[x.id]))), same: JSON.stringify(window.__snap()) === window.__before, cols: minSrcCols().map(c => c[0]).join(), src: projSourceSummary(), line: $("srcLine").textContent };
    return o;
  });
  check("late swap in Gajewski mode: every row's points still to come are the page's Proj x 0.90", sw.k === 0.9 && sw.ok && sw.some > 20, JSON.stringify([sw.k, sw.ok, sw.some]));
  check("Source rules (previous): late swap x 1", sw.prev.k === 1 && sw.prev.ok, JSON.stringify(sw.prev.k));
  check("Source rules (previous): every Proj, pool default and minute as the page before; the GJ columns back; the build says so",
        sw.prev.same && sw.prev.cols === "gj,gjd,jon,jgd" && sw.prev.src.mode === "rules" && /Source rules:/.test(sw.prev.line), JSON.stringify([sw.prev.same, sw.prev.cols, sw.prev.src]));
  check("no page errors", errors.length === 0, errors.join(" | "));

  console.log(passes.length + " passed, " + fails.length + " failed");
  fails.forEach(f => console.log("FAIL " + f));
  await ctx.close();
  process.exit(fails.length ? 1 : 0);
})();
