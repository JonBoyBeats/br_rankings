// The Live page after a reload (2026-12-09, a fix): a contest chosen by upload or by sync is the page's slate, as a pick by
// hand is, so a reload opens on it (it opened on the Underdog slate); an Underdog slate picked by hand still stays.
//   node tests/live_dkbr_reload.js
const { chromium } = require("playwright"), fs = require("fs"), path = require("path"), zlib = require("zlib");
const R = path.join(__dirname, ".."), ST = R + "/analysis/cbb/dk/standings/contest-standings-";
const A = "198601917", B = "198604889", TXT = id => fs.readFileSync(ST + id + ".csv", "utf8");
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const ix = (cid, at) => ({ cid, file: "contest-standings-" + cid + ".csv", label: "DK " + cid, at });

async function page(seed, gist) {
  const b = await chromium.launch(), pg = await b.newPage(), errs = [];
  pg.on("pageerror", e => errs.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/^https?:/, r => {
    const u = r.request().url();
    if (gist && /api\.github\.com\/gists\/g1/.test(u) && r.request().method() === "GET") {
      const files = {}; Object.keys(gist).forEach(k => files[k] = { content: gist[k], truncated: false });
      return r.fulfill({ body: JSON.stringify({ id: "g1", files }), contentType: "application/json" });
    }
    if (/api\.github\.com/.test(u)) return r.fulfill({ status: 404, body: "{}" });
    if (/espn\.com/.test(u)) return r.fulfill({ body: '{"events":[]}', contentType: "application/json" });
    if (/nba_tonight/.test(u)) return r.fulfill({ body: JSON.stringify({ slates: [{ slate_id: "nba1", label: "nba_mon_main", title: "Main Slate", sport: "nba",
      cutoff: new Date(Date.now() - 3600e3).toISOString(), players: [{ player_id: "p1", appearance_id: "a1", first_name: "Test", last_name: "Guard", team: "LAL", adp: 1.5 }] }] }), contentType: "application/json" });
    return r.fulfill({ body: JSON.stringify({ slates: [], players: {} }), contentType: "application/json" });
  });
  await pg.addInitScript(s => { if (!sessionStorage.getItem("seeded")) { Object.keys(s).forEach(k => localStorage.setItem(k, s[k])); sessionStorage.setItem("seeded", "1"); } }, seed);
  await pg.goto("file://" + R + "/nba_live.html");
  await pg.waitForTimeout(2500);
  const shown = () => pg.evaluate(() => state.slate && state.slate.label);
  return { b, pg, errs, shown, reload: async () => { await pg.reload(); await pg.waitForTimeout(2500); } };
}

(async () => {
  const now = Date.now();
  // upload: on the NBA-DK tab, a contest uploaded, then a reload
  let p = await page({});
  await p.pg.evaluate(() => document.querySelector('button[data-sport="nbadk"]').click());
  await p.pg.waitForTimeout(300);
  await p.pg.setInputFiles("#file", ST + B + ".csv"); await p.pg.waitForTimeout(1500);
  ok(await p.shown() === "dkbr_" + B, "upload: the contest shown");
  await p.reload();
  ok(await p.shown() === "dkbr_" + B, "upload: a reload opens on it, not the Underdog slate (" + await p.shown() + ")");
  ok(!p.errs.length, "no page errors " + p.errs.join("; ")); await p.b.close();

  // sync: viewing contest A; the gist brings B (newer); a reload opens on B
  const seedA = { ["dklive:c:" + A]: JSON.stringify(TXT(A)), "dklive:contests": JSON.stringify([ix(A, now - 3 * 3600e3)]), "dklive:pushed": JSON.stringify({ [A]: now - 3 * 3600e3 }),
                  "dklive:sync_at": JSON.stringify(now - 3 * 3600e3), "brr:live:slate": JSON.stringify("dkbr_" + A), "brr:gh:token": JSON.stringify("t"), "brr:gh:gist": JSON.stringify("g1") };
  const gist = { "br_dklive.json": JSON.stringify({ at: now - 600e3, idx: [ix(A, now - 3 * 3600e3), ix(B, now - 600e3)], pay: {}, fee: {} }),
                 ["br_dklive_c_" + B + ".txt"]: "gz:" + zlib.gzipSync(Buffer.from(TXT(B))).toString("base64") };
  p = await page(seedA, gist);
  ok(await p.shown() === "dkbr_" + B, "sync: the newer contest from the other device shown (" + await p.shown() + ")");
  await p.reload();
  ok(await p.shown() === "dkbr_" + B, "sync: a reload opens on it (" + await p.shown() + ")");
  ok(!p.errs.length, "no page errors " + p.errs.join("; ")); await p.b.close();

  // Underdog picked by hand, with a contest on this device: a reload stays on Underdog
  p = await page({ ["dklive:c:" + B]: JSON.stringify(TXT(B)), "dklive:contests": JSON.stringify([ix(B, now - 600e3)]) });
  await p.pg.evaluate(() => document.querySelector('button[data-sport="nba"]').click());
  await p.pg.waitForTimeout(300);
  await p.reload();
  ok(await p.shown() === "nba_mon_main", "Underdog picked by hand: a reload stays on it (" + await p.shown() + ")");
  ok(!p.errs.length, "no page errors " + p.errs.join("; ")); await p.b.close();
  process.exit(fails ? 1 : 0);
})();
