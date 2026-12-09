// The Results pages (results.js): node tests/results_page.js
// CBB (2026-12-04 tidy-up): season P&L, then by class, then nightly, then the rest; every section titled; the class and
// night tables add up to the season. NBA: the page renders byte-identically to results.js at git HEAD~ (REF, default
// origin/main) since the layout is opt-in from the data.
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
  // CBB: the order and the sums
  const c = await render(b, "cbb_results.html", now);
  check("CBB: no page errors", !c.errors.length, c.errors);
  if (process.env.RESULTS_DUMP) fs.writeFileSync(process.env.RESULTS_DUMP, c.text);     // the page as text, for review
  check("CBB order: season P&L, by class, nightly first", c.ids.slice(0, 3).join() === "brr-season,brr-classes,brr-nightly", c.ids);
  check("CBB: decisions, the card sections, tracker, research after", c.ids.slice(3).join() === "brr-decisions,brr-projections,brr-ownership,brr-field,brr-bank,brr-cut,brr-fill,brr-selection,brr-tracker,brr-research", c.ids);
  check("CBB: every section titled, nav matches", c.titles.every(t => t.trim()) && c.nav.length === c.ids.length, [c.titles, c.nav]);
  check("CBB: money and finishes are not drawn twice", !c.ids.includes("brr-money") && !c.ids.includes("brr-finishes"), c.ids);
  const doc = JSON.parse(fs.readFileSync(path.join(ROOT, "analysis/cbb/dk/results.json"), "utf8"));
  const rows = (c.html.match(/<section class="brr-card" id="brr-nightly">[\s\S]*?<\/section>/) || [""])[0].match(/<tr>/g) || [];
  check("CBB nightly: one row per night (plus the header)", rows.length === doc.money.nights.length + 1 && doc.money.nights.length === doc.meta.nights, [rows.length, doc.money.nights.length, doc.meta.nights]);
  const cls = (c.html.match(/<section class="brr-card" id="brr-classes">[\s\S]*?<\/section>/) || [""])[0];
  check("CBB classes: Mains, Flagship, Qualifiers / satellites, Small field", /Mains/.test(cls) && /Flagship/.test(cls) && /Qualifiers \/ satellites/.test(cls) && /Small field/.test(cls));
  check("CBB: the Due section lists what's due", /brr-decisions/.test(c.ids.join()) && !/Nothing waiting on you/.test((c.html.match(/id="brr-decisions">[\s\S]*?<\/section>/) || [""])[0]) === (doc.decisions.length > 0));
  // item 4 (the hub for Jon, 2026-12-08): Team totals vs Vegas stays in results.json, flagged hidden, and is not drawn
  const tt = doc.cards.sections.flatMap(s => s.scoreboards || []).filter(x => x.id === "proj-team-totals");
  check("CBB: Team totals vs Vegas stored (hidden) but not drawn", tt.length === 1 && tt[0].hidden === true && (tt[0].marks || []).length > 0
    && !/id="card-proj-team-totals"/.test(c.html) && !/Team totals vs Vegas/.test(c.html), tt.length);
  // plain English (2026-12-09, the owner via the hub): every card section, Decisions due and the Tracker show no code before a
  // tap; each card and row shows What / Status / Do; the period key is folded; a mark's colour class follows the night's good /
  // bad reading in the data; a decision due is amber (border, tag, Do line), never red unless its measure is getting worse
  const CODES = /\bF\d|\bT\d|MAE|\bEra\b|±/;
  const rowsOf = s => (s.tests || []).concat(s.scoreboards || []).filter(x => !x.hidden);
  doc.cards.sections.map(s => [s.id, rowsOf(s), x => x.status])
    .concat([["decisions", doc.decisions, x => x.plain_status], ["tracker", doc.tracker.arms.filter(a => a.status !== "CLOSED"), x => x.plain_status]])
    .forEach(([id, vis, st]) => {
      const v = c.visible["brr-" + id] || "";
      check("plain: " + id + " shows no code before a tap", v.length > 50 && !CODES.test(v), (v.match(new RegExp(".{0,60}(" + CODES.source + ").{0,60}")) || [])[0]);
      check("plain: " + id + " cards / rows each show What / Status / Do", vis.length && vis.every(x => x.what && v.includes("What: " + x.what) && v.includes("Status: " + st(x)) && v.includes("Do: " + x.do)),
        vis.filter(x => !(x.what && v.includes("Do: " + x.do))).map(x => x.id));
    });
  check("plain: the period key (eras) is behind a tap", c.eraFolded);
  const byId = Object.fromEntries(doc.cards.sections.flatMap(s => (s.tests || []).concat(s.scoreboards || [])).map(x => ["card-" + x.id, x]));
  const want = { "+": "m up", "-": "m dn", "0": "m eq" };
  const off = c.marks.filter(r => byId[r.id] && r.cls.join() !== (byId[r.id].marks || []).map(m => want[m.m]).join());
  check("marks: every strip mark's colour class (up green, dn red) matches its night's good / bad reading", c.marks.length > 10 && !off.length, off.map(r => r.id));
  const dueCards = c.tones.filter(t => t.tone === "due"), red = "rgb(230, 103, 103)", amber = "rgb(224, 164, 58)";
  check("plain: decision-due cards and rows are amber (border, 'Decision due' tag, Do line), not red", dueCards.length >= 2 &&
    dueCards.every(t => t.border === amber && t.tag && t.doColor === amber && t.statusColor !== red && !/\bdue\b/.test(t.cls)), dueCards);
  const dataDue = doc.cards.sections.flatMap(rowsOf).concat(doc.decisions, doc.tracker.arms).filter(x => x.tone === "due").length;
  check("plain: every item the data calls due is drawn amber (none missed, none extra)", dueCards.length === dataDue, [dueCards.length, dataDue]);
  check("plain: red (the worse class) only where the measure is getting worse", c.tones.every(t => (t.statusColor === red) === (t.tone === "worse")), c.tones.filter(t => (t.statusColor === red) !== (t.tone === "worse")));
  await b.close();
  console.log(ok + " passed, " + bad + " failed");
  process.exit(bad ? 1 : 0);
})();
