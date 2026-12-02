// The build auto-saves to the sync repo (2026-12-02: the work computer died before Save build and the 12-01 fill was
// lost). Checks against a fake GitHub: no token shows a red line; a change to the entries queues one debounced write of
// the build (the same file Save build writes) with the portfolios in it and the status "auto-saved"; hiding / closing
// the tab writes at once; a newer build in the repo from another device is never overwritten (a warning instead); a
// stale sha (409) is refetched and the write retried once; the build carries no paid number (the scan's proj is ours,
// the blend counts only).
//
//   node tests/dk_autosave.js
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
  // the fake sync repo: files by path {text, sha}; puts logged; fail409 makes the next PUT answer 409 once
  const gh = {}, puts = []; let fail409 = 0, nsha = 0;
  await pg.route(/api\.github\.com\/repos\/[^/]+\/[^/]+\/contents\//, r => {
    const q = r.request(), p = decodeURIComponent(q.url().split("/contents/")[1].split("?")[0]);
    if (q.method() === "PUT") {
      const body = JSON.parse(q.postData());
      if (fail409 > 0) { fail409--; puts.push({ path: p, status: 409, sha: body.sha }); return r.fulfill({ status: 409, body: "{}" }); }
      if (gh[p] && body.sha !== gh[p].sha) { puts.push({ path: p, status: 409, sha: body.sha }); return r.fulfill({ status: 409, body: "{}" }); }
      gh[p] = { text: Buffer.from(body.content, "base64").toString("utf8"), sha: "s" + (++nsha) };
      puts.push({ path: p, status: 200, sha: body.sha });
      return r.fulfill({ contentType: "application/json", body: JSON.stringify({ content: { sha: gh[p].sha } }) });
    }
    if (!gh[p]) return r.fulfill({ status: 404, body: "{}" });
    if (/raw/.test(q.headers()["accept"] || "")) return r.fulfill({ contentType: "application/json", body: gh[p].text });
    return r.fulfill({ contentType: "application/json", body: JSON.stringify({ sha: gh[p].sha, content: "", encoding: "none" }) });
  });
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector(".row");
  const wait = ms => pg.waitForTimeout(ms);
  const setup = await pg.evaluate(() => {
    AUTOSAVE_MS = 400; localStorage.removeItem("dkcbb:sync");
    const ids = rows.filter(r => r.status !== "Out").slice(0, 30).map(r => r.id), L = [];
    for (let i = 0; i < 12; i++) L.push({ ids: ids.slice(i, i + 8), slots: ids.slice(i, i + 8) });
    bankAdd(L, "auto idea");
    return { path: buildPath(), cid: String((slate.contests || [{ id: "c1" }])[0].id) };
  });
  // 1. no token: red line, nothing written
  await pg.evaluate(cid => { PF = {}; PF[cid] = [0, 1]; pfSave(); }, setup.cid);
  await wait(700);
  const r1 = await pg.evaluate(() => ({ txt: $("autoSaveSt").textContent, cls: $("autoSaveSt").className, banner: !$("storeBanner").hidden, btxt: $("storeBanner").textContent }));
  check("no token: red 'Build not auto-saved: no sync token', nothing written", /Build not auto-saved: no sync token/.test(r1.txt) && r1.cls === "bad" && !puts.length, JSON.stringify(r1));
  check("no token with entries picked: the red banner says the entries aren't saved", r1.banner && /not auto-saved/.test(r1.btxt), r1.btxt);
  // 2. token on: several changes inside the window make ONE write, after the debounce, with the portfolios
  await pg.evaluate(() => { localStorage.setItem("dkcbb:sync", JSON.stringify({ repo: "me/dk-sync", token: "t" })); AUTOSAVE.err = ""; autoPaint(); });
  await pg.evaluate(cid => { PF[cid] = [0, 1, 2]; pfSave(); PF[cid] = [0, 1, 2, 3]; pfSave(); }, setup.cid);
  const early = puts.length; await wait(150); const mid = puts.length;
  await wait(900);
  const r2 = await pg.evaluate(() => ({ txt: $("autoSaveSt").textContent, banner: !$("storeBanner").hidden }));
  const doc2 = gh[setup.path] ? JSON.parse(gh[setup.path].text) : null;
  check("token on: debounced (nothing written straight away), then one write of the build", early === 0 && mid === 0 && puts.filter(p => p.path === setup.path && p.status === 200).length === 1, JSON.stringify(puts));
  check("the written build has tonight's portfolios and a changed_at", doc2 && doc2.kind === "build" && doc2.portfolios[setup.cid].length === 4 && !!doc2.changed_at, doc2 && JSON.stringify(doc2.portfolios));
  check("status: 'auto-saved h:mm', banner down", /auto-saved \d/.test(r2.txt) && !r2.banner, JSON.stringify(r2));
  // 3. hidden tab / pagehide: written at once, before the debounce
  await pg.evaluate(() => { AUTOSAVE_MS = 60000; });
  let n0 = puts.length;
  await pg.evaluate(cid => { PF[cid] = [0, 1, 2, 3, 4]; pfSave(); Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange")); }, setup.cid);
  await wait(500);
  const docH = JSON.parse(gh[setup.path].text);
  check("tab hidden: the pending change is written at once", puts.slice(n0).filter(p => p.path === setup.path && p.status === 200).length === 1 && docH.portfolios[setup.cid].length === 5, JSON.stringify(puts.slice(n0)));
  n0 = puts.length;
  await pg.evaluate(cid => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" }); PF[cid] = [5]; pfSave(); window.dispatchEvent(new Event("pagehide")); }, setup.cid);
  await wait(500);
  check("pagehide: the pending change is written at once", puts.slice(n0).filter(p => p.path === setup.path && p.status === 200).length === 1 && JSON.parse(gh[setup.path].text).portfolios[setup.cid][0] === 5, JSON.stringify(puts.slice(n0)));
  // 4. a newer build in the repo from another device: not overwritten, a warning
  await pg.evaluate(() => { AUTOSAVE_MS = 300; });
  const later = new Date(Date.now() + 3600e3).toISOString();
  gh[setup.path] = { text: JSON.stringify({ kind: "build", saved_at: later, changed_at: later, pool: [], portfolios: { other: [1] } }), sha: "phone1" };
  n0 = puts.length;
  await pg.evaluate(cid => { PF[cid] = [6]; pfSave(); }, setup.cid);
  await wait(900);
  const r4 = await pg.evaluate(() => ({ txt: $("autoSaveSt").textContent, cls: $("autoSaveSt").className }));
  check("newer remote build (another device): not overwritten, the status says so in red", !puts.slice(n0).some(p => p.path === setup.path) && JSON.parse(gh[setup.path].text).portfolios.other && /newer build/.test(r4.txt) && r4.cls === "bad", JSON.stringify([r4, puts.slice(n0)]));
  // an older remote build by someone else: overwritten
  gh[setup.path] = { text: JSON.stringify({ kind: "build", saved_at: "2026-01-01T00:00:00Z", pool: [], portfolios: {} }), sha: "old1" };
  n0 = puts.length;
  await pg.evaluate(cid => { PF[cid] = [7]; pfSave(); }, setup.cid);
  await wait(900);
  check("older remote build: this tab's newer one is written", puts.slice(n0).filter(p => p.path === setup.path && p.status === 200).length === 1 && JSON.parse(gh[setup.path].text).portfolios[setup.cid][0] === 7, JSON.stringify(puts.slice(n0)));
  // 5. a stale sha (another write in between): 409, refetch, retried once
  fail409 = 1; n0 = puts.length;
  await pg.evaluate(cid => { PF[cid] = [8]; pfSave(); }, setup.cid);
  await wait(900);
  const r5 = puts.slice(n0).filter(p => p.path === setup.path);
  check("409 on the write: the sha is refetched and the write retried once", r5.length === 2 && r5[0].status === 409 && r5[1].status === 200 && JSON.parse(gh[setup.path].text).portfolios[setup.cid][0] === 8, JSON.stringify(r5));
  // 6. a write that fails: red, banner with entries picked
  fail409 = 5; n0 = puts.length;
  await pg.evaluate(cid => { PF[cid] = [9]; pfSave(); }, setup.cid);
  await wait(900);
  const r6 = await pg.evaluate(() => ({ txt: $("autoSaveSt").textContent, banner: !$("storeBanner").hidden }));
  check("a write that fails: red 'Build not auto-saved' and the banner", /Build not auto-saved: save failed/.test(r6.txt) && r6.banner, JSON.stringify(r6));
  fail409 = 0;
  // 7. no paid numbers: blend on, the scan's per-player proj is ours alone; blend counts only
  const r7 = await pg.evaluate(() => {
    const r = rows.find(x => x.status !== "Out" && x.fp_dk > 5);
    BLEND = { blend: { [r.id]: r.fp_dk * 1.5 }, sources: [{ source: "gajewski", rows: 3, matched: 1 }], changed: 1, splits: 0, at: "x" };
    SCAN = { draft_group: slate.draft_group_id, players: [{ id: r.id, key: r.name, proj: proj(r), fown: 10 }], rows: [], teamRoll: [{ team: r.team, core: [{ id: r.id, proj: proj(r) }], lev: [] }] };
    const d = buildDoc(), s = JSON.stringify(d);
    const out = { blendProj: proj(r), ours: projOurs(r), scanP: d.scan.players[0].proj, scanT: d.scan.teamRoll[0].core[0].proj, live: SCAN.players[0].proj,
                  blendKeys: Object.keys(d.blend || {}).sort().join(","), paid: /FPTs|TTL Min|"per"|"agree"/.test(s) };
    BLEND = null; SCAN = null; return out;
  });
  check("blend on: the build's scan carries our proj, not the blend's (the page's own scan unchanged)", Math.abs(r7.scanP - r7.ours) < 1e-9 && Math.abs(r7.scanT - r7.ours) < 1e-9 && Math.abs(r7.live - r7.blendProj) < 1e-9 && Math.abs(r7.blendProj - r7.ours) > 0.1, JSON.stringify(r7));
  check("the build's blend is counts only; no source column anywhere", r7.blendKeys === "at,changed,loaded,sources,splits" && !r7.paid, JSON.stringify(r7));
  check("no page errors", !errors.length, errors.join(" | "));
  await b.close();
  console.log(passes.map(p => "ok   " + p).concat(fails.map(f => "FAIL " + f)).join("\n"));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
