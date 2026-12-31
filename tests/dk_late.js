// Players DraftKings adds after the morning file (2026-12-30, Derek Simpson): dk_late.js on the board.   node tests/dk_late.js [root dir]
const { chromium } = require("playwright"), path = require("path"), fs = require("fs");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const doc = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_morning.json"))), SL = doc.slates.slice().sort((a, b) => Object.keys(b.players).length - Object.keys(a.players).length)[0], ids = Object.keys(SL.players), M = SL.players[ids[0]];
let bad = 0, n = 0; const check = (name, ok, d) => { n++; if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : ": " + String(d).slice(0, 900))); };
const D = (id, slot, k, name, sal, avg, status) => ({ draftableId: id, rosterSlotId: slot, playerDkId: k, displayName: name, position: "G", salary: sal, teamAbbreviation: M.team, status: status || "None", draftStatAttributes: [{ id: 279, value: avg }] });
const DK = [D(99990002, 517, 1, "Late Guard", 5500, "30.8"), D(99990001, 515, 1, "Late Guard", 5500, "30.8"), D(99990003, 515, 2, "Walk On", 3000, "0.0"), D(+ids[0], 515, 3, M.name, M.salary, "9"), D(99990005, 517, 3, M.name, M.salary, "9"), D(99990007, 515, 4, "Late Out", 4000, "12", "O")];
(async () => {
  const br = await chromium.launch();
  const open = async (sport, dk) => {
    const pg = await br.newPage({ viewport: { width: 1300, height: 900 } }), errs = [], asked = []; pg.on("pageerror", e => errs.push(e.message));
    await pg.addInitScript(t => { const off = t - Date.now(), now = Date.now.bind(Date); Date.now = () => now() + off; }, Date.parse(SL.start) - 2 * 36e5);
    await pg.route(/^https?:/, r => { const u = r.request().url(), m = u.match(/(dk_cbb_morning|dk_cbb_field|cbb_news|dk_cbb_teams)/);
      if (/api\.draftkings\.com/.test(u)) { asked.push(u); return pg.dk ? r.fulfill({ contentType: "application/json", body: JSON.stringify({ draftables: pg.dk }) }) : r.abort(); }
      return m ? r.fulfill({ path: path.join(FIX, m[1] + ".json"), contentType: "application/json" }) : r.fulfill({ status: 404, body: "" }); });
    pg.dk = dk; await pg.goto("file://" + path.join(ROOT, "dk.html") + (sport || "")); return { pg, errs, asked };
  };
  const { pg, errs } = await open("", DK); await pg.waitForSelector("#players .row");
  await pg.evaluate(() => {      // Tags on Gajewski's numbers, his file without the late player
    GJ_MODE.from = SHEET_FROM = ALIST.from = "2026-11-01"; TAGS.costFree = 60; $("cbbProc").value = "tags";
    store(blendKey(), [{ name: "gajewski.tsv", text: ["Player\tTeam\tSalary\tTTL Min\tFPTs"].concat(rows.filter(r => !r.late && r.status !== "Out").map(r => [r.name, r.team, r.salary, 25, r.salary / 250].join("\t"))).join("\n"), at: new Date().toISOString() }]);
    blendLoad(); applyOuts(); renderPlayers(); });
  const L = "99990001", at = () => pg.evaluate(L => { const r = byId(L); return r ? { sal: r.salary, team: r.team, game: r.game, roster: r.roster, proj: proj(r), pool: usable(r), avg: r.dk_avg, n: rows.length } : null; }, L);
  const a = await at(), x = await pg.evaluate(() => ({ walk: rows.some(r => r.name === "Walk On"), dup: rows.some(r => r.id === "99990005"), out: (rows.find(r => r.name === "Late Out") || {}).status }));
  check("he is on the board: salary, team, game, DraftKings average, no Proj and out of the pool; walk-ons and players the file has under another id are not added; Out is Out",
        a && a.sal === 5500 && a.team === M.team && a.game === M.game && a.roster === "G/UTIL" && a.avg === 30.8 && a.proj === 0 && !a.pool && a.n === ids.length + 2 && !x.walk && !x.dup && x.out === "Out", JSON.stringify([a, x, ids.length]));
  // sorted out of the way he may be, but a search finds him
  await pg.evaluate(() => { const q = document.querySelector("#q, #search, #find"); if (q) { q.value = "Late Guard"; q.dispatchEvent(new Event("input", { bubbles: true })); q.dispatchEvent(new Event("change", { bubbles: true })); } });
  const box = '#players [data-id="' + L + '"] input.proj'; await pg.waitForSelector(box, { timeout: 5000 });
  check("his row says late", /late/.test(await pg.textContent('#players [data-id="' + L + '"]')));
  await pg.fill(box, "45"); await pg.press(box, "Tab"); const b = await at();
  check("a typed Proj puts him in the pool", b.proj === 45 && b.pool, JSON.stringify(b));
  const s = await pg.evaluate(async L => { await costRun(); const V = COSTV && COSTV.rows; return { gj: gjModeOn() && gjFileOn() && !gjListed(byId(L)), ctx: ctx().rows.some(r => r.id === L), cost: !!(V && V[L]), v: V && V[L] }; }, L);
  check("the sim and COST have him, though Gajewski's file does not", s.gj && s.ctx && s.cost, JSON.stringify(s));
  // news swap: his Proj typed after the baseline is news
  const nc = await pg.evaluate(L => { const v = state.proj[L]; delete state.proj[L]; newsBaseSave("t"); const k = newsKey(), B = JSON.parse(localStorage.getItem(k)); delete B.p[L]; localStorage.setItem(k, JSON.stringify(B)); const c0 = newsChanged().list.length; state.proj[L] = v; const c1 = newsChanged(); return { c0, ch: c1.changed[L], x: c1.list.find(q => q.id === L) }; }, L);
  check("added after the swap baseline: nothing until his Proj is typed, then he is the news", nc.c0 === 0 && nc.ch === 1 && nc.x.p0 === 0 && nc.x.p1 === 45, JSON.stringify(nc));
  const w = await pg.evaluate(L => { const pj = {}, by = {}; rows.forEach(r => { by[r.id] = r; pj[r.id] = r.status === "Out" ? 0 : proj(r); }); delete state.proj[L]; const base = {}; rows.forEach(r => { base[r.id] = proj(r); }); state.proj[L] = 45;
    const F = fieldOf().field.filter(l => l.every(i => by[i] && Date.parse(by[i].game_start) >= Date.parse(slate.start))).slice(0, 20).map((ids, i) => ({ entryId: "E" + i, contestId: "c", ids }));
    const R = DKSwap.news({ by, at: Date.now(), proj: pj, ours: F, cap: 0.4, min: 4, maxSwaps: 4, changed: { [L]: 1 }, together: true }); return { n: F.length, got: R.proposals.filter(p => p.next.includes(L)).length, bad: R.proposals.some(p => p.next.reduce((t, i) => t + by[i].salary, 0) > 50000) }; }, L);
  check("the news swap can bring him in, under the cap", w.got > 0 && w.got <= Math.floor(0.4 * w.n) && !w.bad, JSON.stringify(w));
  await pg.fill(box, ""); await pg.press(box, "Tab"); const c = await at(); check("his Proj cleared: out of the pool again", c.proj === 0 && !c.pool, JSON.stringify(c));
  await pg.fill(box, "20"); await pg.press(box, "Tab"); pg.dk = null; await pg.reload(); await pg.waitForSelector("#players .row"); const d = await at();
  check("DraftKings not answering after a reload: he and his Proj stay", d && d.proj === 20 && d.pool, JSON.stringify(d));
  check("no page errors", !errs.length, errs.join("|"));
  const nb = await open("?sport=nba", DK); await nb.pg.waitForTimeout(800); check("the NBA board does not ask", !nb.asked.length);
  await br.close(); console.log((n - bad) + " passed, " + bad + " failed"); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
