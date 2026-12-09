// The Live page's NBA-DK payouts at lock (2026-12-09): uploading a contest's standings with no payout table in the repo
// asks GitHub to run dk_payouts.yml for that id (workflow_dispatch, the board's token), once per contest per device; a 403
// shows one red line; an Underdog exposure upload never asks.
//   node tests/live_dkbr_dispatch.js
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const R = path.join(__dirname, ".."), CID = "198604889", ORIGIN = "http://br.test/";
const FILE = R + "/analysis/cbb/dk/standings/contest-standings-" + CID + ".csv";
const NOTE = "Payout fetch not started: the saved token needs Actions read and write on br_rankings";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

async function run(answer, ud) {
  const b = await chromium.launch(), pg = await b.newPage(), errs = [], calls = [];
  pg.on("pageerror", e => errs.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/^https?:/, r => {
    const u = r.request().url();
    if (/api\.github\.com\/repos\/JonBoyBeats\/br_rankings\/actions\/workflows\/dk_payouts\.yml\/dispatches/.test(u)) {
      calls.push({ method: r.request().method(), auth: r.request().headers().authorization, body: JSON.parse(r.request().postData() || "{}") });
      return r.fulfill({ status: answer, body: answer === 204 ? "" : '{"message":"Resource not accessible by personal access token"}' });
    }
    if (/api\.github\.com/.test(u)) return r.fulfill({ status: 404, body: "{}" });             // the gist: no sync here
    if (/espn\.com/.test(u)) return r.fulfill({ body: '{"events":[]}', contentType: "application/json" });
    if (/nba_tonight/.test(u)) return r.fulfill({ body: JSON.stringify({ slates: [{ slate_id: "nba1", label: "nba_mon_main", title: "Main Slate", sport: "nba",
      cutoff: new Date(Date.now() - 3600e3).toISOString(), players: [{ player_id: "p1", appearance_id: "a1", first_name: "Test", last_name: "Guard", team: "LAL", adp: 1.5 }] }] }), contentType: "application/json" });
    if (u.startsWith(ORIGIN)) {
      const f = R + "/" + u.slice(ORIGIN.length).split("?")[0];
      if (/payouts\/\d+\.json/.test(f)) return r.fulfill({ status: 404, body: "" });       // no table in the repo yet
      if (/fees\.json$/.test(f)) return r.fulfill({ body: "{}", contentType: "application/json" });
      return fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: "" });
    }
    return r.fulfill({ body: JSON.stringify({ slates: [], players: {} }), contentType: "application/json" });
  });
  await pg.addInitScript(() => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("brr:gh:token", JSON.stringify("tok")); sessionStorage.setItem("seeded", "1"); } });
  await pg.goto(ORIGIN + "nba_live.html");
  await pg.waitForFunction(() => state.slates.length > 0, null, { timeout: 20000 });
  await pg.waitForTimeout(800);
  const up = async file => { await pg.setInputFiles("#file", file); await pg.waitForTimeout(1500); };
  if (ud) {           // the Underdog slate's exposure upload
    await pg.evaluate(() => { const b = document.querySelector('button[data-sport="nba"]'); if (b) b.click(); });
    await pg.waitForTimeout(500);
    const f = path.join(require("os").tmpdir(), "ud_expo_test.csv");
    fs.writeFileSync(f, "Appearance,Draft,First Name,Last Name\na1,d1,Test,Guard\n");
    await up(f);
    const slate = await pg.evaluate(() => state.slate && state.slate.label);
    await b.close();
    return { calls, errs, slate };
  }
  await pg.evaluate(() => { const b = document.querySelector('button[data-sport="nbadk"]'); if (b) b.click(); });
  await pg.waitForTimeout(500);
  await up(FILE);
  const note1 = await pg.evaluate(() => { const n = document.getElementById("dkPayNote"); return n.hidden ? "" : n.textContent; });
  await up(FILE);           // the same contest again, and a reload
  await pg.reload(); await pg.waitForTimeout(1500);
  await pg.evaluate(() => { const b = document.querySelector('button[data-sport="nbadk"]'); if (b) b.click(); });      // back to the DK tab
  await pg.waitForTimeout(500);
  const note2 = await pg.evaluate(() => { const n = document.getElementById("dkPayNote"); return n.hidden ? "" : n.textContent; });
  const kept = await pg.evaluate(cid => JSON.parse(localStorage.getItem("dklive:dispatched") || "{}")[cid], CID);
  await b.close();
  return { calls, errs, note1, note2, kept };
}

(async () => {
  let r = await run(204);
  ok(r.calls.length === 1 && r.calls[0].method === "POST" && r.calls[0].auth === "Bearer tok", "upload: one workflow_dispatch of dk_payouts.yml with the board's token (" + r.calls.length + ")");
  ok(r.calls[0] && r.calls[0].body.ref === "main" && r.calls[0].body.inputs.ids === CID, "for that contest id, on main (" + JSON.stringify(r.calls[0] && r.calls[0].body) + ")");
  ok(!r.note1 && !r.note2, "started: no red line");
  ok(r.kept && r.kept.status === 204, "remembered on this device (" + JSON.stringify(r.kept) + ")");
  ok(r.calls.length === 1, "the same contest uploaded again, and a reload: not asked again");
  ok(!r.errs.length, "no page errors " + r.errs.join("; "));
  r = await run(403);
  ok(r.calls.length === 1, "403: asked once only (" + r.calls.length + ")");
  ok(r.note1 === NOTE && r.note2 === NOTE, "403: the one red line, still there after a reload (" + r.note1 + ")");
  ok(!r.errs.length, "no page errors " + r.errs.join("; "));
  r = await run(204, true);
  ok(r.slate === "nba_mon_main" && r.calls.length === 0, "an Underdog exposure upload doesn't ask (" + r.slate + ", " + r.calls.length + ")");
  ok(!r.errs.length, "no page errors " + r.errs.join("; "));
  process.exit(fails ? 1 : 0);
})();
