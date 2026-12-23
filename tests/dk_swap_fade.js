// Late swap never brings in a player you faded (2026-12-23, a live miss on Jon's 12-23 slate: Prey x12, Tenette x3 and Tadjo x1 were
// proposed in, all three his fades; the swap's pool never read state.excl). The page fixture: LATE SWAP, fade the player it brought in
// most, LATE SWAP again -> he is in no proposal, and the run still proposes swaps.
//   node tests/dk_swap_fade.js [root dir]
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 1200))); }
// ---------------- Part 2: the page ----------------
const { chromium } = require("playwright");
(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "swtools-")), { viewport: { width: 1440, height: 1000 } });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va|contest_library/, r => r.fulfill({ status: 404, body: "" }));
  await pg.route(/site\.api\.espn\.com\/.*summary/, r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ plays: [] }) }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  const NE = 12;
  const swIn = await pg.evaluate((NE) => {
    const at = Date.parse("2026-11-17T01:30Z"), started = id => Date.parse(byId(id).game_start || "") < at;
    const F = fieldOf().field.slice(0, 80), c = slate.contests.find(x => x.payouts);
    const lines = ["Rank,EntryId,EntryName,TimeRemaining,Points,Lineup,,Player,Roster Position,%Drafted,FPTS"];
    F.forEach((ids, k) => { const sl = DKSim.assign(ctx(), ids), lab = DKSwap.SLOTS;
      lines.push([k + 1, 9100000001 + k, "user" + k, 0, "", sl.map((id, j) => lab[j] + " " + (started(id) ? byId(id).name : "LOCKED")).join(" ")].join(",")); });
    let ent = "Entry ID,Contest Name,Contest ID,Entry Fee,G,G,G,F,F,F,UTIL,UTIL\r\n";
    for (let k = 0; k < NE; k++) { const ours = DKSim.assign(ctx(), F[k]);
      ent += [String(9100000001 + k), '"' + c.name + '"', c.id, "$1"].concat(ours.map(id => '"' + byId(id).name + " (" + id + ")" + (started(id) ? " (LOCKED)" : "") + '"')).join(",") + "\r\n"; }
    const d = new Date(at), pad = x => String(x).padStart(2, "0");
    return { stand: lines.join("\r\n") + "\r\n", ent, cid: String(c.id), at, local: d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes()) };
  }, NE);
  await pg.evaluate(() => { showStep("swap"); const f = document.getElementById("swapField"); f.value = "stand"; f.dispatchEvent(new Event("change")); });
  await pg.evaluate(v => { document.getElementById("swapAt").value = v; }, swIn.local);
  await pg.setInputFiles("#swapStand", { name: "contest-standings-" + swIn.cid + ".csv", mimeType: "text/csv", buffer: Buffer.from(swIn.stand) });

  await pg.setInputFiles("#swapEnt", { name: "DKEntries.csv", mimeType: "text/csv", buffer: Buffer.from(swIn.ent) });
  await pg.waitForFunction(() => SWAP.ent && SWAP.ent.rows.length);
  await pg.click("#swapRun");
  await pg.waitForFunction(() => !document.getElementById("swapRun").disabled && /entr/.test(document.getElementById("swapStatus").textContent), null, { timeout: 180000 });
  const ins = () => pg.evaluate(() => [].concat(...SWAP.res.map(p => p.steps.map(x => x.swap[1]))));
  const a = await ins(), F = a.slice().sort((x, y) => a.filter(v => v === y).length - a.filter(v => v === x).length)[0];
  check("before: LATE SWAP proposes swaps, and one player comes in more than any other", a.length > 0 && !!F, JSON.stringify(a));
  const ban = await pg.evaluate(F => { const none = swapFades(); state.excl[F] = 1; save(); renderPlayers(); return [none, swapFades()]; }, F);
  check("swapFades: nothing with no fades (the run as before), then the faded player", ban[0] === null && ban[1] && ban[1][F] === 1 && Object.keys(ban[1]).length === 1, JSON.stringify(ban));
  await pg.click("#swapRun");
  await pg.waitForFunction(() => !document.getElementById("swapRun").disabled && /entr/.test(document.getElementById("swapStatus").textContent), null, { timeout: 180000 });
  const b = await ins();
  check("after you fade him: he is in no proposed swap, and swaps are still proposed", b.indexOf(F) < 0 && b.length > 0, JSON.stringify([F, b]));
  check("no page errors", errors.length === 0, errors.join(" | "));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
