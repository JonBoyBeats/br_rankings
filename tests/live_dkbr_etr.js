// The Live page's NBA-DK tab (2026-12-09, parity with Underdog): ETR's file is used only when it is the contest's night's
// (an older one is set aside and said so), the drafted players missing from it are counted (ETR leaves out who's ruled
// out), the chances carry an "uncalibrated" chip before the tip, and the Slate list dates each contest.
//   node tests/live_dkbr_etr.js
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const R = path.join(__dirname, ".."), CID = "198604889", DKC = require(R + "/dk_contest.js");
const csv = fs.readFileSync(R + "/analysis/cbb/dk/standings/contest-standings-" + CID + ".csv", "utf8");
const pay = JSON.parse(fs.readFileSync(R + "/analysis/nba/dk_br/payouts/" + CID + ".json"));
const START = Date.parse("2026-12-08T00:00:00Z"), UPLOAD = START + 10 * 60e3;
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
// a made-up ETR-shaped file (not ETR's numbers): every drafted player at 30 but the two most drafted, left out
const c = DKC.parseExport(csv, CID), most = Object.keys(c.drafted).sort((a, b) => c.drafted[b] - c.drafted[a]).slice(0, 2);
const etrText = "Player,Team,DK Proj\n" + c.players.filter(n => most.indexOf(n) < 0).map(n => '"' + n + '",XXX,30').join("\n") + "\n";

async function run(etrAt) {
  const b = await chromium.launch(), pg = await b.newPage(), errs = [];
  pg.on("pageerror", e => errs.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/^https?:/, r => r.fulfill(/espn\.com/.test(r.request().url()) ? { body: '{"events":[]}', contentType: "application/json" }
    : { body: JSON.stringify({ slates: [], players: {} }), contentType: "application/json" }));
  await pg.clock.install({ time: UPLOAD + 5 * 60e3 });
  const rec = { table: DKC.parsePayout(pay), name: pay.contestDetail.name, src: "saved copy", start: "2026-12-08T00:00:00Z", feeEst: 20 };
  await pg.addInitScript(s => { if (!sessionStorage.getItem("seeded")) { Object.keys(s).forEach(k => localStorage.setItem(k, s[k])); sessionStorage.setItem("seeded", "1"); } },
    { ["dklive:c:" + CID]: JSON.stringify(csv), "dklive:contests": JSON.stringify([{ cid: CID, file: "contest-standings-" + CID + ".csv", label: "DK " + CID, at: UPLOAD }]),
      ["dklive:pay:" + CID]: JSON.stringify(rec), "brr:live:slate": JSON.stringify("dkbr_" + CID), "brr:live:view": JSON.stringify("lineups"),
      "dkbr:etr": JSON.stringify({ name: "etr_test.csv", text: etrText, at: new Date(etrAt).toISOString() }) });
  await pg.goto("file://" + R + "/nba_live.html");
  for (let i = 0; i < 12; i++) { await pg.clock.runFor(500); await pg.waitForTimeout(50); }
  const out = await pg.evaluate(() => ({ status: document.getElementById("status").textContent, chip: (document.querySelector(".uncal") || {}).textContent || "",
    opt: [...document.querySelectorAll("#slate option")].map(o => o.textContent).join(" | "), etr: state.proj === state.projBy.nbadk }));
  await b.close();
  return Object.assign(out, { errs });
}

(async () => {
  let r = await run(START - 30 * 60e3);           // tonight's ETR, loaded half an hour before the start
  ok(r.etr && /proj: ETR \(etr_test\.csv\)/.test(r.status), "tonight's ETR is used");
  ok(/; 2 drafted not in it, counted out/.test(r.status), "the 2 drafted players missing from ETR are counted (" + (r.status.match(/; \d+ drafted[^·]*/) || [""])[0] + ")");
  ok(/Uncalibrated before the tip/.test(r.chip), "pre-tip: the uncalibrated chip on My lineups");
  ok(/NBA-DK · 12\/7 · NBA Battle Royale \$10K Shootaround/.test(r.opt), "the Slate list dates the contest (" + r.opt + ")");
  ok(!r.errs.length, "no page errors " + r.errs.join("; "));
  r = await run(START - 25 * 3600e3);             // last night's ETR
  ok(!r.etr && /isn't this contest's night: not used/.test(r.status) && !/proj: ETR/.test(r.status), "last night's ETR is set aside and said so");
  ok(!r.errs.length, "no page errors " + r.errs.join("; "));
  process.exit(fails ? 1 : 0);
})();
