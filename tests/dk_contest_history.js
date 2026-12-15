// The contest library on the page (2026-12-15): an entries-file contest that isn't on the slate's lobby list takes its
// size and payouts from analysis/<sport>/dk/contest_library.json (scripts/dk_contest_library.py), by name without
// (Early)/(Night) and fee, and is cut, filled and exported like a listed one; a contest with no table gets one from its
// type (double up, triple up, 50-50, winner take all); ambiguous keys, another slate's rows and no match stay unlisted.
//   node tests/dk_contest_history.js        (exits 1 on any failure)
const { chromium } = require("playwright");
const path = require("path");
const ROOT = path.join(__dirname, ".."), FIX = path.join(__dirname, "dk_fixture");
const morning = require(path.join(FIX, "dk_cbb_morning.json"));
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const PUJ = [[1, 1, 150], [2, 2, 100], [3, 3, 75], [4, 4, 50], [5, 5, 40], [6, 7, 30], [8, 9, 12.5]];
const LIB = { contests: {
  "cbb $500 pull up jumper|15.00": { ambiguous: false, name: "CBB $500 Pull Up Jumper", entry_fee: 15, size: 39, max_per_user: 3, prizes: 500, payouts: PUJ, seen_at: "2026-12-14T16:23:40+00:00" },
  "cbb $5 double up|5.00": { ambiguous: false, name: "CBB $5 Double Up", entry_fee: 5, size: 23, max_per_user: 1, prizes: 100, payouts: null, seen_at: "2026-12-14T16:23:40+00:00" },
  "cbb $50 double up|50.00": { ambiguous: true, name: "CBB $50 Double Up", entry_fee: 50, size: 22, max_per_user: 1, prizes: 1000, payouts: null },
  "cbb $100 and-one|1.00": { ambiguous: false, name: "CBB $100 And-One", entry_fee: 1, size: 118, max_per_user: 3, prizes: 100, payouts: [[1, 1, 20], [2, 20, 4]] } } };
(async () => {
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1100, height: 900 } });
  await pg.addInitScript(() => { let t = 4242; Math.random = () => { t = (t + 0x6D2B79F5) >>> 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; });
  await pg.addInitScript(() => { try { localStorage.setItem("dkcbb:nb", "false"); } catch (e) {} });
  const errors = []; pg.on("pageerror", e => errors.push(e.message)); pg.on("dialog", d => d.accept());
  for (const m of ["click", "fill", "selectOption"]) {
    const orig = pg[m].bind(pg);
    pg[m] = async (sel, ...a) => { await pg.evaluate(q => { try { const el = document.querySelector(q), sec = el && el.closest("section.step"); if (sec && sec.hidden) showStep(sec.dataset.step);
      for (let d = el && el.closest("details"); d; d = d.parentElement && d.parentElement.closest("details")) d.open = true; } catch (e) {} }, sel).catch(() => {}); return orig(sel, ...a); };
  }
  let lib = LIB;
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const f of ["dk_cbb_morning", "dk_cbb_field", "cbb_news", "dk_cbb_teams", "bank_noise", "dk_cbb_own_va"])
    await pg.route(new RegExp(f), r => r.fulfill({ path: path.join(FIX, f + ".json"), contentType: "application/json" }));
  await pg.route(/contest_library\.json/, r => lib ? r.fulfill({ body: JSON.stringify(lib), contentType: "application/json" }) : r.fulfill({ status: 404, body: "" }));
  const latestDoc = { generated_at: "2026-11-16T21:23:40Z", slates: morning.slates.map(s => ({ draft_group_id: s.draft_group_id, start: s.start, contests: s.contests, contests_at: s.contests_at })) };
  await pg.route(/dk_cbb_latest/, r => r.fulfill({ body: JSON.stringify(latestDoc), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json/, r => r.fulfill({ status: 404, body: "" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector(".row");
  const libUrl = await pg.evaluate(() => CLIB && Object.keys(CLIB.contests).length);
  check("the library loads with the page", libUrl === 4, String(libUrl));

  const ENTRY = "Entry ID,Contest Name,Contest ID,Entry Fee,G,G,G,F,F,F,UTIL,UTIL,,Instructions";
  const rows = [[1, "CBB $1.25K And-One", 197791874, "$1"], [2, "CBB $1.25K And-One", 197791874, "$1"],
    [3, "CBB $500 Pull Up Jumper (Night)", 555001, "$15"], [4, "CBB $500 Pull Up Jumper (Night)", 555001, "$15"], [5, "CBB $500 Pull Up Jumper (Night)", 555001, "$15"],
    [6, "CBB $5 Double Up", 555002, "$5"], [7, "CBB $5 Double Up", 197791879, "$5"], [8, "CBB $50 Double Up", 555003, "$50"],
    [10, "Some Other Contest", 111, "$3"]].map(r => [9000000000 + r[0]].concat(r.slice(1)).concat(["", "", "", "", "", "", "", ""]));
  rows.push([9000000009, "CBB $100 And-One", 555004, "$1", "A Player (99999901)", "B Player (99999902)", "", "", "", "", "", ""]);   // another slate's picks
  const csv = [ENTRY].concat(rows.map((r, i) => r.concat(["", i === 0 ? "1. Locate the player" : ""]).join(","))).join("\r\n") + "\r\n";
  await pg.setInputFiles("#entriesFile", { name: "DKEntries_test.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await pg.waitForFunction(() => /entries loaded/.test(document.getElementById("cutStatus").textContent));
  const st = await pg.evaluate(() => ({ msg: $("cutStatus").textContent, ns: entriesN(), note: ($("unlisted") || {}).textContent || "",
    hist: [...document.querySelectorAll("#entriesBox [data-hist]")].map(x => x.closest("tr").cells[0].textContent),
    ttab: [...document.querySelectorAll("#entriesBox [data-ttable]")].map(x => x.closest("tr").cells[0].textContent),
    c1: contestOf("555001"), c2: contestOf("555002"), c7: contestOf("197791879"), c3: contestOf("555003"), c4: contestOf("555004") }));
  check("history: the unlisted PUJ takes the library's size, cap and payouts, its id and file name, marked from history",
    st.c1 && st.c1.size === 39 && st.c1.max_per_user === 3 && JSON.stringify(st.c1.payouts) === JSON.stringify(PUJ) && st.c1.id === 555001 &&
    st.c1.name === "CBB $500 Pull Up Jumper (Night)" && st.c1.from_history && st.hist.length === 2 && /Pull Up Jumper/.test(st.hist[0]), JSON.stringify(st));
  check("history: an unlisted double up gets its table from the type (pool 100 / 2x $5 = top 10 win $10)", st.c2 && JSON.stringify(st.c2.payouts) === "[[1,10,10]]" && st.c2.type_table, JSON.stringify(st.c2));
  check("type table: a listed double up with no table gets one too (pool 200 / $10 = top 20)", st.c7 && JSON.stringify(st.c7.payouts) === "[[1,20,10]]" && st.c7.type_table && !st.c7.from_history, JSON.stringify(st.c7));
  check("history: entries counted for the filled contests", st.ns["555001"] === 3 && st.ns["555002"] === 1 && st.ns["197791879"] === 1 && st.ns["197791874"] === 2, JSON.stringify(st.ns));
  check("history: an ambiguous key, another slate's row and no match stay unlisted and named", !st.c3 && !st.c4 &&
    /CBB \$50 Double Up \(1 entry, id 555003\)/.test(st.note) && /CBB \$100 And-One \(1 entry, id 555004\)/.test(st.note) && /Some Other Contest \(1 entry, id 111\)/.test(st.note) &&
    !/555001|555002/.test(st.note), st.note);
  check("history: the load message counts them", /10 entries loaded \(4 in contests filled from history\) \(3 in contests not on this slate's list\)/.test(st.msg), st.msg);
  // Check now (the mirror recheck replaces the slate's list): the history contests come back with it
  const re = await pg.evaluate(async () => { await refreshContests(); return { c1: !!contestOf("555001"), c2: !!contestOf("555002"), ns: entriesN() }; });
  check("history: the mirror recheck keeps them", re.c1 && re.c2 && re.ns["555001"] === 3, JSON.stringify(re));
  // bank, cut, fill, export: the history contests are entered like listed ones
  await pg.evaluate(() => { runVariants = async () => "(variants skipped by the test)"; });
  await pg.fill("#bankN", "120"); await pg.click("#bankDraw");
  await pg.waitForFunction(() => /^Banked|bad/.test(document.getElementById("buildStatus").textContent), null, { timeout: 300000 });
  await pg.fill("#cutKeep", "60"); await pg.fill("#cutPct", "25"); await pg.fill("#cutNights", "300");
  await pg.click("#cutRun");
  await pg.waitForFunction(() => /^Cut |failed/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  const cut = await pg.evaluate(() => ({ msg: $("cutStatus").textContent, cs: CUT && CUT.contests }));
  check("cut: the history contests are in the cut", cut.cs && ["555001", "555002", "197791879", "197791874"].every(x => cut.cs.includes(x)), JSON.stringify(cut));
  await pg.fill("#nSims", "500");
  await pg.click("#pfRun");
  await pg.waitForFunction(() => /Portfolios from|failed|Filled/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  const pf = await pg.evaluate(() => ({ msg: $("cutStatus").textContent, n: Object.fromEntries(Object.entries(PF).map(([k, v]) => [k, v.length])) }));
  check("fill: each history contest gets its entries", pf.n["555001"] === 3 && pf.n["555002"] === 1 && pf.n["197791879"] === 1 && pf.n["197791874"] === 2 && !pf.n["555003"] && !pf.n["555004"], JSON.stringify(pf));
  await pg.evaluate(() => { $("pfExport").disabled = false; syncBuild = function () {}; });
  const [dl] = await Promise.all([pg.waitForEvent("download"), pg.click("#pfExport")]);
  const out = require("fs").readFileSync(await dl.path(), "utf8").trim().split(/\r\n/).slice(1).map(l => l.split(","));
  const by = {}; out.forEach(r => { by[r[2]] = (by[r[2]] || 0) + 1; });
  check("export: the history contests' rows written with lineups, the unlisted ones left out (kept on DK as they are)",
    by["555001"] === 3 && by["555002"] === 1 && by["197791879"] === 1 && by["197791874"] === 2 && !by["555003"] && !by["555004"] && !by["111"] &&
    out.every(r => r.slice(4, 12).every(x => x)), JSON.stringify(by));
  // no library (the file missing or unreadable): exactly as before, the contest unlisted
  lib = null;
  await pg.reload(); await pg.waitForSelector(".row");
  const nolib = await pg.evaluate(() => ({ clib: CLIB, c1: !!contestOf("555001"), note: ($("unlisted") || {}).textContent || "", c7: (contestOf("197791879") || {}).payouts }));
  check("no library: the PUJ stays unlisted and named (type tables still apply)", nolib.clib === null && !nolib.c1 && /Pull Up Jumper \(Night\) \(3 entries, id 555001\)/.test(nolib.note), JSON.stringify(nolib).slice(0, 400));
  check("no page errors", !errors.length, errors.join("; "));
  await b.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed"); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
