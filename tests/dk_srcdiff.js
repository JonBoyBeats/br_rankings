// The source-update panel's page test (2026-11-30): load a Gajewski-style file, then a newer one (made-up numbers on the
// 2026-11-16 fixture slate: no paid data in this public repo). The panel lists the flip to 0 first, then the big move,
// skips the unchanged player, highlights a player in the entries, counts the headline, puts a dot on Fill, survives a
// reload, says "no changes" for an identical file, and dismisses.
//
//   node tests/dk_srcdiff.js
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const B = require("../dk_blend.js");

const ROOT = path.join(__dirname, ".."), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srcdiff-"));
const head = "Player\tTeam\tPos\tSalary\tOpp\tTTL Min\tFPTs";
const v1 = path.join(tmp, "gajewski_v1.tsv"), v2 = path.join(tmp, "gajewski_v2.tsv"), v2b = path.join(tmp, "gajewski_v2_again.tsv");
fs.writeFileSync(v1, [head, "Milan Momcilovic\tUK\tF\t8600\tGRAM\t30\t31.8", "Malachi Moreno\tUK\tF\t8200\tGRAM\t28\t26.0", "Ousmane N'Diaye\tUK\tF\t5300\tGRAM\t20\t21.7"].join("\n") + "\n");
fs.writeFileSync(v2, [head, "Milan Momcilovic\tUK\tF\t8600\tGRAM\t30\t24.0", "Malachi Moreno\tUK\tF\t8200\tGRAM\t0\t0", "Ousmane N'Diaye\tUK\tF\t5300\tGRAM\t20\t21.7"].join("\n") + "\n");
fs.copyFileSync(v2, v2b);
const A = "44942812", M = "44942816", N = "44942846";

// the comparison itself, no page
const rowsNoPage = [{ id: A, name: "Milan Momcilovic", team: "UK", salary: 8600, min: 30, fp_dk: 28 }, { id: M, name: "Malachi Moreno", team: "UK", salary: 8200, min: 28, fp_dk: 25 },
                    { id: N, name: "Ousmane N'Diaye", team: "UK", salary: 5300, min: 20, fp_dk: 20 }];
const c = B.compare(rowsNoPage, [{ name: "gajewski_v2.tsv", text: fs.readFileSync(v2, "utf8"), at: "2" }], "gajewski", { name: "gajewski_v1.tsv", text: fs.readFileSync(v1, "utf8"), at: "1" });
check("compare: the flip first, then the big move, the unchanged one left out", c.rows.length === 2 && c.rows[0].id === M && c.rows[0].flip === "out" && c.rows[1].id === A && !c.rows[1].flip, JSON.stringify(c.rows.map(x => [x.id, x.flip])));
check("compare: counts (1 out, 0 back, 1 big)", c.out === 1 && c.back === 0 && c.big === 1, JSON.stringify([c.out, c.back, c.big]));
check("compare: old -> new minutes and points", c.rows[0].minOld === 28 && c.rows[0].minNew === 0 && c.rows[1].fpOld === 31.8 && c.rows[1].fpNew === 24);
check("compare: no previous -> first", B.compare(rowsNoPage, [{ name: "g.tsv", text: fs.readFileSync(v1, "utf8") }], "gajewski", null).first === true);
check("compare: identical text (line endings aside) -> identical", B.compare(rowsNoPage, [{ name: "g.tsv", text: fs.readFileSync(v1, "utf8").replace(/\n/g, "\r\n") }], "gajewski", { name: "g.tsv", text: fs.readFileSync(v1, "utf8") }).identical === true);

(async () => {
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = []; pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json/, r => r.fulfill({ status: 404, body: "" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector(".row");
  await pg.setInputFiles("#srcFiles", [v1]);
  await pg.waitForFunction(() => !$("srcLine").hidden);
  const p1 = await pg.evaluate(() => ({ hidden: $("srcDiff").hidden, txt: $("srcDiff").textContent }));
  check("first load: 'first load today - nothing to compare'", !p1.hidden && /first load today/.test(p1.txt), JSON.stringify(p1));
  // tonight's work: a bank of two lineups, Moreno in one entered lineup, Momcilovic only in the bank
  await pg.evaluate(([a, m, n]) => {
    const other = rows.filter(r => ![a, m, n].includes(r.id)).slice(0, 7).map(r => r.id);
    BANK = { lineups: [{ ids: [m].concat(other), slots: [] }, { ids: [a].concat(other), slots: [] }], tags: [["t"], ["t"]], tagRules: {}, groups: {}, ruleLog: [], test: {} };
    CUT = { keep: [0, 1], rounds: [], settings: {}, bankN: 2 }; PF = { c1: [0] };
  }, [A, M, N]);
  await pg.setInputFiles("#srcFiles", [v2]);
  await pg.waitForFunction(() => /update:/.test($("srcDiff").textContent));
  const p2 = await pg.evaluate(() => { renderSteps(); const trs = Array.from(document.querySelectorAll("#srcDiff tr[data-id]"));
    return { ids: trs.map(t => t.dataset.id), act: trs.map(t => t.classList.contains("sdact")), cells: trs.map(t => t.textContent), badge: $("srcDiff").querySelector(".sdbadge").textContent,
             head: $("srcDiff").textContent, line: $("srcLine").textContent, dot: !!document.querySelector('#stepBar [data-step="fill"] .srcdot') }; });
  check("panel rows: the flip to 0 first, the big move next, the unchanged player absent", JSON.stringify(p2.ids) === JSON.stringify([M, A]), JSON.stringify(p2.ids));
  check("panel: 'now OUT' and old -> new minutes on the flip", /now OUT/.test(p2.cells[0]) && /28 → 0/.test(p2.cells[0]), p2.cells[0]);
  check("headline: 1 now OUT (1 in your entries), 1 big move", /Gajewski update: 1 now OUT \(1 in your entries\), 1 big move/.test(p2.badge), p2.badge);
  check("headline also on the sources line", /Gajewski update: 1 now OUT/.test(p2.line), p2.line);
  check("panel title: changes since your last Gajewski load", /Changes since your last Gajewski load \(loaded .+ → .+\)/.test(p2.head), p2.head);
  check("highlight: both are in the kept pool (Moreno also entered)", p2.act[0] === true && p2.act[1] === true, JSON.stringify(p2.act));
  check("exposure: entries 100% for Moreno, 0% for Momcilovic", /100%$/.test(p2.cells[0]) && /0%$/.test(p2.cells[1]), JSON.stringify(p2.cells));
  check("a dot on Fill: a changed player is in the entries", p2.dot);
  check("the redraw reminder", /redraw or re-check/.test(p2.head));
  // survives a reload (once the write has landed: from 2026-12-14 the files and the panel are kept in IndexedDB, asynchronously)
  await pg.waitForFunction(async () => ((await idbGet(srcDiffKey())) || { src: {} }).src.gajewski === "diff");
  await pg.reload(); await pg.waitForSelector(".row");
  const p3 = await pg.evaluate(() => ({ hidden: $("srcDiff").hidden, rows: document.querySelectorAll("#srcDiff tr[data-id]").length }));
  check("a reload keeps the panel", !p3.hidden && p3.rows === 2, JSON.stringify(p3));
  // the same file again: no changes
  await pg.setInputFiles("#srcFiles", [v2b]);
  await pg.waitForFunction(() => /no changes/.test($("srcDiff").textContent));
  check("identical file: 'no changes', no rows", (await pg.evaluate(() => document.querySelectorAll("#srcDiff tr[data-id]").length)) === 0);
  // dismiss
  await pg.click("#srcDiff .sddismiss");
  check("dismiss hides it", await pg.evaluate(() => $("srcDiff").hidden));
  await pg.reload(); await pg.waitForSelector(".row");
  check("dismissed stays dismissed after a reload", await pg.evaluate(() => $("srcDiff").hidden));
  await pg.evaluate(() => { document.getElementById("topSet").hidden = false; }); await pg.click("#srcClear");
  check("Clear sources forgets the previous files too", (await pg.evaluate(async () => (await bigAll("dkcbb-src:")).length + (await bigAll("dkcbb-srcprev:")).length + (await bigAll("dkcbb-srcdiff:")).length)) === 0);
  check("no page errors", !errors.length, errors.join("; "));
  await b.close();
  passes.forEach(p => console.log("ok   " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
