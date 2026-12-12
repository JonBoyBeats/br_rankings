// Source files with this browser's storage full (2026-12-12, the hub: Jon loaded RotoWire after Gajewski on 157997, the bank
// said banked, and the RW column stayed empty; srcIngest's save failed silently and the blend reread the old files). On the
// fixture slate: Gajewski loaded and saved; storage filled to the quota; RotoWire loaded: it is used (the blend has both, the
// RW minutes column shows him) and a red line says it couldn't be saved; Clear drops it; with room again, a load saves as before.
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

  const look = () => pg.evaluate(() => { const r = rows.find(x => x.name === "Milan Momcilovic"), per = BLEND && BLEND.per && BLEND.per[r.id];
    renderPlayers(); const el = [...document.querySelectorAll("#players .row")].find(x => x.textContent.indexOf("Milan Momcilovic") >= 0);
    let stored = []; try { stored = JSON.parse(localStorage.getItem(blendKey()) || "[]").map(f => f.name); } catch (e) {}
    return { srcs: BLEND ? BLEND.sources.map(x => x.source) : [], rwMin: per && per.rotowire ? per.rotowire.min : null, cells: el ? [...el.querySelectorAll(".col-msrc")].map(c => c.textContent) : [],
             line: $("srcSaveLine").hidden ? "" : $("srcSaveLine").textContent, stored }; });
  await pg.evaluate(t => srcIngest([{ name: "gj.tsv", text: t }]), GJ);
  const a = await look();
  check("Gajewski loads and saves; no red line", a.srcs.join() === "gajewski" && a.stored.length === 1 && a.line === "", JSON.stringify(a));
  const filled = await pg.evaluate(() => { let i = 0, err = null;      // big blocks, then smaller, down to one character: no room left at all
    for (let sz = 256 * 1024; sz >= 1; sz = Math.floor(sz / 4)) { const blk = "x".repeat(sz);
      for (;;) { try { localStorage.setItem("junk" + i, blk); i++; } catch (e) { err = e.name; break; } } }
    return { i, err }; });
  check("the fixture fills this browser's storage to the quota", !!filled.err, JSON.stringify(filled));
  await pg.evaluate(t => srcIngest([{ name: "rotowire.csv", text: t }]), RW);
  const c = await look();
  check("storage full: RotoWire is used all the same (the blend has both, his RW minutes 27 in the column)",
        c.srcs.join() === "gajewski,rotowire" && c.rwMin === 27 && c.cells.indexOf("27") >= 0, JSON.stringify(c));
  check("storage full: a red line says the files couldn't be saved (this visit only); storage still holds the old file", /Couldn't save the source files/.test(c.line) && c.stored.length === 1, JSON.stringify(c));
  await pg.click("#srcClear").catch(() => pg.evaluate(() => $("srcClear").click()));
  const d = await look();
  check("Clear drops the files kept in memory too", d.srcs.length === 0, JSON.stringify(d));
  await pg.evaluate(() => { for (let i = 0; i < 2000; i++) localStorage.removeItem("junk" + i); });
  await pg.evaluate(([g, r]) => { srcIngest([{ name: "gj.tsv", text: g }]); srcIngest([{ name: "rotowire.csv", text: r }]); }, [GJ, RW]);
  const e = await look();
  check("with room again: both load and save, the red line gone", e.srcs.join() === "gajewski,rotowire" && e.stored.length === 2 && e.line === "", JSON.stringify(e));
  check("no page errors", errors.length === 0, JSON.stringify(errors));
  await b.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(`${passes.length} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0);
})();
