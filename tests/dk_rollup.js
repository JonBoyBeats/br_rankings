// The roll-up (2026-12-15, Jon via the hub; display only, college page). The sources paragraphs, the ownership
// paragraph, the three dropdowns and the private-repo line fold under one short line placed before them (nothing moves), collapsed by default and
// remembered. A dropdown off its default shows amber on the short line, and a red condition (not banked, not saved in
// this browser, storage full) shows red, both while collapsed. The full text is unchanged inside. The NBA page has no roll-up.
//   node tests/dk_rollup.js [root dir]
const { chromium } = require("playwright");
const path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture"), NFIX = path.join(__dirname, "nba_swap_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const GJ = ["Player\tTeam\tPos\tSalary\tOpp\tTTL Min\tPTs\tTov\tBLK\tSTL\tTRB\tAST\t3pt\tFPTs\tValue\tPRA\tFTP/MIN",
  "Milan Momcilovic\tUK\tF\t8600\tGRAM\t40\t12\t1\t0\t0\t5\t1\t2\t31.8\t37\t18\t1.06"].join("\n") + "\n";

(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }), pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|dk_nba_latest/, r => r.fulfill({ status: 404, body: "" }));
  await pg.route(/api\.github\.com/, r => r.fulfill({ status: 404, body: "{}" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector(".row"); await pg.evaluate(() => { document.getElementById("topSet").hidden = false; });
  const look = () => pg.evaluate(() => new Promise(res => setTimeout(() => { const d = document.getElementById("srcRoll"), s = d;
    res(d && { open: d.classList.contains("open"), hidden: d.hidden, sum: s.querySelector(".rollsum").textContent, warn: [...s.querySelectorAll(".warn")].map(x => x.textContent),
      bad: [...s.querySelectorAll(".bad")].map(x => x.textContent), inside: ["srcLine", "ownLine", "ownModelBox", "srcBankLine", "srcSaveLine"].every(id => document.getElementById(id).parentElement === d.parentElement && (d.compareDocumentPosition(document.getElementById(id)) & 4) && (d.classList.contains("open") || document.getElementById(id).hasAttribute("data-rolled"))),
      ownVis: document.getElementById("ownLine").checkVisibility(), sumVis: d.checkVisibility() }); }, 50)));

  let a = await look();
  check("college page: the short line before the five (both paragraphs, the dropdowns, the repo lines), each where it was and folded", a && a.inside, JSON.stringify(a));
  check("collapsed by default: the short line shows, the paragraphs don't", a && !a.open && a.sumVis && !a.ownVis, JSON.stringify(a));
  check("defaults: nothing amber or red", a && !a.warn.length && !a.bad.length, JSON.stringify(a));
  check("no sources: 'Sources: ours only'", a && /^Sources: ours only/.test(a.sum), a && a.sum);

  // sources loaded: the counts on the short line, the paragraph inside unchanged (blendLine's own text)
  await pg.evaluate(gj => { const f = new File([gj], "gj.tsv"), dt = new DataTransfer(); dt.items.add(f); const i = document.getElementById("srcFiles"); i.files = dt.files; i.dispatchEvent(new Event("change", { bubbles: true })); }, GJ);
  await pg.waitForFunction(() => BLEND && BLEND.sources && BLEND.sources.length, null, { timeout: 30000 });
  a = await look();
  const bl = await pg.evaluate(() => { const t = document.getElementById("srcLine").textContent; blendLine(); return [t, document.getElementById("srcLine").textContent]; });
  check("GJ loaded: 'Sources: GJ 1 matched'", /^Sources: GJ 1 matched/.test(a.sum), a.sum);
  check("the sources paragraph inside: exactly what blendLine writes", bl[0] === bl[1] && /^Sources loaded \(this browser only\): Gajewski 1 of 1 matched/.test(bl[0]), JSON.stringify(bl));

  // a dropdown off its default: amber, while collapsed
  await pg.evaluate(() => { const s = document.getElementById("fieldSrc"); s.value = "server"; s.dispatchEvent(new Event("change")); });
  a = await look();
  check("Field: server (non-default): amber on the collapsed line", !a.open && a.warn.includes("Field: server (previous)"), JSON.stringify(a));
  await pg.evaluate(() => { for (const [id, v] of [["ownModel", "va"], ["pujModel", "field"]]) { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event("change")); } });
  a = await look();
  check("the other two off default: amber too", a.warn.includes("Ownership: VA (previous)") && a.warn.includes("Pull Up Jumper field (previous)"), JSON.stringify(a.warn));
  await pg.evaluate(() => { for (const [id, v] of [["ownModel", "imp"], ["pujModel", "stack"], ["fieldSrc", "browser"]]) { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event("change")); } });
  a = await look();
  check("back on the defaults: none of the three amber", !a.warn.some(t => /\(previous\)/.test(t)), JSON.stringify(a.warn));

  // red conditions, while collapsed
  await pg.evaluate(() => srcBankLine(["Gajewski: not banked: no token (Sync, Private repo token)"]));
  a = await look();
  check("not banked: red on the collapsed line", !a.open && a.bad.some(t => /^Private repo: Gajewski: not banked/.test(t)), JSON.stringify(a.bad));
  await pg.evaluate(() => srcBankLine(["Gajewski: banked to private repo ✓"]));
  a = await look();
  check("banked: 'Private repo: banked ✓', not red", a.sum.includes("Private repo: banked ✓") && !a.bad.length, JSON.stringify(a));
  await pg.evaluate(() => { const e = document.getElementById("srcSaveLine"); e.hidden = false; e.textContent = "Couldn't save the source files in this browser (its storage is full)."; });
  a = await look();
  check("not saved in this browser: red", a.bad.includes("Not saved in this browser"), JSON.stringify(a.bad));
  await pg.evaluate(() => { const e = document.getElementById("storeBanner"); e.hidden = false; e.textContent = "Storage full"; });
  a = await look();
  check("storage full (the banner): red", a.bad.includes("Storage full"), JSON.stringify(a.bad));

  // the steps' paragraphs (the hub's addition): a long one folds under its first sentence, red parts stay on the line;
  // a short one shows whole; a headline div (the swap P&L) is the line; the writers' text unchanged inside
  const st = await pg.evaluate(() => new Promise(res => {
    const c = document.getElementById("cutStatus"), long = "Filled 12 of 15 entries in 6 contests; short: $500 High Five 0/1. " + "The caps leave it short. ".repeat(8);
    c.innerHTML = long + '<span class="bad">Max exposure blocked 3 seats.</span>';
    setTimeout(() => { const d = document.getElementById("cutStatusRoll"), s = d.querySelector(".rollsum"), a = { open: d.classList.contains("open"), short: d.hidden, next: c.nextElementSibling.id, sum: s.textContent,
        bad: [...s.querySelectorAll(".bad")].map(x => x.textContent), text: c.textContent, vis: c.checkVisibility() };
      c.textContent = "8 entries loaded.";
      setTimeout(() => { a.s2 = { short: d.hidden, vis: c.checkVisibility(), sumVis: d.checkVisibility() };
        const e = document.getElementById("swapEV"); e.hidden = false; e.innerHTML = '<div><b>P&amp;L +$75.75 expected</b> · range +$10.00 to +$65.00</div><div>Your 1 entry now: expected payout $57.60 on $15.00 in fees · in the money 100% of the time on average.</div>';
        setTimeout(() => { a.ev = document.querySelector("#swapEVRoll .rollsum").textContent; res(a); }, 30); }, 30); }, 30); }));
  check("a long Fill message: collapsed, its first sentence on the line", !st.open && !st.short && st.sum.startsWith("Filled 12 of 15 entries in 6 contests; short: $500 High Five 0/1.") && !st.vis, JSON.stringify(st));
  check("the status stays where it was (the Bank step right after it)", st.next === "stepBank", st.next);
  check("its red part on the collapsed line", st.bad.includes("Max exposure blocked 3 seats."), JSON.stringify(st.bad));
  check("the full text inside, as written", /The caps leave it short\. The caps/.test(st.text) && st.text.endsWith("Max exposure blocked 3 seats."), st.text);
  check("a short message: shown whole, no toggle", st.s2.short && st.s2.vis && !st.s2.sumVis, JSON.stringify(st.s2));
  check("the swap P&L: its headline is the line", st.ev === "P&L +$75.75 expected · range +$10.00 to +$65.00", st.ev);

  // open, remembered across a reload
  await pg.evaluate(() => { document.getElementById("topSet").hidden = false; }); await pg.click("#srcRoll .rollmore");
  a = await look();
  check("opened: the paragraphs show", a.open && a.ownVis, JSON.stringify(a));
  await pg.reload(); await pg.waitForSelector(".row"); await pg.evaluate(() => { document.getElementById("topSet").hidden = false; });
  a = await look();
  check("reloaded: still open", a.open, JSON.stringify(a));
  await pg.evaluate(() => { document.getElementById("topSet").hidden = false; }); await pg.click("#srcRoll .rollmore"); await pg.reload(); await pg.waitForSelector(".row"); await pg.evaluate(() => { document.getElementById("topSet").hidden = false; });
  a = await look();
  check("closed, reloaded: closed", !a.open, JSON.stringify(a));

  // the NBA page: untouched
  const np = await ctx.newPage();
  np.on("pageerror", e => errors.push("nba: " + e.message));
  await np.route(/fonts\.(googleapis|gstatic)|raw\.githubusercontent|espn/, r => r.abort());
  await np.route(/dk_nba_latest/, r => r.fulfill({ path: path.join(NFIX, "dk_nba_slate.json"), contentType: "application/json" }));
  await np.goto("file://" + path.join(ROOT, "dk.html") + "?sport=nba");
  await np.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0, null, { timeout: 30000 });
  const n = await np.evaluate(() => ({ roll: !!document.querySelector(".roll, [data-rolled]"), par: document.getElementById("ownLine").hasAttribute("data-rolled") ? "DETAILS" : document.getElementById("ownLine").parentElement.tagName }));
  check("NBA page: no roll-up, the lines where they were", !n.roll && n.par !== "DETAILS", JSON.stringify(n));
  check("no page errors", !errors.length, JSON.stringify(errors));
  await b.close();
  passes.forEach(p => console.log("ok   " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed"); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
