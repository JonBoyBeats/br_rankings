// Use my minutes (2026-12-30): a tap on Min delta makes Proj his minutes x Gajewski's rate.   node tests/dk_mymins.js [root dir]
const { chromium } = require("playwright"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
let bad = 0, n = 0; const check = (name, ok, d) => { n++; if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : ": " + String(d).slice(0, 900))); };
(async () => {
  const br = await chromium.launch(), pg = await br.newPage({ viewport: { width: 1300, height: 900 } }), errs = []; pg.on("pageerror", e => errs.push(e.message));
  await pg.route(/^https?:/, r => { const m = r.request().url().match(/(dk_cbb_morning|dk_cbb_field|cbb_news|dk_cbb_teams)/); return m ? r.fulfill({ path: path.join(FIX, m[1] + ".json"), contentType: "application/json" }) : r.fulfill({ status: 404, body: "" }); });
  await pg.goto("file://" + path.join(ROOT, "dk.html")); await pg.waitForSelector("#players .row");
  const id = await pg.evaluate(() => {
    GJ_MODE.from = "2026-11-01"; SHEET_FROM = "2026-11-01"; FIELD_BTN.from = "2026-11-01"; ALIST.from = "2026-11-01"; TAGS.costFree = 60; const t = Date.parse(rows[0].game_start) - 36e5, off = t - Date.now(), D = Date, now = D.now.bind(D); D.now = () => now() + off; $("cbbProc").value = "tags";
    const live = rows.filter(r => r.status !== "Out"), a = live[0], b = live[1], c = live[2];
    window.gjFile = m => ["Player\tTeam\tSalary\tTTL Min\tFPTs"].concat(live.map(r => [r.name, r.team, r.salary, r === a ? 20 : 25, r === a ? m : r.salary / 250].join("\t"))).join("\n");
    localStorage.setItem(blendKey(), JSON.stringify([{ name: "gajewski.tsv", text: gjFile(22), at: new Date().toISOString() }])); blendLoad(); applyOuts();
    SHEET = { key: slate.day + "_" + slate.draft_group_id, why: "", doc: { kind: "sheet", saved_at: "2026-11-15T20:00:00Z", teams: {}, players: { [a.id]: { min: 30, gj_min: 20, gj_fp: 22, bump: 1, typed: true }, [b.id]: { min: 25, gj_min: 25, gj_fp: 20 }, [c.id]: { min: 20, gj_min: 25, gj_fp: 20 } } } };
    renderPlayers(); return [a.id, b.id, c.id]; });
  const [A, B, C] = id, cell = i => '#players [data-id="' + i + '"] [data-v="mdl"]', at = i => pg.evaluate(([i, q]) => { const r = byId(i), e = document.querySelector(q); return { proj: Math.round(10 * proj(r)) / 10, typed: state.proj[i] == null ? null : state.proj[i], on: e.classList.contains("mmon"), can: e.classList.contains("mmb"), tip: e.title, t: e.textContent, box: document.querySelector('#players [data-id="' + i + '"] input.proj').classList.contains("edited") }; }, [i, cell(i)]);
  const a0 = await at(A), b0 = await at(B); const old0 = await pg.evaluate(() => { fieldBuildRun(); return fieldStale(); });
  check("before a tap: Gajewski's number (22 + his bump 1); the delta offers his (30 at 1.10 a minute + 1: 34.0); one with no difference has nothing to tap", a0.proj === 23 && a0.typed === null && a0.can && !a0.on && /23\.0 → 34\.0/.test(a0.tip) && !b0.can && old0 === null, JSON.stringify([a0, b0, old0]));
  await pg.evaluate(() => costRun()); const c0 = await pg.textContent('#topLine [data-top="cost"]');
  await pg.click(cell(A)); const a1 = await at(A), c1 = await pg.textContent("#topLine"), usual = await pg.evaluate(() => projOurs(rows[0]) != null);
  check("a tap: his Proj is 34.0, shown as a typed one, the delta ringed; nobody else moves; the field and COST say they are out of date", a1.proj === 34 && a1.typed === 34 && a1.on && a1.box && /go back/.test(a1.tip) && (await at(C)).typed === null && /COST ✓/.test(c0) && /COST . projections changed, run again/.test(c1) && /Field . out of date/.test(c1) && usual, JSON.stringify([a1, c0, c1]));
  await pg.evaluate(() => { SHEET.doc.players[Object.keys(SHEET.doc.players).find(i => SHEET.doc.players[i].bump)].min = 28; mmFollow(); renderPlayers(); }); const a2 = await at(A);
  check("a newer sheet (28 minutes) moves him with it: 31.8", a2.proj === 31.8 && a2.on, JSON.stringify(a2));
  await pg.click(cell(A)); const a3 = await at(A);
  check("a second tap: back to Gajewski's number, nothing left behind", a3.proj === 23 && a3.typed === null && !a3.on && await pg.evaluate(i => !(state.mm && state.mm[i]), A), JSON.stringify(a3));
  await pg.click(cell(A)); await pg.fill('#players [data-id="' + A + '"] input.proj', "27"); await pg.press('#players [data-id="' + A + '"] input.proj', "Tab");
  await pg.evaluate(() => { mmFollow(); renderPlayers(); }); const a4 = await at(A);
  check("typing in Proj takes over (27): no ring, and a new sheet leaves it alone", a4.typed === 27 && !a4.on, JSON.stringify(a4));
  const k = await at(C); await pg.click(cell(C)); const k1 = await at(C); await pg.reload(); await pg.waitForSelector("#players .row"); const kept = await pg.evaluate(i => state.proj[i], C);
  check("it works down as well (20 for 25), and is kept after a reload", k.t === "−5" && k1.proj < k.proj && k1.on && kept === k1.typed, JSON.stringify([k, k1, kept]));
  // the whole team, after a player on it is ruled out
  const T = await pg.evaluate(() => {
    GJ_MODE.from = "2026-11-01"; SHEET_FROM = "2026-11-01"; ALIST.from = "2026-11-01"; $("cbbProc").value = "tags"; const t = Date.parse(rows[0].game_start) - 36e5, off = t - Date.now(), D = Date, now = D.now.bind(D); D.now = () => now() + off; state.proj = {}; state.mm = {};
    const tm = rows[0].team, R = rows.filter(r => r.status !== "Out"), M = R.filter(r => r.team === tm).slice(0, 6), oth = R.find(r => r.team !== tm), min = [0, 40, 40, 40, 40, 40], g = r => { const i = M.indexOf(r); return i < 0 ? 25 : i === 5 ? 40 : 32; };
    store(blendKey(), [{ name: "gajewski.tsv", text: ["Player\tTeam\tSalary\tTTL Min\tFPTs"].concat(R.map(r => [r.name, r.team, r.salary, g(r), g(r)].join("\t"))).join("\n"), at: new Date().toISOString() }]); blendLoad(); applyOuts();
    SHEET = { key: slate.day + "_" + slate.draft_group_id, why: "", doc: { kind: "sheet", saved_at: "2026-11-15T20:00:00Z", teams: {}, players: Object.fromEntries(M.map((r, i) => [r.id, { team: tm, min: min[i], gj_min: g(r), gj_fp: g(r), typed: true }])) } };
    view.team = tm; renderPlayers(); const o = { unsaved: $("mmTeam").textContent }; SHEET.doc.teams[tm] = "x"; renderPlayers();
    const p = () => M.map(r => r.status === "Out" ? null : Math.round(10 * proj(r)) / 10), out = i => { state.outs[M[i].id] = 1; applyOuts(); renderPlayers(); };
    o.p0 = p(); out(0); o.p1 = p(); o.tag = document.querySelectorAll("#players .tmore .tag").length && /\+\d+ min/.test($("players").textContent); o.line = $("mmTeam").textContent; o.oth0 = proj(oth);
    $("mmTeamSet").click(); o.p2 = p(); o.line2 = $("mmTeam").textContent; o.oth1 = proj(oth); $("mmTeamClr").click(); o.p3 = p(); out(1); o.line3 = $("mmTeam").textContent; view.team = ""; renderPlayers(); o.hid = $("mmTeam").hidden; return o; });
  check("the team: marked out, nobody else moves and no tag says they do; one button puts the team on his minutes (200), one takes it back; no other team moves", /Save .* on the minutes sheet/.test(T.unsaved) && JSON.stringify(T.p0) === "[32,32,32,32,32,40]" && JSON.stringify(T.p1) === "[null,32,32,32,32,40]" && !T.tag && /Use my minutes for .* \(4\)/.test(T.line) && /minutes: 200\./.test(T.line) && JSON.stringify(T.p2) === "[null,40,40,40,40,40]" && /4 on your minutes/.test(T.line2) && JSON.stringify(T.p3) === JSON.stringify(T.p1) && T.oth0 === T.oth1 && T.hid, JSON.stringify(T));
  check("the team: a player out here with minutes on the sheet is called out, and the total short of 200", /160 of 200/.test(T.line3) && /out here but still has minutes on your sheet/.test(T.line3), T.line3);
  check("no page errors", !errs.length, errs.join("; ")); console.log(n - bad + " passed, " + bad + " failed"); await br.close(); process.exit(bad ? 1 : 0);
})().catch(e => { console.log("FAIL " + e.message); process.exit(1); });
