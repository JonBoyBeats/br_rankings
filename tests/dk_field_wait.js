// The field's view built in the browser (2026-12-12): a step that reads the field or the ownership waits for the build. Gajewski
// loaded and FILL / CUT pressed at once: the click is held ("Waiting for the field's view… N%") and runs, once, on the browser's
// field and the field's-view ownership. Fixture slate (11-16) dated 12-12, the server's field file with params.fv on, the
// mirror's VA file with the fv set, made-up Gajewski points (fp_dk x 1 + 0.25 sin: no paid data). Also: Field: Server (previous).
//   node tests/dk_field_wait.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const COEF = { c0: -26.704, b: { chalk_team: 0.498, big: 4.124, val_gj: 5.219, ou_c: 0.1318 }, from: 10, chalk: 15, big_pts: 10.0,
               layers: { gap: false, outlier: true, keep: 0.4, floor_from: 3.0, floor_coef: 1.5 }, version: "own-2026-12-12-field-view" };

(async () => {
  const morning = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_morning.json")));
  morning.slates.forEach(s => { s.day = "2026-12-12"; s.locked = false; });
  const field = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_field.json")));
  Object.values(field.slates).forEach(s => { s.own_raw = Object.assign({}, s.own); s.params = Object.assign({}, s.params, { fv: { on: true, coef: COEF } }); });
  const va = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_own_va.json"))); va.fv = COEF;
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "fvwait-")), { viewport: { width: 1440, height: 1000 } });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  const json = (r, d) => r.fulfill({ body: JSON.stringify(d), contentType: "application/json" });
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/dk_cbb_morning/, r => json(r, morning));
  await pg.route(/dk_cbb_field/, r => json(r, field));
  await pg.route(/dk_cbb_own_va\.json/, r => json(r, va));
  for (const [re, f] of [[/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]]) await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation/, r => r.fulfill({ status: 404, body: "" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  const before = await pg.evaluate(() => ({ fvb: !!fieldDoc.slates[String(slate.draft_group_id)].fvb, busy: FVB.busy }));
  check("no Gajewski file: the server's field, nothing building", !before.fvb && !before.busy, JSON.stringify(before));

  // what each step's own handler saw when it ran (a listener after the page's: it runs only if the click got through)
  const now = await pg.evaluate(() => {
    window.SEEN = [];
    ["pfRun", "cutRun"].forEach(id => $(id).addEventListener("click", () => { const F = fieldDoc.slates[String(slate.draft_group_id)];
      SEEN.push({ id: id, fvb: !!F.fvb, version: VAINFO.version, busy: FVB.busy, own: Object.assign({}, fieldOf().own) }); }));
    const hd = "Player\tTeam\tSalary\tTTL Min\tFPTs";
    const txt = [hd].concat(rows.filter(r => r.fp_dk != null).map((r, i) => [r.name, r.team, r.salary, r.min == null ? 20 : r.min, Math.max(0, Math.round(100 * r.fp_dk * (1 + 0.25 * Math.sin(i))) / 100)].join("\t"))).join("\n") + "\n";
    localStorage.setItem(blendKey(), JSON.stringify([{ name: "gajewski.tsv", text: txt, at: "2026-12-12T00:00:00Z" }]));
    blendLoad();
    $("pfRun").click(); $("cutRun").click(); $("pfRun").click();        // pressed at once, FILL twice
    return { seen: SEEN.length, label: $("pfRun").textContent, busy: FVB.busy };
  });
  check("FILL / CUT pressed right after the Gajewski file: held while the field builds, the button says so", now.seen === 0 && !!now.busy && /^Waiting for the field's view/.test(now.label), JSON.stringify(now));
  await pg.waitForFunction(() => window.SEEN.length >= 2, null, { timeout: 600000, polling: 500 });
  await pg.waitForTimeout(1500);
  const done = await pg.evaluate(() => ({ seen: SEEN, label: $("pfRun").textContent, F: fieldDoc.slates[String(slate.draft_group_id)].fvb, own: Object.assign({}, fieldOf().own) }));
  const fill = done.seen.filter(x => x.id === "pfRun"), cut = done.seen.filter(x => x.id === "cutRun");
  check("each ran once when the build was in (FILL pressed twice: once)", fill.length === 1 && cut.length === 1, JSON.stringify(done.seen.map(x => x.id)));
  check("FILL and CUT ran on the browser's field and the field's-view ownership", done.seen.every(x => x.fvb && x.version === "own-2026-12-12-field-view" && !x.busy), JSON.stringify(done.seen.map(x => [x.id, x.fvb, x.version, x.busy])));
  check("... the ownership shown after the build", done.seen.every(x => JSON.stringify(x.own) === JSON.stringify(done.own)));
  check("the button's label back", done.label === "FILL", done.label);

  // a click with the build in: straight through; Field: Server (previous) puts the server's field back, with no wait
  const after = await pg.evaluate(() => { SEEN.length = 0; $("pfRun").click(); const a = SEEN.length;
    $("fieldSrc").value = "server"; $("fieldSrc").dispatchEvent(new Event("change")); $("pfRun").click();
    const b = SEEN[SEEN.length - 1]; $("fieldSrc").value = "browser"; $("fieldSrc").dispatchEvent(new Event("change"));
    return { a: a, n: SEEN.length, srv: b && b.fvb, busy: FVB.busy, back: !!fieldDoc.slates[String(slate.draft_group_id)].fvb }; });
  check("with the build in, FILL runs at once", after.a === 1, JSON.stringify(after));
  check("Field: Server (previous): FILL at once on the server's field; back to the browser's from the cache, no rebuild", after.n === 2 && after.srv === false && !after.busy && after.back, JSON.stringify(after));
  check("no page errors", !errors.length, JSON.stringify(errors));
  await ctx.close();
  passes.forEach(p => console.log("ok   " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
