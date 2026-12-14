// Storage housekeeping (2026-12-14, Jon via the hub: this browser's storage filled on 12-10, 12-12 and 12-14). On the fixture
// slate, against stubbed GitHub repos (a private bank, a sync repo; no network):
//   auto-clean: an old slate's source files go only when every file is confirmed in the private repo (same path, same sha);
//     an unbanked file, a sha that differs, or a repo that can't answer keeps them; the open slate's are never touched;
//     the field cache (dkcbb-fvb:) goes by age alone; the bank, cut, swap log and entries file are never deleted;
//   retries: a source file that never banked is banked again (quiet) and marked; a swap log with exports the sync repo
//     lacks is merged with what's there and pushed (404: pushed whole; an error reading: nothing written);
//   the storage line counts what isn't backed up, red when any isn't;
//   localStorage full at load: old-format source files there move to IndexedDB (verified first), and they load.
//   node tests/dk_storehouse.js
const { chromium } = require("playwright");
const path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const GJ = ["Player\tTeam\tPos\tSalary\tOpp\tTTL Min\tPTs\tTov\tBLK\tSTL\tTRB\tAST\t3pt\tFPTs\tValue\tPRA\tFTP/MIN",
  "Milan Momcilovic\tUK\tF\t8600\tGRAM\t30\t12\t1\t0\t0\t5\t1\t2\t31.8\t37\t18\t1.06"].join("\n") + "\n";

(async () => {
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = []; pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json/, r => r.fulfill({ status: 404, body: "" }));
  // the stubbed GitHub: BANK holds path -> sha in the private repo; SYNC path -> JSON text in the sync repo; FAIL paths answer 500
  const GH = { bank: {}, sync: {}, fail: {}, puts: [], live: false };
  await pg.route(/api\.github\.com/, async r => {
    const u = new URL(r.request().url()), m = r.request().method(), p = decodeURIComponent(u.pathname);
    const j = (s, o) => r.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(o) });
    if (!GH.live) return j(404, {});
    let x;
    if (p === "/repos/T/priv") return j(200, { private: true });
    if ((x = /^\/repos\/T\/priv\/contents\/(.+)$/.exec(p))) {
      if (GH.fail[x[1]]) return j(500, {});
      if (m === "PUT") { const sha = "put-" + GH.puts.length; GH.bank[x[1]] = sha; GH.puts.push({ repo: "priv", path: x[1] }); return j(201, { content: { sha } }); }
      return GH.bank[x[1]] ? j(200, { sha: GH.bank[x[1]] }) : j(404, {});
    }
    if ((x = /^\/repos\/T\/sync\/contents\/(.+)$/.exec(p))) {
      if (GH.fail[x[1]]) return j(500, {});
      if (m === "PUT") { const body = JSON.parse(r.request().postData()); GH.sync[x[1]] = Buffer.from(body.content, "base64").toString("utf8"); GH.puts.push({ repo: "sync", path: x[1] }); return j(200, { content: { sha: "s" + GH.puts.length } }); }
      return GH.sync[x[1]] != null ? j(200, { sha: "cur", content: Buffer.from(GH.sync[x[1]]).toString("base64") }) : j(404, {});
    }
    return j(404, {});
  });
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector(".row");
  await pg.waitForFunction(() => !HOUSE.busy && /^Storage:/.test($("storeLine").textContent), null, { timeout: 30000 });
  const open = await pg.evaluate(() => String(slate.draft_group_id));

  // the old slates (unlisted, locked 10 days ago) and the open one, as an earlier visit left them
  const old = new Date(Date.now() - 10 * 86400000).toISOString(), f = (n, bank) => Object.assign({ name: n, text: n + " text", at: old }, bank ? { bank } : {});
  GH.bank = { "a/1.tsv": "sha1", "a/2.csv": "sha2", "c/1.tsv": "other", "d/1.tsv": "sha4", "o/1.tsv": "sha5" }; GH.fail = { "d/1.tsv": 1 };
  await pg.evaluate(async ([open, old, S]) => {
    const put = (k, v) => idbPut(k, v);
    await put("dkcbb-src:900001", [S.a1, S.a2]); await put("dkcbb-srcprev:900001", { gajewski: S.a1 }); await put("dkcbb-srcdiff:900001", { at: old, src: {} });
    await put("dkcbb-fvb:900001", { at: old, field: [] });
    for (const p of ["dkcbb-bank:", "dkcbb-cut:", "dkcbb-entries:"]) await put(p + "900001", { at: old, keep: 1 });
    await put("dkcbb-swaplog:900001", [{ at: old, exported: "e1", entries: [] }, { at: old, exported: "e2", entries: [] }]);
    await put("dkcbb-src:900002", [S.a1, S.b1]);               // one file never banked (no plan: an old slate's can't be retried)
    await put("dkcbb-src:900003", [S.c1]);                     // banked, but the repo now holds a different file there
    await put("dkcbb-src:900004", [S.d1]);                     // the repo can't answer for it
    await put("dkcbb-swaplog:900005", [{ at: old, exported: "f1", entries: [] }]);     // the sync repo has none for this slate
    await put("dkcbb-swaplog:900006", [{ at: old, exported: "g1", entries: [] }]);     // the sync repo errors reading it
    store("dkcbb-src:" + open, [S.o1, { name: "rw.csv", text: "never banked", at: old, plan: { source: "rotowire", stem: "data/dk/cbb/sources/rotowire/x", ext: "csv", day: "2026-12-14" } }]);
    localStorage.setItem("dkcbb:srcbank", JSON.stringify({ repo: "T/priv", token: "t" })); localStorage.setItem("dkcbb:sync", JSON.stringify({ repo: "T/sync", token: "t" }));
  }, [open, old, { a1: f("gj.tsv", { path: "a/1.tsv", sha: "sha1" }), a2: f("rw.csv", { path: "a/2.csv", sha: "sha2" }), b1: f("rw2.csv"),
                   c1: f("gj.tsv", { path: "c/1.tsv", sha: "sha3" }), d1: f("gj.tsv", { path: "d/1.tsv", sha: "sha4" }), o1: f("gj.tsv", { path: "o/1.tsv", sha: "sha5" }) }]);
  GH.sync["cbb/900001/swaplog.json"] = JSON.stringify({ kind: "dk-swap-log", slate: "900001", day: "2026-12-04", log: [{ at: old, exported: "e1", entries: [] }] });
  GH.fail["cbb/900006/swaplog.json"] = 1;
  const before = await pg.evaluate(async () => { await storeLine(); return { line: $("storeLine").textContent, bad: $("storeLine").classList.contains("bad"), title: $("storeLine").title }; });
  check("storage line before: counts the unbanked source files and the unsynced swap logs, red",
        / 5 not backed up$/.test(before.line) && before.bad && /rw\.csv \(\d+\); rw2\.csv \(900002\)/.test(before.title) && /swap log \(900001\)/.test(before.title), JSON.stringify(before));

  GH.live = true;
  const got = await pg.evaluate(async open => { await storeHouse(); const g = k => bigGet(k), o = {};
    for (const k of ["dkcbb-src:900001", "dkcbb-srcprev:900001", "dkcbb-srcdiff:900001", "dkcbb-fvb:900001", "dkcbb-bank:900001", "dkcbb-cut:900001", "dkcbb-entries:900001", "dkcbb-swaplog:900001",
                     "dkcbb-src:900002", "dkcbb-src:900003", "dkcbb-src:900004", "dkcbb-swaplog:900005", "dkcbb-swaplog:900006", "dkcbb-src:" + open]) o[k.replace(open, "open")] = await g(k);
    return { o, line: $("storeLine").textContent, bad: $("storeLine").classList.contains("bad"), bankLine: $("srcBankLine").hidden }; }, open);
  const o = got.o;
  check("auto-clean: an old slate whose files are all confirmed in the private repo loses its source files, previous files and panel",
        o["dkcbb-src:900001"] === null && o["dkcbb-srcprev:900001"] === null && o["dkcbb-srcdiff:900001"] === null, JSON.stringify(o["dkcbb-src:900001"]));
  check("auto-clean: its field cache goes (10 days past lock)", o["dkcbb-fvb:900001"] === null);
  check("never deleted: its bank, cut, entries file and swap log", ["bank", "cut", "entries"].every(p => o["dkcbb-" + p + ":900001"] && o["dkcbb-" + p + ":900001"].keep === 1) && Array.isArray(o["dkcbb-swaplog:900001"]));
  check("auto-clean keeps: a slate with one file never banked (both files stay)", o["dkcbb-src:900002"] && o["dkcbb-src:900002"].length === 2);
  check("auto-clean keeps: a file the repo now holds with a different sha", o["dkcbb-src:900003"] && o["dkcbb-src:900003"].length === 1);
  check("auto-clean keeps: a file the repo can't answer for (500)", o["dkcbb-src:900004"] && o["dkcbb-src:900004"].length === 1);
  check("the open slate's files are never cleaned (one of them confirmed)", o["dkcbb-src:open"] && o["dkcbb-src:open"].length === 2);
  const rw = (o["dkcbb-src:open"] || []).find(x => x.name === "rw.csv");
  check("retry: the open slate's file that never banked is banked now (to its kept plan's path) and marked, quietly",
        rw && rw.bank && rw.bank.path === "data/dk/cbb/sources/rotowire/x.csv" && GH.puts.some(p => p.repo === "priv" && p.path === "data/dk/cbb/sources/rotowire/x.csv") && got.bankLine, JSON.stringify([rw, GH.puts]));
  const s1 = JSON.parse(GH.sync["cbb/900001/swaplog.json"]);
  check("retry: a swap log with an export the sync repo lacks is merged with the repo's and pushed (e1 kept, e2 added, no local marks, the day kept)",
        s1.log.map(x => x.exported).join() === "e1,e2" && s1.log.every(x => !("_synced" in x)) && s1.day === "2026-12-04" && s1.kind === "dk-swap-log", JSON.stringify(s1));
  check("retry: the local log is marked synced", o["dkcbb-swaplog:900001"].every(x => x._synced === 1));
  const s5 = GH.sync["cbb/900005/swaplog.json"] ? JSON.parse(GH.sync["cbb/900005/swaplog.json"]) : null;
  check("retry: none in the sync repo (404): pushed whole, a day from its time", s5 && s5.log.map(x => x.exported).join() === "f1" && /^\d{4}-\d\d-\d\d$/.test(s5.day) && o["dkcbb-swaplog:900005"][0]._synced === 1, JSON.stringify(s5));
  check("retry: the sync repo erroring on read: nothing written, the log stays unsynced", !GH.puts.some(p => p.path === "cbb/900006/swaplog.json") && !o["dkcbb-swaplog:900006"][0]._synced);
  check("storage line after: counts what's left (rw2.csv and the 900006 log), red",
        / 2 not backed up$/.test(got.line) && got.bad, got.line);
  const n1 = GH.puts.length;
  await pg.evaluate(() => storeHouse());
  check("a second pass changes nothing more (no new pushes)", GH.puts.length === n1, JSON.stringify(GH.puts.slice(n1)));

  // localStorage full at load: an old-format source file there moves to IndexedDB (verified) and loads
  await pg.evaluate(async ([open, gj]) => { bigDel("dkcbb-src:" + open); bigDel("dkcbb-srcdiff:" + open); bigDel("dkcbb-srcprev:" + open); await new Promise(r => setTimeout(r, 200));
    localStorage.setItem("dkcbb:srcbank", "null"); localStorage.setItem("dkcbb:sync", "null");
    localStorage.setItem("dkcbb-src:" + open, JSON.stringify([{ name: "gj.tsv", text: gj, at: new Date().toISOString() }]));
    let i = 0; for (let sz = 256 * 1024; sz >= 1; sz = Math.floor(sz / 4)) { const blk = "x".repeat(sz); for (;;) { try { localStorage.setItem("junk" + i, blk); i++; } catch (e) { break; } } } }, [open, GJ]);
  GH.live = false;
  await pg.reload(); await pg.waitForSelector(".row");
  await pg.waitForFunction(() => !HOUSE.busy && /^Storage:/.test($("storeLine").textContent), null, { timeout: 30000 });
  const mig = await pg.evaluate(async open => ({ ls: localStorage.getItem("dkcbb-src:" + open) === null, idb: ((await idbGet("dkcbb-src:" + open)) || []).map(x => x.name),
    srcs: BLEND ? BLEND.sources.map(x => x.source) : [] }), open);
  check("localStorage full at load: the old-format source file moves to IndexedDB (the localStorage copy deleted after) and loads",
        mig.ls && mig.idb.join() === "gj.tsv" && mig.srcs.join() === "gajewski", JSON.stringify(mig));
  await pg.evaluate(() => { for (let i = 0; i < 2000; i++) localStorage.removeItem("junk" + i); });
  check("no page errors", errors.length === 0, JSON.stringify(errors));
  await b.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(`${passes.length} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0);
})();
