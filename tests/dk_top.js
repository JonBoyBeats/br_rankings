// The top of the board (2026-12-29): one status line, one row of buttons, the rest behind Settings.   node tests/dk_top.js [root dir]
const { chromium } = require("playwright"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
let bad = 0, n = 0; const check = (name, ok, d) => { n++; if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : ": " + String(d).slice(0, 900))); };
(async () => {
  const br = await chromium.launch(), pg = await br.newPage({ viewport: { width: 1200, height: 900 } }), errs = []; pg.on("pageerror", e => errs.push(e.message));
  await pg.route(/^https?:/, r => { const m = r.request().url().match(/(dk_cbb_morning|dk_cbb_field|cbb_news|dk_cbb_teams)/); return m ? r.fulfill({ path: path.join(FIX, m[1] + ".json"), contentType: "application/json" }) : r.fulfill({ status: 404, body: "" }); });
  await pg.goto("file://" + path.join(ROOT, "dk.html")); await pg.waitForSelector("#players .row");
  const top = () => pg.evaluate(() => Object.fromEntries([...document.querySelectorAll("#topLine [data-top]")].filter(e => e.dataset.top !== "more").map(e => [e.dataset.top, e.dataset.ok + "|" + e.textContent])));
  // the fixture's night is before Gajewski mode: turn it, the sheet, the field button and Tags on for it
  await pg.evaluate(() => { GJ_MODE.from = "2026-11-01"; SHEET_FROM = "2026-11-01"; FIELD_BTN.from = "2026-11-01"; ALIST.from = "2026-11-01"; TAGS.costFree = 100; const t = Date.parse(rows[0].game_start) - 36e5, off = t - Date.now(), D = Date, now = D.now.bind(D); D.now = () => now() + off; $("cbbProc").value = "tags"; gjModePaint(); sheetPaint(); renderPlayers(); });
  const a = await top();
  check("nothing loaded: Gajewski, Sheet, Field and COST each say so in red", /^0\|Gajewski .*not loaded/.test(a.gj) && /^0\|Sheet .*not saved|^0\|Sheet/.test(a.sheet) && /^0\|Field .*not built/.test(a.field) && /^0\|COST .*not run/.test(a.cost), JSON.stringify(a));
  await pg.evaluate(async () => {
    const T = ["Player\tTeam\tSalary\tTTL Min\tFPTs"].concat(rows.map(r => [r.name, r.team, r.salary, 25, r.salary / 250].join("\t"))).join("\n");
    localStorage.setItem(blendKey(), JSON.stringify([{ name: "gajewski.tsv", text: T, at: new Date().toISOString() }])); blendLoad(); applyOuts();
    SHEET.doc = { saved_at: "2026-11-15T20:00:00Z", teams: { A: 1, B: 1 }, players: {} }; sheetPaint(); renderPlayers(); fieldBuildRun(); });
  await pg.waitForFunction(() => !fvbPending(), null, { timeout: 60000 }); await pg.click("#costRun"); await pg.waitForFunction(() => COSTV && !TAGVIEW.running, null, { timeout: 60000 });
  const b = await top();
  check("each turns green when it is done", /^1\|Gajewski . \d+/.test(b.gj) && /^1\|Sheet . 2 teams/.test(b.sheet) && /^1\|Field . \d/.test(b.field) && /^1\|COST . \d/.test(b.cost), JSON.stringify(b));
  const c = await pg.evaluate(() => { const r = rows.filter(usable)[0]; state.excl[r.id] = 1; renderPlayers(); const o = [$("topLine").textContent, $("fieldBuildRun").classList.contains("primary"), $("tagLine").textContent]; delete state.excl[r.id]; renderPlayers(); o.push($("fieldBuildRun").classList.contains("primary"), $("cfLine").hidden); return o; });
  check("a new mark puts the field out of date (red, its button lit) and counts on the tags line; undone, back to green; the old marks line is gone under Tags", /Field . out of date, rebuild/.test(c[0]) && c[1] && /Fade 1: /.test(c[2]) && !c[3] && c[4], JSON.stringify(c));
  const ids = ["projSrc", "cbbProc", "srcPasteBtn", "srcClear", "poolShow", "maxTog", "resetProj", "clearLx", "reload", "storeLine", "syncBox", "ownModel"], seen = () => pg.evaluate(ids => ids.map(i => !!$(i) && !!$(i).closest("#topSet") && $("topSet").offsetHeight > 0), ids);
  const s0 = await seen(); await pg.click("#topSetBtn"); const s1 = await seen(); await pg.click("#topSetBtn"); const s2 = await seen();
  check("the rest is behind Settings: shut, open on a click, shut again; every control still there", s0.every(x => !x) && s1.every(x => x) && s2.every(x => !x), JSON.stringify([s0, s1, s2]));
  const pin = async (y, i) => { await pg.evaluate(([y, i]) => { const p = $("players"), m = $("mast").offsetHeight; window.scrollTo(0, p.getBoundingClientRect().top + scrollY - m + y); p.scrollTop = i; }, [y, i]); await pg.waitForTimeout(80); return pg.evaluate(() => { const h = document.querySelector("#players .head").getBoundingClientRect(), m = $("mast").getBoundingClientRect(), e = document.elementFromPoint(h.left + 300, h.top + h.height / 2); return [Math.round(h.top - m.bottom), !!e && !!e.closest("#players .head")]; }); };
  const p1 = await pin(-60, 0), p2 = await pin(120, 0), p3 = await pin(200, 900);
  check("the list's headers stay in view right under the step buttons, however far the page and the list are scrolled", p1[0] >= 55 && p1[1] && Math.abs(p2[0]) <= 1 && p2[1] && Math.abs(p3[0]) <= 1 && p3[1], JSON.stringify([p1, p2, p3]));
  await pg.evaluate(() => window.scrollTo(0, 0)); await pg.setViewportSize({ width: 390, height: 844 });
  const w = await pg.evaluate(() => { const r = $("topBar").getBoundingClientRect(), y = e => e.getBoundingClientRect().top; return [r.right <= 390 && [...document.querySelectorAll("#topBar button, #topBar label")].filter(e => e.offsetWidth).every(e => e.getBoundingClientRect().right <= 391), Math.abs(y($("topSetBtn")) - y($("slate"))) < 6]; });
  check("phone (390): nothing runs off the side; Settings sits on the slate's row", w[0] && w[1], JSON.stringify(w));
  const nb = await br.newPage(); nb.on("pageerror", e => errs.push(e.message));
  await nb.route(/^https?:/, r => /dk_nba_latest/.test(r.request().url()) ? r.fulfill({ path: path.join(__dirname, "nba_guard_fixture", "dk_nba_slate.json"), contentType: "application/json" }) : r.fulfill({ status: 404, body: "{}" }));
  await nb.goto("file://" + path.join(ROOT, "dk.html") + "?sport=nba"); await nb.waitForSelector("#players .row");
  const nv = await nb.evaluate(() => ["srcPick", "sheetLoad", "fieldBuildRun", "etrBox", "etrPasteBtn"].map(i => $(i).offsetWidth > 0).join() + "|" + $("topLine").textContent);
  check("NBA: ETR's buttons and status only, none of college's", /^false,false,false,true,true\|ETR . not loaded/.test(nv) && !/Gajewski|Sheet/.test(nv), nv);
  check("no page errors", !errs.length, errs.join("; ")); console.log(n - bad + " passed, " + bad + " failed"); await br.close(); process.exit(bad ? 1 : 0);
})().catch(e => { console.log("FAIL " + e.message); process.exit(1); });
