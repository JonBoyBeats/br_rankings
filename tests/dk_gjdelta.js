// The minutes columns (2026-12-14, Jon via the hub; CBB only): Us dropped (it was Min's number), and a Δ column after GJ,
// Gajewski minutes minus ours, signed and rounded; blank without a Gajewski file, "–" for a player not in it; sortable
// with the players GJ doesn't list last in both directions; its header's title says what it is; 34px wide; phone layout.
// From 2026-12-15 (Jon via the hub) the sort is by the size of the gap, either way; the cell keeps its sign.
//   node tests/dk_gjdelta.js
const { chromium } = require("playwright");
const path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const GJ = ["Player\tTeam\tPos\tSalary\tOpp\tTTL Min\tPTs\tTov\tBLK\tSTL\tTRB\tAST\t3pt\tFPTs\tValue\tPRA\tFTP/MIN",
  "Milan Momcilovic\tUK\tF\t8600\tGRAM\t40\t12\t1\t0\t0\t5\t1\t2\t31.8\t37\t18\t1.06",
  "Amani Hansberry\tVT\tF\t8500\tX\t5\t2\t0\t0\t0\t1\t0\t0\t4.0\t5\t3\t0.80"].join("\n") + "\n";     // GJ well under ours: the biggest gap, negative (2026-12-15)

(async () => {
  const b = await chromium.launch();
  for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const pg = await b.newPage({ viewport: vp }), tag = vp.width < 620 ? "phone: " : "";
    const errors = []; pg.on("pageerror", e => errors.push(e.message));
    await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
    for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
      await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
    await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json/, r => r.fulfill({ status: 404, body: "" }));
    await pg.route(/api\.github\.com/, r => r.fulfill({ status: 404, body: "{}" }));
    await pg.goto("file://" + path.join(ROOT, "dk.html"));
    await pg.waitForSelector(".row");
    const look = () => pg.evaluate(() => { renderPlayers();
      const hd = [...document.querySelectorAll("#players .head span[data-sort]")], ks = hd.map(x => x.dataset.sort), i = ks.indexOf("gjd");
      const cell = id => { const el = document.querySelector('#players .row[data-id="' + id + '"]'); if (!el) return null;
        const c = [...el.querySelectorAll(".col-msrc")]; return c.map(x => x.textContent); };
      const r = rows.find(x => x.name === "Milan Momcilovic"), o = rows.find(x => x.name !== "Milan Momcilovic" && x.name !== "Amani Hansberry" && x.min != null && x.status !== "Out");
      const g = hd[i], w = g ? g.getBoundingClientRect().width : null, row = document.querySelector("#players .row");
      return { ks, title: g ? g.title : null, w, me: cell(r.id), other: cell(o.id), min: r.min,
               fits: row ? row.scrollWidth <= row.parentElement.scrollWidth + 1 : null }; });
    const a = await look();
    check(tag + "columns: Min, GJ, Δ, then You, Δ in RW's place (2026-12-21; no Us)", a.ks.join().includes("min,gj,gjd,jon,jgd") && !a.ks.includes("us") && !a.ks.includes("rw"), JSON.stringify(a.ks));
    check(tag + "no Gajewski file: Δ blank", a.me && a.me[1] === "", JSON.stringify(a.me));
    check(tag + "Δ's header title", a.title === "Gajewski minutes minus ours; sorted by size of the gap", a.title);
    await pg.evaluate(t => srcIngest([{ name: "gj.tsv", text: t }]), GJ);
    const c = await look(), want = Math.round(40 - c.min), txt = want > 0 ? "+" + want : want < 0 ? "−" + -want : "0";
    check(tag + "GJ loaded: his Δ = GJ 40 − ours, signed and rounded", c.me[0] === "40" && c.me[1] === txt, JSON.stringify({ me: c.me, min: c.min, txt }));
    check(tag + "a player not in GJ's file: Δ –", c.other && c.other[1] === "–", JSON.stringify(c.other));
    check(tag + "Δ 34px wide", Math.abs(c.w - 34) < 1.5, c.w);
    const order = await pg.evaluate(() => { const out = {};
      for (const dir of [-1, 1]) { view.sort = "gjd"; view.dir = dir; const l = sortList(rows.slice()).filter(x => x.status !== "Out");
        out[dir] = l.map(x => minSrc(x, "gjd")); }
      return out; });
    const lastMissing = l => { const k = l.findIndex(v => v == null); return k > 0 && l.slice(k).every(v => v == null); };
    // by the size of the gap, either way (2026-12-15, Jon via the hub): Hansberry's negative gap leads, the sign kept in the cell
    const absDesc = l => l.filter(v => v != null).every((v, i, a) => i === 0 || Math.abs(a[i - 1]) >= Math.abs(v));
    check(tag + "sort ↓: biggest gap first either way (a negative one leads), players GJ doesn't list last", order[-1][0] < 0 && order[-1][1] > 0 && absDesc(order[-1]) && lastMissing(order[-1]), JSON.stringify(order[-1].slice(0, 3)));
    const hc = await pg.evaluate(() => { const r = rows.find(x => x.name === "Amani Hansberry"), el = document.querySelector('#players .row[data-id="' + r.id + '"]');
      return el ? [...el.querySelectorAll(".col-msrc")].map(x => x.textContent)[1] : null; });
    check(tag + "the negative gap's cell keeps its sign", /^\u2212\d+$/.test(hc || ""), hc);
    check(tag + "sort ↑: smallest gap first, the same players last", lastMissing(order[1]) && order[1][0] != null && Math.abs(order[1][0]) <= Math.abs(order[1][1]), JSON.stringify(order[1].slice(0, 3)));
    if (tag) check(tag + "rows fit their box (no overflow past the list)", c.fits, c.fits);
    check(tag + "no page errors", errors.length === 0, JSON.stringify(errors));
    await pg.close();
  }
  await b.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(`${passes.length} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0);
})();
