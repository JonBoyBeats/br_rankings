// Late swap with no ESPN live stats (2026-12-12, the hub: GT@UF mid-game had no plays and an empty box score): dk.html on the
// page fixture (tests/dk_fixture, the 2026-11-16 slate) with a MADE-UP entries file (8-digit made-up entry IDs, the page's
// own field lineups) in the Pull Up Jumper, every started game's ESPN summary served with plays [] and an empty box score
// and a header clock (2nd half 18:17). Checks: with a standings file carrying FPTS, the started players' points so far are
// the FPTS (0 if not listed), the share left is the header's, #swapNoStats names each such game "using the standings' FPTS";
// with no standings, the same games named "none" and simulated in full; proposals come both ways; no page errors.
//   node tests/dk_swap_nostats.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const SUMMARY = { plays: [], boxscore: { players: [{ team: { abbreviation: "X" }, statistics: [{ athletes: [] }] }] },
  header: { competitions: [{ status: { period: 2, displayClock: "18:17", type: { completed: false, state: "in" } } }] } };

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "swnostats-")), { viewport: { width: 1440, height: 1000 }, timezoneId: "UTC" });
  await ctx.addInitScript(() => { let a = 20261212; Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/raw\.githubusercontent|api\.github\.com|site\.api\.espn\.com|dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|bank_noise|triangulation|own_va/, r =>
    /summary\?event=/.test(r.request().url()) ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(SUMMARY) }) : r.fulfill({ status: 404, body: "" }));
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForFunction(() => typeof rows !== "undefined" && rows && rows.length > 0 && fieldOf() && fieldOf().field && fieldOf().field.length, null, { timeout: 60000 });

  const run = withStand => pg.evaluate(async withStand => {
    const by = {}; rows.forEach(r => { by[r.id] = r; });
    const F = fieldOf(), cx = ctx(), at = Date.parse("2026-11-17T01:30Z"), isSt = id => Date.parse(by[id].game_start || "") < at;
    const c = slate.contests.find(x => /Pull Up Jumper/.test(x.name));
    const ent = ["Entry ID,Contest Name,Contest ID,Entry Fee,G,G,G,F,F,F,UTIL,UTIL,,Instructions"];
    for (let e = 0; e < 3; e++) { const ids = DKSim.assign(cx, F.field[e]);
      ent.push([String(93000000 + e), '"' + c.name + '"', c.id, "$" + c.entry_fee].concat(ids.map(id => by[id].name + " (" + id + ")" + (isSt(id) ? " (LOCKED)" : ""))).join(",") + ","); }
    const text = ent.join("\n") + "\n";
    SWAP.ent = DKSwap.parseEntries(text); SWAP.entText = text; SWAP.pend = null; SWAP.stand = [];
    const fp = {};
    if (withStand) {          // made-up standings: our entries and 200 field lineups; the Player table lists every drafted player with FPTS
      const ours = SWAP.ent.rows, L = ours.map(r => r.ids).concat(F.field.slice(20, 220).map(x => DKSim.assign(cx, x)));
      const pl = []; L.forEach(ids => ids.forEach(id => { if (pl.indexOf(id) < 0) pl.push(id); }));
      const st = ["Rank,EntryId,EntryName,TimeRemaining,Points,Lineup,,Player,Roster Position,%Drafted,FPTS"];
      L.forEach((ids, i) => { const p = pl[i], v = p ? (isSt(p) ? (i % 7) * 2.5 : 0) : null; if (p) fp[p] = v;
        st.push([i + 1, i < ours.length ? ours[i].entryId : String(94000000 + i), "user" + i + " (1/1)", 0, 0, '"' + ids.map((id, k) => DKSwap.SLOTS[k] + " " + (isSt(id) ? by[id].name : "LOCKED")).join(" ") + '"',
                 "", p ? '"' + by[p].name + '"' : "", p ? by[p].roster : "", p ? "10.00%" : "", p ? v.toFixed(2) : ""].join(",")); });
      SWAP.stand = [{ name: "contest-standings-" + c.id + ".csv", text: st.join("\n") + "\n", at: Date.now() }];
    }
    $("swapField").value = "own"; swapFieldUi();
    $("swapAt").value = "2026-11-17T01:30"; $("swapNights").value = 200; $("swapChalk").value = "1"; $("swapOnly").value = "";
    window.__fb = null; const run0 = DKSwap.run; DKSwap.run = function (o) { window.__fb = o.fb; return run0(o); };
    const m = await swapRun(); DKSwap.run = run0; $("swapStatus").innerHTML = swapNoLiveHtml() + esc(m);     // as the Swap button does
    const started = rows.filter(r => isSt(r.id) && r.event), evs = [...new Set(started.map(r => r.event))];
    const ls = DKSwap.liveState(by, {}, at, null, window.__fb), lf = DKSwap.headerLeft({ period: 2, clock: "18:17", state: "in" });
    const fpOk = withStand ? started.every(r => ls.pts[r.id] === (fp[r.id] != null ? fp[r.id] : 0) && Math.abs(ls.left[r.id] - lf) < 1e-9) : started.every(r => ls.pts[r.id] === null);
    const nonzero = started.filter(r => (fp[r.id] || 0) > 0).length, fpGot = Object.keys(window.__fb.fpts).length;
    const box = document.getElementById("swapNoStats");
    return { evs, games: evs.map(e => started.find(r => r.event === e).game), fpOk, nonzero, fpGot, fpWant: Object.keys(fp).length, lf,
             text: box ? box.textContent : null, res: SWAP.res.length, nostats: SWAP.nostats };
  }, withStand);

  const a = await run(true);
  check("fixture: games started at 01:30Z, each served with no plays and an empty box score", a.evs.length >= 2, JSON.stringify(a.evs));
  check("with standings: swapFpts reads every listed player's FPTS (matched to cards), the sim's fb carries them", a.fpGot === a.fpWant && a.fpGot > 50, a.fpGot + " of " + a.fpWant);
  check("with standings: every started player's points so far are his FPTS (0 if not listed), the share left from the header (2nd half 18:17)",
        a.fpOk && a.nonzero > 5 && Math.abs(a.lf - (40 - 21.716666666666665) / 40) < 1e-9, JSON.stringify([a.fpOk, a.nonzero, a.lf]));
  check("with standings: #swapNoStats names each such game in red, using the standings' FPTS and ESPN's clock",
        !!a.text && a.games.every(g => a.text.indexOf(g + ": ESPN has no live stats; using the standings' FPTS") >= 0) && a.nostats.every(x => x.fpts), a.text);
  check("with standings: proposals for the 3 entries", a.res === 3, String(a.res));
  const b = await run(false);
  check("without standings: the same games named in red as 'none', their players simulated in full (points null)",
        b.fpOk && !!b.text && b.games.every(g => b.text.indexOf(g + ": ESPN has no live stats; none") >= 0) && b.nostats.every(x => !x.fpts), b.text);
  check("without standings: proposals for the 3 entries", b.res === 3, String(b.res));
  check("no page errors", errors.length === 0, JSON.stringify(errors));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(`${passes.length} passed, ${fails.length} failed`);
  process.exit(fails.length ? 1 : 0);
})();
