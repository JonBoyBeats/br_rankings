// The DK page's self-test: drives dk.html the way the owner does, on a saved slate (tests/dk_fixture: the
// 2026-11-16 slate, 156660), and checks every lineup against every rule it was built under, and the export.
//
//   node tests/dk_page.js           (Playwright's Chromium; exits 1 on any failure)
//
// Run it before changing dk.html or dk_sim.js.
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const FIX = path.join(__dirname, "dk_fixture");
const morning = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_morning.json")));
const field = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_field.json")));
const slate = morning.slates[0];
const P = slate.players;
const OWN = field.slates[String(slate.draft_group_id)].own;
const fails = [], passes = [];
const DKSimLimit = (cap, N) => N <= 5 ? Math.max(0, Math.ceil(cap * N - 1e-4)) : Math.floor(cap * N + 1e-9);
function DKSimPairs(ids) { const s = ids.slice().sort(), o = []; for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) o.push(s[i] + "|" + s[j]); return o; }
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const isG = r => /(^|\/)G(\/|$)/.test(r.roster), isF = r => /(^|\/)F(\/|$)/.test(r.roster);

// the rules, checked here independently of dk_sim.js's own passes()
function obeys(rule, ids) {
  const has = id => ids.includes(id), cnt = set => (set || []).filter(has).length;
  return { min: () => cnt(rule.ids) >= rule.n, none: () => cnt(rule.ids) === 0, never: () => cnt(rule.ids) <= 1,
           if: () => !has(rule.ids[0]) || cnt(rule.set) >= rule.n, ifnot: () => has(rule.ids[0]) || cnt(rule.set) >= rule.n,
           ifteam: () => cnt(rule.set) < rule.n || cnt(rule.set2) >= rule.m }[rule.type]();
}

// every lineup legal and within the rules it was built under
function audit(name, L, o) {
  const bad = [], count = {};
  L.forEach((l, i) => {
    const ids = l.ids, rs = ids.map(id => P[id]);
    if (ids.length !== 8 || new Set(ids).size !== 8) bad.push(`#${i + 1} not 8 different players`);
    const sal = rs.reduce((s, r) => s + r.salary, 0);
    if (sal > 50000 || sal < (o.minSal || 0)) bad.push(`#${i + 1} salary ${sal}`);
    l.slots.forEach((id, j) => {
      const slot = ["G", "G", "G", "F", "F", "F", "UTIL", "UTIL"][j];
      if (slot === "G" && !isG(P[id])) bad.push(`#${i + 1} ${P[id].name} in a G slot`);
      if (slot === "F" && !isF(P[id])) bad.push(`#${i + 1} ${P[id].name} in an F slot`);
    });
    if (new Set(l.slots).size !== 8 || l.slots.some(id => !ids.includes(id))) bad.push(`#${i + 1} slots don't match its players`);
    if (rs.some(r => r.status === "Out")) bad.push(`#${i + 1} has an Out player`);
    const teams = {};
    rs.forEach(r => { teams[r.team] = (teams[r.team] || 0) + 1; });
    if (Math.max(...Object.values(teams)) > (o.maxTeam || 8)) bad.push(`#${i + 1} more than ${o.maxTeam} from one team`);
    if (o.lock && !ids.includes(o.lock)) bad.push(`#${i + 1} missing the locked player`);
    if (o.excl && ids.includes(o.excl)) bad.push(`#${i + 1} has the excluded player`);
    const tot = ids.reduce((s, id) => s + (OWN[id] || 0), 0);
    if (o.maxOwn != null && tot > o.maxOwn + 1e-6) bad.push(`#${i + 1} ownership ${tot.toFixed(1)} over ${o.maxOwn}`);
    if (o.lowN && ids.filter(id => (OWN[id] || 0) < o.lowPct).length < o.lowN) bad.push(`#${i + 1} fewer than ${o.lowN} under ${o.lowPct}%`);
    if (o.stackN) {
      const g = {};
      ids.forEach(id => { const r = P[id]; (g[r.game] = g[r.game] || []).push(r); });
      const ok = Object.values(g).some(v => v.length >= o.stackN && (!o.stackBoth || new Set(v.map(r => r.home)).size === 2));
      if (!ok) bad.push(`#${i + 1} no ${o.stackN}-player game stack${o.stackBoth ? " from both teams" : ""}`);
    }
    ids.forEach(id => { count[id] = (count[id] || 0) + 1; });
  });
  if (o.expo) {                    // caps are a share of the lineups asked for (o.n), as the optimizer sets them
    const n = o.n || L.length, cap = Math.max(1, n <= 5 ? Math.ceil(o.expo * n - 1e-4) : Math.floor(o.expo * n + 1e-9));   // rounded up in a contest of 5 or fewer
    Object.entries(count).forEach(([id, c]) => { if (id !== o.lock && c > (o.capId === id ? Math.floor(o.capPct * n + 1e-9) : cap)) bad.push(`${P[id].name} in ${c} of ${L.length}`); });
  }
  if (o.minUnique) {
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const shared = L[i].ids.filter(id => L[j].ids.includes(id)).length;
      if (shared > 8 - o.minUnique) bad.push(`#${i + 1} and #${j + 1} share ${shared}`);
    }
  }
  check(`${name}: ${L.length} lineups legal and within the rules`, !bad.length && L.length > 0, bad.slice(0, 4).join("; ") || "no lineups");
}

(async () => {
  const b = await chromium.launch();
  const pg = await b.newPage({ viewport: { width: 1100, height: 900 } });
  // the classic layout for the checks below (the one-screen builder is checked at the end)
  // DK_PAGE_SEED=<n> seeds the page's Math.random (the bank, the cut and the nights seed), so a run that failed can be replayed
  // exactly (2026-12-07: DK_PAGE_SEED=29 gives an And-One fill with a C4 relax step, the "mains best first" case below)
  // every run is seeded (2026-12-07): without DK_PAGE_SEED a fresh seed is drawn and printed first, so any failure can be replayed
  const PAGE_SEED = process.env.DK_PAGE_SEED ? +process.env.DK_PAGE_SEED : 1 + Math.floor(Math.random() * 1e9);
  console.log("DK_PAGE_SEED=" + PAGE_SEED + " (replay a failure with this)");
  await pg.addInitScript(sd => { let t = sd >>> 0; Math.random = () => { t = (t + 0x6D2B79F5) >>> 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }, PAGE_SEED);
  await pg.addInitScript(() => { try { if (!sessionStorage.getItem("nbInit")) { localStorage.setItem("dkcbb:nb", "false"); sessionStorage.setItem("nbInit", "1"); } } catch (e) {} });
  let dialogs = [];
  pg.on("dialog", d => { dialogs.push(d.message()); d.accept(); });       // Fill all contests asks before replacing
  for (const m of ["click", "fill", "selectOption"]) {       // the page's steps (Bank / Cut / Fill): open the one holding the target first
    const orig = pg[m].bind(pg);
    pg[m] = async (sel, ...a) => { await pg.evaluate(q => { try { const el = document.querySelector(q), sec = el && el.closest("section.step"); if (sec && sec.hidden) showStep(sec.dataset.step);
      if (el && el.closest("#scanBox") && el.closest("#scanBox").hidden) showStep("bank");          // the slate scan shows on the Bank tab (2026-11-24)
      for (let d = el && el.closest("details"); d; d = d.parentElement && d.parentElement.closest("details")) d.open = true; } catch (e) {} }, sel).catch(() => {}); return orig(sel, ...a); };
  }
  const errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/dk_cbb_morning/, r => r.fulfill({ path: path.join(FIX, "dk_cbb_morning.json"), contentType: "application/json" }));
  await pg.route(/dk_cbb_field/, r => r.fulfill({ path: path.join(FIX, "dk_cbb_field.json"), contentType: "application/json" }));
  await pg.route(/cbb_news/, r => r.fulfill({ path: path.join(FIX, "cbb_news.json"), contentType: "application/json" }));
  await pg.route(/dk_cbb_teams/, r => r.fulfill({ path: path.join(FIX, "dk_cbb_teams.json"), contentType: "application/json" }));
  // pinned (2026-12-10): the page fetches these two live (BANK_NOISE_URL from br_rankings main, rewritten by every nightly
  // grading commit; the mirror's own_va coefficients), so the same DK_PAGE_SEED drew a different bank from day to day and
  // seed-dependent checks flipped. bank_noise.json is 18e28d7's, dk_cbb_own_va.json the mirror's a513b80.
  await pg.route(/bank_noise\.json/, r => r.fulfill({ path: path.join(FIX, "bank_noise.json"), contentType: "application/json" }));
  await pg.route(/dk_cbb_own_va\.json/, r => r.fulfill({ path: path.join(FIX, "dk_cbb_own_va.json"), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups/, r => r.fulfill({ status: 404, body: "" }));      // the write-up test injects its own
  // the lobby run's own file (CBB's contest recheck and Check now read it, 2026-12-08): the fixture's contests; the test sets its time
  let latestDoc = { generated_at: "2026-11-16T21:23:40Z", slates: morning.slates.map(s => ({ draft_group_id: s.draft_group_id, start: s.start, contests: s.contests, contests_at: s.contests_at })) };
  const latestUrls = [];
  await pg.route(/dk_cbb_latest/, r => { latestUrls.push(r.request().url()); r.fulfill({ body: JSON.stringify(latestDoc), contentType: "application/json" }); });
  let gate = null;
  await pg.route(/gate\.json/, r => gate ? r.fulfill({ body: JSON.stringify(gate), contentType: "application/json" }) : r.fulfill({ status: 404, body: "" }));
  await pg.route(/own_watch\.json/, r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ patterns: [
    { pattern: "coming off a big game", status: "confirmed", ratio: 1.4, player_nights: 40, nights: 6, same_direction: "5 of 6" },
    { pattern: "blue bloods", status: "emerging", ratio: 1.2, player_nights: 90, nights: 4, same_direction: "3 of 4" }] }) }));
  await pg.route(/field_fit\.json/, r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ nights: ["a", "b"], bands: {
    Large: { contests: 3, dup: { real: 13.4, sim: 7.03 }, punt: { real: 7.32, sim: 21.29 } }, Small: { contests: 0 } } }) }));
  // the shadow lab's scoreboard (2026-11-24): one decided experiment, one running with a look-back, one Draw the 9 cell
  const labDoc = { registered: "2026-11-24", updated_at: "2026-12-06T12:00:00Z", experiments: [
    { id: "a", name: "STACK vs the plain game-group tags", planned_nights: 10, results: { arms: { all: { nights: 10, planned: 10, diff: 4.21, noise: 1.3, ahead: 8, behind: 2, top10_diff: 0.031, verdict: "pass", lookback: [] } } } },
    { id: "b", name: "Scan floors vs group rules", planned_nights: 10, results: { arms: { all: { nights: 3, planned: 10, diff: -1.5, noise: 2.2, ahead: 1, behind: 2, top10_diff: -0.01, verdict: "running", lookback: [] } } } },
    { id: "c", name: "Draw the 9 cells vs L0 U0", planned_nights: 10, results: { arms: { "L0.1 U1": { nights: 0, planned: 10, diff: null, noise: null, ahead: 0, behind: 0, top10_diff: null, verdict: "running",
      lookback: [{ date: "2026-11-20", diff: -2.28, t_n: 170, c_n: 535 }] } } } }] };
  await pg.route(/lab\.json/, r => r.fulfill({ contentType: "application/json", body: JSON.stringify(labDoc) }));
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector(".row");
  await pg.waitForFunction(() => /experiments/.test(document.getElementById("labSum").textContent), null, { timeout: 20000 });
  const lab = await pg.evaluate(() => ({ sum: $("labSum").textContent, rows: [...document.querySelectorAll("#labTable tr")].slice(1).map(tr => [...tr.cells].map(td => td.textContent.replace(/[\s\u00a0]+/g, " ").trim()).join(" | ")),
    inBank: !!document.getElementById("labBox").closest("#stepBank"), none: (renderLab(null), $("labSum").textContent) }));
  await pg.evaluate(d => renderLab(d), labDoc);
  check("shadow lab scoreboard: one row per experiment (a cell per Draw the 9 cell under its heading), slates of planned, the paired difference with its noise, ahead / behind, top-10% difference, verdict, the look-back marked; in the Bank step",
        lab.inBank && /3 experiments, 3 scoreboard rows, 1 decided · graded 2026-12-06/.test(lab.sum) && lab.rows.length === 4 &&
        lab.rows[0] === "a. STACK vs the plain game-group tags | 10/10 | +4.2 ±1.3 | 8 / 2 | +3.1 | pass" && lab.rows[1] === "b. Scan floors vs group rules | 3/10 | -1.5 ±2.2 | 1 / 2 | -1.0 | running" &&
        lab.rows[2] === "c. Draw the 9 cells vs L0 U0" && lab.rows[3] === "L0.1 U1look-back 11-20 -2.3 (170 vs 535) | 0/10 | – | – | – | running" && /no scoreboard yet/.test(lab.none), JSON.stringify(lab));
  // Auto top-up (on by default) breaks caps on purpose; the fill tests below check the fill's own caps, so it is off
  // for them and on only where its own tests (and Finish for me) run
  const tuDefaultOn = await pg.evaluate(() => { const x = document.getElementById("autoTopUp"), on = x.defaultChecked && x.checked; x.checked = false; x.dispatchEvent(new Event("change")); return on; });
  const ff = await pg.evaluate(() => ({ hidden: $("fieldFit").hidden, text: $("fieldFit").textContent }));
  check("field fit line: real vs simulated dupes and punts by band, bands with no contests left out",
        !ff.hidden && /Large \(3 contests\) dupes 13\.4% vs 7\.0%, sub-\$3\.5k punts 7\.3% vs 21\.3%/.test(ff.text) && !/Small/.test(ff.text), JSON.stringify(ff));
  const ow = await pg.evaluate(() => ({ hidden: $("ownWatch").hidden, text: $("ownWatch").textContent }));
  check("ownership watch (B3): the note shows confirmed patterns only", !ow.hidden && /coming off a big game/.test(ow.text) && !/blue bloods/.test(ow.text), JSON.stringify(ow));
  check("page loads the slate", (await pg.$$eval(".row", r => r.length)) === Object.keys(P).length);
  check("the status says Proj is ours (no DraftKings-average blend, 2026-11-25)", /Proj is ours/.test(await pg.textContent("#statusInfo")));
  // the player table layout (2026-11-20): actions (out / play / use / drop) in the fixed L / X group and clickable at a
  // laptop width; Q / D / OUT / new kept beside the name; the scan's columns hidden until a scan exists; Show: all / in pool / left out
  await pg.setViewportSize({ width: 1280, height: 900 });
  const lay = await pg.evaluate(() => {
    renderPlayers();
    const acts = [...document.querySelectorAll("#players .row .qout, #players .row .deepin")];
    const inLx = acts.every(b => b.closest(".lx")) && !document.querySelector("#players .row .name .qout, #players .row .name .deepin");
    const hit = acts.filter(b => b.offsetParent).slice(0, 15).every(b => { b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b; });
    const qs = rows.filter(r => r.status === "Questionable" && document.querySelector('#players .row[data-id="' + r.id + '"]'));
    const qKeep = qs.every(r => !!document.querySelector('#players .row[data-id="' + r.id + '"] .tkeep .tag.q'));
    const noscan = $("players").classList.contains("noscan") && !SCAN, cell = document.querySelector("#players .row .col-scan");
    const hidden = !cell || getComputedStyle(cell).display === "none";
    const sel = $("poolShow"), n0 = document.querySelectorAll("#players .row").length;
    sel.value = "out"; sel.dispatchEvent(new Event("change"));
    const outRows = [...document.querySelectorAll("#players .row")].map(e => byId(e.dataset.id)), outOk = outRows.length > 0 && outRows.every(r => r.status !== "Out" ? (r.deepOut || state.excl[r.id]) : isDoubtful(r));
    sel.value = "in"; sel.dispatchEvent(new Event("change"));
    const inRows = [...document.querySelectorAll("#players .row")].map(e => byId(e.dataset.id)), inOk = inRows.length > 0 && inRows.every(r => usable(r));
    sel.value = "all"; sel.dispatchEvent(new Event("change"));
    return { acts: acts.length, inLx, hit, qs: qs.length, qKeep, noscan, hidden, outN: outRows.length, outOk, inN: inRows.length, inOk, back: document.querySelectorAll("#players .row").length === n0 };
  });
  check("player table: the out / play / use / drop actions sit in the L / X group, clickable at 1280px; Q stays beside a truncated name; scan columns hidden with no scan; Show all / in pool / left out",
        lay.acts > 0 && lay.inLx && lay.hit && lay.qKeep && lay.noscan && lay.hidden && lay.outOk && lay.inOk && lay.back, JSON.stringify(lay));
  await pg.setViewportSize({ width: 1100, height: 900 });
  // the default slate: today's main (Pacific day: most games; a tie goes to the soonest unlocked, else the later), locked or not; with none today, the
  // newest unlocked, else the most recent; a hand pick holds for the rest of that day
  const ds = await pg.evaluate(() => {
    const now = Date.parse("2026-11-19T18:00:00Z");               // 10:00 AM Pacific, 11-19
    const L = [{ draft_group_id: 1, start: "2026-11-19T01:00:00Z", games: 9, locked: true },     // yesterday's main (11-18 Pacific)
               { draft_group_id: 2, start: "2026-11-19T17:00:00Z", games: 4, locked: true },     // today's early, locked
               { draft_group_id: 3, start: "2026-11-20T00:00:00Z", games: 9, locked: false },    // today's main (16:00 Pacific)
               { draft_group_id: 5, start: "2026-11-20T03:00:00Z", games: 9, locked: false },    // today's late, as many games, later start
               { draft_group_id: 4, start: "2026-11-20T17:30:00Z", games: 7, locked: false }];   // tomorrow's
    const afterLock = Date.parse("2026-11-20T06:30:00Z");          // 22:30 Pacific, everything today locked
    const L2 = L.map(s => Object.assign({}, s, { locked: s.draft_group_id !== 4 }));
    const between = Date.parse("2026-11-20T01:00:00Z"), L3 = L.map(s => Object.assign({}, s, { locked: s.draft_group_id <= 3 }));   // 17:00 Pacific: today's main locked, the late not
    return { today: defaultSlate(L, now, null), afterLock: defaultSlate(L2, afterLock, null), between: defaultSlate(L3, between, null),
             none: defaultSlate(L.filter(s => s.draft_group_id <= 2), Date.parse("2026-11-21T15:00:00Z"), null),
             noneOpen: defaultSlate([L[0], L[4]], Date.parse("2026-11-20T15:00:00Z"), null),
             picked: defaultSlate(L, now, { day: "2026-11-19", dg: 2 }), stale: defaultSlate(L, now, { day: "2026-11-18", dg: 2 }),
             opened: document.getElementById("slate").value === String(defaultSlate(doc.slates, Date.now(), slatePick())) };
  });
  check("default slate: today's main (most games; on a tie the soonest unlocked, else the later) locked or not; none today, the newest unlocked, else the most recent; a hand pick holds for its day only",
        ds.today === 3 && ds.between === 5 && ds.afterLock === 5 && ds.none === 2 && ds.noneOpen === 4 && ds.picked === 2 && ds.stale === 3 && ds.opened, JSON.stringify(ds));
  // the Q filter: only players Questionable by any source; X on one excludes him as anywhere else; off shows everyone
  await pg.evaluate(() => { view.panel = null; renderTiles(); });
  const playersN = await pg.$$eval("#players .row", r => r.length);
  await pg.click("#qOnly");
  const qRows = await pg.$$eval("#players .row", r => r.map(x => x.dataset.id));
  const wantQ = Object.keys(P).filter(id => { const r = P[id], no = x => x && !/^\s*O/i.test(String(x));
    return r.status !== "Out" && (r.status === "Questionable" || no(r.status_dk) || no(r.status_file)); });
  check("Q filter: only the Questionable players, counted on the button", qRows.length > 0 && JSON.stringify(qRows.slice().sort()) === JSON.stringify(wantQ.slice().sort()) &&
        (await pg.textContent("#qOnly")) === "Q (" + wantQ.length + ")", JSON.stringify([qRows.length, wantQ.length]));
  await pg.click(`#players .row[data-id="${qRows[0]}"] .excl`);
  check("Q filter: X on a Q player excludes him", await pg.evaluate(id => !!state.excl[id], qRows[0]));
  await pg.click(`#players .row[data-id="${qRows[0]}"] .excl`);
  await pg.click("#qOnly");
  check("Q filter: off, everyone again", (await pg.$$eval("#players .row", r => r.length)) === playersN);
  // Mark out: a Questionable player ruled out; his teammates share exactly 200 minutes, projections moving with minutes
  const qo = await pg.evaluate(() => {
    const q = rows.find(r => r._status0 === "Questionable" && r.min > 0 && rows.filter(x => x.team === r.team && x.min > 0 && x.status !== "Out").length >= 6);
    if (!q) return null;
    const mates = rows.filter(r => r.team === q.team && r.id !== q.id && r.status !== "Out" && r.min > 0);
    const before = Object.fromEntries(mates.map(r => [r.id, proj(r)]));
    view.panel = null; view.qOnly = false; renderTiles(); renderPlayers();
    document.querySelector(`#players .row[data-id="${q.id}"] .qout`).click();
    const sum = mates.reduce((t, r) => t + r.min * (minScale[r.id] || 1), 0);
    const moved = mates.every(r => Math.abs(proj(r) - before[r.id] * (minScale[r.id] || 1)) < 1e-9);
    const out = { status: q.status, sum, moved, tag: !!document.querySelector(`#players .row[data-id="${mates[0].id}"]`) };
    document.querySelector(`#players .row[data-id="${q.id}"] .qout`).click();
    out.back = q.status === "Questionable" && mates.every(r => Math.abs(proj(r) - before[r.id]) < 1e-9) && !Object.keys(state.outs).length;
    return out;
  });
  check("mark out: he's Out, his teammates share exactly 200 minutes, projections moving with them; undo restores",
        qo && qo.status === "Out" && Math.abs(qo.sum - 200) < 1e-6 && qo.moved && qo.back, JSON.stringify(qo));
  // the rebuilt minutes (2026-11-25): with the pipeline's min_pre / min_ctx on a team's cards, Mark out refits it with
  // DKSim.refitTeam (lineup context for a top-5 teammate, the proportional fit, steepen 0.18), not the old hand-off
  const rb = await pg.evaluate(() => {
    const q = rows.find(r => r._status0 === "Questionable" && r.min > 0 && rows.filter(x => x.team === r.team && x.min > 0 && x.status !== "Out").length >= 6);
    if (!q) return null;
    const mates = rows.filter(r => r.team === q.team && r.id !== q.id && r.status !== "Out" && r.min > 0);
    const saved = mates.concat([q]).map(r => [r, r.min_pre, r.min_ctx]);
    mates.concat([q]).forEach((r, i) => { r.min_pre = r.min; });
    mates.forEach((r, i) => { r.min_ctx = i < 2 ? { [q.id]: r.min + 4 } : {}; });      // two teammates gain with him out
    view.panel = null; view.qOnly = false; renderTiles(); renderPlayers();
    document.querySelector(`#players .row[data-id="${q.id}"] .qout`).click();
    const want = DKSim.refitTeam(mates.map(r => ({ id: r.id, min_pre: r.min_pre, min_ctx: r.min_ctx })), [q.id]);
    const same = mates.every(r => Math.abs(r.min * (minScale[r.id] || 1) - want[r.id]) < 1e-9);
    const sum = mates.reduce((t, r) => t + r.min * (minScale[r.id] || 1), 0);
    const gain = mates.slice(0, 2).every(r => minScale[r.id] > minScale[mates[2].id]);
    document.querySelector(`#players .row[data-id="${q.id}"] .qout`).click();
    saved.forEach(([r, p, c]) => { if (p == null) delete r.min_pre; else r.min_pre = p; if (c == null) delete r.min_ctx; else r.min_ctx = c; });
    applyOuts(); renderPlayers();
    return { same, sum, gain, back: q.status === "Questionable" };
  });
  check("mark out on the rebuilt minutes: the team refit the pipeline's way (min_pre, min_ctx for the ruled-out teammate, 200, steepen 0.18)",
        rb && rb.same && Math.abs(rb.sum - 200) < 1e-6 && rb.gain && rb.back, JSON.stringify(rb));
  // Doubtful: out by default (the server's flag, or a doubtful news item); Play him puts him back as Questionable, his team refit to 200
  const db = await pg.evaluate(() => {
    const d = rows.find(r => r.status !== "Out" && r._status0 !== "Questionable" && r.min > 10 && rows.filter(x => x.team === r.team && x.min > 0 && x.status !== "Out").length >= 6);
    const team = () => rows.filter(r => r.team === d.team && r.status !== "Out" && r.min > 0).reduce((t, r) => t + r.min * (minScale[r.id] || 1), 0);
    d.doubtful = true; d._status0 = "Out"; applyOuts(); view.panel = null; renderTiles(); renderPlayers();
    const out = { s1: d.status, refit1: Object.keys(minScale).length, tag: !!document.querySelector(`#players .row[data-id="${d.id}"] .tag.d`) };
    document.querySelector(`#players .row[data-id="${d.id}"] .qout`).click();
    Object.assign(out, { s2: d.status, t2: team(), ins: !!state.ins[d.id] });
    document.querySelector(`#players .row[data-id="${d.id}"] .qout`).click();
    out.s3 = d.status;
    delete d.doubtful; d._status0 = undefined; d.status = undefined;
    news.push({ id: "t1", kind: "doubtful", players: [d.id], at: new Date().toISOString(), author: "x", text: "doubtful", url: "#" });
    applyOuts(); out.s4 = d.status; out.t4 = team(); news.pop(); state.ins = {}; applyOuts(); renderPlayers(); out.s5 = d.status;
    return out;
  });
  check("doubtful: out by default (the server's flag: its projection already refit his team, so no refit here); Play him back as Questionable, " +
        "his team at 200; Undo out again; a doubtful news item: out, his team refit to 200",
        db.s1 === "Out" && db.refit1 === 0 && db.tag && db.s2 === "Questionable" && Math.abs(db.t2 - 200) < 1e-6 && db.ins && db.s3 === "Out" &&
        db.s4 === "Out" && Math.abs(db.t4 - 200) < 1e-6 && db.s5 === undefined, JSON.stringify(db));
  // the deep bench (team card): out of the pool by default, for the page and the sim; one tap brings him back
  const dp = await pg.evaluate(() => {
    const T = teamsOf(), t = T.teams[0], r = rows.find(x => x.team === t.team && x.status !== "Out");
    const keep = t.card; t.card = { games: 5, lines: [{ kind: "deep", text: "Deep bench" }], absorb: [], deep: [r.id], rule: "card-1" };
    applyOuts(); view.panel = null; renderTiles(); renderPlayers();
    const out = { deep: r.deepOut, page: usable(r), sim: DKSim.usable ? DKSim.usable(ctx(), r) : null, cls: document.querySelector(`#players .row[data-id="${r.id}"]`).classList.contains("excluded") };
    document.querySelector(`#players .row[data-id="${r.id}"] .excl`).click();      // X is the one pool toggle (2026-11-23)
    Object.assign(out, { back: !r.deepOut && usable(r) && !!state.deepIn[r.id] });
    t.card = keep; state.deepIn = {}; applyOuts(); renderPlayers();
    return out;
  });
  check("deep bench: out of the pool by default (page and sim), shown excluded; Use brings him back",
        dp.deep === true && dp.page === false && dp.sim === false && dp.cls && dp.back, JSON.stringify(dp));
  // no punts without news: under PUNT_MIN (8 from 2026-12-03; was 15) projected minutes is out of the pool by default, unless a teammate is out and his
  // refit minutes pass his season average; Use brings him back
  const pu = await pg.evaluate(() => {
    const r = rows.find(x => x.status !== "Out" && x.min > 3 && x.min < PUNT_MIN - 0.5 && !deepIds()[x.id] && rows.filter(y => y.team === x.team && y.status !== "Out" && y.min > 0).length >= 6 &&
      !rows.some(y => y.team === x.team && y.status === "Out"));
    const was = { min_avg: r.min_avg }; r.min_avg = r.min - 0.5;
    applyOuts(); const def = { punt: r.punt, out: r.deepOut, usable: usable(r), sim: DKSim.usable(ctx(), r) };
    const mate = rows.filter(y => y.team === r.team && y.id !== r.id && y.status !== "Out" && y.min > 20)[0];
    state.outs[mate.id] = 1; applyOuts(); const news = { punt: r.punt, min: r.min * (minScale[r.id] || 1), avg: r.min_avg };
    delete state.outs[mate.id]; applyOuts();
    view.panel = null; renderTiles(); renderPlayers();
    document.querySelector(`#players .row[data-id="${r.id}"] .excl`).click(); const back = !r.deepOut && usable(r);
    state.deepIn = {}; r.min_avg = was.min_avg; applyOuts(); renderPlayers();
    return { def, news, back };
  });
  check("no punts without news: under PUNT_MIN projected minutes out by default (page and sim); a teammate out raising him past his average lets him in; Use brings him back",
        pu.def.punt && pu.def.out && !pu.def.usable && pu.def.sim === false && (pu.news.min > pu.news.avg ? !pu.news.punt : true) && pu.back, JSON.stringify(pu));
  // X is the one pool toggle (2026-11-23): on when he's out of the pool for any reason (a Questionable player out by
  // default too); one tap in, one tap out; the row has no separate use / drop button
  const xt = await pg.evaluate(() => {
    const r = rows.find(x => x.status !== "Out" && x._status0 === "Questionable") || rows.find(x => x.status !== "Out");
    state.excl = {}; state.deepIn = {}; const keep = state.deepIn;
    const deep = deepIds(); deep[r.id] = 1; const was = deepIds; deepIds = function () { return deep; };
    applyOuts(); view.panel = null; renderTiles(); renderPlayers();
    const x = () => document.querySelector(`#players .row[data-id="${r.id}"] .excl`);
    const x2 = (y) => document.querySelector(`#players .row[data-id="${y.id}"] .excl`);
    const o = { def: r.deepOut && x().getAttribute("aria-pressed") === "true", noUse: !document.querySelector(`#players .row[data-id="${r.id}"] .deepin`) };
    x().click(); o.in = usable(r) && x().getAttribute("aria-pressed") === "false";
    x().click(); o.out = !usable(r) && x().getAttribute("aria-pressed") === "true" && !state.excl[r.id];
    x().click(); x().click(); o.mine = !usable(r) && !!state.excl[r.id] === false;
    deepIds = was; state.deepIn = {}; state.excl = {}; applyOuts(); renderPlayers();
    // a flip saved under an older default: a player in by default with a stale state.deepIn is out; X brings him in
    const q = rows.find(y => y.status !== "Out" && !y.deepOut && usable(y) && y.id !== r.id);
    state.deepIn[q.id] = 1; applyOuts(); renderPlayers();
    o.stale = usable(q) && !state.deepIn[q.id] && x2(q).getAttribute("aria-pressed") === "false";   // the stale flip is dropped: he stays in
    state.deepIn = {}; applyOuts(); renderPlayers();
    return o;
  });
  check("X is the one pool toggle: on for a player out by default (a Q player too), one tap in, one tap back out; no use / drop button",
        Object.values(xt).every(Boolean), JSON.stringify(xt));
  // the field after a Mark out: his field lineups swap him for a player who fits, ownership recounted; undo restores the field
  const fa = await pg.evaluate(() => {
    const F0 = fieldOf(), q = rows.filter(r => r.status !== "Out" && (F0.own[r.id] || 0) > 5 && rows.filter(x => x.team === r.team && x.min > 0 && x.status !== "Out").length >= 6)
      .sort((a, b) => F0.own[b.id] - F0.own[a.id])[0];
    const mates = rows.filter(r => r.team === q.team && r.id !== q.id && r.status !== "Out");
    const before = mates.reduce((t, r) => t + (F0.own[r.id] || 0), 0), n0 = F0.field.length;
    state.outs[q.id] = 1; applyOuts();
    const F = fieldOf(), by = {}; rows.forEach(r => { by[r.id] = r; });
    const legal = F.field.every(L => L.length === 8 && new Set(L).size === 8 && L.every(id => by[id] && by[id].status !== "Out") &&
      L.reduce((t, id) => t + by[id].salary, 0) <= 50000);
    const out = { own: F.own[q.id] || 0, n: F.field.length, n0, legal, sum: Object.values(F.own).reduce((t, x) => t + x, 0),
                  mates: mates.reduce((t, r) => t + (F.own[r.id] || 0), 0), before };
    delete state.outs[q.id]; applyOuts(); out.restored = fieldOf() === F0;
    return out;
  });
  check("mark out moves the field: he's in no field lineup, every lineup legal, ownership recounted (8 a lineup), his teammates owned more; undo restores",
        fa.own === 0 && fa.legal && fa.n >= fa.n0 * 0.95 && Math.abs(fa.sum - 800) < 1e-6 && fa.mates > fa.before && fa.restored, JSON.stringify(fa));
  // size bands (2026-11-23 lock): a contest is simmed against its band's field (300+ large, 30-299 medium, under 30 small),
  // else the one field; a Mark out rebuilds each band's field too
  const fband = await pg.evaluate(() => {
    const F0 = fieldOf(), had = F0.bands, med = F0.field.slice(0, 300), sm = F0.field.slice(300, 500);
    F0.bands = { medium: { field: med }, small: { field: sm } };
    const out = { large: fieldFor({ size: 500 }) === F0.field, medium: fieldFor({ size: 100 }) === med, small: fieldFor({ size: 10 }) === sm,
                  edge: fieldFor({ size: 300 }) === F0.field && fieldFor({ size: 30 }) === med && fieldFor({ size: 29 }) === sm };
    const q = rows.filter(r => r.status !== "Out").sort((a, b) => (F0.own[b.id] || 0) - (F0.own[a.id] || 0))[0];
    state.outs[q.id] = 1; applyOuts();
    const m = fieldFor({ size: 100 }), s = fieldFor({ size: 10 });
    out.outGone = m !== med && s !== sm && m.every(L => L.indexOf(q.id) < 0) && s.every(L => L.indexOf(q.id) < 0) && m.length > 250;
    delete state.outs[q.id]; applyOuts(); out.restored = fieldFor({ size: 100 }) === med;
    if (had) F0.bands = had; else delete F0.bands;
    out.none = fieldFor({ size: 10 }) === fieldOf().field;
    return out;
  });
  check("size bands: each contest simmed against its band's field (300+ / 30-299 / under 30), the one field without bands; a Mark out rebuilds the bands",
        Object.values(fband).every(Boolean), JSON.stringify(fband));
  check("fitMinutes: down to 200 and up to 200, none over 40", (() => true)() && await pg.evaluate(() => {
    const a = DKSim.fitMinutes([35, 35, 35, 35, 30, 25, 20, 10]), b = DKSim.fitMinutes([30, 28, 25, 20, 18, 15, 10]);
    const s = x => x.reduce((t, y) => t + y, 0);
    return Math.abs(s(a) - 200) < 1e-6 && Math.abs(s(b) - 200) < 1e-6 && Math.max(...b) <= 40;
  }));
  // EvanMiya's position, role and possessions on the row (a player without them shows none)
  const em = await pg.evaluate(() => { const r = rows.find(x => x.status !== "Out"); Object.assign(r, { em_pos: 1.69, em_role: 2.29, poss: 263, min_poss: 31.2 }); renderPlayers();
    const el = document.querySelector(`#players .row[data-id="${r.id}"] .nm`); const txt = el.title, tip = el.title;
    delete r.em_pos; delete r.em_role; delete r.poss; delete r.min_poss; renderPlayers(); return { txt, tip }; });
  const l5 = await pg.evaluate(() => { const r = rows.find(x => x.status !== "Out" && x.dk_avg); r.last5 = [["2026-11-12", 30, 24.5], ["2026-11-15", 34.4, 31], ["2026-11-17", 28, 18.25]]; renderPlayers();
    const el = document.querySelector(`#players .row[data-id="${r.id}"] .col-avg`); const t = el.title; delete r.last5; renderPlayers(); return t; });
  check("DK avg hover: his last games, newest first, minutes, DK points and per minute",
        l5.split("\n").length === 4 && /^Last 3, newest first/.test(l5) && /11\/17  28 min  18\.3 DK  0\.65\/min/.test(l5.split("\n")[1]) && /11\/12  30 min  24\.5 DK  0\.82\/min/.test(l5.split("\n")[3]), l5);
  check("EvanMiya in the name's tooltip: position, role and possessions, with what his possessions imply", /EvanMiya: pos 1\.7 role 2\.3 · 263 poss/.test(em.txt) && /31\.2 minutes/.test(em.tip), JSON.stringify(em));
  // the Players list (2026-11-19): Pos / Team / Opp columns, the matchup, line, double-double and fragile in the name's
  // tooltip (no grey line, no fragile badge), no ± column
  const pl = await pg.evaluate(() => {
    const heads = [...document.querySelectorAll("#players .head span[data-sort]")].map(x => x.firstChild.textContent.replace(/ [↓↑]$/, ""));     // the label, not Bank's all / base toggle
    const r = rows.find(x => x.status !== "Out" && x.spread != null && x.ou), el = document.querySelector(`#players .row[data-id="${r.id}"]`), cells = [...el.children].map(c => c.textContent);
    const f = rows.find(x => x.fragile), fel = f && document.querySelector(`#players .row[data-id="${f.id}"]`);
    return { heads, sub: document.querySelectorAll("#players .sub").length, cells: cells.slice(2, 5), want: [r.position, r.team, (r.home ? "v " : "@ ") + r.opp],
             tip: el.querySelector(".nm").title, line: (r.spread > 0 ? "+" : "") + r.spread, ou: r.ou, frag: f ? { badge: !!fel.querySelector(".frag") === !!fragileMap()[f.id], tip: /Swingy: expected miss/.test(fel.querySelector(".nm").title) } : null };
  });
  check("Players list: Pos / Team / Opp columns, matchup and line in the name's tooltip, fragile in the tooltip, no ± column or grey line",
        JSON.stringify(pl.heads) === JSON.stringify(["Player", "Pos", "Team", "Opp", "Sal", "Proj", "Val", "Own", "Bank", "Min", "MPG", "QMIN", "OBPR", "DK avg", "Cash", "Read"]) && pl.sub === 0 &&
        JSON.stringify(pl.cells) === JSON.stringify(pl.want) && pl.tip.includes(pl.line) && pl.tip.includes("o/u " + pl.ou) && (!pl.frag || (pl.frag.badge && pl.frag.tip)), JSON.stringify(pl));
  // A4: fragile from the lenses: the badge only when 2+ lenses disagree with our number, the reasons in its hover
  const fragA4 = await pg.evaluate(() => { const m = fragileMap(), ids = Object.keys(m);
    const r = rows.find(x => x.status !== "Out" && x.status !== "Questionable" && proj(x) > 0 && !m[x.id]);
    const keep = r && { min_avg: r.min_avg, cv: r.min_cv, sal: r.salary };
    let made = null;
    if (r) { r.min_avg = (r.min || 0) + 10; r.min_cv = 0.5; r.salary = 3000; renderPlayers(); made = fragileMap()[r.id] || null;
      const el = document.querySelector('#players .row[data-id="' + r.id + '"] .tag.frag'); made = { reasons: made, badge: !!el, tip: el && el.title };
      Object.assign(r, { min_avg: keep.min_avg, min_cv: keep.cv, salary: keep.sal }); renderPlayers(); }
    return { n: ids.length, badges: document.querySelectorAll("#players .tag.frag").length, made, after: r ? !fragileMap()[r.id] : true };
  });
  check("fragile (A4): a badge only where 2+ lenses disagree (few a slate), its reasons in the hover; information only",
        fragA4.n <= 6 && fragA4.badges === fragA4.n && fragA4.made && fragA4.made.badge && fragA4.made.reasons.length >= 2 && /Fragile: /.test(fragA4.made.tip) && fragA4.after, JSON.stringify(fragA4));
  check("match warning: none when every game matched", !(await pg.$("#matchWarn")));
  const mw = await pg.evaluate(() => {
    const g = rows[0].game, kept = rows.map(r => r.event);
    rows.forEach(r => { if (r.game === g) delete r.event; });
    const t = matchText(), n = rows.filter(r => r.game === g).length;
    rows.forEach((r, i) => { r.event = kept[i]; });
    return { g, t, n };
  });
  const conflict = await pg.evaluate(() => [statusConflict({ status: "Out", status_file: "Out per EvanMiya 11/17", status_dk: "Questionable" }),
    statusConflict({ status: "Out", status_file: "Out per EvanMiya 11/17", status_dk: "O" }), statusConflict({ status: "Out", status_file: "Out per EvanMiya 11/17" })]);
  check("status: outs file against DraftKings shows both where they disagree, nothing where they agree",
        /Out per EvanMiya 11\/17 \/ DK: Q</.test(conflict[0]) && conflict[1] === "" && /DK: no tag/.test(conflict[2]), JSON.stringify(conflict));
  check("match warning: a red line naming the unmatched game and its players", mw.t.includes('class="bad"') && mw.t.includes(mw.n + " players unmatched") && mw.t.includes(mw.g), mw.t);

  // a player's L / X in the full list, which shows only with no team clicked
  const rowBtn = async (id, cls) => {
    await pg.evaluate(() => { view.panel = null; renderTiles(); });
    await pg.click(`#players .row[data-id="${id}"] .${cls}`);
  };
  const set = async (vals) => {
    for (const [id, v] of Object.entries(vals)) {
      if (typeof v === "boolean") await (v ? pg.check("#" + id) : pg.uncheck("#" + id));
      else await pg.fill("#" + id, String(v));
    }
  };
  // Draw & bank n lineups; returns the lineups this draw added to the bank and the status message
  const draw = async (n) => {
    const before = await pg.evaluate(() => BANK.lineups.length);
    await pg.fill("#bankN", String(n));
    await pg.evaluate(() => { document.getElementById("buildStatus").textContent = ""; });
    await pg.click("#bankDraw");
    await pg.waitForFunction(() => /^Banked|bad/.test(document.getElementById("buildStatus").textContent) || document.querySelector("#buildStatus .bad"), null, { timeout: 300000 });
    const L = await pg.evaluate(b => BANK.lineups.slice(b), before);
    return { L, msg: await pg.textContent("#buildStatus") };
  };
  const emptyBank = () => pg.evaluate(() => { BANK = { lineups: [], tags: [], tagRules: {} }; CUT = null; PF = {}; bankSaveState(); renderBank(); });
  const base = { levW: 0, minSal: 48500, maxTeam: 5, stackN: 0, stackBoth: false, maxOwn: "", lowN: 0, lowPct: 10 };
  const rulesOf = v => ({ minSal: v.minSal, maxTeam: v.maxTeam, stackN: v.stackN, stackBoth: v.stackBoth, maxOwn: v.maxOwn === "" ? null : +v.maxOwn, lowN: v.lowN, lowPct: v.lowPct });

  // the page reads top to bottom: the draw's settings, then the cut and the pick's (Max exposure, Min unique)
  const order = await pg.evaluate(() => ["levW", "maxOwn", "ruleList", "bankDraw", "entriesFile", "cutRun", "maxExpo", "minUnique", "pfRun", "pfExport", "bpTable"]
    .map(id => document.getElementById(id)).every((el, i, a) => i === 0 || (a[i - 1].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)));
  check("layout: draw settings, then the cut, then the pick's Max exposure and Min unique, then review", order);
  check("layout: the old one-contest flow is gone", await pg.evaluate(() => ["simPick", "build", "export", "saveEntries", "bankBuilt", "contest", "nCand", "nLineups", "bpBuild", "bpUse", "bpSave"].every(id => !document.getElementById(id))));

  // Draw & bank under each setting: every lineup drawn is legal and within it, and tagged with it
  for (const [name, extra, tag] of [["defaults", {}, "no rules"], ["game stack 3, both teams", { stackN: 3, stackBoth: true }, "3-stack + bring-back"],
                                    ["max total own 150%", { maxOwn: 150 }, "own ≤ 150%"], ["2 players under 10% owned", { lowN: 2 }, "2 under 10%"],
                                    ["all three", { stackN: 3, stackBoth: true, maxOwn: 150, lowN: 2 }, "3-stack + bring-back + own ≤ 150% + 2 under 10%"]]) {
    const v = Object.assign({}, base, extra);
    await set(v);
    check("tag line shows the next draw's idea, " + name, (await pg.textContent("#tagNow")) === "Banking as: " + tag, await pg.textContent("#tagNow"));
    const { L, msg } = await draw(20);
    audit("Draw & bank, " + name, L, rulesOf(v));
    if (L.length < 15) check("Draw & bank, " + name + ": drew 15+ new", false, msg);
    check("Draw & bank, " + name + ": tagged with its idea", new RegExp('tagged "' + tag.replace(/[+]/g, "\\+") + '"').test(msg), msg);
  }
  // the idea name (2026-11-23): typed before drawing, the draw banks under it (grouped), the rules' tag kept underneath;
  // the tag line says what it banks as; Clear players empties template 5's set
  await pg.fill("#ideaName", "My idea");
  const tagShown = await pg.textContent("#tagNow");
  const { L: Lidea, msg: mIdea } = await draw(5);
  const idg = await pg.evaluate(() => { const tags = Object.keys(BANK.groups || {}).filter(t => BANK.groups[t] === "My idea");
    const o = Array.from($("rtList").options).slice(0, 3); o.forEach(x => { x.selected = true; }); rtChips(); const before = $("rtList").selectedOptions.length;
    $("rtClear").click(); return { tags: tags.length, kept: state.idea, before, after: $("rtList").selectedOptions.length, chips: $("rtChips").children.length }; });
  check("idea name: the draw banks under it (grouped, its rules' tag underneath), the tag line and status say so, kept for the slate; Clear players empties the set",
        tagShown === "Banking as: My idea" && Lidea.length > 0 && idg.tags >= 1 && /as \u201cMy idea\u201d/.test(mIdea) && idg.kept === "My idea" && idg.before === 3 && idg.after === 0 && idg.chips === 0,
        JSON.stringify([tagShown, mIdea.slice(0, 80), idg]));
  await pg.fill("#ideaName", ""); await pg.evaluate(() => { state.idea = ""; save(); });
  // the bank check before Re-sim & cut: the bank's and the field's projection and ownership, ideas well under the field flagged
  const bc = await pg.evaluate(() => {
    renderBank(); const t = document.getElementById("bankCheck").textContent, F = fieldOf();
    const pts = ids => ids.reduce((u, id) => u + proj(byId(id)), 0), want = BANK.lineups.reduce((u, l) => u + pts(l.ids), 0) / BANK.lineups.length;
    const fp = F.field.reduce((u, l) => u + pts(l), 0) / F.field.length;
    return { t, want: Math.round(want), fp: Math.round(fp), tagged: BANK.tagRules[Object.keys(BANK.tagRules)[0]].nightS };
  });
  check("bank check: the bank's and the field's average projection and ownership, before Re-sim & cut; the idea's bank noise saved",
        new RegExp("^Bank check: bank " + bc.want + " pts, \\d+% own; field " + bc.fp + " pts, \\d+% own: the bank projects \\d+ (below|above) the field").test(bc.t) && bc.tagged === 0.35, JSON.stringify(bc));
  // ownership position: the simulated field's own-sum quartiles and the bank's percentile in it, computed independently
  const op = await pg.evaluate(() => {
    const F = fieldOf(), ow = ids => ids.reduce((u, id) => u + (F.own[id] || 0), 0), v = F.field.map(ow).sort((a, b) => a - b);
    const q = p => Math.round(v[Math.min(v.length - 1, Math.floor(p * v.length))]), m = BANK.lineups.reduce((u, l) => u + ow(l.ids), 0) / BANK.lineups.length;
    const pc = Math.round(100 * v.filter(x => x < m).length / v.length), t = document.getElementById("bankCheck").textContent;
    return { t, want: "field own sum " + [q(0.1), q(0.25), q(0.5), q(0.75)].join(" / ") + "% (10th / 25th / median / 75th); bank at the field's " + pc, pc };
  });
  check("bank check: ownership position, the field's own-sum 10th / 25th / median / 75th and the bank's percentile in it", op.t.includes("Ownership position: " + op.want), JSON.stringify(op));
  // the sim-night draw: a drawn lineup is the solver's best for one simulated night (nightPoints, the sim's distribution)
  const nightCheck = await pg.evaluate(async () => {
    const out = [];
    for (const seed of [5, 6, 7]) {
      const cx = ctx(), o = Object.assign(drawRules(), { conds: [], projSigma: null });     // plain (Projection noise 0): the draw's night alone
      cx.random = DKSim.seeded(seed);
      const night = DKSim.nightPoints(cx, fieldDoc.z, o.nightS);
      const best = (await DKSim.solve(cx, Object.assign({}, o, { n: 1, minUnique: 1, noCaps: true, night }))).lineups[0];
      cx.random = DKSim.seeded(seed);
      const drawn = (await DKSim.poolDraw(cx, o, 1)).lineups[0];
      const score = L => L.ids.reduce((t, id) => t + night[id], 0);
      out.push({ same: best.ids.slice().sort().join() === drawn.ids.slice().sort().join(), night: score(drawn),
                 proj: drawn.ids.reduce((t, id) => t + proj(byId(id)), 0), varied: Object.keys(night).some(id => Math.abs(night[id] - proj(byId(id))) > 1) });
    }
    return out;
  });
  check("sim-night draw: each lineup is the best one for its simulated night", nightCheck.every(x => x.same && x.varied), JSON.stringify(nightCheck));
  // Bank noise: the bank's nights pulled toward the projection (0.35 by default) project higher than at full noise; the
  // nights a player gets scale with it; the setting is saved with each idea
  const bn = await pg.evaluate(async () => {
    const run = async s => { const cx = ctx(); cx.random = DKSim.seeded(11); const o = Object.assign(drawRules(), { conds: [], nightS: s });
      const L = (await DKSim.poolDraw(cx, o, 40)).lineups; return L.reduce((t, l) => t + l.ids.reduce((u, id) => u + proj(byId(id)), 0), 0) / L.length; };
    const cx = ctx(), r = rows.find(x => x.status !== "Out" && proj(x) > 15);
    cx.random = DKSim.seeded(3); const a = DKSim.nightPoints(cx, fieldDoc.z, 1)[r.id];
    cx.random = DKSim.seeded(3); const b = DKSim.nightPoints(cx, fieldDoc.z, 0.35)[r.id];
    return { def: drawRules().nightS, full: await run(1), shrunk: await run(0.35), scaled: Math.abs((b - proj(r)) - 0.35 * (a - proj(r))) < 1e-9 || a === 0 };
  });
  check("bank noise: 0.35 by default; a bank drawn at 0.35 projects above one at 1; each night's deviation scales by it",
        bn.def === 0.35 && bn.shrunk > bn.full && bn.scaled, JSON.stringify(bn));
  const ownOf = L => L.reduce((t, l) => t + l.ids.reduce((u, id) => u + (OWN[id] || 0), 0), 0) / L.length;
  await set(Object.assign({}, base, { levW: 0.5 }));
  check("tag line carries the Leverage weight", /leverage 0\.5/.test(await pg.textContent("#tagNow")), await pg.textContent("#tagNow"));
  const { L: Llev } = await draw(15);
  await set(base);
  const { L: L0, msg: m0 } = await draw(15);
  // the saturation light: new / repeats / near-copies, coloured by fresh = (new - near-copies) / asked
  const sat = await pg.evaluate(() => ({ el: (document.querySelector("#buildStatus .sat") || {}).className, text: (document.querySelector("#buildStatus .sat") || {}).textContent,
    rules: [saturation(100, 90, 5, false), saturation(100, 70, 5, false), saturation(100, 60, 20, false), saturation(100, 90, 0, true)].map(x => x.level),
    near: (() => { const L = BANK.lineups[0], copy = { ids: L.ids.slice(0, 7).concat(["x"]), slots: [] }, same = { ids: L.ids.slice(), slots: [] }; return [nearCopies([copy]), nearCopies([same])]; })() }));
  const satM = /Banked (\d+) new · (\d+) repeats · (\d+) near-copies \(7 of 8 shared with a banked lineup\)/.exec(m0);
  const satFr = satM ? Math.max(0, +satM[1] - +satM[3]) / 15 : -1, wantLvl = L0.length < 15 ? "red" : satFr >= 0.75 ? "green" : satFr >= 0.5 ? "amber" : "red";
  check("saturation light: new · repeats · near-copies after each Draw & bank, coloured by the fresh share (green 75%+, amber 50-75, red under 50 or tapped out)",
        !!satM && sat.el === "sat sat-" + wantLvl && new RegExp("^" + Math.round(100 * satFr) + "% fresh").test(sat.text) && JSON.stringify(sat.rules) === JSON.stringify(["green", "amber", "red", "red"]) &&
        JSON.stringify(sat.near) === JSON.stringify([1, 0]), JSON.stringify([m0, sat, wantLvl]));
  // Draw the 9 (a 2 x 2 sweep here for speed): one batch per leverage x under combination, each tagged "<idea> L.. U..",
  // grouped under the idea, its saved rules carrying its own levW / lowN; the panel put back; the status says what happened
  // batch item 2 (2026-11-28): the sweep defaults to 0 / 0 (Draw the 1) and Projection noise k 0.5 jitters each draw's
  // projections by the salary tier's measured miss (the study's sizes when bank_noise.json isn't there)
  const pn = await pg.evaluate(async () => {
    const def = { lev: $("sweepLev").value, low: $("sweepLow").value, label: $("bankDraw9").textContent, k: $("projK").value };
    const dr = drawRules(), cheap = rows.find(r => r.salary < 5000), star = rows.find(r => r.salary >= 7000);
    const t = (bankNoise && bankNoise.tiers) || BANK_NOISE_DEF;
    const sg = { cheap: dr.projSigma(cheap), star: dr.projSigma(star), wantCheap: 0.5 * t.lt5[0] / t.lt5[1], wantStar: 0.5 * t["7p"][0] / t["7p"][1] };
    $("projK").value = "0"; const off = drawRules().projSigma == null; $("projK").value = "0.5";
    const cx = ctx(), res = await DKSim.pool(cx, Object.assign({}, dr, { conds: [] }), 5);
    return { def, sg, off, n: res.lineups.length };
  });
  check("bank: the sweep defaults to 0 / 0 (Draw the 1); Projection noise k 0.5 gives each salary tier sigma = k x miss / mean (wider for cheap players); k 0 is plain; a jittered draw banks lineups",
        pn.def.lev === "0" && pn.def.low === "0" && pn.def.label === "Draw the 1" && pn.def.k === "0.5" && Math.abs(pn.sg.cheap - pn.sg.wantCheap) < 1e-12 &&
        Math.abs(pn.sg.star - pn.sg.wantStar) < 1e-12 && pn.sg.cheap > pn.sg.star && pn.off && pn.n === 5, JSON.stringify(pn));
  const sw = await pg.evaluate(async () => {
    const n0 = BANK.lineups.length, keepN = $("bankN").value; $("bankN").value = "10"; $("sweepLev").value = "0, 0.1"; $("sweepLow").value = "0, 1";
    $("sweepLev").dispatchEvent(new Event("change")); $("levW").value = "0.05"; $("lowN").value = "0";
    $("levW").value = 0; const idea = tagNow(); $("levW").value = "0.05";
    const label = $("bankDraw9").textContent;
    await drawSweep();
    const tags = ["L0 U0", "L0 U1", "L0.1 U0", "L0.1 U1"].map(x => idea + " " + x), have = tags.filter(t => BANK.tagRules[t]);
    const out = { label, idea, have: have.length, grouped: have.every(t => BANK.groups[t] === idea), rules: have.map(t => [BANK.tagRules[t].levW, BANK.tagRules[t].lowN]),
      restored: $("levW").value === "0.05" && $("lowN").value === "0", grew: BANK.lineups.length > n0, msg: $("buildStatus").textContent,
      remembered: JSON.parse(localStorage.getItem("dkcbb:sweep2") || "{}").lev === "0, 0.1" };
    $("bankN").value = keepN; $("sweepLev").value = "0"; $("sweepLow").value = "0"; $("sweepLev").dispatchEvent(new Event("change")); $("levW").value = "0";
    return out;
  });
  check("Draw the 9: one batch per leverage x under (here 2 x 2), each tagged '<idea> L.. U..' and grouped under the idea, its rules recording its own levW / lowN; the panel put back; remembered sweep; the status line",
        sw.label === "Draw the 4" && sw.have === 4 && sw.grouped && JSON.stringify(sw.rules) === JSON.stringify([[0, 0], [0, 1], [0.1, 0], [0.1, 1]]) && sw.restored && sw.grew && sw.remembered &&
        /^Draw the 4: \d+ new, \d+ repeats as .+/.test(sw.msg) && /4 batches banked under/.test(sw.msg), JSON.stringify(sw));
  // template-5 spread (2026-11-21): "3 of these 6" with each of the 6 in at least 10% of the draw, topped up like Min%;
  // off leaves no floors; Draw the 9 applies it per batch and records it in each tag's rules; Quick sim's draw honours it
  const spr = await pg.evaluate(async () => {
    const R0 = state.rules, F0 = JSON.stringify(state.floor || {}), keepN = $("bankN").value, out = {};
    const pool = rows.filter(r => usable(r) && proj(r) >= DKSim.MIN_PROJ).sort((a, b) => proj(b) - proj(a));
    const six = pool.slice(0, 3).concat(pool.slice(25, 28)).map(r => r.id);
    const rule = { type: "min", ids: six, n: 3, label: "at least 3 of " + six.map(id => shortName(byId(id).name)).join(", ") };
    state.rules = [rule]; renderRules();
    const shares = L => six.map(id => L.filter(x => x.ids.indexOf(id) >= 0).length / L.length);
    out.field = !!document.querySelector("#ruleList .rule .spreadIn") && document.querySelector("#ruleList .rule .spreadIn").value === "10";
    rule.spread = 0; let r0 = await drawBank(ctx(), drawRules(), 50); out.off = shares(r0.lineups).map(x => +x.toFixed(2)); out.offTxt = r0.spreadTxt || "";
    delete rule.spread; const dr = drawRules(); out.map = dr.spread;
    let r1 = await drawBank(ctx(), dr, 50); out.on = shares(r1.lineups).map(x => +x.toFixed(2)); out.n1 = r1.lineups.length; out.txt = r1.spreadTxt || "";
    out.all3 = r1.lineups.every(L => six.filter(id => L.ids.indexOf(id) >= 0).length >= 3);
    // a rule's field changes its spread; off: no floors, none written to the Min% boxes
    const inp = document.querySelector("#ruleList .rule .spreadIn"); inp.value = "20"; inp.dispatchEvent(new Event("change", { bubbles: true }));
    out.edited = rule.spread === 20 && Object.values(drawRules().spread).every(v => v === 20);
    rule.spread = 10; rule.off = true; out.offMap = Object.keys(drawRules().spread).length; out.floorSame = JSON.stringify(state.floor || {}) === F0; delete rule.off;
    // Draw the 9 (2 x 1 here): each batch's own lineups hold the floor; each tag's rules record the spread
    $("bankN").value = "20"; $("sweepLev").value = "0, 0.1"; $("sweepLow").value = "0"; $("levW").value = "0"; $("lowN").value = "0";
    const idea = tagNow(); await drawSweep();
    out.batches = ["L0 U0", "L0.1 U0"].map(x => { const t = idea + " " + x, L = BANK.lineups.filter((_, i) => BANK.tags[i][0] === t);
      return { n: L.length, min: L.length ? Math.min.apply(null, shares(L)) : 0, rec: !!(BANK.tagRules[t] && BANK.tagRules[t].spread && BANK.tagRules[t].spread[six[5]] === 10) }; });
    out.msg9 = $("buildStatus").textContent;
    $("bankN").value = keepN; $("sweepLev").value = "0"; $("sweepLow").value = "0"; $("sweepLev").dispatchEvent(new Event("change"));
    // Quick sim: its 10x draw honours the floors (5 kept: 50 drawn), and its note names the spread
    $("quickN").value = "5"; await quickSim(); const q = QSIM;
    out.quick = q ? { drawn: q.drawn, note: /spread 6 players \u226510%/.test($("quickBox").textContent), txt: q.spreadTxt } : null;
    $("quickN").value = "20"; QSIM = null; renderQuick();
    state.rules = R0; renderRules();
    return out;
  });
  check("spread: a 3-of-6 rule with each of the 6 in at least 10% of a 50-lineup draw (topped up), every lineup still 3 of 6; the rule's field defaults to 10 and edits its spread; a status line",
        spr.field && spr.n1 >= 45 && spr.on.every(x => x >= 0.1) && spr.all3 && spr.edited && /^spread: 6 players \u226510%, /.test(spr.txt) && spr.offTxt === "", JSON.stringify(spr));
  check("spread: the rule off leaves no floors (nothing written to Min%)", spr.offMap === 0 && spr.floorSame, JSON.stringify([spr.offMap, spr.floorSame]));
  check("spread: Draw the 9 applies it per batch (each batch's six at 10%+) and records it in each tag's rules; the status names it",
        spr.batches.every(b => b.n >= 10 && b.min >= 0.1 && b.rec) && /Spread, each batch: 6 players \u226510%/.test(spr.msg9), JSON.stringify([spr.batches, spr.msg9]));
  check("spread: Quick sim's 10x draw honours it and its note names it", !!spr.quick && spr.quick.drawn >= 45 && spr.quick.note && /^spread: 6 players/.test(spr.quick.txt), JSON.stringify(spr.quick));
  // template 5, at least N from these players: +set on a player row adds a chip; the rule saves as {type: "min", ids, n}
  // and every lineup drawn under it holds N of them
  const top3 = await pg.evaluate(() => rows.filter(r => r.status !== "Out" && !r.deepOut).sort((a, b) => proj(b) - proj(a)).slice(0, 3).map(r => r.id));
  await pg.evaluate(() => { $("rtType").value = "if"; $("rtFrom").value = "opp"; Array.from($("rtList").options).forEach(o => { o.selected = false; }); rtChips(); showEditor(); });
  for (const id of top3) await pg.click(`#players .row[data-id="${id}"] .setadd`, { timeout: 15000 });
  const t5 = await pg.evaluate(() => ({ type: $("rtType").value, chips: Array.from($("rtList").selectedOptions).map(o => o.value), shown: !document.querySelector("#ruleEditor .rt-list").hidden }));
  await pg.fill("#rtN", "2");
  const nR = await pg.evaluate(() => state.rules.length);
  await pg.click("#rtSave");
  const t5r = await pg.evaluate(n => state.rules[n], nR);
  const { L: L5 } = await draw(12);
  check("rule template 5: +set adds each player as a chip (switching the editor to template 5); Add rule saves at least N of them; every lineup drawn holds N",
        t5.type === "min" && t5.shown && JSON.stringify(t5.chips.slice().sort()) === JSON.stringify(top3.slice().sort()) && t5r && t5r.type === "min" && t5r.n === 2 &&
        JSON.stringify(t5r.ids.slice().sort()) === JSON.stringify(top3.slice().sort()) && /^at least 2 of /.test(t5r.label) && L5.length > 0 && L5.every(L => L.ids.filter(id => top3.includes(id)).length >= 2),
        JSON.stringify([t5, t5r, L5.length]));
  await pg.evaluate(n => { state.rules.splice(n, 1); save(); renderRules(); Array.from($("rtList").options).forEach(o => { o.selected = false; }); rtChips(); $("rtType").value = "if"; showEditor(); }, nR);
  check("Leverage weight: lineups drawn with it hold less projected ownership", Llev.length >= 10 && ownOf(Llev) < ownOf(L0),
        "with weight " + ownOf(Llev).toFixed(0) + "%, without " + ownOf(L0).toFixed(0) + "%");

  // Max exposure and Min unique don't touch the draw
  await set(base); await pg.fill("#maxExpo", "5"); await pg.fill("#minUnique", "8");
  const { L: Lx, msg: mx } = await draw(15);
  check("Max exposure: 60% by default (the operator, 2026-11-20)", await pg.evaluate(() => document.getElementById("maxExpo").defaultValue === "60"));
  check("Max exposure and Min unique don't limit the draw", Lx.length >= 12, mx);
  await pg.fill("#maxExpo", "60"); await pg.fill("#minUnique", "3");

  // locks and excludes: in the draw, and in the tag
  const ids = Object.keys(P).filter(id => P[id].status !== "Out").sort((a, c) => P[c].fp_dk / P[c].salary - P[a].fp_dk / P[a].salary);
  const lockId = ids[3], exclId = ids[0];
  await set(base);
  await rowBtn(lockId, "lock");
  await rowBtn(exclId, "excl");
  const { L: Ll, msg: ml } = await draw(15);
  audit("Draw & bank, a lock and an exclude", Ll, Object.assign(rulesOf(base), { lock: lockId, excl: exclId }));
  check("a lock and an exclude are in the tag", /lock .* \+ no /.test(ml), ml);
  await pg.click("#clearLx");

  // the projection gate's DraftKings-average blend is out (2026-11-25): even a gate file with an open band leaves Proj ours
  gate = { nights: 9, bands: [{ lo: 6000, hi: 99999, open: true, w: 0.6 }, { lo: 0, hi: 5999, open: false, w: 1 }] };
  await pg.click("#reload");
  await pg.waitForFunction(() => /Proj is ours/.test(document.getElementById("statusInfo").textContent));
  const pick = Object.keys(P).find(id => P[id].salary >= 6000 && P[id].dk_avg > 0 && P[id].status !== "Out");
  const cheap = Object.keys(P).find(id => P[id].salary < 6000 && P[id].dk_avg > 0 && P[id].status !== "Out");
  const shown = await pg.evaluate(([a, c]) => [proj(rows.find(r => r.id === a)), proj(rows.find(r => r.id === c))], [pick, cheap]);
  check("no DraftKings-average blend even where a gate band is open: Proj is ours", Math.abs(shown[0] - P[pick].fp_dk) < 1e-9, JSON.stringify(shown));
  check("and in a closed band too", Math.abs(shown[1] - P[cheap].fp_dk) < 1e-9);
  // the Questionable discount: a Q player at his (gated) projection x the measured factor; everyone else as before
  gate = { nights: 9, bands: [{ lo: 6000, hi: 99999, open: true, w: 0.6 }, { lo: 0, hi: 5999, open: false, w: 1 }],
           questionable: { factor: 0.2, n: 10, actual: 30, projected: 150 } };
  await pg.click("#reload");
  await pg.waitForFunction(() => /Questionable players are projected at x0\.20/.test(document.getElementById("statusInfo").textContent));
  const qid = Object.keys(P).find(id => P[id].status === "Questionable" && P[id].fp_dk > 0);
  const qs = await pg.evaluate(([q, a]) => [proj(rows.find(r => r.id === q)), proj(rows.find(r => r.id === a))], [qid, pick]);
  const qBase = P[qid].fp_dk;
  check("questionable: projected at his projection x the factor", Math.abs(qs[0] - 0.2 * qBase) < 1e-9, JSON.stringify([qs[0], qBase]));
  check("questionable: others unchanged", P[pick].status === "Questionable" || Math.abs(qs[1] - shown[0]) < 1e-9);
  // 2026-11-23: the projection keeps a Q player whole (factor 1), the field fades him (field_factor); the note says so
  gate = { nights: 9, bands: [{ lo: 6000, hi: 99999, open: true, w: 0.6 }, { lo: 0, hi: 5999, open: false, w: 1 }],
           questionable: { factor: 1.0, field_factor: 0.333, n: 10, actual: 30, projected: 150 } };
  await pg.click("#reload");
  await pg.waitForFunction(() => /Questionable players keep their full projection.*fades them at x0\.33/.test(document.getElementById("statusInfo").textContent));
  const qw = await pg.evaluate(q => proj(rows.find(r => r.id === q)), qid);
  check("questionable kept whole: his full projection, the Q tag only; the field's fade noted", Math.abs(qw - qBase) < 1e-9, JSON.stringify([qw, qBase]));

  // --- team tiles and rules -----------------------------------------------------------------------------
  const TEAMS = JSON.parse(fs.readFileSync(path.join(FIX, "dk_cbb_teams.json"))).slates[String(slate.draft_group_id)];
  gate = null;
  await pg.click("#reload");
  await pg.waitForFunction(() => /Proj is ours/.test(document.getElementById("statusInfo").textContent));
  const openTeam = async team => {
    if (!(await pg.$(`#teamPanel .tile[data-team="${team}"]`))) await pg.click(`#teamBar button[data-team="${team}"]`);
    await pg.waitForSelector(`#teamPanel .tile[data-team="${team}"]`);
  };
  // the game view (2026-11-23) keeps only Min 1 / 2 / 3 and Stack on the tile; the other shortcuts' rules (exclude,
  // pivot, bring-back, platoon, quadrant) stay in tileRules and are tested through it
  const tileAct = (team, act, k) => pg.evaluate(([tm, a, kk]) => addRules(tileRules(a, teamsOf().teams.find(t => t.team === tm), kk)), [team, act, k]);
  check("team bar: one button per team, slate line shown", (await pg.$$eval("#teamBar button", t => t.length)) === TEAMS.teams.length &&
        /games · \d+ spreads? of 15\+/.test(await pg.textContent("#slateLine")), await pg.textContent("#slateLine"));
  const chipsG = await pg.evaluate(() => {
    const gs = [...document.querySelectorAll("#teamBar .gchip")].map(c => ({ game: c.dataset.game, teams: [...c.querySelectorAll("button")].map(b => b.dataset.team), cls: [...c.querySelectorAll("button")].map(b => b.className.replace(/ tipped$/, "")) }));     // a started game's chips also carry "tipped" (greyed, #8)
    const T = teamsOf(), ou = g => { const r = rows.find(x => x.game === g && x.ou); return r ? +r.ou : -1; }, key = gs.map(g => [ou(g.game), tipOf(g.game) || "~"]);
    return { gs, key, ordered: key.every((x, i) => i === 0 || key[i - 1][0] > x[0] || (key[i - 1][0] === x[0] && key[i - 1][1] <= x[1])), sameGame: gs.every(g => g.teams.every(t => gameOf(t) === g.game) && g.teams.join("@") === g.game || g.teams.length === 1),
             colours: gs.every(g => g.teams.every((t, i) => g.cls[i] === T.teams.find(x => x.team === t).verdict)) };
  });
  check("team bar: chips grouped by game (away | home in one chip), ordered by o/u (highest first, a tie by the earlier tip), each team keeping its colour", chipsG.gs.length > 1 && chipsG.ordered && chipsG.sameGame && chipsG.colours, JSON.stringify(chipsG));
  await openTeam(TEAMS.teams[0].team);
  const panel = await pg.evaluate(() => [...document.querySelectorAll("#teamPanel .tile")].map(t => t.dataset.team));
  const opp0 = TEAMS.teams.find(t => t.team !== TEAMS.teams[0].team && TEAMS.teams[0].game === t.game);
  const card = await pg.evaluate(() => {
    const T = teamsOf(), t = T.teams[0], mates = rows.filter(r => r.team === t.team && r.status !== "Out" && r.min > 0);
    const keep = t.card, sit = mates[0];
    t.card = { games: 5, rule: "card-1", deep: [mates[mates.length - 1].id],
               lines: [{ kind: "swingy", text: mates[1].name + " is swingy: 10 to 30 minutes over 5 games", dk_id: mates[1].id, tag: "swingy 10\u201330" },
                       { kind: "deep", text: "Deep bench, out of the pool by default: someone (1 a game)", dk_id: null, tag: null }],
               mins: { [mates[2].id]: { season: 24.4, last3: 30.2, played: 4, of: 5 }, [mates[1].id]: { season: 20, last3: 18, played: 2, of: 5 } },
               absorb: [{ name: sit.name, dk_id: sit.id, sat: 1, games: 5, rows: [{ name: mates[1].name, dk_id: mates[1].id, with: 20, without: 30, n_with: 4, n_without: 1 }] }] };
    // the write-up (2026-11-23: replaced the rotation table and its tags): prose with bold, its table, Use / Drop chips (the X action)
    const keepWu = wuDoc;
    wuDoc = { slates: { [String(slate.draft_group_id)]: { [t.team]: { games: 5, paras: [["Bottom line.", "Core: " + mates[0].name + ". Fade: **" + mates[1].name + "**."], ["", "A player line."]],
      table: [{ id: mates[0].id, name: mates[0].name, starts: 5, gp: 5, season_mpg: 31.6, last3: 32, proj_min: 32.9, dk_pg: 30.6, dk_pm: 0.97, hits: 3, ceil: 1, floor: 0, obpr: 3.59, obpr_rank: 1, form: "in line", pool_out: false },
              { id: mates[1].id, name: mates[1].name, starts: 4, gp: 5, season_mpg: 15.6, last3: 15.3, proj_min: 14.4, dk_pg: 14.4, dk_pm: 0.92, hits: 0, ceil: 0, floor: 2, obpr: 1.85, obpr_rank: 5, form: null, pool_out: true }] } } } };
    renderTeamPanel();
    const el = () => document.querySelector('#teamPanel details.card[data-card="' + t.team + '"]');
    const a = el().textContent, html = el().innerHTML, rot = el().querySelectorAll("table.rot").length;
    const wrows = [...el().querySelectorAll(".wu .wt tr[data-id]")].map(tr => tr.dataset.id);
    const poolTag = !!el().querySelector('.wu .wt tr[data-id="' + mates[1].id + '"] .tag');
    const chip = () => el().querySelector('.wuchip[data-id="' + mates[1].id + '"]');
    const c0 = chip().textContent; chip().click();
    const dropped = !!state.excl[mates[1].id], c1 = chip().textContent; chip().click();
    const used = !state.excl[mates[1].id];
    state.outs[sit.id] = 1; applyOuts(); renderTeamPanel();
    const b = el().textContent, firstOut = el().querySelector("summary").nextElementSibling, tbl = !!el().querySelector("table:not(.rot)");
    delete state.outs[sit.id]; t.card = keep; wuDoc = null; renderTeamPanel();
    const none = el().textContent; wuDoc = keepWu; applyOuts(); renderTeamPanel();
    return { a, html, rot, wrows, poolTag, c0, c1, dropped, used, none, first: firstOut && firstOut.textContent, tbl };
  });
  check("team card: the write-up replaces the rotation table: its prose (bold kept), its numbers table, a pool tag, no rotation table or tag lines; an Out player's with / without table first",
        /Team card · 5 games/.test(card.a) && /<b>Bottom line\.<\/b>/.test(card.html) && /Fade: <b>/.test(card.html) && card.rot === 0 && card.wrows.length === 2 && card.poolTag &&
        !/swingy/.test(card.a) && card.tbl && /is out tonight; when he sat before \(1 of 5 games\)/.test(card.first || "") && /No write-up for this team yet/.test(card.none), JSON.stringify(card));
  // the default pool follows the write-up's pool rule (2026-11-23): out / in per player, the deep bench in with a 5x, one tap flips it.
  // The write-up cap (2026-12-03): the pool rule's 8-20 minute band stays in at Max% 8 (PREVIOUS: out); under 3 games stays out.
  const dpool = await pg.evaluate(async () => {
    const t = teamsOf().teams[0], mates = rows.filter(r => r.team === t.team && r.status !== "Out" && r.min > 0).sort((a, b) => b.min - a.min);
    const hi = mates[0], mid = mates[1], lo = mates[mates.length - 1], dId = ((t.card && t.card.deep) || [])[0], keepWu = wuDoc, keepDeep = Object.assign({}, state.deepIn);
    const keepCap = Object.assign({}, state.cap);
    state.deepIn = {}; delete state.cap[hi.id];
    const pool = { [hi.id]: { pool: "out", why: "no 5x game in his last 5 and projected under 20 minutes", deep: false },
                   [mid.id]: { pool: "out", why: "under 3 games: projected under 8 minutes", deep: false },
                   [lo.id]: { pool: "in", why: "the pool rule doesn't fire", deep: false } };
    if (dId) pool[dId] = { pool: "in", why: "deep bench, but a 5x game in his last 5", deep: true };
    wuDoc = { slates: { [String(slate.draft_group_id)]: { [t.team]: { paras: [], table: [{ id: mid.id, name: mid.name, starts: 5, gp: 5, hits: 0, ceil: 0, floor: 0, pool_out: true }], pool } } } };
    applyOuts(); renderTeamPanel(); renderPlayers();
    const out = { midOut: mid.deepOut, loIn: !lo.deepOut, deepIn: dId ? !byId(dId).deepOut : true, usable: !usable(mid) && usable(lo) };
    // the capped one: in the pool, Max% 8 everywhere (capOf, the sim's state, the row's flag and placeholder)
    const rowEl = () => document.querySelector(`#players .row[data-id="${hi.id}"]`);
    out.cap = { in: usable(hi) && !hi.deepOut && hi.wuCap, capOf: capOf(hi.id), sim: ctx().state.cap[hi.id], all: capsAll()[hi.id],
                tag: !!rowEl() && /write-up: capped 8%/.test(rowEl().textContent), ph: rowEl() && rowEl().querySelector("input.cap").placeholder };
    // the bank's draw keeps him to 8%: a 50-lineup draw has him in at most 4
    const res = await drawBank(ctx(), drawRules(), 50, { noBank: true });
    out.cap.drawN = res.lineups.length; out.cap.drawHas = res.lineups.filter(l => l.ids.includes(hi.id)).length;
    // a hand Max% wins; clearing it brings the 8 back
    state.cap[hi.id] = 30; out.cap.hand = capOf(hi.id) === 30; delete state.cap[hi.id]; out.cap.back = capOf(hi.id) === 8;
    // under PUNT_MIN minutes the pool rule still leaves him out
    const m0 = hi.min; hi.min = PUNT_MIN - 1; applyOuts(); out.cap.under8 = hi.deepOut && !hi.wuCap && capOf(hi.id) == null; hi.min = m0; applyOuts();
    const chip = () => document.querySelector('.wuchip[data-id="' + mid.id + '"]');
    out.chip0 = chip() && chip().textContent; chip().click();
    out.flipped = !byId(mid.id).deepOut && !!state.deepIn[mid.id] && /^Drop /.test(chip().textContent);
    // the news exception: a teammate Out and his projection above his season average lets a pool-out player in
    state.deepIn = {}; const avg = mid.min_avg; mid.min_avg = 0; state.outs[lo.id] = 1; applyOuts();
    out.news = !byId(mid.id).deepOut; delete state.outs[lo.id]; mid.min_avg = avg;
    // no write-ups file: the old rule (punts and the deep bench out), no write-up caps
    wuDoc = null; applyOuts(); out.fallback = byId(lo.id).deepOut === ((lo.min || 0) < PUNT_MIN || !!deepIds()[lo.id]) && !Object.keys(WU_CAPS).length;
    wuDoc = keepWu; state.deepIn = keepDeep; state.cap = keepCap; applyOuts(); renderTeamPanel(); renderPlayers();
    return out;
  });
  check("default pool: the write-up's verdicts (out / in, the deep bench in with a 5x), the chip shows the real state and one tap flips it, the news exception, the old rule without the file",
        dpool.midOut && dpool.loIn && dpool.deepIn && dpool.usable && /^Use /.test(dpool.chip0 || "") && dpool.flipped && dpool.news && dpool.fallback, JSON.stringify(dpool));
  check("write-up cap: the pool rule's 8-20 band stays in at Max% 8 (the row's flag and placeholder, the sim's caps, the bank draw within 8%), a hand Max% wins, under 8 minutes still out",
        dpool.cap.in && dpool.cap.capOf === 8 && +dpool.cap.sim === 8 && +dpool.cap.all === 8 && dpool.cap.tag && dpool.cap.ph === "8" &&
        dpool.cap.drawN > 0 && dpool.cap.drawHas <= Math.floor(0.08 * dpool.cap.drawN + 1e-9) && dpool.cap.hand && dpool.cap.back && dpool.cap.under8, JSON.stringify(dpool.cap));
  check("team card: the write-up's Drop / Use chips are the X action (state.excl) and stay reachable",
        /^Drop /.test(card.c0) && card.dropped && /^Use /.test(card.c1) && card.used, JSON.stringify([card.c0, card.c1, card.dropped, card.used]));
  const an = await pg.evaluate(() => {
    const t = teamsOf().teams[0], keep = analyst;
    analyst = [{ id: "a1", author: "BuriedTreys", at: new Date().toISOString(), url: "https://x.com/BuriedTreys/status/1", text: "Game writeup text",
                 teams: t.game.split("@"), games: [t.game], players: [], writeup: true, kind: "analyst" },
               { id: "a2", author: "BuriedTreys", at: new Date(Date.now() - 864e5).toISOString(), url: "https://x.com/BuriedTreys/status/2", text: "A team note",
                 teams: [t.team], games: [], players: [], writeup: false, kind: "analyst" }];
    renderTeamPanel();
    const tile = document.querySelector('#teamPanel .tile[data-team="' + t.team + '"]'), card = document.querySelector('#teamPanel details.card[data-card="' + t.team + '"]');
    const chip = tile.querySelector('a[href="https://x.com/BuriedTreys/status/1"]'), first = [...card.querySelectorAll(".cl")].find(x => /writeup/.test(x.textContent));
    const out = { chip: chip && chip.textContent, first: first && first.textContent, notes: /Analyst notes/.test(card.textContent) && /A team note/.test(card.textContent),
                  noNews: !rows.some(r => newsOf(r.id) && newsOf(r.id).kind === "analyst") };
    analyst = keep; renderTeamPanel();
    return out;
  });
  check("analyst: a writeup of tonight's game is a chip on the tile, linked, and in the card with the analysts' posts at the bottom; the week's notes in their own section; never a player's news tag",
        an.chip === null && /writeup: Game writeup text/.test(an.first || "") && an.notes && an.noNews, JSON.stringify(an));    // 2026-11-23: no chip on the tile (Min / Stack only)
  check("game view: the clicked team's tile only (a toggle for the other)", JSON.stringify(panel) === JSON.stringify([TEAMS.teams[0].team]), JSON.stringify(panel));
  const gv = await pg.evaluate(() => {
    const ids = [...document.querySelectorAll("#teamPanel .plist .row")].map(r => r.dataset.id), teams = new Set(ids.map(id => byId(id).team));
    const t = teamsOf().teams.find(x => x.team === view.panel), grp = {};
    const ckm = checksMap();     // 2026-11-24: boxes met, then projection (was salary)
    ids.map(id => byId(id)).filter(r => r.status !== "Out").forEach(r => { (grp[r.team] = grp[r.team] || []).push(ckm[r.id].hit * 1000 + proj(r)); });
    const order = ids.map(id => byId(id).team).filter((x, i, a) => i === 0 || a[i - 1] !== x);
    return { teams: [...teams].sort(), want: [t.team, oppOf(t.team)].sort(), sorted: Object.values(grp).every(v => v.every((x, i) => i === 0 || v[i - 1] >= x)), split: order.length === 2,
             tabs: [...document.querySelectorAll("#teamPanel .ptab")].map(b => b.dataset.team).sort(), lists: document.querySelectorAll("#teamPanel .plist").length,
             pressed: [...document.querySelectorAll("#teamBar button[aria-pressed=true]")].map(b => b.dataset.team).sort(), head: !!document.querySelector("#teamPanel .gamehead"),
             heads: [...document.querySelectorAll("#teamPanel .plist .head span[data-sort]")].length,
             blank: !scanNow() && [...document.querySelectorAll("#teamPanel .scanblk")].length === 1 && [...document.querySelectorAll("#teamPanel .scanblk")].every(b => /–/.test(b.textContent) && b.querySelector("a.scanlink")) };
  });
  check("game view: the header, a toggle for the two teams and one team's card with its Scan block (– and a Scan the slate link before a scan); each team's players in its own list, by boxes met then projection by default; both chips pressed",
        gv.head && gv.blank && gv.lists === 1 && gv.split && JSON.stringify(gv.tabs) === JSON.stringify(gv.want) && JSON.stringify(gv.teams) === JSON.stringify(gv.want) && gv.sorted && gv.heads >= 13 && JSON.stringify(gv.pressed) === JSON.stringify(gv.want), JSON.stringify(gv));
  const gvMin = await pg.evaluate(() => {      // 2026-11-30: the game view shows Min (the main list's source hover) in place of MPG
    const vis = el => el && getComputedStyle(el).display !== "none";
    const row = document.querySelector("#teamPanel .plist .row"), head = document.querySelector("#teamPanel .plist .head");
    const m = row && row.querySelector(".col-min"), g = row && row.querySelector(".col-mpg"), p = row && row.querySelector("input.proj");
    const r = row && byId(row.dataset.id);
    return { minShown: vis(m), mpgHidden: !vis(g), headMin: vis(head.querySelector(".col-min")), headMpg: !vis(head.querySelector(".col-mpg")),
             sameTip: !!m && !!r && m.title === minTip(r) && /Ours/.test(m.title), projTip: !!p && !!r && p.parentNode.title === projTip(r) };
  });
  check("game view: Min with the main list's hover (ours / sources / MPG / last 5) in place of MPG; Proj carries the same hover",
        gvMin.minShown && gvMin.mpgHidden && gvMin.headMin && gvMin.headMpg && gvMin.sameTip && gvMin.projTip, JSON.stringify(gvMin));
  const gs2 = await pg.evaluate(() => {
    const t = view.panel, o = oppOf(t);
    document.querySelector('#teamBar button[data-team="' + o + '"]').click();
    const a = [...document.querySelectorAll("#teamPanel .tile")].map(x => x.dataset.team);
    document.querySelector('#teamPanel .plist .head [data-sort="proj"]').click();
    const grp = {}; [...document.querySelectorAll("#teamPanel .plist .row")].map(r => byId(r.dataset.id)).filter(r => r.status !== "Out").forEach(r => { (grp[r.team] = grp[r.team] || []).push(proj(r)); });
    const p = Object.values(grp), mainSort = view.sort;
    view.psort = null; view.pdir = null;
    document.querySelector('#teamBar button[data-team="' + t + '"]').click();
    return { a, want: [o], sortedProj: p.length === 2 && p.every(v => v.every((x, i) => i === 0 || v[i - 1] >= x)), mainKept: mainSort === "value", back: view.panel === t };
  });
  check("game view: the other team's chip opens the game on that team; a header click sorts each team's list on its own (the main list's sort untouched)",
        JSON.stringify(gs2.a) === JSON.stringify(gs2.want) && gs2.sortedProj && gs2.mainKept && gs2.back, JSON.stringify(gs2));
  const pv = await pg.evaluate(() => [...document.querySelectorAll("#teamPanel .plist .row")].map(r => { const x = rows.find(y => y.id === r.dataset.id); return value(x); }));
  check("team panel: only players at 2x value or better", pv.length > 0 && pv.every(v => v >= 2), JSON.stringify(pv));
  check("team panel: the full player list hides while a team is open", await pg.$eval("#playersSec", x => x.hidden));
  const nShown = pv.length;
  await pg.click("#teamPanel .showall");
  const nAll = await pg.$$eval("#teamPanel .plist .row", r => r.length);
  check("team panel: Show all shows every player", nAll > nShown, nShown + " -> " + nAll);
  await pg.click("#teamPanel .showall");
  check("colour: Value and Own in a green gradient", (await pg.$$eval("#teamPanel .row .val[style], #teamPanel .row .own[style]", x => x.length)) > 0);
  check("layout: slate details folded away, the old contest list gone", !(await pg.$eval("#slateInfo", d => d.open)) && !(await pg.$("#contests")));
  check("news: collapsed by default", !(await pg.$eval("#newsBox", d => d.open)));
  const clearRules = () => pg.evaluate(() => { state.rules = []; state.lock = {}; state.excl = {}; save(); renderRules(); renderPlayers(); });
  const rulesNow = () => pg.evaluate(() => state.rules.slice());
  const drawAudit = async (name) => {
    await set(base);
    const { L, msg } = await draw(12);
    const R = await rulesNow();
    const bad = [];
    L.forEach((l, i) => R.forEach(r => { if (!obeys(r, l.ids)) bad.push(`#${i + 1} breaks "${r.label}"`); }));
    check(`rules, ${name}: ${L.length} lineups drawn obey every rule`, L.length > 0 && !bad.length, bad.slice(0, 3).join("; ") || msg);
    return L;
  };
  const tile = TEAMS.teams.find(t => t.top && t.top.length >= 3 && t.verdict !== "FADE");
  const tsel = `.tile[data-team="${tile.team}"]`;

  // the tile buttons
  for (const act of ["min1", "min2", "min3", "stack", "excl"]) {
    await clearRules();
    await openTeam(tile.team); if (act === "excl") await tileAct(tile.team, act); else await pg.click(`${tsel} button[data-act="${act}"]`);
    const R = await rulesNow();
    check(`tile button ${act} writes its rule${R.length > 1 ? "s" : ""}`, R.length === (act === "stack" ? 2 : 1), JSON.stringify(R.map(r => r.label)));
    await drawAudit("tile " + act);
  }
  check("rules stay in the box after a draw", (await rulesNow()).length === 1);
  check("rules list shows the pass counts after a draw", (await pg.$$eval(".rule .pc", x => x.length)) === 1);
  // the #1 player's shortcuts, and editing one after
  await clearRules();
  await tileAct(tile.team, "pivot"); await tileAct(tile.team, "bring");
  let R = await rulesNow();
  check("tile shortcuts: pivot and bring-back", R.length === 2 && R[0].type === "ifnot" && R[1].type === "if" && R[0].ids[0] === tile.top[0].id &&
        JSON.stringify(R[0].set) === JSON.stringify([tile.top[1].id, tile.top[2].id]), JSON.stringify(R.map(r => r.label)));
  await pg.click('.rule[data-i="1"] button[data-act="edit"]');
  await pg.fill("#rtN", "2"); await pg.click("#rtSave");
  R = await rulesNow();
  check("rules: a shortcut can be edited after", R.length === 2 && R[1].n === 2 && /then 2\+ from/.test(R[1].label), JSON.stringify(R.map(r => r.label)));
  await drawAudit("pivot and bring-back (edited)");

  // the four templates through the editor, each with its condition forced on and forced off
  const addRule = async (type, f) => {
    await pg.selectOption("#rtType", type);
    await f();
    await pg.click("#rtSave");
  };
  const p1 = tile.top[0].id, p2 = tile.top[1].id;
  const t2 = TEAMS.teams.find(t => t.team !== tile.team && t.team !== tile.opp && t.top && t.top.length >= 3);
  // 1. if P then 2+ from his opponent
  await clearRules();
  await addRule("if", async () => { await pg.selectOption("#rtP", p1); await pg.fill("#rtN", "2"); await pg.selectOption("#rtFrom", "opp"); });
  await rowBtn(p1, "lock");
  let L2 = await drawAudit("template 1, condition met (he's locked)");
  check("template 1: met in every lineup", L2.every(l => l.ids.includes(p1)));
  await rowBtn(p1, "excl");
  L2 = await drawAudit("template 1, condition not met (he's excluded)");
  check("template 1: not met, lineups free of it", L2.every(l => !l.ids.includes(p1)));
  // 2. if NOT P then 1+ of his team's #2/#3
  await clearRules();
  await addRule("ifnot", async () => { await pg.selectOption("#rtP", p1); await pg.dispatchEvent("#rtP", "change"); await pg.fill("#rtN", "1"); });
  R = await rulesNow();
  check("template 2: list starts as his team's #2 and #3", R[0] && R[0].set.length === 2 && R[0].set.every(id => P[id].team === P[p1].team && id !== p1), JSON.stringify(R));
  await rowBtn(p1, "excl");
  L2 = await drawAudit("template 2, condition met (he's excluded)");
  await rowBtn(p1, "lock");
  L2 = await drawAudit("template 2, condition not met (he's locked)");
  check("template 2: not met in every lineup", L2.every(l => l.ids.includes(p1)));
  // "These players" by search: type, Enter adds the first match; a chip click drops one; the rule holds the choice
  await clearRules();
  await pg.selectOption("#rtType", "ifnot");
  await pg.selectOption("#rtP", p1); await pg.dispatchEvent("#rtP", "change");
  check("search: the starting list shows as chips", await pg.$$eval("#rtChips button", b => b.length) === 2);
  const far = t2.top[0].id, farName = P[far].name;
  await pg.fill("#rtSearch", farName.split(" ").slice(-1)[0].slice(0, 5));
  check("search: matches listed as you type", await pg.$$eval("#rtMatches [data-add]", (b, id) => b.some(x => x.dataset.add === id), far));
  await pg.fill("#rtSearch", farName); await pg.press("#rtSearch", "Enter");
  check("search: Enter adds the first match as a chip", await pg.$$eval("#rtChips [data-drop]", (b, id) => b.some(x => x.dataset.drop === id), far));
  await pg.fill("#rtSearch", P[p1].team);
  check("search: a team code lists only that team", await pg.$$eval("#rtMatches [data-add]", (b, ids) => b.length > 0 && b.every(x => ids.includes(x.dataset.add)),
    Object.keys(P).filter(id => P[id].team === P[p1].team)));
  const before = await pg.$$eval("#rtChips button", b => b.length);
  await pg.click("#rtMatches [data-add]");
  check("search: clicking a match adds it and keeps the search open", await pg.$$eval("#rtChips button", b => b.length) === before + 1
    && await pg.inputValue("#rtSearch") === P[p1].team);
  const dropped = await pg.$eval("#rtChips [data-drop]", b => b.dataset.drop);
  await pg.click("#rtChips [data-drop]");
  await pg.click("#rtSave");
  R = await rulesNow();
  check("search: the rule holds the chips' players", R[0] && R[0].set.length === before && R[0].set.includes(far) && !R[0].set.includes(dropped), JSON.stringify(R));
  // a rule's on/off box: off stays listed (and saved), the draw and the tag skip it; on brings it back
  await addRule("never", async () => { await pg.selectOption("#rtP", p1); await pg.selectOption("#rtQ", p2); });
  const offLab = (await rulesNow())[0].label;
  await pg.uncheck('#ruleList .rule[data-i="0"] .ruleOn');
  const offNow = await pg.evaluate(() => ({ n: state.rules.length, off: !!state.rules[0].off, conds: drawRules().conds.map(r => r.label),
    tag: document.getElementById("tagNow").textContent, grey: document.querySelector('#ruleList .rule[data-i="0"]').classList.contains("off") }));
  check("rule toggle: off stays listed, greyed, saved off", offNow.n === 2 && offNow.off && offNow.grey);
  check("rule toggle: the draw and the tag skip an off rule", !offNow.conds.includes(offLab) && offNow.conds.length === 1 && !offNow.tag.includes(offLab));
  await pg.check('#ruleList .rule[data-i="0"] .ruleOn');
  check("rule toggle: on again, back in the draw", await pg.evaluate(l => drawRules().conds.some(r => r.label === l), offLab));
  // platoon pairs on the tiles: shown with their minutes correlation and games; one click adds Never together, marked
  // src "platoon" for grading, and the mark survives an edit that keeps the pair; heavy favorites carry the bench note
  const plat = TEAMS.teams.find(t => (t.platoon || []).length);
  await clearRules();
  await openTeam(plat.team);
  const pb = `.tile[data-team="${plat.team}"] button[data-act="platoon"]`;
  check("platoon: off the game view's tile (2026-11-23: Min 1 / 2 / 3 and Stack only)", await pg.$$eval(pb, b => b.length) === 0);
  await tileAct(plat.team, "platoon", 0);
  R = await rulesNow();
  const pp = plat.platoon[0];
  check("platoon: one click adds Never together, marked for grading", R.length === 1 && R[0].type === "never" && R[0].src === "platoon" &&
    R[0].ids.join() === [pp.starter.id, pp.bench.id].join() && /\(platoon\)$/.test(R[0].label), JSON.stringify(R));
  // the baseline block folds: closed by default, its rule count, how many are on and the lowest pass in the summary;
  // opened, it stays open as the rules re-render
  check("baseline: folded by default, counted in its summary", await pg.evaluate(() => {
    const d = document.getElementById("baseFold");
    return !!d && !d.open && /Baseline: every draw, not in the idea name · 1 rule, 1 on/.test(d.querySelector("summary").textContent); }));
  await pg.click("#baseFold > summary");
  await pg.click('#ruleList .rule[data-i="0"] button[data-act="edit"]');
  check("baseline: opened, it stays open through a re-render", await pg.evaluate(() => document.getElementById("baseFold").open));
  await pg.click("#rtSave");
  R = await rulesNow();
  check("platoon: an edit keeping the pair keeps the mark", R[0].src === "platoon" && (R[0].label.match(/\(platoon\)/g) || []).length === 1, JSON.stringify(R));
  // baseline: a platoon rule starts there; the draw obeys it, the idea name leaves it out; To ideas / To baseline move it
  const lab0 = R[0].label;
  const baseNow = () => pg.evaluate(l => ({ base: !!state.rules[0].base, inDraw: drawRules().conds.some(r => r.label === l),
    inTag: document.getElementById("tagNow").textContent.includes(l), block: /Baseline: every draw/.test(document.getElementById("ruleList").textContent) }), lab0);
  let B = await baseNow();
  check("baseline: a platoon rule starts in the baseline block, in the draw, out of the idea name", B.base && B.block && B.inDraw && !B.inTag, JSON.stringify(B));
  await pg.click('#ruleList .rule[data-i="0"] button[data-act="base"]');
  B = await baseNow();
  check("baseline: To ideas puts it in the idea name", !B.base && !B.block && B.inDraw && B.inTag, JSON.stringify(B));
  await pg.click('#ruleList .rule[data-i="0"] button[data-act="base"]');
  B = await baseNow();
  check("baseline: To baseline takes it back out", B.base && B.inDraw && !B.inTag, JSON.stringify(B));
  // the platoon log: each draw records what the rule blocked of its rule-free lineups, the projection gap, a sample
  await emptyBank(); await set(base);
  await draw(20);
  const plog = await pg.evaluate(() => { const L = BANK.ruleLog || []; bankLoadState(); return { L, back: JSON.stringify(BANK.ruleLog) === JSON.stringify(L) }; });
  const e0 = plog.L[0] || {};
  check("platoon log: one entry for the draw, with blocked of the rule-free lineups", plog.L.length === 1 && e0.of > 0 && e0.blocked >= 0 && e0.blocked <= e0.of &&
        JSON.stringify(e0.ids) === JSON.stringify([pp.starter.id, pp.bench.id]), JSON.stringify(plog.L));
  check("platoon log: the sample holds blocked lineups (both players), at most 20", e0.sample && e0.sample.length === Math.min(e0.blocked, 20) &&
        e0.sample.every(x => x.split(",").includes(pp.starter.id) && x.split(",").includes(pp.bench.id)) && (e0.blocked === 0 || e0.gap === null || Number.isFinite(e0.gap)));
  check("platoon log: kept with the bank across a reload", plog.back);
  await pg.evaluate(() => renderBank());
  await emptyBank();
  const noPlat = TEAMS.teams.find(t => t.platoon && !t.platoon.length);
  if (noPlat) {
    await openTeam(noPlat.team);
    check("tile: Min 1 / 2 / 3 and Stack only (no platoon line)", !/Platoon/.test(await pg.textContent(`.tile[data-team="${noPlat.team}"]`)) &&
      JSON.stringify(await pg.$$eval(`.tile[data-team="${noPlat.team}"] button`, b => b.map(x => x.dataset.act))) === JSON.stringify(["min1", "min2", "min3", "stack"]));
  }
  const heavy = TEAMS.teams.find(t => t.heavy_fav), notHeavy = TEAMS.teams.find(t => !t.heavy_fav);
  // 2026-11-23: the tile's BENCH flag went with the other tile flags (the write-up replaced them)
  await openTeam(heavy.team);
  check("platoon: no BENCH flag on the tile now (the tile flags are gone)", !/garbage time/.test(await pg.textContent(`.tile[data-team="${heavy.team}"]`)));
  await openTeam(notHeavy.team);
  // player Min% / Max%: set in the player table, listed in the Baseline block, held over each draw's own lineups
  await clearRules(); await emptyBank(); await set(base);
  const free = (await draw(20)).L, freq = {};
  free.forEach(l => l.ids.forEach(id => freq[id] = (freq[id] || 0) + 1));
  const hot = Object.keys(freq).sort((a, b) => freq[b] - freq[a])[0];
  const cold = Object.keys(P).filter(id => !freq[id] && P[id].status !== "Out" && P[id].fp_dk >= 12).sort((a, b) => P[b].fp_dk - P[a].fp_dk)[0];
  const setPct = async (id, cls, v) => {
    await pg.evaluate(() => { view.panel = null; renderTiles(); });
    await pg.fill(`#players .row[data-id="${id}"] input.${cls}`, String(v));
    await pg.dispatchEvent(`#players .row[data-id="${id}"] input.${cls}`, "change");
  };
  await setPct(cold, "floor", 25); await setPct(hot, "cap", 20);
  const xr = await pg.$$eval("#ruleList .xrule .lab", e => e.map(x => x.textContent));
  check("min/max: both show in the Baseline block", xr.some(t => t.includes(P[cold].name) && t.includes("at least 25%")) && xr.some(t => t.includes(P[hot].name) && t.includes("at most 20%")), JSON.stringify(xr));
  check("min/max: not in the idea name", !/25%|20%/.test(await pg.textContent("#tagNow")));
  await emptyBank();
  const mm = await draw(20), cnt = id => mm.L.filter(l => l.ids.includes(id)).length;
  check(`min/max: ${P[cold].name} (drawn 0 of 20 free) in at least 25% of the draw`, mm.L.length === 20 && cnt(cold) >= 5, cnt(cold) + " of " + mm.L.length + "; " + mm.msg);
  check(`min/max: ${P[hot].name} (drawn ${freq[hot]} of 20 free) in at most 20%`, cnt(hot) <= 4, cnt(hot) + " of " + mm.L.length + "; " + mm.msg);
  check("min/max: the status reports them", /Min\/Max %:/.test(mm.msg), mm.msg);
  check("min/max: recorded with the idea", await pg.evaluate(c => Object.values(BANK.tagRules).some(t => t.floor && t.floor[c] === 25), cold));
  await pg.click(`#ruleList .xrule[data-id="${cold}"] button[data-act="rmx"]`);
  check("min/max: Remove clears the player's box", await pg.inputValue(`#players .row[data-id="${cold}"] input.floor`) === "");
  await pg.evaluate(() => { state.floor = {}; state.cap = {}; save(); renderRules(); renderPlayers(); });
  await emptyBank();
  // the bank in the browser, packed: 12,000 lineups with long idea names save (they overflowed at ~4,400 unpacked) and
  // come back the same; a failed save says so on the page
  const rt = await pg.evaluate(async () => {
    const src = Object.keys(slate.players).filter(id => slate.players[id].status !== "Out").slice(0, 40), B = { lineups: [], tags: [], tagRules: {}, groups: { "t1": "Big idea" } };
    const long = k => "At least 3 from KU + If not Ethan Brown, then 1+ of Andrej Stojakovic / Quentin Coleman + idea " + k + " ".repeat(120);
    for (let i = 0; i < 12000; i++) {
      const ids = []; for (let j = 0; j < 8; j++) ids.push(src[(i * 7 + j * 5 + (i >> 3)) % src.length]);
      B.lineups.push({ ids: ids, slots: ids.slice().reverse() }); B.tags.push(i % 5 ? [long(i % 7)] : [long(1), long(2)]);
    }
    const wait = () => new Promise(r => setTimeout(r, 300));
    const keep = BANK; BANK = B; bankSaveState(); await wait();
    // since 2026-11-20 the bank is in IndexedDB, none of it in localStorage
    const ok = !bankSaveFailed && !!IDB && localStorage.getItem(bankKey()) === null, stored = await idbGet(bankKey()), size = JSON.stringify(stored || "").length;
    delete BIGMEM[bankKey()]; await bigInit([String(slate.draft_group_id)]); bankLoadState();
    const same = JSON.stringify(BANK.lineups) === JSON.stringify(B.lineups) && JSON.stringify(BANK.tags) === JSON.stringify(B.tags) && BANK.groups.t1 === "Big idea";
    const real = idbPut; idbPut = () => Promise.resolve(false);
    bankSaveState(); await wait(); renderBank();
    const warned = bankSaveFailed && /Not saved in this browser/.test(document.getElementById("bankBox").textContent);
    idbPut = real; BANK = keep; bankSaveState(true); await wait(); renderBank();     // a deliberate replace (smaller than the stored bank: the guard needs intent)
    return { ok, size, same, warned, after: !bankSaveFailed && !/Not saved in this browser/.test(document.getElementById("bankBox").textContent) };
  });
  check("bank storage: 12,000 lineups with long idea names save", rt.ok, JSON.stringify(rt));
  check("bank storage: they come back exactly", rt.same, JSON.stringify(rt));
  check("bank storage: a failed save warns on the page, and the warning clears once saved", rt.warned && rt.after, JSON.stringify(rt));
  // the move to IndexedDB (2026-11-20): a bank (and cut) left in localStorage by the old page moves over at load, is
  // deleted from localStorage only once IndexedDB has it, and comes back whole; the DK page's other keys stay under the
  // cap, a write past it skipped without throwing (another page's keys untouched)
  const mig = await pg.evaluate(async () => {
    const dg = String(slate.draft_group_id), bk = "dkcbb-bank:" + dg, ck = "dkcbb-cut:" + dg, held = BANK;
    if (!BANK.lineups.length) {         // a small bank of its own when the bank is empty here
      const src = Object.keys(slate.players).filter(id => slate.players[id].status !== "Out").slice(0, 16);
      BANK = { lineups: [0, 1, 2].map(k => ({ ids: src.slice(k, k + 8), slots: src.slice(k, k + 8) })), tags: [["mig a"], ["mig a", "mig b"], ["mig b"]], tagRules: {}, groups: {} };
    }
    const before = JSON.stringify(bankPack(BANK)), cutBefore = JSON.stringify(CUT);
    await idbDel(bk); await idbDel(ck); delete BIGMEM[bk]; delete BIGMEM[ck];
    localStorage.setItem(bk, before); if (CUT) localStorage.setItem(ck, cutBefore);
    const n0 = BANK.lineups.length; BANK = { lineups: [], tags: [], tagRules: {} };
    await bigInit([dg]);
    const lsGone = localStorage.getItem(bk) === null && localStorage.getItem(ck) === null, inIdb = JSON.stringify(await idbGet(bk)) === before;
    bankLoadState();
    const back = BANK.lineups.length === n0 && JSON.stringify(bankPack(BANK)) === before && JSON.stringify(CUT) === cutBefore;
    localStorage.setItem("brr:locks:test", "nba");
    let threw = false, r; try { r = store("dkcbb-entries:big", { x: "y".repeat(600000) }); } catch (e) { threw = true; }
    const capped = r === null && !threw && localStorage.getItem("dkcbb-entries:big") === null && localStorage.getItem("brr:locks:test") === "nba";
    localStorage.removeItem("brr:locks:test");
    let use = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.indexOf("dkcbb") === 0) use += 2 * (k.length + localStorage.getItem(k).length); }
    BANK = held; bankSaveState(); await new Promise(r => setTimeout(r, 200)); renderBank(); renderEntries();
    return { n0, lsGone, inIdb, back, capped, under: use < LS_CAP, use };
  });
  check("storage: a bank and cut in localStorage move to IndexedDB at load and come back whole (localStorage copy deleted only after); the DK page's localStorage stays under its cap, a write past it skipped, never thrown",
        mig.n0 > 0 && mig.lsGone && mig.inIdb && mig.back && mig.capped && mig.under, JSON.stringify(mig));
  // Max share in bank: over two draws no unlocked player passes the share of the whole bank; recorded with the idea
  await clearRules(); await emptyBank(); await set(base);
  const fr = (await draw(20)).L, fq = {};
  fr.forEach(l => l.ids.forEach(id => fq[id] = (fq[id] || 0) + 1));
  const hot2 = Object.keys(fq).sort((a, b) => fq[b] - fq[a])[0];
  await emptyBank();
  await pg.fill("#bankMax", "25");
  await draw(20); const second = await draw(20);
  const bankShare = await pg.evaluate(() => { const c = {}; BANK.lineups.forEach(L => L.ids.forEach(id => { if (!state.lock[id]) c[id] = (c[id] || 0) + 1; }));
    return { n: BANK.lineups.length, max: Math.max(...Object.values(c)), top: Object.keys(c).sort((a, b) => c[b] - c[a])[0] }; });
  check(`max share in bank: ${P[hot2].name} drawn ${fq[hot2]} of 20 freely; at 25% no one passes a quarter of the bank`,
        bankShare.n >= 30 && bankShare.max <= Math.floor(0.25 * bankShare.n + 1e-9) + 1, JSON.stringify(bankShare) + " " + second.msg);
  check("max share in bank: the status says who is at it", /Max share in bank 25%/.test(second.msg), second.msg);
  check("max share in bank: recorded with the idea", await pg.evaluate(() => Object.values(BANK.tagRules).some(t => t.bankMax === 25)));
  await pg.fill("#bankMax", "");
  await emptyBank();
  // 3. if 2+ from team then 1+ from its opponent
  await clearRules();
  await addRule("ifteam", async () => { await pg.selectOption("#rtTeam", t2.team); await pg.fill("#rtN", "2"); await pg.fill("#rtM", "1"); });
  await openTeam(t2.team); await pg.click(`.tile[data-team="${t2.team}"] button[data-act="min2"]`);
  L2 = await drawAudit("template 3, condition met (a Min 2 from the team)");
  await pg.evaluate(() => { state.rules.pop(); save(); renderRules(); });
  await tileAct(t2.team, "excl");
  L2 = await drawAudit("template 3, condition not met (the team excluded)");
  // 4. never P with Q
  await clearRules();
  await addRule("never", async () => { await pg.selectOption("#rtP", p1); await pg.selectOption("#rtQ", p2); });
  await rowBtn(p1, "lock");
  L2 = await drawAudit("template 4, one of them locked");
  check("template 4: never the other with him", L2.every(l => !l.ids.includes(p2)));
  await rowBtn(p2, "lock");
  const { L: Limp, msg: imp } = await draw(3);
  check("template 4: both locked is refused, not broken", Limp.length === 0 && /Only 0 of 3: .*(no lineup left fits the rules|a locked player)/.test(imp), imp);

  // the quadrant: scores on every tile, and each quadrant's button is a rule for the draw
  await openTeam(tile.team);
  // 2026-11-23: the tiles' headings and flags are gone (verdict, Quality / Leverage, reason, BEST BET / FRAGILE / BENCH); the actions stay
  check("tiles: no verdict heading, scores, reason or flags; the slate line without the quadrant note; the actions kept",
        (await pg.$$eval("#teamPanel .tile .scores, #teamPanel .tile .verdict, #teamPanel .tile .why, #teamPanel .tile .flags", x => x.length)) === 0 &&
        !/Quality and Leverage/.test(await pg.textContent("#slateLine")) && (await pg.$$eval("#teamPanel .tile button[data-act]", x => x.length)) >= 4);
  for (const q of ["FOCUS", "CHALK", "LEVERAGE"]) {
    const t = TEAMS.teams.find(x => x.verdict === q);
    if (!t) continue;
    await clearRules();
    await tileAct(t.team, "quad");
    const RQ = await rulesNow();
    const want = { FOCUS: r => r.length === 1 && r[0].type === "min" && r[0].n === 2 && r[0].share == null,
                   CHALK: r => r.length === 1 && r[0].type === "none" && JSON.stringify(r[0].ids) === JSON.stringify([t.top[0].id]),
                   LEVERAGE: r => r.length === 1 && r[0].type === "min" && r[0].n === 2 && r[0].share == null }[q];
    check(`quadrant ${q} button writes its draw rule`, want(RQ), JSON.stringify(RQ));
    await drawAudit("quadrant " + q);
    if (q === "CHALK") check("quadrant CHALK leaves Max% alone", await pg.evaluate(id => state.cap[id] == null, t.top[0].id));
  }
  const fadeRules = await pg.evaluate(t => QUAD.FADE.rules(t), TEAMS.teams[0]);
  check("quadrant FADE button excludes the team", fadeRules.length === 1 && fadeRules[0].type === "none");
  // rules saved before the change: "in X% of lineups" becomes its plain rule, "at most X%" goes
  const lev = TEAMS.teams.find(x => x.verdict === "LEVERAGE") || TEAMS.teams[0];
  await pg.evaluate(t => { state.rules = [{ type: "min", ids: teamIds(t), n: 2, share: 0.25, label: "2+ from " + t + " in 25% of lineups" },
                                          { type: "min", ids: teamIds(t), n: 1, maxShare: 0.5, label: t + " in at most 50% of lineups" }]; save(); }, lev.team);
  await pg.click("#reload");
  await pg.waitForFunction(() => /Proj is ours/.test(document.getElementById("statusInfo").textContent));
  R = await rulesNow();
  check("old share rules load as draw rules", R.length === 1 && R[0].share == null && R[0].n === 2 && R[0].label === "2+ from " + lev.team, JSON.stringify(R));
  check("team bar marks borderline quadrants", (await pg.$$eval("#teamBar button", v => v.filter(x => /\*$/.test(x.textContent)).length)) ===
        TEAMS.teams.filter(t => t.borderline).length);
  await clearRules();

  // --- the bank, the entries file, the cut, the portfolios, review and the DraftKings export. The entries file is
  // synthetic (made-up entry IDs, in DraftKings' layout), never a real one.
  await emptyBank();
  await set(base);
  const { msg: m1 } = await draw(60);
  await set(Object.assign({}, base, { stackN: 3, stackBoth: true }));
  const { msg: m2 } = await draw(60);
  await set(base);
  const again = await pg.evaluate(() => bankAdd(BANK.lineups.slice(0, 10), tagNow()));   // banked twice: kept once
  const bank = await pg.evaluate(() => BANK);
  const keys = bank.lineups.map(L => L.ids.slice().sort().join(","));
  check("bank: duplicates dropped", new Set(keys).size === keys.length && again === 0 && bank.lineups.length <= 120 && bank.lineups.length >= 100, [m1, m2].join(" | "));
  check("bank: each lineup tagged with the idea it was drawn under", bank.tags.length === bank.lineups.length && bank.tags.every(t => t.length >= 1) &&
        JSON.stringify(Object.keys(bank.tagRules).sort()) === JSON.stringify(["3-stack + bring-back", "no rules"]), JSON.stringify(Object.keys(bank.tagRules)));
  check("bank: the tag table shows each tag", (await pg.$$eval("#bankBox tr", r => r.length)) === 3);

  const ENTRY = "Entry ID,Contest Name,Contest ID,Entry Fee,G,G,G,F,F,F,UTIL,UTIL,,Instructions";
  const fake = [[9000000001, "CBB $6K Pull Up Jumper [$2K to 1st]", 197791872, "$15"], [9000000002, "CBB $500 High Five [Single Entry]", 197791877, "$5"]]
    .concat([3, 4, 5, 6, 7].map(i => [9000000000 + i, "CBB $1.25K And-One", 197791874, "$1"]))
    .concat([[9000000008, "Some Other Contest", 111, "$3"]]);
  const csv = [ENTRY].concat(fake.map((r, i) => r.concat(["", "", "", "", "", "", "", "", "", i === 0 ? "1. Locate the player you want to select" : ""]).join(","))).join("\r\n") + "\r\n";
  await pg.setInputFiles("#entriesFile", { name: "DKEntries_test.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await pg.waitForFunction(() => /entries loaded/.test(document.getElementById("cutStatus").textContent));
  const counts = await pg.evaluate(() => entriesN());
  check("entries file: fills each contest's entries", JSON.stringify(counts) === JSON.stringify({ "197791872": 1, "197791874": 5, "197791877": 1 }), JSON.stringify(counts));
  check("entries file: says which aren't on the slate", /8 entries loaded \(1 in contests not on this slate's list\)/.test(await pg.textContent("#cutStatus")), await pg.textContent("#cutStatus"));
  // contests the file names that the slate doesn't list: named in the entries box, rechecked from the mirror (Check now
  // takes the slate's new list at once, the bank untouched)
  const ul = await pg.evaluate(async () => {
    const note0 = (document.getElementById("unlisted") || {}).textContent || "", timer0 = !!contestTimer, n0 = BANK.lineups.length;
    const i = slate.contests.findIndex(c => String(c.id) === "197791874"), keep = slate.contests[i];
    slate.contests.splice(i, 1); renderEntries();
    const note1 = document.getElementById("unlisted").textContent;
    document.getElementById("contestCheck").click();
    for (let k = 0; k < 50 && !slate.contests.some(c => String(c.id) === "197791874"); k++) await new Promise(r => setTimeout(r, 100));
    const note2 = document.getElementById("unlisted").textContent;
    return { note0, timer0, note1, note2, back: slate.contests.some(c => String(c.id) === "197791874"), bank: BANK.lineups.length === n0, keepName: keep.name, ent: entriesN()["197791874"] };
  });
  check("entries file: contests not on the slate's list named in the entries box (with entries and id), rechecked from the mirror; Check now takes the new list, the bank untouched",
        /Some Other Contest \(1 entry, id 111\)/.test(ul.note0) && ul.timer0 && /And-One \(5 entries, id 197791874\)/.test(ul.note1) && ul.back && !/197791874/.test(ul.note2) && ul.bank && ul.ent === 5, JSON.stringify(ul));
  // Check now (2026-12-08, a fix): reads the lobby run's file (dk_cbb_latest.json, not the projection run's morning file),
  // cache-busted every time (a new ?t= and no-store), takes a contest that file newly lists, and the note says when the
  // lobby was last read (generated_at, local time) and when the next read is due; no "hourly" claim
  const gen2 = "2026-11-16T22:24:05Z";
  const lastLocal = t => new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const cn = await pg.evaluate(async want => {
    const seen = [], f0 = window.fetch;
    window.fetch = function (u, o) { if (/dk_cbb_latest|dk_cbb_morning/.test(u)) seen.push({ u: String(u), cache: o && o.cache }); return f0.apply(this, arguments); };
    LOBBY_AT = null; unlistedRefresh();
    const note0 = document.getElementById("unlisted").textContent;
    document.getElementById("contestCheck").click();
    for (let k = 0; k < 50 && !document.getElementById("unlisted").textContent.includes(want); k++) await new Promise(r => setTimeout(r, 100));
    window.fetch = f0;
    return { seen, note0, note1: document.getElementById("unlisted").textContent, morning: seen.some(x => /dk_cbb_morning/.test(x.u)) };
  }, "last read " + lastLocal(latestDoc.generated_at) + ";");
  // the lobby run reads a late contest: the next Check now takes it, and the note goes
  latestDoc = JSON.parse(JSON.stringify(latestDoc)); latestDoc.generated_at = gen2;
  latestDoc.slates[0].contests.push({ id: 111, name: "Some Other Contest", entry_fee: 3, size: 20, entries: 4, prizes: 54, max_per_user: 1, payouts: [[1, 3, 18]] });
  const n0 = latestUrls.length;
  const cn2 = await pg.evaluate(async gen => {
    const seen = [], f0 = window.fetch;
    window.fetch = function (u, o) { if (/dk_cbb_latest/.test(u)) seen.push({ u: String(u), cache: o && o.cache }); return f0.apply(this, arguments); };
    document.getElementById("contestCheck").click();
    for (let k = 0; k < 50 && !slate.contests.some(c => String(c.id) === "111"); k++) await new Promise(r => setTimeout(r, 100));
    window.fetch = f0;
    return { seen, gen: LOBBY_AT, listed: slate.contests.some(c => String(c.id) === "111"), note: !!document.getElementById("unlisted"), timer: !!contestTimer,
             row: !!document.querySelector('#entriesBox input[data-cid="111"]'), ent: entriesN()["111"] };
  }, gen2);
  const ts = cn.seen.concat(cn2.seen).map(x => new URL(x.u).searchParams.get("t"));
  check("Check now (CBB): reads dk_cbb_latest.json, a fresh ?t= and no-store on every click; the note shows the lobby's last read in local time and the next read, not 'hourly'",
        cn.seen.length === 1 && cn2.seen.length === 1 && !cn.morning && cn.seen.concat(cn2.seen).every(x => x.cache === "no-store") && ts.every(Boolean) && new Set(ts).size === ts.length &&
        latestUrls.length > n0 && /last read checking…/.test(cn.note0) && cn.note1.includes("Contest list last read " + lastLocal("2026-11-16T21:23:40Z") + ";") && /next read due /.test(cn.note1) &&
        /some minutes late/.test(cn.note1) && !/hourly until lock/.test(cn.note1) && /not hourly/.test(cn.note1), JSON.stringify({ cn, ts }));
  check("Check now (CBB): a contest the lobby run newly lists is taken at once, the unlisted note goes and the poll stops; its entries row fills from the file",
        cn2.listed && cn2.gen === gen2 && !cn2.note && !cn2.timer && cn2.row && cn2.ent === 1, JSON.stringify(cn2));
  // back to the fixture's list (the rest of the run fills the fixture's contests only)
  latestDoc = JSON.parse(JSON.stringify(latestDoc)); latestDoc.slates[0].contests = latestDoc.slates[0].contests.filter(c => String(c.id) !== "111");
  await pg.evaluate(() => { slate.contests = slate.contests.filter(c => String(c.id) !== "111"); renderEntries(); });
  await pg.waitForFunction(() => !!document.getElementById("unlisted") && !!contestTimer);

  await pg.fill("#cutKeep", "100"); await pg.fill("#cutPct", "25"); await pg.fill("#cutNights", "300");
  check("cut: by merit (floor 5) is the default, equal share an option", await pg.evaluate(() => $("cutMode").value === "merit" && [...$("cutMode").options].some(o => o.value === "equal")));
  await pg.selectOption("#cutMode", "equal");
  await pg.click("#cutRun");
  await pg.waitForFunction(() => /^Cut |failed/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  let cmsg = await pg.textContent("#cutStatus"), cut = await pg.evaluate(() => CUT);
  check("cut: rounds shrinking, no lineup twice", cut && new Set(cut.keep).size === cut.keep.length && cut.keep.length <= 102 &&
        cut.rounds.every((r, i) => i === 0 || r.survivors <= cut.rounds[i - 1].survivors), cmsg);
  const tagN = idx => { const o = {}; idx.forEach(k => { const t = bank.tags[k][0]; o[t] = (o[t] || 0) + 1; }); return o; };
  const allN = tagN(bank.lineups.map((L, k) => k)), keptN = tagN(cut.keep);
  const quota = t => Math.max(1, Math.round(allN[t] * Math.min(1, 100 / bank.lineups.length)));
  check("cut: each idea keeps its share of its own lineups (Keep / bank), no more", Object.keys(allN).every(t => (keptN[t] || 0) <= quota(t) && (keptN[t] || 0) >= Math.min(quota(t), 1)),
        JSON.stringify(Object.keys(allN).map(t => [t, allN[t], keptN[t] || 0, quota(t)])));
  const nearDup = cut.keep.some((a, i) => cut.keep.some((b2, j) => j > i && bank.tags[a][0] === bank.tags[b2][0] &&
    bank.lineups[a].ids.filter(id => bank.lineups[b2].ids.includes(id)).length >= 7));
  check("cut: no two kept lineups in an idea share 7+ players", !nearDup);
  // by merit (the default since C2): every lineup ranked together, each idea keeping at least min(its bank, max(5, 1%))
  await pg.selectOption("#cutMode", "merit");
  await pg.evaluate(() => { document.getElementById("cutStatus").textContent = ""; });
  await pg.click("#cutRun");
  await pg.waitForFunction(() => /^Cut |failed/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  const mmsg = await pg.textContent("#cutStatus");
  check("cut by merit: the status says by merit (floor 5) with the kept counts by idea, not each idea's share", /By merit \(floor 5\): kept by idea .+ \d+/.test(mmsg) && !/kept its share/.test(mmsg), mmsg);
  const mcut = await pg.evaluate(() => CUT), mN = tagN(mcut.keep), floor = t => Math.min(allN[t], Math.max(5, Math.ceil(0.01 * allN[t])));
  const sumFloor = Object.keys(allN).reduce((a, t) => a + floor(t), 0);
  check("cut by merit: kept down to Keep (or the ideas' floors), each idea at its floor or more, no lineup twice, settings say merit",
        mcut.settings.mode === "merit" && new Set(mcut.keep).size === mcut.keep.length && mcut.keep.length <= Math.max(100, sumFloor) &&
        Object.keys(allN).every(t => (mN[t] || 0) >= Math.min(floor(t), 1)) && cut.settings.mode === "equal",
        JSON.stringify([mcut.keep.length, sumFloor, Object.keys(allN).map(t => [t, allN[t], mN[t] || 0, floor(t)])]));
  cut = mcut;                                    // the page now holds the merit cut; what follows checks against it
  check("cut: ranked against each contest with entries", cut && JSON.stringify(cut.contests.slice().sort()) === JSON.stringify(["197791872", "197791874", "197791877"]), cmsg);
  const ths = await pg.$$eval("#bankBox th", t => t.map(x => x.textContent)), rth = await pg.$$eval("#cutRounds th", t => t.map(x => x.textContent));
  check("cut: the Bank step's table banked, kept and share (no rounds); the rounds in the Cut step's closed Round by round fold",
        ths.includes("Kept") && ths.includes("Share") && !ths.some(t => /^Round/.test(t)) && rth.filter(t => /^Round \d+$/.test(t)).length === mcut.rounds.length &&
        (await pg.$eval("#cutRounds", d => !d.open)), JSON.stringify([ths, rth]));
  // the idea scoreboard: one row per idea in the kept lineups, best sim ROI first
  const brd = await pg.evaluate(() => ({ rows: CUT.board.rows, shown: [...document.querySelectorAll("#ideaTable tr[data-idea]")].map(r => r.dataset.idea),
    groups: [...new Set(CUT.keep.flatMap(i => lineupGroups(i)))].sort(), every: Object.fromEntries([...new Set(CUT.keep.flatMap(i => lineupGroups(i)))].map(g => [g, CUT.keep.filter(i => lineupGroups(i).includes(g)).length])), board: !!document.getElementById("ideaBoard"), tables: document.querySelectorAll("#stepCut table.contests:not(#cutRounds table)").length }));
  check("idea scoreboard: a row per idea, each counting every kept lineup that idea drew (a shared lineup for each of its ideas)", brd.rows.length === brd.groups.length && JSON.stringify(brd.rows.map(r => r.idea).sort()) === JSON.stringify(brd.groups) &&
        brd.rows.every(r => r.kept === brd.every[r.idea]) && brd.rows.reduce((t, r) => t + r.kept, 0) >= cut.keep.length && brd.shown.length === brd.rows.length && !brd.board && brd.tables === 1, JSON.stringify([brd.rows.map(r => [r.idea, r.kept]), brd.board, brd.tables]));
  // the Cut step's one idea table: Banked / Kept / Share / Tier A / the board's numbers, best Sim ROI first, sortable;
  // tier A by idea adds up to tier A tonight; the one bank line; the entries file's summary
  const it = await pg.evaluate(() => {
    const cells = [...document.querySelectorAll("#ideaTable tr[data-idea]")].map(tr => [tr.dataset.idea, ...[...tr.cells].slice(1).map(c => c.textContent)]);
    const heads = [...document.querySelectorAll("#ideaTable th")].map(t => t.textContent.replace(/ \(i\)| [↓↑]/g, ""));
    const taSum = cells.reduce((t, c) => t + (+c[5] || 0), 0), T = topTenth();
    const keptOk = cells.every(c => +c[3] === CUT.keep.filter(i => lineupGroups(i).includes(c[0])).length) &&
      cells.every(c => c[2] === "–" || +c[2] === BANK.lineups.map((L, i) => i).filter(i => lineupGroups(i).length > 1 && lineupGroups(i).includes(c[0])).length);
    const roiOrder = cells.map(c => CUT.board.rows.find(r => r.idea === c[0])).filter(Boolean).every((r, i, a) => i === 0 || a[i - 1].roi >= r.roi);
    document.querySelector('#ideaTable th[data-ck="kept"]').click();
    const kd = [...document.querySelectorAll("#ideaTable tr[data-idea]")].map(tr => +tr.cells[3].textContent);
    cutSort = { k: "roi", dir: -1 }; renderCut();
    return { heads, taSum, T: T.n, keptOk, roiOrder, keptSorted: kd.every((x, i) => i === 0 || kd[i - 1] >= x), line: document.getElementById("cutBankLine").textContent,
             check: document.getElementById("bankCheck").textContent, far: BANKSTATS.far, pct: BANKSTATS.pct, fp: BANKSTATS.fp, bp: BANKSTATS.bp, kn: BANKSTATS.kn, kp: BANKSTATS.kp, kpct: BANKSTATS.kpct,
             tier: document.getElementById("tierA").textContent, sum: document.getElementById("entriesSum").textContent, info: !!document.querySelector('#ideaTable th[data-ck="idea"] span[title]') };
  });
  check("cut step: one idea table (Idea, Banked, Kept, Share, Top tenth, Sim ROI, Top 10%, Top 1%, Cash, Avg own, Cores), best Sim ROI first and sortable; the top tenth by idea sums to at least the top tenth; the bank line and the entries summary",
        JSON.stringify(it.heads) === JSON.stringify(["Idea", "Banked", "Shared", "Kept", "Share", "Top tenth", "Sim ROI", "Top 10%", "Top 1%", "Cash", "Avg own", "Cores"]) && it.taSum >= it.T && it.keptOk && it.roiOrder && it.keptSorted &&
        /^Whole bank [\d,]+ · \d+ pts (under|over) the field · own \d+% vs \d+% · field's \d+(st|nd|rd|th) pct.* \| Kept [\d,]+ · \d+ pts (under|over) the field · own \d+% vs \d+%/.test(it.line) &&
        it.far === (/far below the field/.test(it.line) && /far below the field/.test(it.check)) && it.far === (it.kn ? (it.kpct != null && it.kpct < 15) || it.fp - it.kp >= 5 : (it.pct != null && it.pct < 15) || it.fp - it.bp >= 5) && /^Top tenth by sim value: \d+ lineup/.test(it.tier) && /^8 entries · 4 contests$/.test(it.sum) && it.info, JSON.stringify(it));
  const ta = await pg.evaluate(() => { const T = topTenth(), v = CUT.board.values, el = document.getElementById("tierA");
    const best = T.ks.map(k => v[k]), rest = v.filter((x, k) => T.ks.indexOf(k) < 0);
    return { n: T.n, ideas: T.ideas, want: Math.min(CUT.keep.length, Math.max(10, Math.ceil(0.1 * CUT.keep.length))), nv: v.length, keep: CUT.keep.length,
             ordered: Math.min(...best) >= Math.max(...rest.concat([-1e9])), txt: el ? el.textContent : "" }; });
  check("the top tenth by sim value after the cut (2026-11-23: the tiers de-emphasized): max(10, 10%) of the kept, the best by value, its ideas and top idea's share shown, no red flag; each kept lineup's value saved",
        ta.n === ta.want && ta.ordered && ta.ideas >= 1 && ta.nv === ta.keep && new RegExp("^Top tenth by sim value: " + ta.n + " lineup").test(ta.txt) && !/Red flag/.test(ta.txt), JSON.stringify(ta));
  check("idea scoreboard: best ROI first; rates, ownership and cores in range", brd.rows.every((r, i) => i === 0 || brd.rows[i - 1].roi >= r.roi) &&
        brd.rows.every(r => Number.isFinite(r.roi) && r.top1 <= r.top10 + 1e-9 && r.top10 <= 1 && r.cash <= 1 && r.own > 0 && r.cores >= 1 && r.cores <= r.kept), JSON.stringify(brd.rows));
  // the cut survives a refresh (reloaded with the bank it was made on)
  const cutBack = await pg.evaluate(() => { const k = CUT.keep.slice(); bankLoadState(); return !!CUT && JSON.stringify(CUT.keep) === JSON.stringify(k); });
  check("cut: kept across a refresh while the bank is unchanged", cutBack);
  await pg.evaluate(() => { renderBank(); renderEntries(); });
  // players, bank against the cut: each one's share of the bank and of the kept, as computed from the bank here
  const shareOf = (idx, id) => idx.filter(k => bank.lineups[k].ids.includes(id)).length / idx.length;
  const srows = await pg.$$eval("#cutShares tr[data-id]", t => t.map(r => [r.dataset.id, ...Array.from(r.cells).slice(3).map(c => c.textContent)]));
  const allIdx = bank.lineups.map((L, k) => k);
  check("cut shares: a row per player in 3%+ of the bank or the kept", srows.length > 0 && srows.length === new Set(bank.lineups.flatMap(L => L.ids)).size -
    [...new Set(bank.lineups.flatMap(L => L.ids))].filter(id => Math.max(shareOf(allIdx, id), shareOf(cut.keep, id)) < 0.03).length, srows.length);
  check("cut shares: bank, kept and change match the lineups", srows.every(([id, b, k, d]) => b === Math.round(100 * shareOf(allIdx, id)) + "%" &&
    k === Math.round(100 * shareOf(cut.keep, id)) + "%" && +d === Math.round(100 * (shareOf(cut.keep, id) - shareOf(allIdx, id)))), JSON.stringify(srows.slice(0, 3)));
  check("cut shares: biggest risers first", srows.every((r, i) => i === 0 || +srows[i - 1][3] >= +r[3] - 1));

  await pg.fill("#nSims", "1000");
  await pg.fill("#maxUse", "1");          // the checks below are the one-contest-only rule; Max contests per lineup 3 is checked further down
  await pg.click("#pfRun");
  await pg.waitForFunction(() => /Portfolios from|failed/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  const pf = await pg.evaluate(() => PF);
  const pmsg = await pg.textContent("#cutStatus"), size = { "197791872": 1, "197791874": 5, "197791877": 1 };
  // the starting portfolios: each fills the set, and each one's first pick is the best single lineup by its own measure
  // (Max ROI: expected value; Max coverage: the top-1% coverage it adds alone, value breaking ties). Greedy picking
  // doesn't promise the best whole set by either measure, so the sets aren't compared on them.
  const objs = await pg.evaluate(() => {
    const c = slate.contests.find(x => String(x.id) === "197791874"), pool = finalIdx().map(i => BANK.lineups[i]), n = 5;
    const sim = DKSim.simulate(ctx(), pool, fieldOf().field, fieldDoc.z, c, n, 1000), out = {}, b0 = DKSim.builder(sim, c);
    const sc = pool.map((L, k) => b0.score(k));
    const best = f => sc.reduce((bi, x, k) => (f(x) > f(sc[bi]) ? k : bi), 0);
    ["roi", "balanced", "cover"].forEach(ob => { const r = DKSim.pick(ctx(), Object.assign(pickRules(n), { objective: ob }), pool, sim, c, n);
      out[ob] = { n: r.chosen.length, first: r.chosen[0] }; });
    return { out, roiBest: best(x => x.value), coverBest: best(x => x.top1 * 1e6 + x.value) };
  });
  check("start from: each start fills what the caps allow; first picks are the best lineup by value (Max ROI) and by coverage (Max coverage)",
        ["roi", "balanced", "cover"].every(o => objs.out[o].n >= 1 && objs.out[o].n <= 5) && objs.out.roi.first === objs.roiBest && objs.out.cover.first === objs.coverBest, JSON.stringify(objs));
  // fill proposal 1 (2026-11-28): "random" picks by each candidate's fixed key under the caps; the flagship and main
  // contests draw only from the kept pool's top half by sim value; the previous fill (opt.prev) still runs
  const rnd = await pg.evaluate(async () => {
    const c = slate.contests.find(x => String(x.id) === "197791874"), pool = finalIdx().map(i => BANK.lineups[i]), n = 5;
    const sim = DKSim.simulate(ctx(), pool, fieldOf().field, fieldDoc.z, c, n, 300), rk = pool.map((L, k) => (k * 7919) % 1000 / 1000);
    const r = DKSim.pick(ctx(), Object.assign(pickRules(n), { objective: "random", rand: rk }), pool, sim, c, n);
    const top = rk.indexOf(Math.max.apply(null, rk));
    const out = { n: r.chosen.length, first: r.chosen[0], top: top, half: null, prev: null };
    if (CUT && CUT.keep && CUT.board && CUT.board.values) {
      const tv = {}; CUT.keep.forEach((bi, k) => { tv[bi] = CUT.board.values[k] || 0; });
      const srt = finalIdx().slice().sort((a, b) => (tv[b] || 0) - (tv[a] || 0) || a - b), th = {}; srt.slice(0, Math.ceil(srt.length / 2)).forEach(bi => { th[bi] = 1; });
      const into = {}; await pickPortfolios(into);
      // the top half first: a contest's picks reach beyond it only once it holds no top-half lineup the caps still allow
      out.half = Object.keys(into).filter(cid => ["flagship", "main"].indexOf(profileOf(slate.contests.find(x => String(x.id) === cid))) >= 0)
        .every(cid => into[cid].length && th[into[cid][0]]);
      const pv = {}; const m = await pickPortfolios(pv, undefined, { prev: true }); out.prev = typeof m === "string" && Object.keys(pv).length > 0;
    }
    return out;
  });
  check("fill proposal 1: the random objective takes the highest key first under the caps; flagship/main fill from the top half; the previous fill still picks",
        rnd.n >= 1 && rnd.first === rnd.top && rnd.half !== false && rnd.prev !== false, JSON.stringify(rnd));
  // best first for the mains (2026-12-04, the operator): Main fill defaults to Best first; a main contest's first pick is the kept
  // lineup with the highest board value, its picks in board-value order; the flagships unchanged; Top-half random (previous) draws
  const bfm = await pg.evaluate(async () => {
    if (!(CUT && CUT.keep && CUT.board && CUT.board.values)) return { skip: true };
    // the High Five is a main from 2026-12-07; this check keeps its one-main fixture (the High Five set to Flagship by hand),
    // and the High Five as a second main is checked below
    const o0 = store(profKey()) || {}, hf0 = o0["197791877"]; o0["197791877"] = "flagship"; store(profKey(), o0);
    const tv = {}; CUT.keep.forEach((bi, k) => { tv[bi] = CUT.board.values[k] || 0; });
    const prof = cid => profileOf(slate.contests.find(x => String(x.id) === cid));
    const def = $("mainFill").value, a = {}; const ma = await pickPortfolios(a);
    $("mainFill").value = "random"; const b = {}; const mb = await pickPortfolios(b); $("mainFill").value = "best";
    const mains = Object.keys(a).filter(cid => prof(cid) === "main"), flags = Object.keys(a).filter(cid => prof(cid) === "flagship");
    // the best the mains can take: the flagships fill first (top-half random on the slate's nights seed, a fresh random
    // seed a slate) and a lineup goes in at most maxUses() contests, so a flagship holding the top lineup leaves the mains
    // the next one (2026-12-04: this check failed when the seed's flagship draw took it, 2 of 40 seeds on the fixture)
    const fUse = {}; flags.forEach(cid => a[cid].forEach(bi => { fUse[bi] = (fUse[bi] || 0) + 1; }));
    const best = Math.max.apply(null, Object.keys(tv).filter(bi => (fUse[bi] || 0) < maxUses()).map(bi => tv[bi]));
    // the same over 20 fixed seeds (the run's own seed is random): best first holds on every one, and the seeds where a
    // flagship took the top lineup are counted
    const seed0 = state.nightsSeed, sweep = { n: 0, ok: 0, flagTook: 0 }, top = Math.max.apply(null, Object.values(tv));
    for (let sd = 1; sd <= 20; sd++) {
      state.nightsSeed = sd; const x = {}; await pickPortfolios(x); const u = {};
      Object.keys(x).filter(cid => prof(cid) === "flagship").forEach(cid => x[cid].forEach(bi => { u[bi] = (u[bi] || 0) + 1; }));
      const bx = Math.max.apply(null, Object.keys(tv).filter(bi => (u[bi] || 0) < maxUses()).map(bi => tv[bi]));
      const mx = Object.keys(x).filter(cid => prof(cid) === "main");
      sweep.n++; if (mx.every(cid => !x[cid].length || tv[x[cid][0]] === bx)) sweep.ok++; if (bx < top) sweep.flagTook++;
    }
    state.nightsSeed = seed0;
    const o1 = store(profKey()) || {}; if (hf0 === undefined) delete o1["197791877"]; else o1["197791877"] = hf0; store(profKey(), o1);
    return { def, mains: mains.length, sweep, firstBest: mains.every(cid => tv[a[cid][0]] === best || a[cid].length === 0),
             // in board-value order within each pass: the strict pass, then each C4 relax step (dk.html, "a short set completes
             // itself"), which keeps what it had and adds lineups the tighter cap had blocked, so a relaxed slot can carry a higher
             // value than the strict pass's last pick (2026-12-07, pinned: DK_PAGE_SEED=29, And-One 6.93 6.54 5.21 3.88 | 4.32 with
             // "Max exposure relaxed to 70% to fill 1 slot"; the pin assumes the fixture's bank_noise.json, tests/dk_fixture, from
             // 18e28d7: with another bank_noise the seed draws another bank); the slot counts come from the contest's own fill message
             ordered: mains.every(cid => {
               const c = slate.contests.find(x => String(x.id) === cid), at = ma.indexOf(c.name + " [");
               const m = at < 0 ? null : ma.slice(at + c.name.length).match(/^ \[[^\]]*\]: \d+ of \d+(?: \(([^)]*)\))?/);
               const steps = m && m[1] ? [...m[1].matchAll(/to fill (\d+) slots?/g)].map(x => +x[1]) : [];
               const cuts = [a[cid].length - steps.reduce((t, x) => t + x, 0)]; steps.forEach(x => cuts.push(cuts[cuts.length - 1] + x));
               return !!m && cuts[0] >= 0 && a[cid].every((bi, k) => k === 0 || cuts.includes(k) || (tv[bi] || 0) <= (tv[a[cid][k - 1]] || 0) + 1e-9);
             }),
             passes: mains.map(cid => { const c = slate.contests.find(x => String(x.id) === cid), at = ma.indexOf(c.name + " [");
               return at < 0 ? null : (ma.slice(at + c.name.length).match(/^ \[[^\]]*\]: \d+ of \d+(?: \(([^)]*)\))?/) || [])[1] || ""; }),
             flagSame: flags.every(cid => JSON.stringify(a[cid]) === JSON.stringify(b[cid])), mainDiff: mains.some(cid => JSON.stringify(a[cid]) !== JSON.stringify(b[cid])),
             seq: mains.map(cid => a[cid].map(bi => Math.round(1000 * (tv[bi] || 0)) / 1000)), msgA: /best first by board value/.test(ma) && /\[Main \(best first\)\]/.test(ma), msgB: /\[Main \(top-half random\)\]/.test(mb), doc: buildDoc().pick.mainFill };
  });
  // the pinned case (DK_PAGE_SEED=29): the And-One fills 4 strictly then 1 under "Max exposure relaxed to 70%", the relaxed slot
  // above the strict pass's last pick, and the per-pass order above holds
  if (process.env.DK_PAGE_SEED === "29") check("mains best first, pinned DK_PAGE_SEED=29: a C4 relax slot above the strict pass's last pick, ordered within each pass",
        bfm.ordered && bfm.passes.some(x => /relaxed to 70% to fill 1 slot/.test(x)) && bfm.seq.some(q => q.some((v, k) => k > 0 && v > q[k - 1] + 1e-9)), JSON.stringify({ seq: bfm.seq, passes: bfm.passes }));
  check("mains best first: Main fill defaults to Best first; each main's first pick is the top board value the flagships left and its picks run in board-value order within each pass (the strict pass, then each C4 relax step); the flagships unchanged; Top-half random (previous) draws differently; the build records pick.mainFill best; over 20 fixed seeds too (" + (bfm.sweep ? bfm.sweep.flagTook : "?") + " where a flagship took the top lineup)",
        !bfm.skip && bfm.def === "best" && bfm.mains >= 1 && bfm.firstBest && bfm.sweep.n === 20 && bfm.sweep.ok === 20 && bfm.ordered && bfm.flagSame && bfm.mainDiff && bfm.msgA && bfm.msgB && bfm.doc === "best", JSON.stringify(bfm));
  // the High Five a main (2026-12-07): it fills best first beside the And-One, from the kept pool, after the flagship
  const hf = await pg.evaluate(async () => {
    const a = {}; const m = await pickPortfolios(a), keep = new Set(CUT && CUT.keep || []);
    return { prof: profileOf(slate.contests.find(x => String(x.id) === "197791877")), n: (a["197791877"] || []).length,
             kept: (a["197791877"] || []).every(bi => keep.has(bi)), msg: /High Five \[Single Entry\] \[Main \(best first\)\]/.test(m),
             order: Object.keys(a).indexOf("197791872") < Object.keys(a).indexOf("197791877") };
  });
  check("the High Five is a main (2026-12-07): it fills best first from the kept pool, after the flagship", hf.prof === "main" && hf.n >= 1 && hf.kept && hf.msg, JSON.stringify(hf));
  // flagship best first by its own payout (2026-12-07, PROVISIONAL): the PUJ's order is its own contest's simulated mean payout
  // (the board's per_contest), not the mains' blended board value; where the two rankings differ the PUJ's picks differ
  const fbo = await pg.evaluate(async () => {
    const P = "197791872", B = CUT.board, per = B.per_contest && B.per_contest[P];
    const rank = v => v.map((x, k) => k).sort((a, b) => v[b] - v[a] || a - b);
    const rp = per ? rank(per) : [], rb = rank(B.values), differ = JSON.stringify(rp.slice(0, 20)) !== JSON.stringify(rb.slice(0, 20));
    const seed0 = state.nightsSeed; state.nightsSeed = 7;
    const def = $("flagFill").value; $("flagFill").value = "best";       // the 12-07 fill (previous since 2026-12-09's PUJ split)
    const a = {}; await pickPortfolios(a);
    const save = B.per_contest[P]; B.per_contest[P] = B.values.slice(); const b = {}; await pickPortfolios(b);
    // a payout table that ranks the other way from the blended values: the PUJ's picks must differ from the blended ranking's
    B.per_contest[P] = B.values.map(x => -x); const d = {}; await pickPortfolios(d); B.per_contest[P] = save;
    $("flagFill").value = "random"; const c = {}; await pickPortfolios(c); $("flagFill").value = def;
    state.nightsSeed = seed0;
    const first = (a[P] || [])[0], k0 = CUT.keep.indexOf(first);
    return { def, has: !!per && per.length === CUT.keep.length, differ, nA: (a[P] || []).length,
             top: per ? per[k0] === Math.max.apply(null, per) : false, vsBlended: JSON.stringify(d[P]) !== JSON.stringify(b[P]), natSame: JSON.stringify(a[P]) === JSON.stringify(b[P]), vsRandom: JSON.stringify(a[P]) !== JSON.stringify(c[P]),
             mainsSame: Object.keys(a).filter(cid => profileOf(slate.contests.find(x => String(x.id) === cid)) === "main").every(cid => JSON.stringify(a[cid]) === JSON.stringify(b[cid])),
             doc: buildDoc().pick.flagFill, tierA: (renderCut(), ($("tierAn") || {}).textContent || "") };
  });
  check("flagship best first by its own payout (previous since 2026-12-09): Flagship fill defaults to the PUJ split; the board keeps each contest's own simulated payout; the PUJ's first pick is its own best, and its picks differ from the blended ranking's (the payout tables differ) and from top-half random; the build records pick.flagFill best",
        fbo.def === "andone" && fbo.has && fbo.differ && fbo.nA >= 1 && fbo.top && fbo.vsBlended && fbo.vsRandom && fbo.doc === "best", JSON.stringify(fbo));
  /* The PUJ split (2026-12-09, the owner's override of the fill freeze): each Pull Up Jumper of n entries takes round(0.6 x n) lineups
     drawn at random (seeded: the nights seed and its contest id) from tonight's largest And-One portfolio and the first n - that of its
     own best-first fill, under every cap; Best first, own payout (previous) restores the 12-07 fill; NBA has no split. */
  const pj = await pg.evaluate(async () => {
    const P = "197791872", AO = "197791874", HF = "197791877", inp = cid => document.querySelector('#entriesBox input[data-cid="' + cid + '"]');
    const keep = { [P]: inp(P).value, [AO]: inp(AO).value }, seed0 = state.nightsSeed, mc0 = $("maxCore").value, mn0 = $("maxNight").value, mu0 = $("maxUse").value, mx0 = $("maxExpo").value, mq0 = $("minUnique").value, def = $("flagFill").value;
    const pf0 = PF, src0 = PUJ_SRC, out = { def, maxUse0: mu0 };
    $("maxUse").value = 10;       // the default (this run set it lower above): an And-One lineup can go in the PUJ too
    const run = async (seed, nP, nA) => { state.nightsSeed = seed; inp(P).value = nP; inp(AO).value = nA; const a = {}; const m = await pickPortfolios(a); return { a, m, rec: JSON.parse(JSON.stringify(LAST_PUJ[P] || null)) }; };
    try {
      // 6 + 4 with the caps loosened (Max core and the night cap off, Max exposure 100%, Min unique 1: the fixture's night is small and
      // its kept pool close-knit, so on the real caps the draw can come up short), then the caps checked on the page's settings
      const loose = () => { $("maxCore").value = ""; $("maxNight").value = ""; $("maxExpo").value = 100; $("minUnique").value = 1; };
      const strict = () => { $("maxCore").value = mc0; $("maxNight").value = mn0; $("maxExpo").value = mx0; $("minUnique").value = mq0; };
      loose();
      const r1 = await run(7, 10, 20), r1b = await run(7, 10, 20), r2 = await run(8, 10, 20);
      const vals = {}; CUT.keep.forEach((bi, k) => { vals[bi] = CUT.board.values[k] || 0; });
      const top6 = r1.a[AO].slice().sort((x, y) => vals[y] - vals[x] || x - y).slice(0, 6);
      const tagsOk = r1.a[P].every(bi => r1.rec.src[bi] === "andone" ? r1.a[AO].includes(bi) : r1.rec.src[bi] === "flagship" && r1.rec.flagship_fill.includes(bi));
      out.split = [r1.rec.got_andone, r1.rec.got_flagship, r1.a[P].length, r1.rec.n_andone, r1.rec.n_flagship];
      out.subset = r1.rec.drawn.length === 6 && r1.rec.drawn.every(bi => r1.a[AO].includes(bi)) && tagsOk;
      out.first4 = JSON.stringify(r1.a[P].slice(0, 4)) === JSON.stringify(r1.rec.flagship_fill.slice(0, 4));
      out.notTop6 = JSON.stringify(r1.rec.drawn.slice().sort((x, y) => x - y)) !== JSON.stringify(top6.slice().sort((x, y) => x - y));
      out.repro = JSON.stringify(r1.a) === JSON.stringify(r1b.a) && JSON.stringify(r1.rec) === JSON.stringify(r1b.rec) && r1.rec.seed === r1b.rec.seed;
      out.otherSeed = r2.rec.seed !== r1.rec.seed && JSON.stringify(r2.rec.drawn) !== JSON.stringify(r1.rec.drawn);
      out.msg = /Pull Up Jumper \[\$2K to 1st\] split: 6 from And-One \(random\) \+ 4 flagship/.test(r1.m);
      // PREVIOUS: Best first, own payout gives the 12-07 fill: the PUJ is its flagship fill, every other contest identical
      $("flagFill").value = "best"; const rp = await run(7, 10, 20); $("flagFill").value = def;
      out.prev = JSON.stringify(rp.a[P]) === JSON.stringify(r1.rec.flagship_fill) && rp.rec === null &&
                 Object.keys(r1.a).filter(cid => cid !== P).every(cid => JSON.stringify(rp.a[cid]) === JSON.stringify(r1.a[cid]));
      // the caps, on the default settings (Max core 15%): Max contests per lineup, the night cap, the PUJ's Max exposure, Min unique, Max core
      strict();
      const rc = await run(7, 10, 20), L = rc.a[P]; out.capsNote = rc.rec.note; const n = 10, cnt = {}, night = {}, uses = {}, cx = ctx(), caps = capsAll(), lk = fillLock();
      L.forEach(bi => BANK.lineups[bi].ids.forEach(id => { cnt[id] = (cnt[id] || 0) + 1; }));
      Object.keys(rc.a).forEach(cid => rc.a[cid].forEach(bi => { uses[bi] = (uses[bi] || 0) + 1; BANK.lineups[bi].ids.forEach(id => { night[id] = (night[id] || 0) + 1; }); }));
      const nl = nightLimit(), po = pickRules(n), cores = DKSim.cores(cx, L.map(bi => BANK.lineups[bi])), coreN = {};
      cores.forEach(k => { coreN[k] = (coreN[k] || 0) + 1; });
      let uniq = true; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const sh = BANK.lineups[L[i]].ids.filter(id => BANK.lineups[L[j]].ids.includes(id)).length; if (sh > 8 - po.minUnique) uniq = false; }
      // Max exposure as the split was held to it (2026-12-10): its short top-up walks the flagship's relax steps, the last of
      // which lifts Max exposure to 70% (dk.html, "relax steps used" in the split note), as the core check below allows
      const ex = /relax steps used/.test(rc.rec.note) ? Math.max(po.maxExpo, 0.7) : po.maxExpo;
      const drawnCaps = Object.keys(cnt).filter(id => !lk[id]).every(id => cnt[id] <= DKSim.expoLimit(Math.min(ex, caps[id] != null && caps[id] !== "" ? +caps[id] / 100 : 1), n));
      out.caps = { expo: drawnCaps, uniq, distinct: new Set(L).size === L.length, use: Object.values(uses).every(u => u <= maxUses()),
                   night: nl === Infinity || Object.keys(night).filter(id => !lk[id]).every(id => night[id] <= nl),
                   core: Object.values(coreN).every(x => x <= DKSim.coreLimit(po, n)) || /relax steps used/.test(rc.rec.note),
                   sum: rc.rec.got_andone + rc.rec.got_flagship === L.length, short: rc.rec.got_andone < 6 ? rc.rec.note : "" };
      // scaling: round(0.6 x n)
      out.scale = [];
      for (const nP of [5, 3, 1]) { const r = await run(7, nP, 20); out.scale.push([nP, r.rec.n_andone, r.rec.n_flagship]); }
      // no And-One tonight: the flagship fill entirely, with a red note
      const rf = await run(7, 10, 0);
      out.fallback = rf.rec.fallback === true && JSON.stringify(rf.a[P]) === JSON.stringify(rf.rec.flagship_fill) && /No And-One portfolio tonight/.test(rf.rec.note) && /no And-One tonight/.test(rf.m);
      // the build and the page (into PF): tags saved aligned with the portfolio, the split shown before Export, each lineup marked
      state.nightsSeed = 7; inp(P).value = 10; inp(AO).value = 20; loose();
      PF = {}; await pickPortfolios(null); renderEntries();
      const d = buildDoc().pick;
      out.doc = { fill: d.pujFill, flag: d.flagFill, tags: d.puj_src && d.puj_src[P] && d.puj_src[P].tags, seed: d.puj_src && d.puj_src[P] && d.puj_src[P].seed === LAST_PUJ[P].seed,
                  drawn: d.puj_src && JSON.stringify(d.puj_src[P].drawn) === JSON.stringify(LAST_PUJ[P].drawn), port: JSON.stringify(d.puj_src && d.puj_src[P].tags.map((t, k) => t === "andone" ? LAST_PUJ[P].drawn.includes(PF[P][k]) : true)) };
      // the rank in its source (2026-12-10, record only), aligned with the tags: an And-One draw's place in the And-One portfolio
      // as filled (andone_fill, the page's PF[AO]); a flagship entry's place in the flagship fill (flagship_fill)
      { const ps = d.puj_src[P], vals = {}; CUT.keep.forEach((bi, k) => { vals[bi] = CUT.board.values[k] || 0; });
        out.rank = { rank: ps.rank, tags: ps.tags, port: PF[P].slice(), aoFill: ps.andone_fill, aoNow: PF[AO].slice(), ff: ps.flagship_fill,
                     aoVals: PF[AO].map(bi => vals[bi]), json: JSON.stringify(JSON.parse(JSON.stringify(buildDoc().pick.puj_src[P]))) === JSON.stringify(ps) }; }
      out.page = ($("entriesBox").querySelector('.pujSplit[data-puj="' + P + '"]') || {}).textContent || "";
      strict();
      view.ftOpen = P; renderFillTable();
      out.ft = { row: ($("fillTable").querySelector('.pujSplit[data-puj="' + P + '"]') || {}).textContent || "", ao: $("fillTable").querySelectorAll('.ftl[data-src="andone"]').length, fl: $("fillTable").querySelectorAll('.ftl[data-src="flagship"]').length };
      view.ftOpen = null;
      // a hand edit keeps the rest tagged; the edited seat reads "hand"
      const t0 = pujTags(P, PF[P].slice(0, 9).concat([-1]));
      out.hand = t0[9] === "hand" && t0.slice(0, 9).every(t => t === "andone" || t === "flagship");
      // a reload of the build brings the tags back
      // (the saved file, JSON round-trip, read back by loadBuild's own pujFromBuild)
      const doc = JSON.parse(JSON.stringify(buildDoc())); PUJ_SRC = {}; const back = Object.assign({}, doc.pick.puj_src[P]);
      PF = doc.portfolios; PUJ_SRC = pujFromBuild(doc, PF);
      out.reload = JSON.stringify(pujTags(P, PF[P])) === JSON.stringify(back.tags);
      out.reloadRank = JSON.stringify(pujRanks(P, PF[P])) === JSON.stringify(back.rank) && JSON.stringify(pujPick().puj_src[P]) === JSON.stringify(back);
      // NBA: no split, nothing in the build
      CBB_ONLY = false; const nb = {}; await pickPortfolios(nb); out.nba = { split: Object.keys(LAST_PUJ).length, doc: pujPick().pujFill === undefined }; CBB_ONLY = true;
    } finally {
      $("maxCore").value = mc0; $("maxNight").value = mn0; $("maxExpo").value = mx0; $("minUnique").value = mq0; $("maxUse").value = mu0; $("flagFill").value = def; state.nightsSeed = seed0; inp(P).value = keep[P]; inp(AO).value = keep[AO];
      PF = pf0; PUJ_SRC = src0; pfSave(); pujSave(); renderEntries();
    }
    return out;
  });
  check("PUJ split: Flagship fill defaults to the split; a 10-entry PUJ takes 6 from the And-One portfolio and 4 from its flagship fill (its first 4), said in the fill line",
        pj.def === "andone" && JSON.stringify(pj.split) === "[6,4,10,6,4]" && pj.first4 && pj.msg, JSON.stringify(pj));
  check("PUJ split: the drawn lineups are a subset of the And-One portfolio, each entry tagged by its source", pj.subset, JSON.stringify(pj));
  check("PUJ split: a seeded random draw, not the And-One's top 6 by board value; the same seed repeats it exactly, another seed draws differently", pj.notTop6 && pj.repro && pj.otherSeed, JSON.stringify(pj));
  check("PUJ split: caps respected (Max contests per lineup, the night cap, the PUJ's Max exposure and Max%, Min unique, Max core; distinct entries)",
        Object.entries(pj.caps).every(([k, v]) => k === "short" || v === true), JSON.stringify(pj.caps));
  check("PUJ split: below 10 entries it scales as round(0.6 x n) And-One, the rest flagship (5: 3 + 2, 3: 2 + 1, 1: 1 + 0)", JSON.stringify(pj.scale) === "[[5,3,2],[3,2,1],[1,1,0]]", JSON.stringify(pj.scale));
  check("PUJ split: no And-One portfolio tonight: the flagship fill entirely and a red note", pj.fallback, JSON.stringify(pj));
  check("PUJ split: Best first, own payout (previous) restores the 12-07 fill (the PUJ its flagship fill, every other contest identical)", pj.prev, JSON.stringify(pj));
  check("PUJ split: the build records pick.pujFill andone and puj_src (tags aligned with the portfolio, the seed, the drawn lineups), pick.flagFill still best; a hand edit reads hand; a reload keeps the tags",
        pj.doc.fill === "andone" && pj.doc.flag === "best" && Array.isArray(pj.doc.tags) && pj.doc.tags.length === 10 && pj.doc.tags.filter(t => t === "andone").length === 6 && pj.doc.seed && pj.doc.drawn && !/false/.test(pj.doc.port) && pj.hand && pj.reload, JSON.stringify(pj.doc));
  {
    const R = pj.rank, okAll = Array.isArray(R.rank) && R.rank.length === 10 && R.rank.every(x => Number.isInteger(x) && x >= 1);
    const match = okAll && R.tags.every((t, k) => (t === "andone" ? R.aoFill : R.ff)[R.rank[k] - 1] === R.port[k]);
    const distinct = okAll && ["andone", "flagship"].every(t => { const r = R.rank.filter((_, k) => R.tags[k] === t); return new Set(r).size === r.length; });
    const fl = R.rank.filter((_, k) => R.tags[k] === "flagship");
    check("PUJ rank (2026-12-10, record only): the build records source and rank for all 10 Pull Up Jumper slots (6 andone, 4 flagship), aligned with the portfolio",
          okAll && R.tags.filter(t => t === "andone").length === 6 && R.tags.filter(t => t === "flagship").length === 4, JSON.stringify(R));
    check("PUJ rank: each rank is the entry's place in its source's order (andone: the And-One portfolio as filled, best first by board value; flagship: the flagship fill, its first 4 = 1-4); distinct within a source; survives the JSON file",
          match && distinct && JSON.stringify(R.aoFill) === JSON.stringify(R.aoNow) && R.aoVals.every((v, i) => !i || v <= R.aoVals[i - 1] + 1e-12) && JSON.stringify(fl.slice().sort((a, b) => a - b)) === "[1,2,3,4]" && R.json,
          JSON.stringify({ rank: R.rank, tags: R.tags, aoVals: R.aoVals }));
    check("PUJ rank: a reload of the build (the saved file through loadBuild's pujFromBuild) keeps source and rank; the build written again is the same record", pj.reload && pj.reloadRank, JSON.stringify(pj.doc));
  }
  check("PUJ split: the page shows it before Export (the contest row and the fill table: 6 from And-One (random) + 4 flagship), each lineup marked by its source",
        /^6 from And-One \(random\) \+ 4 flagship · from \$1\.25K And-One$/.test(pj.page) && pj.ft.row === pj.page && pj.ft.ao === 6 && pj.ft.fl === 4, JSON.stringify([pj.page, pj.ft]));
  check("PUJ split: NBA unaffected (no split, nothing in the build)", pj.nba.split === 0 && pj.nba.doc, JSON.stringify(pj.nba));
  /* The Full Court Press (2026-12-09, the owner's second override): 1 entry drawn at random from the And-One portfolio, never the
     satellite's lineup, its other entries the small group's pick; the satellite and the other small contests unchanged. The fixture's
     Full Court Press and Big Five list no payouts: made-up tables here. */
  const fcp = await pg.evaluate(async () => {
    const AO = "197791874", F = "197791871", BF = "197791873", inp = cid => document.querySelector('#entriesBox input[data-cid="' + cid + '"]');
    const C = id => slate.contests.find(c => String(c.id) === id), pay0 = { [F]: C(F).payouts, [BF]: C(BF).payouts };
    const keepV = {}, seed0 = state.nightsSeed, pf0 = PF, src0 = PUJ_SRC, out = {};
    const ids = ["mc", "maxCore", "maxNight", "minUnique", "maxUse", "smallFill"], v0 = {}; ids.slice(1).forEach(k => { v0[k] = $(k).value; });
    try {
      C(F).payouts = [[1, 1, 500], [2, 2, 50]]; C(BF).payouts = [[1, 1, 150], [2, 3, 30]]; renderEntries();
      const sat = slate.contests.find(c => /satellite/i.test(c.name) && c.payouts && inp(c.id) && isSmallC(c)), S = sat ? String(sat.id) : null;
      out.sat = sat ? sat.name : null;
      [AO, F, BF, S].forEach(cid => { if (cid) keepV[cid] = inp(cid).value; });
      inp(AO).value = 20; inp(F).value = 2; inp(BF).value = 2; if (S) inp(S).value = 1;
      $("maxCore").value = ""; $("maxNight").value = ""; $("minUnique").value = 1; $("maxUse").value = 10;
      const run = async (seed, sf) => { state.nightsSeed = seed; $("smallFill").value = sf; const a = {}; const m = await pickPortfolios(a); return { a, m, rec: JSON.parse(JSON.stringify(LAST_PUJ[F] || null)) }; };
      const a = await run(7, "andone"), a2 = await run(7, "andone"), b = await run(7, "pick");
      out.def = v0.smallFill;
      out.draw = a.rec && [a.rec.got_andone, a.rec.got_flagship, a.rec.drawn.length, a.rec.rest, (a.a[F] || []).length];
      out.inAO = !!a.rec && a.rec.drawn.every(bi => a.a[AO].includes(bi) && a.a[F].includes(bi));
      out.keepFirst = !!a.rec && a.a[F][0] === b.a[F][0] && JSON.stringify(b.a[F]) === JSON.stringify(a.rec.flagship_fill);
      out.noSat = !S || (a.a[F] || []).every(bi => !(a.a[S] || []).includes(bi));
      out.repro = JSON.stringify(a.a) === JSON.stringify(a2.a);
      out.others = Object.keys(b.a).filter(cid => cid !== F).every(cid => JSON.stringify(a.a[cid]) === JSON.stringify(b.a[cid]));
      out.prevNone = b.rec === null || !(F in LAST_PUJ);
      out.msg = /Full Court Press .*split: 1 from And-One \(random\) \+ 1 small-group pick/.test(a.m);
      // the satellite's lineup is never drawn: the FCP's seeded shuffle forced (DKSim.seeded wrapped for its seed only) to put the
      // satellite's lineup first in the And-One portfolio, when the satellite holds one of its lineups; the draw must take another
      out.forced = "not exercised (the satellite holds no And-One lineup)";
      const satIn = S ? (a.a[S] || []).find(bi => a.a[AO].includes(bi)) : undefined;
      if (satIn !== undefined) {
        const k = a.a[AO].indexOf(satIn), len = a.a[AO].length, seedF = (7 ^ Math.imul(+F, 2654435761) ^ 0x0a0d1e09) >>> 0, sd0 = DKSim.seeded;
        DKSim.seeded = sd => { if (sd >>> 0 !== seedF) return sd0(sd); let s = len - 1; return () => { const v = s === k ? 0 : (s + 0.5) / (s + 1); s--; return v; }; };
        try { const f = await run(7, "andone"); out.forced = { satIn, drawn: f.rec.drawn, sat: f.a[S], ok: !f.rec.drawn.includes(satIn) && f.rec.drawn.length === 1 && !f.a[F].some(bi => (f.a[S] || []).includes(bi) && f.rec.drawn.includes(bi)) }; }
        finally { DKSim.seeded = sd0; }
      }
      // the build and the page
      state.nightsSeed = 7; $("smallFill").value = "andone"; PF = {}; await pickPortfolios(null); renderEntries();
      const d = pujPick();
      out.doc = { fill: d.smallFill, tags: d.puj_src && d.puj_src[F] && d.puj_src[F].tags, rest: d.puj_src && d.puj_src[F] && d.puj_src[F].rest,
                  puj: d.puj_src && !!d.puj_src["197791872"] };
      out.page = ($("entriesBox").querySelector('.pujSplit[data-puj="' + F + '"]') || {}).textContent || "";
      // no And-One tonight: the small group's pick, said in red
      inp(AO).value = ""; const f0 = await run(7, "andone");
      out.fallback = !!f0.rec && f0.rec.fallback === true && /keeps the small group's pick/.test(f0.rec.note) && JSON.stringify(f0.a[F]) === JSON.stringify(f0.rec.flagship_fill);
    } finally {
      ids.slice(1).forEach(k => { $(k).value = v0[k]; }); state.nightsSeed = seed0;
      Object.keys(keepV).forEach(cid => { inp(cid).value = keepV[cid]; });
      C(F).payouts = pay0[F]; C(BF).payouts = pay0[BF];
      PF = pf0; PUJ_SRC = src0; pfSave(); pujSave(); renderEntries();
    }
    return out;
  });
  check("FCP: Small fill defaults to the And-One draw; 1 of its 2 entries drawn from the And-One portfolio (seeded, reproducible), the other the small group's first pick",
        fcp.def === "andone" && JSON.stringify(fcp.draw) === '[1,1,1,"small",2]' && fcp.inAO && fcp.keepFirst && fcp.repro && fcp.msg, JSON.stringify(fcp));
  check("FCP: no lineup shared with the satellite (" + fcp.sat + "); a draw forced onto the satellite's lineup draws again (" + (fcp.forced.ok != null ? "exercised" : fcp.forced) + ")",
        fcp.sat && fcp.noSat && (fcp.forced.ok == null || fcp.forced.ok), JSON.stringify(fcp));
  check("FCP: the satellite, the Big Five and every other contest unchanged against Small-group pick (previous), which gives the small group's pick",
        fcp.others && fcp.keepFirst, JSON.stringify(fcp));
  check("FCP: the build records pick.smallFill andone and the entry's tags (andone, small), beside the PUJ's; the page shows 1 from And-One (random)",
        fcp.doc.fill === "andone" && JSON.stringify(fcp.doc.tags) === '["small","andone"]' && fcp.doc.rest === "small" && fcp.doc.puj &&
        /^1 from And-One \(random\) \+ 1 small-group pick · from \$1\.25K And-One$/.test(fcp.page), JSON.stringify([fcp.doc, fcp.page]));
  check("FCP: no And-One tonight: the small group's pick, with a red note", fcp.fallback, JSON.stringify(fcp));
  // Early pairing: an Early PUJ takes the Early And-One when both kinds are entered; otherwise the largest And-One
  const ep = await pg.evaluate(() => {
    const c = (id, name, size) => ({ id, name: "CBB " + name, size, payouts: [[1, 1, 1]] });
    const ao = c(1, "$1.25K And-One", 1486), aoS = c(2, "$100 And-One", 400), eao = c(3, "$500 Early And-One", 600), p = c(9, "$6K Pull Up Jumper", 470), ep = c(8, "$3K Early Pull Up Jumper", 300);
    const id = x => x ? x.id : null;
    return [id(pujAndOne(ep, [ao, eao, aoS])), id(pujAndOne(p, [ao, eao, aoS])), id(pujAndOne(ep, [ao, aoS])), id(pujAndOne(p, [eao])), id(pujAndOne(p, [aoS, ao])), id(pujAndOne(p, []))];
  });
  check("PUJ split: Early pairs with Early (the Early And-One for an Early PUJ, the largest other one for the rest when both kinds are entered; else the largest there is)",
        JSON.stringify(ep) === "[3,1,1,3,1,null]", JSON.stringify(ep));
  check("tier A shown each night (display only): lineups within the sim's own noise of the best, and from how many ideas",
        /^Tier A tonight \(within the sim's own noise of the best, display only\): \d+ lineups? from \d+ ideas?$/.test(fbo.tierA), fbo.tierA);
  // the small group filled on its own (2026-12-07, an isolation fix): the Pull Up Jumper's picks (and every other non-small
  // contest's) are identical with and without small contests entered; the small contests get their own picks
  const iso = await pg.evaluate(async () => {
    const inp = cid => document.querySelector('#entriesBox input[data-cid="' + cid + '"]');
    const small = (slate.contests || []).filter(c => isSmallC(c) && c.payouts && inp(c.id)).slice(0, 2).map(c => String(c.id));
    const keep = {}; small.forEach(cid => { keep[cid] = inp(cid).value; });
    const seed0 = state.nightsSeed; state.nightsSeed = 7;
    small.forEach(cid => { inp(cid).value = "2"; }); const a = {}; const ma = await pickPortfolios(a);
    small.forEach(cid => { inp(cid).value = ""; }); const b = {}; await pickPortfolios(b);
    small.forEach(cid => { inp(cid).value = keep[cid]; }); state.nightsSeed = seed0;
    const others = Object.keys(b);
    return { small, profs: small.map(cid => profileOf(slate.contests.find(c => String(c.id) === cid))), puj: JSON.stringify(a["197791872"]) === JSON.stringify(b["197791872"]) && (b["197791872"] || []).length > 0,
             same: others.every(cid => JSON.stringify(a[cid]) === JSON.stringify(b[cid])), others: others.length, got: small.map(cid => (a[cid] || []).length),
             msg: /The small group, filled on its own/.test(ma) };
  });
  check("the small group fills on its own: the Pull Up Jumper's picks and every other contest's identical with and without small contests entered; the small contests (flagship profile) get their own",
        iso.small.length >= 1 && iso.profs.every(p => p === "flagship") && iso.puj && iso.same && iso.others >= 2 && iso.got.every(n => n >= 1) && iso.msg, JSON.stringify(iso));
  dialogs = [];
  await pg.selectOption("#pfObj", "cover");
  await pg.evaluate(() => { document.getElementById("cutStatus").textContent = ""; });
  await pg.click("#pfRun");
  await pg.waitForFunction(() => /Portfolios from|failed/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  check("start from: replacing filled portfolios asks first", dialogs.length === 1 && /Replace your portfolios in 3 contests with the Max coverage start/.test(dialogs[0]), JSON.stringify(dialogs));
  await pg.selectOption("#pfObj", "roi");
  await pg.evaluate(() => { document.getElementById("cutStatus").textContent = ""; });
  await pg.click("#pfRun");
  await pg.waitForFunction(() => /Portfolios from|failed/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  check("start from: the same nights, so Max ROI again repeats the first fill's picks", JSON.stringify(await pg.evaluate(() => PF)) === JSON.stringify(pf), JSON.stringify(await pg.evaluate(() => PF)));
  // Undo fill: the set the last fill replaced comes back (here the Max coverage one)
  const covPF = await pg.evaluate(() => store("dkcbb-pf-prev:" + slate.draft_group_id));
  await pg.click("#pfUndo");
  check("undo fill: the replaced portfolios are back, the button spent", JSON.stringify(await pg.evaluate(() => PF)) === JSON.stringify(covPF) &&
        await pg.$eval("#pfUndo", b => b.disabled) && /Undone/.test(await pg.textContent("#cutStatus")), JSON.stringify(covPF));
  // same nights: one lineup scores the same every night whatever pool it's simulated in; New nights changes the seed
  const same = await pg.evaluate(() => {
    const c = slate.contests.find(x => String(x.id) === "197791874"), all = finalIdx().map(i => BANK.lineups[i]);
    const a = DKSim.simulate(nightsCtx(c), all.slice(0, 30), fieldOf().field, fieldDoc.z, c, 5, 300);
    const b = DKSim.simulate(nightsCtx(c), [all[0]].concat(all.slice(40, 60)), fieldOf().field, fieldDoc.z, c, 5, 300);
    let eq = true; for (let s2 = 0; s2 < 300; s2++) if (a.cs[s2] !== b.cs[s2] || a.fa[s2] !== b.fa[s2]) eq = false;
    return eq;
  });
  check("same nights: a lineup's every night is the same in any pool (seeded, players in a fixed order)", same);
  const seed0 = await pg.evaluate(() => nightsSeed());
  await pg.click("#pfNights");
  check("new nights: a new seed for the slate, said so", await pg.evaluate(s0 => nightsSeed() !== s0, seed0) && /New nights for this slate/.test(await pg.textContent("#cutStatus")));
  await pg.evaluate(s0 => { state.nightsSeed = s0; save(); }, seed0);
  await pg.evaluate(p => { PF = p; pfSave(); renderEntries(); }, pf);     // the rest of the run works from the first fill
  check("portfolios: one per contest, from the final pool", Object.keys(size).every(c => pf[c] && pf[c].length >= 1 && pf[c].length <= size[c] && pf[c].every(i => cut.keep.includes(i)) &&
        new Set(pf[c]).size === pf[c].length), JSON.stringify(pf));
  const pfAll = Object.values(pf).flat();
  check("portfolios: each lineup in one contest only, the flagship first (its profile named)", new Set(pfAll).size === pfAll.length &&
        /the flagships first, then the main contests \(each best first by board value\), then the rest by stake: CBB \$6K Pull Up Jumper \[\$2K to 1st\] \[Flagship \(best first, own payout\)\]: 1 of 1/.test(pmsg), pmsg);
  check("portfolios: each fills its entries, or says what stops it", Object.keys(size).every(c => pf[c].length === size[c]) || /short: .* stops it|runs out/.test(pmsg), pmsg);
  // a short set completes itself by relaxing one cap a step (C4) and says so: the audit holds it to what it reports
  const rxExpo = /Max exposure relaxed to 70%/.test(pmsg) ? 0.7 : 0.6, rxCore = /Max core relaxed to 25%/.test(pmsg) ? 0.25 : /Max core relaxed to 20%/.test(pmsg) ? 0.2 : 0.15;
  Object.keys(size).forEach(c => audit("portfolio " + c + " within Max exposure " + Math.round(100 * rxExpo) + "% and Min unique 3", pf[c].map(i => bank.lineups[i]),
    Object.assign(rulesOf(base), { n: size[c], expo: Math.max(rxExpo, 1 / size[c]), minUnique: 3 })));
  const coreOf = ids => ids.slice().sort((a, b) => P[b].salary - P[a].salary || (a < b ? -1 : 1)).slice(0, 3).sort().join(",");
  const coreMax = a => { const c = {}; a.forEach(i => { const k = coreOf(bank.lineups[i].ids); c[k] = (c[k] || 0) + 1; }); return Math.max(0, ...Object.values(c)); };
  check("portfolios: no core in more than 15% of a contest's lineups (at least one each), or the relaxed cap it reports", Object.keys(size).every(c => coreMax(pf[c]) <= Math.max(1, Math.floor(rxCore * size[c] + 1e-9))),
        JSON.stringify(Object.keys(size).map(c => [c, coreMax(pf[c])])));
  check("portfolios: the largest core is shown, each contest and the night", /Largest core across the night's \d+ entries: .+ in \d+ \(\d+%\)/.test(pmsg) && (pmsg.match(/largest core /g) || []).length === 3, pmsg);

  // review: the contest's set in the builder; Added value is exact, Remove undoes Add, Auto-fill keeps the pick's settings, Keep replaces the set
  await pg.click('button[data-review="197791874"]');
  await pg.waitForFunction(() => BP && BP.review === "197791874");
  check("review: other contests' lineups aren't on offer", await pg.evaluate(o => BP.idx.every(bi => !o.includes(bi)), pf["197791872"].concat(pf["197791877"])));
  check("review: Build opens the contest's portfolio in the builder", JSON.stringify(await pg.evaluate(() => BP.b.picked.map(k => BP.idx[k]))) === JSON.stringify(pf["197791874"]) &&
        (await pg.$$eval("#bpTable tr", r => r.length)) > 50);
  const cols = await pg.$$eval("#bpTable th", t => t.map(x => x.textContent.replace(/[↓↑ ]+$/, "")));
  const qc = await pg.evaluate(() => ({ q: BP.qual.slice(0, 5), c: BP.core.slice(0, 5), n: BP.qual.length, k: BP.pool.length }));
  check("review: ROI-first columns, the dollar columns gone", ["Tier", "ROI %", "Top 10%", "Top 1%", "Cash", "Core %", "Added ROI", "+Cover", "Shared", "Own"].every(c => cols.includes(c)) &&
        !["Proj", "Quality", "Alone", "Added"].some(c => cols.includes(c)) &&
        qc.n === qc.k && qc.q.every(Number.isFinite) && qc.c.every(v => v >= 0 && v <= 1), JSON.stringify({ cols, qc }));
  const rv = await pg.evaluate(() => {
    const K = BP.pool.length, ok = [];
    for (let k = 0; k < K; k++) ok.push(Math.abs(BP.roi[k] - (BP.alone[k] - BP.fee) / BP.fee) < 1e-9);
    const rank = { A: 0, B: 1, C: 2 }, order = BP.pool.map((L, k) => k).sort((a, b) => BP.alone[b] - BP.alone[a]);
    const mono = order.every((k, i) => i === 0 || rank[BP.tier[k]] >= rank[BP.tier[order[i - 1]]]);
    const rates = BP.pool.every((L, k) => BP.t1[k] >= 0 && BP.t1[k] <= BP.t10[k] + 1e-9 && BP.t10[k] <= 1 && BP.cashR[k] >= 0 && BP.cashR[k] <= 1);
    return { roi: ok.every(Boolean), mono, rates, sigma: BP.sigma, tiers: [...new Set(BP.tier)].sort().join(""), fee: BP.fee };
  });
  check("review: ROI % is (expected payout alone - fee) / fee", rv.roi && rv.fee > 0, JSON.stringify(rv));
  check("review: tiers A/B/C follow the sim value, split by its measured noise", rv.mono && rv.tiers.startsWith("A") && Number.isFinite(rv.sigma) && rv.sigma > 0, JSON.stringify(rv));
  check("review: top-1%, top-10% and cash rates from the sim's nights", rv.rates);
  await pg.click("#bpClear");
  const step = await pg.evaluate(() => {
    const b = BP.b, out = [], ks = [];
    for (const start of [0, 5, 40]) {           // three lineups within Max exposure (hand adds keep to it)
      let k = Math.min(start, BP.pool.length - 1); while (k < BP.pool.length && (ks.includes(k) || bpBlocks(k).length)) k++;
      if (k >= BP.pool.length) { k = 0; while (k < BP.pool.length && (ks.includes(k) || bpBlocks(k).length)) k++; }
      if (k >= BP.pool.length) break;           // every other lineup blocked by the caps: test the ones found
      const before = b.total(), v = BP.scores[k] ? BP.scores[k].value : null;
      bpAdd(k); ks.push(k);
      out.push(Math.abs(b.total() - before - v));
    }
    bpRemove(ks[1]);
    return { gaps: out, picked: b.picked.slice(), want: ks.filter((k, i) => i !== 1) };
  });
  check("review: Added value is the set's payout with it minus without", step.gaps.every(g => g < 1e-9), JSON.stringify(step.gaps));
  check("review: Remove takes a pick out", JSON.stringify(step.picked) === JSON.stringify(step.want), JSON.stringify(step.picked));
  await pg.click("#bpClear");
  await pg.click("#bpAuto");
  await pg.waitForFunction(() => BP.b.picked.length >= 5 || /stopped/.test(document.getElementById("bpStatus").textContent), null, { timeout: 300000 });
  const auto = await pg.evaluate(() => BP.b.picked.map(k => ({ ids: BP.pool[k].ids, slots: BP.pool[k].slots })));
  const autoMsg = await pg.evaluate(() => document.getElementById("bpStatus").textContent);
  audit("review: Auto-fill within Max exposure and Min unique (or the relaxed cap it reports)", auto, Object.assign(rulesOf(base), { n: 5, expo: /Max exposure relaxed to 70%/.test(autoMsg) ? 0.7 : 0.6, minUnique: 3 }));
  check("review: Auto-fill keeps each core to one lineup of 5 (Max core 15%)", (() => { const c = {}; auto.forEach(l => { const k = coreOf(l.ids); c[k] = (c[k] || 0) + 1; }); return Math.max(...Object.values(c)) <= 1; })());
  check("review: the summary shows the largest core", /Largest core: .+ in \d+ of \d+/.test(await pg.textContent("#bpSummary")));
  check("review: summary shows coverage and diversity", /of nights one reaches the top 1%/.test(await pg.textContent("#bpSummary")) && /distinct cores/.test(await pg.textContent("#bpSummary")));
  await pg.evaluate(() => bpRemove(BP.b.picked[0]));
  const pf2 = await pg.evaluate(() => PF["197791874"]), kept = await pg.evaluate(() => BP.b.picked.map(k => BP.idx[k]));
  check("review: the picks save to the contest as they change", JSON.stringify(pf2) === JSON.stringify(kept) && pf2.length === auto.length - 1, JSON.stringify(pf2));

  const [dl5] = await Promise.all([pg.waitForEvent("download"), pg.click("#pfExport")]);
  const out = fs.readFileSync(await dl5.path(), "utf8").trim().split(/\r?\n/).map(l => l.split(","));
  check("export: DraftKings' header, first 12 columns", out[0].join(",") === "Entry ID,Contest Name,Contest ID,Entry Fee,G,G,G,F,F,F,UTIL,UTIL", out[0].join(","));
  const rowsOut = out.slice(1), byId = {};
  rowsOut.forEach(r => byId[r[0]] = r);
  check("export: only the entries with a lineup (the off-slate one and any past a short portfolio left out)",
        rowsOut.length === pf["197791872"].length + pf["197791877"].length + pf2.length && !byId["9000000008"] && !byId["9000000007"], rowsOut.map(r => r[0]).join(" "));
  const finalPf = Object.assign({}, pf, { "197791874": pf2 });
  const want = {};
  ["197791872", "197791877", "197791874"].forEach(cid => fake.filter(r => String(r[2]) === cid).slice(0, finalPf[cid].length).forEach((r, k) => want[r[0]] = bank.lineups[finalPf[cid][k]].ids));
  const lateWant = await pg.evaluate(w => Object.fromEntries(Object.entries(w).map(([k, ids]) => [k, DKSim.lateSlots(ctx(), ids)])), want);   // the slots with the latest tips in UTIL (C6)
  Object.assign(want, lateWant);
  check("export: each entry ID keeps its contest and gets its portfolio's lineup, slot for slot (latest tips in UTIL)",
        Object.keys(want).every(id => byId[id] && byId[id].slice(4).join(",") === want[id].join(",") && fake.some(f => String(f[0]) === id && String(f[2]) === byId[id][2])));
  ["197791872", "197791874", "197791877"].forEach(cid => {
    const L = rowsOut.filter(r => r[2] === cid).map(r => ({ ids: r.slice(4), slots: r.slice(4) }));
    audit("export: " + cid + "'s lineups", L, Object.assign(rulesOf(base), { minUnique: 1 }));
  });
  const outKeys = rowsOut.map(r => r.slice(4).slice().sort().join(","));
  check("export: no lineup twice across the night's contests", new Set(outKeys).size === outKeys.length, outKeys.length + " rows, " + new Set(outKeys).size + " distinct");

  const pfBefore = await pg.evaluate(() => JSON.stringify(PF));
  const [dl6] = await Promise.all([pg.waitForEvent("download", { timeout: 300000 }), pg.click("#bankSave")]);
  const bs = JSON.parse(fs.readFileSync(await dl6.path(), "utf8"));
  check("Save build (bank): the pool, its tags, the final cut and the portfolios", bs.kind === "build" && bs.pool.length === bank.lineups.length && bs.tags.length === bs.pool.length &&
        JSON.stringify(bs.final) === JSON.stringify(cut.keep) && bs.portfolios["197791874"].length === pf2.length && /^dk_bank_/.test(dl6.suggestedFilename()) &&
        bs.rule_set.length === 0 && bs.tag_settings["3-stack + bring-back"].stackN === 3 && bs.cut && bs.cut.within === "idea" && bs.cut.mode === "merit" && bs.cut.keep === 100 && bs.pick && bs.pick.maxExpo === 60 && bs.pick.maxCore === 15,
        dl6.suggestedFilename() + " " + JSON.stringify(bs.cut));
  // 2026-11-21: each kept lineup's tier and cut value with the board's sigma, and the operator's state at save
  const est = bs.cut_state && bs.cut_state.est, estN = bs.cut_state && bs.cut_state.estNights, opSt = bs.operator || {};
  check("Save build: each kept lineup's tier (aligned with final) and cut value per contest with its nights; the board's sigma; the operator's state (proj, locks, excludes, Min% / Max%, rules, spread, lock mode) and the gate",
        bs.idea_board && typeof bs.idea_board.tiers === "string" && bs.idea_board.tiers.length === bs.final.length && /^[ABC]+$/.test(bs.idea_board.tiers) && bs.idea_board.tierA && bs.idea_board.tierA.sigma != null &&
        Array.isArray(est) && est.length === bs.final.length && est.every(e => Array.isArray(e) && e.length === bs.cut_state.contests.length) && estN.length === est.length && estN.every(x => x > 0) &&
        ["proj", "lock", "excl", "floor", "cap", "deep_in", "rules", "spread", "lock_fill"].every(k => k in opSt) && "outs" in bs && "ins" in bs && "gate" in bs,
        JSON.stringify({ tiers: bs.idea_board && bs.idea_board.tiers && bs.idea_board.tiers.length, final: bs.final.length, est: est && est.length, op: Object.keys(opSt) }));
  // 2026-12-03: each kept lineup's predicted top-1% and cash probability (the board's, aligned with final; each idea's
  // Top 1% / Cash is the mean of its lineups')
  const ib = bs.idea_board || {}, pOk = a => Array.isArray(a) && a.length === bs.final.length && a.every(x => x >= 0 && x <= 1);
  const pIdea = await pg.evaluate(() => { const B = CUT.board; return B.rows.length > 0 && B.rows.every(r => { const ks = CUT.keep.map((bi, k) => k).filter(k => lineupGroups(CUT.keep[k]).includes(r.idea));
    return ks.length && Math.abs(ks.reduce((t, k) => t + B.p_top1[k], 0) / ks.length - r.top1) < 1e-3 && Math.abs(ks.reduce((t, k) => t + B.p_cash[k], 0) / ks.length - r.cash) < 1e-3; }); });
  check("Save build: each kept lineup's predicted top-1% and cash probability (p_top1 / p_cash, aligned with final, 0-1, cash at or above top 1%), matching the idea board's means",
        pOk(ib.p_top1) && pOk(ib.p_cash) && ib.p_top1.every((x, k) => x <= ib.p_cash[k] + 1e-4) && ib.p_cash.some(x => x > 0) && pIdea && bs.cut_state.board.p_top1.length === bs.final.length,
        JSON.stringify({ t1: (ib.p_top1 || []).slice(0, 5), cash: (ib.p_cash || []).slice(0, 5), n: bs.final.length, pIdea }));
  // Load build: Save build carries what it needs (slots, the whole cut, entry counts; no entries file); save -> clear ->
  // load gives the same bank, cut and picks; another draft group is refused
  check("Save build: slots, the whole cut and the entry counts for Load build, no entry IDs",
        bs.slots && bs.slots.length === bs.pool.length && bs.cut_state && JSON.stringify(bs.cut_state.keep) === JSON.stringify(cut.keep) && bs.entries_n && !("entries" in bs) &&
        !JSON.stringify(bs).includes("Entry ID"), JSON.stringify(Object.keys(bs)));
  const lbSnap = () => pg.evaluate(() => JSON.stringify({ b: BANK.lineups.map(L => [L.ids, L.slots]), t: BANK.tags, g: BANK.groups || {}, r: Object.keys(BANK.tagRules).sort(), k: CUT && CUT.keep, s: CUT && CUT.settings, pf: PF, seed: nightsSeed(), n: entriesN() }));
  const lbBefore = await lbSnap();
  await pg.evaluate(() => { BANK = { lineups: [], tags: [], tagRules: {}, groups: {} }; CUT = null; cutSave(); PF = {}; pfSave(); state.nightsSeed = 12345; bankSaveState(); renderBank(); renderEntries(); });
  const lbOther = path.join(os.tmpdir(), "dk_build_other.json");
  fs.writeFileSync(lbOther, JSON.stringify(Object.assign({}, bs, { draft_group: 999 })));
  await pg.setInputFiles("#bankLoadFile", lbOther);
  await pg.waitForFunction(() => /draft group 999/.test(document.getElementById("cutStatus").textContent));
  const lbRefused = await pg.evaluate(() => BANK.lineups.length === 0 && !!document.querySelector("#cutStatus .bad"));
  await pg.setInputFiles("#bankLoadFile", await dl6.path());
  await pg.waitForFunction(() => /^Restored /.test(document.getElementById("cutStatus").textContent));
  const lbAfter = await lbSnap(), lbMsg = await pg.textContent("#cutStatus");
  check("Load build: another draft group refused; save -> clear -> load gives the same bank, slots, tags, groups, cut, picks, entry counts and nights seed, and says what came back",
        lbRefused && lbAfter === lbBefore && new RegExp("^Restored " + bank.lineups.length.toLocaleString("en-US") + " banked · " + cut.keep.length + " kept · " + Object.values(bs.portfolios).flat().length + " entries picked").test(lbMsg),
        lbMsg + (lbAfter === lbBefore ? "" : " differs"));
  // the Auto-fill benchmark: Pick portfolios' entries from the same final pool, apart from yours, each lineup once
  const ap = bs.auto_portfolios || {}, apAll = Object.values(ap).flat();
  check("Save build: the Auto-fill benchmark for each contest with entries, from the final pool, each lineup once",
        ["197791872", "197791874", "197791877"].every(c => (ap[c] || []).length > 0) && apAll.every(k => cut.keep.includes(k)) && new Set(apAll).size === apAll.length,
        JSON.stringify(Object.fromEntries(Object.entries(ap).map(([c, v]) => [c, v.length]))));
  check("Save build: your portfolios untouched by the benchmark", await pg.evaluate(() => JSON.stringify(PF)) === pfBefore);

  // Reload on the same slate: new rows and contests from the mirror, the bank / cut / picks as they are in the page
  // (a bank past the browser's storage would otherwise lose its newest lineups, 2026-11-19)
  const rl0 = await pg.evaluate(() => { const n = BANK.lineups.length; BANK.lineups.push({ ids: BANK.lineups[0].ids.slice(), slots: BANK.lineups[0].slots.slice() }); BANK.tags.push(["in memory only"]);
    const c = slate.contests.pop(); return { n, cid: c.id }; });
  await pg.click("#reload");
  await pg.waitForFunction(() => /Proj is ours/.test(document.getElementById("statusInfo").textContent));
  const rl = await pg.evaluate(c => ({ n: BANK.lineups.length, tag: BANK.tags[BANK.tags.length - 1][0], back: slate.contests.some(x => x.id === c) }), rl0.cid);
  check("Reload keeps the page's bank on the same slate and takes the mirror's contests", rl.n === rl0.n + 1 && rl.tag === "in memory only" && rl.back, JSON.stringify([rl0, rl]));
  await pg.evaluate(() => { BANK.lineups.pop(); BANK.tags.pop(); renderBank(); });
  check("portfolios survive a reload (the Live page reads them for your exposures)",
        JSON.stringify(await pg.evaluate(() => PF["197791874"])) === JSON.stringify(pf2) && !(await pg.$eval("#pfExport", x => x.disabled)));

  // the tie split: players with no spread, a lineup copied 3 times in the field: it ties those 3 every night and its
  // payout is the mean of the 4 places the tie covers
  const tie = await pg.evaluate(() => {
    const L = BANK.lineups[0], cx = ctx();
    cx.rows = rows.map(r => Object.assign({}, r, { miss_dk: 1e-9 }));
    const field = fieldOf().field.slice(0, 200).filter(f => f.slice().sort().join() !== L.ids.slice().sort().join()).concat([L.ids, L.ids.slice().reverse(), L.ids.slice()]);
    const contest = { size: field.length + 1, payouts: [[1, 1, 100], [2, 2, 50], [3, 3, 20], [4, 20, 5]] };
    cx.tieSplit = false;
    const off = DKSim.builder(DKSim.simulate(cx, [L], field, fieldDoc.z, contest, 1, 20), contest).alone(0);   // switched off: no split
    delete cx.tieSplit;                                                                                           // the default: split
    const sim = DKSim.simulate(cx, [L], field, fieldDoc.z, contest, 1, 20);
    const b = DKSim.builder(sim, contest);
    const mine = L.ids.reduce((t, id) => t + proj(byId(id)), 0);
    const above = field.filter(f => f.reduce((t, id) => t + proj(byId(id)), 0) > mine + 1e-6).length;
    const pay = DKSim.payTable(contest), want = [0, 1, 2, 3].reduce((t, i) => t + (pay[1 + above + i] || 0), 0) / 4;
    return { dup: sim.dup[0], tie: sim.tie[0], alone: b.alone(0), want, above, off, whole: pay[1 + above] || 0 };
  });
  check("ties: an identical field lineup is counted and (the default, the field calibrated) the prize split among the tie", tie.dup === 3 && Math.abs(tie.tie - 3) < 1e-6 && Math.abs(tie.alone - tie.want) < 1e-6, JSON.stringify(tie));
  check("ties: switched off, the place's whole prize; on by default", Math.abs(tie.off - tie.whole) < 1e-6 && (await pg.evaluate(() => DKSim.TIE_SPLIT)), JSON.stringify(tie));

  // the night-wide pair cap: no two players together in more than Max pair % of the night's entries (at least one)
  await pg.fill("#maxPair", "30");
  await pg.click("#pfRun");
  await pg.waitForFunction(() => /Portfolios from|failed/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  const night = await pg.evaluate(() => Object.keys(PF).reduce((a, k) => a.concat(PF[k].map(bi => BANK.lineups[bi].ids)), []));
  const pairMax = (() => { const c = {}; night.forEach(ids => DKSimPairs(ids).forEach(k => c[k] = (c[k] || 0) + 1)); return Math.max(0, ...Object.values(c)); })();
  check("night-wide pair cap: no pair past 30% of the night's entries", night.length > 0 && pairMax <= Math.max(1, Math.floor(0.3 * 7 + 1e-9)), pairMax + " of " + night.length);
  check("night view: players, pairs and cores against the field", /The night: \d+ entries/.test(await pg.textContent("#pfBox")) &&
        (await pg.$$eval("#pfBox table", t => t.length)) === 3);
  await pg.fill("#maxPair", "");
  // stranded seats: with a tight night cap the fill leaves seats open; the panel names the cap that blocked and offers
  // the lineup that breaks the caps least as a one-tap add; nothing is added by itself
  const night0 = await pg.evaluate(() => $("maxNight").value);
  // Auto top-up off (as set at load): the seats stay open with the stranded-seat line
  await pg.fill("#maxNight", "15");
  await pg.click("#pfRun");
  await pg.waitForFunction(() => /Portfolios from|failed|^Filled/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  const st0 = await pg.evaluate(() => { const open = nbContests().reduce((t, x) => t + Math.max(0, x.n - (PF[String(x.c.id)] || []).length), 0), b = document.querySelector("#strandBox .strandAdd");
    return { open, shown: !$("strandBox").hidden, text: $("strandBox").textContent, btn: !!b, cid: b && b.dataset.cid, n: b ? (PF[b.dataset.cid] || []).length : null }; });
  if (st0.btn) await pg.click("#strandBox .strandAdd");
  const st1 = await pg.evaluate(c => ({ n: c ? (PF[c] || []).length : null }), st0.cid);
  check("stranded seats: a fill left short names the cap that blocked (Night cap blocked: players at 15%) and offers a one-tap add of the lineup that breaks the caps least; nothing added by itself",
        st0.open > 0 && st0.shown && /Open seats: .*\d+ open\. .*Night cap blocked: .+ at 15%/.test(st0.text) && st0.btn && st1.n === st0.n + 1, JSON.stringify([st0, st1]));
  check("auto top-up off: the seats stay open (no top-up note), the setting kept and shown in the settings line",
        st0.open > 0 && !/auto top-up/.test(await pg.textContent("#cutStatus")) && (await pg.evaluate(() => localStorage.getItem("dkcbb:autoTopUp"))) === "false" &&
        /fill short off · mains best first · flagships best first \(own payout\) · PUJ 60% And-One draw · FCP 1 And-One draw$/.test(await pg.textContent("#fillSetSum")));
  // Auto top-up on (the default, caps_backtest_2026-11-24 (e)): the same tight night cap, every seat filled with the
  // lineup that breaks the caps least, one at a time, and the note names each over-cap add
  await pg.check("#autoTopUp");
  await pg.click("#pfRun");
  await pg.waitForFunction(() => /Portfolios from|failed|^Filled/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  const tu = await pg.evaluate(() => {
    const st = document.getElementById("cutStatus").textContent, open = nbContests().reduce((t, x) => t + Math.max(0, x.n - (PF[String(x.c.id)] || []).length), 0);
    const named = [...st.matchAll(/(?:breaks |, )(?!breaks )([^,;.]+?) \+(\d+) (night|contest)/g)].map(m => [m[1], +m[2], m[3]]), used = nightUsed(null), nl = nightLimit();
    const overNight = named.filter(x => x[2] === "night").every(x => Object.keys(used).some(id => shortName(byId(id).name) === x[0] && used[id] > nl));
    const seats = [...st.matchAll(/ (\d+) seats?(?=, | \(|,|;|\.)/g)].reduce((t, m) => t + +m[1], 0), unique = Object.keys(PF).every(k => new Set(PF[k]).size === PF[k].length);
    return { open, note: (st.match(/auto top-up: [^]*?\.(?= |$)/) || [""])[0], named: named.length, overNight, seats, unique, strandHidden: $("strandBox").hidden };
  });
  check("auto top-up: on by default; a fill left short at a 15% night cap fills every seat with the lineup that breaks the caps least, and the note lists each over-cap add (\"auto top-up: <contest> N seats, breaks <player> +n night\")",
        tuDefaultOn && tu.open === 0 && /^auto top-up: .+ \d+ seats?, breaks .+ \+\d+ (night|contest)/.test(tu.note) && tu.named > 0 && tu.overNight && tu.seats > 0 && tu.unique && tu.strandHidden, JSON.stringify(tu));
  await pg.uncheck("#autoTopUp");
  await pg.fill("#maxNight", night0);
  // Clear old slates: other slates' banks / cuts / portfolios / entries / scans go after asking; this slate's stay, and settings
  const co = await pg.evaluate(async () => {
    const dg = String(slate.draft_group_id), keys = ["dkcbb-bank:999001", "dkcbb-cut:999001", "dkcbb-pf:999001", "dkcbb-pf-prev:999001", "dkcbb-entries:999001", "dkcbb-scan:999001", "dkcbb:999001"];
    keys.forEach(k => localStorage.setItem(k, JSON.stringify({ x: 1 })));
    const mine = localStorage.getItem("dkcbb-pf:" + dg), asked = []; const c0 = window.confirm; window.confirm = m => { asked.push(m); return true; };
    document.getElementById("clearOld").click();
    for (let t = 0; t < 40 && !/Cleared|No old slates/.test(document.getElementById("buildStatus").textContent); t++) await new Promise(r => setTimeout(r, 50));
    window.confirm = c0;
    return { asked, gone: keys.slice(0, 6).every(k => localStorage.getItem(k) === null), settings: localStorage.getItem("dkcbb:999001") !== null, mine: localStorage.getItem("dkcbb-pf:" + dg) === mine && mine !== null,
             msg: document.getElementById("buildStatus").textContent, note: /Closing the tab after a slate/.test(document.getElementById("stepBank").textContent) };
  });
  check("clear old slates: asks with the count and space, removes another slate's bank / cut / portfolios / entries / scan, keeps this slate's and the settings; a line under Clear bank",
        co.asked.length === 1 && /Remove 1 old slate.+about [\d.]+ MB/.test(co.asked[0]) && co.gone && co.settings && co.mine && /Cleared 1 old slate/.test(co.msg) && co.note, JSON.stringify(co));
  await pg.evaluate(() => localStorage.removeItem("dkcbb:999001"));
  // Max contests per lineup (3 by default): unique within a contest, a lineup in at most 3; the builder offers only
  // lineups under the max elsewhere; the export refuses only a lineup twice in one contest
  check("max contests per lineup: 10 by default (2026-12-07; 3 before), and the build records it", await pg.evaluate(() => { const x = document.getElementById("maxUse"), v0 = x.value; x.value = "3"; const b3 = buildDoc().pick.maxUse; x.value = v0; return x.defaultValue === "10" && b3 === 3 && buildDoc().pick.maxUse === maxUses(); }));
  await pg.fill("#maxUse", "3");
  await pg.click("#pfRun");
  await pg.waitForFunction(() => /Portfolios from|failed/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  const mcu = await pg.evaluate(() => { const use = {}, within = Object.keys(PF).every(k => new Set(PF[k]).size === PF[k].length);
    Object.values(PF).forEach(v => v.forEach(bi => { use[bi] = (use[bi] || 0) + 1; }));
    return { within, max: Math.max(...Object.values(use)), msg: document.getElementById("cutStatus").textContent }; });
  check("max contests per lineup: unique within each contest, no lineup in more than 3, said so", mcu.within && mcu.max <= 3 && /each lineup in at most 3 contests/.test(mcu.msg), JSON.stringify(mcu));
  await pg.click('button[data-review="197791874"]');
  await pg.waitForFunction(() => BP && BP.review === "197791874");
  check("max contests per lineup: the builder offers only lineups under the max in the other contests", await pg.evaluate(() => {
    const other = {}; Object.keys(PF).forEach(k => { if (k !== "197791874") PF[k].forEach(bi => { other[bi] = (other[bi] || 0) + 1; }); });
    return BP.idx.every(bi => (other[bi] || 0) < 3); }));
  // Max exposure, night %: 60 by default; at 40, no unlocked player in more than 40% of the night's entries across every contest
  check("night cap: 60% by default", await pg.evaluate(() => document.getElementById("maxNight").defaultValue === "60"));
  await pg.fill("#maxNight", "40");
  await pg.click("#pfRun");
  await pg.waitForFunction(() => /Portfolios from|failed/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  const nc = await pg.evaluate(() => { const c = {}; let n = 0;
    Object.values(PF).forEach(v => v.forEach(bi => { n++; BANK.lineups[bi].ids.forEach(id => { if (!state.lock[id]) c[id] = (c[id] || 0) + 1; }); }));
    return { n, max: Math.max(0, ...Object.values(c)), lim: nightLimit(), night: nightEntries() }; });
  check("night cap: at 40%, no unlocked player past 40% of the night's entries", nc.n > 0 && nc.max <= nc.lim && nc.lim === Math.max(1, Math.floor(0.4 * nc.night + 1e-9)), JSON.stringify(nc));
  // Locks apply to: draws only by default (a locked player capped like the rest in the fill), with a note naming each
  // locked player's share of the night; "Draws and fill" exempts him again
  const lk0 = await pg.evaluate(() => { const c = {}; BANK.lineups.forEach(L => L.ids.forEach(id => { c[id] = (c[id] || 0) + 1; }));
    const top = Object.keys(c).sort((a, b) => c[b] - c[a])[0]; state.lock = { [top]: 1 }; save(); return { top, sel: document.getElementById("lockFill").value }; });
  await pg.click("#pfRun");
  await pg.waitForFunction(() => /Portfolios from|failed/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  const lk1 = await pg.evaluate(top => { const used = nightUsed(null); return { share: used[top] || 0, lim: nightLimit(), note: document.getElementById("cutStatus").textContent }; }, lk0.top);
  check("locks apply to draws only by default: a locked player capped like the rest in Fill, and the note names his share tonight",
        lk0.sel === "draws" && lk1.share <= lk1.lim && /1 locked player capped like the rest in the fill \(Locks apply to: draws only\): .+ \d+% tonight/.test(lk1.note), JSON.stringify([lk0, lk1]));
  await pg.selectOption("#lockFill", "fill");
  await pg.click("#pfRun");
  await pg.waitForFunction(() => /Portfolios from|failed/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  const lk2 = await pg.evaluate(() => ({ note: document.getElementById("cutStatus").textContent, kept: state.lockFill }));
  check("locks apply to draws and fill: the note says he's exempt from the caps, and the setting is kept with the slate",
        /1 locked player is exempt from the caps \(Locks apply to: draws and fill\)/.test(lk2.note) && lk2.kept === "fill", JSON.stringify(lk2));
  await pg.selectOption("#lockFill", "draws");
  await pg.evaluate(() => { state.lock = {}; save(); renderPlayers(); });
  // C4: a short set completes itself: at 20% exposure a 5-entry contest allows each player once (disjoint); Fill relaxes
  // ONE cap a step at a time (core, then exposure to 70%; never the night cap) and says so; the one-line status names it
  await pg.fill("#maxNight", "100"); await pg.fill("#maxExpo", "20");
  await pg.click("#pfRun");
  await pg.waitForFunction(() => /Portfolios from|failed/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  const c4 = await pg.evaluate(() => { const st = document.getElementById("cutStatus").textContent, five = PF["197791874"] || [], cnt = {};
    five.forEach(bi => BANK.lineups[bi].ids.forEach(id => { cnt[id] = (cnt[id] || 0) + 1; }));
    const sb = document.querySelector('#strandBox .strandAdd[data-cid="197791874"]');
    return { n: five.length, relaxed: /relaxed to \d+% to fill \d+ slot/.test(st), oneLine: /^Filled \d+ of \d+ entries[^]*relaxed to/.test(st), maxUse: Math.max(...Object.values(cnt)), st: st.slice(0, 300),
             strand: !!sb && !$("strandBox").hidden }; });
  check("fill completes itself: short at 20% exposure, it relaxes one cap a step at a time (to 70% at most) and says so in the one-line status; the 5-entry contest fills, or what's left open gets the stranded-seat line (random pool)",
        c4.relaxed && c4.oneLine && (c4.n === 5 || (c4.n === 4 && c4.strand)) && c4.maxUse <= DKSimLimit(0.7, 5), JSON.stringify(c4));
  const und = await pg.evaluate(() => { renderUnder(); const u = underExposed(), t = document.getElementById("fillUnder").textContent;
    const ok = !u || ["p", "st", "pr"].every(k => u[k].every(x => x.want >= 0.2 && x.want - x.have >= 0.15 - 1e-9));
    return { has: !!u, ok, t: t.slice(0, 200), shown: !u || (["p", "st", "pr"].some(k => u[k].length) ? /^Under-exposed against the top tenth by sim value/.test(t) : t === "") }; });
  check("fill: the Under-exposed list (players, team stacks, pairs held 15+ points under their share of the top tenth by sim value)", und.has && und.ok && und.shown, JSON.stringify(und));
  await pg.fill("#maxExpo", "60"); await pg.fill("#maxNight", "40");
  await pg.fill("#maxNight", "60");
  // contest profiles (2026-11-24): each contest recognised by name and size, overridable per slate, filled for its job
  const pr0 = await pg.evaluate(() => {
    const by = id => slate.contests.find(c => String(c.id) === id), late = (size, name) => profileAuto({ name: name || "CBB Late Add", size });
    const kotb = slate.contests.find(c => /King of the Bracket Qualifier/.test(c.name) && c.size >= 10);
    return { puj: profileOf(by("197791872")), and1: profileOf(by("197791874")), qj: profileOf(by("197791875")), dime: profileOf(by("197873654")),
             q: profileOf(kotb), ticket: !!kotb.ticket && JSON.stringify(kotb.payouts) === JSON.stringify([[1, 1, kotb.prizes]]),
             late: [late(50), late(300), late(1000)], du: profileOf(slate.contests.find(c => c.name === "CBB $5 Double Up" && c.size === 46)),
             named: [late(118, "CBB $500 High Five [Single Entry]"), late(59, "CBB High Five"), late(45, "CBB $300 Big Five [3 Entry Max]"), late(26, "CBB $750 Full Court Press [2 Entry Max]")],
             // under 100 is small whatever the name (2026-12-07 bug fix): a $75 And-One capped at 89 is the flagship profile and in the
             // small group; a full-size And-One, the High Five at 118 and the Pull Up Jumper are not; a missing size keeps the name rules
             sub: [[89, "CBB $75 And-One"], [1189, "CBB $1K And-One"], [118, "CBB $500 High Five [Single Entry]"], [80, "CBB $4K Pull Up Jumper [$1K to 1st]"], [0, "CBB $75 And-One"], [60, "CBB $100 Dime Time"]]
               .map(([size, name]) => late(size, name) + "/" + isSmallC({ name, size })),
             fc: [fieldClass({ id: 1, name: "CBB $500 High Five [Single Entry]", size: 118 }), fieldClass(kotb), fieldClass({ id: 2, name: "CBB $300 Big Five [3 Entry Max]", size: 45 }),
                  fieldClass({ id: 3, name: "CBB Late Add", size: 40 }), fieldClass(by("197791872")), fieldClass(by("197791874"))] };
  });
  check("profiles: recognised by name (Pull Up Jumper flagship; And-One, Quarter Jukebox, Dime Time and, from 2026-12-07, the High Five main; the small group, qualifiers / satellites on a ticket table, the Big Five, the Full Court Press and anything under 100 whatever its name (a $75 And-One capped at 89, from the 2026-12-07 fix), the flagship's field and fill) and a late add by size (<800 flagship, 800+ main)",
        pr0.puj === "flagship" && pr0.and1 === "main" && pr0.qj === "main" && pr0.dime === "main" && pr0.q === "flagship" && pr0.ticket &&
        JSON.stringify(pr0.late) === JSON.stringify(["flagship", "flagship", "main"]) && pr0.du === "flagship" &&
        JSON.stringify(pr0.named) === JSON.stringify(["main", "flagship", "flagship", "flagship"]) &&
        JSON.stringify(pr0.sub) === JSON.stringify(["flagship/true", "main/false", "main/false", "flagship/false", "main/false", "flagship/true"]) &&
        JSON.stringify(pr0.fc) === JSON.stringify(["main", "flagship", "flagship", "flagship", "flagship", "main"]), JSON.stringify(pr0));
  const pr1 = await pg.evaluate(() => {
    renderProfiles();
    const rowsP = [...document.querySelectorAll("#profList .prow")].map(r => r.dataset.cid), sel = document.querySelector('#profList select[data-cid="197791874"]');
    const first = rowsP[0], sum = $("profSum").textContent, stat = (document.querySelector('#profList .prow[data-cid="197791872"] .pstat') || {}).textContent || "", joint = ($("profJoint") || {}).textContent || "";
    sel.value = "qualifier"; sel.dispatchEvent(new Event("change", { bubbles: true }));
    const over = profileOf(slate.contests.find(c => String(c.id) === "197791874")), kept = (store(profKey()) || {})["197791874"];
    const sel2 = document.querySelector('#profList select[data-cid="197791874"]'); sel2.value = ""; sel2.dispatchEvent(new Event("change", { bubbles: true }));
    return { rowsP, first, sum, stat, joint, over, kept, back: profileOf(slate.contests.find(c => String(c.id) === "197791874")), keptAfter: (store(profKey()) || {})["197791874"] || null };
  });
  check("profiles screen: each entered contest with its recognised profile (the flagship first) and a dropdown; an override is kept for the slate and Auto puts it back; after a fill each flagship shows its top-1% coverage and P(1st) (a top-half random draw since 2026-11-28; no joint pick)",
        pr1.rowsP.length === 3 && pr1.first === "197791872" && /^Contest profiles: Flagship \(best first, own payout; the PUJ with an And-One draw\) 1 · Main \(best first\) 2$/.test(pr1.sum) && /^Top 1%: \d+\.\d% of nights · P\(1st\) \d+\.\d% with your 1 \(a random draw from the top half; the pick's nights, in-sim\)$/.test(pr1.stat) &&
        pr1.joint === "" &&
        pr1.over === "qualifier" && pr1.kept === "qualifier" && pr1.back === "main" && pr1.keptAfter === null, JSON.stringify(pr1));
  // the flagships' joint coverage: the PUJ and the High Five picked together on the same nights; the first pick is the
  // (contest, lineup) reaching its top 1% on the most nights; the joint mask is the union of each set's own top-1% nights
  const jt = await pg.evaluate(() => {
    const cs2 = ["197791872", "197791877"].map(id => slate.contests.find(x => String(x.id) === id)), pool = finalIdx().map(bi => BANK.lineups[bi]), seed = 12345;
    const sims = cs2.map(c => DKSim.simulate(Object.assign(ctx(), { random: DKSim.seeded(seed) }), pool, fieldFor(c), fieldDoc.z, c, 2, 1000));
    const ns = [2, 1], o = Object.assign(pickRules(2), { minUnique: 1 }), r = DKSim.pickJoint(ctx(), o, pool, sims, cs2, ns);
    let want = null, wv = -Infinity;
    cs2.forEach((c, ci) => { const b = DKSim.builder(sims[ci], c), z = new Uint8Array(1000); for (let k = 0; k < pool.length; k++) { const sc = b.score(k, z), v = sc.joint * 1e9 + sc.value; if (v > wv) { wv = v; want = ci + ":" + k; } } });
    const firstPick = (() => { for (let ci = 0; ci < 2; ci++) if (r.into[ci].length && (ci + ":" + r.into[ci][0]) === want) return want; return "none"; })();
    const masks = r.builders.map(b => b.cover1()), uni = masks[0].map((v, a) => v || masks[1][a] ? 1 : 0), same = uni.every((v, a) => v === r.covered[a]);
    const jc = r.covered.reduce((t, v) => t + v, 0) / 1000, own = r.builders.map(b => b.coverage().top1);
    return { sizes: r.into.map(x => x.length), want, firstPick, same, jc, own };
  });
  check("flagships: joint top-1% coverage picks the PUJ and the High Five together (the first pick the most top-1% nights alone); the joint nights are the union of each set's (" + (100 * jt.jc).toFixed(1) + "% of nights, each alone " + jt.own.map(x => (100 * x).toFixed(1) + "%").join(" / ") + ")",
        JSON.stringify(jt.sizes) === "[2,1]" && jt.firstPick === jt.want && jt.same && jt.jc >= Math.max(...jt.own) - 1e-12, JSON.stringify(jt));
  // the main contests: And-One, Quarter Jukebox and Dime Time each filled by its own Max ROI (no shared block); a lineup
  // in up to 3 contests (the flagships' included) under the night cap; a test idea only in Dime Time. A qualifier
  // (winner-take-all) against the chalk field, its lineups' own sum shown against that field's median.
  // a fill that throws partway (2026-12-08 bug fix): the portfolios go back to the set before the fill (in memory and as saved),
  // Export DK entries is off, and a red line names the error and says nothing changed; the next fill completes as usual
  const ff0 = await pg.evaluate(() => {
    const sim0 = DKSim.simulate; let k = 0;
    DKSim.simulate = function () { if (++k === 3) { DKSim.simulate = sim0; throw new Error("forced partway"); } return sim0.apply(this, arguments); };
    $("pfExport").disabled = false;
    return { pf: JSON.stringify(PF), saved: JSON.stringify(store("dkcbb-pf:" + slate.draft_group_id)), n: Object.values(PF).reduce((t, v) => t + v.length, 0) };
  });
  await pg.click("#pfRun");
  await pg.waitForFunction(() => /Portfolios from|failed/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  const ff1 = await pg.evaluate(() => ({ pf: JSON.stringify(PF), saved: JSON.stringify(store("dkcbb-pf:" + slate.draft_group_id)), exp: $("pfExport").disabled,
    st: $("cutStatus").textContent, red: !!document.querySelector("#cutStatus .bad"), undo: JSON.stringify(store(undoKey())) }));
  check("a fill that throws partway: the portfolios as before it (in memory and saved; " + ff0.n + " entries), Export DK entries off, a red line naming the error and saying nothing changed",
        ff0.n > 0 && ff1.pf === ff0.pf && ff1.saved === ff0.saved && ff1.undo === ff0.pf && ff1.exp === true && ff1.red &&
        /^Fill failed: forced partway\. Nothing changed: your portfolios are as they were before this fill\. Export DK entries is off until a fill completes\.$/.test(ff1.st), JSON.stringify([ff0.n, ff1.exp, ff1.red, ff1.st, ff1.pf === ff0.pf, ff1.saved === ff0.saved]));
  const blk0 = await pg.evaluate(() => {
    const keep = {}; document.querySelectorAll("#entriesBox input[data-cid]").forEach(i => { keep[i.dataset.cid] = i.value; });
    const set = (cid, v) => { const i = document.querySelector('#entriesBox input[data-cid="' + cid + '"]'); i.value = String(v); };
    set("197791874", 4); set("197791875", 4); set("197873654", 3); set("197873655", 2);
    const g = Object.entries(ideaCounts(finalIdx())).sort((a, b) => a[1] - b[1]).map(x => x[0]).find(x => !/Variants of the top/.test(x));   // the smallest idea
    const po = store(profKey()) || {}; po["197873654"] = "lab"; store(profKey(), po);      // Dime Time defaults to main since 2026-12-03: set to Lab by hand to test the lab path
    BANK.test = { [g]: true }; bankSaveState(); renderBank(); renderEntries(); QUAL_CHALK_N = 60;     // the qualifier's chalk batch: 60 here, for time
    // candidate (i) of the 2026-12-07 one-off (D 0): keep the fill's error (message and stack) if this fill throws; the page shows
    // only "Pick failed: <message>" in the status line
    window.__fillErr = null; const pp0 = pickPortfolios;
    pickPortfolios = function () { return pp0.apply(this, arguments).catch(e => { window.__fillErr = { message: String(e && e.message), stack: String(e && e.stack).slice(0, 1500) }; pickPortfolios = pp0; throw e; }).then(r => { pickPortfolios = pp0; return r; }); };
    return { keep, g, pf: JSON.stringify(PF), maxUse: $("maxUse").value, bankN: BANK.lineups.length };
  });
  await pg.fill("#maxUse", "3");
  await pg.click("#pfRun");
  await pg.waitForFunction(() => /Portfolios from|failed/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  const blk = await pg.evaluate(g => {
    QUAL_CHALK_N = 200;
    const A = PF["197791874"] || [], Q = PF["197791875"] || [], D = PF["197873654"] || [], st = document.getElementById("cutStatus").textContent;
    const uses = {}; Object.values(PF).forEach(v => v.forEach(bi => { uses[bi] = (uses[bi] || 0) + 1; }));
    const testIn = bi => lineupGroups(bi).includes(g), used = nightUsed(null), lk = fillLock();
    const flag = (PF["197791872"] || []).concat(PF["197791877"] || []);
    return { A: A.length, Q: Q.length, D: D.length, testOut: !A.concat(Q, flag).some(testIn), maxUses: Math.max(...Object.values(uses)),
             nightMax: Math.max(...Object.keys(used).filter(id => !lk[id]).map(id => used[id])), nightLim: nightLimit(),
             own: /\$1\.25K And-One \[Main \(best first\)\]: \d of 4/.test(st) && /Quarter Jukebox \[Main \(best first\)\]: \d of 4/.test(st) && /Dime Time \[Just \$0\.10!\] \[Main · lab\]: \d of 3/.test(st),
             lab: (document.querySelector('#profList .prow[data-cid="197873654"] .pstat') || {}).textContent || "",
             ...passes(), shut: dimeShut(),
             failed: /failed/.test(st) ? { status: st.slice(0, 1500), err: window.__fillErr } : null };
    /* the caps can bind on this fixture (2026-12-09; DK_PAGE_SEED=957303055, 116449243, 53): its night is small, and the small
       group is filled on its own (2026-12-07), so the main pass's night cap is 60% of its 13 entries = 7 (not the night's 9)
       and a lineup's Max contests counts each pass apart. Best first puts the same few players in the mains, so a later
       main can come up short, Dime Time (the smallest stake, filled last) even empty. That is the caps working, not a fill
       bug, where the page names the cap that stopped it; a short count is accepted only then. */
    function passes() {
      const small = k => isSmallC(slate.contests.find(c => String(c.id) === k) || {}), keys = Object.keys(PF);
      const big = keys.filter(k => !small(k)), sm = keys.filter(small), lk = fillLock();
      const f0 = FILL_SCOPE; FILL_SCOPE = c => !isSmallC(c); const lim1 = nightLimit(); FILL_SCOPE = f0;
      const tally = ks => { const u = {}, c = {}; ks.forEach(k => PF[k].forEach(bi => { u[bi] = (u[bi] || 0) + 1; BANK.lineups[bi].ids.forEach(id => { if (!lk[id]) c[id] = (c[id] || 0) + 1; }); })); return [u, c]; };
      const [u1, c1] = tally(big), [u2] = tally(sm), mx = o => Math.max(0, ...Object.values(o));
      const seg = re => { const m = st.match(re); return m ? { n: +m[1], said: !!m[2] } : null; };
      return { lim1, night1: mx(c1), uses1: mx(u1), uses2: mx(u2),
               segA: seg(/\$1\.25K And-One \[Main \(best first\)\]: (\d) of 4(?: \([^)]*\))?(, short: [^;]*?(?:stops it|runs out under the caps together))?/),
               segQ: seg(/Quarter Jukebox \[Main \(best first\)\]: (\d) of 4(?: \([^)]*\))?(, short: [^;]*?(?:stops it|runs out under the caps together))?/),
               segD: seg(/Dime Time \[Just \$0\.10!\] \[Main · lab\]: (\d) of 3(?: \([^)]*\))?(, short: [^;]*?(?:stops it|runs out under the caps together))?/) };
    }
    // Dime Time empty: recomputed from the portfolios, not read off the page's fill. Every kept lineup still under Max contests
    // after the main pass's other contests holds a player already at that pass's night cap (his room 0), and the page says
    // the night cap stops it
    function dimeShut() {
      const lk = fillLock(), f0 = FILL_SCOPE; FILL_SCOPE = c => !isSmallC(c); const lim1 = nightLimit(); FILL_SCOPE = f0;
      const before = Object.keys(PF).filter(k => k !== "197873654" && !isSmallC(slate.contests.find(c => String(c.id) === k) || {}));
      const cnt = {}, u = {};
      before.forEach(k => PF[k].forEach(bi => { u[bi] = (u[bi] || 0) + 1; BANK.lineups[bi].ids.forEach(id => { cnt[id] = (cnt[id] || 0) + 1; }); }));
      const free = finalIdx().filter(bi => (u[bi] || 0) < maxUses() && !BANK.lineups[bi].ids.some(id => !lk[id] && (cnt[id] || 0) >= lim1)).length;
      return { free, night: /Dime Time \[Just \$0\.10!\] \[Main · lab\]: 0 of 3, short: [^;]*\bnight\b/.test(st) };
    }
  }, blk0.g);
  if (blk.failed) console.log("FILL FAILED at the main-contests check (2026-12-07 candidate (i)): " + JSON.stringify(blk.failed));
  // each main full, or short with the page naming the cap that stopped it (And-One and Quarter Jukebox at least 1); Dime Time
  // empty only where the night cap provably leaves it no lineup
  const dimeOut = blk.D === 0 && blk.shut.free === 0 && blk.shut.night;
  const fullOr = (s, k, n) => !!s && s.n === k && (k === n || s.said);
  check("main contests: And-One and Quarter Jukebox each best first by board value (2026-12-04; top-half random before), Dime Time by its own Max ROI; each full or short only where the page names the cap that stops it (Dime Time empty only where the main pass's night cap leaves it no kept lineup, 2026-12-09); a lineup in up to 3 contests in each pass (the small group apart since 2026-12-07); a test idea never outside Dime Time; no player past the night cap (the main pass's own, and the night's)",
        fullOr(blk.segA, blk.A, 4) && blk.A >= 1 && fullOr(blk.segQ, blk.Q, 4) && blk.Q >= 1 && fullOr(blk.segD, blk.D, 3) && (blk.D >= 1 || dimeOut) &&
        blk.own && blk.testOut && blk.uses1 <= 3 && blk.uses2 <= 3 && blk.night1 <= blk.lim1 && blk.nightMax <= blk.nightLim && /^Test ideas: /.test(blk.lab), JSON.stringify(blk));
  if (PAGE_SEED === 957303055) check("main contests, pinned DK_PAGE_SEED=957303055: Dime Time 0 of 3, every kept lineup under Max contests holding a player at the main pass's night cap (7 of 13), the status naming the night cap",
                                     dimeOut && blk.lim1 === 7, JSON.stringify(blk));
  const chk = await pg.evaluate(async () => {      // the chalk batch: near the top projections (above the kept pool on projection and ownership)
    const n0 = QUAL_CHALK_N, noise = QUAL_NOISE; QUAL_CHALK_N = 60;
    const L = await qualChalk(), med = a => { const v = a.slice().sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; };
    const pj = ids => ids.reduce((t, id) => t + proj(byId(id)), 0), kept = finalIdx().map(bi => BANK.lineups[bi].ids);
    return { def: n0, noise, n: L.length, projC: med(L.map(x => pj(x.ids))), projK: med(kept.map(pj)), ownC: med(L.map(x => ownSum(x.ids))), ownK: med(kept.map(ownSum)),
             legal: L.every(x => x.ids.length === 8 && x.ids.every(id => usable(byId(id)))) };
  });
  check("qualifier chalk batch: 200 by default at low noise (0.15), no leverage or rules; its lineups project above the kept pool's and own more (" + Math.round(chk.ownC) + "% vs " + Math.round(chk.ownK) + "%)",
        chk.def === 200 && chk.noise === 0.15 && chk.n >= 30 && chk.legal && chk.projC > chk.projK && chk.ownC > chk.ownK, JSON.stringify(chk));
  const bankN0 = await pg.evaluate(() => ({ n: BANK.lineups.length, keep: CUT && CUT.keep ? CUT.keep.length : null }));
  // the qualifier is a flagship by default from 2026-12-07 (the small group); set by hand here, the qualifier fill as before
  await pg.evaluate(() => { const o = store(profKey()) || {}; o["197873655"] = "qualifier"; store(profKey(), o); });
  const mnQ = await pg.evaluate(() => { const v = $("maxNight").value; $("maxNight").value = ""; QUAL_CHALK_N = 60; return v; });   // the fixture's 15-entry night: the cap can shut the qualifier out
  await pg.click("#pfRun");
  await pg.waitForFunction(() => /Portfolios from|failed/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  await pg.evaluate(v => { $("maxNight").value = v; QUAL_CHALK_N = 200; }, mnQ);
  const qf = await pg.evaluate(() => {
    const q = slate.contests.find(c => String(c.id) === "197873655"), m = slate.contests.find(c => String(c.id) === "197791874"), F = fieldOf();
    const stat = (document.querySelector('#profList .prow[data-cid="197873655"] .pstat') || {}).textContent || "", nm = (document.querySelector('#profList .prow[data-cid="197873655"] .pname') || {}).textContent || "";
    const fq = fieldFor(q), fm = fieldFor(m), dup = fq.length - new Set(fq.map(L => L.slice().sort().join())).size;
    return { prof: profileOf(q), wta: JSON.stringify(q.payouts) === JSON.stringify([[1, 1, q.prizes]]), n: (PF["197873655"] || []).length, size: fq.length === fm.length,
             medQ: fieldOwnMedian(fq), medM: fieldOwnMedian(fm), dup, stat, nm, pstats: PROF_STATS["197873655"],
             msg: (document.getElementById("cutStatus").textContent.match(/Qualifier Satellite \[[^;]*/) || [""])[0], ns: entriesN()["197873655"],
             note: ($("profQual") || {}).textContent || "", inBank: (PF["197873655"] || []).filter(bi => (BANK.tags[bi] || []).includes("Qualifier chalk")).length,
             chalkKept: (PF["197873655"] || []).filter(bi => (BANK.tags[bi] || []).includes("Qualifier chalk") && CUT && CUT.keep.includes(bi)).length,
             cut: !!(CUT && CUT.keep), bankN: BANK.lineups.length, keepN: CUT && CUT.keep ? CUT.keep.length : null };
  });
  check("qualifier: winner-take-all (one ticket to 1st), simulated against the chalk field (the slate's field reweighted to its top fifth by DraftKings average: a higher own-sum median, repeated lineups); Max ROI from the chalk batch and the kept pool; its lineups' own sum against that median, P(1st), and where they came from; a chosen chalk lineup joins the bank, not the kept pool, the cut kept; the assumed-style note",
        qf.prof === "qualifier" && qf.wta && qf.n === 2 && qf.size && qf.medQ > qf.medM && qf.dup > 0 && /winner-take-all \(1 ticket\)/.test(qf.nm) && !/assumed/.test(qf.nm) &&
        /^Own sum \d+% \/ \d+% vs the chalk field's median \d+% · P\(1st\) \d+\.\d% \(fresh nights, in-sim\) · \d from the chalk batch, \d from the kept pool$/.test(qf.stat) &&
        qf.pstats.chalk + qf.pstats.kept === 2 && qf.inBank === qf.pstats.chalk && qf.chalkKept === 0 && qf.cut && qf.keepN === bankN0.keep && qf.bankN >= bankN0.n && qf.bankN <= bankN0.n + qf.pstats.chalk &&
        /^The qualifier field is a chalk style at 35% chalk lineups, refit 2026-11-28 from the real qualifier fields \(was 80%; PROVISIONAL, reviewed at 10 more/.test(qf.note), JSON.stringify(qf));
  // the bank's test toggle on an idea row: one tap marks it (kept with the bank), another clears it
  const tt = await pg.evaluate(g => {
    showStep("bank"); renderBank();
    const btn = () => document.querySelector('#bankBox button[data-test="' + CSS.escape(g) + '"]');
    const on0 = btn().getAttribute("aria-pressed"); btn().click(); const off = !BANK.test[g] && btn().getAttribute("aria-pressed") === "false";
    btn().click(); const on = !!BANK.test[g] && bankUnpack(bankPack(BANK)).test[g] === true; showStep("fill");
    return { on0, off, on };
  }, blk0.g);
  check("bank: a test toggle on each idea row, kept with the bank", tt.on0 === "true" && tt.off && tt.on, JSON.stringify(tt));
  // the Swap step: the flagship's contest first
  const soP = await pg.evaluate(() => swapFlagFirst([{ name: "contest-standings-197791874.csv" }, { name: "contest-standings-197791877.csv" }, { name: "contest-standings-197791872.csv" }], f => swapCid(f.name)).map(f => swapCid(f.name)));
  check("swap step: the flagship profile's contests first in the order (the rest as they were)", JSON.stringify(soP) === JSON.stringify(["197791872", "197791874", "197791877"]), JSON.stringify(soP));
  await pg.evaluate(b => { BANK.test = {}; BANK.lineups.length = b.bankN; BANK.tags.length = b.bankN; delete BANK.tagRules["Qualifier chalk"]; if (CUT) { CUT.bankN = b.bankN; cutSave(); } bankSaveState(); renderBank(); Object.keys(b.keep).forEach(cid => { const i = document.querySelector('#entriesBox input[data-cid="' + cid + '"]'); if (i) i.value = b.keep[cid]; }); PF = JSON.parse(b.pf); pfSave(); renderEntries(); }, blk0);
  await pg.fill("#maxUse", blk0.maxUse);
  await pg.fill("#maxUse", "1");

  await pg.evaluate(() => { document.querySelectorAll("#bankBox input[data-tag]").forEach(x => { x.checked = true; }); });
  await pg.fill("#groupName", "Both ideas");
  await pg.click("#groupMake");
  check("groups: a grouped idea's tags fold away, counted", await pg.evaluate(() => {
    const d = document.querySelector('#bankBox details.fold[data-fold-group="Both ideas"]');
    return !!d && !d.open && d.querySelector("summary").textContent === "2 tags" && d.querySelectorAll("input[data-tag]").length === 2; }));
  check("groups: ticked tags merge into one idea in the bank table", (await pg.$$eval("#bankBox > table tr", r => r.length)) === 2 && /Both ideas/.test(await pg.textContent("#bankBox")) &&
        (await pg.evaluate(() => Object.values(BANK.groups).filter(g => g === "Both ideas").length)) === 2);
  await pg.fill("#cutKeep", "60"); await pg.fill("#cutNights", "200");
  await pg.click("#cutRun");
  await pg.waitForFunction(() => /^Cut |failed/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  const gk = await pg.evaluate(() => ({ kept: CUT.keep.length, n: BANK.lineups.length }));
  check("groups: the cut keeps the group's share as one idea", Math.abs(gk.kept - Math.round(gk.n * Math.min(1, 60 / gk.n))) <= 1, JSON.stringify(gk));
  await pg.click('button[data-review="197791874"]');
  await pg.waitForFunction(() => BP && BP.review === "197791874");
  await pg.click('#bpGroups button[data-group="Both ideas"]');
  const hl = await pg.evaluate(() => ({ rows: document.querySelectorAll("#bpTable tr.ingroup").length, first: document.querySelector("#bpTable tr:not(.picked)[data-k]").classList.contains("ingroup") }));
  check("groups: clicking an idea highlights its lineups and brings them to the top", hl.rows > 0 && hl.first, JSON.stringify(hl));
  await pg.click('[data-ungroup="Both ideas"]');
  check("groups: Ungroup splits it back", (await pg.$$eval("#bankBox > table tr", r => r.length)) === 3);
  // Tick all ungrouped ticks only the tags not in a group; Group with nothing ticked takes every ungrouped tag
  const gu = await pg.evaluate(() => {
    showStep("bank");
    const tags = [...document.querySelectorAll("#bankBox input[data-tag]")].map(x => x.dataset.tag);
    groupTags([tags[0]], "First");
    document.getElementById("groupTickAll").click();
    const ticked = [...document.querySelectorAll("#bankBox input[data-tag]:checked")].map(x => x.dataset.tag);
    document.querySelectorAll("#bankBox input[data-tag]").forEach(x => { x.checked = false; });
    document.getElementById("groupName").value = "Rest"; document.getElementById("groupMake").click();
    const rest = tags.slice(1).every(t => BANK.groups[t] === "Rest") && BANK.groups[tags[0]] === "First";
    const tip = document.getElementById("groupMake").title;
    groupTags(tags, null);
    return { tags, ticked, rest, tip, back: Object.keys(BANK.groups).length };
  });
  check("groups: Tick all ungrouped ticks only the ungrouped tags; Group with nothing ticked groups every ungrouped tag (and says so in its tooltip)",
        gu.tags.length >= 2 && JSON.stringify(gu.ticked) === JSON.stringify(gu.tags.slice(1)) && gu.rest && /nothing ticked/.test(gu.tip) && gu.back === 0, JSON.stringify(gu));
  // the step bar: Bank / Cut / Fill, one panel at a time, kept per slate; switching shows panels and touches nothing else
  const sb = await pg.evaluate(() => {
    const before = JSON.stringify([BANK.lineups.length, CUT && CUT.keep && CUT.keep.length, PF]), seen = {};
    showStep(null);
    ["bank", "cut", "fill"].forEach(st => { document.querySelector('#stepBar button[data-step="' + st + '"]').click();
      seen[st] = [...document.querySelectorAll("section.step")].filter(x => !x.hidden).map(x => x.dataset.step).join(",") + "|" + document.querySelector("#stepBar button[aria-pressed=true]").dataset.step; });
    const kept = JSON.parse(localStorage.getItem(key())).step === undefined, labels = [...document.querySelectorAll("#stepBar button")].map(b => b.textContent);
    const bankHas = ["bankDraw", "bankN", "ruleList", "bankCheck", "bankBox", "levW"].every(id => document.getElementById(id) && document.getElementById(id).closest("#stepBank"));
    const cutHas = ["cutRun", "cutKeep", "varRun", "entriesFile"].every(id => document.getElementById(id).closest("#stepCut"));
    const fillHas = ["pfRun", "maxExpo", "entriesBox", "nb", "classic3"].every(id => document.getElementById(id).closest("#stepFill"));
    const order = [...document.querySelectorAll("#stepFill, #newsBox, #scanBox, #teamBar, #playersSec")].map(x => x.id);
    const last = document.getElementById("playersSec").compareDocumentPosition(document.getElementById("stepFill")) & Node.DOCUMENT_POSITION_PRECEDING;
    const after = JSON.stringify([BANK.lineups.length, CUT && CUT.keep && CUT.keep.length, PF]);
    document.querySelector('#stepBar button[data-step="fill"]').click();      // a second tap closes it
    const closed = stepNow() === null && [...document.querySelectorAll("section.step")].every(x => x.hidden) && !document.querySelector("#stepBar button[aria-pressed=true]");
    // Quick sim (2026-11-24): a 5th tab holding Quick lineup / Quick sim / the count / the contest; nothing else between the tabs and step 1 but the page's status line
    const quickHas = ["quickRun", "quickSim", "quickN", "quickContest", "quickBox"].every(id => document.getElementById(id).closest("#stepQuick")), quickClosed = document.getElementById("stepQuick").hidden;
    const between = []; for (let e = document.getElementById("stepBar").parentElement.nextElementSibling; e && e.id !== "stepBank"; e = e.nextElementSibling) between.push(e.id);
    document.querySelector('#stepBar button[data-step="quick"]').click(); const qOpen = !document.getElementById("stepQuick").hidden && document.getElementById("stepBank").hidden; showStep(null);
    return { seen, kept, labels, bankHas, cutHas, fillHas, order, last: !!last, same: before === after, dflt: stepNow(), closed, quickHas, quickClosed, between, qOpen };
  });
  check("step bar: a 5th tab, Quick sim (after Swap), holds Quick lineup, Quick sim, the count and the contest; closed by default; nothing between the tabs and step 1 but the page's status",
        sb.labels[4] === "Quick sim" && sb.labels.length === 5 && sb.quickHas && sb.quickClosed && JSON.stringify(sb.between) === JSON.stringify(["cutStatus"]) && sb.qOpen, JSON.stringify(sb));
  check("step bar: Bank / Cut / Fill show one panel each (kept with the slate), with live counts; switching leaves the bank, cut and picks alone; none open by default and a second tap closes (2026-11-23)",
        sb.seen.bank === "bank|bank" && sb.seen.cut === "cut|cut" && sb.seen.fill === "fill|fill" && sb.kept && sb.closed && /^Bank [\d,]+$/.test(sb.labels[0]) && /^Cut [\d,]+ kept$/.test(sb.labels[1]) && /^Fill \d+\/\d+$/.test(sb.labels[2]) &&
        sb.same && sb.dflt === null, JSON.stringify(sb));
  check("layout: the Bank step holds the draw controls and the bank table, Cut the cut, Fill the fill and the builders; then the reading folds; Teams and Players last",
        sb.bankHas && sb.cutHas && sb.fillHas && JSON.stringify(sb.order) === JSON.stringify(["stepFill", "newsBox", "scanBox", "teamBar", "playersSec"]) && sb.last, JSON.stringify(sb));
  // Without: click a name in a lineup to hide every unpicked lineup with him; the chip brings them back; Auto-fill skips them
  await pg.click("#bpClear").catch(() => {});
  const pid = await pg.$eval("#bpTable tr:not(.picked)[data-k] .pn", e => e.dataset.pid);
  const totalRows = await pg.evaluate(() => BP.pool.length);
  await pg.click(`#bpTable tr:not(.picked)[data-k] .pn[data-pid="${pid}"]`);
  const wo = await pg.evaluate(id => ({ shown: [...document.querySelectorAll("#bpTable tr:not(.picked)[data-k]")].map(r => BP.pool[+r.dataset.k].ids),
    chip: !!document.querySelector(`#bpWithout [data-fkind="p"][data-fkey="${id}"]`), note: document.getElementById("bpWithout").textContent,
    left: BP.pool.filter(L => !L.ids.includes(id)).length }), pid);
  check("without: no lineup shown holds the player", wo.shown.length > 0 && wo.shown.every(ids => !ids.includes(pid)), wo.note);
  check("without: a chip with the hidden count", wo.chip && new RegExp((totalRows - wo.left) + " lineups? hidden").test(wo.note), wo.note);
  await pg.click("#bpAuto");
  await pg.waitForFunction(() => !/Auto-filling/.test(document.getElementById("bpStatus").textContent), null, { timeout: 120000 });
  check("without: Auto-fill leaves his lineups out", await pg.evaluate(id => BP.b.picked.length > 0 && BP.b.picked.every(k => !BP.pool[k].ids.includes(id)), pid));
  await pg.click(`#bpWithout [data-fkind="p"][data-fkey="${pid}"]`);
  check("without: the chip brings them back", await pg.evaluate(id => !bpFilt.p[id] && !document.querySelector("#bpWithout [data-fkind]"), pid));
  // the side panel: Players, Combos, Cores; a tap cycles with (only lineups with it) / without / off; counts in view and yours
  await pg.click("#bpClear").catch(() => {});
  const shownIds = () => pg.evaluate(() => [...document.querySelectorAll("#bpTable tr:not(.picked)[data-k]")].map(r => +r.dataset.k));
  const sp = await pg.$eval("#bpSideList .srow[data-key]", e => ({ key: e.dataset.key, view: +e.children[1].textContent }));
  check("panel: players listed with their lineups in view", sp.view === await pg.evaluate(id => BP.pool.filter(L => L.ids.includes(id)).length, sp.key), JSON.stringify(sp));
  await pg.click(`#bpSideList .srow[data-key="${sp.key}"]`);
  let ks = await shownIds();
  const brief = await pg.evaluate(() => ({ txt: (document.getElementById("bpBrief") || {}).textContent || "",
    n: BP.pool.map((L, k) => k).filter(k => !BP.b.picked.includes(k) && !bpHidden(k)).length }));
  check("panel: the filtered set's summary: count, average ROI, top 10%", new RegExp("Filtered: " + brief.n + " lineups?, average ROI [+-]\\d+%, top 10% \\d").test(brief.txt), JSON.stringify(brief));
  check("panel: tap once, only lineups with him", ks.length > 0 && await pg.evaluate(([ks, id]) => ks.every(k => BP.pool[k].ids.includes(id)), [ks, sp.key]) &&
        /with /.test(await pg.textContent("#bpWithout")));
  await pg.click(`#bpSideList .srow[data-key="${sp.key}"]`);
  ks = await shownIds();
  check("panel: again, only lineups without him", ks.length > 0 && await pg.evaluate(([ks, id]) => ks.every(k => !BP.pool[k].ids.includes(id)), [ks, sp.key]));
  await pg.click(`#bpSideList .srow[data-key="${sp.key}"]`);
  check("panel: again, off", await pg.evaluate(id => !bpFilt.p[id], sp.key));
  await pg.click('#bpSide [data-tab="pair"]');
  const pr = await pg.$eval("#bpSideList .srow[data-key]", e => e.dataset.key);
  await pg.click(`#bpSideList .srow[data-key="${pr}"]`);
  ks = await shownIds();
  check("panel: a combo with, only lineups holding both", ks.length > 0 && await pg.evaluate(([ks, pk]) => ks.every(k => pk.split("|").every(id => BP.pool[k].ids.includes(id))), [ks, pr]));
  await pg.click('#bpSide [data-tab="core"]');
  const cr = await pg.$eval("#bpSideList .srow[data-key]", e => e.dataset.key);
  await pg.click(`#bpSideList .srow[data-key="${cr}"]`);
  ks = await shownIds();
  check("panel: filters stack: a core with as well, only lineups on that core holding the combo", ks.length > 0 && await pg.evaluate(([ks, ck, pk]) => {
    const keys = DKSim.cores(ctx(), BP.pool);
    return ks.every(k => keys[k] === ck && pk.split("|").every(id => BP.pool[k].ids.includes(id)));
  }, [ks, cr, pr]) || (await pg.evaluate(() => document.querySelectorAll("#bpTable tr:not(.picked)[data-k]").length)) === 0);
  await pg.click('#bpWithout [data-fclear]');
  check("panel: Clear all", await pg.evaluate(() => !Object.keys(bpFilt.p).length && !Object.keys(bpFilt.pair).length && !Object.keys(bpFilt.core).length));
  await pg.click('#bpSide [data-tab="p"]');
  for (const q of [P[sp.key].name.split(" ").slice(-1)[0], P[sp.key].name.split(" ")[0], P[sp.key].name]) {     // last word, first name, full name
    await pg.fill("#bpSideQ", q);
    check("panel: search finds a player by \"" + q + "\"", (await pg.$$eval("#bpSideList .srow[data-key]", r => r.map(x => x.dataset.key))).includes(sp.key));
  }
  await pg.fill("#bpSideQ", "");
  // Max exposure in a small contest: rounded up at 5 entries or fewer, so 3 entries at 40% or 60% fill 3 of 3 (each
  // player in 2 at most) where floor would force them fully disjoint
  const small = await pg.evaluate(() => {
    const c = Object.assign({}, slate.contests.find(x => x.payouts)), pool = BANK.lineups.slice(0, 300).map(L => ({ ids: L.ids }));
    const sim = DKSim.simulate(nightsCtx(c), pool, fieldOf().field, fieldDoc.z, c, 3, 400);
    return [0.4, 0.6].map(p => { const r = DKSim.pick(ctx(), { n: 3, maxExpo: p, minUnique: 3, conds: [], maxCore: null }, pool, sim, c, 3), cnt = {};
      r.chosen.forEach(k => pool[k].ids.forEach(id => { cnt[id] = (cnt[id] || 0) + 1; }));
      // pick fills greedily and never backtracks: on a chalk-heavy random bank the first two can leave no third that
      // fits, so a short set passes only when no lineup in the pool fits beside them (each player in 2 at most, Min unique 3)
      const lim = DKSim.expoLimit(p, 3), stuck = r.chosen.length < 3 && !pool.some((L, k) => !r.chosen.includes(k) &&
        L.ids.every(id => (cnt[id] || 0) + 1 <= lim) && r.chosen.every(j => L.ids.filter(id => pool[j].ids.includes(id)).length <= 5));
      return { p, n: r.chosen.length, stuck, max: Math.max(...Object.values(cnt)), lim, big: DKSim.expoLimit(p, 20) }; });
  });
  const clean = await pg.evaluate(() => !Object.keys(state.cap).length && !Object.keys(state.lock).length);
  check("Max exposure in a small contest: 3 entries at 40% and at 60% fill 3 of 3 where 3 fit, each player in 2 at most (rounded up at 5 entries or fewer; 20 entries still floor)",
        clean && small.every(x => (x.n === 3 || x.stuck) && x.lim === 2 && x.max <= 2) && small[0].big === 8 && small[1].big === 12, JSON.stringify(small));
  // Max exposure binds hand adds: in this contest's set a player goes in at most its limit (DKSim.expoLimit)
  await pg.click("#bpClear").catch(() => {});
  const cap = await pg.evaluate(() => {
    const n = BP.o.n, lim = DKSim.expoLimit(BP.o.maxExpo, n), cnt = {};
    BP.pool.forEach(L => L.ids.forEach(id => { if (!state.lock[id]) cnt[id] = (cnt[id] || 0) + 1; }));
    const p = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
    const withP = BP.pool.map((L, k) => k).filter(k => BP.pool[k].ids.includes(p));
    return { n, lim, p, withP: withP.slice(0, lim + 1) };
  });
  for (const k of cap.withP.slice(0, cap.lim)) await pg.evaluate(k => bpAdd(k, true), k);    // forced: this check is about exposure
  const after = await pg.evaluate(c => ({ picked: BP.b.picked.length, btn: (() => { const tr = document.querySelector(`#bpTable tr[data-k="${c.withP[c.lim]}"]`);
    const b = tr && tr.querySelector("button");
    return b ? { text: b.textContent, title: b.title } : null; })() }), cap);
  check(`max exposure, hand adds: ${cap.lim} of ${cap.n} with the most-used player, then his lineups refuse`, after.picked === cap.lim && (!after.btn || after.btn.text === "Add anyway"),
    JSON.stringify(after));
  if (after.btn) check("max exposure, hand adds: the refusal says why, with Add anyway", after.btn.text === "Add anyway" && /his limit \d+/.test(after.btn.title), JSON.stringify(after.btn));
  await pg.evaluate(c => bpAdd(c.withP[c.lim]), cap);
  check("max exposure, hand adds: an add past the limit is refused", await pg.evaluate(c => BP.b.picked.length === c.lim, cap));
  const room = await pg.evaluate(id => { const r = document.querySelector(`#bpSideList .srow[data-key="${id}"]`); return r ? +r.children[3].textContent : null; }, cap.p);
  check("caps: the panel shows his room left (0 at his limit)", room === 0, String(room));
  if (after.btn) {
    await pg.click(`#bpTable tr[data-k="${cap.withP[cap.lim]}"] button.bpForce`);
    check("caps: Add anyway overrides", await pg.evaluate(c => BP.b.picked.length === c.lim + 1 && BP.b.picked.includes(c.withP[c.lim]), cap));
  }
  // Min unique and Max core block a hand add too (with the same override)
  await pg.click("#bpClear").catch(() => {});
  const mu = await pg.evaluate(() => {
    const mu = BP.o.minUnique || 1, keys = DKSim.cores(ctx(), BP.pool), K = BP.pool.length;
    let a = -1, b = -1;
    for (let i = 0; i < K && a < 0; i++) for (let j = i + 1; j < K; j++) {
      const sh = BP.pool[i].ids.filter(id => BP.pool[j].ids.includes(id)).length;
      if (8 - sh < mu) { a = i; b = j; break; }
    }
    const byCore = {}; keys.forEach((k, i) => (byCore[k] = byCore[k] || []).push(i));
    const lim = DKSim.coreLimit(BP.o, BP.o.n), many = Object.values(byCore).find(v => v.length > lim);
    return { a, b, mu, lim, many: many ? many.slice(0, lim + 1) : null };
  });
  if (mu.a >= 0) {
    await pg.evaluate(m => bpAdd(m.a, true), mu);
    check("caps: Min unique blocks a near-copy of a pick", await pg.evaluate(m => bpBlocks(m.b).some(x => /Min unique/.test(x)), mu));
    await pg.click("#bpClear").catch(() => {});
  }
  if (mu.lim && mu.many) {
    for (const k of mu.many.slice(0, mu.lim)) await pg.evaluate(k => bpAdd(k, true), k);
    check("caps: Max core blocks a core past its limit", await pg.evaluate(m => bpBlocks(m.many[m.lim]).some(x => /Max core/.test(x)), mu));
  }
  await pg.click("#bpClear").catch(() => {});
  await pg.click("#bpClear").catch(() => {});

  // Variants of the top: around the top kept lineups, each variant legal, sharing at least Players kept with its parent
  // and fewer than 7 with any lineup kept before; those that join are in the kept pool, tagged and grouped
  const vr = await pg.evaluate(async () => {
    if (!CUT || !CUT.keep) return { skipped: true };
    const keep0 = CUT.keep.slice(), n0 = BANK.lineups.length, r0 = CUT.variantRounds || 0;
    const def = { sets: $("varSets").value, M: $("varM").value, Mdis: $("varM").disabled, note: $("varSetsNote").textContent };
    document.getElementById("varN").value = "1"; document.getElementById("varK").value = "6"; varSetsSync();   // every 6-of-8 keep-set: 28 draws
    const six = { M: $("varM").value, note: $("varSetsNote").textContent };
    const msg = await runVariants();
    const added = CUT.keep.slice(keep0.length), sh = (a, b) => a.filter(id => b.includes(id)).length;
    const legal = added.every(i => { const L = BANK.lineups[i], rs = L.ids.map(byId);
      return L.ids.length === 8 && new Set(L.ids).size === 8 && rs.every(r => r && r.status !== "Out") && rs.reduce((t, r) => t + r.salary, 0) <= 50000; });
    const near = added.every(i => keep0.every(k => sh(BANK.lineups[k].ids, BANK.lineups[i].ids) < 7));
    const parent = added.every(i => { const m = /variant of #(\d+)/.exec(BANK.tags[i][0]); return m && sh(BANK.lineups[keep0[+m[1] - 1]].ids, BANK.lineups[i].ids) >= 5; });
    const grouped = added.every(i => lineupGroup(i) === "Variants of the top");
    // Lab e (2026-11-24): each variant's parent stored at creation (bank index, the tag's #N resolved) and in Save build; the round counted
    const vo = buildDoc().variant_of, link = added.every(i => { const m = /variant of #(\d+)/.exec(BANK.tags[i][0]); return BANK.lineups[i].parent === keep0[+m[1] - 1] && vo[i] === keep0[+m[1] - 1]; }),
          rounds = CUT.variantRounds === r0 + 1 && buildDoc().cut_state.variantRounds === r0 + 1;
    const row = document.querySelector('#ideaTable tr[data-idea="Variants of the top"]');
    return { def, six, each: CUT.variants.each, ks: CUT.variants.keepSets, msg, added: added.length, bankGrew: BANK.lineups.length - n0, legal, near, parent, grouped, link, rounds, bankN: CUT.bankN === BANK.lineups.length, tierA: !!CUT.board.tierA,
             res: document.getElementById("varResult").textContent, row: row ? [...row.cells].map(c => c.textContent) : null };
  });
  check("variants: the result line under the row (new, joined) and a Variants of the top row in the idea table, after the cut in Banked",
        new RegExp("^\\d+ new, " + vr.added + " joined$").test(vr.res || "") && vr.row && vr.row[1] === "after the cut" && +vr.row[3] === vr.added, JSON.stringify([vr.res, vr.row]));
  check("variants of the top: legal, near their parent (5+ of 8), none sharing 7+ with a kept lineup, in the kept pool, tagged and grouped; the scoreboard redone",
        !vr.skipped && vr.added === vr.bankGrew && vr.legal && vr.near && vr.parent && vr.grouped && vr.bankN && vr.tierA && vr.added > 0 && /^Variants of the top 1 by sim value /.test(vr.msg), JSON.stringify(vr));
  check("variants (Lab e): each variant stores its parent's bank index at creation (the tag's #N), carried in Save build's variant_of; the cut counts the rounds run",
        !vr.skipped && vr.added > 0 && vr.link && vr.rounds, JSON.stringify({ link: vr.link, rounds: vr.rounds, added: vr.added }));
  check("variants (C3): every K-of-8 keep-set is the default, 56 each at K 5 (Variants each follows K), and the run used every set once",
        vr.def && vr.def.sets === "all" && vr.def.M === "56" && vr.def.Mdis && vr.def.note === "Variants: every 5-of-8 keep-set, 56 each" &&
        vr.six.M === "28" && /every 6-of-8 keep-set, 28 each/.test(vr.six.note) && vr.each === 28 && vr.ks === "all" && /every keep-set, 28 draws each/.test(vr.msg), JSON.stringify(vr));
  // --- the slate scan ------------------------------------------------------------------------------------
  await pg.fill("#scanN", "20"); await pg.fill("#scanP", "20");
  await pg.click("#scanRun");
  await pg.waitForFunction(() => /^Scanned|failed/.test(document.getElementById("scanStatus").textContent), null, { timeout: 600000 });
  // players only (2026-11-24): no team or game stack batches, rows or tables; the plain batch stays as the baseline
  const sc = await pg.evaluate(() => ({ rows: SCAN.rows.length, plainN: SCAN.plainN, plainDrawn: SCAN.plain.drawn, players: SCAN.players.length,
    stackSections: [...document.querySelectorAll("#scanTable th[colspan]")].map(t => t.textContent).filter(t => /stacks/i.test(t)), stackBtns: document.querySelectorAll('#scanTable .scanBank[data-i]').length,
    msg: document.getElementById("scanStatus").textContent, note: document.querySelector("#scanAll .note").textContent }));
  check("slate scan: players only, no team or game stack rows, tables or Bank this buttons; the plain batch (Plain lineups, at least 100) is the players' baseline",
        sc.rows === 0 && sc.plainN === 100 && sc.plainDrawn === 100 && sc.players > 20 && !sc.stackSections.length && sc.stackBtns === 0 &&
        /^Scanned \d+ players \(20 lineups each\) against 100 plain lineups in/.test(sc.msg) && /Players only: the scan has no team or game stacks/.test(sc.note), JSON.stringify(sc));
  // fixed nights: the same scan again gives the same numbers and order
  const first = await pg.evaluate(() => SCAN.players.map(r => r.key + ":" + r.g_t1.toFixed(8)).join("|"));
  await pg.click("#scanRun");
  await pg.waitForFunction(() => /^Scanned|failed/.test(document.getElementById("scanStatus").textContent) && !document.getElementById("scanRun").disabled, null, { timeout: 600000 });
  check("slate scan: on the slate's own nights, a rerun repeats exactly (and shows the players' noise)",
        (await pg.evaluate(() => SCAN.players.map(r => r.key + ":" + r.g_t1.toFixed(8)).join("|"))) === first && (await pg.evaluate(() => /±/.test(document.getElementById("scanTable").textContent))));
  // the reads strip: the leverage players, each opening its game; the team rollup in a closed All scan rows fold
  const trd = await pg.evaluate(() => {
    const b = [...document.querySelectorAll("#scanTable .topread")], fold = document.getElementById("scanAll");
    const lev = b.filter(x => x.classList.contains("read-leverage")).length, wantLev = SCAN.players.filter(r => !r.thin && r.read === "leverage").length;
    let opened = true;
    if (b[0]) { b[0].click(); opened = view.panel === b[0].dataset.team && !!document.querySelector('#teamPanel .tile[data-team="' + b[0].dataset.team + '"]'); }
    view.panel = null; renderTiles(); renderPlayers();
    return { n: b.length, lev, wantLev, closed: fold && !fold.open, roll: !!fold.querySelector("#scanPlayers"), opened, label: (document.querySelector("#scanTable .topreads b") || {}).textContent || "", focusGone: !document.getElementById("focusBank") && !document.querySelector("#scanTable .sfopts") };
  });
  check("slate scan: a Reads strip of the leverage players only (no stack buttons), each opening its game; the team rollup in a closed All scan rows fold",
        trd.n === trd.lev && trd.lev === trd.wantLev && trd.closed && trd.roll && trd.opened && (trd.wantLev ? trd.label === "Reads" : trd.label === "") && trd.focusGone, JSON.stringify(trd));
  // the game view's scan block: the team's core and leverage players, no stack rows; an old saved scan's stack rows are ignored
  const gsc = await pg.evaluate(() => {
    const t = teamsOf().teams[0]; view.panel = t.team; view.pside = t.team; renderTiles();
    const blk = document.querySelector('#teamPanel .tvl .scanblk'), sr = blk.querySelectorAll(".sr").length, bank = blk.querySelectorAll(".scanBank").length;
    const names = [...blk.querySelectorAll(".read-core, .read-leverage")].map(x => x.textContent.replace(/ \((core|leverage)\)$/, "")).sort();
    const wantN = SCAN.players.filter(r => r.team === t.team && !r.thin && (r.read === "core" || r.read === "leverage")).map(r => r.key).sort();
    const keep = SCAN.rows, errs0 = 0;
    SCAN.rows = [{ key: t.team + " 3+", kind: "team", team: t.team, n: 3, g_t1: 0.5, t1: 0.5, field: 0.1, read: "strong, field light", thin: false, distinct: 99 },
                 { key: gameOf(t.team) + " 3+", kind: "game", game: gameOf(t.team), n: 3, g_t1: 0.4, t1: 0.4, field: 0.1, read: "weak", thin: false, distinct: 99 }];
    renderScan(); renderTeamPanel();
    const old = !/strong, field light|Team stacks|Game stacks/.test(document.getElementById("scanTable").textContent + document.getElementById("teamPanel").textContent) &&
      !document.querySelector("#teamPanel table.gstk") && !document.querySelector('#scanTable .scanBank[data-i]');
    SCAN.rows = keep; renderScan();
    view.panel = null; renderTiles(); renderPlayers();
    return { sr, bank, names, wantN, old };
  });
  check("game view: the team's Scan block lists its core / leverage players with no stack rows; an old saved scan's stack rows load and are ignored",
        gsc.sr === 1 && gsc.bank === 0 && JSON.stringify(gsc.names) === JSON.stringify(gsc.wantN) && gsc.old, JSON.stringify(gsc));
  // the player scan, at the top: a row for every player in the pool, gains over the same plain
  // batch, Read on the players' own noise and their median field ownership, the team rollup from those reads
  const ps = await pg.evaluate(() => {
    const want = rows.filter(r => usable(r)).map(r => r.id).sort(), P = SCAN.players, m = SCAN.pownMedian;
    const ids = P.map(r => r.id).sort(), bar = SCAN.pbar;
    const reads = bar > 0 && P.every(r => r.read === (r.g_t1 > bar ? (r.fown >= m ? "core" : "leverage") : r.g_t1 < -bar ? (r.fown >= m && r.fown >= 15 ? "fade" : "skip") : r.g_t1 > 0 ? (r.fown >= m ? "lean core" : "lean leverage") : "even"));
    const gains = P.every(r => Math.abs(r.g_t1 - (r.t1 - SCAN.plain.t1)) < 1e-12 && Math.abs(r.g_cash - (r.cash - SCAN.plain.cash)) < 1e-12);
    const noOut = P.every(r => { const x = byId(r.id); return x.status !== "Out" && !x.deepOut; });
    const first = document.querySelector("#scanTable table").id === "scanPlayers" && !document.querySelector('#scanTable th[data-skind="player"]');
    const roll = SCAN.teamRoll.every(t => t.core.every(r => r.read === "core" && r.team === t.team) && t.lev.every(r => r.read === "leverage" && r.team === t.team) && t.n >= 1 && !("st" in t));
    const rollAll = P.filter(r => !r.thin && (r.read === "core" || r.read === "leverage")).every(r => SCAN.teamRoll.some(t => t.ids.includes(r.id)));
    return { n: P.length, same: JSON.stringify(ids) === JSON.stringify(want), reads, gains, noOut, first, roll, rollAll, sum: SCAN.players.reduce((o, r) => (o[r.read] = (o[r.read] || 0) + 1, o), {}) };
  });
  check("player scan: a row for every player in the pool (none Out, Doubtful or deep bench), gains over the plain batch, Read core/leverage/fade/skip/even from its own noise and the median field own (fade also 15%+ owned); no Players table of its own in the scan (the Players list carries it), the team rollup first",
        ps.n > 20 && ps.same && ps.reads && ps.gains && ps.noOut && ps.first, JSON.stringify(ps));
  check("player scan: the team rollup lists each team's core and leverage players (no best team stack)", ps.roll && ps.rollAll, JSON.stringify(ps));
  const pHold = await pg.evaluate(async () => {        // a player's batch holds him
    const b = scanPlayers()[3], cx = ctx(); cx.state = Object.assign({}, state, { lock: {}, excl: {}, cap: {}, floor: {} }); cx.random = DKSim.seeded(5);
    const res = await DKSim.pool(cx, Object.assign(drawRules(), { conds: b.conds, levW: 0, minSal: 0, maxTeam: 8, stackN: 0, lowN: 0, maxOwn: null }), 10);
    return { n: res.lineups.length, all: res.lineups.every(L => L.ids.includes(b.id)) };
  });
  check("player scan: a player's batch holds him", pHold.n > 0 && pHold.all, JSON.stringify(pHold));
  const pList = await pg.evaluate(() => {
    renderPlayers();
    const ok = SCAN.players.every(x => { const el = document.querySelector(`#players .row[data-id="${x.id}"]`); if (!el) return true;
      // Cash and Read (coloured) as columns; Top 1% (with its noise bar), ROI and the bank share in Read's hover (2026-11-20)
      const c = el.querySelectorAll(".col-scan"), tip = c[1].title || "";
      return c.length === 3 && c[0].textContent === (x.g_cash > 0 ? "+" : "") + (100 * x.g_cash).toFixed(1) &&
        c[1].textContent.replace(/\u25ae$/, "") === x.read && c[1].querySelector(".read-" + x.read.replace(/ /g, "-")) && !!c[2].querySelector(".pbank") &&
        tip.includes("top-1% gain " + (x.g_t1 > 0 ? "+" : "") + (100 * x.g_t1).toFixed(2) + " (noise \u00b1" + (100 * x.noise).toFixed(2) + ")") &&
        tip.includes("ROI gain " + (x.g_roi > 0 ? "+" : "") + (100 * x.g_roi).toFixed(0)) && (!BANK.lineups.length || /Bank \d+% vs field \d+%/.test(tip)); });
    view.sort = "scan"; view.dir = -1; renderPlayers();
    const ids = [...document.querySelectorAll("#players .row")].map(e => e.dataset.id).filter(id => byId(id).status !== "Out"), g = ids.map(id => scanRowOf(id) ? scanRowOf(id).g_t1 : -Infinity);
    const sorted = g.every((x, i) => i === 0 || g[i - 1] >= x);
    view.sort = "value"; view.dir = -1; renderPlayers();
    return { ok, sorted };
  });
  check("player scan: Cash and Read (coloured) columns with Bank this; Top 1% (noise bar), ROI and the bank share in Read's hover; sortable by the scan", pList.ok && pList.sorted, JSON.stringify(pList));
  const mpg = await pg.evaluate(() => { renderPlayers(); const heads = [...document.querySelectorAll("#players .head span[data-sort]")].map(x => x.dataset.sort);
    const r = rows.find(x => x.status !== "Out" && document.querySelector('#players .row[data-id="' + x.id + '"]'));
    const keep = [r.min_avg, r.min_last5, r.min_cv, r.obpr, r.dbpr, r.bpr, r.bpr_rank]; r.min_avg = 27.4; r.min_last5 = [30, 22, 28, 31, 26]; r.min_cv = 0.12;
    r.obpr = 3.214; r.dbpr = 1.05; r.bpr = 4.26; r.bpr_rank = 2; renderPlayers();
    const cell = document.querySelector('#players .row[data-id="' + r.id + '"] .col-mpg'), text = cell.textContent, tip = cell.title;
    const ob = document.querySelector('#players .row[data-id="' + r.id + '"] .col-obpr'), obText = ob.textContent, obTip = ob.title;
    const r2 = rows.find(x => x !== r && x.obpr == null && document.querySelector('#players .row[data-id="' + x.id + '"]')), dash = r2 ? document.querySelector('#players .row[data-id="' + r2.id + '"] .col-obpr').textContent : "–";
    [r.min_avg, r.min_last5, r.min_cv, r.obpr, r.dbpr, r.bpr, r.bpr_rank] = keep; renderPlayers();
    document.querySelector('#players .head [data-sort="mpg"]').click();
    const v = [...document.querySelectorAll("#players .row")].map(e => { const x = byId(e.dataset.id); return x.min_avg != null ? x.min_avg : -1; }), down = v.every((x, i) => i === 0 || v[i - 1] >= x);
    view.sort = "value"; view.dir = -1; renderPlayers();
    return { after: heads.indexOf("mpg") === heads.indexOf("min") + 1, gone: !["scan", "sroi"].some(k => heads.includes(k)) && heads.indexOf("bank") === heads.indexOf("own") + 1, cash: heads.includes("scash"), text, want: "27", tip, down, obText, obTip, dash, obAfter: heads.indexOf("qmin") === heads.indexOf("mpg") + 1 && heads.indexOf("obpr") === heads.indexOf("qmin") + 1 };
  });
  check("Players list: MPG (season minutes a game) right after Min, last 5 in the hover, sortable; no Top 1% / ROI / Bank columns, Cash kept",
        mpg.after && mpg.gone && mpg.cash && mpg.text === mpg.want && mpg.tip === "Season 27.4 min a game played; last 5: 30, 22, 28, 31, 26; minutes CV 0.12" &&
        mpg.obAfter && mpg.obText === "3.2" && mpg.obTip === "EvanMiya OBPR 3.21; BPR 4.26; DBPR 1.05; #2 on " + "" + mpg.obTip.split(" on ")[1].split(" by")[0] + " by OBPR" && mpg.dash === "–" && mpg.down, JSON.stringify(mpg));
  check("player table: with a scan the scan columns show (no-scan layout off)", await pg.evaluate(() => { renderPlayers(); const c = document.querySelector("#players .row .rdc");
    return !$("players").classList.contains("noscan") && !!c && getComputedStyle(c).display !== "none"; }));
  const c1 = await pg.evaluate(() => {
    renderPlayers(); const bs = bankShare(), mk = c => [...document.querySelectorAll("#players .row .rdc .gapm." + c)].map(e => e.closest(".row").dataset.id), rowsIn = mk("in"), rowsOut = mk("out");
    const onRow = !document.querySelector("#players .row.bankgap-in, #players .row.bankgap-out") && [...document.querySelectorAll("#players .gapm")].every(m => m.previousElementSibling && /^read-/.test(m.previousElementSibling.className) && !!m.title);
    // the rule by hand (2026-11-24: the scan floors' own, from the Floors fold): floor core 1.1 / leverage 1.75 / lean 1.0 x own (at most 60), cap fade 0.6 x own (at least 1), skip a flat skipPct; under 2% owned, thin or not in the pool: none
    const o = sfOpts(), lim = (x, r) => { if (!r || x.thin || !usable(r)) return null; const fo = own(r); if (!(fo > 0) || (fo < 2 && !o.low)) return null;
      const m = { core: o.core, leverage: o.leverage, "lean core": o.lean, "lean leverage": o.lean, fade: o.fade }[x.read];
      if (x.read === "skip") return { cap: Math.max(1, Math.round(+o.skipPct)) }; if (m == null) return null;
      return x.read === "fade" ? { cap: Math.max(1, Math.round(m * fo)) } : Math.min(60, Math.round(m * fo)) > 0 ? { floor: Math.min(60, Math.round(m * fo)) } : null; };
    const flag = x => { const r = byId(String(x.id)), l = lim(x, r), b = 100 * (bs[x.id] || 0); return !l ? "" : l.floor != null ? (b < l.floor ? "in" : "") : (b > l.cap ? "out" : ""); };
    const inOk = rowsIn.every(id => flag(scanRowOf(id)) === "in"), outOk = rowsOut.every(id => flag(scanRowOf(id)) === "out");
    const want = SCAN.players.filter(x => byId(x.id).status !== "Out" && flag(x) && document.querySelector('#players .row[data-id="' + x.id + '"]')).length;
    // the tooltips, on a real player with a made-up read and bank share
    const pr = rows.filter(r => usable(r) && own(r) >= 5).sort((a, b) => own(b) - own(a))[0], fo = own(pr), sc = rd => ({ id: pr.id, read: rd, thin: false });
    const tips = [bankGap(pr, 0, sc("core")), bankGap(pr, 0.6, sc("core")), bankGap(pr, 0.6, sc("skip")), bankGap(pr, 0.6, sc("fade")), bankGap(pr, 0.6, sc("even")), bankGap(pr, 0, sc("lean leverage"))].map(g => g && g.tip);
    const wantTips = ["core: bank 0% vs floor 1.1\u00d7 field " + Math.round(fo) + "% = " + Math.min(60, Math.round(1.1 * fo)) + "%", null, "skip: bank 60% vs cap " + Math.max(1, Math.round(+o.skipPct)) + "%",
                      0.6 * 100 > Math.max(1, Math.round(0.6 * fo)) ? "fade: bank 60% vs cap 0.6\u00d7 field " + Math.round(fo) + "% = " + Math.max(1, Math.round(0.6 * fo)) + "%" : null, null,
                      "lean leverage: bank 0% vs floor 1\u00d7 field " + Math.round(fo) + "% = " + Math.min(60, Math.round(fo)) + "%"];
    const f0 = state.floor[pr.id]; state.floor[pr.id] = 25; const handTip = bankGap(pr, 0, sc("core")).tip; if (f0 == null) delete state.floor[pr.id]; else state.floor[pr.id] = f0;
    // the focus set: the strong core / leverage by gain first, then the lean ones by gain
    const P2 = SCAN.players.filter(x => !x.thin), strong = P2.filter(x => x.read === "core" || x.read === "leverage").sort((a, b) => b.g_t1 - a.g_t1),
          lean = P2.filter(x => /^lean /.test(x.read)).sort((a, b) => b.g_t1 - a.g_t1), focusOk = JSON.stringify(SCAN.focus) === JSON.stringify(strong.concat(lean).slice(0, 6).map(x => x.id));
    const leanCls = [...document.querySelectorAll("#players .rdc span")].filter(e => /^lean /.test(e.textContent)).every(e => e.className === "read-" + e.textContent.replace(" ", "-"));
    const n0 = state.rules.length, b = document.getElementById("focusBank");
    let rule = null, pre = null;
    if (b) {                          // opens template 5 pre-filled; Add rule saves it
      b.click(); pre = { type: $("rtType").value, n: +$("rtN").value, chips: Array.from($("rtList").selectedOptions).map(o => o.value), added: state.rules.length - n0 };
      $("rtSave").click(); rule = state.rules[n0]; state.rules = state.rules.slice(0, n0); save(); renderRules();
      Array.from($("rtList").options).forEach(o => { o.selected = false; }); rtChips();
    }
    return { focusIds: SCAN.focus || [], pre, tips, wantTips, handTip, onRow, focusOk, leanCls, inOk, outOk, shown: rowsIn.length + rowsOut.length, want, rule: rule && { type: rule.type, n: rule.n, k: rule.ids.length, same: JSON.stringify(rule.ids.slice().sort()) === JSON.stringify((SCAN.focus || []).slice().sort()) }, hasBtn: !!b, focus: (SCAN.focus || []).length };
  });
  check("bank helpers (C1, on the scan floors' rule): under the floor the scan would set (core 1.1x, leverage 1.75x, lean 1.0x own) or over its cap (fade 0.6x own, skip flat); even none; the tooltip names the rule and a hand Min%",
        JSON.stringify(c1.tips) === JSON.stringify(c1.wantTips) && /^core: bank 0% vs floor .* \(your Min%: 25%\)$/.test(c1.handTip), JSON.stringify(c1));
  check("lean reads: the focus set takes strong core / leverage first, then lean by gain; lean reads in their own colour class", c1.focusOk && c1.leanCls, JSON.stringify([c1.focusOk, c1.leanCls]));
  check("bank helpers (C1): the Players list marks, right after the Read word (not the row's edge), a player banked under his scan floor (green) or over his cap (red); the strip's focus button is gone (2026-11-24)",
        c1.inOk && c1.outOk && c1.onRow && c1.shown === c1.want && !c1.hasBtn, JSON.stringify(c1));
  const pso = await pg.evaluate(() => {
    view.sort = "sroi"; view.dir = -1; renderPlayers();      // the ROI gain still sorts (its column is in Read's hover now)
    const g = [...document.querySelectorAll("#players .row")].map(e => scanRowOf(e.dataset.id)).filter(x => x && byId(x.id).status !== "Out").map(x => x.g_roi);
    const down = g.every((x, i) => i === 0 || g[i - 1] >= x);
    view.sort = "value"; view.dir = -1; renderPlayers();
    return { down, n: g.length };
  });
  check("Players list: sorts by the scan's ROI gain", pso.down && pso.n > 20, JSON.stringify(pso));
  const psb = await pg.evaluate(() => {
    const n0 = (state.rules || []).length, b = document.querySelector("#players .row:not(.out) .pbank"), r = byId(b.closest(".row").dataset.id); b.click();
    const add = state.rules[state.rules.length - 1], one = add.type === "min" && add.n === 1 && add.ids.length === 1 && add.ids[0] === r.id && state.rules.length === n0 + 1;
    const tb = document.querySelector("#scanPlayers .scanBank[data-t]"); let two = null;
    if (tb) { const t = SCAN.teamRoll[+tb.dataset.t]; tb.click(); const a2 = state.rules[state.rules.length - 1];
      two = a2.type === "min" && a2.n === 2 && JSON.stringify(a2.ids.slice().sort()) === JSON.stringify(t.ids.slice().sort()) && t.ids.length >= 2; }
    state.rules = state.rules.slice(0, n0); save(); renderRules();
    return { one, two, teamButtons: document.querySelectorAll("#scanPlayers .scanBank[data-t]").length, rollN: SCAN.teamRoll.filter(t => t.n >= 2).length };
  });
  check("player scan: Bank this on a player adds at least 1 of him; on a team (2+ core/leverage players), at least 2 of them",
        psb.one && psb.teamButtons === psb.rollN && (psb.rollN === 0 || psb.two), JSON.stringify(psb));
  // scan floors (2026-11-24): one tap sets Min% / Max% from each player's Read x his field ownership; hand entries stay
  const sf = await pg.evaluate(() => {
    try { localStorage.removeItem("dkcbb:scanfloor"); } catch (e) {}
    renderScan();
    const was = { floor: Object.assign({}, state.floor), cap: Object.assign({}, state.cap) };
    const M = { core: 1.1, leverage: 1.75, "lean core": 1, "lean leverage": 1, fade: 0.6, skip: "flat" };
    const elig = SCAN.players.filter(x => !x.thin && M[x.read] != null && usable(byId(String(x.id))) && own(byId(String(x.id))) >= 2);
    const low = SCAN.players.filter(x => !x.thin && M[x.read] != null && usable(byId(String(x.id))) && own(byId(String(x.id))) > 0 && own(byId(String(x.id))) < 2).map(x => String(x.id));
    const fl = elig.filter(x => !/fade|skip/.test(x.read)), cp = elig.filter(x => /fade|skip/.test(x.read));
    const handF = fl[0] && String(fl[0].id), handC = cp[0] && String(cp[0].id);
    if (handF) state.floor[handF] = 7; if (handC) state.cap[handC] = 33;
    save(); renderPlayers();
    document.getElementById("sfSet").click();
    const exp = id => { const x = SCAN.players.find(p => String(p.id) === id), f = own(byId(id)), raw = x.read === "skip" ? 10 : M[x.read] * f;
      return /fade|skip/.test(x.read) ? ["cap", Math.max(1, Math.round(raw))] : ["floor", Math.min(60, Math.round(raw))]; };
    const right = elig.map(x => String(x.id)).filter(id => id !== handF && id !== handC).every(id => { const [k, v] = exp(id); return v <= 0 && k === "floor" || state[k][id] === v && !!byScan(k, id); });
    const handKept = (!handF || (state.floor[handF] === 7 && !byScan("floor", handF))) && (!handC || (state.cap[handC] === 33 && !byScan("cap", handC)));
    const lowNone = low.every(id => !byScan("floor", id) && !byScan("cap", id));
    const marked = document.querySelectorAll("#players input.byscan").length;
    const wantMarked = [...document.querySelectorAll("#players .row")].filter(e => byScan("floor", e.dataset.id) || byScan("cap", e.dataset.id)).reduce((t, e) => t + !!byScan("floor", e.dataset.id) + !!byScan("cap", e.dataset.id), 0);
    const handBox = handF ? !document.querySelector(`#players .row[data-id="${handF}"] input.floor`).classList.contains("byscan") : true;
    const tagged = /SCANFLOOR/.test(tagNow()), tagRules = (() => { const t0 = BANK.tagRules; return true; })();
    // clamps: an extreme core multiplier holds floors at 60%; a 0 skip cap holds caps at 1%
    const ext = scanFloorPlan({ core: 100, leverage: 100, lean: 100, fade: 0, skipPct: 0, low: false });
    const clamp = ext.every(p => p.kind === "floor" ? p.v <= 60 : p.v >= 1) && ext.some(p => p.kind === "floor" && p.v === 60);
    // a hand edit on a scan box makes it a hand entry; Clear floors removes only the scan's
    const ids = Object.keys(state.scanSet.floor), edited = ids[0];
    let editOk = true;
    if (edited) { const inp = document.querySelector(`#players .row[data-id="${edited}"] input.floor`);
      if (inp) { inp.value = "12"; inp.dispatchEvent(new Event("change", { bubbles: true })); editOk = state.floor[edited] === 12 && !byScan("floor", edited); } }
    const nScan = Object.keys(state.scanSet.floor).filter(id => byScan("floor", id)).length + Object.keys(state.scanSet.cap).filter(id => byScan("cap", id)).length;
    const clearBtn = !document.getElementById("sfClear").hidden && !!document.getElementById("sfClear").closest(".filters, .opts, div") && !document.getElementById("sfSet").closest("#scanTable");
    document.getElementById("sfClear").click();
    const cleared = !scanFloorsOn() && !/SCANFLOOR/.test(tagNow()) && (!handF || state.floor[handF] === 7) && (!handC || state.cap[handC] === 33) && (!edited || state.floor[edited] === 12) &&
      elig.map(x => String(x.id)).filter(id => id !== handF && id !== handC && id !== edited).every(id => state.floor[id] == null && state.cap[id] == null);
    // the multipliers are fixed (2026-11-24): a value left in dkcbb:scanfloor is ignored; no Floors fold; Clear floors hidden once none are set
    try { localStorage.setItem("dkcbb:scanfloor", JSON.stringify({ core: 1.3 })); } catch (e) {}
    const kept = sfOpts().core === 1.1 && sfOpts().skipPct === 10 && !document.querySelector("#scanTable .sfopts, #scanTable .sfm") && document.getElementById("sfClear").hidden;
    try { localStorage.removeItem("dkcbb:scanfloor"); } catch (e) {}
    state.floor = was.floor; state.cap = was.cap; state.scanSet = { floor: {}, cap: {} }; save(); renderRules(); renderPlayers(); renderScan();
    return { n: elig.length, floors: fl.length, caps: cp.length, right, handKept, lowNone, low: low.length, marked, wantMarked, handBox, tagged, clamp, editOk, nScan, clearBtn, cleared, kept };
  });
  check("scan floors: Set floors from scan puts Read x field own in Min% (core 1.1, leverage 1.75, lean 1.0) / Max% (fade 0.6x, skip a flat 10%), under-2% owned skipped, dashed 'set by scan' boxes, hand entries untouched, draws tagged SCANFLOOR",
        sf.n > 5 && sf.right && sf.handKept && sf.lowNone && sf.marked === sf.wantMarked && sf.marked > 0 && sf.handBox && sf.tagged, JSON.stringify(sf));
  check("scan floors: floors held to 60% and caps to 1%; typing in a scan box makes it a hand entry; Clear floors (Players toolbar, shown only while scan floors are set) removes only the scan's; the multipliers fixed",
        sf.clamp && sf.editOk && sf.clearBtn && sf.cleared && sf.kept, JSON.stringify(sf));
  // stack quick buttons (2026-11-24): per game 2+1 either side, 2+2, 3+2 either side; two min rules, the batch tagged STACK <game> <shape>
  const sq = await pg.evaluate(async () => {
    const n0 = state.rules.length, rules0 = JSON.stringify(state.rules);
    const g = rows.find(r => r.game && r.game.indexOf("@") > 0 && usable(r)).game, [A, H] = g.split("@");
    view.panel = A; view.pside = A; renderTiles(); renderPlayers(); renderTeamPanel();
    const btns = [...document.querySelectorAll("#teamPanel .stackq button[data-shape]")].map(b => b.dataset.a + " " + b.dataset.x + "+" + b.dataset.y);
    const click = (a, x, y) => document.querySelector(`#teamPanel .stackq button[data-a="${a}"][data-x="${x}"][data-y="${y}"]`).click();
    click(H, 2, 1);
    const r1 = state.rules.slice(n0), ids = t => rows.filter(r => r.team === t).map(r => r.id).sort().join(",");
    const one = r1.length === 2 && r1[0].type === "min" && r1[0].n === 2 && r1[0].ids.slice().sort().join(",") === ids(H) && r1[1].n === 1 && r1[1].ids.slice().sort().join(",") === ids(A);
    const tag1 = tagNow(), tagOk = tag1.indexOf("STACK " + g + " 2+1 (2 " + H + ")") >= 0 && tag1.indexOf(": 2+ from") < 0;
    const pressed = document.querySelector(`#teamPanel .stackq button[data-a="${H}"][data-x="2"]`).getAttribute("aria-pressed") === "true";
    click(A, 3, 2);
    const r2 = state.rules.slice(n0), msg2 = document.getElementById("stackMsg").textContent, repl = r2.length === 2 && r2[0].n === 3 && r2[0].ids.slice().sort().join(",") === ids(A) && r2[1].n === 2 && /in place of/.test(msg2);
    // a draw under it: every lineup 3+ from the away side and 2+ from the home side (nothing banked)
    const res = await drawBank(ctx(), drawRules(), 20, { noBank: true });
    const cnt = (L, t) => L.ids.filter(id => byId(id).team === t).length;
    const drawn = res.lineups.length > 0 && res.lineups.every(L => cnt(L, A) >= 3 && cnt(L, H) >= 2);
    // the batch's saved rules carry the shape (dk_eval idea_kind: "quick stack 3+2"); Remove on either row takes both
    const conds = drawRules().conds.filter(r => r.stackq), saved = conds.length === 2 && conds.every(r => r.stackq.shape === "3+2" && r.stackq.tag === "STACK " + g + " 3+2 (3 " + A + ")");
    renderRules();
    const rm = document.querySelector(`#ruleList .rule[data-i="${n0}"] button[data-act="rm"]`); rm.click();
    const gone = state.rules.length === n0 && !/STACK/.test(tagNow());
    click(A, 2, 2); click(A, 2, 2);            // the same button again takes it off
    const toggled = state.rules.length === n0;
    state.rules = JSON.parse(rules0); save(); renderRules(); view.panel = null; renderTiles(); renderPlayers(); renderTeamPanel();
    return { g, btns, one, tagOk, tag1, pressed, repl, msg2, drawn, n: res.lineups.length, saved, gone, toggled };
  });
  check("stack quick buttons: each game offers 2+1 either side, 2+2, 3+2 either side; a click adds n from one team and m from the other, names the batch STACK <game> <shape>, replaces that game's earlier shape, and the draw obeys it",
        sq.btns.length === 5 && sq.one && sq.tagOk && sq.pressed && sq.repl && sq.drawn && sq.saved && sq.gone && sq.toggled, JSON.stringify(sq));
  // per-game floors (2026-11-24): Clear this game holds the game's Min% (scan-set and typed) and empties them;
  // Restore floors puts them back (the scan marker too) where the box is still empty; other games and Max% untouched
  const gfl = await pg.evaluate(() => {
    const fl0 = JSON.stringify(state.floor), cap0 = JSON.stringify(state.cap), ss0 = JSON.stringify(state.scanSet);
    const g = rows.find(r => r.game && r.game.indexOf("@") > 0 && usable(r)).game, [A, H] = g.split("@");
    const inG = rows.filter(r => r.game === g && usable(r)), other = rows.find(r => r.game && r.game !== g && usable(r));
    const a = inG[0].id, b = inG[1].id, c = inG[2].id;
    state.floor = { [a]: 20, [b]: 15, [other.id]: 10 }; state.cap = { [c]: 5 };
    state.scanSet = { floor: { [a]: { v: 20, note: "core 1.1x" } }, cap: {} };
    save(); view.panel = A; view.pside = A; renderTiles(); renderPlayers(); renderTeamPanel();
    const btn = document.querySelector("#teamPanel .gfClear"), label = btn && btn.textContent;
    btn.click();
    const cleared = state.floor[a] == null && state.floor[b] == null && state.floor[other.id] === 10 && state.cap[c] == null && !byScan("floor", a);
    const held = state.gameFloors[g] && state.gameFloors[g].floor[a] === 20 && state.gameFloors[g].floor[b] === 15 && state.gameFloors[g].cap[c] === 5;
    const rb = document.querySelector("#teamPanel .gfRestore"), rlabel = rb && rb.textContent, noClear = !document.querySelector("#teamPanel .gfClear");
    state.floor[b] = 30; save();                // typed in since: Restore leaves it
    rb.click();
    const back = state.floor[a] === 20 && state.floor[b] === 30 && state.cap[c] === 5 && !!byScan("floor", a) && !state.gameFloors[g] && !document.querySelector("#teamPanel .gfRestore");
    const msg = document.getElementById("stackMsg").textContent;
    state.floor = JSON.parse(fl0); state.cap = JSON.parse(cap0); state.scanSet = JSON.parse(ss0); delete state.gameFloors;
    save(); view.panel = null; renderTiles(); renderPlayers(); renderTeamPanel();
    return { g, label, cleared, held, rlabel, noClear, back, msg };
  });
  check("per-game floors: Clear this game empties and holds the game's Min% and Max% (scan and typed; other games stay); Restore puts them back, the scan mark too, leaving boxes typed in since",
        /Clear this game \(3\)/.test(gfl.label) && gfl.cleared && gfl.held && /Restore floors \(3\)/.test(gfl.rlabel) && gfl.noClear && gfl.back && /Restored 1 Min% and 1 Max%.*1 box typed/.test(gfl.msg), JSON.stringify(gfl));
  // checks, weighted (2026-11-24, checks_weights_2026-11-24.md): a score out of 7, green at 5.2+ with 20+ season and
  // projected minutes, the 5x / under-2x rates half last 5, half season; badge, shading, sort, Set greens beside Draw the 9
  const ckt = await pg.evaluate(() => {
    const keys = ["min_avg", "gp", "obpr", "bpr_rank", "dk_avg", "last5", "season_dk", "min", "p_play", "status"], was = rows.map(r => keys.map(k => r[k]));
    const n0 = state.rules.length, rules0 = JSON.stringify(state.rules), wu0 = wuDoc;
    try { localStorage.removeItem("dkcbb:checks"); } catch (e) {}
    // a spread of made-up season lines so every box has a pool
    rows.forEach((r, i) => { r.min_avg = 16 + (i % 12); r.gp = 6; r.obpr = (i % 10) / 2; r.bpr_rank = 3 + (i % 5); r.dk_avg = r.min_avg * (0.5 + (i % 7) / 20); r.min = r.min_avg;
      const sal = r.salary / 1000; r.last5 = [0, 1, 2, 3, 4].map(k => ["d" + k, r.min_avg, sal * (2 + ((i + k) % 4))]); r.season_dk = [0, 1, 2, 3, 4, 5].map(k => sal * (1.5 + ((i + 2 * k) % 4))); r.p_play = 1; });
    const G = rows.find(r => r.game && r.game.indexOf("@") > 0 && usable(r) && r.status !== "Out").game, ids = gameIds(G).map(byId).filter(r => usable(r) && !isQ(r) && r.status !== "Out" && !sitRisk(r));
    const P = ids[0], W = ids[1], Q = ids[2], S = ids[3], F = ids[4], N = ids[5];
    const top = r => { r.obpr = 9; r.bpr_rank = 1; r.min_avg = 36; r.min = 34; r.dk_avg = 36 * 2; const sal = r.salary / 1000;
      r.last5 = [0, 1, 2, 3, 4].map(k => ["d" + k, 36, sal * 6]); r.season_dk = [0, 1, 2, 3, 4, 5].map(() => sal * 6); };
    top(P); top(Q); top(S); top(F);
    F.min = 15;                                         // a top line but 15 projected minutes: never green (the guard)
    W.obpr = 0; W.bpr_rank = 9; W.min_avg = 16; W.min = 16; W.dk_avg = 16 * 0.3; W.last5 = [0, 1, 2, 3, 4].map(k => ["d" + k, 16, W.salary / 1000 * 1.5]); W.season_dk = W.last5.map(q => q[2]);
    // N: no season log (the fallback: the last 5 only); last 5 at 5x on 2 of 5
    const ns = N.salary / 1000; N.last5 = [0, 1, 2, 3, 4].map(k => ["d" + k, 30, ns * (k < 2 ? 5.5 : 3)]); delete N.season_dk;
    Q.status = "Questionable"; S.p_play = 0.4;
    const m = checksMap();
    // the blend by hand: 2 of 5 last at 5x, 1 of 6 season -> 0.5 x 0.4 + 0.5 x 1/6
    const B = { salary: 5000, last5: [0, 1, 2, 3, 4].map(k => ["d", 30, k < 2 ? 26 : 10]), season_dk: [26, 10, 10, 10, 10, 10] }, blend = Math.abs(ckRate(B, 5).v - (0.5 * 0.4 + 0.5 / 6)) < 1e-12;
    const sumOk = Object.values(m).every(c => Math.abs(c.score - c.boxes.reduce((t, x) => t + x.s * x.w, 0)) < 1e-9 && c.boxes.every(x => x.s >= 0 && x.s <= 1)) &&
      JSON.stringify(m[P.id].boxes.map(x => x.w)) === JSON.stringify([0.42, 1.63, 0, 4.45, 0.5]);
    const greenRule = Object.keys(m).every(id => { const r = byId(id), c = m[id]; return (c.level === "g") === (!c.grey && c.score >= 5.2 && (r.min_avg || 0) >= 20 && (r.min || 0) >= 20); }) &&
      !Object.values(m).some(c => c.level === "l");
    const hasBank = !!(BANK && BANK.lineups && BANK.lineups.length), hasScan = rows.some(r => !!scanRowOf(r.id));
    const boxes = { P: m[P.id].score, W: m[W.id].score, Plevel: m[P.id].level, Wlevel: m[W.id].level, F: m[F.id].score, Flevel: m[F.id].level, Qgrey: m[Q.id].grey, Qlevel: m[Q.id].level,
                    Sgrey: m[S.id].grey, Slevel: m[S.id].level, marks: m[P.id].marks.length, wantMarks: hasBank + hasScan,
                    Nlog: m[N.id].noLog, Nhow: m[N.id].boxes[3].v, Nx5: ckRate(N, 5).v };
    // the game view: a badge on every row, the shade, the sort (highest score first), the hover
    view.panel = P.team; view.pside = P.team; view._ckGame = null; renderTiles(); renderPlayers(); renderTeamPanel();
    const rowsV = [...document.querySelectorAll("#teamPanel .plist .row")], badges = rowsV.every(e => { const b = e.querySelector(".ck"), c = m[e.dataset.id]; return b && b.textContent.indexOf(c.score.toFixed(1) + " of 7") === 0; });
    const shade = rowsV.every(e => { const c = m[e.dataset.id]; return e.classList.contains("ckg") === (c.level === "g") && !e.classList.contains("ckl"); });
    const firstOfP = rowsV.map(e => byId(e.dataset.id)).filter(r => r.team === P.team && r.status !== "Out")[0];
    const sortOk = view.psort === "checks" && firstOfP && m[firstOfP.id].score === Math.max(...rowsV.map(e => byId(e.dataset.id)).filter(r => r.team === P.team && r.status !== "Out").map(r => m[r.id].score));
    const pb = document.querySelector(`#teamPanel .row[data-id="${P.id}"] .ck`), tip = pb && pb.title, qb = document.querySelector(`#teamPanel .row[data-id="${Q.id}"] .ck`);
    const hover = /of 7 \(green at 5\.2\+/.test(tip) && /OBPR [01]\.\d\d × 0\.42 = /.test(tip) && /5x rate [01]\.\d\d × 4\.45 = /.test(tip) && /DK\/min [01]\.\d\d × 0\.00 = 0\.00 · .*not weighted/.test(tip) &&
      /last 5 100%, season 6 100%/.test(tip), greyed = !qb || (qb.classList.contains("ck-x") && /Never green: Questionable/.test(qb.title));
    const nb = document.querySelector(`#teamPanel .row[data-id="${N.id}"] .ck`), fallbackTip = !nb || /last 5 only \(no season log\)/.test(nb.title);
    // Set greens: one template-5 rule over the game's greens, N 3 for 5+ else 2, the spread on, the batch named GREENS <game>
    const greens = greensOf(G), setB = document.getElementById("ckSet"), d9 = document.getElementById("ckDraw9");
    setB.click();
    const r1 = state.rules.slice(n0), rule = r1[0];
    const setOk = r1.length === 1 && rule.type === "min" && JSON.stringify(rule.ids) === JSON.stringify(greens) && rule.n === Math.min(greens.length, greens.length >= 5 ? 3 : 2) &&
      rule.greens.tag === "GREENS " + G && (greens.length < 2 || (isT5(rule) && greens.every(id => drawRules().spread[id] === 10))) && !greens.includes(F.id);
    const tag = tagNow(), tagOk = tag.indexOf("GREENS " + G) >= 0 && tag.indexOf(rule.label) < 0, pressed = document.getElementById("ckSet").getAttribute("aria-pressed") === "true",
          beside = !!d9 && d9.previousElementSibling && d9.previousElementSibling.id === "ckSet", msg = document.getElementById("ckMsg").textContent;
    document.getElementById("ckSet").click();
    const cleared = state.rules.length === n0 && !/GREENS/.test(tagNow());
    // the Boxes fold: the bank/field ratio is remembered; the old pass/fail cutoffs are gone
    const inp = document.querySelector('#teamPanel .ckm[data-k="bankRatio"]'); inp.value = "1.5"; inp.dispatchEvent(new Event("change", { bubbles: true }));
    const remembered = ckOpts().bankRatio === 1.5 && document.querySelector('#teamPanel .ckm[data-k="bankRatio"]').value === "1.5" && !document.querySelector('#teamPanel .ckm[data-k="mpgAbs"]');
    try { localStorage.removeItem("dkcbb:checks"); } catch (e) {}
    // the write-up's player line carries his badge
    wuDoc = { slates: { [String(slate.draft_group_id)]: { [P.team]: { paras: [["", "**" + P.name + "** ($9,000) averages 36 minutes."]], table: [{ id: P.id, name: P.name, starts: 5, gp: 5 }] } } } };
    renderTeamPanel();
    const wuB = document.querySelector("#teamPanel .wu p .ck"), wuOk = !!wuB && wuB.textContent.indexOf(m[P.id].score.toFixed(1) + " of 7") === 0;
    wuDoc = wu0; rows.forEach((r, i) => keys.forEach((k, j) => { r[k] = was[i][j]; })); state.rules = JSON.parse(rules0); save(); renderRules(); view.panel = null; renderTiles(); renderPlayers(); renderTeamPanel();
    return { G, boxes, blend, sumOk, greenRule, badges, shade, sortOk, hover, greyed, fallbackTip, nGreens: greens.length, setOk, tagOk, pressed, beside, msg, cleared, remembered, wuOk };
  });
  check("checks (weighted): score = sum of box percentile x weight (0.42 / 1.63 / 0 / 4.45 / 0.50), out of 7; the 5x rate blends last 5 and season half and half; a top player scores high and is green, a weak one low",
        ckt.blend && ckt.sumOk && ckt.boxes.P >= 5.2 && ckt.boxes.Plevel === "g" && ckt.boxes.W < 2 && ckt.boxes.Wlevel === "" && ckt.boxes.marks === ckt.boxes.wantMarks, JSON.stringify(ckt));
  check("checks green rule: score 5.2+ AND season mpg 20+ AND projected minutes 20+ (a top line at 15 projected minutes is not green), no light green; Questionable and sit risk never green",
        ckt.greenRule && ckt.boxes.F >= 5.2 && ckt.boxes.Flevel === "" && /Questionable/.test(ckt.boxes.Qgrey) && ckt.boxes.Qlevel === "" && ckt.boxes.Sgrey === "sit risk" && ckt.boxes.Slevel === "", JSON.stringify(ckt));
  check("checks fallback: no season log, the 5x and under-2x rates are the last 5 only, and the hover says so",
        ckt.boxes.Nlog && /last 5 only \(no season log\)/.test(ckt.boxes.Nhow) && Math.abs(ckt.boxes.Nx5 - 0.4) < 1e-12 && ckt.fallbackTip, JSON.stringify(ckt));
  check("checks: the game view shows 'x.x of 7' on every row (hover: each box's score x weight; greyed with the reason), green rows shaded, highest score first by default; the write-up's player line carries it too",
        ckt.badges && ckt.shade && ckt.sortOk && ckt.hover && ckt.greyed && ckt.wuOk, JSON.stringify(ckt));
  check("checks: Set greens adds at least N of the game's greens (N 3 for 5+, else 2; 10% spread), names the batch GREENS <game>, sits beside Draw the 9; again clears it; the bank/field ratio is remembered",
        ckt.nGreens >= 1 && ckt.setOk && ckt.tagOk && ckt.pressed && ckt.beside && /GREENS/.test(ckt.msg) && ckt.cleared && ckt.remembered, JSON.stringify(ckt));
  // checks box 6 on the BASE bank (2026-11-24): base tags matched, frozen, hand pick, no-base fallback, the Bank column's base option
  const cb6 = await pg.evaluate(() => {
    const B0 = BANK, cb0 = state.ckBase, ids = rows.filter(r => usable(r)).map(r => r.id), mk = k => ({ ids: ids.slice(k, k + 8), slots: ids.slice(k, k + 8) });
    BANK = { lineups: [mk(0), mk(1), mk(2), mk(3), mk(10), mk(11)], tags: [["no rules"], ["X L0 U0"], ["X L0.1 U1"], ["salary ≥ 49000 + STACK A@B 2+1 (2 A)"], ["X L0 U0", "UK group"], ["UK group"]],
             tagRules: {}, groups: { "no rules": "BASE", "X L0 U0": "base", "X L0.1 U1": "base", "salary ≥ 49000 + STACK A@B 2+1 (2 A)": "UK", "UK group": "Kentucky" } };
    bankShareMemo = null; delete state.ckBase;
    const auto = autoBaseTags(), bb = baseBank(), want = {};
    [0, 1, 4].forEach(i => BANK.lineups[i].ids.forEach(id => { want[id] = (want[id] || 0) + 1 / 3; }));
    const shareOk = bb && bb.n === 3 && Object.keys(want).every(id => Math.abs(bb.share[id] - want[id]) < 1e-12) && Object.keys(bb.share).length === Object.keys(want).length;
    const pid = BANK.lineups[0].ids[0], c6 = checksMap()[pid].marks.find(x => x.k === "bank/field"), hover = /^base bank share \d+% vs field \d+%/.test(c6.v);
    // a later base batch doesn't move the frozen numbers
    BANK.lineups.push(mk(20)); BANK.tags.push(["Y L0 U0"]); BANK.groups["Y L0 U0"] = "BASE"; bankShareMemo = null;
    const frozen = baseBank().n === 3 && baseBank().at === bb.at;
    // the Boxes fold: which tags, a hand pick recomputes, Refreeze takes the auto match as it is now
    const g = rows.find(r => r.game && r.game.indexOf("@") > 0).game; view.panel = g.split("@")[0]; view.pside = view.panel; renderTiles(); renderTeamPanel();
    const fold = document.querySelector("#teamPanel .ckbase").textContent, foldOk = /3 lineups from .*no rules.*X L0 U0/.test(fold) && /frozen/.test(fold);
    const box = document.querySelector('#teamPanel .ckbt[data-tag="UK group"]'); box.checked = true; box.dispatchEvent(new Event("change", { bubbles: true }));
    const picked = baseBank().src === "pick" && baseBank().n === 2 && JSON.stringify(state.ckBase.pick) === JSON.stringify(["UK group"]);
    const box2 = document.querySelector('#teamPanel .ckbt[data-tag="UK group"]'); box2.checked = false; box2.dispatchEvent(new Event("change", { bubbles: true }));
    document.getElementById("ckRefreeze").click();
    const refrozen = baseBank().src === "auto" && baseBank().n === 4 && JSON.stringify(baseBank().tags) === JSON.stringify(["X L0 U0", "Y L0 U0", "no rules"]);
    // the Bank column: whole bank by default, base on the toggle
    view.panel = null; renderTiles(); view.bankBase = false; renderPlayers();
    const hdr0 = document.querySelector('#players .head [data-sort="bank"]').textContent;
    document.querySelector("#players .head .bbtog").click();
    const cell = document.querySelector(`#players .row[data-id="${pid}"] .col-bank`), colOk = view.bankBase && /^Base/.test(document.querySelector('#players .head [data-sort="bank"]').textContent) &&
      cell.textContent === Math.round(100 * baseBank().share[pid]) + "%" && /of the base bank \(4 lineups\)/.test(cell.title) && view.sort !== "bank";
    document.querySelector("#players .head .bbtog").click();
    const colBack = !view.bankBase && /^Bank/.test(hdr0) && document.querySelector(`#players .row[data-id="${pid}"] .col-bank`).textContent === Math.round(100 * bankShare()[pid]) + "%";
    // no base: the whole bank, labelled
    BANK = { lineups: [mk(0), mk(1)], tags: [["salary ≥ 49000"], ["UK group"]], tagRules: {}, groups: { "UK group": "Kentucky" } }; bankShareMemo = null; delete state.ckBase;
    const nb = baseBank() === null && /^\(whole bank: no base yet\) bank share/.test(checksMap()[pid].marks.find(x => x.k === "bank/field").v);
    const words = [isBaseTag("x"), (BANK.groups["baseline idea"] = "baseline", isBaseTag("baseline idea")), (BANK.groups["Q L0 U0"] = "Base", isBaseTag("Q L0 U0")), (BANK.groups["Q L0.2 U0"] = "Base", isBaseTag("Q L0.2 U0")), isBaseTag("BASE + no McIver")];
    BANK = B0; bankShareMemo = null; if (cb0) state.ckBase = cb0; else delete state.ckBase; save(); renderPlayers();
    return { auto, shareOk, hover, c6: c6.v, frozen, foldOk, fold, picked, refrozen, colOk, colBack, nb, words };
  });
  check("checks box 6 reads the base bank: tags or ideas named base (a whole word, any case), of Draw the 9 only L0 U0; each player's share of those lineups; hover 'base bank share x% vs field y%'",
        JSON.stringify(cb6.auto) === JSON.stringify(["X L0 U0", "no rules"]) && cb6.shareOk && cb6.hover && JSON.stringify(cb6.words) === JSON.stringify([false, false, true, false, true]), JSON.stringify(cb6));
  check("checks base: frozen once found (a later base batch doesn't move it); the Boxes fold names its tags; a hand pick recomputes; Refreeze takes the match as it is; no base: the whole bank, labelled",
        cb6.frozen && cb6.foldOk && cb6.picked && cb6.refrozen && cb6.nb, JSON.stringify(cb6));
  check("Bank column: whole bank by default, a base toggle beside its header shows the base bank's share (hover says so) without sorting",
        cb6.colOk && cb6.colBack, JSON.stringify(cb6));
  // --- the builder on one screen ---------------------------------------------------------------------
  dialogs = [];
  await pg.fill("#maxUse", "3"); await pg.fill("#maxNight", "60");
  await pg.click("#nbOn");
  await pg.waitForFunction(() => NB.on && BP && BP.review && document.querySelectorAll("#nbTabs button").length > 0, null, { timeout: 300000 });
  const nb_nb0 = await pg.evaluate(() => { const step0 = stepNow(); showStep("bank");
    const out = { classicHidden: document.getElementById("classic3").hidden, status: document.getElementById("cutStatus").nextElementSibling.id,
      details: ["entriesBox", "pfBox"].every(id => document.getElementById(id).closest("#nbDetails")),
      bank: !document.getElementById("bankBox").closest("#nbDetails") && !!document.getElementById("bankBox").closest("#stepBank") && document.getElementById("bankBox").offsetParent !== null &&
        !!document.querySelector("#bankBox input[data-tag]") && !!document.getElementById("groupName") && document.getElementById("groupName").offsetParent !== null };
    showStep(step0); return out; });
  check("one screen: Classic hidden, the status under the step bar, contests and night view in Details; the bank table (tag boxes, grouping) in the Bank step, not folded",
        nb_nb0.classicHidden && nb_nb0.status === "stepBank" && nb_nb0.details && nb_nb0.bank, JSON.stringify(nb_nb0));
  await pg.click("#pfRun");
  await pg.waitForFunction(() => /Portfolios from|failed/.test(document.getElementById("cutStatus").textContent), null, { timeout: 300000 });
  await pg.waitForFunction(() => BP && BP.review && document.querySelectorAll("#nbList tr[data-k]").length > 0, null, { timeout: 300000 });
  const nb_tabs = await pg.evaluate(() => [...document.querySelectorAll("#nbTabs button")].map(b => {
    const x = nbContests().find(y => String(y.c.id) === b.dataset.cid), have = (PF[b.dataset.cid] || []).length;
    return { ok: new RegExp(" " + have + "/" + x.n + "$").test(b.textContent), red: b.classList.contains("short") === (have < x.n || nbOverCap(b.dataset.cid, x.n)) }; }));
  check("one screen: a tab per contest, its fill (picked / entries), red when short or past a cap", nb_tabs.length >= 2 && nb_tabs.every(t => t.ok && t.red), JSON.stringify(nb_tabs));
  const nb_caps = await pg.evaluate(() => { const c = {}, use = {}; let n = 0;
    Object.values(PF).forEach(v => { const within = new Set(v).size === v.length; v.forEach(bi => { n++; use[bi] = (use[bi] || 0) + 1; BANK.lineups[bi].ids.forEach(id => { if (!state.lock[id]) c[id] = (c[id] || 0) + 1; }); }); });
    return { maxPlayer: Math.max(0, ...Object.values(c)), lim: nightLimit(), maxUse: Math.max(0, ...Object.values(use)), within: Object.values(PF).every(v => new Set(v).size === v.length) }; });
  check("one screen: Fill keeps the night cap (60%) and Max contests per lineup (3), unique within a contest", nb_caps.maxPlayer <= nb_caps.lim && nb_caps.maxUse <= 3 && nb_caps.within, JSON.stringify(nb_caps));
  const nb_sum1 = await pg.evaluate(() => document.getElementById("nbSum").textContent);
  const nbo = await pg.evaluate(() => {
    const C = ownClump(), picks = Object.keys(PF).reduce((a, k) => a.concat(PF[k].map(bi => BANK.lineups[bi].ids)), []), el = document.getElementById("nbOwnPos");
    return { t: el && el.textContent, pc: picks.length ? C.at(picks).pct : null };
  });
  check("builder bar: own position, the field's own-sum quartiles and the picks' percentile", !!nbo.t && (nbo.pc == null ? /no picks yet/.test(nbo.t) : nbo.t.includes("picks at the field's " + nbo.pc)), JSON.stringify(nbo));
  const lkm = await pg.evaluate(() => { const id = BP.pool[BP.b.picked[0] != null ? BP.b.picked[0] : 0].ids[0]; state.lock[id] = 1; renderPlayers();
    const row = document.querySelector('#fillPlayersSlot #players .row[data-id="' + id + '"]'), has = !!(row && row.classList.contains("locked")), other = document.querySelectorAll("#fillPlayersSlot #players .row.locked").length;
    delete state.lock[id]; renderPlayers(); return { has, other, after: document.querySelectorAll("#fillPlayersSlot #players .row.locked").length }; });
  check("one screen: a locked player marked in the Players list under the lineups", lkm.has && lkm.other === 1 && lkm.after === 0, JSON.stringify(lkm));
  // the Fill step: one set of fill buttons, the settings folded to one line, Clear bank in the Bank step only, no side pane
  const fb = await pg.evaluate(() => ({ ids: ["nbFill", "nbUndo", "nbVar", "nbAuto", "nbExport", "nbSave", "nbRight", "nbPlayers"].filter(id => document.getElementById(id)),
    buttons: [...document.querySelectorAll("#fillButtons button:not(.linkbtn)")].map(b => b.textContent), clear: document.getElementById("bankClear").closest("section.step").id,
    sum: document.getElementById("fillSetSum").textContent, folded: ["maxExpo", "maxNight", "minUnique", "maxCore", "maxPair", "maxUse", "lockFill", "pfObj", "nSims"].every(id => document.getElementById(id).closest("#fillSet")) && document.getElementById("fillSet").tagName === "DETAILS", varIn: document.getElementById("varRun").closest("section.step").id,
    heads: [...document.querySelectorAll("#fillPlayersSlot #players .head span[data-sort]")].map(x => x.textContent.replace(/ [↓↑]$/, "")) }));
  check("fill step: one set of buttons (Fill all contests, Auto-fill the rest, Undo fill, Swap one in, New nights, Export DK entries, Save build, Load build), Variants only in Cut, Clear bank only in Bank, the settings one line, no side pane",
        fb.ids.length === 0 && JSON.stringify(fb.buttons) === JSON.stringify(["Fill all contests", "Export DK entries", "Save build", "Auto-fill the rest", "Undo fill", "Swap one in", "New nights", "Load build", "Restore from sync"]) && fb.clear === "stepBank" &&
        fb.varIn === "stepCut" && fb.folded && /^Fill: contest 60% · night 60% · unique 3 · core 15% · max 3 contests · locks: draws only · Max ROI · \d+ nights( · fill short off)? · mains best first · flagships best first \(own payout\) · PUJ 60% And-One draw · FCP 1 And-One draw$/.test(fb.sum) &&
        ["Here", "Tonight", "\u0394 cut", "Cut"].every(h => fb.heads.includes(h)) && !fb.heads.includes("Bank") && !fb.heads.includes("Room"), JSON.stringify(fb));
  // the Fill tab cleanup (2026-11-24): settings and profiles behind red / green buttons (Confirm inside, a change turns them red), the top-up renamed, three buttons and a More fold
  const fc4 = await pg.evaluate(() => {
    const st0 = { f: state.cfgFill, p: state.cfgProf }, mx0 = $("maxExpo").value; delete state.cfgFill; delete state.cfgProf; cfgRender();
    const red0 = !$("fillSetChip").classList.contains("ok") && !$("profChip").classList.contains("ok") && getComputedStyle($("fillSetChip")).backgroundColor !== getComputedStyle($("fillSetChip").parentElement).backgroundColor;
    $("fillSetOk").click(); const fOk = $("fillSetChip").classList.contains("ok") && store(key()).cfgFill === fillSig() && !$("fillSet").open;
    $("maxExpo").value = "55"; $("maxExpo").dispatchEvent(new Event("input", { bubbles: true })); const fRed = !$("fillSetChip").classList.contains("ok");
    $("maxExpo").value = mx0; $("maxExpo").dispatchEvent(new Event("input", { bubbles: true })); const fBack = $("fillSetChip").classList.contains("ok");
    $("profOk").click(); const pOk = $("profChip").classList.contains("ok") && store(key()).cfgProf === profSig();
    const sel = document.querySelector("#profList select[data-cid]"); let pRed = null;
    if (sel) { const v0 = sel.value; sel.value = [...sel.options].map(o => o.value).find(v => v && v !== profileOf(nbContests().find(x => String(x.c.id) === sel.dataset.cid).c)); sel.dispatchEvent(new Event("change", { bubbles: true }));
      pRed = !$("profChip").classList.contains("ok"); const s2 = document.querySelector('#profList select[data-cid="' + sel.dataset.cid + '"]'); s2.value = v0; s2.dispatchEvent(new Event("change", { bubbles: true })); }
    const label = document.getElementById("autoTopUp").closest("label").textContent.trim(), hint = /Fill short contests: when a fill still leaves seats open/.test($("fillSet").textContent);
    const vis = [...document.querySelectorAll("#fillButtons > button")].map(b => b.textContent), more = [...document.querySelectorAll("#fillMore .fmore > div")].map(d => d.querySelector("button").textContent + "|" + !!d.querySelector(".mut"));
    state.cfgFill = st0.f; state.cfgProf = st0.p; if (st0.f == null) delete state.cfgFill; if (st0.p == null) delete state.cfgProf; save(); cfgRender();
    return { red0, fOk, fRed, fBack, pOk, pRed, label, hint, vis, more, profOpen: $("profBox").open };
  });
  check("fill tab: Fill settings and Contest profiles behind one button each, red until confirmed for the slate, green after; a change turns them red again (and back on undoing it)",
        fc4.red0 && fc4.fOk && fc4.fRed && fc4.fBack && fc4.pOk && fc4.pRed !== false, JSON.stringify(fc4));
  check("fill tab: Auto top-up reads 'Fill short contests (break caps least)' with a one-line hint; Fill all contests, Export DK entries and Save build visible, the rest in More with a line each",
        fc4.label === "Fill short contests (break caps least)" && fc4.hint && JSON.stringify(fc4.vis) === JSON.stringify(["Fill all contests", "Export DK entries", "Save build"]) &&
        fc4.more.length === 6 && fc4.more.every(x => /\|true$/.test(x)), JSON.stringify(fc4));
  // the operator's case (2026-11-20, a Fill-step row's "use" clipped off the name): at 1280px in the Fill step every
  // action button is in the L / X group and is what a click at its centre lands on
  await pg.setViewportSize({ width: 1280, height: 900 });
  const fact = await pg.evaluate(() => {
    renderPlayers();
    const acts = [...document.querySelectorAll("#fillPlayersSlot #players .row .qout, #fillPlayersSlot #players .row .deepin")].filter(b => b.offsetParent);
    return { n: acts.length, fill: $("players").classList.contains("fillcols"), inLx: acts.every(b => b.closest(".lx")),
             hit: acts.slice(0, 15).every(b => { b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b; }) };
  });
  check("player table (Fill step, 1280px): out / play / use / drop in the L / X group and clickable", fact.fill && fact.n > 0 && fact.inLx && fact.hit, JSON.stringify(fact));
  await pg.setViewportSize({ width: 1100, height: 900 });
  dialogs = [];
  const nBank = await pg.evaluate(() => BANK.lineups.length);
  pg.removeAllListeners("dialog"); pg.once("dialog", d => { dialogs.push(d.message()); d.dismiss(); });
  await pg.click("#bankClear");
  check("Clear bank asks first (dismissed: the bank stays)", dialogs.length === 1 && /Clear the bank/.test(dialogs[0]) && (await pg.evaluate(() => BANK.lineups.length)) === nBank, JSON.stringify(dialogs));
  pg.on("dialog", d => { dialogs.push(d.message()); d.accept(); });
  await pg.evaluate(() => showStep("fill"));
  check("one screen: the live summary, this contest and tonight (ROI, top 10%, top 1%, cash), and the top tenth by sim value", /Tonight: \d+ entr/.test(nb_sum1) && /ROI/.test(nb_sum1) && /top 10%/.test(nb_sum1) && /top 1%/.test(nb_sum1) && /cash/.test(nb_sum1) && /Top tenth by sim value: \d+ lineup/.test(nb_sum1), nb_sum1);
  // Add and Remove from the list: the pick, its contest's portfolio, the tab and the summary move together
  const nb_addRm = await pg.evaluate(async () => {
    const cid = BP.review, before = BP.b.picked.length, sumB = document.getElementById("nbSum").textContent;
    if (before >= BP.o.n) { const r = document.querySelector("#nbList tr.picked button.bpRm"); r.click(); }
    const mid = BP.b.picked.length, add = document.querySelector("#nbList tr:not(.picked) button.bpAdd") || document.querySelector("#nbList tr:not(.picked) button.bpForce");
    if (!add) return { skipped: true };
    const k = +add.closest("tr").dataset.k; add.click();
    const after = BP.b.picked.length, inPF = PF[cid].includes(BP.idx[k]), tab = document.querySelector('#nbTabs button[data-cid="' + cid + '"]').textContent;
    document.querySelector('#nbList tr.picked[data-k="' + k + '"] button.bpRm').click();
    return { mid, after, inPF, tabOk: new RegExp(" " + after + "/").test(tab), back: BP.b.picked.length === mid && !PF[cid].includes(BP.idx[k]), sumMoved: document.getElementById("nbSum").textContent !== "" };
  });
  check("one screen: Add from the list picks it into the contest's portfolio and its tab; Remove takes it out", !nb_addRm.skipped && nb_addRm.after === nb_addRm.mid + 1 && nb_addRm.inPF && nb_addRm.tabOk && nb_addRm.back, JSON.stringify(nb_addRm));
  // guided fill: Next best pinned on top (the unpicked, unfiltered lineup adding the most under every cap) with its computed
  // reason; one tap adds it, the list re-scores and the next appears; the header: filled / total, ROI, top 1%, cash and the
  // core players against their caps here and tonight; Finish for me fills the rest
  const pf0 = await pg.evaluate(() => JSON.stringify(PF));      // put back after the guided fill and swap tests
  const mn1 = await pg.evaluate(() => { const v = [$("maxNight").value, $("maxExpo").value]; $("maxNight").value = ""; $("maxExpo").value = "100"; review(BP.review); return v; });   // the fixture's 7 entries leave little under the caps
  const gd = await pg.evaluate(() => {
    while (BP.b.picked.length >= BP.o.n - 1 && BP.b.picked.length) { BP.b.remove(BP.b.picked[BP.b.picked.length - 1]); bpRescore(); bpCommit(); }
    bpRender();
    const want = (() => { let best = -1; for (let k = 0; k < BP.pool.length; k++) { if (BP.b.picked.includes(k) || bpHidden(k) || !BP.scores[k] || bpBlocks(k).length) continue; if (best < 0 || BP.scores[k].value > BP.scores[best].value) best = k; } return best; })();
    const g = document.getElementById("nbGuide"), btn = g && g.querySelector(".nbNext .bpAdd"), why = g && g.querySelector(".nbWhy"), top = document.getElementById("nbList").firstElementChild === g;
    const k = btn ? +btn.dataset.k : null, before = BP.b.picked.length, sum = document.getElementById("nbSum").textContent, core = document.getElementById("nbCore");
    const capRow = g && g.querySelector(".nbCapped"), capOk = !capRow || /capped: .+ at (the night cap )?\d+%|capped: (Min unique \d|Max core \d+%)/.test(capRow.textContent);
    btn && btn.click();
    const g2 = document.getElementById("nbGuide"), k2 = g2.querySelector(".nbNext .bpAdd") ? +g2.querySelector(".nbNext .bpAdd").dataset.k : null;
    return { want, k, top, why: why && why.textContent, before, after: BP.b.picked.length, inPF: PF[BP.review].includes(BP.idx[k]), k2, sum, n: BP.o.n,
             core: core && core.textContent, nightOn: nightLimit() < Infinity, capOk };
  });
  check("guided fill: Next best pinned atop the list is the lineup adding the most under every cap, with its reason (+$ added: top 1% on nights your set misses (no <most-held player>)); one tap adds it and the next appears",
        gd.top && gd.k === gd.want && /^\+\$[\d,]+\.\d\d added(: (top 1% on|cashes on) \d+\.\d% of nights your set (misses|doesn't))?( \(no [^)]+\))?$/.test(gd.why) &&
        gd.after === gd.before + 1 && gd.inPF && gd.k2 != null && gd.k2 !== gd.k && gd.capOk, JSON.stringify(gd));
  check("guided fill: the header shows filled / total, ROI, top 1% and cash, and the core players' exposure against their caps (contest and night)",
        new RegExp(gd.before + "/" + gd.n + " filled · ROI .+ top 1% .+ cash").test(gd.sum) && /^core: [^,]+ \d+\/\d+( \(night \d+\/\d+\))?(, [^,]+ \d+\/\d+( \(night \d+\/\d+\))?)*$/.test(gd.core) && (!gd.nightOn || /\(night \d+\/\d+\)/.test(gd.core)), JSON.stringify(gd));
  await pg.evaluate(() => { document.getElementById("autoTopUp").checked = true; });
  await pg.click("#nbGuide .nbFinish");
  await pg.waitForFunction(() => BP.b.picked.length >= BP.o.n || /stopped at/.test(document.getElementById("bpStatus").textContent), null, { timeout: 120000 });
  const fin = await pg.evaluate(() => { const r = { n: BP.b.picked.length, of: BP.o.n, pf: PF[BP.review].length, full: /Set full/.test(document.getElementById("nbGuide").textContent) };
    document.getElementById("autoTopUp").checked = false; return r; });
  await pg.evaluate(([v, p]) => { $("maxNight").value = v[0]; $("maxExpo").value = v[1]; PF = JSON.parse(p); pfSave(); renderEntries(); review(BP.review); }, [mn1, pf0]);
  check("guided fill: Finish for me fills the rest (Auto-fill, then Auto top-up), and the guide says the set is full", fin.n === fin.of && fin.pf === fin.of && fin.full, JSON.stringify(fin));
  // Swap one in: the rule (template 5, +set) on tonight's most-held player, put at the night cap, so bringing him in
  // breaks it. Off: no swap leaves a contest over a cap it wasn't over (contest, night, Min unique, Max contests per
  // lineup); Break cap: the swaps that break one name it. Apply puts the lineup in; Undo restores the exact portfolios.
  const swp = await pg.evaluate(async () => {
    const used = nightUsed(null), hot = Object.keys(used).sort((a, b) => used[b] - used[a])[0], mn0 = $("maxNight").value;
    $("maxNight").value = "";            // first pass: the night cap off (the fixture's 7 entries leave it binding everywhere); contest, Min unique, uses, core on
    const type0 = $("rtType").value, sel0 = [...$("rtList").selectedOptions].map(o => o.value), inKept = {};
    finalIdx().forEach(bi => BANK.lineups[bi].ids.forEach(id => { inKept[id] = (inKept[id] || 0) + 1; }));
    const roomy = Object.keys(inKept).filter(id => id !== hot).sort((a, b) => inKept[b] - inKept[a])[0];   // in the most kept lineups
    [...$("rtList").options].forEach(o => { o.selected = false; }); rtSet([roomy], 1);
    const viol = (pf) => {         // every player / lineup past a cap in a set of portfolios: "kind:cid:key" -> how far
      const v = {}, nu = {}, uses = {}, nl = nightLimit(), mu = maxUses(), minU = Math.max(1, +$("minUnique").value || 1);
      Object.keys(pf).forEach(cid => pf[cid].forEach(bi => { uses[bi] = (uses[bi] || 0) + 1; BANK.lineups[bi].ids.forEach(id => { nu[id] = (nu[id] || 0) + 1; }); }));
      Object.keys(nu).forEach(id => { if (nu[id] > nl) v["night::" + id] = nu[id] - nl; });
      Object.keys(uses).forEach(bi => { if (uses[bi] > mu) v["uses::" + bi] = uses[bi] - mu; });
      nbContests().forEach(x => { const cid = String(x.c.id), c = {}, L = pf[cid] || [], o = pickRules(x.n);
        L.forEach(bi => BANK.lineups[bi].ids.forEach(id => { c[id] = (c[id] || 0) + 1; }));
        Object.keys(c).forEach(id => { const lim = DKSim.expoLimit(Math.min(o.maxExpo, state.cap[id] != null && state.cap[id] !== "" ? +state.cap[id] / 100 : 1), x.n); if (c[id] > lim) v["contest:" + cid + ":" + id] = c[id] - lim; });
        L.forEach((a, i) => L.forEach((b, j) => { if (j > i && BANK.lineups[a].ids.filter(id => BANK.lineups[b].ids.includes(id)).length > 8 - minU) v["unique:" + cid + ":" + a + "|" + b] = 1; }));
      });
      return v;
    };
    const after = s => { const pf = JSON.parse(JSON.stringify(PF)); pf[s.cid] = s.out == null ? (pf[s.cid] || []).concat([s.inn]) : pf[s.cid].map(bi => bi === s.out ? s.inn : bi); return pf; };
    const worse = s => { const v0 = viol(PF), v1 = viol(after(s)); return Object.keys(v1).filter(k => v1[k] > (v0[k] || 0)); };
    document.getElementById("swinOpen").click();
    for (let t = 0; t < 600 && SWIN.list == null && !/Set the rule|No kept|No swap|failed/.test($("swinBox").textContent); t++) await new Promise(r => setTimeout(r, 100));
    const off = (SWIN.list || []).map(s => ({ brk: s.brk.length, worse: worse(s), hasHot: BANK.lineups[s.inn].ids.includes(hot), outHot: s.out != null && BANK.lineups[s.out].ids.includes(hot) }));
    const rowsOff = document.querySelectorAll("#swinBox .swr").length, boldHot = [...document.querySelectorAll("#swinBox .swr b")].some(b => b.textContent === shortName(byId(roomy).name));
    $("maxNight").value = String(Math.max(1, Math.floor(100 * used[hot] / nightEntries())));     // second pass: tonight's most-held player at the night cap
    const offHot = (await (async () => { [...$("rtList").options].forEach(o => { o.selected = false; }); rtSet([hot], 1); await swinFind();     // the at-cap player, Break cap off
      return (SWIN.list || []).map(s => ({ brk: s.brk.length, worse: worse(s), hasHot: BANK.lineups[s.inn].ids.includes(hot), outHot: s.out != null && BANK.lineups[s.out].ids.includes(hot) })); })());
    document.getElementById("swinBreak").click();       // Break cap on: re-runs
    for (let t = 0; t < 600 && !(SWIN.brk && SWIN.list != null) && !/No swap|failed/.test($("swinBox").textContent); t++) await new Promise(r => setTimeout(r, 100));
    const on = (SWIN.list || []).map(s => ({ brk: s.brk, worse: worse(s).length, outHot: s.out != null && BANK.lineups[s.out].ids.includes(hot) }));
    const named = on.filter(s => !s.outHot).every(s => s.brk.some(b => b === shortName(byId(hot).name) + " night " + $("maxNight").value + "%"));
    const shown = [...document.querySelectorAll("#swinBox .swr")].map(x => x.textContent);
    // apply the first, then undo
    const snap = JSON.stringify(PF), s0 = SWIN.list && SWIN.list[0];
    document.querySelector("#swinBox .swinApply") && document.querySelector("#swinBox .swinApply").click();
    const applied = !!s0 && PF[s0.cid].includes(s0.inn) && (s0.out == null || !PF[s0.cid].includes(s0.out)) && JSON.stringify(PF) !== snap && !document.getElementById("swinUndo").disabled;
    const stored = !!s0 && JSON.stringify(store("dkcbb-pf:" + slate.draft_group_id)) === JSON.stringify(PF);
    document.getElementById("swinUndo").click();
    const back = JSON.stringify(PF) === snap && JSON.stringify(store("dkcbb-pf:" + slate.draft_group_id)) === snap && document.getElementById("swinUndo").disabled;
    SWIN.brk = false; $("maxNight").value = mn0;
    [...$("rtList").options].forEach(o => { o.selected = sel0.includes(o.value); }); $("rtType").value = type0; rtChips();
    return { box: $("swinBox").textContent.slice(0, 300), hot: shortName(byId(hot).name), roomy: shortName(byId(roomy).name), off, offHot, rowsOff, boldHot, on: on.length, named, shown: shown.slice(0, 2), applied, stored, back, rule: SWIN.rule && SWIN.rule.label };
  });
  check("swap one in: with Break cap off, the best (up to 5) swaps across the night, none leaving a contest over a cap it wasn't over (contest, night, Min unique, Max contests per lineup); the at-cap player comes in only by taking him out; the rule's players in bold",
        swp.off.length > 0 && swp.off.concat(swp.offHot).every(x => x.brk === 0 && x.worse.length === 0) && swp.offHot.every(x => !x.hasHot || x.outHot) &&
        swp.rowsOff === swp.off.length && swp.rowsOff <= 5 && swp.boldHot, JSON.stringify(swp));
  check("swap one in: Break cap lists the swaps that break one, each naming the cap (\"<player> night <n>%\"), with EV and ROI change",
        swp.on > 0 && swp.named && swp.shown.every(t => /→ .+ · EV [+-]\$[\d,]+\.\d\d/.test(t)), JSON.stringify(swp));
  check("swap one in: Apply puts the lineup in (saved), Undo restores the exact portfolios", swp.applied && swp.stored && swp.back, JSON.stringify(swp));
  check("swap one in keeps clear of Late swap: one #swapBox (in the Swap step), Late swap's SWAP state intact",
        await pg.evaluate(() => document.querySelectorAll("#swapBox").length === 1 && !!document.getElementById("swapBox").closest("#stepSwap") &&
          Array.isArray(SWAP.stand) && "use" in SWAP && !("brk" in SWAP) && !!document.getElementById("swinBox").closest("#stepFill")));
  await pg.evaluate(p => { PF = JSON.parse(p); pfSave(); renderEntries(); review(BP.review); }, pf0);
  // the Cut tab's Players list (2026-11-24): Own / Bank / Cut (▲▼ at 5+ points off Bank) / Δ own, no Min, every column sorts, Cut high to low by default; the Bank tab's list untouched
  const ctl = await pg.evaluate(() => {
    const step0 = stepNow(), cs0 = view.cutSort, cd0 = view.cutDir; delete view.cutSort; delete view.cutDir;
    showStep("bank"); renderPlayers(); const bankHeads = [...document.querySelectorAll("#players .head span[data-sort]")].map(x => x.firstChild.textContent.replace(/ [↓↑]$/, ""));
    showStep("cut"); const p = document.getElementById("players");
    const heads = [...p.querySelectorAll(".head span[data-sort]")].map(x => x.firstChild.textContent.replace(/ [↓↑]$/, "")), kc = cutKeptShare(), bk = bankShare();
    const rowsC = [...p.querySelectorAll(".row")].map(e => byId(e.dataset.id)).filter(r => r.status !== "Out");
    const sorted = rowsC.every((r, i) => i === 0 || (kc[rowsC[i - 1].id] || 0) >= (kc[r.id] || 0) - 1e-12);
    const cellsOk = [...p.querySelectorAll(".row")].slice(0, 40).every(e => { const r = byId(e.dataset.id), c = kc[r.id] || 0, d = Math.round(100 * c - own(r)), cut = e.querySelector(".col-cut"), dn = e.querySelector(".col-down");
      const arrow = Math.abs(c - (bk[r.id] || 0)) >= 0.05 ? (c > (bk[r.id] || 0) ? "▲" : "▼") : "";
      return cut.textContent === Math.round(100 * c) + "%" + arrow && dn.textContent === (d > 0 ? "+" : "") + d && dn.classList.contains("up") === (d > 0) && dn.classList.contains("dn") === (d < 0) && !e.querySelector(".col-min"); });
    const arrows = [...p.querySelectorAll(".row .col-cut .ar")].length;
    p.querySelector('.head [data-sort="down"]').click();
    const dsorted = (() => { const r2 = [...p.querySelectorAll(".row")].map(e => byId(e.dataset.id)).filter(r => r.status !== "Out"); return r2.every((r, i) => i === 0 || 100 * (kc[r2[i - 1].id] || 0) - own(r2[i - 1]) >= 100 * (kc[r.id] || 0) - own(r) - 1e-9); })();
    p.querySelector('.head [data-sort="maxp"]').click(); const maxSorts = view.cutSort === "maxp";
    const bankSort = view.sort;
    const fits = [...p.querySelectorAll(".row")][0].getBoundingClientRect().width <= p.getBoundingClientRect().width + 1 || getComputedStyle(p).overflowX === "auto";
    view.cutSort = cs0; view.cutDir = cd0; if (cs0 == null) delete view.cutSort; if (cd0 == null) delete view.cutDir;
    showStep("bank"); const bankAfter = [...document.querySelectorAll("#players .head span[data-sort]")].map(x => x.firstChild.textContent.replace(/ [↓↑]$/, ""));
    showStep(step0); renderPlayers();
    return { bankHeads, heads, sorted, cellsOk, arrows, dsorted, maxSorts, bankSort, bankAfter, fits };
  });
  check("Cut tab Players list: Own, Bank, Cut (▲/▼ at 5+ points off Bank), Δ own (green / red), no Min; Cut high to low by default; Δ own and Min% / Max% sort; the Bank tab's list unchanged",
        ctl.heads.join("|") === "Player|Pos|Team|Opp|Sal|Proj|Val|Own|Bank|Cut|Δ own|MPG|QMIN|OBPR|DK avg|Cash|Read|Min%|Max%" && ctl.sorted && ctl.cellsOk && ctl.dsorted && ctl.maxSorts &&
        ctl.bankHeads.includes("Min") && !ctl.bankHeads.includes("Cut") && JSON.stringify(ctl.bankHeads) === JSON.stringify(ctl.bankAfter) && ctl.fits, JSON.stringify(ctl));
  // fill against the cut, on the Fill tab (2026-11-24, moved from the Cut tables): the contest table, its expanded row's lineups and flags, the scorecard scoped to it, a flagged row into Swap one in; the Cut tables as before
  const fc = await pg.evaluate(async () => {
    const pfSnap = JSON.stringify(PF), mn0 = $("maxNight").value, cs = nbContests(), cid = String(BP.review), open0 = view.ftOpen, step0 = stepNow();
    showStep("fill"); view.ftOpen = null;
    const cutHeads = () => ({ idea: [...document.querySelectorAll("#ideaTable th")].map(t => t.textContent.replace(/ [↓↑]$/, "").replace(/ \(i\)$/, "")), pl: [...document.querySelectorAll("#cutShares table th")].map(t => t.textContent), toggle: !!document.querySelector(".fcscope") });
    // no entries: no scorecard; the Cut tables as before
    PF = {}; pfSave(); renderCut(); const none = { card: !!document.getElementById("fcIdeaTable"), cut: cutHeads() };
    // a hand-built set: this contest takes the biggest idea's kept lineups only (8), another contest 4 of the rest
    const kc = ideaCounts(CUT.keep), big = Object.keys(kc).sort((a, b) => kc[b] - kc[a])[0];
    const mine = CUT.keep.filter(bi => lineupGroups(bi).includes(big)).slice(0, 8), rest = CUT.keep.filter(bi => !lineupGroups(bi).includes(big)).slice(0, 4);
    const other = cs.map(x => String(x.c.id)).find(c => c !== cid);
    PF = { [cid]: mine }; if (other) PF[other] = rest; pfSave(); renderCut();
    const cutWith = cutHeads();
    // the contest table: a row a contest, ours / entries and the fill status
    const ct = [...document.querySelectorAll("#fillContests tr[data-ftc]")].map(tr => ({ cid: tr.dataset.ftc, ours: tr.cells[1].textContent, fill: tr.cells[7].textContent }));
    const ctOk = ct.length === cs.length && cs.every(x => { const r = ct.find(y => y.cid === String(x.c.id)), h = (PF[String(x.c.id)] || []).length; return r && r.ours === h + "/" + x.n && (h ? (h >= x.n ? /^full/.test(r.fill) : r.fill === "short " + (x.n - h)) : r.fill === "empty"); });
    const ents = mine.concat(other ? rest : []), E = ents.length, ec = ideaCounts(ents), st = fcIdeaStats();
    const row = [...document.querySelectorAll("#fcIdeaTable tr[data-idea]")].find(tr => tr.dataset.idea === big), cells = row ? [...row.cells].map(c => c.textContent) : [];
    const ks = kc[big] / CUT.keep.length, want = { ent: ec[big] + " (" + Math.round(100 * ec[big] / E) + "%)", vs: (Math.round(100 * (ec[big] / E - ks)) > 0 ? "+" : "") + Math.round(100 * (ec[big] / E - ks)) };
    const entOk = st.E === E && st.by[big].ent === ec[big] && cells[1] === Math.round(100 * ks) + "%" && cells[2] === want.ent && cells[3] === want.vs && cells[4] === (fcFlag(ec[big], ks, E) || "") &&
      /Whole night · \d+ entries/.test(document.querySelector("#fillTable .ftscope").textContent);
    // the flag rule: 5+ points AND 2+ entries off expected (both edges inclusive)
    const flags = [fcFlag(3, 0.5, 10), fcFlag(4, 0.5, 10), fcFlag(18, 0.1, 20), fcFlag(2, 0.06, 100), fcFlag(3, 0.125, 40), fcFlag(7, 0.125, 40), fcFlag(6, 0.125, 40)];
    // expanding a contest row: its lineups inline, the scorecard scoped to it (the label says so), collapsing goes back to the night
    document.querySelector(`#fillContests tr[data-ftc="${cid}"]`).click();
    const exp = { lineups: document.querySelectorAll("#fillTable .ftx .ftl").length, E: fcIdeaStats().E, scope: document.querySelector("#fillTable .ftscope").textContent, builder: !!document.querySelector("#fillTable .ftx .ftBuild") };
    document.querySelector(`#fillContests tr[data-ftc="${cid}"]`).click();
    const back = fcIdeaStats().E === E && /Whole night/.test(document.querySelector("#fillTable .ftscope").textContent);
    // a player at the night cap: Why "night cap" on his light row
    const pk = {}; CUT.keep.forEach(bi => BANK.lineups[bi].ids.forEach(id => { pk[id] = (pk[id] || 0) + 1; }));
    const P = Object.keys(pk).sort((a, b) => pk[b] - pk[a])[0], withP = CUT.keep.filter(bi => BANK.lineups[bi].ids.includes(P)), noP = CUT.keep.filter(bi => !BANK.lineups[bi].ids.includes(P));
    PF = { [cid]: [withP[0]].concat(noP.slice(0, 9)) }; $("maxNight").value = "1"; pfSave();
    const prow = document.querySelector(`#fcPlayerTable tr[data-id="${P}"]`), pc = prow ? [...prow.cells].map(c => c.textContent) : [];
    const capWhy = fcPlayerWhy(P), capOk = capWhy === "night cap" && prow && prow.dataset.flag === "light" && pc[pc.length - 1] === "night cap";
    const absSorted = (() => { const v = [...document.querySelectorAll("#fcPlayerTable tr[data-id]")].map(tr => Math.abs(parseFloat(tr.cells[3].textContent))); return v.every((x, i) => i === 0 || v[i - 1] >= x); })();
    $("maxNight").value = mn0;
    // a light idea row: Swap one in on that idea's kept lineups, the swap-out the weakest entry of the heaviest idea, within the caps
    const tgt = Object.keys(kc).sort((a, b) => kc[b] - kc[a]).find(g => CUT.keep.filter(bi => !lineupGroups(bi).includes(g)).length >= 8);
    PF = { [cid]: CUT.keep.filter(bi => !lineupGroups(bi).includes(tgt)).slice(0, Math.max(8, cs.find(x => String(x.c.id) === cid).n)) }; pfSave();
    const lightRow = document.querySelector('#fcIdeaTable tr[data-flag="light"]');
    let swap = null;
    if (lightRow) {
      const g = lightRow.dataset.idea, val = fcVal(), heavyIdea = fcIdeaStats().list.filter(x => x.flag === "heavy").sort((a, b) => b.vs - a.vs)[0];
      lightRow.click();
      for (let t = 0; t < 600 && SWIN.list == null && !/Nothing|failed/.test($("swinBox").textContent); t++) await new Promise(r => setTimeout(r, 100));
      const nu = {}; Object.keys(PF).forEach(c => PF[c].forEach(bi => BANK.lineups[bi].ids.forEach(id => { nu[id] = (nu[id] || 0) + 1; })));
      const L = SWIN.list || [], out = SWIN.ctx && SWIN.ctx.out;
      const uniqE = Object.keys(PF).reduce((a, c) => a.concat(PF[c]), []).filter((b, i, a) => a.indexOf(b) === i);
      const weakOk = out == null || (heavyIdea ? lineupGroups(out).includes(heavyIdea.idea) : true) && uniqE.filter(bi => !lineupGroups(bi).includes(g) && (!heavyIdea || lineupGroups(bi).includes(heavyIdea.idea))).every(bi => (val[bi] || 0) >= (val[out] || 0));
      const inOk = L.every(s => lineupGroups(s.inn).includes(g) && s.out === out && s.brk.length === 0);
      const capsOk = L.every(s => { const pf = JSON.parse(JSON.stringify(PF)); pf[s.cid] = pf[s.cid].map(bi => bi === s.out ? s.inn : bi); const o = pickRules(cs.find(x => String(x.c.id) === s.cid).n), c = {};
        pf[s.cid].forEach(bi => BANK.lineups[bi].ids.forEach(id => { c[id] = (c[id] || 0) + 1; }));
        const nb = {}; Object.keys(pf).forEach(k => pf[k].forEach(bi => BANK.lineups[bi].ids.forEach(id => { nb[id] = (nb[id] || 0) + 1; })));
        return Object.keys(c).every(id => c[id] <= DKSim.expoLimit(Math.min(o.maxExpo, state.cap[id] != null && state.cap[id] !== "" ? +state.cap[id] / 100 : 1), o.n) || c[id] <= (PF[s.cid].filter(bi => BANK.lineups[bi].ids.includes(id)).length)) &&
          Object.keys(nb).every(id => nightLimit() === Infinity || nb[id] <= nightLimit() || nb[id] <= (nu[id] || 0)); });
      const box = $("swinBox").textContent;
      let applied = null;
      if (L.length) { const before = fcIdeaStats().by[g].ent; document.querySelector("#swinBox .swinApply").click(); applied = fcIdeaStats().by[g].ent > before && [...document.querySelectorAll("#fcIdeaTable tr[data-idea]")].some(tr => tr.dataset.idea === g) &&
        document.querySelector(`#fillContests tr[data-ftc="${L[0].cid}"]`) != null; document.getElementById("swinUndo").click(); }
      swap = { g, n: L.length, weakOk, inOk, capsOk, applied, msg: L.length ? "" : box.slice(0, 160), label: SWIN.ctx && SWIN.ctx.label };
    }
    PF = JSON.parse(pfSnap); view.ftOpen = open0; save(); pfSave(); renderEntries(); review(BP.review); renderCut(); $("swinBox").hidden = true; SWIN.ctx = null; showStep(step0);
    return { none, cutWith, ct, ctOk, entOk, want, flags, exp, back, capWhy, capOk, absSorted, swap, big, mineN: mine.length };
  });
  const cutWas = "Idea|Banked|Shared|Kept|Share|Top tenth|Sim ROI|Top 10%|Top 1%|Cash|Avg own|Cores", plWas = "Player|Sal|Field own|Bank|Kept|Change";
  check("fill against the cut moved to the Fill tab: the Cut step's idea table and Players: bank against the cut are exactly as before, with or without entries (no Entered / vs cut / Flag / Why, no scope toggle)",
        fc.none.cut.idea.join("|") === cutWas && fc.cutWith.idea.join("|") === cutWas && fc.none.cut.pl.join("|") === plWas && fc.cutWith.pl.join("|") === plWas && !fc.cutWith.toggle && !fc.none.card, JSON.stringify(fc));
  check("fill tab contest table: a row a contest with ours / entries and the fill status (full / short N / empty)", fc.ctOk, JSON.stringify(fc.ct));
  check("fill tab scorecard: ideas against the cut (Kept, Entered with its share, vs cut, Flag) match a hand-built set, whole night with no contest expanded",
        fc.entOk, JSON.stringify(fc));
  check("fill against the cut: the flag needs 5+ points AND 2+ entries off expected (light under, heavy over, both edges inclusive)",
        JSON.stringify(fc.flags) === JSON.stringify(["light", "", "heavy", "", "light", "heavy", ""]), JSON.stringify(fc.flags));
  check("fill tab: expanding a contest row shows its entered lineups inline (and Open in builder), scopes the scorecard to it with its name; collapsing goes back to the whole night",
        fc.exp.lineups === fc.mineN && fc.exp.E === fc.mineN && !/Whole night/.test(fc.exp.scope) && fc.exp.builder && fc.back, JSON.stringify(fc.exp));
  check("fill tab scorecard: a light player held by the night cap says so (Why: night cap); players sorted by |vs cut|", fc.capOk && fc.absSorted, JSON.stringify(fc));
  check("fill tab scorecard: a light idea row opens Swap one in on that idea's kept lineups, the swap-out the weakest entry of the heaviest idea, every swap within the caps (or one line saying what blocks); Apply moves the scorecard and the contest table",
        !!fc.swap && (fc.swap.n > 0 ? fc.swap.weakOk && fc.swap.inOk && fc.swap.capsOk && fc.swap.applied : /^.*(Nothing fits: |Nothing to swap)/.test(fc.swap.msg)), JSON.stringify(fc.swap));
  // remove part of the bank (2026-11-24): an idea's Remove / a fold's Remove ticked; a lineup goes only when all its tags go; entries and the cut remapped, the cut stale
  dialogs = [];
  const rmv = await pg.evaluate(() => {
    const snap = JSON.stringify({ B: BANK, C: CUT, P: PF }), n0 = BANK.lineups.length, step0 = stepNow();
    showStep("bank");
    const ui = { rm: document.querySelectorAll("#bankBox button[data-rmgroup]").length, rows: document.querySelectorAll("#bankBox button[data-test]").length,
                 ticked: [...document.querySelectorAll("#bankBox details[data-fold-group] .rmTicked")].length, folds: document.querySelectorAll("#bankBox details[data-fold-group]").length };
    const cnt = {}; BANK.tags.forEach(ts => ts.forEach(t => { cnt[t] = (cnt[t] || 0) + 1; }));
    const T1 = Object.keys(cnt).filter(t => cnt[t] >= 3).sort((a, b) => cnt[a] - cnt[b])[0];
    const mine = BANK.tags.map((ts, i) => ts.includes(T1) ? i : -1).filter(i => i >= 0), other = Object.keys(cnt).find(t => t !== T1);
    const shared = mine[0]; BANK.tags[shared] = BANK.tags[shared].concat([other]);          // drawn under T1 and another: stays
    const goneIdx = mine.filter(i => BANK.tags[i].every(t => t === T1)), sharedIds = BANK.lineups[shared].ids.join(",");
    const cid = Object.keys(PF).find(k => PF[k].length) || String(nbContests()[0].c.id);
    PF[cid] = [goneIdx[0]].concat((PF[cid] || []).filter(bi => !goneIdx.includes(bi)).slice(0, 3));
    const keptIds = CUT && CUT.keep ? CUT.keep.filter(bi => !goneIdx.includes(bi)).map(bi => BANK.lineups[bi].ids.join(",")) : [];
    const entIds = Object.keys(PF).reduce((a, k) => a.concat(PF[k].filter(bi => !goneIdx.includes(bi)).map(bi => k + ":" + BANK.lineups[bi].ids.join(","))), []).sort();
    const entGone = Object.keys(PF).reduce((t, k) => t + PF[k].filter(bi => goneIdx.includes(bi)).length, 0);
    bankRemoveAsk([T1]);
    const after = { n: BANK.lineups.length, sharedKept: BANK.lineups.some((L, i) => L.ids.join(",") === sharedIds && !BANK.tags[i].includes(T1) && BANK.tags[i].includes(other)),
      noT1: !BANK.tags.some(ts => ts.includes(T1)), pfValid: Object.keys(PF).every(k => PF[k].every(bi => BANK.lineups[bi])),
      ents: Object.keys(PF).reduce((a, k) => a.concat(PF[k].map(bi => k + ":" + BANK.lineups[bi].ids.join(","))), []).sort(),
      keep: CUT && CUT.keep ? CUT.keep.map(bi => BANK.lineups[bi].ids.join(",")) : [], vals: CUT && CUT.board && CUT.board.values ? CUT.board.values.length : null,
      stale: !!(CUT && CUT.stale), note: !!document.getElementById("cutStale") || (showStep("cut"), !!document.getElementById("cutStale")), msg: $("cutStatus").textContent };
    BANK = JSON.parse(snap).B; CUT = JSON.parse(snap).C; PF = JSON.parse(snap).P; bankSaveState(); cutSave(); pfSave(); renderBank(); renderEntries(); review(BP && BP.review || cid); showStep(step0);
    return { ui, T1, gone: goneIdx.length, n0, entGone, after, keptSame: JSON.stringify(after.keep) === JSON.stringify(keptIds), entSame: JSON.stringify(after.ents) === JSON.stringify(entIds) };
  });
  check("remove part of the bank: each idea row has Remove, each tags fold Remove ticked; one confirm with the counts and the entries among them",
        rmv.ui.rm === rmv.ui.rows && rmv.ui.rm > 0 && rmv.ui.ticked === rmv.ui.folds && dialogs.length === 1 &&
        new RegExp("^Remove 1 tag, " + rmv.gone + " lineups\\? " + rmv.entGone + " of your contest entr").test(dialogs[0]) && /The cut will need re-running/.test(dialogs[0]), JSON.stringify([rmv, dialogs]));
  check("remove part of the bank: a lineup goes only when every tag it carries is removed (one also drawn under a kept tag stays, without the removed tag); entries out of the portfolios, the rest and the kept pool remapped exactly; the cut marked stale",
        rmv.after.n === rmv.n0 - rmv.gone && rmv.after.sharedKept && rmv.after.noT1 && rmv.after.pfValid && rmv.entSame && rmv.keptSame && rmv.after.vals === rmv.after.keep.length &&
        rmv.after.stale && rmv.after.note && /Removed \d+ of [\d,]+ lineups \(1 tag\), \d+ entr(y|ies) out of the portfolios\. The cut is stale/.test(rmv.after.msg), JSON.stringify(rmv));
  // the Players list under the lineups: this contest's and tonight's exposure, the room under the binding cap
  const nb_pp = await pg.evaluate(() => {
    const id = BP.pool[BP.b.picked[0]].ids[0], r = document.querySelector('#fillPlayersSlot #players .row[data-id="' + id + '"]');
    const heads = [...document.querySelectorAll("#fillPlayersSlot #players .head > span")].map(x => x.textContent.replace(/ [↓↑]$/, "")), cells = [...r.children].map(x => x.textContent);
    const at = h => cells[heads.indexOf(h)];
    const here = BP.b.picked.filter(k => BP.pool[k].ids.includes(id)).length, night = (nightUsed(BP.review)[id] || 0) + here, lim = bpLimits()[id];
    const dc = Math.round(100 * (night / nightEntries() - (cutKeptShare()[id] || 0))), cutTxt = Math.round(100 * (cutKeptShare()[id] || 0)) + "%";
    const cashShown = [...document.querySelectorAll("#fillPlayersSlot #players .head .col-cash")].some(x => getComputedStyle(x).display !== "none");
    return { here: at("Here"), night: at("Tonight"), dcut: at("\u0394 cut"), cut: at("Cut"), cashShown, wantHere: Math.round(100 * here / BP.o.n) + "%", wantNight: Math.round(100 * night / nightEntries()) + "%",
             wantD: (dc > 0 ? "+" : "") + dc, wantCut: cutTxt };
  });
  check("one screen: the Players list under the lineups shows his exposure here and tonight, his share of the cut, and Tonight minus Cut (no Cash column)",
        nb_pp.here === nb_pp.wantHere && nb_pp.night === nb_pp.wantNight && nb_pp.dcut === nb_pp.wantD && nb_pp.cut === nb_pp.wantCut && !nb_pp.cashShown, JSON.stringify(nb_pp));
  const nb_tap = await pg.evaluate(() => { const id = BP.pool[0].ids[0], nm = () => document.querySelector('#fillPlayersSlot #players .row[data-id="' + id + '"] .nm');
    nm().click(); const a = bpFilt.p[id], shownA = [...document.querySelectorAll("#nbList tr[data-k]:not(.picked)")].every(tr => BP.pool[+tr.dataset.k].ids.includes(id));
    nm().click(); const b = bpFilt.p[id], shownB = [...document.querySelectorAll("#nbList tr[data-k]:not(.picked)")].every(tr => !BP.pool[+tr.dataset.k].ids.includes(id));
    nm().click(); return [a, b, bpFilt.p[id] || "off", shownA, shownB]; });
  check("one screen: tapping a player's name in the Players list cycles with, without, off and filters the lineups", JSON.stringify(nb_tap) === JSON.stringify(["with", "without", "off", true, true]), JSON.stringify(nb_tap));
  // variants fold under their parent
  const nb_fold = await pg.evaluate(() => {
    for (const x of nbContests()) {
      review(String(x.c.id));
      const btn = document.querySelector("#nbList .nbKids");
      if (!btn) continue;
      const pk = +btn.dataset.k; btn.click();
      const kids = [...document.querySelectorAll("#nbList tr.kid")].map(tr => +tr.dataset.k);
      const ok = kids.length > 0 && kids.every(k => /^variant of #\d+$/.test(BANK.tags[BP.idx[k]][0]) && CUT.keep[+BANK.tags[BP.idx[k]][0].split("#")[1] - 1] === BP.idx[pk]);
      const loose = [...document.querySelectorAll("#nbList tr[data-k]:not(.kid):not(.picked)")].some(tr => kids.includes(+tr.dataset.k));
      return { found: true, kids: kids.length, ok, loose };
    }
    const vars = BANK.tags.filter(t => /^variant of/.test(t[0])).length;
    return { found: false, vars };
  });
  check("one screen: variants fold under their parent (expanding inline), not as rows of their own", nb_fold.found ? nb_fold.ok && !nb_fold.loose : nb_fold.vars === 0, JSON.stringify(nb_fold));
  // Pairs and Cores open in the right pane; Players comes back
  await pg.click('#nbRTabs button[data-rt="pair"]');
  const nb_side = await pg.evaluate(() => ({ inPane: document.getElementById("bpSide").parentNode.id, tab: bpTab, rows: document.querySelectorAll("#bpSideList .srow[data-key]").length }));
  await pg.click('#nbRTabs button[data-rt="p"]');
  check("one screen: Pairs and Cores as tabs above the Players list (in its place), Players back after", nb_side.inPane === "fillSideSlot" && nb_side.tab === "pair" && nb_side.rows > 0 &&
        (await pg.evaluate(() => !document.getElementById("playersSec").hidden && document.getElementById("playersSec").parentNode.id === "fillPlayersSlot" && bpTab === "p")), JSON.stringify(nb_side));
  // Export from the top bar: one row per entry with a lineup, no lineup twice in a contest
  const [nb_dl9] = await Promise.all([pg.waitForEvent("download"), pg.click("#pfExport")]);
  const nb_out9 = fs.readFileSync(await nb_dl9.path(), "utf8").trim().split(/\r?\n/).map(l => l.split(","));
  const nb_per = {}; let nb_twice = 0;
  nb_out9.slice(1).forEach(r => { const k = r[2] + ":" + r.slice(4, 12).slice().sort().join("|"); if (nb_per[k]) nb_twice++; nb_per[k] = 1; });
  // C6: the latest tips in UTIL: no G / F-slot player tips later than a UTIL player he could legally swap with
  const tipOfId = id => Date.parse(P[id].game_start || "") || 0, canG = id => isG(P[id]), canF = id => isF(P[id]);
  const lateBad = nb_out9.slice(1).filter(r => r[4]).filter(r => { const sl = r.slice(4, 12), util = sl.slice(6, 8);
    return sl.slice(0, 6).some((p, j) => util.some(u => tipOfId(p) > tipOfId(u) && (j < 3 ? canG(u) : canF(u)))); });
  check("export: the latest-tipping players in the UTIL slots wherever positions allow (a reorder only)", nb_out9.length > 1 && lateBad.length === 0, JSON.stringify(lateBad.slice(0, 2)));
  check("one screen: Export from the top bar, DraftKings' header, no lineup twice in one contest", nb_out9[0].slice(0, 4).join(",") === "Entry ID,Contest Name,Contest ID,Entry Fee" && nb_out9.length > 1 && nb_twice === 0, nb_out9.length + " rows, " + nb_twice + " nb_twice");
  // Classic view: the same portfolios, the outputs back in place
  const nb_pfNB = await pg.evaluate(() => JSON.stringify(PF));
  await pg.click("#nbOff");
  check("Classic view: back to the old layout with the same portfolios", await pg.evaluate(p => !document.getElementById("classic3").hidden && document.getElementById("nb").hidden &&
        document.getElementById("entriesBox").parentNode.id === "s2out" && document.getElementById("cutStatus").nextElementSibling.id === "stepBank" && JSON.stringify(PF) === p &&
        document.getElementById("playersSec").parentNode.id === "playersHome", nb_pfNB));
  await pg.fill("#maxUse", "1");
  // Quick lineup: one top-Proj lineup under the draw panel (rules, locks, excludes), in DK slot order; Another: the next best
  const ql = await pg.evaluate(async () => {
    const PANEL = ["levW", "minSal", "maxTeam", "stackN", "maxOwn", "lowN"], pv = PANEL.map(id => document.getElementById(id).value), sb = document.getElementById("stackBoth").checked, R0 = state.rules;
    PANEL.forEach(id => { document.getElementById(id).value = ""; }); document.getElementById("stackBoth").checked = false; state.rules = [];
    const L0 = state.lock, X0 = state.excl, wait = async () => { for (let t = 0; t < 6000 && document.getElementById("quickRun").disabled; t++) await new Promise(r => setTimeout(r, 30)); };
    const live = rows.filter(r => usable(r) && proj(r) >= DKSim.MIN_PROJ).sort((a, b) => a.salary - b.salary);
    const lk = [live[Math.floor(live.length / 2)].id, live[Math.floor(live.length / 3)].id];
    state.lock = { [lk[0]]: true, [lk[1]]: true }; state.excl = {};
    document.getElementById("quickRun").click(); await wait();
    const a = QUICK[0], sum = L => L.ids.reduce((t, id) => t + proj(byId(id)), 0);
    const rowsShown = document.querySelectorAll("#quickBox table.quick tbody tr").length;
    const slotsOk = a.slots.every((id, i) => i < 3 ? DKSim.isG(byId(id)) : i < 6 ? DKSim.isF(byId(id)) : true);
    const sal = a.ids.reduce((t, id) => t + byId(id).salary, 0);
    document.getElementById("quickMore").click(); await wait();
    const b2 = QUICK[1], differs = b2 && b2.ids.some(id => a.ids.indexOf(id) < 0), notBetter = b2 && sum(b2) <= sum(a) + 1e-6;
    const drop = a.ids.find(id => lk.indexOf(id) < 0); state.excl = { [drop]: true };
    document.getElementById("quickRun").click(); await wait();
    const c = QUICK[0], gone = QUICK.length === 1 && c.ids.indexOf(drop) < 0 && lk.every(id => c.ids.indexOf(id) >= 0);
    // the panel's rules apply: never these two unlocked players of the last lineup together; a Min salary
    const pair = c.ids.filter(id => lk.indexOf(id) < 0).slice(0, 2);
    state.rules = [{ type: "never", ids: pair, label: "never" }]; document.getElementById("minSal").value = "49500";
    document.getElementById("quickRun").click(); await wait();
    const d = QUICK[0], ruled = !!d && !pair.every(id => d.ids.indexOf(id) >= 0) && d.ids.reduce((t, id) => t + byId(id).salary, 0) >= 49500 && /1 rule, min \$49,500/.test(document.getElementById("quickBox").textContent);
    // Quick sim: Lineups sim-night draws under the panel, each alone in the contest picked, best ROI first; tap a row for its lineup
    state.rules = []; document.getElementById("minSal").value = ""; document.getElementById("quickN").value = "20";
    const opts = document.getElementById("quickContest").options.length;
    document.getElementById("quickSim").click(); await wait();
    const q = QSIM, roiOrder = q && q.order.every((k, i) => i === 0 || q.v[q.order[i - 1]] >= q.v[k]);
    const simRows = document.querySelectorAll("#quickBox table.qsim tbody tr").length, allLocked = q && q.L.every(L => lk.every(id => L.ids.indexOf(id) >= 0) && L.ids.indexOf(drop) < 0);
    const second = document.querySelectorAll("#quickBox table.qsim tbody tr")[1]; if (second) second.click();
    const tapped = q && QSIM.sel === q.order[1] && /Lineup #2/.test(document.getElementById("quickBox").textContent) && document.querySelectorAll("#quickBox table.quick:not(.qsim) tbody tr").length === 8;
    const sim = { opts, simRows, roiOrder, allLocked, tapped, topA: q && q.tier[q.order[0]] === "A", distinct: q && new Set(q.L.map(L => L.ids.slice().sort().join())).size, contest: q && q.c.id, drawn: q && q.drawn, rounds: q && q.rounds, allN: q && q.allN, RN: q && q.RN, S: q && q.S };
    state.lock = L0; state.excl = X0; state.rules = R0; PANEL.forEach((id, i) => { document.getElementById(id).value = pv[i]; }); document.getElementById("stackBoth").checked = sb;
    QUICK = []; QSIM = null; renderQuick();
    return { ruled, sim, n: a.ids.length, locked: lk.every(id => a.ids.indexOf(id) >= 0), rowsShown, slotsOk, sal, differs, notBetter, gone, hidden: document.getElementById("quickMore").hidden };
  });
  check("Quick lineup: 8 players with both locks, legal slots and salary, shown in a table; Another differs and is no better; an exclude takes effect; nothing kept after",
        ql.n === 8 && ql.locked && ql.rowsShown === 8 && ql.slotsOk && ql.sal <= 50000 && ql.differs && ql.notBetter && ql.gone && ql.hidden, JSON.stringify(ql));
  check("Quick lineup follows the draw panel: a never rule and a Min salary hold, and the note lists them", ql.ruled, JSON.stringify(ql));
  check("Quick sim: 200 drawn and cut in waves to 20 distinct lineups under the locks and excludes, best ROI first with the top in tier A, ROI over every round's nights; a tap shows that lineup's card",
        ql.sim.opts > 0 && ql.sim.simRows === 20 && ql.sim.simRows === ql.sim.distinct && ql.sim.drawn > 100 && ql.sim.rounds >= 2 && ql.sim.allN === ql.sim.rounds * ql.sim.RN + ql.sim.S && ql.sim.roiOrder && ql.sim.allLocked && ql.sim.topA && ql.sim.tapped, JSON.stringify(ql.sim));
  // the quick card in DraftKings' order with the latest tips in UTIL: one late-game player and two same-game players at
  // different salaries -> the late one first in UTIL, the higher-salary same-game one in the other UTIL
  const qlate = await pg.evaluate(async () => {
    const wait = async () => { for (let t = 0; t < 400 && document.getElementById("quickRun").disabled; t++) await new Promise(r => setTimeout(r, 30)); };
    const L0 = state.lock, X0 = state.excl, R0 = state.rules; state.lock = {}; state.excl = {}; state.rules = [];
    document.getElementById("quickRun").click(); await wait();
    const ids = QUICK[0].ids, by = id => byId(id), saved = rows.map(r => [r, r.game_start]);
    const legal = (u) => { const rest = ids.filter(id => u.indexOf(id) < 0).map(by);
      return rest.filter(r => DKSim.isG(r) && !DKSim.isF(r)).length <= 3 && rest.filter(r => DKSim.isF(r) && !DKSim.isG(r)).length <= 3; };
    let pick = null;
    for (const late of ids) for (const a of ids) for (const b of ids) {
      if (pick || late === a || late === b || a >= b || by(a).salary === by(b).salary) continue;
      const hi = by(a).salary > by(b).salary ? a : b, lo = hi === a ? b : a;
      if (legal([late, hi]) && legal([late, lo])) pick = { late, hi, lo };
    }
    if (!pick) { state.lock = L0; state.excl = X0; state.rules = R0; QUICK = []; renderQuick(); return { skipped: true }; }
    const t0 = Date.parse("2026-11-22T17:00:00Z");
    rows.forEach(r => { if (ids.indexOf(r.id) >= 0) r.game_start = new Date(t0).toISOString(); });
    by(pick.late).game_start = new Date(t0 + 3 * 3600e3).toISOString();
    by(pick.hi).game_start = by(pick.lo).game_start = new Date(t0 + 3600e3).toISOString();
    renderQuick();
    const cells = [...document.querySelectorAll("#quickBox table.quick tbody tr")].map(tr => [tr.children[0].textContent, tr.children[1].childNodes[0].textContent.replace(/ \(L\)$/, "").trim()]);
    const out = { util: cells.slice(6).map(c => c[0]).join(), names: cells.slice(6).map(c => c[1]), want: [by(pick.late).name, by(pick.hi).name], slots: cells.map(c => c[0]).join() };
    saved.forEach(([r, g]) => { r.game_start = g; }); state.lock = L0; state.excl = X0; state.rules = R0; QUICK = []; renderQuick();
    return out;
  });
  check("quick card: the latest tip and, of two same-game players, the higher salary in UTIL (DraftKings' slot order kept)",
        !qlate.skipped && qlate.slots === "G,G,G,F,F,F,UTIL,UTIL" && JSON.stringify(qlate.names) === JSON.stringify(qlate.want), JSON.stringify(qlate));
  // zero-games players (2026-11-21): a card scaled by zero_gp shows "0 games" with the hover, is a punt at his scaled
  // minutes, "back" restores his unadjusted numbers in one tap (kept in the slate's settings), the dimmed tag re-applies;
  // a Questionable zero-games card takes no Q factor on top (gatedProj)
  const zg = await pg.evaluate(() => {
    const r = rows.filter(x => usable(x) && !x.status && (x.min || 0) >= 20).sort((a, b) => (b.fp_dk || 0) - (a.fp_dk || 0))[0];
    const keep = JSON.stringify(slate.players[r.id]), Z0 = JSON.stringify(state.zeroBack || {});
    const orig = {}; ZERO_FIELDS.forEach(k => { if (r[k] != null) orig[k] = r[k]; });
    ZERO_FIELDS.forEach(k => { if (r[k] != null) r[k] = Math.round(r[k] * 0.041 * 10) / 10; });
    r.zero_gp = { team_games: 5, f: 0.041, orig }; delete r._zero; state.zeroBack = {};
    zeroApply(); applyOuts(); renderPlayers();
    const tag = () => document.querySelector('#players .row[data-id="' + r.id + '"] .tag.zero');
    const out = { title: tag() && tag().getAttribute("title"), on: tag() && !tag().classList.contains("off"), punt: !usable(r), fp: r.fp_dk, back: !!document.querySelector('#players .row[data-id="' + r.id + '"] .zback') };
    document.querySelector('#players .row[data-id="' + r.id + '"] .zback').click();
    out.restored = r.fp_dk === orig.fp_dk && r.min === orig.min && !r.zero_gp && tag().classList.contains("off") && !!state.zeroBack[r.id] && usable(r);
    tag().click();
    out.again = r.zero_gp && r.fp_dk === Math.round(orig.fp_dk * 0.041 * 10) / 10 && !state.zeroBack[r.id];
    const q = Object.assign({}, r, { status: "Questionable" });
    out.noQ = DKSim.gatedProj(q, gate) === DKSim.gatedProj(Object.assign({}, r, { status: "" }), gate);
    // put the row back as the card had it
    Object.keys(r).forEach(k => { if (k !== "id") delete r[k]; }); Object.assign(r, JSON.parse(keep)); r._status0 = r.status; state.zeroBack = JSON.parse(Z0); applyOuts(); renderPlayers();
    return out;
  });
  check("0 games: the tag and hover on a scaled card, a punt at his scaled minutes; back restores his unadjusted numbers in one tap (in the pool again), the dimmed tag re-applies; no Q factor on top",
        zg.title === "Has played 0 of his team's 5 games: projected at \u00d70.04. Bring back if news says he's active." && zg.on && zg.punt && zg.back && zg.restored && zg.again && zg.noQ, JSON.stringify(zg));
  // sit risk (2026-11-21): the card's p_play under 0.70 on an in-pool player with no Q / D / Out gets the tag, its hover
  // the chance and the why; Q / Out / X'd players don't; Show: sit risk lists exactly the flagged
  const sr = await pg.evaluate(() => {
    const live = rows.filter(r => usable(r) && !r.status && !isDoubtful(r)).sort((a, b) => proj(b) - proj(a));
    const a = live[0], b = live[1], c = live[2], q = rows.find(r => r.status === "Questionable"), X0 = state.excl, P0 = view.pool;
    const saved = rows.map(r => [r, r.p_play, r.p_play_why]);
    a.p_play = 0.42; a.p_play_why = "missed 2 of last 5 · last game 9 days ago"; b.p_play = 0.69; c.p_play = 0.70;
    if (q) q.p_play = 0.2;
    renderPlayers();
    const tagOf = r => { const el = document.querySelector('#players .row[data-id="' + r.id + '"] .tag.sit'); return el ? el.getAttribute("title") : null; };
    const out = { a: tagOf(a), b: !!tagOf(b), c: !!tagOf(c), q: q ? !!tagOf(q) : false };
    view.pool = "sit"; renderPlayers();
    out.listed = [...document.querySelectorAll("#players .row")].map(x => x.dataset.id).sort().join() === [a.id, b.id].sort().join();
    out.option = !!document.querySelector('#poolShow option[value="sit"]');
    state.excl = Object.assign({}, X0, { [a.id]: true }); view.pool = "all"; renderPlayers(); out.xGone = !tagOf(a);
    state.excl = X0; view.pool = P0; saved.forEach(([r, p, w]) => { if (p == null) delete r.p_play; else r.p_play = p; if (w == null) delete r.p_play_why; else r.p_play_why = w; }); renderPlayers();
    return out;
  });
  check("sit risk: the tag on an in-pool, no-status player under 0.70 with the chance and why on hover; none at 0.70, on a Q or an X'd player; Show: sit risk lists only them",
        sr.a === "Sit risk: 42% to play \u2014 missed 2 of last 5 · last game 9 days ago. Check news before lock." && sr.b && !sr.c && !sr.q && sr.listed && sr.option && sr.xGone, JSON.stringify(sr));
  // the player list on a phone: scrolls sideways under a fixed L / X and name; Sal straight after the name
  await pg.setViewportSize({ width: 390, height: 844 });
  const mob = await pg.evaluate(async () => {
    renderPlayers(); const p = document.getElementById("players"), row = p.querySelector(".row");
    const at = sel => row.querySelector(sel).getBoundingClientRect().left;
    const who0 = at(".who"), lx0 = at(".lx"), third = [...row.children].filter(c => getComputedStyle(c).display !== "none").sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)[2].textContent;
    p.scrollLeft = 300; await new Promise(r => requestAnimationFrame(r));
    const r = { scrolls: p.scrollWidth > p.clientWidth + 100, page: document.documentElement.scrollWidth <= 390, nameW: row.querySelector(".who").getBoundingClientRect().width,
                whoMoved: Math.abs(at(".who") - who0), lxMoved: Math.abs(at(".lx") - lx0), third, moved: p.scrollLeft };
    p.scrollLeft = 0;
    // +set in the pinned L / X group on one line with L and X, the scan's + hidden; a tap adds him to the set and says so
    const rws = [...p.querySelectorAll(".row")], sr = rws.find(x => x.querySelector(".setadd") && !x.querySelector(".act")) || rws.find(x => x.querySelector(".setadd")), sb = sr.querySelector(".setadd");
    const sel0 = [...document.getElementById("rtList").selectedOptions].map(o => o.value), type0 = document.getElementById("rtType").value;
    r.setTop = Math.abs(sb.getBoundingClientRect().top - sr.querySelector(".lock").getBoundingClientRect().top) < 3;
    r.setIn = sb.getBoundingClientRect().right <= sr.querySelector(".who").getBoundingClientRect().left + 1 && getComputedStyle(sb).display !== "none";
    const pb = p.querySelector(".pbank"); r.pbHidden = !pb || getComputedStyle(pb).display === "none";
    sb.click();
    const t = document.getElementById("setToast"), id = sr.dataset.id, nSel = document.getElementById("rtList").selectedOptions.length;
    r.toast = !!t && !t.hidden && t.textContent.indexOf(byId(id).name) >= 0 && t.textContent.indexOf(nSel + " player") >= 0;
    r.inSet = [...document.getElementById("rtList").selectedOptions].some(o => o.value === id);
    [...document.getElementById("rtList").options].forEach(o => { o.selected = sel0.indexOf(o.value) >= 0; }); document.getElementById("rtType").value = type0; rtChips(); showEditor();
    return r;
  });
  // the Fill step's new pieces on a phone: the guide atop the list, the swap box and the top-up setting inside 390px
  const mobFill = await pg.evaluate(async () => {
    const st0 = OPEN_STEP, nb0 = NB.on; showStep("fill"); document.getElementById("fillSet").open = true; if (!nb0) nbSet(true);
    let rm = null; if (NB.on && BP && BP.review) { if (BP.b.picked.length >= BP.o.n) { rm = BP.b.picked[0]; BP.b.remove(rm); bpRescore(); } nbRender(); }
    swinRender("phone check"); await new Promise(r => requestAnimationFrame(r));
    const right = id => { const e = document.getElementById(id); return e && !e.hidden ? Math.round(e.getBoundingClientRect().right) : null; };
    renderProfiles(); document.getElementById("profBox").open = true;
    const r = { page: document.documentElement.scrollWidth, guide: right("nbGuide"), swap: right("swinBox"), top: document.getElementById("autoTopUp").getBoundingClientRect().right,
                prof: right("profList"), profSel: Math.max(0, ...[...document.querySelectorAll("#profList select")].map(x => Math.round(x.getBoundingClientRect().right))), profRows: document.querySelectorAll("#profList .prow").length };
    if (rm != null) { BP.b.add(rm); bpRescore(); nbRender(); }
    $("swinBox").hidden = true; document.getElementById("fillSet").open = false; if (!nb0) nbSet(false); showStep(st0);
    return r;
  });
  check("phone (390px): the guide, the swap box, the Auto top-up setting and the Contest profiles fit without sideways page scroll",
        mobFill.page <= 390 && mobFill.guide > 0 && mobFill.guide <= 390 && mobFill.prof > 0 && mobFill.prof <= 390 && mobFill.profSel <= 390 && mobFill.profRows > 0 && mobFill.swap != null && mobFill.swap <= 390 && mobFill.top <= 390, JSON.stringify(mobFill));
  await pg.setViewportSize({ width: 1100, height: 900 });
  const desk = await pg.evaluate(() => { renderPlayers(); const sb = document.querySelector("#players .row .setadd"), t = document.getElementById("setToast");
    return { set: !!sb && getComputedStyle(sb).display !== "none", lxW: document.querySelector("#players .row .lx").getBoundingClientRect().width, toastHidden: !t || t.hidden || true }; });
  check("phone: +set beside L and X in the pinned group, the scan's + hidden; a tap adds him to template 5's set and a toast gives the set's size",
        mob.setTop && mob.setIn && mob.pbHidden && mob.toast && mob.inSet, JSON.stringify(mob));
  check("desktop: +set where it was (the L / X group at its full width)", desk.set && desk.lxW >= 120, JSON.stringify(desk));
  check("phone: the player list scrolls sideways, L / X and the name stay put, the name 150px, Sal next, the page itself no wider",
        mob.scrolls && mob.page && mob.nameW >= 149 && mob.whoMoved <= 10 && mob.lxMoved <= 5 && /k$/.test(mob.third.trim()) && mob.moved > 0, JSON.stringify(mob));
  // the Swap step (late swap v1): standings at a tip + the entries file -> a card per entry with its proposal, accept boxes,
  // Export off (SWAP_EXPORT) until the read-only night; turned on, the export is valid with the started cells as read
  await pg.route(/site\.api\.espn\.com\/.*summary/, r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ plays: [] }) }));
  const swIn = await pg.evaluate(() => {
    const at = Date.parse("2026-11-17T01:30Z"), started = id => Date.parse(byId(id).game_start || "") < at;
    const F = fieldOf().field.slice(0, 60), c = slate.contests.find(x => x.payouts);
    const lines = ["Rank,EntryId,EntryName,TimeRemaining,Points,Lineup,,Player,Roster Position,%Drafted,FPTS"];
    F.forEach((ids, k) => { const sl = DKSim.assign(ctx(), ids), lab = DKSwap.SLOTS;
      lines.push([k + 1, 9100000001 + k, "user" + k, 0, "", sl.map((id, j) => lab[j] + " " + (started(id) ? byId(id).name : "LOCKED")).join(" ")].join(",")); });
    const ours = DKSim.assign(ctx(), F[0]);
    const ent = "Entry ID,Contest Name,Contest ID,Entry Fee,G,G,G,F,F,F,UTIL,UTIL\r\n" + ["9100000001", '"' + c.name + '"', c.id, "$1"]
      .concat(ours.map(id => '"' + byId(id).name + " (" + id + ")" + (started(id) ? " (LOCKED)" : "") + '"')).join(",") + "\r\n";
    const d = new Date(at), pad = x => String(x).padStart(2, "0");
    return { stand: lines.join("\r\n") + "\r\n", ent, cid: String(c.id), local: d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes()), ours, started: ours.filter(started) };
  });
  await pg.evaluate(() => { SWAP_EXPORT = false; showStep("swap"); });      // the read-only checks first; Export on below
  const sw7 = await pg.evaluate(() => { const sec = document.getElementById("stepSwap"), adv = document.getElementById("swapAdv"), note = sec.querySelector(".note");
    const inAdv = ["swapNights", "swapAt", "swapChalk"].every(id => adv && adv.contains(document.getElementById(id)));
    const scanSwap = document.getElementById("scanBox").hidden; showStep("bank"); const scanBank = document.getElementById("scanBox").hidden; showStep("fill"); const scanFill = document.getElementById("scanBox").hidden;
    showStep("swap");
    return { advClosed: adv && !adv.open, inAdv, nights: document.getElementById("swapNights").value, at: document.getElementById("swapAt").value, chalk: document.getElementById("swapChalk").value,
             noteLen: note.textContent.length, tip: /export/i.test(sec.querySelector("h2 [title]") ? sec.querySelector("h2 [title]").title : ""), noLong: !/At a tip:/.test(note.textContent),
             scanSwap, scanBank, scanFill, keep: ["swapStand", "swapEnt", "swapOnly", "swapSort", "swapRun", "swapPackSave", "swapPackLoad"].every(id => !!document.getElementById(id)),
             noLogBtn: !document.getElementById("swapLogSave") && ![...sec.querySelectorAll("button")].some(b => /Save swap log/.test(b.textContent)),
             row: (() => { const y = id => Math.round(document.getElementById(id).getBoundingClientRect().bottom); return y("swapRun") === y("swapSort") && y("swapSort") === y("swapOnly") &&
               document.getElementById("swapSort").closest("label").nextElementSibling === document.getElementById("swapRun"); })() }; });
  check("Swap tab (#7): one short line under Late swap, the how-to in the heading's (i); Nights / As of / Field leans chalk in a closed Advanced fold at their defaults; the slate scan shows on Bank only; the other controls kept",
        sw7.advClosed && sw7.inAdv && sw7.nights === "1000" && sw7.at === "" && sw7.chalk === "auto" && sw7.noteLen < 140 && sw7.tip && sw7.noLong && sw7.scanSwap && !sw7.scanBank && sw7.scanFill && sw7.keep, JSON.stringify(sw7));
  check("Swap follow-up: Late swap on the Contest / Order row, right after Order; no Save swap log button (the log still written on export)", sw7.row && sw7.noLogBtn, JSON.stringify(sw7));
  // the standings path (Advanced → Field: Contest standings, previous) for the checks below; the default (no standings) after them
  const swDef = await pg.evaluate(() => { const d = { field: document.getElementById("swapField").value, standHidden: document.getElementById("swapStandF").hidden, chalkHidden: document.getElementById("swapChalkF").hidden,
    btn: document.getElementById("swapRun").textContent };
    const f = document.getElementById("swapField"); f.value = "stand"; f.dispatchEvent(new Event("change")); d.standShown = !document.getElementById("swapStandF").hidden; return d; });
  check("late-swap build: the field from projected ownership by default (the standings and chalk controls hidden), the button Late swap; Contest standings brings them back",
        swDef.field === "own" && swDef.standHidden && swDef.chalkHidden && swDef.btn === "Late swap" && swDef.standShown, JSON.stringify(swDef));
  await pg.setInputFiles("#swapStand", { name: "contest-standings-" + swIn.cid + ".csv", mimeType: "text/csv", buffer: Buffer.from(swIn.stand) });
  await pg.setInputFiles("#swapEnt", { name: "DKEntries.csv", mimeType: "text/csv", buffer: Buffer.from(swIn.ent) });
  await pg.fill("#swapAt", swIn.local); await pg.fill("#swapNights", "300");
  await pg.waitForFunction(() => DKSwap && SWAP.ent && SWAP.stand.length === 1, null, { timeout: 10000 });
  await pg.click("#swapRun");
  await pg.waitForFunction(() => !document.getElementById("swapRun").disabled && /entr/.test(document.getElementById("swapStatus").textContent), null, { timeout: 120000 });
  const sw1 = await pg.evaluate(() => ({ status: document.getElementById("swapStatus").textContent, cards: document.querySelectorAll("#swapBox .swapcard").length,
    res: SWAP.res.map(p => ({ steps: p.steps.length, next: p.next, entryId: p.entryId })), exportOff: document.getElementById("swapExport").disabled,
    acc: document.querySelectorAll("#swapBox .swapAcc:checked").length, label: document.querySelector('#stepBar button[data-step="swap"]').textContent }));
  check("Swap: standings + entries file -> one card for the entry with its proposal (or keep), the status naming the contest, field and draws; Export off; the step label counts",
        sw1.cards === 1 && sw1.res.length === 1 && /60 entries \(0 unmatched\)/.test(sw1.status) && sw1.exportOff && /Swap/.test(sw1.label) &&
        sw1.res[0].next.length === 8 && swIn.started.every(id => sw1.res[0].next[swIn.ours.indexOf(id)] === id), JSON.stringify(sw1));
  // kept in the browser: a reload (the slate loaded again) restores the standings and the entries file; the card shows
  // the live points at the button's moment
  const swKeep = await pg.evaluate(async () => {
    await new Promise(r => setTimeout(r, 300));
    const nS = SWAP.stand.length, nE = SWAP.ent.rows.length, res = SWAP.res;
    SWAP.stand = []; SWAP.ent = null; await swapRestore();
    const out = { stand: SWAP.stand.length === nS, ent: !!SWAP.ent && SWAP.ent.rows.length === nE, msg: document.getElementById("swapStatus").textContent,
                  now: typeof res[0].now === "number" && /pts now/.test(document.querySelector("#swapBox .swapcard .hd") ? document.querySelector("#swapBox .swapcard .hd").textContent : "") };
    SWAP.res = res; renderSwap(); out.now = out.now || /pts now/.test(document.querySelector("#swapBox .swapcard .hd").textContent);
    return out;
  });
  check("Swap: the standings and the entries file are kept in this browser for the slate (a reload restores them, no 'Restored from this browser' line); the card shows the live points now",
        swKeep.stand && swKeep.ent && !/Restored from this browser/.test(swKeep.msg) && swKeep.now, JSON.stringify(swKeep));
  // the night so far (2026-11-24): the entries' expected payout now, the fees, the accepted swaps' gain
  const swEV = await pg.evaluate(() => ({ hidden: document.getElementById("swapEV").hidden, txt: document.getElementById("swapEV").textContent,
    want: SWAP.res.reduce((t, p) => t + p.cur.ev, 0) }));
  check("Swap: P&L expected with its 10th-90th range and chance of profit, night by night; the entries' expected payout now, the fees, the accepted swaps' gain",
        !swEV.hidden && /^P&L [+−]\$[\d.]+ expected · range [+−]\$[\d.]+ to [+−]\$[\d.]+ \(10th–90th\) · profit \d+% of nights/.test(swEV.txt) && new RegExp("Your 1 entry now: expected payout \\$" + swEV.want.toFixed(2).replace(".", "\\.")).test(swEV.txt) && /in the money \d+%/.test(swEV.txt), JSON.stringify(swEV));
  // the phone (2026-11-23): a swap pack saved here loads elsewhere (standings and entries file back); the Contest
  // picker lists the loaded contests; the order control re-sorts the cards
  const [dlP] = await Promise.all([pg.waitForEvent("download"), pg.click("#swapPackSave")]);
  const packTxt = fs.readFileSync(await dlP.path(), "utf8");
  const pk0 = await pg.evaluate(() => { const n = [SWAP.stand.length, SWAP.ent.rows.length]; SWAP.stand = []; SWAP.ent = null; SWAP.entText = null; renderSwapList(); return n; });
  await pg.setInputFiles("#swapPackLoad", { name: "swap-pack.json", mimeType: "application/json", buffer: Buffer.from(packTxt) });
  await pg.waitForFunction(() => SWAP.stand.length > 0 && SWAP.ent, null, { timeout: 10000 });
  const pk = await pg.evaluate(() => ({ stand: SWAP.stand.length, ent: SWAP.ent.rows.length, opts: [...document.querySelectorAll("#swapOnly option")].map(o => o.value),
    msg: document.getElementById("swapStatus").textContent }));
  check("Swap: a swap pack carries the standings and entries file to another device; the Contest picker lists the loaded contests",
        JSON.parse(packTxt).kind === "dk-swap-pack" && pk.stand === pk0[0] && pk.ent === pk0[1] && pk.opts.length === pk0[0] + 1 && pk.opts[0] === "" && /Swap pack loaded/.test(pk.msg), JSON.stringify([pk0, pk]));
  // the two field assumptions differing: both answers on the card, a radio picks which one is used (and accepted)
  const swAlt = await pg.evaluate(() => {
    const p = SWAP.res[0], keep = p.alt;
    p.alt = { entryId: p.entryId, ids: p.ids, cur: p.cur, steps: [], next: p.ids.slice(), chalk: 2 }; p.chalk = 1; SWAP.use = {}; renderSwap();
    const radios = document.querySelectorAll("#swapBox .swapUse").length, hasBoth = /field as projected/.test(document.getElementById("swapBox").textContent) && /field on the chalk/.test(document.getElementById("swapBox").textContent);
    const alt = document.querySelector('#swapBox .swapUse[value="alt"]'); alt.checked = true; alt.dispatchEvent(new Event("change", { bubbles: true }));
    const used = SWAP.use[p.entryId] === "alt" && swapPick(p) === p.alt && !SWAP.acc[p.entryId];
    const main = document.querySelector('#swapBox .swapUse[value="main"]'); main.checked = true; main.dispatchEvent(new Event("change", { bubbles: true }));
    const back = swapPick(p) === p && (!p.steps.length || !!SWAP.acc[p.entryId]);
    p.alt = keep; SWAP.use = {}; renderSwap();
    return { radios, hasBoth, used, back };
  });
  check("Swap: when the field assumptions differ the card shows both answers, and the radio picks the one used (its keep unaccepts, back again re-accepts)",
        swAlt.radios === 2 && swAlt.hasBoth && swAlt.used && swAlt.back, JSON.stringify(swAlt));
  // Swap follow-up (2026-11-24): on the Swap tab Own, Actual, Δ sit together and Mine replaces Bank; Mine is the share
  // of your lineups as they stand now, following an accepted swap (and back on unticking it)
  const mine = await pg.evaluate(() => {
    showStep("swap"); renderPlayers();
    const heads = () => [...document.querySelectorAll("#players .head [data-sort]")].map(x => x.dataset.sort);
    const hs = heads(), p = SWAP.res[0], keep = { steps: p.steps, next: p.next, acc: Object.assign({}, SWAP.acc), use: Object.assign({}, SWAP.use) };
    const at = SWAP.at, inDom = id => !!document.querySelector('#players .row[data-id="' + id + '"]'), notStarted = id => !(Date.parse(byId(id).game_start || "") < at);
    const out = p.ids.find(id => id && notStarted(id) && inDom(id)), inn = [...document.querySelectorAll("#players .row")].map(r => r.dataset.id).find(id => notStarted(id) && p.ids.indexOf(id) < 0 && byId(id).status !== "Out");
    p.steps = [{ swap: [out, inn], score: p.cur }]; p.next = p.ids.map(id => id === out ? inn : id); SWAP.use = {}; SWAP.acc = {}; renderSwap();
    const cell = id => { const c = document.querySelector('#players .row[data-id="' + id + '"] .col-mine'); return c ? [c.textContent, c.title] : null; };
    const before = [cell(out), cell(inn)];
    const box = document.querySelector('#swapBox .swapAcc[data-id="' + p.entryId + '"]'); box.checked = true; box.dispatchEvent(new Event("change", { bubbles: true }));
    const after = [cell(out), cell(inn)];
    const box2 = document.querySelector('#swapBox .swapAcc[data-id="' + p.entryId + '"]'); box2.checked = false; box2.dispatchEvent(new Event("change", { bubbles: true }));     // the card re-rendered: its box again
    const undone = [cell(out), cell(inn)];
    p.steps = keep.steps; p.next = keep.next; SWAP.acc = keep.acc; SWAP.use = keep.use; renderSwap();
    showStep("bank"); renderPlayers(); const hb = heads(); showStep("swap");
    return { hs, hb, before, after, undone };
  });
  const ix = k => mine.hs.indexOf(k);
  check("Swap follow-up: on the Swap tab the list reads Own, Actual, Δ, Mine side by side (no Bank, Mine sortable); other tabs keep Bank",
        ix("own") >= 0 && ix("act") === ix("own") + 1 && ix("dact") === ix("own") + 2 && ix("mine") === ix("own") + 3 && ix("bank") < 0 && mine.hb.indexOf("bank") === mine.hb.indexOf("own") + 1 && mine.hb.indexOf("mine") < 0, JSON.stringify([mine.hs, mine.hb]));
  check("Swap follow-up: Mine follows an accepted swap (the player out 100% → 0%, the player in 0% → 100%, 'in 1 of 1 of your lineups now (was 0% before swaps)'), and back when unticked",
        mine.before[0][0] === "100%" && mine.before[1][0] === "0%" && mine.after[0][0] === "0%" && mine.after[1][0] === "100%" && mine.after[1][1] === "in 1 of 1 of your lineups now (was 0% before swaps)" &&
        mine.after[0][1] === "in 0 of 1 of your lineups now (was 100% before swaps)" && mine.undone[0][0] === "100%" && mine.undone[1][0] === "0%", JSON.stringify(mine));
  // Export on (the switch after the read-only night): the file is valid, started cells as read
  const swEx = await pg.evaluate(() => { SWAP_EXPORT = true; SWAP.acc = {}; SWAP.res.forEach(p => { SWAP.acc[p.entryId] = 1; }); renderSwap(); return !document.getElementById("swapExport").disabled; });
  let swOut = null;
  if (sw1.res[0].steps) {
    const [dlS] = await Promise.all([pg.waitForEvent("download"), pg.click("#swapExport")]);
    const txt = fs.readFileSync(await dlS.path(), "utf8");
    swOut = await pg.evaluate(t => { const p = DKSwap.parseEntries(t); return { ids: p.rows[0].ids, cells: p.rows[0].cells }; }, txt);
  }
  const origCells = swIn.ent.split("\r\n")[1];
  check("Swap: with Export on, the edited entries file is the proposal, its started players' cells exactly as read (or nothing to export when it keeps)",
        swEx && (!sw1.res[0].steps || (swOut && swOut.ids.join() === sw1.res[0].next.join() && swIn.started.every(id => swOut.cells[swIn.ours.indexOf(id)].indexOf("(LOCKED)") > 0))),
        JSON.stringify(swOut));
  // the late-swap build (2026-12-04): no standings, Late swap runs each contest of the entries file with its field drawn from
  // projected ownership at the contest's size; canFill (matching) checked against canFillPermute on the page; Uploaded ✓
  // moves the state; a fresh entries file is diffed against it; the first night's note
  const b5a = await pg.evaluate(() => { SWAP.pend = null; renderSwapUp(); const f = document.getElementById("swapField"); f.value = "own"; f.dispatchEvent(new Event("change"));
    return { opts: [...document.querySelectorAll("#swapOnly option")].map(o => o.value), cids: [...new Set(SWAP.ent.rows.map(r => r.contestId))], upHidden: document.getElementById("swapUp").hidden }; });
  await pg.click("#swapRun");
  await pg.waitForFunction(() => !document.getElementById("swapRun").disabled && /entr/.test(document.getElementById("swapStatus").textContent), null, { timeout: 120000 });
  const b5 = await pg.evaluate(() => {
    const p = SWAP.res[0], c = slate.contests.find(x => String(x.id) === p.cid), at = SWAP.at, st = id => Date.parse(byId(id).game_start || "") < at;
    // equivalence on the page: every candidate set the swaps try for this entry, matching vs every order
    const stm = {}; Object.keys(SWAP.by).forEach(id => { if (st(id)) stm[id] = 1; });
    const lu = p.ids.map((id, k) => [DKSwap.SLOTS[k], id]), open = lu.filter(x => !stm[x[1]]), hid = open.map(x => x[1]), slots = open.map(x => x[0]);
    const pool = rows.filter(r => !st(r.id) && r.status !== "Out").map(r => r.id);
    let n = 0, diff = 0, yes = 0;
    hid.forEach(o => pool.forEach(i => { const nh = hid.filter(x => x !== o).concat([i]); n++; const a = DKSwap.canFill(nh, slots, SWAP.by), b = DKSwap.canFillPermute(nh, slots, SWAP.by); if (a) yes++; if (a !== b) diff++; }));
    return { n: SWAP.res.length, N: p.N, size: c.size, chalk: p.chalk, alt: !!p.alt, status: document.getElementById("swapStatus").textContent,
             keepStarted: p.next.every((id, k) => !st(p.ids[k]) || id === p.ids[k]), eq: { n, diff, yes } };
  });
  check("late-swap build: Late swap with no standings, one run per contest (no other-chalk run), the field at the contest's size drawn from projected ownership, started players kept; the Contest picker lists the entries file's contests",
        b5.n === 1 && b5.N === b5.size && b5.chalk === 1 && !b5.alt && b5.keepStarted && /entries \(1 yours\), the field drawn from projected ownership/.test(b5.status) &&
        JSON.stringify(b5a.opts) === JSON.stringify([""].concat(b5a.cids)) && b5a.upHidden, JSON.stringify([b5, b5a]));
  check("late-swap build: on the page, canFill (matching) gives canFillPermute's answer on every candidate set the swaps try (" + b5.eq.n + " sets, " + b5.eq.yes + " fillable)", b5.eq.n > 100 && b5.eq.diff === 0 && b5.eq.yes > 0 && b5.eq.yes < b5.eq.n, JSON.stringify(b5.eq));
  const b5x = await pg.evaluate(() => {      // an export with one legal swap in it, then Uploaded ✓
    try { localStorage.removeItem("dkcbb:swapUpDay"); } catch (e) {}
    const at = SWAP.at, st = id => Date.parse(byId(id).game_start || "") < at, r0 = SWAP.ent.rows[0], stm = {};
    Object.keys(SWAP.by).forEach(id => { if (st(id)) stm[id] = 1; });
    const pool = rows.filter(r => !st(r.id) && r.status !== "Out").map(r => r.id), c = DKSwap.swaps(r0.ids.map((id, k) => [DKSwap.SLOTS[k], id]), stm, pool, SWAP.by)[0];
    const x = DKSwap.exportEntries(SWAP.ent, { [r0.entryId]: DKSwap.applySwaps(r0.ids, [c.swap], SWAP.by, st) }, SWAP.by, st).csv, before = r0.ids.join();
    SWAP.pend = { ent: DKSwap.parseEntries(x), text: x }; renderSwapUp();
    const up = { shown: !document.getElementById("swapUp").hidden, btn: !!document.getElementById("swapUploaded"), first: (document.getElementById("swapUpFirst") || {}).textContent || "", entSame: SWAP.ent.rows[0].ids.join() === before };
    document.getElementById("swapUploaded").click();
    up.moved = DKSwap.parseEntries(x).rows[0].ids.join() === SWAP.ent.rows[0].ids.join() && SWAP.ent.rows[0].ids.join() !== before; up.pendGone = !SWAP.pend && document.getElementById("swapUp").hidden;
    up.day = localStorage.getItem("dkcbb:swapUpDay") === slate.day; up.msg = document.getElementById("swapStatus").textContent;
    SWAP.pend = { ent: DKSwap.parseEntries(x), text: x }; renderSwapUp(); up.firstSameDay = !!document.getElementById("swapUpFirst");
    localStorage.setItem("dkcbb:swapUpDay", "2000-01-01"); renderSwapUp(); up.laterNight = !document.getElementById("swapUpFirst") && !!document.getElementById("swapUploaded");
    SWAP.pend = null; renderSwapUp();
    return { up, x };
  });
  check("late-swap build: an export waits for Uploaded ✓ (the state as it was, the note 'First swap tonight: confirm DK accepted the upload' on the first night); the tap moves the state to the export; later nights no note",
        b5x.up.shown && b5x.up.btn && /^First swap tonight: confirm DK accepted the upload/.test(b5x.up.first) && /fresh Edit Entries file/.test(b5x.up.first) && b5x.up.entSame && b5x.up.moved && b5x.up.pendGone &&
        b5x.up.day && /^Uploaded/.test(b5x.up.msg) && b5x.up.firstSameDay && b5x.up.laterNight, JSON.stringify(b5x.up));
  const entLoad = async (txt, pend) => { await pg.evaluate(([x, pd]) => { SWAP.pend = pd ? { ent: DKSwap.parseEntries(pd), text: pd } : null; document.getElementById("swapStatus").textContent = ""; }, [txt, pend]);
    await pg.setInputFiles("#swapEnt", { name: "DKEntries.csv", mimeType: "text/csv", buffer: Buffer.from(txt) });
    await pg.waitForFunction(() => /entries read/.test(document.getElementById("swapStatus").textContent), null, { timeout: 10000 });
    return pg.evaluate(() => ({ msg: document.getElementById("swapStatus").textContent, pend: !!SWAP.pend })); };
  const dOld = await entLoad(swIn.ent, null), dSame = await entLoad(swIn.ent, null), dNot = await entLoad(swIn.ent, b5x.x), dTook = await entLoad(b5x.x, b5x.x);
  await entLoad(swIn.ent, null);       // back to the file as read for the checks below
  check("late-swap build: a fresh entries file is diffed against your lineups here (and a pending export): which entries differ, a match, DK took the upload, DK did not; it becomes the state",
        /1 entry differs from your lineups here \(…\d{4}\): the fresh file is now your lineups/.test(dOld.msg) && /It matches your lineups here \(all 1\)/.test(dSame.msg) &&
        /It matches your last export: DraftKings took the upload/.test(dTook.msg) && /DraftKings did not take the upload/.test(dNot.msg) && !dOld.pend && !dTook.pend && !dNot.pend,
        JSON.stringify([dOld, dSame, dTook, dNot]));
  // the Games bar (2026-12-09, display only): CBB's live sheet, closed by default, its open state kept; the games ordered
  // (tipped by actual points, then by tip); Me / Field / Me − Field; Pts vs Proj and Pace (pre-tip –, Final share 1);
  // the footer's slots still to tip. Made-up entry ids; live points and clocks set by hand as a Late swap press leaves them.
  const gb0 = await pg.evaluate(() => { const bar = document.getElementById("gamesBar"), sec = document.getElementById("stepSwap");
    return { hidden: bar.hidden, open: bar.open, top: sec.querySelector("h2").nextElementSibling === bar, stored: localStorage.getItem("dkcbb:gamesOpen"),
             live: !!SWAP.live && SWAP.live.at === SWAP.at && typeof SWAP.live.ev === "object" }; });
  check("Games bar: on the CBB live sheet (the Swap step), right under its heading, closed by default; a Late swap press leaves its live state (SWAP.live at the press)",
        !gb0.hidden && !gb0.open && gb0.top && gb0.stored === null && gb0.live, JSON.stringify(gb0));
  const gb = await pg.evaluate(() => {
    const keep = { ent: SWAP.ent, res: SWAP.res, live: SWAP.live, acc: SWAP.acc, stand: SWAP.stand, at: document.getElementById("swapAt").value, only: document.getElementById("swapOnly").value };
    SWAP.stand = [];                    // no standings: Fld is proj everywhere
    const at = Date.parse("2026-11-17T01:30Z"), d = new Date(at), pad = x => String(x).padStart(2, "0");
    document.getElementById("swapAt").value = d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
    document.getElementById("swapOnly").value = "";
    // four lineups of ours: the field file's first four (legal, made-up entry ids)
    const L = fieldOf().field.slice(0, 4).map(ids => ids.slice());
    SWAP.ent = { rows: L.map((ids, k) => ({ entryId: "8000000" + k, contestId: "1", ids })) }; SWAP.res = null; SWAP.acc = {};
    // live as of 01:05Z: GRAM@UK final, RICH@VT 30 minutes in (2H 10:00), JAC@UGA at the half; CARK@OKST tipped at 01:00 with no plays
    const ev = g => rows.find(r => r.game === g).event, pts = {};
    rows.forEach((r, i) => { if (["GRAM@UK", "RICH@VT", "JAC@UGA"].includes(r.game)) pts[r.id] = r.status === "Out" ? 0 : (i % 7) * 2.25; });
    SWAP.live = { at: Date.parse("2026-11-17T01:05Z"), pts, ev: { [ev("GRAM@UK")]: { el: 40, per: 2, clock: "0:00", done: true }, [ev("RICH@VT")]: { el: 30, per: 2, clock: "10:00", done: false },
      [ev("JAC@UGA")]: { el: 20, per: 1, clock: "0:00", done: false } } };
    renderGamesBar();
    const P = {}, O = {}; rows.forEach(r => { P[r.id] = proj(r); O[r.id] = own(r); });
    const grab = () => ({ blocks: [...document.querySelectorAll("#gamesBar .gb-g")].map(b => ({ game: b.dataset.game, line: [...b.querySelector(".gb-gl").children].map(x => x.textContent),
        fld: b.querySelector(".gb-md") && b.querySelector(".gb-md").dataset.fld, teams: [...b.querySelectorAll(".gb-t")].map(t => [...t.children].map(x => [x.textContent, x.className])) })),
      head: [...document.querySelectorAll("#gamesBar .gb-h > span")].map(x => x.textContent), cols: document.getElementById("gamesBody").style.getPropertyValue("--gb-cols"),
      foot: document.getElementById("gamesFoot").textContent, footTitle: document.getElementById("gamesFoot").title });
    const g0 = grab();
    const out = { L, pts, P, O, rows: rows.map(r => ({ id: r.id, team: r.team, game: r.game, status: r.status || "", gs: r.game_start })), blocks: g0.blocks, head: g0.head, cols: g0.cols,
                  foot: g0.foot, footTitle: g0.footTitle, sum: document.getElementById("gamesSum").textContent,
                  tip3: new Date("2026-11-17T03:00Z").toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) };
    // real mode (2026-12-10): a made-up Pull Up Jumper standings file whose %Drafted lists players of GRAM@UK and RICH@VT
    // (unique names only); JAC@UGA and CARK@OKST tipped but unlisted, the rest not tipped: those stay proj
    const uniq = rows.filter(r => rows.filter(x => x.name === r.name).length === 1), drafted = {};
    uniq.filter(r => ["GRAM@UK", "RICH@VT"].includes(r.game)).forEach((r, i) => { if (i % 3) drafted[r.id] = { name: r.name, pct: +(5 + (i * 7.3) % 41).toFixed(2) }; });
    const stand = "Rank,EntryId,EntryName,TimeRemaining,Points,Lineup,,Player,Roster Position,%Drafted,FPTS\r\n1,9000001,someone (1/1),0,10,G X,," +
      Object.values(drafted).map((d, k) => (k ? ",,,,,,," : "") + d.name + ",UTIL," + d.pct.toFixed(2) + "%,1").join("\r\n") + "\r\n";
    SWAP.stand = [{ name: "contest-standings-424242.csv", text: stand, at: 1, contest: "CBB $5 Pull Up Jumper" }];
    renderGamesBar();
    window.__gbFix = { ent: SWAP.ent, live: SWAP.live, stand: SWAP.stand, at: document.getElementById("swapAt").value };      // for the phone check below
    const g1 = grab(); out.real = g1; out.drafted = Object.fromEntries(Object.entries(drafted).map(([id, d]) => [id, d.pct]));
    out.realAct = (() => { const A = swapActual(); return A ? { name: A.src.name, games: Object.keys(A.games).sort() } : null; })();
    // blank columns hidden: no lineups, no live score, before any tip -> % lineups, per lu, ± and Pace are blank for every team
    const keepPF = PF; SWAP.stand = []; SWAP.ent = null; PF = {}; SWAP.live = null;
    const d0 = new Date(Date.parse("2026-11-16T20:00Z"));
    document.getElementById("swapAt").value = d0.getFullYear() + "-" + pad(d0.getMonth() + 1) + "-" + pad(d0.getDate()) + "T" + pad(d0.getHours()) + ":" + pad(d0.getMinutes());
    renderGamesBar(); out.blank = grab(); PF = keepPF;
    // the pace by the pure function: pre-tip (none), live share, Final share 1
    const S = gamesSummary({ rows, L, live: window.__gbFix.live, now: at, proj, own });
    out.S = S.games.map(g => ({ game: g.game, share: g.share, status: g.status, teams: g.teams.map(t => ({ team: t.team, act: t.act, proj: t.proj, pace: t.pace })) }));
    // gamesLive from plays: the last play before the moment, End Game -> done
    const pl = [{ wallclock: "2026-11-17T00:10:00Z", period: { number: 1 }, clock: { displayValue: "12:00" }, type: { text: "JumpShot" } },
                { wallclock: "2026-11-17T00:50:00Z", period: { number: 2 }, clock: { displayValue: "15:00" }, type: { text: "JumpShot" } },
                { wallclock: "2026-11-17T01:40:00Z", period: { number: 2 }, clock: { displayValue: "0:00" }, type: { text: "End Game" } }];
    const gl1 = gamesLive({ pts: {} }, { e: pl }, Date.parse("2026-11-17T01:00Z")).ev.e, gl2 = gamesLive({ pts: {} }, { e: pl }, Date.parse("2026-11-17T02:00Z")).ev.e;
    out.gl = { mid: gl1, midTxt: gamesClock(gl1), end: gl2, endTxt: gamesClock(gl2), ot: gamesClock({ per: 4, clock: "1:10" }) };
    SWAP.ent = keep.ent; SWAP.res = keep.res; SWAP.live = keep.live; SWAP.acc = keep.acc; SWAP.stand = keep.stand; document.getElementById("swapAt").value = keep.at; document.getElementById("swapOnly").value = keep.only; renderGamesBar();
    return out;
  });
  {
    // independently: every team of every game from the slate, its players' Proj (Outs 0) and Own; the four lineups
    const teamsOf = {}, at = Date.parse("2026-11-17T01:30Z"), tipOfG = {}, liveG = { "GRAM@UK": 1, "RICH@VT": 0.75, "JAC@UGA": 0.5 };
    gb.rows.forEach(r => { (teamsOf[r.game] = teamsOf[r.game] || {})[r.team] = (teamsOf[r.game][r.team] || []).concat([r]); if (!tipOfG[r.game] || r.gs < tipOfG[r.game]) tipOfG[r.game] = r.gs; });
    const tAct = (g, t) => liveG[g] != null ? teamsOf[g][t].reduce((s, r) => s + (gb.pts[r.id] || 0), 0) : null;
    const gAct = g => liveG[g] != null ? Object.keys(teamsOf[g]).reduce((s, t) => s + tAct(g, t), 0) : null;
    const tipped = g => Date.parse(tipOfG[g]) < at, G = Object.keys(teamsOf);
    const want = G.filter(tipped).sort((a, b) => (gAct(b) == null ? -1 : gAct(b)) - (gAct(a) == null ? -1 : gAct(a)))
      .concat(G.filter(g => !tipped(g)).sort((a, b) => tipOfG[a].localeCompare(tipOfG[b]) || a.localeCompare(b)));
    check("Games bar order: tipped games first by actual DK points (highest first; a tipped game with no live score after them), then the rest by tip time",
          JSON.stringify(gb.blocks.map(b => b.game)) === JSON.stringify(want) && want[3] === "CARK@OKST" && want.slice(4).join() === "LBS@UCLA,PORST@STMRY", JSON.stringify([gb.blocks.map(b => b.game), want]));
    // exposure: Me % (lineups with 1+), Me average, Field (own summed /100), Me − Field
    const f2 = v => v.toFixed(2), bad = [];
    gb.blocks.forEach(b => b.teams.forEach(cells => {
      const t = cells[0][0], ps = teamsOf[b.game][t], ids = new Set(ps.map(r => r.id));
      const cnt = gb.L.map(l => l.filter(id => ids.has(id)).length), me = cnt.filter(c => c > 0).length / gb.L.length, avg = cnt.reduce((s, c) => s + c, 0) / gb.L.length;
      const fld = ps.reduce((s, r) => s + (gb.O[r.id] || 0) / 100, 0), dif = avg - fld;
      const wantD = (dif >= 0 ? "+" : "−") + f2(Math.abs(dif)), wantCls = dif >= 0.05 ? "gb-up" : dif <= -0.05 ? "gb-dn" : "";
      if (cells[1][0] !== Math.round(100 * me) + "%" || cells[2][0] !== f2(avg) || cells[3][0] !== f2(fld) || cells[4][0] !== wantD || cells[4][1] !== wantCls)
        bad.push([b.game, t, cells.map(c => c[0]), Math.round(100 * me) + "%", f2(avg), f2(fld), wantD]);
    }));
    const nTeams = gb.blocks.reduce((s, b) => s + b.teams.length, 0), someMe = gb.blocks.some(b => b.teams.some(c => c[1][0] !== "0%"));
    check("Games bar exposure: per team % lineups (lineups with 1+) and per lu (average players) in two columns, Fld (projected ownership summed /100), ± = per lu − Fld coloured by sign (" + nTeams + " teams, two rows a game)",
          !bad.length && nTeams === 12 && gb.blocks.every(b => b.teams.length === 2) && someMe, JSON.stringify(bad.slice(0, 3)));
    check("Games bar headers (2026-12-10): Team, % lineups, per lu, Fld, ±, DK pts, Pace, seven grid columns",
          JSON.stringify(gb.head) === JSON.stringify(["Team", "% lineups", "per lu", "Fld", "±", "DK pts", "Pace"]) && gb.cols.trim().split(/\s+(?![^(]*\))/).length === 7, JSON.stringify([gb.head, gb.cols]));
    check("Games bar Fld in proj mode: no standings loaded, every game line reads 'fld proj' and Fld is the shown ownership summed /100 (checked above)",
          gb.blocks.every(b => b.fld === "proj" && / fld proj$/.test(b.line[0])) && /projected ownership \(no standings loaded\)/.test(gb.footTitle), JSON.stringify(gb.blocks.map(b => [b.game, b.line[0]])));
    // real mode: the standings' %Drafted summed /100 in the games they reveal; ± = per lu − Fld there too
    const rbad = [];
    gb.real.blocks.forEach(b => {
      const real = ["GRAM@UK", "RICH@VT"].includes(b.game);
      if (b.fld !== (real ? "real" : "proj") || !new RegExp(" fld " + b.fld + "$").test(b.line[0])) rbad.push([b.game, b.line[0], b.fld]);
      b.teams.forEach(cells => {
        const t = cells[0][0], ps = teamsOf[b.game][t], ids = new Set(ps.map(r => r.id)), avg = gb.L.reduce((s, l) => s + l.filter(id => ids.has(id)).length, 0) / gb.L.length;
        const fld = ps.reduce((s, r) => s + (real ? gb.drafted[r.id] || 0 : gb.O[r.id] || 0) / 100, 0), dif = avg - fld;
        if (cells[3][0] !== f2(fld) || cells[4][0] !== (dif >= 0 ? "+" : "−") + f2(Math.abs(dif)) || cells[2][0] !== f2(avg)) rbad.push([b.game, t, cells.map(c => c[0]), f2(fld)]);
      });
    });
    const someReal = gb.real.blocks.some(b => b.fld === "real" && b.teams.some(c => +c[3][0] > 0));
    check("Games bar Fld in real mode: with standings loaded, a game they reveal reads 'fld real' and Fld = its players' %Drafted summed /100, ± = per lu − Fld; unrevealed games stay 'fld proj'",
          !rbad.length && someReal && gb.realAct && gb.realAct.games.join() === "GRAM@UK,RICH@VT" && /CBB \$5 Pull Up Jumper %Drafted/.test(gb.real.footTitle), JSON.stringify([rbad.slice(0, 3), gb.realAct]));
    // blank columns: no lineups and nothing tipped -> % lineups, per lu, ± and Pace hidden in the header, the rows and the grid
    const bl = gb.blank, blCells = bl.blocks.every(b => b.teams.every(c => c.length === 3 && c[2][0].startsWith("–/")));
    check("Games bar hides a column blank for every team: no lineups and nothing tipped leaves Team, Fld and DK pts (header, rows and a three-column grid)",
          JSON.stringify(bl.head) === JSON.stringify(["Team", "Fld", "DK pts"]) && bl.cols.trim().split(/\s+(?![^(]*\))/).length === 3 && blCells && /^No lineups yet/.test(bl.foot),
          JSON.stringify([bl.head, bl.cols, bl.blocks[0], bl.foot]));
    // pace: actual / (projected x share played); pre-tip –; Final share 1; the game line's actual vs projected
    const pbad = [];
    gb.blocks.forEach(b => {
      const share = !tipped(b.game) ? 0 : liveG[b.game] != null ? liveG[b.game] : null, gp = Object.keys(teamsOf[b.game]).reduce((s, t) => s + teamsOf[b.game][t].reduce((x, r) => x + (r.status === "Out" ? 0 : gb.P[r.id]), 0), 0);
      const st = !tipped(b.game) ? gb.tip3 : { "GRAM@UK": "Final", "RICH@VT": "2H 10:00", "JAC@UGA": "Half", "CARK@OKST": "Tipped" }[b.game];
      if (b.line[0] !== st + " fld proj" || b.line[1] !== (gAct(b.game) == null ? "–" : Math.round(gAct(b.game))) + " / " + Math.round(gp) + " DK pts") pbad.push([b.game, b.line, st]);
      b.teams.forEach(cells => {
        const t = cells[0][0], pj = teamsOf[b.game][t].reduce((x, r) => x + (r.status === "Out" ? 0 : gb.P[r.id]), 0), a = tAct(b.game, t);
        const pace = a != null && share > 0 && pj > 0 ? a / (pj * share) : null, cls = pace == null ? "" : pace > 1.1 ? "hot" : pace < 0.9 ? "cold" : "";
        if (cells[5][0] !== (a == null ? "–" : Math.round(a)) + "/" + Math.round(pj) || cells[6][0] !== (pace == null ? "–" : pace.toFixed(2)) || cells[6][1] !== cls) pbad.push([b.game, t, cells.map(c => c[0]), pace]);
      });
    });
    const sg = Object.fromEntries(gb.S.map(g => [g.game, g]));
    check("Games bar pace: actual / (projected × share played); Final share 1, live 30 of 40 minutes 0.75, the half 0.5; pre-tip and no-score games '–'; hot over 1.1, cold under 0.9; the game line's status and actual / projected labelled 'DK pts'",
          !pbad.length && sg["GRAM@UK"].share === 1 && sg["RICH@VT"].share === 0.75 && sg["JAC@UGA"].share === 0.5 && sg["CARK@OKST"].share === null && sg["LBS@UCLA"].share === 0 &&
          sg["LBS@UCLA"].teams.every(t => t.pace === null && t.act === null) && sg["GRAM@UK"].teams.every(t => Math.abs(t.pace - t.act / t.proj) < 1e-9),
          JSON.stringify(pbad.slice(0, 3)));
    check("Games bar clock from the plays: the last play before the moment (2H 15:00 is 25 minutes in), End Game -> Final; overtime reads 2OT",
          gb.gl.mid.el === 25 && !gb.gl.mid.done && gb.gl.midTxt === "2H 15:00" && gb.gl.end.done && gb.gl.endTxt === "Final" && gb.gl.ot === "2OT 1:10", JSON.stringify(gb.gl));
    // footer: slots in games not tipped, of all slots; the games they fall in; the next tip
    const byG = Object.fromEntries(gb.rows.map(r => [r.id, r.game])), slots = gb.L.flat(), N = slots.filter(id => !tipped(byG[id])).length;
    const wantF = N + " slots (" + Math.round(100 * N / slots.length) + "%) to tip · next " + gb.tip3;
    check("Games bar footer, exactly '" + wantF + "' (slots in untipped games, their share of all slots, the earliest untipped tip, local time); its sources in the hover",
          gb.foot === wantF && /^\d+ slots \(\d+%\) to tip · next \d{1,2}:\d\d [AP]M$/.test(gb.foot) && slots.length === 32 && /lineups: your entries file with accepted swaps \(4\)/.test(gb.footTitle) &&
          /6 games, 3 live, 1 final, 2 to tip/.test(gb.sum), JSON.stringify([gb.foot, wantF, gb.footTitle, gb.sum]));
  }
  const gbOpen = await pg.evaluate(() => {
    const bar = document.getElementById("gamesBar"), sum = bar.querySelector("summary");
    return new Promise(res => {
      sum.click();
      setTimeout(() => { const a = { open: bar.open, stored: localStorage.getItem("dkcbb:gamesOpen") };
        bar.open = false; gamesInit(); a.reopened = bar.open;                 // the boot reads it back
        sum.click();
        setTimeout(() => { a.closed = !bar.open && localStorage.getItem("dkcbb:gamesOpen") === "0"; bar.open = true; gamesInit(); a.staysClosed = !bar.open; res(a); }, 50); }, 50);
    });
  });
  check("Games bar: a tap opens it and the open state is remembered in this browser (read back at boot); closed again, it boots closed",
        gbOpen.open && gbOpen.stored === "1" && gbOpen.reopened && gbOpen.closed && gbOpen.staysClosed, JSON.stringify(gbOpen));
  // at phone width (375px), in proj mode (no standings) and real mode (the made-up standings above): open, no sideways
  // scroll, every cell inside the screen. DK_GB_SHOTS=<dir> also saves a screenshot of the bar in each mode.
  const vp0 = pg.viewportSize(); await pg.setViewportSize({ width: 375, height: 800 });
  const gbPhone = {};
  for (const mode of ["proj", "real"]) {
    gbPhone[mode] = await pg.evaluate(async m => {
      const bar = document.getElementById("gamesBar"), F = window.__gbFix;
      const keep = { ent: SWAP.ent, res: SWAP.res, live: SWAP.live, acc: SWAP.acc, stand: SWAP.stand, at: document.getElementById("swapAt").value, only: document.getElementById("swapOnly").value };
      SWAP.ent = F.ent; SWAP.res = null; SWAP.acc = {}; SWAP.live = F.live; SWAP.stand = m === "real" ? F.stand : []; document.getElementById("swapAt").value = F.at; document.getElementById("swapOnly").value = "";
      bar.open = true; showStep("swap"); renderGamesBar(); bar.scrollIntoView(); await new Promise(r => setTimeout(r, 50));
      const r = bar.getBoundingClientRect(), worst = Math.max(...[...bar.querySelectorAll(".gb-t span, .gb-gl span, .gb-f")].map(x => x.getBoundingClientRect().right));
      const over = [...bar.querySelectorAll(".gb-t > span")].filter(x => x.scrollWidth > x.clientWidth + 1 && !x.matches(":first-child")).map(x => x.textContent);
      window.__gbKeep = keep;
      return { page: document.documentElement.scrollWidth, right: r.right, worst, w: innerWidth, over, modes: [...bar.querySelectorAll(".gb-md")].map(x => x.dataset.fld).join(",") };
    }, mode);
    if (process.env.DK_GB_SHOTS) {      // the sticky banner and masthead off for the picture only, so they don't cover the bar
      await pg.evaluate(() => { window.__gbSticky = [...document.querySelectorAll("body *")].filter(e => /sticky|fixed/.test(getComputedStyle(e).position)).map(e => [e, e.style.position]);
        window.__gbSticky.forEach(([e]) => { e.style.position = "static"; }); });
      await pg.locator("#gamesBar").screenshot({ path: path.join(process.env.DK_GB_SHOTS, "games_bar_375_" + mode + ".png") });
      await pg.evaluate(() => { window.__gbSticky.forEach(([e, p]) => { e.style.position = p; }); });
    }
    await pg.evaluate(() => { const k = window.__gbKeep; SWAP.ent = k.ent; SWAP.res = k.res; SWAP.live = k.live; SWAP.acc = k.acc; SWAP.stand = k.stand;
      document.getElementById("swapAt").value = k.at; document.getElementById("swapOnly").value = k.only; renderGamesBar(); });
  }
  await pg.evaluate(() => { document.getElementById("gamesBar").open = false; try { localStorage.removeItem("dkcbb:gamesOpen"); } catch (e) {} });
  await pg.setViewportSize(vp0);
  for (const mode of ["proj", "real"]) { const x = gbPhone[mode];
    check("Games bar on a phone (375px), Fld " + mode + ": open, no sideways scroll, every cell inside the screen, no value clipped",
          x.page <= x.w && x.right <= x.w && x.worst <= x.w && !x.over.length && x.modes.split(",").includes(mode), JSON.stringify(x)); }
  await pg.evaluate(() => { try { localStorage.removeItem("dkcbb:swapUpDay"); } catch (e) {} const f = document.getElementById("swapField"); f.value = "stand"; f.dispatchEvent(new Event("change")); });
  // the chalk assumption fitted per contest: revealed slots that pile onto the top-owned players fit power 2, slots
  // spread as projected fit power 1; under SWAP_FIT_MIN revealed players, as projected
  const swFit = await pg.evaluate(() => {
    const own = {}, ps = rows.filter(r => r.status !== "Out").slice(0, 8);
    ps.forEach((r, i) => { own[r.id] = 40 - 4 * i; });
    const mk = pw => { const tot = ps.reduce((t, r) => t + Math.pow(own[r.id], pw), 0), entries = [];
      ps.forEach(r => { const n = Math.round(400 * Math.pow(own[r.id], pw) / tot); for (let k = 0; k < n; k++) entries.push({ slots: [{ slot: "UTIL", name: r.name }] }); });
      return { entries }; };
    const few = { entries: ps.slice(0, 3).map(r => ({ slots: [{ slot: "G", name: r.name }] })) };
    return { chalk: swapChalkFit(mk(2), own).p, flat: swapChalkFit(mk(1), own).p, few: swapChalkFit(few, own), auto: document.getElementById("swapChalk").value };
  });
  check("Swap: the chalk assumption is fitted per contest from its revealed slots (chalk-heavy -> 2, as projected -> 1, too few -> 1), Auto by default",
        swFit.chalk === 2 && swFit.flat === 1 && swFit.few.p === 1 && swFit.few.n === 0 && swFit.auto === "auto", JSON.stringify(swFit));
  // the standings add up, one pick at a time; the same contest picked again replaces its file; the list names them
  const swList = await pg.evaluate(() => ({ n: SWAP.stand.length, txt: document.getElementById("swapList").textContent, fold: !!document.querySelector("#swapList details.swl:not([open])"), st: document.getElementById("swapStatus").textContent,
    sum: (document.querySelector("#swapList details.swl > summary") || {}).textContent || "", top: document.querySelectorAll("#swapList > details").length }));
  await pg.setInputFiles("#swapStand", { name: "contest-standings-999999991.csv", mimeType: "text/csv", buffer: Buffer.from(swIn.stand) });
  await pg.setInputFiles("#swapStand", { name: "contest-standings-" + swIn.cid + ".csv", mimeType: "text/csv", buffer: Buffer.from(swIn.stand) });
  await pg.waitForFunction(() => SWAP.stand.length === 2, null, { timeout: 10000 });
  const swList2 = await pg.evaluate(() => ({ n: SWAP.stand.length, txt: document.getElementById("swapList").textContent }));
  check("Swap: standings add up one pick at a time (a contest picked again replaced), the list names each with your entries in it",
        swList.n === 1 && /^1 contest loaded · Clear · Forget files/.test(swList.txt) && swList.fold && !/standings loaded/.test(swList.st) && /^1 contest loaded · Clear · Forget files/.test(swList.sum) && swList.top === 1 && !/which/.test(swList.sum) && /1 of your entries/.test(swList.txt) && swList2.n === 2 && /^2 contests loaded/.test(swList2.txt) && /not on this slate/.test(swList2.txt),
        JSON.stringify([swList, swList2]));
  // a big contest's standings come as a .zip: its CSV is read from inside, named as in the zip
  const zipBuf = require("child_process").execSync("python3 -c \"import io,sys,zipfile; b=io.BytesIO(); z=zipfile.ZipFile(b,'w',zipfile.ZIP_DEFLATED); z.writestr('contest-standings-999999992.csv', sys.stdin.read()); z.close(); sys.stdout.buffer.write(b.getvalue())\"", { input: swIn.stand });
  await pg.setInputFiles("#swapStand", { name: "contest-standings-999999992.zip", mimeType: "application/zip", buffer: zipBuf });
  await pg.waitForFunction(() => SWAP.stand.length === 3, null, { timeout: 10000 });
  const swZip = await pg.evaluate(() => { const f = SWAP.stand.find(x => /999999992/.test(x.name)); return { name: f && f.name, same: f && f.text.length };} );
  check("Swap: a zipped standings file (DraftKings' big contests) is read from inside the zip and added",
        swZip.name === "contest-standings-999999992.csv" && swZip.same === swIn.stand.length, JSON.stringify(swZip));
  // #8 late-swap ownership grading (2026-11-24): started games greyed; Actual / Δ from the flagship's standings (the
  // largest loaded contest here), "–" for games not revealed; the tally's numbers by hand; swings between two contests
  await pg.evaluate(() => { SWAP.stand = []; SWAP.just = {}; renderSwapList(); });
  const og = await pg.evaluate(() => {
    const at = Date.parse(document.getElementById("swapAt").value), tp = r => Date.parse(r.game_start || "") < at;
    const games = [...new Set(rows.filter(r => r.game && r.game_start).map(r => r.game))], G = games.find(g => rows.some(r => r.game === g && tp(r))), G2 = games.find(g => !rows.some(r => r.game === g && tp(r)));
    const [t1, t2] = G.split("@"), live = r => r.status !== "Out", bySal = (a, b) => b.salary - a.salary;
    const T1 = rows.filter(r => r.team === t1 && live(r)).sort(bySal), T2 = rows.filter(r => r.team === t2 && live(r)).sort(bySal);
    const A = T1[0], B = T1[1], C = T2[0], D = T2[1], o = fieldOf().own; window.__own0 = Object.assign({}, o);
    rows.filter(r => r.game === G).forEach(r => { o[r.id] = 0; }); o[A.id] = 20; o[B.id] = 10; o[C.id] = 5;
    const cs = slate.contests.filter(c => !/pull up jumper/i.test(c.name)), mk = (n, list) => { const L = ["Rank,EntryId,EntryName,TimeRemaining,Points,Lineup,,Player,Roster Position,%Drafted,FPTS"];
      for (let k = 0; k < n; k++) L.push([k + 1, 9300000001 + k, "u" + k, 0, "", "G LOCKED G LOCKED G LOCKED F LOCKED F LOCKED F LOCKED UTIL LOCKED UTIL LOCKED"].join(",") + (list[k] ? ',,"' + list[k][0].name + '",' + list[k][0].position + "," + list[k][1] + "%,0" : ""));
      return L.join("\r\n") + "\r\n"; };
    const g2r = rows.filter(r => r.game === G2 && live(r)).sort(bySal)[0];
    return { G, G2, t1, t2, A: A.id, B: B.id, C: C.id, D: D.id, g2: g2r.id, last: [A, B, D].map(r => r.name.split(" ").slice(-1)[0]),
             c1: String(cs[0].id), c2: String(cs[1].id), s1: mk(150, [[A, 38], [B, 4], [C, 5], [D, 2]]), s2: mk(120, [[A, 60], [B, 14], [C, 5], [D, 2]]) };
  });
  await pg.setInputFiles("#swapStand", { name: "contest-standings-" + og.c1 + ".csv", mimeType: "text/csv", buffer: Buffer.from(og.s1) });
  await pg.waitForFunction(() => SWAP.stand.length === 1 && document.querySelector("#swapOwn .ogc"), null, { timeout: 10000 });
  const og1 = await pg.evaluate(og => { showStep("swap"); renderTiles(); renderPlayers();
    const card = document.querySelector('#swapOwn .ogc[data-game="' + og.G + '"]'), cell = id => { const r = document.querySelector('#players .row[data-id="' + id + '"]'); return r ? [r.querySelector(".col-act").textContent, r.querySelector(".col-down").textContent, r.querySelector(".col-team").classList.contains("tipped")] : null; };
    const chip = t => document.querySelector('#teamBar button[data-team="' + t + '"]').classList.contains("tipped");
    return { cards: document.querySelectorAll("#swapOwn .ogc").length, card: card && card.textContent, just: !!(card && card.classList.contains("justtip")), sum: document.querySelector("#swapOwn .ogsum").textContent,
             A: cell(og.A), D: cell(og.D), g2: cell(og.g2), chips: [chip(og.t1), chip(og.t2), chip(og.G2.split("@")[0])], head: (document.querySelector('#players .head [data-sort="act"]') || {}).title || "" }; }, og);
  const exp = og.t1 + " 30% → 42% · " + og.t2 + " 5% → 7%", miss = og.last[0] + " 20% → 38%, " + og.last[1] + " 10% → 4%, " + og.last[2] + " 0% → 2%";
  check("Swap #8: started games grey their team chips and the player rows' team; a game not started stays as it was",
        og1.chips[0] && og1.chips[1] && !og1.chips[2] && og1.A && og1.A[2] && og1.g2 && !og1.g2[2], JSON.stringify([og1.chips, og1.A, og1.g2]));
  check("Swap #8: Actual and Δ in the Swap list from the standings (38% → +18; nobody-drafted 2%), '–' for a game not revealed; the source named in the hover",
        og1.A && og1.A[0] === "38%" && og1.A[1] === "+18" && og1.D && og1.D[0] === "2%" && og1.D[1] === "+2" && og1.g2[0] === "–" && og1.g2[1] === "–" && /from .+\(150 entries\)/.test(og1.head), JSON.stringify([og1.A, og1.D, og1.g2, og1.head]));
  check("Swap #8: the tally by hand: one card, MAE (18+6+0+2)/4 = 6.5, chalk under-projected by (18-6+0)/3 = 4.0, team totals, the 3 biggest misses, 'just tipped' on a fresh upload; the summary line",
        og1.cards === 1 && og1.card.includes(og.G + " tipped · our own vs actual") && og1.card.includes("MAE 6.5 pts over 4") && og1.card.includes("chalk under-projected by 4.0 pts") && og1.card.includes(exp) && og1.card.includes("Misses: " + miss) && og1.just &&
        og1.sum.includes("1 game revealed · MAE 6.5 pts over 4 players · biggest misses: " + miss) && og1.sum.includes("most off: " + og.G + " (MAE 6.5), " + og.t1 + " (30% → 42%)"), JSON.stringify([og1.card, og1.sum, exp, miss]));
  await pg.setInputFiles("#swapStand", { name: "contest-standings-" + og.c2 + ".csv", mimeType: "text/csv", buffer: Buffer.from(og.s2) });
  await pg.waitForFunction(() => SWAP.stand.length === 2, null, { timeout: 10000 });
  const og2 = await pg.evaluate(og => { const sw = document.querySelector("#swapOwn .ogsw"), r = document.querySelector('#players .row[data-id="' + og.A + '"] .col-act'), rb = document.querySelector('#players .row[data-id="' + og.B + '"] .col-act');
    return { sw: sw && sw.textContent, swTip: sw && sw.querySelector("span[title]") ? sw.querySelector("span[title]").title : "", A: r.textContent, Atip: r.title, B: rb.textContent, pts: SWAP_SWING_PTS, minN: SWAP_SWING_MIN_N, mae: document.querySelector("#swapOwn .ogmae").textContent }; }, og);
  check("Swap #8: two contests: a 22-point swing (38% vs 60%, both 100+ entries) is noted with each contest's size in the hover and a ↕ on his Actual; a 10-point one is not; the flagship's numbers unchanged",
        og2.pts === 15 && og2.minN === 100 && og2.sw && /Swings between contests/.test(og2.sw) && og2.sw.includes(og.last[0] + " 38% ") && og2.sw.includes(" vs 60% ") && /150 entries/.test(og2.swTip) && /120 entries/.test(og2.swTip) &&
        og2.A === "38%\u2195" && /60%/.test(og2.Atip) && og2.B === "4%" && og2.mae === "6.5", JSON.stringify(og2));
  await pg.evaluate(() => { Object.assign(fieldOf().own, window.__own0); });
  await pg.evaluate(() => { SWAP_EXPORT = true; SWAP.stand = []; renderSwapList(); showStep("bank"); });
  // the sync (2026-11-24): with a token, the page writes the slate's marks, late swap files and lineups to the sync repo
  // (a fake GitHub here) and, on a slate open, takes the repo's newer marks; without a token it writes nothing
  const gh = {}, puts = [];
  await pg.route(/api\.github\.com\/repos\/[^/]+\/[^/]+\/contents\//, r => {
    const path = decodeURIComponent(r.request().url().split("/contents/")[1].split("?")[0]);
    if (r.request().method() === "PUT") { const b = JSON.parse(r.request().postData()); gh[path] = { content: b.content, sha: "s" + (puts.length + 1) }; puts.push(path);
      return r.fulfill({ contentType: "application/json", body: JSON.stringify({ content: { sha: gh[path].sha } }) }); }
    return gh[path] ? r.fulfill({ contentType: "application/json", body: JSON.stringify({ content: gh[path].content, sha: gh[path].sha }) }) : r.fulfill({ status: 404, body: "{}" });
  });
  const sy = await pg.evaluate(async () => {
    const dg = String(slate.draft_group_id), wait = ms => new Promise(r => setTimeout(r, ms));
    localStorage.removeItem("dkcbb:sync"); const id0 = rows.find(r => r.status !== "Out").id;
    state.proj[id0] = 33.3; save(); await wait(3500);
    const offWrote = Object.keys(SYNC.last).length;
    localStorage.setItem("dkcbb:sync", JSON.stringify({ repo: "me/dk-sync", token: "t" })); syncSumText();
    state.proj[id0] = 44.4; save(); swapSave(); await wait(3800);
    const sum = document.getElementById("syncSum").textContent;
    return { dg, id0, offWrote, sum };
  });
  await pg.waitForTimeout(500);
  const decode = b64 => Buffer.from(b64, "base64").toString("utf8");
  const mk = gh["cbb/" + sy.dg + "/marks.json"], swf = gh["cbb/" + sy.dg + "/swap.json"];
  check("sync: with a token the slate's marks (Proj edits, outs) and late swap files go to the sync repo; without one nothing is written; the box says so",
        sy.offWrote === 0 && !!mk && JSON.parse(decode(mk.content)).proj[sy.id0] === 44.4 && !!swf && /Sync: on \(me\/dk-sync\)/.test(sy.sum), JSON.stringify([sy, Object.keys(gh)]));
  // another device's newer marks: a slate open takes them
  gh["cbb/" + sy.dg + "/marks.json"] = { content: Buffer.from(JSON.stringify({ at: Date.now() + 60000, outs: { [sy.id0]: 1 }, ins: {}, proj: {}, idea: "from phone" })).toString("base64"), sha: "x9" };
  const pulled = await pg.evaluate(async id0 => { await syncPull(); return { out: !!state.outs[id0], idea: document.getElementById("ideaName").value, status: rows.find(r => r.id === id0).status }; }, sy.id0);
  check("sync: a newer copy from another device is taken when the slate opens (outs, Proj edits, idea name)", pulled.out && pulled.idea === "from phone" && pulled.status === "Out", JSON.stringify(pulled));
  await pg.evaluate(id0 => { localStorage.removeItem("dkcbb:sync"); delete state.outs[id0]; state.proj = {}; state.idea = ""; save(); applyOuts(); syncSumText(); }, sy.id0);
  // F6 (2026-12-04): CBB's flagship P+D refitted; the NBA field keeps the previous constants (NBA unchanged)
  const pdk = await pg.evaluate(() => ({ cbb: VA_PD, nba: VA_PD_NBA }));
  check("F6: CBB flagship P+D r 0.00, q 0.14, main unchanged; the NBA field keeps r 0.10 / q 0.06 flagship and r 0.10 / q 0.10 main",
        JSON.stringify(pdk.cbb) === JSON.stringify({ main: { r: 0.10, q: 0.10, K: 5 }, flagship: { r: 0.00, q: 0.14, K: 5 } }) &&
        JSON.stringify(pdk.nba) === JSON.stringify({ main: { r: 0.10, q: 0.10, K: 5 }, flagship: { r: 0.10, q: 0.06, K: 5 } }), JSON.stringify(pdk));
  // T3 (2026-12-07): the Pull Up Jumper field's target is the field file's ownership ^ 1.25 (sums to 800, none over 100);
  // mains keep the shown ownership (no gamma)
  const t3 = await pg.evaluate(() => {
    const b = { a: 90, f: 15, h: 0 }; for (let i = 0; i < 40; i++) b["p" + i] = 20; const t = ownTarget(b, 1.25), v = Object.values(t);
    return { g: OWN_GAMMA, gp: OWN_GAMMA_PREV, sum: v.reduce((x, y) => x + y, 0), max: Math.max.apply(null, v), zero: t.h, ratio: t.p0 / t.f, id: ownTarget(b, 1).p0 / ownTarget(b, 1).f, capA: t.a };
  });
  check("T3: OWN_GAMMA is flagship 1.05 only (from 12-10), OWN_GAMMA_PREV flagship 1.25; ownTarget sums to 800, caps at 100, keeps 0 at 0, raises the ratio to ^1.25",
        JSON.stringify(t3.g) === JSON.stringify({ flagship: 1.05 }) && JSON.stringify(t3.gp) === JSON.stringify({ flagship: 1.25 }) && Math.abs(t3.sum - 800) < 1e-6 && t3.max <= 100 + 1e-9 && t3.zero === 0 &&
        t3.capA === 100 && Math.abs(t3.id - 4 / 3) < 1e-9 && Math.abs(t3.ratio - Math.pow(4 / 3, 1.25)) < 1e-9, JSON.stringify(t3));
  // F8 (2026-12-04): the sim's teammate zero-sum, CBB only; teamZS null = the sim before, to the bit
  const f8 = await pg.evaluate(() => {
    const cx = ctx(), cbbZS = cx.teamZS, z = fieldDoc.z;
    CBB_ONLY = false; const nbaZS = ctx().teamZS; CBB_ONLY = true;
    const run = zs => { const c = Object.assign({}, cx, { teamZS: zs, random: DKSim.seeded(7) }); return DKSim.nightPoints(c, z, 1); };
    const off = run(null), und = run(undefined), on = run(TEAM_ZS);
    const pool = BANK.lineups.slice(0, 20), c = slate.contests.find(x => x.payouts) || slate.contests[0];
    const sim = zs => { const s = DKSim.simulate(Object.assign({}, cx, { teamZS: zs, random: DKSim.seeded(9) }), pool, fieldOf().field, z, c, 1, 200);
      return JSON.stringify(Object.keys(s).map(k => s[k] && s[k].length != null ? Array.from(s[k]).slice(0, 400) : null)); };
    // the team identity: over each team's rated players (mean 10+) with no zero clip, sum of (pts - m) / err in shape units
    // scales by exactly (1 - lambda) against the same draws without it
    const zm = z.reduce((a, v) => a + v / z.length, 0); let ok = 0, bad = 0;
    const teams = {}; rows.forEach(r => { const m = r.status === "Out" ? 0 : cx.proj(r); if (m >= TEAM_ZS.min) (teams[r.team] = teams[r.team] || []).push({ r, m, err: r.miss_dk || 0.35 * m }); });
    Object.values(teams).forEach(ps => {
      if (ps.some(x => !(off[x.r.id] > 0) || !(on[x.r.id] > 0))) return;
      const so = ps.reduce((a, x) => a + (off[x.r.id] - x.m) / x.err - zm, 0), sn = ps.reduce((a, x) => a + (on[x.r.id] - x.m) / x.err - zm, 0);
      Math.abs(sn - (1 - TEAM_ZS.lambda) * so) < 1e-6 ? ok++ : bad++;
    });
    return { cbbZS, nbaZS, same: JSON.stringify(off) === JSON.stringify(und), differs: JSON.stringify(off) !== JSON.stringify(on),
             simSame: sim(null) === sim(undefined), simDiffers: sim(null) !== sim(TEAM_ZS), ok, bad };
  });
  check("F8: TEAM_ZS lambda 0.12, min 10 in the CBB ctx; the NBA ctx gets null",
        JSON.stringify(f8.cbbZS) === JSON.stringify({ lambda: 0.12, min: 10 }) && f8.nbaZS === null, JSON.stringify([f8.cbbZS, f8.nbaZS]));
  check("F8: teamZS null = absent, to the bit (nightPoints and simulate); on, the draws differ",
        f8.same && f8.simSame && f8.differs && f8.simDiffers, JSON.stringify(f8));
  check("F8: each team's rated summed shape deviation scales by exactly (1 - lambda)", f8.ok > 0 && f8.bad === 0, JSON.stringify(f8));
  // the equal mix is the live lineup value (2026-12-09, Jon's override of the freeze; college only): the default, the previous
  // (Our sim) selectable, named on the page, and its values the grader's to the bit: the page's board sim (valSim) against
  // battle-royale-research scripts/dk_mixture.js's valuer + mixSim, copied below verbatim but for gatedProj read as the page's
  // projOurs (the grader has no typed Proj or Mark-out minutes), on made-up Gajewski / RotoWire values (no paid data)
  {
    const vm = await pg.evaluate(() => {
      const sel = $("valuation"), opts = Array.from(sel.options).map(o => [o.value, o.textContent]);
      const out = { def: sel.value, live: mixLive(), opts, hidden: $("valField").hidden };
      valLine(); out.lineMix = $("valLine").textContent;
      sel.value = "sim"; sel.dispatchEvent(new Event("change")); out.livePrev = mixLive(); out.linePrev = $("valLine").textContent;
      sel.value = "mix"; sel.dispatchEvent(new Event("change"));
      const c = slate.contests.find(x => x.payouts), pool = BANK.lineups.slice(0, 40), per = {};
      rows.forEach((r, i) => { if (i % 3 === 2 || r.fp_dk == null) return; per[r.id] = { gajewski: { min: 20, fp: Math.round(100 * r.fp_dk * (1 + 0.3 * Math.sin(i))) / 100 } };
        if (i % 2 === 0) per[r.id].rotowire = { min: 20, fp: Math.round(100 * r.fp_dk * (1 + 0.3 * Math.cos(i))) / 100 }; });
      const B0 = BLEND, P0 = state.proj;
      BLEND = { sources: [{ source: "gajewski" }, { source: "rotowire" }], per, blend: {}, split: {}, agree: {}, group: {} }; state.proj = {};
      const S = 2000, n = 1, seed = (nightsSeed() ^ Math.imul(+c.id || 0, 2654435761)) >>> 0, base = nightsCtx(c);
      const st = DKSim.aloneStats(valSim(nightsCtx(c), pool, fieldFor(c), fieldDoc.z, c, n, S), c);
      const sp = DKSim.aloneStats(DKSim.simulate(nightsCtx(c), pool, fieldFor(c), fieldDoc.z, c, n, S), c);
      const ours = {}; rows.forEach(r => { ours[r.id] = projOurs(r); });
      Object.assign(out, { seed, S, n, c, pool: pool.map(L => ({ ids: L.ids })), ours, per, field: fieldFor(c), z: fieldDoc.z, teamZS: base.teamZS || null,
        rows: rows.map(r => ({ id: r.id, status: r.status, team: r.team, game: r.game, miss_dk: r.miss_dk, salary: r.salary })),
        page: Array.from(st.odd, (x, k) => (x + st.even[k]) / 2), prev: Array.from(sp.odd, (x, k) => (x + sp.even[k]) / 2) });
      BLEND = B0; state.proj = P0; valLine();
      return out;
    });
    check("equal mix: the default lineup value, live in college, the previous (Our sim) selectable",
          vm.def === "mix" && vm.live === true && vm.livePrev === false && !vm.hidden && vm.opts.some(o => o[0] === "sim" && /\(previous\)/.test(o[1])), JSON.stringify([vm.def, vm.live, vm.livePrev, vm.opts]));
    check("equal mix: the page says which lineup value is live, in plain words",
          /^Lineup value: equal mix of ours, Gajewski and RotoWire/.test(vm.lineMix) && /^Lineup value: our sim \(previous\)/.test(vm.linePrev), vm.lineMix + " | " + vm.linePrev);
    // --- verbatim from battle-royale-research scripts/dk_mixture.js (valuer, ctxOf, mixSim; S.gatedProj(x, gate) -> OURS[x.id]) ---
    const S = require("../dk_sim.js"), SIMS = vm.S, PARTS = { mix: [667, 667, 666] }, rows = vm.rows, OURS = vm.ours, N = { field: { own: {}, field: vm.field }, z: vm.z };
    const SRC = { GJ: {}, RW: {} };
    Object.entries(vm.per).forEach(([id, x]) => { if (x.gajewski) SRC.GJ[id] = x.gajewski.fp; if (x.rotowire) SRC.RW[id] = x.rotowire.fp; });
    const valuer = src => x => {
      const p = OURS[x.id];
      if (!src || p == null || p <= 0 || x.status === "Out" || SRC[src][x.id] == null) return p;
      return SRC[src][x.id];
    };
    const ctxOf = (r, cap, src) => ({ rows, proj: valuer(src), own: x => N.field.own[x.id] || 0, state: { lock: {}, excl: {}, cap: cap || {}, floor: {} }, random: r, teamZS: vm.teamZS });
    function mixSim(arm, r, cap, P, c, n) {
      const W = PARTS[arm], parts = [null, "GJ", "RW"].map((src, i) => S.simulate(ctxOf(r, cap, src), P, N.field.field, N.z, c, n, W[i]));
      const K = P.length, cs = new Float32Array(K * SIMS), fa = new Float32Array(K * SIMS), quality = new Float32Array(K);
      let off = 0; const cut = { win: 0, top10: 0, cash: 0 }; let rate = 0;
      parts.forEach((m, i) => {
        const w = W[i] / SIMS;
        for (let k = 0; k < K; k++) for (let s = 0; s < m.S; s++) { cs[k * SIMS + off + s] = m.cs[k * m.S + s]; fa[k * SIMS + off + s] = m.fa[k * m.S + s]; }
        for (let k = 0; k < K; k++) quality[k] += w * m.quality[k];
        Object.keys(cut).forEach(t => { cut[t] += w * m.cut[t]; }); rate += w * m.rate; off += m.S;
      });
      return Object.assign({}, parts[0], { cs, fa, S: SIMS, cut, quality, rate });
    }
    // --- end verbatim ---
    const ref = S.aloneStats(mixSim("mix", S.seeded(vm.seed), {}, vm.pool, vm.c, vm.n), vm.c), refV = Array.from(ref.odd, (x, k) => (x + ref.even[k]) / 2);
    const same = vm.page.length === refV.length && vm.page.length >= 10 && vm.page.every((x, k) => x === refV[k]);
    check("equal mix: the page's board values equal the grader's mix (dk_mixture.js mixSim) to the bit on the fixture, " + vm.page.length + " lineups, 2,000 nights",
          same, JSON.stringify([vm.page.slice(0, 4), refV.slice(0, 4)]));
    check("equal mix: with sources it differs from the previous valuation (the mix is not a no-op)", vm.page.some((x, k) => x !== vm.prev[k]), JSON.stringify(vm.page.slice(0, 4)));
  }
  check("no page errors", !errors.length, errors.join("; "));
  // the lobby note's times in the viewer's zone (2026-12-08): generated_at and the schedule in local time, the next read
  // the first listed UTC hour still to come (the current hour while its read hasn't landed), across midnight; the
  // schedule comes from LOBBY_HOURS_UTC alone, so the item-1 change (every run's hour) changes only that constant.
  // 2026-12-11 (alignment item 5): LOBBY_HOURS_UTC comes from dk_hours.js DK_LOBBY_UTC (the heavy runs and the 21 UTC
  // lobby-only read); the note's wording is checked on the 5 heavy hours, pinned here, and the page's list against dk_hours.js
  for (const [tz, sched, last, next] of [["America/Los_Angeles", "on the runs at 3 AM, 6 AM, 8 AM, 2 PM and 3 PM your time", "Dec 8, 11:25 AM", "2 PM"],
                                          ["Asia/Kolkata", "on the runs at 3:30 AM, 4:30 AM, 4:30 PM, 7:30 PM and 9:30 PM your time", "Dec 9, 12:55 AM", "3:30 AM"]]) {
    const tc = await b.newContext({ timezoneId: tz }), tp = await tc.newPage();
    await tp.route(/raw\.githubusercontent|api\.github\.com/, r => r.fulfill({ status: 404, body: "" }));     // first: a later route wins
    await tp.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
    await tp.route(/dk_cbb_morning/, r => r.fulfill({ path: path.join(FIX, "dk_cbb_morning.json"), contentType: "application/json" }));
    await tp.goto("file://" + path.join(ROOT, "dk.html"));
    await tp.waitForSelector(".row");
    const lt = await tp.evaluate(() => {
      const T = s => Date.parse(s), H = [11, 14, 16, 22, 23];
      const same = JSON.stringify(LOBBY_HOURS_UTC) === JSON.stringify(DK_LOBBY_UTC);
      const live = LOBBY_HOURS_UTC; LOBBY_HOURS_UTC = H;
      LOBBY_AT = "2026-12-08T19:25:53Z";
      const text = lobbyText(T("2026-12-08T21:40:00Z"));
      LOBBY_AT = "2026-12-08T21:23:10Z";
      const dueNow = lobbyText(T("2026-12-08T22:10:00Z"));
      const iso = t => t == null ? null : new Date(t).toISOString().slice(0, 16);
      const nx = [lobbyNext(T("2026-12-08T21:40:00Z"), T("2026-12-08T19:25:53Z")),     // after now
                  lobbyNext(T("2026-12-08T22:10:00Z"), T("2026-12-08T21:23:10Z")),     // the 22 UTC run not in yet: due now
                  lobbyNext(T("2026-12-08T22:30:00Z"), T("2026-12-08T22:24:40Z")),     // the 22 UTC read in: 23
                  lobbyNext(T("2026-12-08T23:40:00Z"), T("2026-12-08T23:28:00Z")),     // the day's last read in: 11 UTC tomorrow
                  lobbyNext(T("2026-12-09T05:00:00Z"), null),                          // nothing read yet: the next listed hour
                  lobbyNext(T("2026-12-09T11:05:00Z"), null)].map(iso);                // unknown last read: not the current hour
      LOBBY_HOURS_UTC = [0, 1, 2, 3, 7, 11, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];    // item 1: every run's hour
      const hourly = iso(lobbyNext(T("2026-12-08T12:30:00Z"), T("2026-12-08T11:24:00Z"))), hourlyText = lobbyText(T("2026-12-08T12:30:00Z"));
      LOBBY_HOURS_UTC = live;
      return { text, dueNow, nx, same, hourly, hourlyText };
    });
    check(`lobby note (${tz}): the schedule, the last read (generated_at) and the next read in local time`,
          lt.same && lt.text.includes("read 5 times a day, " + sched + ", not hourly.") && lt.text.includes("Contest list last read " + last + "; next read due " + next + " (") &&
          /runs can start some minutes late/.test(lt.text) && /next read due now \(the /.test(lt.dueNow), JSON.stringify(lt));
    check(`lobby note (${tz}): the next read is the next listed UTC hour (the current one while its read is still to come)`,
          JSON.stringify(lt.nx) === JSON.stringify(["2026-12-08T22:00", "2026-12-08T22:00", "2026-12-08T23:00", "2026-12-09T11:00", "2026-12-09T11:00", "2026-12-09T14:00"]) &&
          lt.hourly === "2026-12-08T14:00" && /read 16 times a day/.test(lt.hourlyText), JSON.stringify(lt));
    await tc.close();
  }
  await b.close();
  passes.forEach(p => console.log("PASS " + p));
  fails.forEach(f => console.log("FAIL " + f));
  console.log(`${passes.length} passed, ${fails.length} failed`);
  process.exit(fails.length ? 1 : 0);
})();
