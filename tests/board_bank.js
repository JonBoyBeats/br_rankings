// The board's projection archive (2026-12-15, Jon via the hub): uploads and a one-time backfill of each sport's store go
// to the PRIVATE research repo; CFB's store leaves this browser only once the repo holds that exact content. The repo is
// stubbed in memory (GitHub's contents API: GET a path, PUT a new file, a git blob sha for each).
//   node tests/board_bank.js [page]
const { chromium } = require("playwright");
const path = require("path"), crypto = require("crypto");
const PAGE = path.resolve(process.argv[2] || path.join(__dirname, "..", "index.html"));
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const blobSha = t => { const b = Buffer.from(t, "utf8"); return crypto.createHash("sha1").update(Buffer.concat([Buffer.from("blob " + b.length + "\0"), b])).digest("hex"); };
const STORES = {
  cfb: JSON.stringify({ current: { file: "cff.csv", format: "CFF", at: "2026-12-01T00:00:00Z", entries: [{ name: "A B", proj: 10 }] }, sources: {} }),
  nba: JSON.stringify({ current: { file: "etr.csv", format: "ETR NBA", at: "2026-12-14T00:00:00Z", entries: [{ name: "C D", proj: 30 }] } }),
  nfl: JSON.stringify({ current: { file: "w.csv", format: "ETR Weekly", at: "2026-12-10T00:00:00Z", entries: [{ name: "E F", proj: 20 }] } }),
};

(async () => {
  const b = await chromium.launch(), ctx = await b.newContext(), pg = await ctx.newPage();
  const errors = []; pg.on("pageerror", e => errors.push(e.message));
  const repo = new Map(); let mode = "fail", puts = 0, priv = true;
  await pg.route(/^https?:\/\//, async r => {
    const u = new URL(r.request().url()), m = u.pathname.match(/^\/repos\/JonBoyBeats\/battle-royale-research(?:\/contents\/(.+))?$/);
    if (u.host !== "api.github.com" || !m) return r.fulfill({ status: 404, body: "" });
    if (!m[1]) return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ private: priv }) });
    const p = decodeURIComponent(m[1]);
    if (r.request().method() === "GET") return repo.has(p) ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ path: p, sha: blobSha(repo.get(p)) }) }) : r.fulfill({ status: 404, body: "" });
    puts++;
    if (mode === "fail") return r.fulfill({ status: 500, body: "" });
    const text = Buffer.from(JSON.parse(r.request().postData()).content, "base64").toString("utf8");
    if (repo.has(p)) return r.fulfill({ status: 422, body: "" });
    repo.set(p, text);
    return r.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ content: { path: p, sha: blobSha(text) } }) });
  });
  await pg.addInitScript(s => {                   // the first load only: this browser's stores and a bank token
    if (localStorage.getItem("seeded")) return;
    localStorage.setItem("seeded", "1");
    localStorage.setItem("dkcbb:srcbank", JSON.stringify({ repo: "JonBoyBeats/battle-royale-research", token: "t" }));
    for (const k in s) localStorage.setItem("brr:proj:" + k, s[k]);
  }, STORES);
  const settle = async () => { await pg.waitForTimeout(2000); return pg.evaluate(async () => { await BANK.chain; storeMeter();
    return { line: $("storeLine").textContent, cls: $("storeLine").className, bank: $("bankLine").textContent,
             cfb: localStorage.getItem("brr:proj:cfb"), nba: localStorage.getItem("brr:proj:nba"), nfl: localStorage.getItem("brr:proj:nfl") }; }); };

  // 1. The repo refuses every write: nothing cleared, three stores not backed up, red.
  await pg.goto("file://" + PAGE);
  let o = await settle();
  check("a bank failure keeps CFB's store (and the others)", o.cfb === STORES.cfb && o.nba === STORES.nba && o.nfl === STORES.nfl, JSON.stringify(o));
  check("a bank failure: the storage line says 3 not backed up, in red", / · 3 not backed up$/.test(o.line) && o.cls === "notice bad", JSON.stringify(o));
  check("a bank failure is said on the bank line", /error 500/.test(o.bank), o.bank);

  // 2. The repo works: each store banked whole as proj_store_backfill_<day>.json; CFB's then cleared; nothing else.
  mode = "ok";
  await pg.reload();
  o = await settle();
  const files = [...repo.keys()].sort();
  check("backfill: one file per sport under data/board/<sport>/proj_store_backfill_<day>.json",
        files.length === 3 && ["cfb", "nba", "nfl"].every((s, i) => new RegExp("^data/board/" + s + "/proj_store_backfill_\\d{4}-\\d\\d-\\d\\d\\.json$").test(files[i])), JSON.stringify(files));
  check("backfill: each file is the store exactly as this browser held it", ["cfb", "nba", "nfl"].every((s, i) => repo.get(files[i]) === STORES[s]));
  check("CFB's store cleared once confirmed; NBA's and NFL's kept", o.cfb === null && o.nba === STORES.nba && o.nfl === STORES.nfl, JSON.stringify(o));
  check("after the backfill: 0 not backed up, plain", / · 0 not backed up$/.test(o.line) && o.cls === "hint", JSON.stringify(o));

  // 3. Another load: nothing more is sent.
  const p0 = puts; await pg.reload(); o = await settle();
  check("the backfill happens once", puts === p0, String(puts - p0));

  // 4. An upload: the raw text as <day>_<source>_1.csv, and the day's store snapshot; a second, different upload of the
  //    same source takes _2 and no second snapshot; the same file again is "already banked". CFB is not cleared again.
  const up1 = "Player Name,Team,FPNTS\nA B,X,11\n", up2 = "Player Name,Team,FPNTS\nA B,X,12\n";
  const r4 = await pg.evaluate(async ([a, c]) => {
    state.slate = Object.assign({}, state.slate || {}, { label: "t1", sport: "nba", slate_id: "s1" });   // a CFB upload on another slate: saved, not shown
    ingestProjections(a, "cff.csv"); await BANK.chain; const l1 = $("bankLine").textContent;
    ingestProjections(c, "cff.csv"); await BANK.chain; const l2 = $("bankLine").textContent;
    ingestProjections(c, "cff.csv"); await BANK.chain; const l3 = $("bankLine").textContent;
    return { l1, l2, l3, cfb: localStorage.getItem("brr:proj:cfb") };
  }, [up1, up2]);
  const day = files[0].match(/(\d{4}-\d\d-\d\d)/)[1];
  check("an upload: raw text banked as data/board/cfb/<day>_cff_1.csv", repo.get("data/board/cfb/" + day + "_cff_1.csv") === up1, JSON.stringify([...repo.keys()]));
  check("a different upload of the same source: _2, never overwritten", repo.get("data/board/cfb/" + day + "_cff_2.csv") === up2 && repo.get("data/board/cfb/" + day + "_cff_1.csv") === up1);
  check("the same upload again: already banked, nothing new", /already banked/.test(r4.l3) && !repo.has("data/board/cfb/" + day + "_cff_3.csv"), r4.l3);
  const snaps = [...repo.keys()].filter(k => /^data\/board\/cfb\/proj_store_\d/.test(k));
  check("the day's store snapshot: once, as proj_store_<day>.json", snaps.length === 1 && snaps[0] === "data/board/cfb/proj_store_" + day + ".json", JSON.stringify(snaps));
  check("a new CFB store after the backfill is kept", r4.cfb != null, String(r4.cfb));

  // 5. A raw file that fails: 1 not backed up; the next load banks a store snapshot (numbered) and clears the count.
  mode = "fail";
  await pg.evaluate(async u => { state.slate = Object.assign({}, state.slate || {}, { label: "t1", sport: "nba", slate_id: "s1" });
    ingestProjections(u, "cff.csv"); await BANK.chain; }, "Player Name,Team,FPNTS\nA B,X,13\n");
  o = await settle();
  check("a failed upload counts 1 not backed up", / · 1 not backed up$/.test(o.line) && o.cls === "notice bad", o.line);
  mode = "ok"; await pg.reload(); o = await settle();
  check("the next load retries with a store snapshot (_2) and the count clears",
        repo.get("data/board/cfb/proj_store_" + day + "_2.json") === o.cfb && / · 0 not backed up$/.test(o.line), JSON.stringify([[...repo.keys()], o.line]));

  // 6. A repo that isn't private gets nothing.
  priv = false; const n6 = repo.size;
  await pg.evaluate(async u => { state.slate = Object.assign({}, state.slate || {}, { label: "t1", sport: "nba", slate_id: "s1" });
    ingestProjections(u, "cff.csv"); await BANK.chain; }, "Player Name,Team,FPNTS\nA B,X,14\n");
  const l6 = await pg.evaluate(() => $("bankLine").textContent);
  check("a repo that isn't private: nothing sent", repo.size === n6 && /is not private/.test(l6), l6);

  check("no page errors", errors.length === 0, JSON.stringify(errors));
  await b.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(`${passes.length} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0);
})();
