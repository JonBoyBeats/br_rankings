// The nudge log (2026-12-21, Jon via the hub; analysis only): each hand Proj change on the CBB list is logged with the
// page's numbers before and after and the sources then (GJ, RW, his minutes), in this browser (dknudge:<dg>) and the sync
// repo's nudges/<day>_<dg>.json; Reset Proj logs each nudge undone; a change that moves nothing logs nothing; the builds
// read state.proj exactly as before.
//   node tests/dk_nudge.js
const { chromium } = require("playwright");
const path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 500))); }
const GJ = ["Player\tTeam\tPos\tSalary\tOpp\tTTL Min\tPTs\tTov\tBLK\tSTL\tTRB\tAST\t3pt\tFPTs\tValue\tPRA\tFTP/MIN",
  "Milan Momcilovic\tUK\tF\t8600\tGRAM\t40\t12\t1\t0\t0\t5\t1\t2\t31.8\t37\t18\t1.06"].join("\n") + "\n";
const RW = [",,,,Projected Stats,,,,,,,", "Name,Team,Opp,Pos,MIN,PTS,REB,AST,STL,BLK,3PM,TO", "Milan Momcilovic,Kentucky,vs Grambling,F,27.0,15.0,6.0,1.0,0.5,0.5,2.0,1.0"].join("\n") + "\n";
const MOM = "44942812", KEY = "2026-11-16_156660", LK = "dknudge:156660";

(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const pg = await ctx.newPage(), errors = [], puts = []; pg.on("pageerror", e => errors.push(e.message));
  await ctx.addInitScript(() => { if (!localStorage.getItem("dkcbb:sync")) localStorage.setItem("dkcbb:sync", JSON.stringify({ repo: "test/dk-sync", token: "t" })); });
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json/, r => r.fulfill({ status: 404, body: "" }));
  await pg.route(/api\.github\.com/, r => {
    const q = r.request(), u = q.url();
    if (q.method() === "PUT") { const p = u.split("/contents/")[1]; puts.push([p, JSON.parse(Buffer.from(JSON.parse(q.postData()).content, "base64").toString())]);
      return r.fulfill({ status: 200, body: JSON.stringify({ content: { sha: "s" + puts.length } }), contentType: "application/json" }); }
    return r.fulfill({ status: 404, body: "{}" });
  });
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector(".row");
  await pg.evaluate(([g, w]) => srcIngest([{ name: "gj.tsv", text: g }, { name: "rotowire.csv", text: w }]), [GJ, RW]);
  await pg.evaluate(() => renderPlayers());
  const set = v => pg.evaluate(([id, v]) => { const el = document.querySelector('#players .row[data-id="' + id + '"] input.proj');
    el.value = String(v); el.dispatchEvent(new Event("change", { bubbles: true })); }, [MOM, v]);
  const log = () => pg.evaluate(k => JSON.parse(localStorage.getItem(k) || "null"), LK);
  const p0 = await pg.evaluate(id => proj(rows.find(r => r.id === id)), MOM);
  const want = Math.round((p0 + 3) * 10) / 10;
  await set(want);
  let L = await log(), e = L && L.latest[MOM];
  check("a nudge is logged: slate, player, dk_id, team, kind edit", L && L.slate === KEY && e && e.player === "Milan Momcilovic" && e.dk_id === MOM && e.team === "UK" && e.kind === "edit", JSON.stringify(L));
  check("before = the page's Proj then (" + p0.toFixed(2) + "), after = his (" + want + ")", e && Math.abs(e.proj_before - p0) < 0.01 && e.proj_after === want, JSON.stringify(e));
  check("the sources then: GJ 31.8 / 40 min, RW 27 min, ours and our minutes", e && e.gj === 31.8 && e.gj_min === 40 && e.rw_min === 27 && e.ours > 0 && e.ours_min > 0, JSON.stringify(e));
  check("an ISO time", e && /^\d{4}-\d\d-\d\dT/.test(e.at), e && e.at);
  check("the builds read his number as before (proj = " + want + ")", await pg.evaluate(([id, v]) => proj(rows.find(r => r.id === id)) === v && state.proj[id] === v, [MOM, want]));
  await pg.waitForTimeout(3600);
  const np = puts.filter(x => x[0] === "nudges/" + KEY + ".json");
  check("written to the sync repo: nudges/" + KEY + ".json, the same log", np.length === 1 && np[0][1].latest[MOM].proj_after === want && np[0][1].history.length === 1, JSON.stringify(puts.map(x => x[0])));
  await set(want);
  check("the same number again: nothing logged", (await log()).history.length === 1);
  await set(want + 1);
  L = await log();
  check("a second nudge: history 2, latest the newer (before " + want + ", after " + (want + 1) + ")", L.history.length === 2 && L.latest[MOM].proj_before === want && L.latest[MOM].proj_after === want + 1, JSON.stringify(L.latest[MOM]));
  await pg.evaluate(() => { document.getElementById("topSet").hidden = false; }); await pg.click("#resetProj");
  L = await log();
  const r = L.history[L.history.length - 1];
  check("Reset Proj: a reset entry back to the page's own (" + p0.toFixed(2) + ")", L.history.length === 3 && r.kind === "reset" && r.proj_before === want + 1 && Math.abs(r.proj_after - p0) < 0.01, JSON.stringify(r));
  await pg.evaluate(() => { document.getElementById("topSet").hidden = false; }); await pg.click("#resetProj");
  check("Reset Proj with nothing nudged: nothing logged", (await log()).history.length === 3);
  await pg.waitForTimeout(3600);
  const last = puts.filter(x => x[0] === "nudges/" + KEY + ".json").pop();
  check("the sync file catches up: 3 entries", last && last[1].history.length === 3, JSON.stringify(puts.map(x => [x[0], x[1].history && x[1].history.length])));
  check("no page errors", !errors.length, errors.join(" | "));
  await b.close();
  passes.forEach(n => console.log("PASS " + n)); fails.forEach(n => console.log("FAIL " + n));
  console.log(passes.length + " passed, " + fails.length + " failed"); process.exit(fails.length ? 1 : 0);
})();
