// The ownership-miss review on the CBB Results tab (own_review.js, 2026-12-09): node tests/own_review.js
// Against a made-up queue (no real player, no paid number) and a fake GitHub sync repo, as tests/lock_review.js: one bubble
// per player with ours vs real ownership and the miss, PUJ real ownership where played, the teammate offset and team net,
// the three sources' FP and minutes (not listed / no file), actual minutes, Gajewski value and the auto cause tag; Clear
// stays off until a reason (a preset or typed text) is given; the N open count; a cleared bubble disappears; the reason is
// written to own_reviews.json as {slate, dk_id, reason, note, cleared_at} and nothing else (no ownership or source number),
// merged with another device's entry that landed in between (409, re-read, retry); the token goes in the Authorization header
// only; a fresh device reads the file; no token keeps the clear on this device; 375 px fits; the lock-miss review and the
// Results cards still draw, and the lock-miss reasons file is never touched; an unpublished queue (404) reads plainly.
//
//   OR_SHOT=<png> OR_QUEUE=<queue json> node tests/own_review.js     (optional: a 375 px screenshot from another queue file)
const { chromium } = require("playwright");
const path = require("path"), fs = require("fs");
const ROOT = path.join(__dirname, "..");
let ok = 0, bad = 0;
const check = (name, cond, info) => { console.log((cond ? "PASS " : "FAIL ") + name + (cond || info === undefined ? "" : "  " + JSON.stringify(info).slice(0, 400))); cond ? ok++ : bad++; };
const TOKEN = "test-token-not-real-456";
const S1 = "2026-12-10_900001", S2 = "2026-12-11_900002";

const QUEUE = { since: "2026-12-10", miss_min: 15, pending: ["2026-12-12_900003"], slates: [
  { slate: S1, date: "2026-12-10", contest: "$1K And-One", entries: 1200, puj: "$4K Pull Up Jumper [$1K to 1st]", sources: ["ours", "Gajewski", "RotoWire"], players: [
    { dk_id: "2001", player: "Test Chalk", team: "AAA", game: "AAA@BBB", our_own: 10.04, real_own: 35.5, miss: 25.46, puj_real_own: 41.2,
      offset: { player: "Test Faded", miss: -18.3 }, team_net_miss: 4.1, fp: { US: 20.1, GJ: 25.4, RW: null }, min: { US: 24, GJ: 31.5, RW: null },
      act_min: 33, gj_value: 4.62, cause: "chalk concentration" },
    { dk_id: "2002", player: "Test Faded", team: "AAA", game: "AAA@BBB", our_own: 30, real_own: 11.7, miss: -18.3, puj_real_own: 9,
      offset: { player: "Test Chalk", miss: 25.46 }, team_net_miss: 4.1, fp: { US: 28, GJ: 22, RW: 23.5 }, min: { US: 30, GJ: 26, RW: 27 },
      act_min: 0, gj_value: 3.1, cause: "" }] },
  { slate: S2, date: "2026-12-11", contest: "$750 And-One", entries: 800, puj: null, sources: ["ours", "Gajewski"], players: [
    { dk_id: "2003", player: "Test Lonely", team: "CCC", game: "CCC@DDD", our_own: 2, real_own: 17, miss: 15, puj_real_own: null,
      offset: null, team_net_miss: 12.6, fp: { US: 12, GJ: null, RW: null }, min: { US: 15, GJ: null, RW: null },
      act_min: 22, gj_value: null, cause: "value" }] }] };

function fakeRepo() {
  const gh = {}, puts = [], auth = [];
  let nsha = 0, race = null;
  return { gh, puts, auth, raceOnce: e => { race = e; }, async route(r) {
    const q = r.request(), p = decodeURIComponent(q.url().split("/contents/")[1].split("?")[0]);
    auth.push(q.headers()["authorization"] || "");
    if (q.method() === "PUT") {
      const body = JSON.parse(q.postData());
      if (race && p === "own_reviews.json") {          // another device writes between this device's read and its put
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
  await pg.route(/dk_cbb_lock_queue\.json/, r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ since: "2026-12-10", pending: [], slates: [] }) }));
  await pg.route(/dk_cbb_own_queue\.json/, r => opt.status ? r.fulfill({ status: opt.status, body: "" }) : r.fulfill({ contentType: "application/json", body: JSON.stringify(opt.queue || QUEUE) }));
  await pg.route(/api\.github\.com\/repos\/[^/]+\/[^/]+\/contents\//, r => repo.route(r));
  if (opt.token !== undefined || opt.pending) await pg.addInitScript(([t, p]) => {
    if (t != null) localStorage.setItem("dkcbb:sync", JSON.stringify({ repo: "owner/dk-sync", token: t }));
    if (p && !sessionStorage.getItem("seeded")) { localStorage.setItem("dkcbb:ownrev:pending", JSON.stringify(p)); sessionStorage.setItem("seeded", "1"); }
  }, [opt.token == null ? null : opt.token, opt.pending || null]);
  await pg.addInitScript(() => document.addEventListener("DOMContentLoaded", () => { const d = document.getElementById("reviewTools"); if (d) d.open = true; }));   // the review tools fold (2026-12-17)
  await pg.goto("http://results.test/cbb_results.html");
  await pg.waitForFunction(() => /Status: \d+ open/.test((document.getElementById("brr-ownrev") || {}).textContent || ""));
  return { ctx, pg, errors };
}
const state = pg => pg.evaluate(() => ({
  keys: [...document.querySelectorAll("#ownReview .lr-bubble")].map(x => x.dataset.key),
  count: (document.querySelector("#ownReview .lr-count") || {}).textContent,
  text: document.getElementById("ownReview").innerText,
  html: document.documentElement.outerHTML }));
const bub = (pg, k) => pg.$eval('#ownReview [data-key="' + k + '"]', e => e.innerText);
const disabled = (pg, k) => pg.$eval('#ownReview [data-key="' + k + '"] .lr-clear', e => e.disabled);

(async () => {
  const b = await chromium.launch();
  // 1 render, with a token
  let repo = fakeRepo();
  let { ctx, pg, errors } = await open(b, repo, { token: TOKEN });
  let s = await state(pg);
  check("one bubble per player, newest night first, then the biggest miss; the N open count",
    s.keys.join() === [S2 + "|2003", S1 + "|2001", S1 + "|2002"].join() && s.count === "3 open", s);
  let t = await bub(pg, S1 + "|2001");
  check("bubble: player, team, date; ours vs real ownership, the contest and the miss; PUJ real where played",
    /Test Chalk/.test(t) && /AAA · 12-10/.test(t) && /Ownership: ours 10\.0% · real 35\.5% \(\$1K And-One\) · miss \+25\.5 · PUJ real 41\.2%/.test(t), t);
  check("bubble: the teammate offset with his miss, and the team's net miss",
    /Teammate offset: Test Faded −18\.3 · team net \+4\.1/.test(t), t);
  check("bubble: our, Gajewski and RotoWire FP and minutes (RotoWire not in his file: not listed), actual minutes, Gajewski value, cause tag",
    /FP: ours 20\.1 · Gajewski 25\.4 · RotoWire not listed/.test(t) && /Minutes: ours 24 · Gajewski 31\.5 · RotoWire not listed · played 33/.test(t)
    && /Gajewski value: 4\.6 FP per \$1K/.test(t) && /Auto tag: chalk concentration/.test(t), t);
  t = await bub(pg, S2 + "|2003");
  check("bubble: no PUJ that night -> no PUJ line; no offset -> none; a slate without a RotoWire file -> no file; Gajewski not listed",
    !/PUJ/.test(t) && /Teammate offset: none · team net \+12\.6/.test(t) && /RotoWire no file/.test(t) && /Gajewski not listed/.test(t)
    && /Gajewski value: not listed/.test(t) && /miss \+15\.0/.test(t), t);
  t = await bub(pg, S1 + "|2002");
  check("bubble: a negative miss, 0 minutes played, no tag", /miss −18\.3/.test(t) && /played 0/.test(t) && /No auto tag/.test(t), t);
  check("What / Status / Do, plain", /What: Players whose real ownership in the night's biggest contest/.test(s.text)
    && /Status: 3 open, 0 cleared, over 2 graded slates; 1 still to grade\./.test(s.text) && /Do: Give each a reason and clear it/.test(s.text), s.text);
  const opts = await pg.$$eval('#ownReview [data-key="' + S1 + '|2001"] .lr-preset option', os => os.map(o => o.value).filter(Boolean));
  check("the seven presets", opts.join("|") === "Teammate swap|Late news / scratch|Chalk team / game|Value / salary spot|Stale DK average|Vegas / total|Model miss", opts);
  check("free text up to 140 characters", (await pg.$eval('#ownReview [data-key="' + S1 + '|2001"] .lr-text', e => e.maxLength)) === 140);
  // Clear stays off until a reason is given
  const K1 = S1 + "|2001", K2 = S1 + "|2002", K3 = S2 + "|2003";
  let d0 = await disabled(pg, K1);
  await pg.fill('#ownReview [data-key="' + K1 + '"] .lr-text', "   ");
  let d1 = await disabled(pg, K1);
  await pg.fill('#ownReview [data-key="' + K1 + '"] .lr-text', "");
  await pg.selectOption('#ownReview [data-key="' + K1 + '"] .lr-preset', "Teammate swap");
  let d2 = await disabled(pg, K1);
  await pg.selectOption('#ownReview [data-key="' + K1 + '"] .lr-preset', "");
  let d3 = await disabled(pg, K1);
  check("Clear disabled with no reason and with blank text; enabled by a preset; off again when the preset is taken back",
    d0 === true && d1 === true && d2 === false && d3 === true, [d0, d1, d2, d3]);
  // 2 clear with a preset plus text, while another device's entry lands in between (409 -> re-read, merge, retry)
  const other = { slate: S1, dk_id: "2002", reason: "Late news / scratch", note: "", cleared_at: "2026-12-11T01:00:00.000Z" };
  repo.raceOnce(other);
  await pg.selectOption('#ownReview [data-key="' + K1 + '"] .lr-preset', "Teammate swap");
  await pg.fill('#ownReview [data-key="' + K1 + '"] .lr-text', "faded teammate's minutes went to him");
  await pg.click('#ownReview [data-key="' + K1 + '"] .lr-clear');
  await pg.waitForFunction(() => /Reasons save to your sync repo/.test(document.getElementById("ownReview").textContent));
  const raw = repo.gh["own_reviews.json"].text, file = JSON.parse(raw);
  const mine = file.reviews.find(r => r.dk_id === "2001");
  check("own_reviews.json: {kind, about, reviews}; each review exactly {slate, dk_id, reason, note, cleared_at}",
    file.kind === "dk-own-reviews" && Object.keys(file).join() === "kind,about,reviews"
    && mine && Object.keys(mine).join() === "slate,dk_id,reason,note,cleared_at" && mine.slate === S1 && mine.reason === "Teammate swap"
    && mine.note === "faded teammate's minutes went to him" && !isNaN(Date.parse(mine.cleared_at)), file);
  check("another device's entry written in between is kept (409, re-read, merged, retried)",
    file.reviews.some(r => r.dk_id === "2002" && r.reason === "Late news / scratch") && repo.puts.some(p => p.status === 409)
    && repo.puts.filter(p => p.status === 200).length === 1, repo.puts.map(p => p.status));
  check("the file carries no ownership or source number", file.reviews.every(r => Object.keys(r).join() === "slate,dk_id,reason,note,cleared_at")
    && !/"(our_own|real_own|miss|puj_real_own|fp|min|act_min|gj_value|offset|cause|US|GJ|RW)"|25\.4|35\.5|10\.04|31\.5|4\.62|18\.3/.test(raw), raw);
  check("only own_reviews.json is written: the lock-miss reasons file untouched", repo.puts.every(p => p.path === "own_reviews.json") && !repo.gh["lock_reviews.json"]);
  check("the token goes in the Authorization header only", repo.auth.every(a => a === "Bearer " + TOKEN) && !repo.puts.some(p => JSON.stringify(p.body || {}).includes(TOKEN)));
  s = await state(pg);
  check("cleared bubbles disappear (2002 cleared on the other device too) and the open count drops", s.keys.join() === K3 && s.count === "1 open", s.keys);
  check("the token is never on the page", !s.html.includes(TOKEN));
  check("the lock-miss review still draws beside it", await pg.evaluate(() => !!document.getElementById("brr-lockrev") && !!document.querySelector("#ownReview + #lockReview")));
  check("no page errors", !errors.length, errors);
  await ctx.close();
  // 3 a fresh device (no localStorage): reads the file, shows both cleared; with no token a typed reason alone stays on this device
  ({ ctx, pg, errors } = await open(b, repo, {}));
  s = await state(pg);
  check("a fresh device reads the file: the cleared bubbles stay cleared", s.keys.join() === K3 && /1 open, 2 cleared/.test(s.text), s);
  check("with no token it says reasons save on this device only", /save on this device only: add your sync token on the DK page/.test(s.text), s.text);
  const nPut = repo.puts.length;
  await pg.fill('#ownReview [data-key="' + K3 + '"] .lr-text', "x".repeat(150));
  const typed = await pg.$eval('#ownReview [data-key="' + K3 + '"] .lr-text', e => e.value.length);
  check("typed text alone enables Clear; the box stops at 140", (await disabled(pg, K3)) === false && typed === 140, typed);
  await pg.click('#ownReview [data-key="' + K3 + '"] .lr-clear');
  s = await state(pg);
  const pend = await pg.evaluate(() => JSON.parse(localStorage.getItem("dkcbb:ownrev:pending") || "[]"));
  check("no token: the clear hides the bubble, stays on this device, writes nothing; a typed reason alone is reason Other with the note",
    s.count === "0 open" && pend.length === 1 && pend[0].dk_id === "2003" && pend[0].reason === "Other" && pend[0].note.length === 140 && repo.puts.length === nPut, { pend, n: repo.puts.length });
  check("the lock-miss pending store untouched", (await pg.evaluate(() => localStorage.getItem("dkcbb:lockrev:pending"))) === null);
  await ctx.close();
  // 4 the pending clear is sent on the next load with a token, merged with what's there
  ({ ctx, pg, errors } = await open(b, repo, { token: TOKEN, pending: pend }));
  await pg.waitForFunction(() => /Reasons save to your sync repo/.test(document.getElementById("ownReview").textContent));
  const f2 = JSON.parse(repo.gh["own_reviews.json"].text);
  check("a clear kept on a device is sent on the next load and merged (3 entries, none lost)", f2.reviews.length === 3 && ["2001", "2002", "2003"].every(id => f2.reviews.some(r => r.dk_id === id)), f2.reviews);
  check("sent: nothing left pending", (await pg.evaluate(() => localStorage.getItem("dkcbb:ownrev:pending"))) === "[]");
  await ctx.close();
  // 5 375 px: nothing wider than the screen; the lock-miss review and the tracked lines still draw
  ({ ctx, pg, errors } = await open(b, fakeRepo(), { token: TOKEN, width: 375 }));
  await pg.waitForFunction(() => document.querySelector("#tracked .tk-line"));
  const w = await pg.evaluate(() => ({ doc: document.documentElement.scrollWidth, wide: [...document.querySelectorAll("#ownReview *")].filter(e => e.getBoundingClientRect().right > 376).length }));
  check("375 px: the page and every bubble fit", w.doc <= 375 && w.wide === 0, w);
  check("the lock-miss review and the tracked lines still draw", await pg.evaluate(() => !!document.getElementById("brr-lockrev") && document.querySelectorAll("#tracked section.brr-card").length > 3));
  check("no page errors at 375 px", !errors.length, errors);
  if (process.env.OR_SHOT) {
    await ctx.close();
    const q = process.env.OR_QUEUE ? JSON.parse(fs.readFileSync(process.env.OR_QUEUE, "utf8")) : QUEUE;
    ({ ctx, pg, errors } = await open(b, fakeRepo(), { token: TOKEN, width: 375, queue: q }));
    await pg.evaluate(() => { document.getElementById("lockReview").style.display = "none"; document.getElementById("results").style.display = "none"; });
    await pg.screenshot({ path: process.env.OR_SHOT, fullPage: true });
    console.log("screenshot: " + process.env.OR_SHOT);
  }
  await ctx.close();
  // 6 nothing yet, and the queue not published yet (404): the same plain empty state, no error
  ({ ctx, pg, errors } = await open(b, fakeRepo(), { queue: { since: "2026-12-10", pending: [], slates: [] } }));
  s = await state(pg);
  check("an empty queue says so plainly", s.count === "0 open" && /Nothing to review yet: the queue starts with the 12-10 slate/.test(s.text), s.text);
  await ctx.close();
  ({ ctx, pg, errors } = await open(b, fakeRepo(), { status: 404 }));
  s = await state(pg);
  check("queue not published yet (404): nothing to review, no error", s.count === "0 open" && /Nothing to review yet/.test(s.text) && !/Couldn/.test(s.text) && !errors.length, s.text);
  await ctx.close();
  await b.close();
  console.log("\n" + ok + " passed, " + bad + " failed");
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
