// Source files with this browser's storage full (2026-12-12, the hub: Jon loaded RotoWire after Gajewski on 157997, the bank
// said banked, and the RW column stayed empty; srcIngest's save failed silently and the blend reread the old files). On the
// fixture slate: Gajewski loaded and saved; storage filled to the quota; RotoWire loaded: it is used (the blend has both, the
// RW minutes column shows him) and a red line says it couldn't be saved; Clear drops it; with room again, a load saves as before.
// From 2026-12-14 (the storage fix) the source files live in IndexedDB: with localStorage full they load AND save, a reload
// brings them back, and the red line is for IndexedDB refusing the write.
//   node tests/dk_srcfull.js
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const GJ = ["Player\tTeam\tPos\tSalary\tOpp\tTTL Min\tPTs\tTov\tBLK\tSTL\tTRB\tAST\t3pt\tFPTs\tValue\tPRA\tFTP/MIN",
  "Milan Momcilovic\tUK\tF\t8600\tGRAM\t30\t12\t1\t0\t0\t5\t1\t2\t31.8\t37\t18\t1.06"].join("\n") + "\n";
const RW = [",,,,Projected Stats,,,,,,,", "Name,Team,Opp,Pos,MIN,PTS,REB,AST,STL,BLK,3PM,TO",
  "Milan Momcilovic,Kentucky,vs Grambling,F,27.0,15.0,6.0,1.0,0.5,0.5,2.0,1.0"].join("\n") + "\n";

(async () => {
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = []; pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json/, r => r.fulfill({ status: 404, body: "" }));
  await pg.route(/api\.github\.com/, r => r.fulfill({ status: 404, body: "{}" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector(".row");

  const look = () => pg.evaluate(async () => { const r = rows.find(x => x.name === "Milan Momcilovic"), per = BLEND && BLEND.per && BLEND.per[r.id];
    renderPlayers(); const el = [...document.querySelectorAll("#players .row")].find(x => x.textContent.indexOf("Milan Momcilovic") >= 0);
    await new Promise(res => setTimeout(res, 300));      // the IndexedDB write settles
    const stored = ((await idbGet(blendKey())) || []).map(f => f.name);
    await storeLine();
    return { srcs: BLEND ? BLEND.sources.map(x => x.source) : [], rwMin: per && per.rotowire ? per.rotowire.min : null, cells: el ? [...el.querySelectorAll(".col-msrc")].map(c => c.textContent) : [],
             line: $("srcSaveLine").hidden ? "" : $("srcSaveLine").textContent, stored, inLs: Object.keys(localStorage).filter(k => k.indexOf("dkcbb-src") === 0).length,
             meter: $("storeLine").textContent, meterBad: $("storeLine").classList.contains("bad") }; });
  await pg.evaluate(t => srcIngest([{ name: "gj.tsv", text: t }]), GJ);
  const a = await look();
  check("Gajewski loads and saves (IndexedDB, not localStorage); no red line", a.srcs.join() === "gajewski" && a.stored.length === 1 && a.inLs === 0 && a.line === "", JSON.stringify(a));
  const fill = () => pg.evaluate(() => { let i = 0, err = null;      // big blocks, then smaller, down to one character: no room left at all
    for (let sz = 256 * 1024; sz >= 1; sz = Math.floor(sz / 4)) { const blk = "x".repeat(sz);
      for (;;) { try { localStorage.setItem("junk" + i, blk); i++; } catch (e) { err = e.name; break; } } }
    return { i, err }; });
  const filled = await fill();
  check("the fixture fills this browser's localStorage to the quota", !!filled.err, JSON.stringify(filled));
  await pg.evaluate(t => srcIngest([{ name: "rotowire.csv", text: t }]), RW);
  const c = await look();
  check("localStorage full: RotoWire loads and saves all the same (the blend has both, his RW minutes 27, loaded though no longer a column; both files stored); no red line",
        c.srcs.join() === "gajewski,rotowire" && c.rwMin === 27 && c.stored.length === 2 && c.line === "", JSON.stringify(c));
  check("localStorage full: the storage line says so, in red (100%)", /^Storage: [\d.]+ of 5\.0 MB \((99|100)%\)/.test(c.meter) && c.meterBad, JSON.stringify(c));
  await pg.reload(); await pg.waitForSelector(".row");
  await pg.waitForFunction(() => BLEND && BLEND.sources.length === 2, null, { timeout: 15000 }).catch(() => {});
  const r = await look();
  check("a reload with localStorage still full: both files come back from IndexedDB and load", r.srcs.join() === "gajewski,rotowire" && r.rwMin === 27 && r.stored.length === 2, JSON.stringify(r));
  const refused = await pg.evaluate(async t => { const p0 = idbPut; idbPut = () => Promise.resolve(false);
    srcIngest([{ name: "rotowire.csv", text: t.replace("27.0", "28.0") }]); await new Promise(res => setTimeout(res, 300)); idbPut = p0;
    return $("srcSaveLine").hidden ? "" : $("srcSaveLine").textContent; }, RW);
  check("IndexedDB refusing the write: a red line says the files couldn't be saved (this visit only)", /Couldn't save the source files/.test(refused), refused);
  await pg.evaluate(() => { document.getElementById("topSet").hidden = false; }); await pg.click("#srcClear").catch(() => pg.evaluate(() => $("srcClear").click()));
  const d = await look();
  check("Clear drops the files, kept and in memory", d.srcs.length === 0 && d.stored.length === 0, JSON.stringify(d));
  await pg.evaluate(() => { for (let i = 0; i < 2000; i++) localStorage.removeItem("junk" + i); });
  check("no page errors", errors.length === 0, JSON.stringify(errors));
  await b.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(`${passes.length} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0);
})();
