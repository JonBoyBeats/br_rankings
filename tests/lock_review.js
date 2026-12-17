// The lock-miss review on the CBB Results tab (lock_review.js, 2026-12-09): node tests/lock_review.js
// Against a made-up queue (no real player, no paid number) and a fake GitHub sync repo: one bubble per player with his
// projected and actual minutes, categories and sources; Clear needs a reason; a cleared bubble disappears and the open count
// drops; the reason is written to lock_reviews.json with the DK page's token (Authorization only, never on the page), merged
// with another device's entry that landed in between (409, re-read, retry), never overwriting it; a fresh device reads the file
// and shows the bubble cleared; with no token a clear stays on this device and is sent on the next load; 375 px fits; the
// Results cards below are unchanged.
//
//   LR_SHOT=<png> LR_QUEUE=<queue json> node tests/lock_review.js     (optional: a 375 px screenshot from another queue file)
const { chromium } = require("playwright");
const path = require("path"), fs = require("fs");
const ROOT = path.join(__dirname, "..");
let ok = 0, bad = 0;
const check = (name, cond, info) => { console.log((cond ? "PASS " : "FAIL ") + name + (cond || info === undefined ? "" : "  " + JSON.stringify(info).slice(0, 400))); cond ? ok++ : bad++; };
const TOKEN = "test-token-not-real-123";

const QUEUE = { since: "2026-12-10", pending: ["2026-12-11_900002"], counts: {}, slates: [
  { slate: "2026-12-10_900001", date: "2026-12-10", sources: ["ours", "Gajewski", "RotoWire"], players: [
    { dk_id: "1001", player: "Test Starter", team: "AAA", proj: { US: 30.2, GJ: 29, RW: "not listed" }, actual: 4,
      cats: [{ cat: "start_short", sources: ["US", "GJ"] }], rw_not_listed: true },
    { dk_id: "1002", player: "Test Outed", team: "BBB", proj: { US: "Out", GJ: 0, RW: 22 }, actual: 24,
      cats: [{ cat: "out_played", sources: ["US", "GJ"] }], rw_not_listed: false },
    { dk_id: "1003", player: "Test Deep", team: "BBB", proj: { US: 5.1, GJ: 0, RW: 6 }, actual: 19,
      cats: [{ cat: "out_played", sources: ["GJ"] }, { cat: "low_played", sources: ["US", "RW"] }], rw_not_listed: false }] }] };

function fakeRepo() {
  const gh = {}, puts = [], auth = [];
  let nsha = 0, race = null;
  return { gh, puts, auth, raceOnce: e => { race = e; }, async route(r) {
    const q = r.request(), p = decodeURIComponent(q.url().split("/contents/")[1].split("?")[0]);
    auth.push(q.headers()["authorization"] || "");
    if (q.method() === "PUT") {
      const body = JSON.parse(q.postData());
      if (race) {          // another device writes between this device's read and its put
        const cur = gh[p] ? JSON.parse(gh[p].text) : { reviews: [] };
        cur.reviews.push(race); race = null;
        gh[p] = { text: JSON.stringify(cur), sha: "s" + (++nsha) };
      }
      if ((gh[p] && body.sha !== gh[p].sha) || (!gh[p] && body.sha)) { puts.push({ path: p, status: 409 }); return r.fulfill({ status: 409, body: "{}" }); }
      gh[p] = { text: Buffer.from(body.content, "base64").toString("utf8"), sha: "s" + (++nsha) };
      puts.push({ path: p, status: 200, body });
      return r.fulfill({ contentType: "application/json", body: JSON.stringify({ content: { sha: gh[p].sha } }) });
    }
    if (!gh[p]) return r.fulfill({ status: 404, body: "{}" });
    return r.fulfill({ contentType: "application/json", body: JSON.stringify({ sha: gh[p].sha, content: Buffer.from(gh[p].text).toString("base64"), encoding: "base64" }) });
  } };
}

async function open(b, repo, opt) {
  const ctx = await b.newContext({ viewport: { width: opt.width || 1000, height: 900 } }), pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/sitenav\.js/, r => r.fulfill({ body: "", contentType: "text/javascript" }));
  await pg.route(/^http:\/\/results\.test\//, r => {
    const f = path.join(ROOT, decodeURIComponent(new URL(r.request().url()).pathname));
    fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: "" });
  });
  await pg.route(/dk_cbb_lock_queue\.json/, r => r.fulfill({ contentType: "application/json", body: JSON.stringify(opt.queue || QUEUE) }));
  await pg.route(/api\.github\.com\/repos\/[^/]+\/[^/]+\/contents\//, r => repo.route(r));
  if (opt.token !== undefined || opt.pending) await pg.addInitScript(([t, p]) => {
    if (t != null) localStorage.setItem("dkcbb:sync", JSON.stringify({ repo: "owner/dk-sync", token: t }));
    if (p && !sessionStorage.getItem("seeded")) { localStorage.setItem("dkcbb:lockrev:pending", JSON.stringify(p)); sessionStorage.setItem("seeded", "1"); }
  }, [opt.token == null ? null : opt.token, opt.pending || null]);
  await pg.addInitScript(() => document.addEventListener("DOMContentLoaded", () => { const d = document.getElementById("reviewTools"); if (d) d.open = true; }));   // the review tools fold (2026-12-17)
  await pg.goto("http://results.test/cbb_results.html");
  await pg.waitForFunction(() => /Status: \d+ open/.test((document.getElementById("brr-lockrev") || {}).textContent || ""));
  return { ctx, pg, errors };
}
const state = pg => pg.evaluate(() => ({
  keys: [...document.querySelectorAll("#lockReview .lr-bubble")].map(x => x.dataset.key),
  count: (document.querySelector("#lockReview .lr-count") || {}).textContent,
  text: document.getElementById("lockReview").innerText,
  html: document.documentElement.outerHTML }));

(async () => {
  const b = await chromium.launch();
  // 1 render, with a token
  let repo = fakeRepo();
  let { ctx, pg, errors } = await open(b, repo, { token: TOKEN });
  let s = await state(pg);
  check("one bubble per player, newest night first, then team and name; the open count", s.keys.join() === "2026-12-10_900001|1001,2026-12-10_900001|1003,2026-12-10_900001|1002" && s.count === "3 open", s);
  check("a bubble shows projected (ours / Gajewski / RotoWire, not listed, Out) and played minutes",
    /Projected: ours 30\.2 min · Gajewski 29 min · RotoWire not listed/.test(s.text) && /Played: 4 min/.test(s.text) && /ours Out · Gajewski 0 min · RotoWire 22 min/.test(s.text), s.text);
  check("categories with their sources, RotoWire not listed apart",
    /Starter, played under 8\s*ours, Gajewski/.test(s.text) && /Out or 0, played 10\+\s*Gajewski\s*Under 8, played 15\+\s*ours, RotoWire/.test(s.text) && /RotoWire not listed/.test(s.text), s.text);
  check("What / Status / Do, plain", /What: Players whose minutes at lock/.test(s.text) && /Status: 3 open, 0 cleared, over 1 graded slate; 1 still playing\./.test(s.text) && /Do: Give each a short reason/.test(s.text), s.text);
  const dis = await pg.$eval('[data-key="2026-12-10_900001|1001"] .lr-clear', e => e.disabled);
  check("Clear needs a reason", dis === true);
  // 2 clear one with a preset plus text, while another device's entry lands in between (409 -> re-read, merge, retry)
  const other = { slate: "2026-12-10_900001", dk_id: "1003", category: "out_played+low_played", reason: "Foul trouble", cleared_at: "2026-12-11T01:00:00.000Z" };
  repo.raceOnce(other);
  await pg.selectOption('[data-key="2026-12-10_900001|1001"] .lr-preset', "Injury / late scratch");
  await pg.fill('[data-key="2026-12-10_900001|1001"] .lr-text', "left in warmups");
  await pg.click('[data-key="2026-12-10_900001|1001"] .lr-clear');
  await pg.waitForFunction(() => /Reasons save to your sync repo/.test(document.getElementById("lockReview").textContent));
  const file = JSON.parse(repo.gh["lock_reviews.json"].text);
  const mine = file.reviews.find(r => r.dk_id === "1001");
  check("the reason is written to lock_reviews.json: slate, player id, category, reason, time",
    mine && mine.slate === "2026-12-10_900001" && mine.category === "start_short" && mine.reason === "Injury / late scratch: left in warmups" && !isNaN(Date.parse(mine.cleared_at)), file);
  check("another device's entry written in between is kept (409, re-read, merged, retried)",
    file.reviews.some(r => r.dk_id === "1003" && r.reason === "Foul trouble") && repo.puts.some(p => p.status === 409) && repo.puts.filter(p => p.status === 200).length === 1, repo.puts.map(p => p.status));
  check("the file carries no paid number (no projected minutes, no source)", !/proj|GJ|RW|Gajewski|RotoWire|"US"/.test(repo.gh["lock_reviews.json"].text), repo.gh["lock_reviews.json"].text);
  check("the token goes in the Authorization header only", repo.auth.every(a => a === "Bearer " + TOKEN) && !repo.puts.some(p => JSON.stringify(p.body || {}).includes(TOKEN)));
  // the cleared bubble disappears; 1003 cleared by the other device shows cleared too after the merge
  s = await state(pg);
  check("cleared bubbles disappear and the open count drops", s.keys.join() === "2026-12-10_900001|1002" && s.count === "1 open", s.keys);
  check("the token is never on the page", !s.html.includes(TOKEN));
  check("no page errors", !errors.length, errors);
  await ctx.close();
  // 3 a fresh device (no localStorage at all): reads the file, shows both cleared
  ({ ctx, pg, errors } = await open(b, repo, {}));
  s = await state(pg);
  check("a fresh device reads the file: the cleared bubbles stay cleared", s.keys.join() === "2026-12-10_900001|1002" && /1 open, 2 cleared/.test(s.text), s);
  check("with no token it says reasons save on this device only", /save on this device only: add your sync token on the DK page/.test(s.text), s.text);
  const nPut = repo.puts.length;
  await pg.selectOption('[data-key="2026-12-10_900001|1002"] .lr-preset', "Missed the news");
  await pg.click('[data-key="2026-12-10_900001|1002"] .lr-clear');
  s = await state(pg);
  const pend = await pg.evaluate(() => JSON.parse(localStorage.getItem("dkcbb:lockrev:pending") || "[]"));
  check("no token: the clear hides the bubble, stays on this device, writes nothing", s.count === "0 open" && pend.length === 1 && pend[0].dk_id === "1002" && repo.puts.length === nPut, { pend, n: repo.puts.length });
  await ctx.close();
  // 4 the pending clear is sent on the next load with a token, merged with what's there
  ({ ctx, pg, errors } = await open(b, repo, { token: TOKEN, pending: pend }));
  await pg.waitForFunction(() => /Reasons save to your sync repo/.test(document.getElementById("lockReview").textContent));
  const f2 = JSON.parse(repo.gh["lock_reviews.json"].text);
  check("a clear kept on a device is sent on the next load and merged (3 entries, none lost)", f2.reviews.length === 3 && ["1001", "1002", "1003"].every(id => f2.reviews.some(r => r.dk_id === id)), f2.reviews);
  check("sent: nothing left pending", (await pg.evaluate(() => localStorage.getItem("dkcbb:lockrev:pending"))) === "[]");
  await ctx.close();
  // 5 375 px: nothing wider than the screen; the Results cards still draw below
  repo = fakeRepo();
  ({ ctx, pg, errors } = await open(b, repo, { token: TOKEN, width: 375 }));
  await pg.waitForFunction(() => document.querySelector("#tracked .tk-line"));
  const w = await pg.evaluate(() => ({ doc: document.documentElement.scrollWidth, wide: [...document.querySelectorAll("#lockReview *")].filter(e => e.getBoundingClientRect().right > 376).length }));
  check("375 px: the page and every bubble fit", w.doc <= 375 && w.wide === 0, w);
  check("the tracked lines still draw above the queue", await pg.evaluate(() => document.querySelectorAll("#tracked section.brr-card").length > 3 && !!document.querySelector("#reviewTools #lockReview")));
  check("no page errors at 375 px", !errors.length, errors);
  if (process.env.LR_SHOT) {
    await ctx.close();
    const q = process.env.LR_QUEUE ? JSON.parse(fs.readFileSync(process.env.LR_QUEUE, "utf8")) : QUEUE;
    ({ ctx, pg, errors } = await open(b, fakeRepo(), { token: TOKEN, width: 375, queue: q }));
    await pg.evaluate(() => { const lr = document.getElementById("lockReview"); lr.nextElementSibling.style.display = "none"; });
    await pg.screenshot({ path: process.env.LR_SHOT, fullPage: true });
    console.log("screenshot: " + process.env.LR_SHOT);
  }
  // 6 nothing yet (before the 12-10 slate is graded)
  await ctx.close();
  ({ ctx, pg, errors } = await open(b, fakeRepo(), { queue: { since: "2026-12-10", pending: [], slates: [] } }));
  s = await state(pg);
  check("an empty queue says so plainly", s.count === "0 open" && /Nothing to review yet: the queue starts with the 12-10 slate/.test(s.text), s.text);
  await ctx.close();
  {   // the queue file not published yet (404): the same plain empty state, no error
    const c2 = await b.newContext(), p2 = await c2.newPage(), e2 = [];
    p2.on("pageerror", e => e2.push(e.message));
    await p2.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
    await p2.route(/sitenav\.js/, r => r.fulfill({ body: "", contentType: "text/javascript" }));
    await p2.route(/^http:\/\/results\.test\//, r => { const f = path.join(ROOT, new URL(r.request().url()).pathname); fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: "" }); });
    await p2.route(/dk_cbb_lock_queue\.json/, r => r.fulfill({ status: 404, body: "" }));
    await p2.route(/api\.github\.com/, r => r.fulfill({ status: 404, body: "{}" }));
    await p2.addInitScript(() => document.addEventListener("DOMContentLoaded", () => { const d = document.getElementById("reviewTools"); if (d) d.open = true; }));   // the review tools fold (2026-12-17)
    await p2.goto("http://results.test/cbb_results.html");
    await p2.waitForFunction(() => /Status: \d+ open/.test((document.getElementById("brr-lockrev") || {}).textContent || ""));
    const t = await p2.evaluate(() => document.getElementById("lockReview").innerText);
    check("queue not published yet (404): nothing to review, no error", /Nothing to review yet/.test(t) && !/Couldn/.test(t) && !e2.length, t);
    await c2.close();
  }
  await b.close();
  console.log("\n" + ok + " passed, " + bad + " failed");
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
