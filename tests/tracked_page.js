// The CBB Results tab's tracked lines (tracked.js over analysis/cbb/dk/tracked.json, 2026-12-17): node tests/tracked_page.js
// Every line 1a-8a in process order, each with a value or a verdict or "No data tonight"; the funnel 5a -> 6a -> 7a at the top
// of sections 5-7; the review tools folded at the bottom; no page errors; a phone-width screenshot when SHOT=<dir>.
const { chromium } = require("playwright");
const path = require("path"), fs = require("fs");
const ROOT = path.join(__dirname, "..");
let ok = 0, bad = 0;
const check = (name, cond, info) => { console.log((cond ? "PASS " : "FAIL ") + name + (cond || info === undefined ? "" : "  " + JSON.stringify(info).slice(0, 300))); cond ? ok++ : bad++; };
const ORDER = JSON.parse(fs.readFileSync(path.join(ROOT, "analysis/cbb/dk/tracked.json"))).sections.flatMap(s => s.lines.map(l => l.id));   // sections 1-2 come from BRR (2026-12-21)

(async () => {
  const b = await chromium.launch();
  for (const [w, hgt] of [[1000, 900], [390, 844]]) {
    const pg = await b.newPage({ viewport: { width: w, height: hgt } });
    const errors = [];
    pg.on("pageerror", e => errors.push(e.message));
    await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
    await pg.route(/sitenav\.js/, r => r.fulfill({ body: "", contentType: "text/javascript" }));
    await pg.route(/^http:\/\/results\.test\//, r => {
      const f = path.join(ROOT, decodeURIComponent(new URL(r.request().url()).pathname));
      fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: "" });
    });
    await pg.goto("http://results.test/cbb_results.html");
    await pg.waitForSelector("#tracked .tk-line, #tracked .brr-empty");
    await pg.waitForSelector("#pnl .brr-card, #pnl .brr-empty");
    const o = await pg.evaluate(() => ({
      ids: [...document.querySelectorAll("#tracked .tk-line")].map(d => d.id.replace("line-", "")),
      sums: [...document.querySelectorAll("#tracked .tk-line > summary")].map(s => s.textContent),
      funnelSec: (document.querySelector("#tracked .tk-funnel") || {}).parentElement && document.querySelector("#tracked .tk-funnel").parentElement.id,
      funnelFirst: !!document.querySelector("#sec-5-7 > h2 + .tk-funnel"),
      funnel: [...document.querySelectorAll("#tracked .tk-step .l")].map(x => x.textContent),
      folded: (() => { const d = document.getElementById("reviewTools"); return !!d && d.tagName === "DETAILS" && !d.open
        && ["minReview", "ownReview", "lockReview"].every(id => d.contains(document.getElementById(id))); })(),
      last: (() => { const t = document.getElementById("tracked"), r = document.getElementById("reviewTools"); return !!(t.compareDocumentPosition(r) & 4); })(),
      oldGone: !document.getElementById("results"),
      pnl: (() => { const p = document.getElementById("pnl"), t = document.getElementById("tracked"), r = document.getElementById("reviewTools");
        return { between: !!(t.compareDocumentPosition(p) & 4) && !!(p.compareDocumentPosition(r) & 4) && !r.contains(p),
                 title: (p.querySelector("h2") || {}).textContent, tiles: [...p.querySelectorAll(".brr-tile .v")].map(x => x.textContent), labels: [...p.querySelectorAll(".brr-tile .l")].map(x => x.textContent),
                 heads: [...p.querySelectorAll("h3, summary")].map(x => x.textContent), nights: p.querySelectorAll("table")[1] ? p.querySelectorAll("table")[1].tBodies[0].rows.length : 0,
                 noArms: !/\bshadow|\barms?\b|\btest\b/i.test([...p.querySelectorAll("h3, th")].map(x => x.textContent).join(" ")) }; })(),
      scrollX: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
    const tag = w + "px: ";
    check(tag + "no page errors", !errors.length, errors);
    check(tag + "every tracked line, in process order", o.ids.join() === ORDER.join(), o.ids);
    check(tag + "every line shows a value, a verdict or 'No data tonight' before a tap", o.sums.every(s => !/–\s*$/.test(s) || /No data tonight/.test(s)), o.sums);
    check(tag + "the funnel 5a -> 6a -> 7a at the top of sections 5-7", o.funnelSec === "sec-5-7" && o.funnelFirst && o.funnel.map(x => x.slice(0, 2)).join() === "5a,6a,7a", [o.funnelSec, o.funnel]);
    check(tag + "review tools folded, closed, at the bottom", o.folded && o.last);
    check(tag + "the old results.js tab is gone", o.oldGone);
    check(tag + "no horizontal page scroll", o.scrollX <= 0, o.scrollX);
    // contest results (P&L), 2026-12-17: under the tracked lines, above the review fold, money only, the season net as results.json's
    const M = JSON.parse(fs.readFileSync(path.join(ROOT, "analysis/cbb/dk/results.json"))).money;
    const sn = (M.totals.net > 0 ? "+" : M.totals.net < 0 ? "\u2212" : "") + "$" + Math.abs(M.totals.net).toFixed(2);
    check(tag + "P&L section between the tracked lines and the review fold", o.pnl.between && o.pnl.title === "Contest results (P&L)", o.pnl);
    check(tag + "P&L season net tile is results.json's totals.net", o.pnl.tiles[0] === sn, [o.pnl.tiles[0], sn]);
    check(tag + "P&L by contest type and by night (every night)", o.pnl.heads.includes("By contest type (season)") && o.pnl.heads.includes("By night (" + M.nights.length + ")") && o.pnl.nights === M.nights.length, [o.pnl.heads, o.pnl.nights]);
    check(tag + "P&L shows no shadow or test arms", o.pnl.noArms);
    const T7 = JSON.parse(fs.readFileSync(path.join(ROOT, "analysis/cbb/dk/tracked.json"))).sections.flatMap(s => s.lines).find(l => l.id === "7b");
    const n7 = T7.rows.reduce((a, r) => a + r[r.length - 1], 0), s7 = (n7 > 0 ? "+" : n7 < 0 ? "\u2212" : "") + "$" + Math.abs(n7).toFixed(2);
    check(tag + "P&L 'Last 7 slates' tile is 7b's window and net", o.pnl.tiles[1] === s7 && o.pnl.labels[1] === "Last 7 slates", [o.pnl.labels[1], o.pnl.tiles[1], s7]);
    if (process.env.SHOT) {
      await pg.screenshot({ path: path.join(process.env.SHOT, "tracked_" + w + ".png"), fullPage: true });
      await pg.evaluate(() => document.querySelectorAll("#line-6a, #line-1a").forEach(d => d.open = true));
      await pg.screenshot({ path: path.join(process.env.SHOT, "tracked_" + w + "_open.png"), fullPage: true });
    }
    await pg.close();
  }
  // the data: a missing BRR aggregate reads "no data tonight", never a stale verdict (the hub, 12-17)
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, "analysis/cbb/dk/tracked.json"), "utf8"));
  const L = d.sections.flatMap(s => s.lines);
  check("data: a line with a no-data note carries no verdict", L.filter(l => /^no data/.test(l.note || "")).every(l => l.verdict == null));
  check("data: 7b carries no verdict (descriptive)", L.find(l => l.id === "7b").verdict == null);
  await b.close();
  console.log(ok + " passed, " + bad + " failed");
  process.exit(bad ? 1 : 0);
})();
