// Auto-restore (2026-12-03, the operator: the same bank, cut and fill on every device without pressing Restore from
// sync). Against a fake GitHub: a newer build from another device loads by itself on a clean tab (status says so) and
// isn't written straight back; a tab with unwritten changes is never replaced (the newer-build warning instead); an
// older remote build changes nothing; coming back to the tab loads a newer build, at most every AUTOPULL_MS; opening the
// slate (syncPull) loads one too.
//
//   node tests/dk_autorestore.js
const { chromium } = require("playwright");
const path = require("path");
const ROOT = path.join(__dirname, ".."), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }

(async () => {
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|bank_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
  const gh = {}, puts = []; let nsha = 0;
  await pg.route(/api\.github\.com\/repos\/[^/]+\/[^/]+\/contents\//, r => {
    const q = r.request(), p = decodeURIComponent(q.url().split("/contents/")[1].split("?")[0]);
    if (q.method() === "PUT") {
      const body = JSON.parse(q.postData());
      if (gh[p] && body.sha !== gh[p].sha) { puts.push({ path: p, status: 409 }); return r.fulfill({ status: 409, body: "{}" }); }
      gh[p] = { text: Buffer.from(body.content, "base64").toString("utf8"), sha: "s" + (++nsha) };
      puts.push({ path: p, status: 200 });
      return r.fulfill({ contentType: "application/json", body: JSON.stringify({ content: { sha: gh[p].sha } }) });
    }
    if (!gh[p]) return r.fulfill({ status: 404, body: "{}" });
    if (/raw/.test(q.headers()["accept"] || "")) return r.fulfill({ contentType: "application/json", body: gh[p].text });
    return r.fulfill({ contentType: "application/json", body: JSON.stringify({ sha: gh[p].sha, content: "", encoding: "none" }) });
  });
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector(".row");
  const wait = ms => pg.waitForTimeout(ms);
  // a 12-lineup bank, written once: this tab is clean
  const setup = await pg.evaluate(async () => {
    AUTOSAVE_MS = 300; localStorage.setItem("dkcbb:sync", JSON.stringify({ repo: "me/dk-sync", token: "t" }));
    const ids = rows.filter(r => r.status !== "Out").slice(0, 30).map(r => r.id), L = [];
    for (let i = 0; i < 12; i++) L.push({ ids: ids.slice(i, i + 8), slots: ids.slice(i, i + 8) });
    bankAdd(L, "auto idea");
    await buildWrite(false);
    return { path: buildPath(), cid: String((slate.contests || [{ id: "c1" }])[0].id), clean: buildClean() };
  });
  check("setup: the bank written, the tab clean", setup.clean && !!gh[setup.path], JSON.stringify(setup));
  // another device's build: n lineups, changed at t
  const remote = (n, t) => pg.evaluate(([n, t]) => { const d = buildDoc(); d.pool = d.pool.slice(0, n); if (d.slots) d.slots = d.slots.slice(0, n);
    d.tags = (d.tags || []).slice(0, n); d.cut_state = null; d.final = null; d.portfolios = {}; d.entries_n = {}; d.variant_of = {};
    d.changed_at = d.saved_at = new Date(t).toISOString(); return JSON.stringify(d); }, [n, t]);
  const H = 3600e3;

  // 1. newer remote, clean tab: loaded, status, counted as written, not written back
  gh[setup.path] = { text: await remote(5, Date.now() + H), sha: "dev2" };
  let n0 = puts.length;
  const r1 = await pg.evaluate(async () => ({ ok: await buildAutoPull(), n: BANK.lineups.length, st: $("cutStatus").textContent, sha: AUTOSAVE.wroteSha, clean: buildClean(), warn: AUTOSAVE.warn }));
  await wait(900);
  check("newer remote, clean tab: loaded by itself", r1.ok && r1.n === 5, JSON.stringify(r1));
  check("status: 'Build updated from sync (changed h:mm, another device)'", /^Build updated from sync \(changed \d{1,2}:\d\d.*another device\)/.test(r1.st), r1.st);
  check("after the load: counted as written (its sha), tab clean, no warning", r1.sha === "dev2" && r1.clean && !r1.warn, JSON.stringify(r1));
  check("no write-back loop: nothing written after the load", puts.length === n0 && gh[setup.path].sha === "dev2", JSON.stringify(puts.slice(n0)));
  const again = await pg.evaluate(async () => buildAutoPull());
  check("the same remote build again: nothing to do", again === false && puts.length === n0);

  // 2. a local change after the load writes normally (the remote sha is ours now)
  await pg.evaluate(cid => { PF = {}; PF[cid] = [0, 1]; pfSave(); }, setup.cid);
  await wait(900);
  check("a later change on this tab writes over the loaded build", puts.slice(n0).filter(p => p.path === setup.path && p.status === 200).length === 1 && JSON.parse(gh[setup.path].text).portfolios[setup.cid].length === 2, JSON.stringify(puts.slice(n0)));

  // 3. newer remote, dirty tab (an unwritten change): not loaded, the warning
  await pg.evaluate(() => { AUTOSAVE_MS = 60000; });
  await pg.evaluate(cid => { PF[cid] = [0, 1, 2]; pfSave(); }, setup.cid);
  gh[setup.path] = { text: await remote(3, Date.now() + 2 * H), sha: "dev3" };
  const r3 = await pg.evaluate(async () => ({ ok: await buildAutoPull(), n: BANK.lineups.length, pf: Object.values(PF)[0].length }));
  check("newer remote, tab with a pending change: not loaded, local work kept", !r3.ok && r3.n === 5 && r3.pf === 3, JSON.stringify(r3));
  // pending cleared but never written (changed after the last write): still dirty
  const r3b = await pg.evaluate(async () => { clearTimeout(SYNC.timers.build); AUTOSAVE.pending = false; autoPaint();
    return { ok: await buildAutoPull(), n: BANK.lineups.length, warn: AUTOSAVE.warn, cls: $("autoSaveSt").className }; });
  check("newer remote, a change never written: not loaded, red newer-build warning", !r3b.ok && r3b.n === 5 && /newer build/.test(r3b.warn) && r3b.cls === "bad", JSON.stringify(r3b));

  // 4. older remote: nothing (this tab's change written first)
  await pg.evaluate(() => { AUTOSAVE_MS = 300; AUTOSAVE.warn = ""; });
  gh[setup.path] = { text: await remote(4, Date.now() - 2 * H), sha: "old1" };
  await pg.evaluate(async () => { await buildWrite(true); });
  gh[setup.path] = { text: await remote(4, Date.now() - 2 * H), sha: "old2" };
  const r4 = await pg.evaluate(async () => ({ ok: await buildAutoPull(), n: BANK.lineups.length }));
  check("older remote build: not loaded", !r4.ok && r4.n === 5, JSON.stringify(r4));

  // 5. coming back to the tab: a newer build loads; a second return inside AUTOPULL_MS doesn't fetch again
  gh[setup.path] = { text: await remote(4, Date.now() + 3 * H), sha: "dev4" };
  const vis = () => pg.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" }); document.dispatchEvent(new Event("visibilitychange")); });
  await pg.evaluate(() => { autoPullAt = 0; });
  await vis(); await wait(600);
  check("tab visible again: the newer build loads", (await pg.evaluate(() => BANK.lineups.length)) === 4);
  gh[setup.path] = { text: await remote(3, Date.now() + 4 * H), sha: "dev5" };
  await vis(); await wait(600);
  check("a second return within 20 s: not fetched again", (await pg.evaluate(() => BANK.lineups.length)) === 4);
  await pg.evaluate(() => { autoPullAt = Date.now() - AUTOPULL_MS - 1; });
  await vis(); await wait(600);
  check("after 20 s: the next return loads", (await pg.evaluate(() => BANK.lineups.length)) === 3);

  // 6. opening the slate (syncPull) loads a newer build
  gh[setup.path] = { text: await remote(2, Date.now() + 5 * H), sha: "dev6" };
  n0 = puts.length;
  await pg.evaluate(async () => { await syncPull(); });
  await wait(900);
  check("slate open (syncPull): the newer build loads, not written back", (await pg.evaluate(() => BANK.lineups.length)) === 2 && puts.length === n0 && gh[setup.path].sha === "dev6");
  check("no page errors", !errors.length, errors.join(" | "));
  await b.close();
  console.log(passes.map(p => "ok   " + p).concat(fails.map(f => "FAIL " + f)).join("\n"));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
