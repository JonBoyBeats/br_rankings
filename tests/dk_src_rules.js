// The source rules on the page (2026-12-15, Jon; versions.csv proj-2026-12-15-src-rules; DKBlend.rulesOne). On the saved slate
// (tests/dk_fixture, the 2026-11-16 slate: before SRC_RULES.from, so the test moves the start back to reach it) with a made-up
// Gajewski file: GJ 0 on an untagged 15+ starter is X with the news check, out of the pool, Proj 0; one tap brings him back
// with Proj ours (rule 6); GJ 6-15 -> GJ minutes x our rate; GJ 15+ -> the median; a Mark out on the GJ-0 player refits no
// teammate, on a GJ-playing one it does (rule 7); the build records the rules and counts only (src_rules); Source rules: blend (previous)
// puts the old blend back; before SRC_RULES.from the page is unchanged.
//   node tests/dk_src_rules.js [root dir]
const { chromium } = require("playwright");
const path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const H = "Player\tTeam\tPos\tSalary\tOpp\tTTL Min\tPTs\tTov\tBLK\tSTL\tTRB\tAST\t3pt\tFPTs\tValue\tPRA\tFTP/MIN";
const GJ = [H, "Jaquay Randolph\tPORST\tG\t7800\tX\t0\t0\t0\t0\t0\t0\t0\t0\t0\t0\t0\t0",
  "Amani Hansberry\tVT\tF\t8500\tX\t10\t5\t0\t0\t0\t2\t1\t0\t12.0\t1.4\t8\t1",
  "Ben Hammond\tVT\tG\t8700\tX\t30\t15\t1\t0\t1\t4\t4\t2\t40.0\t4.6\t23\t1"].join("\n") + "\n";
const near = (a, b) => Math.abs(a - b) < 0.02;

(async () => {
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com/, r => r.fulfill({ status: 404, body: "{}" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector(".row");
  await pg.evaluate(gj => { const f = new File([gj], "gajewski.tsv"), dt = new DataTransfer(); dt.items.add(f); const i = document.getElementById("srcFiles"); i.files = dt.files; i.dispatchEvent(new Event("change", { bubbles: true })); }, GJ);
  await pg.waitForFunction(() => BLEND && BLEND.sources && BLEND.sources.length, null, { timeout: 30000 });
  const snap = () => pg.evaluate(() => { const by = n => rows.find(r => r.name === n), P = n => { const r = by(n); return { id: r.id, min: r.min, fp: r.fp_dk, proj: proj(r), ours: projOurs(r), deepOut: !!r.deepOut, usable: usable(r), rule: BLEND && BLEND.rule[r.id], flag: !!(BLEND && BLEND.flag[r.id]), ms: minScale[r.id] || 1 }; };
    return { on: rulesOn(), rules: !!(BLEND && BLEND.rules), R: P("Jaquay Randolph"), A: P("Amani Hansberry"), B: P("Ben Hammond"), sum: srcRulesSummary() }; });

  let s = await snap();
  check("before SRC_RULES.from (the 11-16 slate): the blend, as before", !s.on && !s.rules && s.R.usable && !s.R.rule, JSON.stringify(s.R));
  check("before: Randolph (ours 32, GJ 0) the old in/out split, Proj 0, in the pool", near(s.R.proj, 0) && !s.R.deepOut, JSON.stringify(s.R));
  await pg.evaluate(() => { SRC_RULES.from = "2026-11-01"; ["Jaquay Randolph", "Amani Hansberry", "Ben Hammond"].forEach(n => { rows.find(r => r.name === n).gp = 10; }); blendLoad(); renderPlayers(); });     // 5+ games (the fixture's early season has fewer)
  s = await snap();
  check("rules on: Randolph, untagged, ours 15+, GJ 0 -> X with the news check, out of the pool by default", s.rules && s.R.rule === "x" && s.R.flag && s.R.deepOut && !s.R.usable, JSON.stringify(s.R));
  check("Hansberry, GJ 10 -> GJ minutes x our rate", s.A.rule === "gjmin" && near(s.A.proj, 10 * s.A.fp / s.A.min), JSON.stringify(s.A));
  const u5 = await pg.evaluate(() => { const r = rows.find(x => x.name === "Ben Hammond"); r.gp = 3; blendLoad(); const o = { rule: BLEND.rule[r.id], proj: proj(r), fp: r.fp_dk, min: r.min }; r.gp = 10; blendLoad(); return o; });
  check("Hammond under 5 games, GJ 30 -> GJ minutes x our rate (rule 3)", u5.rule === "gjmin" && near(u5.proj, 30 * u5.fp / u5.min), JSON.stringify(u5));
  check("Hammond, GJ 30 -> the median of ours and GJ (no RW: their mean)", s.B.rule === "median" && near(s.B.proj, (s.B.fp + 40) / 2), JSON.stringify(s.B));
  const tags = await pg.evaluate(id => { const el = document.querySelector('#players .row[data-id="' + id + '"]'); return el ? [...el.querySelectorAll(".tag")].map(x => x.textContent) : null; }, s.R.id);
  check("the news check tag on his row", tags && tags.includes("news?"), JSON.stringify(tags));
  check("the build: the rules' version and counts only, no per-player value", s.sum.version === "proj-2026-12-15-src-rules" && s.sum.rule_n && s.sum.rule_n.x === 1 && s.sum.news_check === 1 && !JSON.stringify(s.sum).includes(s.R.id), JSON.stringify(s.sum));
  const line = await pg.evaluate(() => new Promise(r => setTimeout(() => r(document.getElementById("srcRoll").textContent), 30)));
  check("the short line: the news check, amber", /News check: 1/.test(line), line);

  // rule 6: one tap back (state.deepIn) on a GJ-0 player -> in the pool, Proj ours
  await pg.evaluate(id => { state.deepIn[id] = 1; applyOuts(); }, s.R.id);
  s = await snap();
  check("rule 6: brought back on a GJ 0, in the pool with Proj ours", s.R.usable && near(s.R.proj, s.R.ours) && s.R.proj > 10, JSON.stringify(s.R));
  await pg.evaluate(id => { delete state.deepIn[id]; applyOuts(); }, s.R.id);

  // rule 7: Mark out on the GJ-0 player (sources knew) refits no teammate; on GJ-playing Hammond, his teammate Hansberry moves
  const ms = await pg.evaluate(([r, bm, a]) => { const tm = id => rows.filter(x => x.team === rows.find(y => y.id === id).team && x.id !== id).map(x => minScale[x.id] || 1);
    state.outs[r] = 1; applyOuts(); const knew = tm(r).every(v => v === 1); delete state.outs[r];
    state.outs[bm] = 1; applyOuts(); const moved = (minScale[a] || 1) !== 1; delete state.outs[bm]; applyOuts();
    return { knew, moved, after: (minScale[a] || 1) }; }, [s.R.id, s.B.id, s.A.id]);
  check("rule 7: Mark out on a player GJ had under 6 refits no teammate", ms.knew, JSON.stringify(ms));
  check("rule 7: Mark out on a player GJ plays refits his teammates (as before), undone cleanly", ms.moved && ms.after === 1, JSON.stringify(ms));

  // PREVIOUS
  await pg.evaluate(() => { const e = document.getElementById("srcRules"); e.value = "blend"; e.dispatchEvent(new Event("change")); });
  s = await snap();
  check("Source rules: blend (previous) -> the old blend: Randolph back in the pool, the split's 0", !s.rules && !s.R.deepOut && near(s.R.proj, 0) && s.sum.version === "proj-2026-11-30-blend", JSON.stringify([s.R, s.sum]));
  const l2 = await pg.evaluate(() => new Promise(r => setTimeout(() => r([...document.querySelectorAll("#srcRoll .warn")].map(x => x.textContent)), 30)));
  check("previous: amber on the short line", l2.includes("Source rules: blend (previous)"), JSON.stringify(l2));
  check("no page errors", !errors.length, JSON.stringify(errors));
  await b.close();
  passes.forEach(p => console.log("ok   " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed"); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
