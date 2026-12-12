// X / L / punt-in sync (2026-12-12): marks.json carries state.excl, state.lock and state.deepIn, and a pull takes them.
// A fake sync repo (the GitHub contents API, in memory). Jon's sequence: the phone X's players (togglePool) and locks one,
// taps Sync now; a fresh computer profile opens the slate and has the same X / L. An older marks file without the new
// fields keeps the computer's own. dk_page / guards untouched (the sync is off without a token).
//   node tests/dk_sync_marks.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const REPO = {}; let seq = 0;      // path -> {text, sha}

async function open(seed) {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "syncmk-")), { viewport: { width: 1200, height: 900 } });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  // the fake repo is routed after this one: Playwright tries the latest route first
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
  await pg.route(/api\.github\.com\/repos\/test\/sync\/contents\//, async r => {
    const p = decodeURIComponent(r.request().url().split("/contents/")[1].split("?")[0]), m = r.request().method();
    if (m === "GET") return REPO[p] ? r.fulfill({ contentType: "application/json", body: JSON.stringify({ sha: REPO[p].sha, content: Buffer.from(REPO[p].text, "utf8").toString("base64") }) })
                                    : r.fulfill({ status: 404, body: "{}" });
    const b = JSON.parse(r.request().postData()); REPO[p] = { text: Buffer.from(b.content, "base64").toString("utf8"), sha: "s" + (++seq) };
    return r.fulfill({ contentType: "application/json", body: JSON.stringify({ content: { sha: REPO[p].sha } }) });
  });
  await pg.addInitScript(sd => { try { localStorage.setItem("dkcbb:sync", JSON.stringify({ repo: "test/sync", token: "test-only" })); if (sd) localStorage.setItem(sd.k, sd.v); } catch (e) {} }, seed || null);
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  await pg.waitForTimeout(1500);       // the slate-open pull
  return { ctx, pg, errors };
}
const marksPath = () => Object.keys(REPO).find(p => /marks\.json$/.test(p));

(async () => {
  // the phone: X two players, L one, bring a punt in if there is one; Sync now
  const ph = await open();
  const picked = await ph.pg.evaluate(() => {
    const live = rows.filter(r => r.status !== "Out" && !r.deepOut), x = [live[3].id, live[5].id], l = live[0].id, punt = rows.find(r => r.deepOut && r.status !== "Out");
    x.forEach(id => togglePool(id)); state.lock[l] = 1; if (punt) togglePool(punt.id); save();
    return { excl: Object.keys(state.excl).sort(), lock: Object.keys(state.lock).sort(), deepIn: Object.keys(state.deepIn).sort() };
  });
  await ph.pg.evaluate(() => $("syncNow").click()); await ph.pg.waitForTimeout(4500);
  const sent = marksPath() && JSON.parse(REPO[marksPath()].text);
  check("phone: marks.json carries excl, lock and deepIn", sent && Object.keys(sent.excl).sort().join() === picked.excl.join() && Object.keys(sent.lock).sort().join() === picked.lock.join()
        && Object.keys(sent.deepIn).sort().join() === picked.deepIn.join() && picked.excl.length === 2, JSON.stringify([picked, sent && [sent.excl, sent.lock, sent.deepIn]]));
  await ph.ctx.close();
  // the computer: a fresh profile opens the slate
  const pc = await open();
  await pc.pg.waitForFunction(() => Object.keys(state.excl || {}).length > 0, null, { timeout: 15000 }).catch(() => {});
  const got = await pc.pg.evaluate(() => ({ excl: Object.keys(state.excl).sort(), lock: Object.keys(state.lock).sort(), deepIn: Object.keys(state.deepIn).sort(),
    out: Object.keys(state.excl).map(id => poolOut(byId(id))), st: $("status").textContent }));
  check("computer (fresh profile): the phone's X / L / punt-in after opening the slate", got.excl.join() === picked.excl.join() && got.lock.join() === picked.lock.join() && got.deepIn.join() === picked.deepIn.join(), JSON.stringify([got, picked]));
  check("computer: X'd players out of the pool (applyOuts ran)", got.out.every(Boolean), JSON.stringify(got.out));
  // an older marks file (no excl / lock / deepIn), newer than the computer's: the computer keeps its own X / L
  // Jon's computer: the slate opened this morning under the old code (its state has the old _mk only, an older time, and a stale
  // X of its own); the phone writes later; opening with the new code must take the phone's X / L, not stamp its own as newer
  const st = { proj: {}, lock: {}, excl: { "44942900": 1 }, cap: {}, floor: {}, outs: {}, ins: {}, deepIn: {}, stars: {}, rules: [], qplay: {}, idea: "", syncAt: Date.now() - 3600e3 };
  st._mk = JSON.stringify([st.outs, st.ins, st.proj, st.idea, st.qplay, st.stars]);
  const pc2 = await open({ k: "dkcbb:" + marksPath().split("/")[1], v: JSON.stringify(st) });
  await pc2.pg.waitForFunction(() => Object.keys(state.lock || {}).length > 0, null, { timeout: 15000 }).catch(() => {});
  const got2 = await pc2.pg.evaluate(() => ({ excl: Object.keys(state.excl).sort(), lock: Object.keys(state.lock).sort() }));
  check("computer with this morning's old-code state: the phone's X / L win (its own stale X not stamped newer)", got2.excl.join() === picked.excl.join() && got2.lock.join() === picked.lock.join(), JSON.stringify([got2, picked]));
  await pc2.ctx.close();
  const keep = await pc.pg.evaluate(() => ({ excl: Object.assign({}, state.excl), lock: Object.assign({}, state.lock) }));
  const old = JSON.parse(REPO[marksPath()].text); delete old.excl; delete old.lock; delete old.deepIn; old.at = Date.now() + 60000; old.outs = { x1: 1 };
  REPO[marksPath()] = { text: JSON.stringify(old), sha: "s" + (++seq) };
  const after = await pc.pg.evaluate(async () => { await syncPull(); return { excl: Object.assign({}, state.excl), lock: Object.assign({}, state.lock), outs: Object.assign({}, state.outs) }; });
  check("an older marks file without the new fields: outs taken, local X / L kept", JSON.stringify(after.excl) === JSON.stringify(keep.excl) && JSON.stringify(after.lock) === JSON.stringify(keep.lock) && after.outs.x1 === 1, JSON.stringify([after, keep]));
  check("no page errors", !ph.errors.length && !pc.errors.length, JSON.stringify([ph.errors, pc.errors]));
  await pc.ctx.close();
  passes.forEach(p => console.log("ok   " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
