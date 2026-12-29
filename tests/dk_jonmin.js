// His minutes on the CBB player list (2026-12-21, Jon via the hub; display only): "You", his hand minutes from the shadow
// minutes page, in RW's place (RW stays loaded, not shown), and "Δ", his minus GJ's, coloured, blank where GJ has no row.
// The newer of his saved file (the sync repo's shadow_minutes/<day>_<dg>.csv) and this browser's dkshadow:<dg>, named in
// the tooltip, which also says display only; blank for a player he has no number for; Proj and Own unchanged by them.
// Min% / Max% hidden by default, a Min/Max % toggle shows them, remembered; hidden with floors or caps set, it says how many.
//   node tests/dk_jonmin.js
const { chromium } = require("playwright");
const path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 500))); }
const GJ = ["Player\tTeam\tPos\tSalary\tOpp\tTTL Min\tPTs\tTov\tBLK\tSTL\tTRB\tAST\t3pt\tFPTs\tValue\tPRA\tFTP/MIN",
  "Milan Momcilovic\tUK\tF\t8600\tGRAM\t40\t12\t1\t0\t0\t5\t1\t2\t31.8\t37\t18\t1.06",
  "Amani Hansberry\tVT\tF\t8500\tX\t5\t2\t0\t0\t0\t1\t0\t0\t4.0\t5\t3\t0.80"].join("\n") + "\n";
const RW = [",,,,Projected Stats,,,,,,,", "Name,Team,Opp,Pos,MIN,PTS,REB,AST,STL,BLK,3PM,TO", "Milan Momcilovic,Kentucky,vs Grambling,F,27.0,15.0,6.0,1.0,0.5,0.5,2.0,1.0"].join("\n") + "\n";
const MOM = "44942812", HAN = "44942814", BEY = "44943185", GRI = "44943182", KEY = "2026-11-16_156660";
const FILE = ["slate,player,dk_id,team,ours,gj,jon,changed,out_by,late,saved_at,jon_lo,jon_hi,jon_blind",
  [KEY, "Milan Momcilovic", MOM, "UK", 25.6, 40, 33, 1, "none", 0, "2026-11-16T20:00:00.000Z", "", "", 33].join(","),
  [KEY, '"Hansberry, Amani"', HAN, "VT", 31.5, 5, 9, 1, "none", 0, "2026-11-16T20:00:00.000Z", "", "", 9].join(","),
  [KEY, "Tyler Bey", BEY, "GRAM", 13.2, "", 14, 1, "none", 0, "2026-11-16T20:00:00.000Z", "", "", 14].join(","),
  [KEY, "Gunars Grinvalds", GRI, "UCLA", 6.7, "", 6.7, 0, "none", 0, "2026-11-16T20:00:00.000Z", "", "", 6.7].join(",")].join("\n") + "\n";      // UCLA: saved as ours, untouched

(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const pg = await ctx.newPage(), errors = []; pg.on("pageerror", e => errors.push(e.message));
  let fileOn = true;
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json/, r => r.fulfill({ status: 404, body: "" }));
  await pg.route(/api\.github\.com/, r => fileOn && r.request().url().indexOf("contents/shadow_minutes/" + KEY + ".csv") >= 0 ?
    r.fulfill({ status: 200, body: JSON.stringify({ sha: "s", content: Buffer.from(FILE).toString("base64") }), contentType: "application/json" }) : r.fulfill({ status: 404, body: "{}" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector(".row");
  const before = await pg.evaluate(() => rows.map(r => [r.id, proj(r), own(r)]));
  await pg.evaluate(([g, w]) => srcIngest([{ name: "gj.tsv", text: g }, { name: "rotowire.csv", text: w }]), [GJ, RW]);
  const look = () => pg.evaluate(async ids => { await jonMinLoad(true); renderPlayers();
    const hd = [...document.querySelectorAll("#players .head span[data-sort]")], ks = hd.map(x => x.dataset.sort);
    const cell = id => { const el = document.querySelector('#players .row[data-id="' + id + '"]'); if (!el) return null;
      return [...el.querySelectorAll(".col-msrc")].map(x => [x.textContent, x.style.color, x.title]); };
    const h = k => hd.find(x => x.dataset.sort === k);
    return { ks, by: Object.fromEntries(ids.map(i => [i, cell(i)])), tip: h("jon") ? h("jon").title : null, dtip: h("jgd") ? h("jgd").title : null,
             rw: BLEND && BLEND.per && BLEND.per[ids[0]] && BLEND.per[ids[0]].rotowire ? BLEND.per[ids[0]].rotowire.min : null,
             other: cell(rows.find(r => ids.indexOf(r.id) < 0 && r.status !== "Out").id) }; }, [MOM, HAN, BEY, GRI]);
  const a = await look();
  check("columns: Min, GJ, Δ, You, Δ (RW not shown)", a.ks.join().includes("min,gj,gjd,jon,jgd") && !a.ks.includes("rw"), JSON.stringify(a.ks));
  check("RW stays loaded (his RW minutes 27 in the blend), just not shown", a.rw === 27, a.rw);
  check("from his saved file: You 33 (Momcilovic), 9 (Hansberry, a quoted name), 14 (Bey)", a.by[MOM][2][0] === "33" && a.by[HAN][2][0] === "9" && a.by[BEY][2][0] === "14", JSON.stringify(a.by));
  check("Δ = his − GJ's: −7 in red (33 − 40), +4 in green (9 − 5)", a.by[MOM][3][0] === "\u22127" && /--bad/.test(a.by[MOM][3][1]) && a.by[HAN][3][0] === "+4" && /--live/.test(a.by[HAN][3][1]), JSON.stringify([a.by[MOM][3], a.by[HAN][3]]));
  check("Δ blank where GJ has no row (Bey)", a.by[BEY][3][0] === "", JSON.stringify(a.by[BEY]));
  check("a player with no number from him: You and Δ blank", a.other[2][0] === "" && a.other[3][0] === "", JSON.stringify(a.other));
  check("touched teams only: Grinvalds (UCLA, every row saved as ours) blank, the tooltip \"Not set by you\"", a.by[GRI][2][0] === "" && a.by[GRI][3][0] === "" && /^Not set by you/.test(a.by[GRI][2][2]), JSON.stringify(a.by[GRI]));
  check("the tooltip names the source (the saved file) and says display only", /your saved file \(shadow_minutes\/2026-11-16_156660\.csv\)/.test(a.tip) && /Display only: they feed no projection, ownership, build or late swap/.test(a.tip) && /minus Gajewski/.test(a.dtip), a.tip);
  // this browser's shadow page state, newer than the file: it wins; older: the file wins
  await pg.evaluate(m => localStorage.setItem("dkshadow:156660", JSON.stringify({ jon: { [m]: 35 }, at: "2026-11-16T21:00:00.000Z" })), MOM);
  const c = await look();
  check("this browser's state newer than the file: it's used (You 35, Δ −5), the tooltip says so", c.by[MOM][2][0] === "35" && c.by[MOM][3][0] === "\u22125" && c.by[HAN][2][0] === "" && /this browser's shadow page/.test(c.tip), JSON.stringify([c.by[MOM], c.tip]));
  await pg.evaluate(m => localStorage.setItem("dkshadow:156660", JSON.stringify({ jon: { [m]: 35 }, at: "2026-11-16T19:00:00.000Z" })), MOM);
  const d = await look();
  check("this browser's state older than the file: the file's (You 33)", d.by[MOM][2][0] === "33" && /saved file/.test(d.tip), JSON.stringify(d.by[MOM]));
  // sorted like GJ's Δ: by the size of the gap either way (Momcilovic −7 before Hansberry +4), no number last both ways; the sign kept
  const so = await pg.evaluate(() => { const out = {};
    for (const dir of [-1, 1]) { view.sort = "jgd"; view.dir = dir; out[dir] = sortList(rows.slice()).filter(x => x.status !== "Out").map(x => minSrc(x, "jgd")); }
    view.sort = "value"; view.dir = -1; return out; });
  const lastNone = l => { const k = l.findIndex(v => v == null); return k > 0 && l.slice(k).every(v => v == null); };
  check("You's Δ sorts by its sign ↓ (+4 first, then −7), players without one last", so[-1][0] === 4 && so[-1][1] === -7 && lastNone(so[-1]), JSON.stringify(so[-1].slice(0, 4)));
  check("... ↑: −7 first, then +4, the same players last", so[1][0] === -7 && so[1][1] === 4 && lastNone(so[1]), JSON.stringify(so[1].slice(0, 4)));
  // this browser's state with the page's ours stored: UCLA left at ours blank, UK changed shown
  await pg.evaluate(([m, g]) => localStorage.setItem("dkshadow:156660", JSON.stringify({ jon: { [m]: 35, [g]: 6.7 }, ours: { [m]: 25.6, [g]: 6.7 }, at: "2026-11-16T21:00:00.000Z" })), [MOM, GRI]);
  const t = await look();
  check("this browser's state: a team left at the page's ours blank (Grinvalds), one changed shown (Momcilovic 35)", t.by[MOM][2][0] === "35" && t.by[GRI][2][0] === "" && /^Not set by you/.test(t.by[GRI][2][2]), JSON.stringify([t.by[MOM], t.by[GRI]]));
  await pg.evaluate(m => localStorage.setItem("dkshadow:156660", JSON.stringify({ jon: { [m]: 35 }, at: "2026-11-16T19:00:00.000Z" })), MOM);
  fileOn = false;
  const e = await look();
  check("no saved file: this browser's state alone (You 35)", e.by[MOM][2][0] === "35", JSON.stringify(e.by[MOM]));
  await pg.evaluate(() => localStorage.removeItem("dkshadow:156660"));
  const f = await look();
  check("neither: You and Δ blank, the tooltip says none yet", f.by[MOM][2][0] === "" && f.by[MOM][3][0] === "" && /none for this slate yet/.test(f.tip), JSON.stringify([f.by[MOM], f.tip]));
  // display only: Proj and Own the same with his minutes loaded as with them cleared
  fileOn = true; await look();
  const after = await pg.evaluate(() => rows.map(r => [r.id, proj(r), own(r)]));
  const noJon = await pg.evaluate(async () => { const keep = JONMIN; JONMIN = { key: JONMIN.key, by: null, from: "", at: "" }; const v = rows.map(r => [r.id, proj(r), own(r)]); JONMIN = keep; return v; });
  check("display only: Proj and Own the same with or without his minutes (" + (after || []).length + " players)", after && JSON.stringify(after) === JSON.stringify(noJon), "");
  check("(and the page's numbers before any source were read: " + before.length + " players)", before.length > 100);
  // Min% / Max%: hidden by default, the toggle shows them, remembered after a reload; hidden with a cap set: "(1 set)"
  const mx = () => pg.evaluate(() => ({ shown: [...document.querySelectorAll("#players .head .col-max")].map(x => getComputedStyle(x).display !== "none"),
    pressed: $("maxTog").getAttribute("aria-pressed"), label: $("maxTog").textContent, fits: (() => { const r = document.querySelector("#players .row"); return r.scrollWidth <= r.parentElement.scrollWidth + 1; })() }));
  const m0 = await mx();
  check("Min% / Max% hidden by default", m0.shown.length === 2 && m0.shown.every(x => !x) && m0.pressed === "false", JSON.stringify(m0));
  await pg.evaluate(() => { document.getElementById("topSet").hidden = false; }); await pg.click("#maxTog");
  const m1 = await mx();
  check("Min/Max % shows them", m1.shown.every(x => x) && m1.pressed === "true", JSON.stringify(m1));
  await pg.reload(); await pg.waitForSelector(".row");
  const m2 = await mx();
  check("remembered after a reload (shown)", m2.shown.every(x => x) && m2.pressed === "true", JSON.stringify(m2));
  await pg.evaluate(() => { document.getElementById("topSet").hidden = false; }); await pg.click("#maxTog");
  await pg.evaluate(m => { state.cap = state.cap || {}; state.cap[m] = 40; renderPlayers(); }, MOM);
  const m3 = await mx(), capOk = await pg.evaluate(m => capOf(m), MOM);
  check("hidden again; with a cap set the toggle says so (\"(1 set)\")", m3.shown.every(x => !x) && capOk === 40 && /\(1 set\)/.test(m3.label), JSON.stringify([m3, capOk]));
  check("rows fit their box with the columns hidden", m3.fits, JSON.stringify(m3));
  check("no page errors", errors.length === 0, JSON.stringify(errors));
  await b.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(`${passes.length} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0);
})();
