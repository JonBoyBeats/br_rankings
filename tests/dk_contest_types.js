// The four contest types (2026-12-12, Jon via the hub; college). On the CBB fixture slate (no bank needed for the types; a small
// made-up build for the reload):
//   every contest is one of Mains / Flagship / Small / Sharp; the rundown (the entries table) and Contest types show "auto <Type>";
//   the 12-12 Slam Jam Special (198716902) is auto Sharp, a big And-One auto Mains, the main Pull Up Jumper auto Flagship, a 118+
//   seat High Five auto Small;
//   each type sets its field and rules (Mains main field + mains rule; Flagship the PUJ field + the flagship rule and flags; Small
//   ^1.10 and Sharp ^1.20 + the small-field rules);
//   the only override is the picker (auto, Mains, Flagship, Small, Sharp): picking one changes the type and its rules;
//   the old profiles and the PREVIOUS selectors are gone from the college UI (Small fill, Small contests, the small field's shape);
//   an old build loaded with a saved "lab" profile comes back auto (reset, not mapped), its type from the rule, with no errors;
//   NBA keeps its profiles (no types).
//   node tests/dk_contest_types.js [root dir]
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "..")), FIX = path.join(__dirname, "dk_fixture");
const passes = [], fails = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + String(detail).slice(0, 1500))); }

async function routes(pg) {
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  for (const [re, f] of [[/dk_cbb_morning/, "dk_cbb_morning.json"], [/dk_cbb_field/, "dk_cbb_field.json"], [/cbb_news/, "cbb_news.json"], [/dk_cbb_teams/, "dk_cbb_teams.json"]])
    await pg.route(re, r => r.fulfill({ path: path.join(FIX, f), contentType: "application/json" }));
  await pg.route(/dk_cbb_writeups|gate\.json|own_watch\.json|field_fit\.json|lab\.json|api\.github\.com|bank_noise|triangulation|own_va/, r => r.fulfill({ status: 404, body: "" }));
}

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "ctypes-")), { viewport: { width: 1440, height: 1000 } });
  const pg = await ctx.newPage(), errors = [];
  pg.on("pageerror", e => errors.push(e.message));
  pg.on("dialog", d => d.accept());
  await routes(pg);
  await pg.goto("file://" + path.join(ROOT, "dk.html"));
  await pg.waitForSelector("#players .row");
  const r = await pg.evaluate(() => {
    const out = {};
    // made-up contests on the slate: the 12-12 lobby's Slam Jam, a 118-seat High Five, a big And-One
    const sj = { id: 198716902, name: "CBB $20K Slam Jam Special [$5K to 1st]", size: 100, entry_fee: 222, max_per_user: 3, payouts: [[1, 1, 5000], [2, 20, 300]] };
    const hf = { id: 900001, name: "CBB $500 High Five [Single Entry]", size: 118, entry_fee: 5, max_per_user: 1, payouts: [[1, 1, 150], [2, 10, 20]] };
    const ao = { id: 900002, name: "CBB $1.5K And-One", size: 1783, entry_fee: 1, max_per_user: 20, payouts: [[1, 1, 300], [2, 300, 2]] };
    slate.contests.push(sj, hf, ao); renderEntries();
    const puj = slate.contests.find(c => /Pull Up Jumper/.test(c.name));
    const C = [sj, ao, puj, hf];
    out.types = C.map(c => contestType(c)); out.labels = C.map(c => typeLabel(c));
    // the rundown (the entries table) shows the auto type beside each contest
    const rd = cid => (document.querySelector('#entriesBox input[data-cid="' + cid + '"]') || { closest: () => null }).closest("tr");
    out.rundown = C.map(c => { const tr = rd(c.id), sp = tr && tr.querySelector(".ctype"); return sp ? sp.textContent : null; });
    // each type's field and rules
    const fr = c => [fieldClass(c), rulesFor(c), smallGamma(c), flagFlagsC(c), useType(c), profileOf(c), isSmallC(c)];
    out.fr = C.map(fr);
    // the override: the picker on the entered contests (Contest types)
    const set = (id, v) => { const i = document.querySelector('#entriesBox input[data-cid="' + id + '"]'); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); };
    C.forEach(c => set(c.id, 1)); renderProfiles();
    const pick = (cid, v) => { const s = document.querySelector('#profList select[data-cid="' + cid + '"]'); s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); };
    out.opts = [...document.querySelector('#profList select[data-cid="' + ao.id + '"]').options].map(o => o.value + "=" + o.textContent);
    out.list = [...document.querySelectorAll("#profList .ctype")].map(e => e.textContent);
    pick(ao.id, "flagship"); out.aoFlag = fr(ao).concat(typeLabel(ao), rd(ao.id) ? rd(ao.id).querySelector(".ctype").textContent : null);
    pick(ao.id, "small"); out.aoSmall = fr(ao);
    pick(ao.id, "sharp"); out.aoSharp = fr(ao);
    pick(sj.id, "mains"); out.sjMains = fr(sj);
    pick(ao.id, ""); pick(sj.id, ""); out.back = [contestType(ao), contestType(sj), JSON.stringify(store(typeKey()) || {})];
    // the old profiles and the PREVIOUS selectors are gone from the college UI
    out.ui = ["smallFill", "smallCut", "smallShape", "smallFillField", "smallCutField"].map(id => !!$(id));
    out.profOpts = [...document.querySelectorAll("#profList select option")].some(o => /lab|qualifier|standard/i.test(o.value));
    out.sum = $("profSum").textContent; view.profShow = false; cfgRender(); out.shown = !$("profBox").hidden; { const cs = slate.contests, st = nbContests; nbContests = () => st().filter(x => !isSmallC(x.c)); cfgRender(); out.hid = $("profBox").hidden; $("profShow").click(); out.opened = !$("profBox").hidden; nbContests = st; view.profShow = false; } out.chip = !!$("profChip") || !!$("profOk");
    // an old build with a saved "lab" profile (the old store and the build's own field): reset to auto, the type from the rule
    store(profKey(), { [ao.id]: "lab", [puj.id]: "standard" });
    const doc = { kind: "build", draft_group: slate.draft_group_id, day: slate.day, pool: [], tags: [], portfolios: {}, profiles: { [hf.id]: "qualifier" }, pick: {} };
    const lr = loadBuild(doc);
    out.load = { err: lr.err || null, reset: lr.profiles_reset, msg: /3 saved contest profiles reset to auto/.test(lr.msg || ""), store: JSON.stringify(store(profKey()) || {}),
                 ao: [contestTypeSet(ao), contestType(ao), profileOf(ao), rulesFor(ao)], hf: [contestTypeSet(hf), contestType(hf)] };
    // NBA keeps its profiles (no types)
    CBB_ONLY = false; out.nba = [contestType(ao), typeLabel(ao), isSmallC(sj)]; CBB_ONLY = true;
    return out;
  });
  check("auto types: the Slam Jam Special (198716902) Sharp, a big And-One Mains, the main Pull Up Jumper Flagship, a 118-seat High Five Small",
        JSON.stringify(r.types) === '["sharp","mains","flagship","small"]' && r.labels.join("|") === "auto Sharp|auto Mains|auto Flagship|auto Small", JSON.stringify([r.types, r.labels]));
  check("the rundown shows the auto type beside each contest", r.rundown.join("|") === "auto Sharp|auto Mains|auto Flagship|auto Small", JSON.stringify(r.rundown));
  check("each type sets its field and rules (Sharp: small field ^1.20, small-field rules; Mains: main field, mains rule; Flagship: the PUJ field, the flagship rule and flags; Small: ^1.10, small-field rules)",
        JSON.stringify(r.fr) === JSON.stringify([["small", "small", 1.2, false, "small", "flagship", true], ["main", "main", 1.1, false, "main", "main", false],
                                                  ["flagship", "flagship", 1.1, true, "flag", "flagship", false], ["small", "small", 1.1, false, "small", "flagship", true]]), JSON.stringify(r.fr));
  check("the one override: a picker of auto, Mains, Flagship, Small, Sharp; no old profile in it", r.opts.join("|") === "=auto (Mains)|mains=Mains|flagship=Flagship|small=Small|sharp=Sharp" && !r.profOpts, JSON.stringify(r.opts));
  check("picking an override changes the type and its rules (And-One -> Flagship: the flagship rule, flags, the PUJ field; -> Small ^1.10; -> Sharp ^1.20; the Slam Jam -> Mains: the mains rule)",
        JSON.stringify(r.aoFlag) === '["flagship","flagship",1.1,true,"flag","flagship",false,"Flagship (set)","Flagship (set)"]' &&
        JSON.stringify(r.aoSmall) === '["small","small",1.1,false,"small","flagship",true]' && JSON.stringify(r.aoSharp) === '["small","small",1.2,false,"small","flagship",true]' &&
        JSON.stringify(r.sjMains) === '["main","main",1.1,false,"main","main",false]', JSON.stringify([r.aoFlag, r.aoSmall, r.aoSharp, r.sjMains]));
  check("auto puts the type back (nothing kept)", JSON.stringify(r.back) === '["mains","sharp","{}"]', JSON.stringify(r.back));
  check("the PREVIOUS selectors are gone from the college UI (Small fill, Small contests, the small field's shape)", r.ui.every(x => !x), JSON.stringify(r.ui));
  check("Contest types: the summary names the types; no Confirm; the section shows with a small or sharp contest in, hides with none, and its button in Fill settings brings it back", /^Contest types: /.test(r.sum) && !r.chip && r.shown && r.hid && r.opened, JSON.stringify([r.sum, r.chip, r.shown, r.hid, r.opened]));
  check("an old build with a saved \"lab\" profile loads with no error as auto, its type from the rule (3 saved profiles reset, the old store cleared)",
        r.load.err === null && r.load.reset === 3 && r.load.msg && r.load.store === "{}" && JSON.stringify(r.load.ao) === '[null,"mains","main","main"]' && JSON.stringify(r.load.hf) === '[null,"small"]', JSON.stringify(r.load));
  check("NBA: no types, its profiles as before", JSON.stringify(r.nba) === '[null,"",false]', JSON.stringify(r.nba));
  check("no page errors", !errors.length, errors.join(" | "));
  await ctx.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(passes.length + " passed, " + fails.length + " failed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
