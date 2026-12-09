// The Live page's NBA-DK tab (2026-12-09, bug fixes): a contest's ESPN day comes from DK's start time (else the upload
// time less 12 hours), not the upload time, so a 9:30 PM PT upload still reads that night's games; the payout table is
// fetched again every few minutes until the repo copy lands; the fee is estimated from DK's prizes and max entries
// ("est.") when neither Entry $ nor fees.json has one.
//   node tests/live_dkbr_day_fee.js
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const R = path.join(__dirname, ".."), CID = "198604889", ORIGIN = "http://br.test/";
const csv = fs.readFileSync(R + "/analysis/cbb/dk/standings/contest-standings-" + CID + ".csv", "utf8");
const UPLOAD = Date.parse("2026-12-08T05:30:00Z");     // 9:30 PM PT on 12-07: ET is already 12-08
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

async function run(payFirst) {
  const b = await chromium.launch(), pg = await b.newPage();
  const errs = [], days = []; let payOn = payFirst;
  pg.on("pageerror", e => errs.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/^https?:/, r => {
    const u = r.request().url();
    if (/espn\.com.*scoreboard/.test(u)) { days.push(/dates=(\d+)/.exec(u)[1]); return r.fulfill({ body: '{"events":[]}', contentType: "application/json" }); }
    if (/api\.draftkings\.com/.test(u)) return r.fulfill({ status: 403, body: "" });      // DK refuses a browser origin
    if (u.startsWith(ORIGIN)) {
      const f = R + "/" + u.slice(ORIGIN.length).split("?")[0];
      if (/payouts\/\d+\.json/.test(f) && !payOn) return r.fulfill({ status: 404, body: "" });
      if (/fees\.json$/.test(f)) return r.fulfill({ body: "{}", contentType: "application/json" });   // no lobby fee on file: the estimate's case
      if (fs.existsSync(f)) return r.fulfill({ path: f });
      return r.fulfill({ status: 404, body: "" });
    }
    return r.fulfill({ body: JSON.stringify({ slates: [], players: {} }), contentType: "application/json" });
  });
  await pg.clock.install({ time: UPLOAD + 5 * 60e3 });
  await pg.addInitScript(s => { if (!sessionStorage.getItem("seeded")) { Object.keys(s).forEach(k => localStorage.setItem(k, s[k])); sessionStorage.setItem("seeded", "1"); } },
    { ["dklive:c:" + CID]: JSON.stringify(csv), "dklive:contests": JSON.stringify([{ cid: CID, file: "contest-standings-" + CID + ".csv", label: "DK " + CID, at: UPLOAD }]),
      "brr:live:slate": JSON.stringify("dkbr_" + CID), "brr:live:view": JSON.stringify("lineups") });
  await pg.goto(ORIGIN + "nba_live.html");
  await pg.clock.runFor(4000);
  await pg.waitForFunction(() => state.slate && state.slate.dkbr, null, { timeout: 20000 });
  const out = { days, errs, pg, b, setPay: v => { payOn = v; } };
  out.read = () => pg.evaluate(cid => ({ pay: JSON.parse(localStorage.getItem("dklive:pay:" + cid) || "null"), status: document.getElementById("status").textContent,
    pnl: (document.querySelector(".pnl") || {}).textContent || "", day: state.slate.espnDay }), CID);
  return out;
}

(async () => {
  // the repo copy is there: DK's start time sets the day, the fee is estimated
  let x = await run(true), s = await x.read();
  for (let i = 0; i < 40 && !(s.pay && /est\./.test(s.pnl)); i++) { await x.pg.clock.runFor(500); s = await x.read(); }      // the boot fetch, async
  ok(s.pay && s.pay.start === "2026-12-08T00:00:00Z", "start time kept from the payout json (" + (s.pay && s.pay.start) + ")");
  ok(s.day === "20261207" && x.days.length && x.days.every(d => d === "20261207"), "ESPN read for 12-07, the contest's night (" + x.days.join(",") + "), not the upload's ET day 12-08");
  ok(s.pay && s.pay.feeEst === 20, "fee estimated $20 from $40K prizes over 2,352 seats (" + (s.pay && s.pay.feeEst) + ")");
  ok(/fee \$20 est\./.test(s.status), "status line says the fee is an estimate");
  ok(/× \$20 est\./.test(s.pnl), "Proj P/L shown on the estimated fee, labelled est. (" + s.pnl.slice(0, 60) + ")");
  // Entry $ overrides the estimate
  await x.pg.evaluate(() => { const f = document.getElementById("fee"); f.value = "5"; f.dispatchEvent(new Event("change")); });
  s = await x.read();
  ok(!/est\./.test(s.pnl) && /× \$5/.test(s.pnl) && !/est\./.test(s.status), "Entry $ 5 replaces the estimate, no est. label");
  ok(!x.errs.length, "no page errors " + x.errs.join("; "));
  await x.b.close();

  // no repo copy yet: the upload time less 12 hours sets the day; the table arrives on a later retry
  x = await run(false); s = await x.read();
  ok(!s.pay, "no payout table at first");
  ok(s.day === "20261207", "ESPN day from the upload time less 12 hours (" + s.day + ")");
  ok(/no payout table yet/.test(s.status), "status says no payout table yet");
  x.setPay(true);
  await x.pg.clock.runFor(5 * 60e3 + 1000);
  await x.pg.waitForFunction(cid => !!localStorage.getItem("dklive:pay:" + cid), CID, { timeout: 10000 }).catch(() => {});
  s = await x.read();
  ok(s.pay && s.pay.table.length > 0, "payout table fetched on the 5-minute retry once the repo copy landed");
  ok(/est\./.test(s.pnl), "Proj P/L appears after the retry");
  ok(!x.errs.length, "no page errors " + x.errs.join("; "));
  await x.b.close();
  process.exit(fails ? 1 : 0);
})();
