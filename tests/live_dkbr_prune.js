// The Live page frees this browser's storage at load (2026-12-15): an NBA-DK contest's standings text and index entry go
// once its upload is over 3 days old AND its final is filed in the repo (analysis/nba/dk_br/standings/contests.csv);
// nothing goes when that file can't be read; recent contests, payout tables and fees always stay.
//   node tests/live_dkbr_prune.js
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const R = path.join(__dirname, ".."), ORIGIN = "http://br.test/";
const TXT = fs.readFileSync(R + "/analysis/cbb/dk/standings/contest-standings-198601917.csv", "utf8");
const OLD_FILED = "198416379", OLD_NOT_FILED = "199999999", NEW_FILED = "198627926", D = 864e5;
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const ix = (cid, at) => ({ cid, file: "contest-standings-" + cid + ".csv", label: "DK " + cid, at });

async function run(csvServed) {
  const b = await chromium.launch(), pg = await b.newPage(), errs = [];
  pg.on("pageerror", e => errs.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/^https?:/, r => {
    const u = r.request().url();
    if (u.startsWith(ORIGIN)) {
      const f = R + "/" + u.slice(ORIGIN.length).split("?")[0];
      if (/standings\/contests\.csv$/.test(f) && !csvServed) return r.fulfill({ status: 404, body: "" });
      return fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: "" });
    }
    if (/espn\.com/.test(u)) return r.fulfill({ body: '{"events":[]}', contentType: "application/json" });
    if (/api\.github\.com/.test(u)) return r.fulfill({ status: 404, body: "{}" });
    return r.fulfill({ body: JSON.stringify({ slates: [], players: {} }), contentType: "application/json" });
  });
  const now = Date.now(), seed = { "dklive:contests": JSON.stringify([ix(OLD_FILED, now - 14 * D), ix(OLD_NOT_FILED, now - 5 * D), ix(NEW_FILED, now - 1 * D)]),
    ["dklive:pay:" + OLD_FILED]: JSON.stringify({ table: [{ min: 1, max: 1, pay: 9 }] }), ["dklive:fee:" + OLD_FILED]: "20" };
  [OLD_FILED, OLD_NOT_FILED, NEW_FILED].forEach(c => seed["dklive:c:" + c] = JSON.stringify(TXT));
  await pg.addInitScript(s => { if (!sessionStorage.getItem("seeded")) { Object.keys(s).forEach(k => localStorage.setItem(k, s[k])); sessionStorage.setItem("seeded", "1"); } }, seed);
  await pg.goto(ORIGIN + "nba_live.html");
  await pg.waitForFunction(() => state.slates.some(s => s.dkbr), null, { timeout: 20000 });
  const out = await pg.evaluate(() => ({ idx: JSON.parse(localStorage.getItem("dklive:contests") || "[]").map(m => m.cid),
    texts: Object.keys(localStorage).filter(k => k.indexOf("dklive:c:") === 0).map(k => k.slice(9)).sort(),
    pay: Object.keys(localStorage).filter(k => /^dklive:(pay|fee):/.test(k)).sort(), slates: state.slates.filter(s => s.dkbr).map(s => s.cid) }));
  await b.close();
  return Object.assign(out, { errs });
}

(async () => {
  let r = await run(true);
  ok(!r.texts.includes(OLD_FILED) && !r.idx.includes(OLD_FILED), "a 14-day-old contest filed in the repo: its standings and index entry removed");
  ok(r.texts.includes(OLD_NOT_FILED) && r.idx.includes(OLD_NOT_FILED), "a 5-day-old contest NOT filed: kept");
  ok(r.texts.includes(NEW_FILED) && r.idx.includes(NEW_FILED), "a 1-day-old contest, filed: kept (recent)");
  ok(r.pay.join() === "dklive:fee:" + OLD_FILED + ",dklive:pay:" + OLD_FILED, "its payout table and fee stay (" + r.pay + ")");
  ok(!r.slates.includes(OLD_FILED) && r.slates.includes(NEW_FILED), "the Slate list no longer offers it (" + r.slates + ")");
  ok(!r.errs.length, "no page errors " + r.errs.join("; "));
  r = await run(false);
  ok([OLD_FILED, OLD_NOT_FILED, NEW_FILED].every(c => r.texts.includes(c) && r.idx.includes(c)), "contests.csv not readable: nothing removed");
  ok(!r.errs.length, "no page errors " + r.errs.join("; "));
  process.exit(fails ? 1 : 0);
})();
