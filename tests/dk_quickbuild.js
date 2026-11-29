// The quick lineup builder (2026-11-29): one hand-built lineup beside the Fill tab's players. On the fixture slate with a
// small bank drawn here (DKSim.pool) as the kept pool: + puts a G in a G slot then UTIL, an F in an F slot then UTIL; a
// tapped slot takes the next +; salary used / left / per open slot; over the cap warned and Add disabled; remove; clear;
// kept in this browser across a reload; Add to entries banks it (tag Hand build) and adds it to the contest through the
// builder's hand add (bpBlocks / bpAdd), a cap held with Add anyway offered; screenshots for a look.
//
//   node tests/dk_quickbuild.js [screenshot dir]
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");

const ROOT = path.join(__dirname, ".."), FIX = path.join(__dirname, "dk_fixture"), SHOTS = process.argv[2] || null;
const fails = [], passes = [];
const money = n => "$" + Number(n).toLocaleString("en-US");
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }

async function open(ctx) {
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation/, r => r.fulfill({ status: 404, body: "" }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector(".row");
  return { pg, errors };
}

(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  let { pg, errors } = await open(ctx);

  // a small bank and cut, two main contests with entries, the one-screen Fill step
  await pg.evaluate(async () => {
    const o = { n: 1, maxExpo: 1, minUnique: 1, z: fieldDoc && fieldDoc.z, levW: 0, minSal: 0, maxTeam: 8, stackN: 0, stackBoth: false, maxOwn: null, lowN: 0, lowPct: 10, conds: [], nightS: 0.3 };
    const res = await DKSim.pool(ctx(), o, 60);
    BANK = { lineups: res.lineups.map(L => ({ ids: L.ids.slice(), slots: L.slots.slice() })), tags: res.lineups.map(() => ["test"]), tagRules: {}, groups: {}, ruleLog: [], test: {} };
    CUT = { keep: BANK.lineups.map((L, i) => i), rounds: [], settings: {}, bankN: BANK.lineups.length };
    bankSaveState(); cutSave(); renderBank(); renderEntries();
    for (const [cid, n] of [["197791874", 5], ["197791875", 5]]) { const i = document.querySelector('#entriesBox input[data-cid="' + cid + '"]'); i.value = n; i.dispatchEvent(new Event("change", { bubbles: true })); }
    $("maxNight").value = ""; $("maxExpo").value = "100";
    nbSet(true); showStep("fill");
  });
  await pg.waitForFunction(() => NB.on && BP && BP.review && !$("qb").hidden, null, { timeout: 120000 });
  check("the builder shows in the Fill tab, beside the players", await pg.evaluate(() => !$("qb").hidden && $("qbRow").classList.contains("qbon") && $("qb").querySelectorAll(".qbs").length === 8 &&
    $("qb").nextElementSibling.contains($("players"))));
  check("eight slots in DraftKings' order, from DKSim.SLOTS", await pg.evaluate(() => Array.from($("qb").querySelectorAll(".qbs .pos")).map(x => x.textContent).join(" ") === "G G G F F F UTIL UTIL"));

  // pick players: the bank's first lineup, by its slots, so the lineup is valid
  const L = await pg.evaluate(() => {
    const L0 = BANK.lineups.map(x => x.slots).find(sl => sl.every(id => byId(id) && byId(id).status !== "Out"));
    return L0.map(id => ({ id, g: isG(byId(id)), f: isF(byId(id)), sal: byId(id).salary }));
  });
  const plus = id => pg.click(`#players .row[data-id="${id}"] .qbadd`);
  const slots = () => pg.evaluate(() => QB.slots.slice());
  const gOnly = (await pg.evaluate(() => rows.filter(r => r.status !== "Out" && isG(r) && !isF(r)).sort((a, b) => a.salary - b.salary).slice(0, 5).map(r => r.id)));
  const fOnly = (await pg.evaluate(() => rows.filter(r => r.status !== "Out" && isF(r) && !isG(r)).sort((a, b) => a.salary - b.salary).slice(0, 5).map(r => r.id)));
  for (const id of gOnly.slice(0, 4)) await plus(id);
  let s = await slots();
  check("+ on a G: the G slots first, then UTIL", s[0] === gOnly[0] && s[1] === gOnly[1] && s[2] === gOnly[2] && s[6] === gOnly[3] && s[3] == null, JSON.stringify(s));
  await plus(fOnly[0]);
  s = await slots();
  check("+ on an F: an F slot", s[3] === fOnly[0], JSON.stringify(s));
  // a tapped slot takes the next +
  await pg.click('#qb .qbs[data-i="5"]');
  await plus(fOnly[1]);
  s = await slots();
  check("a tapped slot takes the next + (F into the third F slot)", s[5] === fOnly[1] && s[4] == null, JSON.stringify(s));
  await pg.click('#qb .qbs[data-i="1"]');
  await plus(fOnly[2]);
  check("a slot he can't play is refused, said so", (await slots())[1] === gOnly[1] && /can't play G/.test(await pg.textContent("#qb .qbmsg")));
  await pg.click('#qb .qbs[data-i="1"]');      // untap

  // the salary math
  const foot = await pg.evaluate(() => { const x = qbInfo(); return { x, t: $("qb").querySelector(".qbfoot").textContent }; });
  const want = await pg.evaluate(() => QB.slots.filter(Boolean).reduce((t, id) => t + byId(id).salary, 0));
  check("salary used, left and per open slot", foot.x.used === want && foot.x.left === 50000 - want && foot.x.open === 2 &&
    foot.t.indexOf(money(want)) >= 0 && foot.t.indexOf(money(50000 - want)) >= 0 && foot.t.indexOf(money(Math.floor((50000 - want) / 2)) + " a slot (2 open)") >= 0, foot.t);
  check("rows in the lineup highlighted; rows that no longer fit dimmed", await pg.evaluate(() => {
    const inl = QB.slots.filter(Boolean).every(id => document.querySelector(`#players .row[data-id="${id}"]`).classList.contains("qbin"));
    const x = qbInfo(), big = rows.find(r => r.status !== "Out" && !x.has[r.id] && r.salary > x.left);
    return inl && (!big || document.querySelector(`#players .row[data-id="${big.id}"]`).classList.contains("qbno"));
  }));

  // remove; over the cap
  await pg.click('#qb .qbx[data-i="6"]');
  check("× removes the player", (await slots())[6] == null);
  const over = await pg.evaluate(() => {
    const rich = rows.filter(r => r.status !== "Out").sort((a, b) => b.salary - a.salary);
    QB.slots = SLOTS.map(() => null);
    for (const r of rich) { const i = SLOTS.findIndex((x, j) => !QB.slots[j] && qbFits(r, j)); if (i >= 0) QB.slots[i] = r.id; if (QB.slots.every(Boolean)) break; }
    qbSave(); renderPlayers();
    return { left: qbInfo().left, txt: $("qb").textContent, dis: $("qbAddE").disabled };
  });
  check("over the cap: warned, Left negative, Add disabled", over.left < 0 && /Over the cap by/.test(over.txt) && over.dis, JSON.stringify(over));
  await pg.click("#qbClear");
  check("Clear empties it", (await slots()).every(x => x == null));

  // a full valid lineup, kept across a reload
  await pg.evaluate(ids => { QB.slots = ids.slice(); qbSave(); renderPlayers(); }, L.map(x => x.id));
  if (SHOTS) {
    await pg.evaluate(ids => { QB.slots = ids.slice(0, 5).concat([null, null, null]); qbSave(); renderPlayers(); $("qb").scrollIntoView({ block: "start" }); window.scrollBy(0, -(parseInt(getComputedStyle(document.documentElement).getPropertyValue("--nbtop")) || 300) + 30); }, L.map(x => x.id));
    await pg.screenshot({ path: path.join(SHOTS, "qb_desktop.png") });
    await pg.evaluate(ids => { QB.slots = ids.slice(); qbSave(); renderPlayers(); }, L.map(x => x.id));
  }
  await pg.reload(); await pg.waitForSelector(".row");
  await pg.evaluate(() => { renderEntries();
    for (const [cid, n] of [["197791874", 5], ["197791875", 5]]) { const i = document.querySelector('#entriesBox input[data-cid="' + cid + '"]'); if (i && !+i.value) { i.value = n; i.dispatchEvent(new Event("change", { bubbles: true })); } }
    nbSet(true); showStep("fill"); nbOpen(); });
  await pg.waitForFunction(() => BP && BP.review && !$("qb").hidden, null, { timeout: 120000 });
  check("the lineup in progress is kept in this browser across a reload", JSON.stringify(await slots()) === JSON.stringify(L.map(x => x.id)));

  // Add to entries: through the builder's hand add
  const add = await pg.evaluate(async () => {
    $("maxNight").value = ""; $("maxExpo").value = "100";
    const cid = "197791875", n0 = (PF[cid] || []).length, bank0 = BANK.lineups.length;
    $("qbContest").value = cid; $("qbAddE").click();
    const bi = BANK.lineups.findIndex(x => x.ids.slice().sort().join() === QB.slots.slice().sort().join());
    return { cid, n0, n1: (PF[cid] || []).length, inPF: (PF[cid] || []).includes(bi), tagged: bi >= 0 && BANK.tags[bi].includes("Hand build"), bank0, bank1: BANK.lineups.length,
             cutN: CUT.bankN === BANK.lineups.length, msg: $("qb").querySelector(".qbmsg").textContent, review: BP.review };
  });
  check("Add to entries: the lineup in the contest's portfolio, tagged Hand build, the cut kept in step", add.n1 === add.n0 + 1 && add.inPF && add.tagged && add.cutN && add.review === add.cid && /^Added to/.test(add.msg), JSON.stringify(add));
  const again = await pg.evaluate(() => { $("qbAddE").click(); return $("qb").querySelector(".qbmsg").textContent; });
  check("the same lineup twice in a contest is refused", /Already in/.test(again), again);
  // a cap holds it: Max exposure, as a hand add; Add anyway overrides
  const held = await pg.evaluate(() => {
    const cid = "197791874"; $("maxExpo").value = "20"; PF[cid] = []; pfSave(); review(cid);
    // fill the contest with lineups holding the first slot's player up to his limit (20% of 5 = 1)
    const pid = QB.slots[0], k0 = BP.pool.findIndex((L, k) => L.ids.includes(pid) && L.ids.slice().sort().join() !== QB.slots.slice().sort().join());
    if (k0 < 0) return { skip: true };
    bpAdd(k0, true);
    $("qbContest").value = cid; $("qbAddE").click();
    const msg = $("qb").querySelector(".qbmsg").textContent, force = !!$("qbForce"), n1 = PF[cid].length;
    $("qbForce").click();
    return { msg, force, n1, n2: PF[cid].length };
  });
  check("a cap holds it (Max exposure, as a hand add); Add anyway adds it", held.skip || (/Held by a cap/.test(held.msg) && held.force && held.n2 === held.n1 + 1), JSON.stringify(held));
  check("Copy IDs gives the eight IDs in slot order", await pg.evaluate(() => { $("qbCopy").click(); return $("qb").querySelector(".qbmsg").textContent === "Copied: " + QB.slots.join(","); }));

  // phone width: stacked above the players
  if (SHOTS) {
    const ph = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true });
    const o2 = await open(ph);
    await o2.pg.evaluate(async () => {
      const o = { n: 1, maxExpo: 1, minUnique: 1, z: fieldDoc && fieldDoc.z, levW: 0, minSal: 0, maxTeam: 8, stackN: 0, stackBoth: false, maxOwn: null, lowN: 0, lowPct: 10, conds: [], nightS: 0.3 };
      const res = await DKSim.pool(ctx(), o, 30);
      BANK = { lineups: res.lineups.map(L => ({ ids: L.ids.slice(), slots: L.slots.slice() })), tags: res.lineups.map(() => ["test"]), tagRules: {}, groups: {}, ruleLog: [], test: {} };
      CUT = { keep: BANK.lineups.map((L, i) => i), rounds: [], settings: {}, bankN: BANK.lineups.length };
      bankSaveState(); cutSave(); renderBank(); renderEntries();
      const i = document.querySelector('#entriesBox input[data-cid="197791875"]'); i.value = 5; i.dispatchEvent(new Event("change", { bubbles: true }));
      nbSet(true); showStep("fill");
    });
    await o2.pg.waitForFunction(() => BP && BP.review && !$("qb").hidden, null, { timeout: 120000 });
    const stacked = await o2.pg.evaluate(ids => { QB.slots = ids.slice(0, 4).concat([null, null, null, null]); qbSave(); renderPlayers();
      $("qb").scrollIntoView({ block: "start" }); window.scrollBy(0, -($("nbBar").offsetHeight + 10)); const a = $("qb").getBoundingClientRect(), p = $("players").getBoundingClientRect();
      return { stacked: p.top >= a.bottom - 1, wide: a.width > 300, overflow: document.documentElement.scrollWidth <= window.innerWidth + 1 }; }, L.map(x => x.id));
    check("phone width: stacked above the players", stacked.stacked && stacked.wide, JSON.stringify(stacked));
    // for the picture only: the masthead and the Fill bar unstuck (on a phone they cover most of the screen when stuck)
    await o2.pg.addStyleTag({ content: ".masthead, #nbBar { position: static !important; }" });
    await o2.pg.evaluate(() => { $("qb").scrollIntoView({ block: "start" }); window.scrollBy(0, -20); });
    await o2.pg.screenshot({ path: path.join(SHOTS, "qb_phone.png") });
    errors = errors.concat(o2.errors);
  }
  check("no page errors", !errors.length, errors.join("; "));
  await b.close();
  passes.forEach(p => console.log("ok   " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})();
