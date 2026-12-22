// The NBA DK review page (nba_review.html) on a small made-up review file: the table's groups and arithmetic, the exposure
// boxes (core green, fade red, Jon's own mark solid, lineup-implied outlined), sorting on any column, and a note saved to
// the sync repo's nba_notes.json (merged, keyed by ESPN id). Nothing here is a real player's number.
//   node tests/nba_review.js
const { chromium } = require("playwright");
const fs = require("fs"), http = require("http"), path = require("path");
const ROOT = path.join(__dirname, "..");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 700))); }
const P = (id, espn, name, sal, etr, eown, avg, min, dk, own, st) => ({ id, espn, name, pos: "G", sal, status: "", etr, etr_own: eown, ceil: null, sim_own: eown, avg_min: avg, min, st: !!st, dk, own });
const DOC = { kind: "dk-nba-review", slate: "2026-12-01_900001", day: "2026-12-01", draft_group: "900001", me: "jonboyjackson", cohort: [["usera", "UA"], ["userb", "UB"]],
  rule: { core_at: 50, fade_field: 20, fade_user: 5 }, field: { contests: [{ id: "1", name: "Made-up contest", fee: 1, entries: 1000 }], entries: 990 },
  users: { jonboyjackson: { entries: 10, lineups: 5, top10: 20, x: { a1: 60, a2: 0, a3: 20 } }, usera: { entries: 20, lineups: 10, top10: 30, x: { a1: 80, a2: 0, a3: 10 } } },
  marks: { core: ["a3"], fade: [] },
  teams: { AAA: { game: "AAA@BBB", players: [P("a1", "11", "Made Up One", 8000, 40, 30, 32, 36, 50, 35, 1), P("a2", "12", "Made Up Two", 5000, 25, 22, 28, 20, 12.5, 25, 1), P("a3", "13", "Made Up Three", 4000, 20, 8, 18, 24, 26, 12, 0),
                                               P("a4", null, "Made Up Four", 3000, null, null, null, 0, 0, 0, 0)] },
           BBB: { game: "AAA@BBB", players: [P("b1", "21", "Made Up Five", 9000, 45, 40, 34, 33, 41, 38, 1)] },
           CCC: { game: "CCC@DDD", players: [P("c1", "31", "Made Up Six", 7000, 35, 15, 30, 31, 30, 14, 1)] }, DDD: { game: "CCC@DDD", players: [P("d1", "41", "Made Up Seven", 6000, 30, 10, 29, 28, 33, 9, 1)] } } };
const INDEX = { kind: "dk-nba-review-index", slates: [{ slate: DOC.slate, day: DOC.day, draft_group: DOC.draft_group, games: 2, entries: 990 }] };
const NOTES = { kind: "nba_notes", players: { "11": [{ at: "2026-11-20T00:00:00Z", slate: "2026-11-20_800001", note: "made-up: older note", by: "jon" }], "99": [{ at: "2026-11-01T00:00:00Z", slate: "2026-11-01_1", note: "someone else", by: "jon" }] } };
const srv = http.createServer((q, r) => {
  const u = q.url.split("?")[0];
  if (u === "/analysis/nba/dk/review/index.json") return r.end(JSON.stringify(INDEX));
  if (u === "/analysis/nba/dk/review/" + DOC.slate + ".json") return r.end(JSON.stringify(DOC));
  const f = path.join(ROOT, u); if (fs.existsSync(f) && fs.statSync(f).isFile()) return r.end(fs.readFileSync(f)); r.statusCode = 404; r.end("");
});
(async () => {
  await new Promise(ok => srv.listen(0, ok)); const port = srv.address().port;
  const browser = await chromium.launch(), puts = [];
  for (const width of [1280, 390]) {
    const W = width + " px: ", pg = await browser.newPage({ viewport: { width, height: 900 } });
    await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
    await pg.route(/sitenav\.js/, r => r.fulfill({ body: "", contentType: "text/javascript" }));
    await pg.route(/raw\.githubusercontent\.com/, r => r.fulfill({ status: 404, body: "" }));
    await pg.route(/api\.github\.com\/repos\/[^/]+\/[^/]+\/contents\/nba_notes\.json/, r => {
      const q = r.request();
      if (q.method() === "PUT") { const b = JSON.parse(q.postData()); puts.push(JSON.parse(Buffer.from(b.content, "base64").toString("utf8"))); return r.fulfill({ status: 200, contentType: "application/json", body: "{}" }); }
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sha: "s1", content: Buffer.from(JSON.stringify(NOTES)).toString("base64") }) });
    });
    await pg.addInitScript(() => localStorage.setItem("dkcbb:sync", JSON.stringify({ repo: "o/r", token: "t" })));
    await pg.goto("http://localhost:" + port + "/nba_review.html"); await pg.waitForSelector("[data-rvteam]");
    const top = await pg.evaluate(() => ({ teams: [...document.querySelectorAll("[data-rvteam]")].map(e => e.dataset.rvteam), tabs: [...document.querySelectorAll("[data-game]")].map(e => e.textContent),
      users: document.querySelector("[data-users]").textContent, grp: [...document.querySelectorAll('[data-team="AAA"] th.grp')].map(e => e.textContent), uln: [...document.querySelectorAll('[data-team="AAA"] [data-uln]')].map(e => e.textContent),
      heads: document.querySelectorAll('[data-team="AAA"] thead tr:last-child th').length, so: document.querySelectorAll('[data-team="AAA"] thead tr:last-child th.so').length, over: document.documentElement.scrollWidth > window.innerWidth + 1 }));
    check(W + "a slate opens on its first game: both teams' tables, a tab per game, the field and each user's line", top.teams.join() === "AAA,BBB" && top.tabs.join() === "AAA@BBB,CCC@DDD" && /1 contests on this slate, 990 entries/.test(top.users) &&
          /usera · 20 entries · 10 distinct lineups · top 10% with 30\.0%/.test(top.users) && /userb · no entries that night/.test(top.users), JSON.stringify(top));
    check(W + "the groups in order (Minutes, Ownership, Projection, Exposure), distinct lineups above each name, every header sorts, no sideways page scroll",
          top.grp.join() === "Minutes,Ownership,Projection,Exposure" && top.uln.join() === "5,10,–" && top.heads === 16 && top.so === 16 && !top.over, JSON.stringify(top));
    const cells = id => pg.evaluate(id => Object.fromEntries([...document.querySelectorAll('[data-row="' + id + '"] [data-c]')].map(td => [td.dataset.c, [td.textContent, td.className]])), id);
    const a1 = await cells("a1"), a2 = await cells("a2"), a4 = await cells("a4");
    check(W + "a row: salary with $, minutes (average, played, difference), ownership (ETR, real, difference), projection (ETR, per $1k, scored, per $1k, difference), green over and red under",
          a1.sal[0] === "$8.0k" && a1.avg[0] === "32.0" && a1.min[0] === "36.0" && a1.dmin[0] === "+4.0" && /pos/.test(a1.dmin[1]) && a1.eown[0] === "30.0%" && a1.own[0] === "35.0%" && a1.down[0] === "+5.0" &&
          a1.etr[0] === "40.0" && a1.eval[0] === "5.0" && a1.dk[0] === "50.0" && a1.val[0] === "6.3" && a1.dpts[0] === "+10.0" && a2.dpts[0] === "−12.5" && /neg/.test(a2.dpts[1]) && a2.dmin[0] === "−8.0", JSON.stringify([a1, a2]));
    check(W + "a player ETR doesn't carry who didn't play is left off and counted", !a4.sal && /\+1 not in ETR's file/.test(await pg.evaluate(() => document.querySelector('[data-rvteam="AAA"]').textContent)), JSON.stringify(a4));
    const chips = id => pg.evaluate(id => Object.fromEntries([...document.querySelectorAll('[data-row="' + id + '"] [data-chip]')].map(e => [e.dataset.chip, [e.textContent, e.dataset.mk || "", e.classList.contains("lu"), e.title]])), id);
    const k1 = await chips("a1"), k2 = await chips("a2"), k3 = await chips("a3");
    check(W + "exposure: the share of distinct lineups; a core (50%+) green, a fade (field 20%+, he 5% or less) red, no letters; no entries a dot",
          k1.usera[0] === "80" && k1.usera[1] === "core" && /usera: in 80\.0% of his 10 distinct lineups · the field 35\.0%/.test(k1.usera[3]) && k2.usera[0] === "0" && k2.usera[1] === "fade" && k3.usera[0] === "10" && !k3.usera[1] && k1.userb[0] === "·", JSON.stringify([k1, k2, k3]));
    check(W + "his own: the saved Core mark solid; with none, what his lineups show, outlined", k3.me[0] === "20" && k3.me[1] === "core" && k3.me[2] === false && /your core mark/.test(k3.me[3]) && k1.me[1] === "core" && k1.me[2] === true && k2.me[1] === "fade" && k2.me[2] === true, JSON.stringify([k1.me, k2.me, k3.me]));
    const order = () => pg.evaluate(() => [...document.querySelectorAll('[data-team="AAA"] tbody tr[data-row]')].map(tr => tr.dataset.row).join());
    const o0 = await order(); await pg.click('[data-team="AAA"] th[data-sort="dpts"]'); const o1 = await order(); await pg.click('[data-team="AAA"] th[data-sort="dpts"]'); const o2 = await order();
    await pg.click('[data-team="AAA"] th[data-sort="x:usera"]'); const o3 = await order(); await pg.click('[data-team="AAA"] th[data-sort="etr"]');
    check(W + "sorting: ETR's projection first; a click sorts by that column most first, again least first; exposure columns sort too", o0 === "a1,a2,a3" && o1 === "a1,a3,a2" && o2 === "a2,a3,a1" && o3 === "a1,a3,a2", JSON.stringify([o0, o1, o2, o3]));
    await pg.click('[data-game="CCC@DDD"]'); const t2 = await pg.evaluate(() => [...document.querySelectorAll("[data-rvteam]")].map(e => e.dataset.rvteam).join());
    check(W + "the other game's tab shows its two teams", t2 === "CCC,DDD", t2);
    if (width === 1280) {
      await pg.click('[data-game="AAA@BBB"]');
      const n0 = await pg.evaluate(() => ({ open: !!document.querySelector('[data-nrow="11"]'), old: (document.querySelector('[data-nrow="11"] .old') || {}).textContent, rows: document.querySelectorAll("tr.nr").length }));
      check("notes: a player with a note has his row open with the older note; the others open on the pencil", n0.open && /11\/20.*older note/.test(n0.old) && n0.rows === 1, JSON.stringify(n0));
      await pg.fill('[data-note="11"]', "made-up: closes games now"); await pg.locator('[data-note="11"]').blur();
      await pg.waitForFunction(() => /Saved/.test((document.querySelector('[data-nsl="11"]') || {}).textContent || ""));
      const d1 = puts[0], mine = d1.players["11"].find(n => n.slate === DOC.slate);
      check("notes: a note saves to nba_notes.json by ESPN id, merged with what is there (his older note and other players kept)",
            puts.length === 1 && d1.kind === "nba_notes" && mine && mine.note === "made-up: closes games now" && mine.by === "jon" && d1.players["11"].length === 2 && d1.players["99"].length === 1, JSON.stringify(d1));
      await pg.click('[data-nbtn="12"]'); const n1 = await pg.evaluate(() => !!document.querySelector('[data-nrow="12"]'));
      check("notes: the pencil opens a line for a player with none", n1, String(n1));
    }
    await pg.close();
  }
  await browser.close(); srv.close();
  fails.forEach(f => console.log("FAIL " + f)); console.log(passes.length + " passed, " + fails.length + " failed"); process.exit(fails.length ? 1 : 0);
})();
