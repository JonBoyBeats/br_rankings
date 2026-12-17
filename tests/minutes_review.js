// The minutes-miss review on the CBB Results tab (minutes_review.js, 2026-12-16): node tests/minutes_review.js
// Against a made-up data file (no real player) and a fake GitHub sync repo, as tests/own_review.js: one bubble per miss,
// biggest |miss| first, with projected / played / miss, tags, the auto cause and its rule, knowable and its basis; the
// summary tables by cause and by knowable for the baseline and for the latest night (the view switch); sorting by newest
// night and by cause; Save stays off until a comment or a cause override is given; the comment and override are written to
// minutes_reviews.json as {slate, dk_id, cause, comment, saved_at} and nothing else (no minutes number), merged with
// another device's entry that landed in between (409, re-read, retry); the token goes in the Authorization header only; a
// fresh device reads the file; no token keeps the save on this device and sends it on the next load; 375 px fits; the
// ownership- and lock-miss reviews and the Results cards still draw, and their reasons files are never touched.
//
//   MR_SHOT=<png> MR_DATA=<data json> node tests/minutes_review.js     (optional: a 375 px screenshot from another data file)
const { chromium } = require("playwright");
const path = require("path"), fs = require("fs");
const ROOT = path.join(__dirname, "..");
let ok = 0, bad = 0;
const check = (name, cond, info) => { console.log((cond ? "PASS " : "FAIL ") + name + (cond || info === undefined ? "" : "  " + JSON.stringify(info).slice(0, 400))); cond ? ok++ : bad++; };
const TOKEN = "test-token-not-real-789";
const S1 = "2026-12-10_900001", S2 = "2026-12-11_900002";
const CAUSES = ["late news / scratch", "foul trouble / injury in game", "rotation change", "blowout", "Q", "newcomer / few games", "unexplained"];
const row = (slate, dk_id, subject, team, proj, played, cause, knowable, extra) => Object.assign({ slate, date: slate.slice(0, 10), draft_group: slate.slice(11),
  subject, team, dk_id, proj, played, miss: played - proj, tags: [], candidates: [cause], cause, cause_rule: "tag: x", knowable, knowable_basis: "basis " + subject, game: "", jon_comment: "" }, extra || {});
const ROWS = [
  row(S1, "3001", "Test Sitter", "AAA", 30, 0, "late news / scratch", "unsure", { tags: ["late news / scratch", "Q status"], cause_rule: "tag: late news / scratch", knowable_basis: "Q at lock, not ruled out before his game" }),
  row(S1, "3002", "Test Riser", "AAA", 10, 28, "rotation change", "yes", { tags: ["teammate out"], knowable_basis: "teammate Out at lock (Test Sitter)" }),
  row(S2, "3003", "Test Blown", "BBB", 32, 20, "blowout", "no", { tags: ["blowout"] }),
  row(S2, "3004", "Test Mystery", "CCC", 20, 34, "unexplained", "unsure", { tags: ["unexplained"], candidates: [], cause_rule: "no tag explains minutes" })];
const sum = rs => { const t = rs.reduce((a, r) => a + Math.abs(r.miss), 0), by = (k, order) => order.map(v => { const s = rs.filter(r => r[k] === v), m = s.reduce((a, r) => a + Math.abs(r.miss), 0);
  return { [k]: v, n: s.length, n_share: Math.round(1000 * s.length / rs.length) / 1000, abs_min: m, err_share: Math.round(1000 * m / t) / 1000 }; });
  return { n: rs.length, nights: new Set(rs.map(r => r.date)).size, slates: new Set(rs.map(r => r.slate)).size, abs_min: t, by_cause: by("cause", CAUSES), by_knowable: by("knowable", ["yes", "no", "unsure"]) }; };
const DATA = { kind: "dk-cbb-minutes-review", generated_at: "2026-12-12T12:00Z", since: "2026-11-20", causes: CAUSES, knowable: ["yes", "no", "unsure"],
  baseline: Object.assign(sum(ROWS), { last: "2026-12-11" }), latest: Object.assign(sum(ROWS.filter(r => r.date === "2026-12-11")), { date: "2026-12-11" }),
  rows: ROWS.slice().sort((a, b) => Math.abs(b.miss) - Math.abs(a.miss)) };

function fakeRepo() {
  const gh = {}, puts = [], auth = [];
  let nsha = 0, race = null;
  return { gh, puts, auth, raceOnce: e => { race = e; }, async route(r) {
    const q = r.request(), p = decodeURIComponent(q.url().split("/contents/")[1].split("?")[0]);
    auth.push(q.headers()["authorization"] || "");
    if (q.method() === "PUT") {
      const body = JSON.parse(q.postData());
      if (race && p === "minutes_reviews.json") {      // another device writes between this device's read and its put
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
    const u = new URL(r.request().url());
    if (u.pathname === "/analysis/cbb/dk/minutes_review.json") return r.fulfill({ contentType: "application/json", body: JSON.stringify(opt.data || DATA) });
    const f = path.join(ROOT, decodeURIComponent(u.pathname));
    fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: "" });
  });
  await pg.route(/dk_cbb_lock_queue\.json/, r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ since: "2026-12-10", pending: [], slates: [] }) }));
  await pg.route(/dk_cbb_own_queue\.json/, r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ since: "2026-12-10", pending: [], slates: [] }) }));
  await pg.route(/api\.github\.com\/repos\/[^/]+\/[^/]+\/contents\//, r => repo.route(r));
  if (opt.token !== undefined || opt.pending) await pg.addInitScript(([t, p]) => {
    if (t != null) localStorage.setItem("dkcbb:sync", JSON.stringify({ repo: "owner/dk-sync", token: t }));
    if (p && !sessionStorage.getItem("seeded")) { localStorage.setItem("dkcbb:minrev:pending", JSON.stringify(p)); sessionStorage.setItem("seeded", "1"); }
  }, [opt.token == null ? null : opt.token, opt.pending || null]);
  await pg.addInitScript(() => document.addEventListener("DOMContentLoaded", () => { const d = document.getElementById("reviewTools"); if (d) d.open = true; }));   // the review tools fold (2026-12-17)
  await pg.goto("http://results.test/cbb_results.html");
  await pg.waitForFunction(() => /Status: \d+ to review/.test((document.getElementById("brr-minrev") || {}).textContent || ""));
  return { ctx, pg, errors };
}
const state = pg => pg.evaluate(() => ({
  keys: [...document.querySelectorAll("#minReview .lr-bubble")].map(x => x.dataset.key),
  count: (document.querySelector("#minReview .lr-count") || {}).textContent,
  text: document.getElementById("minReview").innerText,
  sum: [...document.querySelectorAll("#minReview table.mr-sum tbody tr")].map(tr => [...tr.children].map(td => td.textContent).join("|")),
  html: document.documentElement.outerHTML }));
const bub = (pg, k) => pg.$eval('#minReview [data-key="' + k + '"]', e => e.innerText);
const disabled = (pg, k) => pg.$eval('#minReview [data-key="' + k + '"] .lr-clear', e => e.disabled);
const K1 = S1 + "|3001", K2 = S1 + "|3002", K3 = S2 + "|3003", K4 = S2 + "|3004";

(async () => {
  const b = await chromium.launch();
  // 1 render, with a token: biggest miss first, the bubble's lines, the summary
  let repo = fakeRepo();
  let { ctx, pg, errors } = await open(b, repo, { token: TOKEN });
  let s = await state(pg);
  check("one bubble per miss, biggest |miss| first; the N to review count", s.keys.join() === [K1, K2, K4, K3].join() && s.count === "4 to review", s);
  let t = await bub(pg, K1);
  check("bubble: player, team, date; projected, played and the signed miss",
    /Test Sitter/.test(t) && /AAA · 12-10/.test(t) && /Minutes: projected 30 · played 0 · miss −30\.0/.test(t), t);
  check("bubble: the tags, the auto cause with its rule, knowable with its basis",
    /Tags: late news \/ scratch, Q status/.test(t) && /Cause: late news \/ scratch tag: late news \/ scratch/.test(t)
    && /Knowable at lock: unsure Q at lock, not ruled out before his game/.test(t), t);
  t = await bub(pg, K2);
  check("bubble: a positive miss", /miss \+18\.0/.test(t) && /Knowable at lock: yes teammate Out at lock/.test(t), t);
  check("What / Status / Do, plain", /What: Our biggest minutes misses each night/.test(s.text) && /Status: 4 to review, 0 reviewed, 2 nights since 11-20\./.test(s.text)
    && /Do: Add a comment or a different cause/.test(s.text), s.text);
  check("the baseline summary: every cause and every knowable row, the counts and shares as the data file has them",
    s.sum.length === 10 && s.sum[0] === "late news / scratch|1|25.0%|40.5%" && s.sum[2] === "rotation change|1|25.0%|24.3%"
    && s.sum[7] === "yes|1|25.0%|24.3%" && s.sum[9] === "unsure|2|50.0%|59.5%" && /4 misses, 74\.0 minutes missed in all/.test(s.text), s.sum);
  const opts = await pg.$$eval('#minReview [data-key="' + K1 + '"] .mr-cause option', os => os.map(o => o.value + "=" + o.textContent));
  check("the cause override: Auto (the auto cause) plus the seven categories", opts[0] === "=Auto: late news / scratch" && opts.slice(1).map(o => o.split("=")[0]).join("|") === CAUSES.join("|"), opts);
  check("comment up to 280 characters", (await pg.$eval('#minReview [data-key="' + K1 + '"] .lr-text', e => e.maxLength)) === 280);
  // sort and the view switch
  await pg.selectOption("#minReview .mr-sort", "newest");
  s = await state(pg);
  check("sort by newest night: 12-11 first, then the biggest miss within the night", s.keys.join() === [K4, K3, K1, K2].join(), s.keys);
  await pg.selectOption("#minReview .mr-sort", "cause");
  s = await state(pg);
  check("sort by cause: in the precedence order", s.keys.join() === [K1, K2, K3, K4].join(), s.keys);
  await pg.selectOption("#minReview .mr-sort", "miss");
  await pg.click('#minReview .mr-view[data-view="latest"]');
  s = await state(pg);
  check("latest night: only 12-11's misses, its own summary", s.keys.join() === [K4, K3].join() && /the night of 12-11/.test(s.text)
    && s.sum[3] === "blowout|1|50.0%|46.2%" && s.sum[6] === "unexplained|1|50.0%|53.8%" && /2 misses, 26\.0 minutes/.test(s.text), s);
  check("the view is remembered on this device", (await pg.evaluate(() => JSON.parse(localStorage.getItem("dkcbb:minrev:view")).view)) === "latest");
  await pg.click('#minReview .mr-view[data-view="all"]');
  // Save stays off until a comment or an override is given
  let d0 = await disabled(pg, K1);
  await pg.fill('#minReview [data-key="' + K1 + '"] .lr-text', "   ");
  let d1 = await disabled(pg, K1);
  await pg.fill('#minReview [data-key="' + K1 + '"] .lr-text', "");
  await pg.selectOption('#minReview [data-key="' + K1 + '"] .mr-cause', "Q");
  let d2 = await disabled(pg, K1);
  await pg.selectOption('#minReview [data-key="' + K1 + '"] .mr-cause', "");
  let d3 = await disabled(pg, K1);
  check("Save off with nothing and with blank text; on with an override; off again when it is taken back", d0 && d1 && !d2 && d3, [d0, d1, d2, d3]);
  // 2 save a comment and an override, while another device's entry lands in between (409 -> re-read, merge, retry)
  const other = { slate: S1, dk_id: "3002", cause: "", comment: "his teammate's minutes", saved_at: "2026-12-11T01:00:00.000Z" };
  repo.raceOnce(other);
  await pg.selectOption('#minReview [data-key="' + K1 + '"] .mr-cause', "Q");
  await pg.fill('#minReview [data-key="' + K1 + '"] .lr-text', "Q all day, sat");
  await pg.click('#minReview [data-key="' + K1 + '"] .lr-clear');
  await pg.waitForFunction(() => /Comments save to your sync repo/.test(document.getElementById("minReview").textContent));
  const raw = repo.gh["minutes_reviews.json"].text, file = JSON.parse(raw);
  const mine = file.reviews.find(r => r.dk_id === "3001");
  check("minutes_reviews.json: {kind, about, reviews}; each review exactly {slate, dk_id, cause, comment, saved_at}",
    file.kind === "dk-minutes-reviews" && Object.keys(file).join() === "kind,about,reviews" && mine && Object.keys(mine).join() === "slate,dk_id,cause,comment,saved_at"
    && mine.slate === S1 && mine.cause === "Q" && mine.comment === "Q all day, sat" && !isNaN(Date.parse(mine.saved_at)), file);
  check("another device's entry written in between is kept (409, re-read, merged, retried)",
    file.reviews.some(r => r.dk_id === "3002" && r.comment === "his teammate's minutes") && repo.puts.some(p => p.status === 409)
    && repo.puts.filter(p => p.status === 200).length === 1, repo.puts.map(p => p.status));
  check("the file carries no minutes number", !/"(proj|played|miss|tags|knowable|knowable_basis|cause_rule)"|30\.0|−30/.test(raw), raw);
  check("only minutes_reviews.json is written: the ownership and lock reasons files untouched",
    repo.puts.every(p => p.path === "minutes_reviews.json") && !repo.gh["own_reviews.json"] && !repo.gh["lock_reviews.json"]);
  check("the token goes in the Authorization header only", repo.auth.every(a => a === "Bearer " + TOKEN) && !repo.puts.some(p => JSON.stringify(p.body || {}).includes(TOKEN)));
  s = await state(pg);
  check("reviewed bubbles leave the list (3002 reviewed on the other device too) and the count drops", s.keys.join() === [K4, K3].join() && s.count === "2 to review", s.keys);
  check("the summary uses the automatic cause and says how many you overrode", s.sum[0] === "late news / scratch|1|25.0%|40.5%" && /you overrode 1\./.test(s.text), s.text);
  await pg.check("#minReview .mr-done-cb");
  t = await bub(pg, K1);
  check("show reviewed: the saved bubble comes back with yours, the form holding the saved values",
    /Yours: cause Q · Q all day, sat/.test(t) && (await pg.$eval('#minReview [data-key="' + K1 + '"] .mr-cause', e => e.value)) === "Q" && (await disabled(pg, K1)), t);
  check("the token is never on the page", !s.html.includes(TOKEN));
  check("the ownership- and lock-miss reviews still draw below it", await pg.evaluate(() => !!document.getElementById("brr-ownrev") && !!document.getElementById("brr-lockrev")
    && !!document.querySelector("#minReview + #ownReview + #lockReview")));
  check("no page errors", !errors.length, errors);
  await ctx.close();
  // 3 a fresh device (no localStorage): reads the file; with no token a save stays on this device
  ({ ctx, pg, errors } = await open(b, repo, {}));
  s = await state(pg);
  check("a fresh device reads the file: the reviewed bubbles stay reviewed", s.keys.join() === [K4, K3].join() && /2 to review, 2 reviewed/.test(s.text), s);
  check("with no token it says comments save on this device only", /save on this device only: add your sync token on the DK page/.test(s.text), s.text);
  const nPut = repo.puts.length;
  await pg.fill('#minReview [data-key="' + K3 + '"] .lr-text', "x".repeat(300));
  const typed = await pg.$eval('#minReview [data-key="' + K3 + '"] .lr-text', e => e.value.length);
  check("a comment alone enables Save; the box stops at 280", (await disabled(pg, K3)) === false && typed === 280, typed);
  await pg.click('#minReview [data-key="' + K3 + '"] .lr-clear');
  s = await state(pg);
  const pend = await pg.evaluate(() => JSON.parse(localStorage.getItem("dkcbb:minrev:pending") || "[]"));
  check("no token: the save hides the bubble, stays on this device, writes nothing; no override is cause \"\"",
    s.count === "1 to review" && pend.length === 1 && pend[0].dk_id === "3003" && pend[0].cause === "" && pend[0].comment.length === 280 && repo.puts.length === nPut, { pend, n: repo.puts.length });
  check("the other reviews' pending stores untouched", (await pg.evaluate(() => [localStorage.getItem("dkcbb:lockrev:pending"), localStorage.getItem("dkcbb:ownrev:pending")])).join() === ",");
  await ctx.close();
  // 4 the pending save is sent on the next load with a token, merged with what's there
  ({ ctx, pg, errors } = await open(b, repo, { token: TOKEN, pending: pend }));
  await pg.waitForFunction(() => /Comments save to your sync repo/.test(document.getElementById("minReview").textContent));
  const f2 = JSON.parse(repo.gh["minutes_reviews.json"].text);
  check("a save kept on a device is sent on the next load and merged (3 entries, none lost)", f2.reviews.length === 3 && ["3001", "3002", "3003"].every(id => f2.reviews.some(r => r.dk_id === id)), f2.reviews);
  check("sent: nothing left pending", (await pg.evaluate(() => localStorage.getItem("dkcbb:minrev:pending"))) === "[]");
  // a later save for the same miss replaces the earlier one on the page; both stay in the file
  await pg.check("#minReview .mr-done-cb");
  await pg.fill('#minReview [data-key="' + K1 + '"] .lr-text', "changed my mind");
  await pg.click('#minReview [data-key="' + K1 + '"] .lr-clear');
  await pg.waitForFunction(() => /Comments save to your sync repo/.test(document.getElementById("minReview").textContent) && /changed my mind/.test(document.getElementById("minReview").textContent));
  for (let i = 0; i < 50 && JSON.parse(repo.gh["minutes_reviews.json"].text).reviews.length < 4; i++) await pg.waitForTimeout(100);
  const f3 = JSON.parse(repo.gh["minutes_reviews.json"].text);
  t = await bub(pg, K1);
  check("a second save for a miss: the page shows the latest, the file keeps both", /Yours: cause Q · changed my mind/.test(t) && f3.reviews.filter(r => r.dk_id === "3001").length === 2, t);
  await ctx.close();
  // 5 375 px: nothing wider than the screen; the other reviews and the Results cards still draw below
  ({ ctx, pg, errors } = await open(b, fakeRepo(), { token: TOKEN, width: 375 }));
  await pg.waitForFunction(() => document.querySelector("#tracked .tk-line"));
  const w = await pg.evaluate(() => ({ doc: document.documentElement.scrollWidth, wide: [...document.querySelectorAll("#minReview *")].filter(e => e.getBoundingClientRect().right > 376).map(e => e.className) }));
  check("375 px: the page, the controls, the summary tables and every bubble fit", w.doc <= 375 && w.wide.length === 0, w);
  check("the other reviews and the Results cards still draw below", await pg.evaluate(() => !!document.getElementById("brr-lockrev") && !!document.getElementById("brr-ownrev")
    && document.querySelectorAll("#tracked section.brr-card").length > 3));
  check("no page errors at 375 px", !errors.length, errors);
  if (process.env.MR_SHOT) {
    await ctx.close();
    const d = process.env.MR_DATA ? JSON.parse(fs.readFileSync(process.env.MR_DATA, "utf8")) : DATA;
    ({ ctx, pg, errors } = await open(b, fakeRepo(), { token: TOKEN, width: 375, data: d }));
    await pg.evaluate(() => { ["ownReview", "lockReview", "results"].forEach(id => { document.getElementById(id).style.display = "none"; }); });
    await pg.screenshot({ path: process.env.MR_SHOT, fullPage: true });
    console.log("screenshot: " + process.env.MR_SHOT);
  }
  await ctx.close();
  // 6 more than a page of misses: 20 shown, then Show more
  const many = Object.assign({}, DATA, { rows: Array.from({ length: 27 }, (_, i) => row(S1, String(4000 + i), "Test P" + i, "DDD", 30, i, "unexplained", "unsure")) });
  ({ ctx, pg, errors } = await open(b, fakeRepo(), { data: many }));
  let n0 = (await state(pg)).keys.length;
  await pg.click("#minReview .mr-more");
  s = await state(pg);
  check("27 misses: 20 shown, Show more shows the rest, biggest first", n0 === 20 && s.keys.length === 27 && s.keys[0] === S1 + "|4000" && !errors.length, [n0, s.keys.length]);
  await ctx.close();
  await b.close();
  console.log("\n" + ok + " passed, " + bad + " failed");
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
