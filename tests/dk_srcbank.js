// Banking the source files (2026-11-29): Load source files also saves each raw file to the PRIVATE research repo through
// the GitHub contents API. The API is mocked here (no network, made-up file content on the fixture slate): the PUT's path
// and base64 body, an identical file skipped, a different file saved under _2 (never overwritten), no token -> nothing
// sent, a public repo refused, and the token never in the page's text or console.
//
//   node tests/dk_srcbank.js
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto");

const ROOT = path.join(__dirname, ".."), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const TOKEN = "github_pat_TESTTOKEN_abc123", REPO = "JonBoyBeats/battle-royale-research";
const blob = t => { const b = Buffer.from(t, "utf8"); return crypto.createHash("sha1").update(Buffer.concat([Buffer.from("blob " + b.length + "\0"), b])).digest("hex"); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "srcbank-"));
const GJ = ["Player\tTeam\tPos\tSalary\tOpp\tTTL Min\tFPTs", "Milan Momcilovic\tUK\tF\t8600\tGRAM\t30\t31.8", "Ousmane N'Diaye\tUK\tF\t5300\tGRAM\t20\t21.7"].join("\n") + "\n";
const RW = [",,,,Projected Stats,,,,,,,", "Name,Team,Opp,Pos,MIN,PTS,REB,AST,STL,BLK,3PM,TO",
  "Milan Momcilovic,Kentucky,vs Grambling,F,30.0,25.8,0,0,0,0,0,0", "Justin McBride,Kentucky,vs Grambling,F,15.0,15.3,0,0,0,0,0,0",
  "Somebody Else,Elsewhere State,vs Nobody,G,30.0,20.0,0,0,0,0,0,0"].join("\n") + "\n";
const gj = path.join(tmp, "gajewski.tsv"), rw = path.join(tmp, "rotowire-projections.csv"), gj2 = path.join(tmp, "gajewski-update.tsv");
fs.writeFileSync(gj, GJ); fs.writeFileSync(rw, RW); fs.writeFileSync(gj2, GJ.replace("31.8", "33.0"));

(async () => {
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [], logs = []; pg.on("pageerror", e => errors.push(e.message)); pg.on("console", m => logs.push(m.text()));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json/, r => r.fulfill({ status: 404, body: "" }));
  // the mocked GitHub API: a store of path -> content; the repo's private flag switchable
  const store = {}, puts = [], other = []; let isPrivate = true;
  await pg.route(/api\.github\.com/, async r => {
    const u = new URL(r.request().url()), m = r.request().method(), auth = r.request().headers()["authorization"] || "";
    if (!u.pathname.startsWith("/repos/" + REPO)) { other.push(m + " " + u.pathname); return r.fulfill({ status: 404, body: "{}" }); }
    if (auth !== "Bearer " + TOKEN) return r.fulfill({ status: 401, body: "{}" });
    const rest = u.pathname.slice(("/repos/" + REPO).length);
    if (rest === "") return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ full_name: REPO, private: isPrivate }) });
    const p = decodeURIComponent(rest.replace(/^\/contents\//, ""));
    if (m === "GET") return store[p] != null ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ path: p, sha: blob(store[p]) }) }) : r.fulfill({ status: 404, body: "{}" });
    if (m === "PUT") { const j = JSON.parse(r.request().postData()); const t = Buffer.from(j.content, "base64").toString("utf8"); puts.push({ p, t, msg: j.message, sha: j.sha });
      store[p] = t; return r.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ content: { path: p, sha: blob(t) } }) }); }
    return r.fulfill({ status: 405, body: "{}" });
  });
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector(".row");
  const day = await pg.evaluate(() => slate.day), dg = await pg.evaluate(() => String(slate.draft_group_id));
  const line = () => pg.evaluate(() => ({ t: $("srcBankLine").textContent, h: $("srcBankLine").hidden }));

  // no token: nothing sent, said so
  await pg.setInputFiles("#srcFiles", [gj]);
  await pg.waitForFunction(() => !$("srcBankLine").hidden);
  let l = await line();
  check("no token: not banked, said so, nothing sent", /not banked: no token/.test(l.t) && puts.length === 0, l.t);

  // a token in the private-repo field, saved with Sync's Save; the field cleared
  await pg.evaluate(t => { $("syncBox").open = true; $("srcToken").value = t; }, TOKEN);
  await pg.evaluate(() => { document.getElementById("topSet").hidden = false; }); await pg.click("#syncSaveCfg");
  check("the token field is cleared after Save", (await pg.evaluate(() => $("srcToken").value)) === "");
  // the sync token: Save with its box blank keeps the saved one (2026-12-12); a new one replaces it
  const syncTok = await pg.evaluate(() => { $("syncToken").value = "sync-tok-1"; $("syncSaveCfg").click(); const a = syncCfg().token;
    $("syncToken").value = ""; $("syncSaveCfg").click(); const b = syncCfg().token; $("syncToken").value = "sync-tok-2"; $("syncSaveCfg").click(); return [a, b, syncCfg().token]; });
  check("sync token: saved, kept by a Save with the box blank, replaced by a new one", syncTok.join() === "sync-tok-1,sync-tok-1,sync-tok-2", syncTok.join());
  await pg.setInputFiles("#srcFiles", [gj, rw]);
  await pg.waitForFunction(() => /RotoWire/.test($("srcBankLine").textContent));
  l = await line();
  const pG = "data/dk/cbb/sources/gajewski/" + day + "_" + dg + ".tsv", pR = "data/dk/cbb/sources/rotowire/" + day + "_all.csv";
  const putG = puts.find(x => x.p === pG), putR = puts.find(x => x.p === pR);
  check("Gajewski (slate-only, tab) -> sources/gajewski/<day>_<group>.tsv, content as received", !!putG && putG.t === GJ, JSON.stringify(puts.map(x => x.p)));
  check("RotoWire (players beyond the slate, comma) -> sources/rotowire/<day>_all.csv, content as received", !!putR && putR.t === RW, JSON.stringify(puts.map(x => x.p)));
  check("commit message names the source and day", !!putG && putG.msg === "Bank external CBB projection source (gajewski) for " + day + " from the DK page", putG && putG.msg);
  check("no sha sent: a new file, never an overwrite", puts.every(x => !x.sha));
  check("the line says banked", /Gajewski: banked to private repo ✓/.test(l.t) && /RotoWire: banked to private repo ✓/.test(l.t), l.t);

  // the same file again: skipped
  const n0 = puts.length;
  await pg.setInputFiles("#srcFiles", [gj]);
  await pg.waitForFunction(() => /already banked/.test($("srcBankLine").textContent));
  check("identical content: already banked, nothing written", puts.length === n0, (await line()).t);

  // a different Gajewski file: saved as _2, the first untouched
  await pg.setInputFiles("#srcFiles", [gj2]);
  await pg.waitForFunction(() => /_2\.tsv/.test($("srcBankLine").textContent));
  const p2 = pG.replace(/\.tsv$/, "_2.tsv");
  check("different content: saved as <stem>_2, the banked file untouched", puts.length === n0 + 1 && puts[puts.length - 1].p === p2 && store[pG] === GJ, JSON.stringify(puts.slice(n0).map(x => x.p)));

  // the other extension holds the next suffix (2026-12-03: a pasted .tsv beside an uploaded .csv took the same suffix):
  // a third Gajewski file skips it and lands on the suffix after; the same content under the other extension is already banked
  const p3csv = pG.replace(/\.tsv$/, "_3.csv"), GJ3 = GJ.replace("31.8", "34.4"), gj3 = path.join(tmp, "gajewski-3.tsv");
  store[p3csv] = "Player,Team\nSomebody,UK\n"; fs.writeFileSync(gj3, GJ3);
  const nx = puts.length;
  await pg.setInputFiles("#srcFiles", [gj3]);
  await pg.waitForFunction(() => /_4\.tsv/.test($("srcBankLine").textContent));
  check("the other extension at a suffix counts as taken: saved as <stem>_4.tsv, nothing overwritten",
        puts.length === nx + 1 && puts[puts.length - 1].p === pG.replace(/\.tsv$/, "_4.tsv") && store[p3csv].startsWith("Player,Team"), JSON.stringify(puts.slice(nx).map(x => x.p)));
  store[pG.replace(/\.tsv$/, "_5.csv")] = GJ.replace("31.8", "36.6"); fs.writeFileSync(gj3, GJ.replace("31.8", "36.6"));
  const ny = puts.length;
  await pg.setInputFiles("#srcFiles", [gj3]);
  await pg.waitForFunction(() => /already banked \(.*_5\.csv\)/.test($("srcBankLine").textContent));
  check("the same content already banked under the other extension: not sent again", puts.length === ny, JSON.stringify(puts.slice(ny).map(x => x.p)));

  // a public repo: refused
  isPrivate = false; const n1 = puts.length;
  await pg.setInputFiles("#srcFiles", [rw]);
  await pg.waitForFunction(() => /is not private/.test($("srcBankLine").textContent));
  check("a repo that isn't private: nothing sent", puts.length === n1);
  check("nothing sent to any other repo (dk-sync etc.)", other.every(x => !/^PUT/.test(x)), JSON.stringify(other));

  // the token never shows
  const html = await pg.content();
  check("the token is not in the page's HTML or the console", html.indexOf(TOKEN) < 0 && logs.every(x => x.indexOf(TOKEN) < 0));
  check("the blend still loaded (banking is a side step)", !(await pg.evaluate(() => $("srcLine").hidden)));
  check("no page errors", !errors.length, errors.join("; "));
  await b.close();
  passes.forEach(p => console.log("ok   " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
