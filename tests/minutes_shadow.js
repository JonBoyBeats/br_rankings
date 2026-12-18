// The shadow minutes page (cbb_minutes_shadow.html; Jon via the hub, 2026-12-18) on the 12-14 slate (158001: the mirror's
// lock-time dk_cbb_morning.json trimmed, its team_games file and Jon's saved Mark outs, in tests/shadow_fixture/), served
// over a local http server, at 390 px and 1280 px:
//   Ours is the final minutes the minutes card has (df2a63a: Gavalyugov 0 with the J tag, Ellis 0 Out, STC refit);
//   each team starts at 200 (+-0.5, the rounding to 0.1); an edit moves the total and marks the row; Fit rest brings it back to 200;
//   the 5 / 7 / 10 selector sets the bars; starters are marked, a game a player missed shows DNP;
//   tapping a player opens his games and the Why ours line; marks come from this browser or, if none, the synced marks;
//   Save before lock writes the CSV (slate, player, dk_id, team, ours, gj, jon, changed, out_by, late, saved_at) with
//   changed = 1 on the edited row and late = 0; after lock it's marked late; no horizontal overflow; no page errors.
//   node tests/minutes_shadow.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), http = require("http"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "shadow_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 600))); }
const CARD = JSON.parse(fs.readFileSync(path.join(ROOT, "analysis/cbb/dk/minutes_card.json"))).slates.find(s => s.slate === "2026-12-14_158001");
const MARKS = JSON.parse(fs.readFileSync(path.join(FIX, "marks.json")));

const srv = http.createServer((q, r) => {
  const p = path.join(ROOT, decodeURIComponent(q.url.split("?")[0]));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "Content-Type": p.endsWith(".html") ? "text/html" : p.endsWith(".js") ? "text/javascript" : "application/json" });
  fs.createReadStream(p).pipe(r);
});

async function open(browser, width, opts) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } }), pg = await ctx.newPage(), errors = [], puts = [];
  pg.on("pageerror", e => errors.push(e.message));
  if (opts.time) await pg.clock.install({ time: new Date(opts.time) });
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/br-adp-mirror\/main\/dk_cbb_morning/, r => r.fulfill({ path: path.join(FIX, "dk_cbb_morning.json"), contentType: "application/json" }));
  await pg.route(/team_games\/2026-12-14_158001\.json/, r => r.fulfill({ path: path.join(FIX, "team_games.json"), contentType: "application/json" }));
  await pg.route(/dk-sync\/main\/cbb\/158001\/marks\.json/, r => opts.synced ? r.fulfill({ body: JSON.stringify(MARKS), contentType: "application/json" }) : r.fulfill({ status: 404, body: "" }));
  await pg.route(/api\.github\.com/, r => {
    if (r.request().method() === "PUT") { puts.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 201, body: JSON.stringify({ content: { sha: "x" } }) }); }
    return r.fulfill({ status: 404, body: "{}" });
  });
  await pg.addInitScript(o => {
    if (o.local) localStorage.setItem("dkcbb:158001", JSON.stringify({ outs: o.outs }));
    localStorage.setItem("dkcbb:sync", JSON.stringify({ repo: "JonBoyBeats/dk-sync", token: "test" }));
  }, { local: !!opts.local, outs: MARKS.outs });
  await pg.goto("http://127.0.0.1:" + srv.address().port + "/cbb_minutes_shadow.html?slate=158001");
  await pg.waitForSelector(".team .tonight tbody tr");
  return { ctx, pg, errors, puts };
}
const rowsOf = pg => pg.evaluate(() => [...document.querySelectorAll(".tonight tbody tr")].filter(tr => tr.querySelector("[data-j]")).map(tr => ({
  team: tr.closest(".team").dataset.team, name: tr.querySelector(".pl").lastChild.textContent,
  tags: [...tr.querySelectorAll(".tag")].map(t => t.textContent), ours: tr.children[2].textContent, jon: tr.querySelector("input").value })));
const totals = pg => pg.evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-tot]")].map(e => [e.dataset.tot, [e.textContent, e.className]])));

(async () => {
  await new Promise(res => srv.listen(0, "127.0.0.1", res));
  const browser = await chromium.launch();
  for (const width of [390, 1280]) {
    const W = width + " px: ";
    const { ctx, pg, errors, puts } = await open(browser, width, { local: true, time: "2026-12-14T20:00:00Z" });
    const rows = await rowsOf(pg), by = Object.fromEntries(rows.map(r => [r.name, r]));
    const card = {}; CARD.teams.forEach(t => t.players.forEach(p => { card[p.name] = p.ours; }));
    const diff = rows.filter(r => card[r.name] != null && Math.abs(parseFloat(r.ours) - card[r.name]) > 0.051).map(r => r.name + " " + r.ours + " vs " + card[r.name]);
    check(W + "Ours = the minutes card's final for every player on both (" + rows.filter(r => card[r.name] != null).length + ")", !diff.length, diff.join("; "));
    check(W + "Gavalyugov 0 with the J tag; Ellis 0 Out", by["Sash Gavalyugov"].ours === "0" && by["Sash Gavalyugov"].tags.includes("J") && by["Eli Ellis"].ours === "0" && by["Eli Ellis"].tags.includes("Out"),
          JSON.stringify([by["Sash Gavalyugov"], by["Eli Ellis"]]));
    check(W + "STC refit: Mahi 23.9", by["Elijah Mahi"].ours === "23.9", by["Elijah Mahi"].ours);
    let tot = await totals(pg);
    check(W + "every team starts at 200 (+-0.5: rounding to 0.1)", Object.values(tot).every(([t, c]) => Math.abs(parseFloat(t) - 200) <= 0.5 && /ok/.test(c)), JSON.stringify(tot));
    const src = await pg.textContent("#srcLine");
    check(W + "the source line names the marks' source and the missing GJ file", /this browser's DK page/.test(src) && /no Gajewski file/.test(src), src);
    // bars: the selector, starters, DNP
    const nb = async n => { await pg.click('#nSeg button[data-n="' + n + '"]'); return pg.evaluate(() => document.querySelector('.team[data-team="STC"] .bars thead th.g') && document.querySelectorAll('.team[data-team="STC"] .bars thead th.g').length); };
    const n5 = await nb(5), n10 = await nb(10), n7 = await nb(7);
    check(W + "5 / 7 / 10 games", n5 === 5 && n10 === 10 && n7 === 7, [n5, n7, n10]);
    const bars = await pg.evaluate(() => ({ s: document.querySelectorAll(".bars .b.s").length, dnp: document.querySelectorAll(".bars .dnp").length, b: document.querySelectorAll(".bars .b").length }));
    check(W + "bars with starters marked and DNP cells", bars.b > 100 && bars.s > 20 && bars.dnp > 0, JSON.stringify(bars));
    // player view and why
    await pg.click('.team[data-team="STC"] .tonight .pl[data-p]');
    const pv = await pg.evaluate(() => { const v = document.querySelector(".pv"); return v && { rows: v.querySelectorAll(".row").length, why: v.parentElement.querySelector(".why").textContent }; });
    check(W + "a tap opens his last 7 games and Why ours", pv && pv.rows === 7 && /quality time .* fit to 200/.test(pv.why), JSON.stringify(pv));
    // edit, total, Fit rest
    const inp = '.team[data-team="STC"] input[data-j]';
    await pg.fill(inp, "30");
    tot = await totals(pg);
    const edited = await pg.evaluate(s => document.querySelector(s).className, inp);
    check(W + "an edit moves the total off 200 and marks the row", tot.STC[0] !== "200 / 200" && /bad/.test(tot.STC[1]) && /ch/.test(edited), JSON.stringify([tot.STC, edited]));
    await pg.click("#save");
    const refused = await pg.textContent("#saveLine");
    check(W + "Save refuses a team off 200", /STC don't add up to 200/.test(refused) && !puts.length, refused);
    await pg.click('[data-fit="STC"]');
    tot = await totals(pg);
    check(W + "Fit rest brings STC back to 200", tot.STC[0] === "200 / 200" && /ok/.test(tot.STC[1]), JSON.stringify(tot.STC));
    const kept = await pg.evaluate(s => document.querySelector(s).value, inp);
    check(W + "Fit rest keeps the edited player's 30", kept === "30", kept);
    // save before lock
    await pg.click("#save");
    await pg.waitForFunction(() => /Saved|Not saved/.test(document.querySelector("#saveLine").textContent));
    const line = await pg.textContent("#saveLine"), put = puts[0];
    const csv = put ? Buffer.from(put.content, "base64").toString("utf8").trim().split("\n") : [];
    const head = (csv[0] || "").split(","), rec = csv.slice(1).map(l => Object.fromEntries(l.split(",").map((v, i) => [head[i], v])));
    const ch = rec.filter(r => r.changed === "1");
    check(W + "Save writes the CSV before lock", /^Saved /.test(line) && head.join(",") === "slate,player,dk_id,team,ours,gj,jon,changed,out_by,late,saved_at" && rec.length > 40, line + " | " + csv[0]);
    check(W + "... the edited player changed = 1 with jon 30, ours snapshotted, late 0", ch.some(r => r.jon === "30" && r.team === "STC") && rec.every(r => r.late === "0") && rec.find(r => r.player === "Sash Gavalyugov").out_by === "jon" &&
          rec.find(r => r.player === "Elijah Mahi").ours === "23.9", JSON.stringify(ch.slice(0, 3)));
    check(W + "... to shadow_minutes/2026-12-14_158001 in the sync repo", put && /shadow minutes: 2026-12-14_158001$/.test(put.message), put && put.message);
    const ov = await pg.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    check(W + "no horizontal overflow", ov[0] <= ov[1], ov);
    check(W + "no page errors", !errors.length, errors.join(" | "));
    await ctx.close();
  }
  // synced marks (none in this browser), and a save after lock
  const late = await open(browser, 390, { synced: true, time: "2026-12-15T01:00:00Z" });
  const lr = await rowsOf(late.pg), lb = Object.fromEntries(lr.map(r => [r.name, r]));
  const src = await late.pg.textContent("#srcLine");
  check("synced marks when this browser has none: Gavalyugov 0, J", /your synced marks/.test(src) && lb["Sash Gavalyugov"].ours === "0" && lb["Sash Gavalyugov"].tags.includes("J"), src);
  check("after lock the header says so", /locked/.test(await late.pg.textContent("#lockLine")));
  await late.pg.click("#save");
  await late.pg.waitForFunction(() => /Saved|Not saved/.test(document.querySelector("#saveLine").textContent));
  const ll = await late.pg.textContent("#saveLine"), lp = late.puts[0];
  const lcsv = lp ? Buffer.from(lp.content, "base64").toString("utf8").trim().split("\n") : [];
  check("a save after lock is marked late (late = 1, the message says not graded)", /LATE/.test(ll) && lcsv.length > 1 && lcsv.slice(1).every(l => l.split(",")[9] === "1") && /\(late\)$/.test(lp.message), ll);
  check("no page errors (late)", !late.errors.length, late.errors.join(" | "));
  await late.ctx.close();
  await browser.close(); srv.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
