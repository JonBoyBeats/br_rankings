// The Results pages (results.js): node tests/results_page.js
// NBA: the page renders byte-identically to results.js at git HEAD~ (REF, default origin/main) since the layout is opt-in
// from the data. CBB left results.js on 2026-12-17 (the tracked lines, tracked.js): tests/tracked_page.js.
const { chromium } = require("playwright");
const path = require("path"), fs = require("fs"), cp = require("child_process");
const ROOT = path.join(__dirname, "..");
const REF = process.env.RESULTS_REF || "origin/main";
let ok = 0, bad = 0;
const check = (name, cond, info) => { console.log((cond ? "PASS " : "FAIL ") + name + (cond || info === undefined ? "" : "  " + JSON.stringify(info).slice(0, 300))); cond ? ok++ : bad++; };

async function render(b, page, js) {
  const pg = await b.newPage({ viewport: { width: 1000, height: 900 } });
  const errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/sitenav\.js/, r => r.fulfill({ body: "", contentType: "text/javascript" }));
  await pg.route(/^http:\/\/results\.test\//, r => {           // the repo served from disk under a made-up origin (no server)
    const f = path.join(ROOT, decodeURIComponent(new URL(r.request().url()).pathname));
    fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: "" });
  });
  await pg.route(/results\.js(\?|$)/, r => r.fulfill({ body: js, contentType: "text/javascript" }));
  await pg.addInitScript(() => { Date.now = () => Date.parse("2026-12-04T20:00:00Z"); });
  await pg.goto("http://results.test/" + page);
  await pg.waitForFunction(() => document.querySelector("#results .brr-card, #results .brr-empty:not(:empty)") && !/Loading/.test(document.getElementById("results").textContent));
  const out = await pg.evaluate(() => ({ html: document.getElementById("results").innerHTML,
    text: (document.querySelectorAll("#results details").forEach(d => d.open = true), document.getElementById("results").innerText),
    ids: [...document.querySelectorAll("#results > section.brr-card")].map(s => s.id),
    titles: [...document.querySelectorAll("#results > section.brr-card > h2")].map(x => x.textContent),
    nav: [...document.querySelectorAll("#results .brr-bar a")].map(a => a.textContent),
    // what shows before any tap: each section with every <details> cut down to its <summary> (2026-12-09, plain cards)
    visible: Object.fromEntries([...document.querySelectorAll("#results > section.brr-card")].map(sec => {
      const k = sec.cloneNode(true);
      k.querySelectorAll("details").forEach(d => [...d.children].forEach(ch => { if (ch.tagName !== "SUMMARY") ch.remove(); }));
      return [sec.id, k.textContent];
    })),
    eraFolded: !!document.querySelector("#results details.brr-eras") || !document.querySelector("#results .brr-eras"),
    marks: [...document.querySelectorAll("#results .brr-item")].map(d => ({ id: d.id, cls: [...d.querySelectorAll(".brr-strip .m")].map(m => m.className) })),
    tones: [...document.querySelectorAll("#results details.brr-arm")].filter(d => d.querySelector(":scope > summary .brr-status")).map(d => {
      const st = d.querySelector(":scope > summary .brr-status"), dd = d.querySelector(":scope > summary .brr-do"), cs = getComputedStyle(d);
      return { id: d.id || d.querySelector(".t").textContent, cls: d.className, tone: /decide/.test(d.className) ? "due" : st.classList.contains("worse") ? "worse" : "",
        border: cs.borderTopColor, tag: !!d.querySelector(":scope > summary .brr-chip.decide"), statusColor: getComputedStyle(st).color, doColor: dd && getComputedStyle(dd).color };
    }) }));
  out.errors = errors;
  await pg.close();
  return out;
}

(async () => {
  const b = await chromium.launch();
  const now = fs.readFileSync(path.join(ROOT, "results.js"), "utf8");
  const ref = cp.execSync("git show " + REF + ":results.js", { cwd: ROOT }).toString();
  // NBA: unchanged
  const n0 = await render(b, "nba_results.html", ref), n1 = await render(b, "nba_results.html", now);
  check("NBA Results renders byte-identically to " + REF, n0.html === n1.html && n0.html.length > 1000, { len: [n0.html.length, n1.html.length] });
  check("NBA: no page errors", !n1.errors.length, n1.errors);
  check("NBA data carries no layout (the CBB order is opt-in)", !JSON.parse(fs.readFileSync(path.join(ROOT, "analysis/nba/report/results.json"), "utf8")).layout);
  // CBB (2026-12-17, the CBB freeze): cbb_results.html draws tracked.js now, not results.js; tests/tracked_page.js covers it
  await b.close();
  console.log(ok + " passed, " + bad + " failed");
  process.exit(bad ? 1 : 0);
})();
