// The Bank autopilot (2026-12-02, the operator): one run banks base, each game's stack and greens, slate greens and
// slate blues, each under its own tag; the rules, Min% / Max%, scan marks and held game floors are exactly as before
// after a full run and after a Stop; the dedup report; the greens branch (3 or fewer: all; more: at least 3); blues
// skipped without the source files; review edits logged as the final picks; Resume at the right step; replay into a
// scratch bank; the phone layout. Screenshots when a directory is given.
//
//   node tests/dk_autopilot.js [screenshot dir]
const { chromium, devices } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");

const ROOT = path.join(__dirname, ".."), FIX = path.join(__dirname, "dk_fixture"), SHOTS = process.argv[2] || null;
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }
const wait = ms => new Promise(r => setTimeout(r, ms));

async function routes(pg) {
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
}
// the state the run must leave exactly as it found it
const SNAP = () => JSON.stringify(["rules", "floor", "cap", "scanSet", "gameFloors", "lock", "excl"].map(k => state[k]));
async function settings(pg, o) {
  await pg.evaluate(o => {
    const ids = { base: "apBase", stack: "apStack", greens: "apGreens", sg: "apSG", sb: "apSB" }, st = { scan: "apStScan", base: "apStBase", games: "apStGames", sg: "apStSG", sb: "apStSB" };
    Object.keys(ids).forEach(k => { if (o[k] != null) $(ids[k]).value = o[k]; });
    Object.keys(st).forEach(k => { if (o.st && o.st[k] != null) $(st[k]).checked = o.st[k]; });
    $("apVer").value = o.ver || "prev";      // these checks are the previous Autopilot's (v2: tests/dk_autopilot_v2.js)
    apKeep();
  }, o);
}
async function openBank(pg) { await pg.click('#stepBar button[data-step="bank"]'); await pg.evaluate(() => { $("apBox").open = true; }); }
async function runDone(pg, ms) { await pg.waitForFunction(() => !apRun.on && /Autopilot: /.test($("apStatus").textContent), null, { timeout: ms || 240000 }); }

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "autopilot-")),
    { viewport: { width: 1440, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1, acceptDownloads: true });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  await routes(pg);
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  await pg.evaluate(() => { $("projK").value = 0; $("bankN").value = 100; });

  // settings: defaults, then remembered in this browser
  const d0 = await pg.evaluate(() => ["apBase", "apStack", "apGreens", "apSG", "apSB"].map(id => +$(id).value).join() + "|" + ["apStScan", "apStBase", "apStGames", "apStSG", "apStSB"].map(id => $(id).checked).join());
  check("defaults: base 600, 300 per game stack / greens, slate greens / blues 300, every step on", d0 === "600,300,300,300,300|true,true,true,true,true", d0);
  await settings(pg, { base: 30, stack: 12, greens: 12, sg: 12, sb: 12, st: { scan: true, base: false, games: false, sg: false, sb: false } });
  await pg.reload(); await pg.waitForSelector("#players .row");
  const d1 = await pg.evaluate(() => $("apBase").value + "," + $("apSG").value + "," + $("apStBase").checked);
  check("settings remembered across a reload", d1 === "30,12,false", d1);
  await openBank(pg);
  await pg.evaluate(() => { $("projK").value = 0; $("scanN").value = 100; $("scanP").value = 20; });

  // a hand rule, a hand floor and a hand cap that must survive exactly
  await pg.evaluate(() => {
    const r = rows.filter(r => usable(r)).sort((a, b) => proj(b) - proj(a));
    state.floor[r[0].id] = 25; state.cap[r[1].id] = 30; addRules([{ type: "min", ids: [r[2].id, r[3].id], n: 1, label: "at least 1 of hand pair" }]);
    save(); renderRules(); renderPlayers();
  });

  // step 1 alone: the scan and its floors (the baseline every later step starts from)
  await pg.click("#apRun"); await runDone(pg);
  const s1 = await pg.evaluate(() => ({ scan: !!scanNow(), fl: Object.keys(state.scanSet.floor || {}).length + Object.keys(state.scanSet.cap || {}).length, n: BANK.lineups.length, st: $("apStatus").textContent }));
  check("step 1: scans the slate and sets the scan floors, banks nothing", s1.scan && s1.fl > 0 && s1.n === 0, JSON.stringify(s1));
  const base = await pg.evaluate(SNAP);

  // the full run (steps 2-5), the source files loaded (3✓ stubbed: the agree map dk_blend.js gives)
  await pg.evaluate(() => { const ids = rows.filter(r => usable(r)).sort((a, b) => proj(b) - proj(a)).slice(0, 8).map(r => r.id); BLEND = { agree: {}, blend: {}, sources: [] }; ids.forEach(id => BLEND.agree[id] = 1); });
  // the fixture has no greens: the checks marked green on two players a game (the top two by projection, 20+ minutes)
  await pg.evaluate(() => { const keep = checksMap; window.checksMap = function () { const m = keep();
    apGames().forEach(g => gameIds(g).map(byId).filter(r => usable(r) && apMin(r) >= 20).sort((a, b) => proj(b) - proj(a)).slice(0, 2).forEach(r => { if (m[r.id]) m[r.id].level = "g"; }));
    return m; }; });
  await settings(pg, { st: { scan: false, base: true, games: true, sg: true, sb: true } });
  await pg.click("#apReview");
  const rv = await pg.evaluate(() => { const g = apGames()[0]; return { g, games: apGames().length, prop: AP_PICKS[g].proposed.slice(), cands: AP_PICKS[g].cands.slice(), boxes: document.querySelectorAll("#apPicks .apgame").length,
    why: document.querySelector("#apPicks .apgame .appl .why").textContent }; });
  check("review: one card per game, picks proposed with a WHY", rv.boxes === rv.games && rv.prop.length >= 3 && rv.prop.length <= 6 && /min/.test(rv.why) && /ck \d/.test(rv.why), JSON.stringify(rv));
  const tv = await pg.evaluate(() => apGames().map(g => { const p = AP_PICKS[g]; return [p.tier, p.proposed.length, p.proposed_prev.length, p.proposed.every((id, i) => p.proposed_prev[i] === id || p.proposed_prev.length < p.proposed.length)]; }));
  check("review: each game tiered (thin 3 / normal 5 / deep 6, never above the pool), PREVIOUS proposal kept beside it, both in the same order",
        tv.every(t => ({ thin: 3, normal: 5, deep: 6 })[t[0]] >= t[1] && t[2] >= 3 && t[2] <= 7 && t[3]), JSON.stringify(tv));
  // the sizing rule on a stubbed score list: thin / normal / deep and the PREVIOUS (v1) size beside it
  const tiers = await pg.evaluate(() => {
    const keepS = apScore, keepM = apMin, ids = rows.filter(r => usable(r)).map(r => r.id).slice(0, 12), mins = {};
    const run = (sc, n20) => { ids.forEach((id, i) => mins[id] = i < n20 ? 30 : 15);
      window.apScore = () => sc.map((s, i) => ({ id: ids[i], green: false, blue: false, score: s, why: "" }));
      const p = apPropose("x"); return [p.tier, p.proposed.length, p.proposed_prev.length]; };
    window.apMin = r => mins[r.id] || 0;
    const out = { strong1: run([5, 1.9, 1.5, 1.2, 1.1, 1.0, 1.0, 0.5, 0], 10), strong3: run([5, 4, 2, 1.9, 1, 1, 0], 10), strong4: run([5, 4, 3, 2, 1.9, 1, 0], 10),
                  strong5: run([5, 4, 3, 2, 2, 1.9, 1.5, 1, 0.5], 10), strong6: run([6, 5, 4, 3, 2.5, 2, 1, 1, 1, 0], 10), min4: run([6, 5, 4, 3, 2.5, 2, 1, 0], 4), pool4: run([3, 3, 3, 3], 4) };
    window.apScore = keepS; window.apMin = keepM; return out; });
  check("sizing: 3 or fewer strong (2.0+) -> thin 3", tiers.strong1.join() === "thin,3,7" && tiers.strong3.join() === "thin,3,6", JSON.stringify(tiers));
  check("sizing: 4-5 strong -> normal 5", tiers.strong4.join() === "normal,5,6" && tiers.strong5.join() === "normal,5,7", JSON.stringify(tiers));
  check("sizing: 6+ strong -> deep 6 (PREVIOUS 7)", tiers.strong6.join() === "deep,6,7", JSON.stringify(tiers));
  check("sizing: 4 or fewer projecting 20+ minutes -> thin 3 whatever the scores (PREVIOUS 4)", tiers.min4.join() === "thin,3,4" && tiers.pool4.join() === "thin,3,4", JSON.stringify(tiers));
  check("stack rule: 3 or fewer ticked, at least 2; more, at least 3", await pg.evaluate(() => [3, 4, 5, 6, 7].map(apStackK).join() === "2,3,3,3,3"));
  // an edit: untick the last proposed, tick the first candidate not proposed
  const off = rv.prop[rv.prop.length - 1], on = rv.cands.find(id => rv.prop.indexOf(id) < 0);
  await pg.click(`#apPicks .apgame[data-game="${rv.g}"] input[data-id="${off}"]`);
  await pg.click(`#apPicks .apgame[data-game="${rv.g}"] input[data-id="${on}"]`);
  const t0 = Date.now();
  await pg.click("#apRun"); await runDone(pg);
  const secs = ((Date.now() - t0) / 1000).toFixed(0);
  const full = await pg.evaluate(() => {
    const tags = {}; BANK.tags.forEach(ts => ts.forEach(t => { tags[t] = (tags[t] || 0) + 1; }));
    const ap = state.autopilot, P = apPlanLoad();
    return { snap: JSON.stringify(["rules", "floor", "cap", "scanSet", "gameFloors", "lock", "excl"].map(k => state[k])), tags, games: apGames(), status: ap.status, steps: ap.steps, picks: ap.picks, plan: P, n: BANK.lineups.length,
             log: document.querySelectorAll("#apLog tr").length, scanOn: scanFloorsOn(), bd: buildDoc().autopilot };
  });
  check("full run: rules, Min% / Max%, scan marks, held floors, locks byte-equal after (" + secs + " s)", full.snap === base, full.snap.slice(0, 200) + " vs " + base.slice(0, 200));
  check("full run: done, every step logged", full.status === "done" && full.plan.done === full.plan.steps.length && full.log === full.plan.steps.length + 1, full.status);
  const want = ["AP base"].concat(...full.games.map(g => ["AP game:" + g + " stack", "AP game:" + g + " greens"]), ["AP slate greens 3", "AP slate greens 4", "AP slate greens 5", "AP slate blues 3", "AP slate blues 4", "AP slate blues 5"]);
  check("step tags in the bank: base, each game's stack and greens, slate greens 3/4/5, slate blues 3/4/5", want.every(t => full.tags[t] > 0), JSON.stringify(full.tags));
  const tagOk = full.steps.filter(s => s.drawn).every(s => full.tags[s.tag] >= s.added && s.added + s.dups === s.drawn);
  check("tag counts: each step's new lineups carry its tag; new + dups = drawn", tagOk, JSON.stringify(full.steps.map(s => [s.tag, s.drawn, s.added, s.dups])));
  const firsts = {}; await pg.evaluate(() => BANK.tags.map(t => t[0])).then(a => a.forEach(t => firsts[t] = (firsts[t] || 0) + 1));
  check("tag counts: lineups first banked by a step = its new count", full.steps.filter(s => s.drawn).every(s => (firsts[s.tag] || 0) === s.added), JSON.stringify(firsts));
  const dupRep = full.steps.filter(s => s.dups > 0);
  check("dedup report: each step's dups named by the step that banked them first",
        full.steps.filter(s => s.drawn).every(s => Object.values(s.dupOf || {}).reduce((a, b) => a + b, 0) === s.dups) && (dupRep.length === 0 || dupRep.every(s => Object.keys(s.dupOf).every(t => /^AP /.test(t)))),
        JSON.stringify(dupRep.map(s => [s.tag, s.dups, s.dupOf])));
  const pg2 = full.steps.find(s => s.tag === "AP game:" + rv.g + " greens");
  check("review: greens first in the proposed picks", await pg.evaluate(([ids, g]) => ids.slice(0, 2).every(id => greensOf(g).indexOf(id) >= 0), [rv.prop, rv.g]) && pg2.k === 2, JSON.stringify(pg2 && [pg2.ids, pg2.k]));
  // the dedup report on a forced repeat: lineups already banked, named by the step that banked them first
  const dd = await pg.evaluate(() => { const L = BANK.lineups.slice(0, 5).map(x => ({ ids: x.ids.slice(), slots: x.slots.slice() })), owners = BANK.tags.slice(0, 5).map(t => t[0]);
    const r = apLive.add(L, "AP repeat test"), want = {}; owners.forEach(t => want[t] = (want[t] || 0) + 1);
    return { r, want, tagged: BANK.tags.slice(0, 5).every(t => t.indexOf("AP repeat test") >= 0) }; });
  check("dedup: a repeat banks nothing new, its dups named by owner tag, the tag appended", dd.r.added === 0 && JSON.stringify(dd.r.dupOf) === JSON.stringify(dd.want) && dd.tagged, JSON.stringify(dd));
  const st0 = full.steps.find(s => s.tag === "AP game:" + rv.g + " stack");
  check("review edit: the final picks logged and drawn, the proposed kept beside them",
        full.picks[rv.g].proposed.join() === rv.prop.join() && full.picks[rv.g].final.indexOf(off) < 0 && full.picks[rv.g].final.indexOf(on) >= 0 && st0.ids.join() === full.picks[rv.g].final.join(),
        JSON.stringify([full.picks[rv.g], st0.ids]));
  const tr = await pg.evaluate(t => BANK.tagRules[t], "AP game:" + rv.g + " stack");
  const kk = st0.ids.length <= 3 ? 2 : 3;
  check("a game stack draws 'at least " + kk + " of' its " + st0.ids.length + " final picks, the template-5 spread on them", st0.k === kk && tr && tr.conds.some(r => new RegExp("^at least " + kk + " of ").test(r.label) && r.ids.join() === st0.ids.join()) && st0.ids.every(id => tr.spread[id] === 10), JSON.stringify(tr && tr.conds));
  const gs = full.steps.find(s => s.tag === "AP game:" + rv.g + " stack");
  const lifted = await pg.evaluate(([t, g]) => { const ids = gameIds(g); if (!BANK.tagRules[t]) return -1; return Object.keys(BANK.tagRules[t].floor).filter(id => ids.indexOf(id) >= 0).length; }, ["AP game:" + rv.g + " stack", rv.g]);
  const had = await pg.evaluate(([b, g]) => { const ids = gameIds(g), st = JSON.parse(b); return Object.keys(st[1]).concat(Object.keys(st[2])).filter(id => ids.indexOf(id) >= 0).length; }, [base, rv.g]);
  check("a game step lifts that game's Min% / Max% (" + had + " set before)", lifted === 0 && gs.drawn > 0 && had > 0, String([lifted, had]));
  check("the build carries the run (sizes, picks proposed / final, steps)", full.bd && full.bd.status === "done" && full.bd.picks[rv.g] && full.bd.steps.length === full.plan.steps.length);
  check("the build logs both proposals per game (proposed, proposed_prev) with the tier", full.games.every(g => { const p = full.bd.picks[g]; return p && Array.isArray(p.proposed_prev) && p.proposed_prev.length >= 3 && /^(thin|normal|deep)$/.test(p.tier) && p.strong >= 0 && p.n20 >= 0; }), JSON.stringify(full.bd.picks[rv.g]));
  check("base counts as the base bank (checks box 6)", await pg.evaluate(() => isBaseTag("AP base")));

  // the greens branch: 3 or fewer greens, all of them; more, at least 3 (greensOf stubbed per game)
  const gb = await pg.evaluate(async () => {
    const g = apGames(), ids = t => gameIds(t).filter(id => usable(byId(id)));
    const keep = greensOf; window.greensOf = t => t === g[0] ? ids(t).slice(0, 2) : t === g[1] ? ids(t).slice(0, 5) : [];
    const o = Object.assign(apOpts(), { st: { scan: false, base: false, games: true, sg: false, sb: false }, stack: 0, greens: 10 });
    const p = { at: "", sizes: o, picks: {}, steps: apPlan(o, {}), done: 0, counts: [] };
    window.greensOf = keep;
    await apExec(p, apLive);
    const r0 = BANK.tagRules["AP game:" + g[0] + " greens"], r1 = BANK.tagRules["AP game:" + g[1] + " greens"];
    const rr = r => r && r.conds.find(c => /^at least/.test(c.label) && !/hand pair/.test(c.label));
    return { a: rr(r0) && [rr(r0).n, rr(r0).ids.length], b: rr(r1) && [rr(r1).n, rr(r1).ids.length], skip: p.counts.filter(c => /no greens/.test(c.note || "")).length, games: g.length };
  });
  check("greens: 2 greens -> at least 2 of 2 (all)", gb.a && gb.a[0] === 2 && gb.a[1] === 2, JSON.stringify(gb));
  check("greens: 5 greens -> at least 3 of 5", gb.b && gb.b[0] === 3 && gb.b[1] === 5, JSON.stringify(gb));
  check("greens: a game with none is skipped", gb.skip === gb.games - 2, JSON.stringify(gb));

  // blues without the source files: skipped, with a visible note
  await pg.evaluate(() => { BLEND = null; });
  await settings(pg, { st: { scan: false, base: false, games: false, sg: false, sb: true } });
  await pg.click("#apRun"); await runDone(pg);
  const bl = await pg.evaluate(() => ({ steps: apPlanLoad().steps.map(s => s.kind + ":" + s.tag), log: $("apLog").textContent }));
  check("blues: skipped without source files, the note shown", bl.steps.join() === "note:" && /no source files loaded/.test(bl.log), JSON.stringify(bl));

  // Stop mid-run: the state as before, the plan stopped at the next step; Resume carries on from there
  await pg.evaluate(() => { BANK = { lineups: [], tags: [], tagRules: {}, groups: {} }; bankSaveState(true); renderBank(); });
  await settings(pg, { base: 20, stack: 10, greens: 10, st: { scan: false, base: true, games: true, sg: false, sb: false } });
  const before = await pg.evaluate(SNAP);
  await pg.click("#apReview");
  // the third step's draw waits until Stop is pressed (the fixture draws too fast to catch otherwise)
  await pg.evaluate(() => { const keep = drawBank; window.__keepDraw = keep;
    window.drawBank = async function () { const p = apPlanLoad(); if (p && p.done >= 2 && !window.__go) await new Promise(r => { window.__gate = r; }); return keep.apply(this, arguments); }; });
  await pg.click("#apRun");
  await pg.waitForFunction(() => !!window.__gate, null, { timeout: 120000 });
  await pg.click("#apStop");
  await pg.evaluate(() => { window.__go = true; window.__gate(); });
  await runDone(pg);
  await pg.evaluate(() => { window.drawBank = window.__keepDraw; });
  const mid = await pg.evaluate(() => ({ snap: JSON.stringify(["rules", "floor", "cap", "scanSet", "gameFloors", "lock", "excl"].map(k => state[k])), p: apPlanLoad(), resume: !$("apResume").hidden, st: $("apStatus").textContent, n: BANK.lineups.length }));
  check("Stop: rules, Min% / Max%, scan marks, held floors byte-equal after a mid-run stop", mid.snap === before);
  check("Stop: plan kept as stopped, Resume shown", mid.p.status === "stopped" && mid.p.done < mid.p.steps.length && mid.resume && /Resume picks up/.test(mid.st), JSON.stringify([mid.p.status, mid.p.done, mid.resume, mid.st]));
  const at = mid.p.done;
  await pg.reload(); await pg.waitForSelector("#players .row"); await wait(300);
  check("after a reload: Resume still offered", await pg.evaluate(() => !$("apResume").hidden));
  await openBank(pg);
  const firstNext = await pg.evaluate(at => apPlanLoad().steps[at].tag, at);
  await pg.click("#apResume");
  await pg.waitForFunction(at => { const p = apPlanLoad(); return p && p.done > at; }, at, { timeout: 120000 });
  const res1 = await pg.evaluate(at => ({ counts: apPlanLoad().counts.slice(0, at + 1).map(c => !!c), tagged: BANK.tags.some(t => t.indexOf(apPlanLoad().steps[at].tag) >= 0) }), at);
  check("Resume: starts at the stopped step (" + firstNext + "), earlier steps not redrawn", res1.counts[at] && res1.tagged, JSON.stringify(res1));
  await runDone(pg);
  check("Resume: runs to the end, state byte-equal", await pg.evaluate(b => apPlanLoad().status === "done" && JSON.stringify(["rules", "floor", "cap", "scanSet", "gameFloors", "lock", "excl"].map(k => state[k])) === b, before));

  // an error inside a step: state put back, the error shown
  const er = await pg.evaluate(async b => {
    const keep = drawBank; window.drawBank = async () => { state.floor["x"] = 1; throw new Error("boom"); };
    const o = Object.assign(apOpts(), { st: { scan: false, base: true, games: false, sg: false, sb: false }, base: 5 });
    const p = { at: "", sizes: o, picks: {}, steps: apPlan(o, {}), done: 0, counts: [] };
    let msg = ""; try { await apExec(p, apLive); } catch (e) { msg = e.message; }
    window.drawBank = keep;
    return { msg, st: p.status, eq: JSON.stringify(["rules", "floor", "cap", "scanSet", "gameFloors", "lock", "excl"].map(k => state[k])) === b, txt: $("apStatus").textContent };
  }, before);
  check("error: state byte-equal, the run marked error", er.msg === "boom" && er.st === "error" && er.eq && /error/.test(er.txt), JSON.stringify(er));

  // replay a saved build into a scratch bank: the live bank untouched, a download with each step
  const bdoc = await pg.evaluate(() => JSON.stringify(buildDoc()));
  const bf = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "apb-")), "build.json"); fs.writeFileSync(bf, bdoc);
  const nLive = await pg.evaluate(() => BANK.lineups.length), bLive = await pg.evaluate(SNAP);
  const [dl] = await Promise.all([pg.waitForEvent("download", { timeout: 180000 }), pg.setInputFiles("#apReplay", bf)]);
  const rp = JSON.parse(fs.readFileSync(await dl.path(), "utf8"));
  const after = await pg.evaluate(() => BANK.lineups.length), aSnap = await pg.evaluate(SNAP);
  check("replay: a scratch bank downloaded with each step's counts, the live bank and state untouched",
        rp.kind === "autopilot_replay" && rp.pool.length > 0 && rp.steps.length === JSON.parse(bdoc).autopilot.steps.length && after === nLive && aSnap === bLive, JSON.stringify([rp.pool.length, rp.steps.length, after, nLive]));

  // phone: the panel and the review fit, the tick boxes are tappable
  const ph = await ctx.newPage(); await routes(ph);
  await ph.setViewportSize({ width: 390, height: 844 });
  await ph.goto("file://" + path.join(ROOT, "dk.html")); await ph.waitForSelector("#players .row");
  await openBank(ph);
  await ph.click("#apReview");
  const pz = await ph.evaluate(() => { const b = $("apBox"), r = b.getBoundingClientRect(), rowsH = Array.from(document.querySelectorAll("#apPicks .appl")).map(x => x.getBoundingClientRect().height);
    return { w: r.width, right: r.right, over: b.scrollWidth - b.clientWidth, minH: Math.min.apply(null, rowsH), n: rowsH.length }; });
  check("phone: the autopilot panel fits 390 px, no sideways scroll, rows 36 px+ to tap", pz.right <= 390 && pz.over <= 0 && pz.minH >= 36 && pz.n > 0, JSON.stringify(pz));
  if (SHOTS) {
    await ph.evaluate(() => { const el = $("apBox"); el.scrollIntoView(); window.scrollBy(0, el.getBoundingClientRect().top - $("stepBar").getBoundingClientRect().bottom - 8); });
    await ph.screenshot({ path: path.join(SHOTS, "autopilot_panel.png") });
    await ph.evaluate(() => { const el = $("apPicks"); el.scrollIntoView(); window.scrollBy(0, el.getBoundingClientRect().top - $("stepBar").getBoundingClientRect().bottom - 8); });
    await ph.screenshot({ path: path.join(SHOTS, "autopilot_review.png") });
    await ph.evaluate(() => { $("apStBase").checked = true; $("apStGames").checked = false; $("apStSG").checked = false; $("apStSB").checked = true; $("apStScan").checked = false; $("apBase").value = 20; apKeep(); });
    await ph.click("#apRun"); await runDone(ph);
    await ph.evaluate(() => { const el = $("apRun"); el.scrollIntoView(); window.scrollBy(0, el.getBoundingClientRect().top - $("stepBar").getBoundingClientRect().bottom - 8); });
    await ph.screenshot({ path: path.join(SHOTS, "autopilot_log.png") });
  }
  check("no page errors", errors.length === 0, errors.join(" | "));

  await ctx.close();
  passes.forEach(p => console.log("ok   " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
