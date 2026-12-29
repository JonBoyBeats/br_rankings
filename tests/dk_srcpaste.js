// Paste Gajewski (2026-12-02): the pasted sheet goes through the same path as a loaded Gajewski file. Made-up rows on the
// fixture slate: the blend picks it up as Gajewski, spreadsheet filler rows ("0", #VALUE!) are dropped before it is kept,
// a paste without tabs is refused with a message, and the file upload still works.
//
//   node tests/dk_srcpaste.js
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");

const ROOT = path.join(__dirname, ".."), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const HEAD = "Player\tTeam\tPos\tSalary\tOpp\tTTL Min\tPTs\tTov\tBLK\tSTL\tTRB\tAST\t3pt\tFPTs\tValue\tPRA\tFTP/MIN";
const GJ = [HEAD, "Milan Momcilovic\tUK\tF\t8600\tGRAM\t30\t12\t1\t0\t0\t5\t1\t2\t31.8\t37\t18\t1.06",
  "Ousmane N'Diaye\tUK\tF\t5300\tGRAM\t20\t8\t1\t0\t0\t4\t1\t0\t21.7\t40\t13\t1.08",
  "0\t\t\t\t\t0\t\t0\t\t0\t\t\t\t0\t\t#VALUE!\t0", "0\t0\t0\t0\t0\t0\t0\t0\t0\t0\t0\t0\t0\t0\t\t0\t0"].join("\n");

(async () => {
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errors = []; pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json/, r => r.fulfill({ status: 404, body: "" }));
  await pg.route(/api\.github\.com/, r => r.fulfill({ status: 404, body: "{}" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector(".row");

  check("the paste box starts hidden", await pg.evaluate(() => $("srcPasteBox").hidden));
  await pg.evaluate(() => { document.getElementById("topSet").hidden = false; }); await pg.click("#srcPasteBtn");
  check("Paste Gajewski opens the box", await pg.evaluate(() => !$("srcPasteBox").hidden && $("srcPasteBox").offsetWidth > 0));

  // no tabs (a mangled paste): refused, said so, nothing kept
  await pg.fill("#srcPasteText", GJ.replace(/\t/g, "  "));
  await pg.click("#srcPasteGo");
  const bad = await pg.evaluate(() => ({ m: $("srcPasteMsg").textContent, open: !$("srcPasteBox").hidden, n: blendFiles().length }));
  check("a paste without tabs is refused with a message", /Couldn't read it/.test(bad.m) && bad.open && bad.n === 0, JSON.stringify(bad));

  await pg.fill("#srcPasteText", GJ);
  await pg.click("#srcPasteGo");
  const ok = await pg.evaluate(() => { const f = blendFiles(); return { n: f.length, name: f[0] && f[0].name, text: f[0] && f[0].text,
    src: BLEND && BLEND.sources, open: !$("srcPasteBox").hidden, ta: $("srcPasteText").value, lab: f[0] && DKBlend.labelOf(f[0].name, DKBlend.readSource(f[0].text)) }; });
  check("the paste is kept as one Gajewski file", ok.n === 1 && ok.lab === "gajewski" && /^gajewski_.*_paste\.tsv$/.test(ok.name), JSON.stringify(ok));
  check("filler rows dropped, header and players kept", ok.text && !/#VALUE!/.test(ok.text) && ok.text.split("\n").filter(Boolean).length === 3 && ok.text.startsWith("Player\tTeam"), ok.text);
  check("the blend reads it (Gajewski loaded)", JSON.stringify(ok.src || "").indexOf("gajewski") >= 0, JSON.stringify(ok.src));
  check("the box closes and clears", !ok.open && ok.ta === "");
  const blended = await pg.evaluate(() => { const r = rows.find(x => x.name === "Milan Momcilovic"); return r && BLEND.per[r.id] && BLEND.per[r.id].gajewski; });
  check("a pasted player matches with his numbers", blended && blended.fp === 31.8, JSON.stringify(blended));

  // a second paste replaces the first Gajewski (as a newer file does), the change panel sees the diff
  await pg.evaluate(() => { document.getElementById("topSet").hidden = false; }); await pg.click("#srcPasteBtn");
  await pg.fill("#srcPasteText", GJ.replace("31.8", "34.0"));
  await pg.click("#srcPasteGo");
  const two = await pg.evaluate(() => ({ n: blendFiles().length, d: store(srcDiffKey()) || {} }));
  check("a newer paste replaces the old Gajewski, update panel told", two.n === 1 && two.d.src && two.d.src.gajewski === "diff", JSON.stringify(two));

  // the file upload still goes through the same path
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srcpaste-")), gj = path.join(tmp, "gajewski.tsv");
  fs.writeFileSync(gj, GJ.replace("31.8", "35.0") + "\n");
  await pg.setInputFiles("#srcFiles", [gj]);
  await pg.waitForFunction(() => blendFiles()[0] && blendFiles()[0].name === "gajewski.tsv");
  check("the file upload still loads", await pg.evaluate(() => blendFiles().length === 1 && /35\.0/.test(blendFiles()[0].text)));
  check("no page errors", !errors.length, errors.join(" | "));

  await b.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
