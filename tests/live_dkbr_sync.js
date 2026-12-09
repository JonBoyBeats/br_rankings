// The Live page's NBA-DK sync through the board's secret gist (2026-12-09, bug fixes), against a fake gist:
//  merge   a contest uploaded here whose push failed survives a pull of the gist's newer index, and is then sent
//  room    a device that only pulls makes room for tonight's contest by dropping its oldest, and shows tonight's
//  carry   a push keeps the gist's contest this device couldn't store, so the other device's upload isn't lost
//  prune   contests over 3 days old leave the gist's index and their files are deleted
//   node tests/live_dkbr_sync.js
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const R = path.join(__dirname, ".."), ST = R + "/analysis/cbb/dk/standings/contest-standings-";
const TXT = fs.readFileSync(ST + "198604889.csv", "utf8"), TXT2 = fs.readFileSync(ST + "198601917.csv", "utf8");
const NOW = Date.parse("2026-12-09T03:00:00Z"), H = 3600e3, GIST = "g1";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const zlib = require("zlib");
const pack = t => "gz:" + zlib.gzipSync(Buffer.from(t)).toString("base64");
const ix = (cid, at) => ({ cid, file: "contest-standings-" + cid + ".csv", label: "DK " + cid, at });

async function run({ local, gist, limit }) {
  const b = await chromium.launch(), pg = await b.newPage(), errs = [], patches = [];
  pg.on("pageerror", e => errs.push(e.message));
  await pg.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await pg.route(/^https?:/, r => {
    const u = r.request().url(), m = r.request().method();
    if (/api\.github\.com\/gists\/g1/.test(u)) {
      if (m === "PATCH") {
        const body = JSON.parse(r.request().postData()); patches.push(body);
        Object.keys(body.files).forEach(k => { if (body.files[k] === null) delete gist[k]; else gist[k] = body.files[k].content; });
      }
      const files = {}; Object.keys(gist).forEach(k => files[k] = { content: gist[k], truncated: false });
      return r.fulfill({ body: JSON.stringify({ id: GIST, files }), contentType: "application/json" });
    }
    if (/espn\.com/.test(u)) return r.fulfill({ body: '{"events":[]}', contentType: "application/json" });
    return r.fulfill({ body: JSON.stringify({ slates: [], players: {} }), contentType: "application/json" });
  });
  await pg.clock.install({ time: NOW });
  await pg.addInitScript(([s, limit]) => {
    if (limit) {          // a small browser: setItem throws once the stored total passes the limit, as a full localStorage does
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        let n = 0; for (let i = 0; i < this.length; i++) { const kk = this.key(i); if (kk !== k) n += kk.length + this.getItem(kk).length; }
        if (n + k.length + String(v).length > limit) { const e = new Error("QuotaExceededError"); e.name = "QuotaExceededError"; throw e; }
        return set.call(this, k, v);
      };
    }
    if (!sessionStorage.getItem("seeded")) { Object.keys(s).forEach(k => localStorage.setItem(k, s[k])); sessionStorage.setItem("seeded", "1"); }
  }, [Object.assign({ "brr:gh:token": JSON.stringify("t"), "brr:gh:gist": JSON.stringify(GIST) }, local), limit || 0]);
  await pg.goto("file://" + R + "/nba_live.html");
  for (let i = 0; i < 30; i++) { await pg.clock.runFor(500); await pg.waitForTimeout(50); }
  const st = await pg.evaluate(() => ({ idx: JSON.parse(localStorage.getItem("dklive:contests") || "[]").map(m => m.cid),
    shown: state.slate && state.slate.label, status: document.getElementById("status").textContent,
    have: Object.keys(localStorage).filter(k => k.indexOf("dklive:c:") === 0).map(k => k.slice(9)).sort() }));
  await b.close();
  const doc = gist["br_dklive.json"] ? JSON.parse(gist["br_dklive.json"]) : null;
  return { st, errs, patches, gist, doc };
}

(async () => {
  // merge: A uploaded here an hour ago, never sent (pushed doesn't match); the gist has B from the phone, newer
  let r = await run({
    local: { "dklive:c:111111": JSON.stringify(TXT), "dklive:contests": JSON.stringify([ix("111111", NOW - H)]), "dklive:pushed": "{}", "dklive:sync_at": JSON.stringify(NOW - 2 * H),
             "dkbr:etr": JSON.stringify({ name: "etr_tonight.csv", text: "Player,Team,DK Proj\n", at: new Date(NOW - H).toISOString() }) },
    gist: { "br_dklive.json": JSON.stringify({ at: NOW - 0.5 * H, me: "JonBoyJackson", idx: [ix("222222", NOW - 0.5 * H)], pay: {}, fee: {},
                                               etr: { name: "etr_yesterday.csv", text: "Player,Team,DK Proj\n", at: new Date(NOW - 25 * H).toISOString() } }), "br_dklive_c_222222.txt": pack(TXT2) } });
  ok(r.st.idx.includes("111111") && r.st.idx.includes("222222"), "merge: both contests in this device's index (" + r.st.idx + ")");
  ok(r.doc && r.doc.idx.map(m => m.cid).sort().join() === "111111,222222" && !!r.gist["br_dklive_c_111111.txt"], "merge: the unsent contest is sent; the gist has both");
  ok(r.doc && r.doc.etr && r.doc.etr.name === "etr_tonight.csv", "merge: this device's newer ETR file is kept and sent, not replaced by the gist's older one");
  ok(!r.errs.length, "merge: no page errors " + r.errs.join("; "));

  // room: this device holds 2 contests from 2 days ago and room for 2; the gist has tonight's, newer
  const contest = JSON.stringify(TXT).length + 20;
  r = await run({ limit: 2 * contest + 20000,
    local: { "dklive:c:300001": JSON.stringify(TXT), "dklive:c:300002": JSON.stringify(TXT2), "dklive:contests": JSON.stringify([ix("300001", NOW - 50 * H), ix("300002", NOW - 49 * H)]),
             "dklive:pushed": JSON.stringify({ 300001: NOW - 50 * H, 300002: NOW - 49 * H }), "dklive:sync_at": JSON.stringify(NOW - 49 * H) },
    gist: { "br_dklive.json": JSON.stringify({ at: NOW - H, idx: [ix("300001", NOW - 50 * H), ix("300002", NOW - 49 * H), ix("300003", NOW - H)], pay: {}, fee: {} }),
            "br_dklive_c_300001.txt": pack(TXT), "br_dklive_c_300002.txt": pack(TXT2), "br_dklive_c_300003.txt": pack(TXT) } });
  ok(r.st.have.includes("300003") && !r.st.have.includes("300001"), "room: tonight's contest stored, the oldest dropped (" + r.st.have + ")");
  ok(r.st.shown === "dkbr_300003", "room: tonight's contest shown (" + r.st.shown + ")");
  ok(!/too big/.test(r.st.status), "room: no storage error");
  ok(!r.errs.length, "room: no page errors " + r.errs.join("; "));

  // carry: room for one contest; this device's own (newer, unsent) fills it, so the gist's older one can't be stored here
  r = await run({ limit: contest + 20000,
    local: { "dklive:c:400002": JSON.stringify(TXT), "dklive:contests": JSON.stringify([ix("400002", NOW - 0.2 * H)]), "dklive:pushed": "{}", "dklive:sync_at": JSON.stringify(NOW - 3 * H) },
    gist: { "br_dklive.json": JSON.stringify({ at: NOW - H, idx: [ix("400001", NOW - 2 * H)], pay: { 400001: { table: [{ min: 1, max: 1, pay: 9 }] } }, fee: {} }), "br_dklive_c_400001.txt": pack(TXT2) } });
  ok(r.doc && r.doc.idx.map(m => m.cid).sort().join() === "400001,400002", "carry: the push keeps the gist's contest it couldn't store (" + (r.doc && r.doc.idx.map(m => m.cid)) + ")");
  ok(!!r.gist["br_dklive_c_400001.txt"] && !!r.gist["br_dklive_c_400002.txt"], "carry: both contest files still in the gist");
  ok(r.doc && r.doc.pay["400001"] && r.doc.pay["400001"].table, "carry: its payout table kept too");

  // prune: the gist's index has a 5-day-old contest; this device uploads (holds) a new one and sends
  r = await run({
    local: { "dklive:c:500002": JSON.stringify(TXT), "dklive:c:500001": JSON.stringify(TXT2), "dklive:contests": JSON.stringify([ix("500001", NOW - 120 * H), ix("500002", NOW - 0.1 * H)]),
             "dklive:pushed": JSON.stringify({ 500001: NOW - 120 * H }), "dklive:sync_at": JSON.stringify(NOW - 2 * H) },
    gist: { "br_dklive.json": JSON.stringify({ at: NOW - 2 * H, idx: [ix("500001", NOW - 120 * H)], pay: {}, fee: {} }), "br_dklive_c_500001.txt": pack(TXT2) } });
  ok(r.doc && r.doc.idx.map(m => m.cid).join() === "500002", "prune: the gist's index holds the last 3 days only (" + (r.doc && r.doc.idx.map(m => m.cid)) + ")");
  ok(!("br_dklive_c_500001.txt" in r.gist) && !!r.gist["br_dklive_c_500002.txt"], "prune: the old contest's file deleted from the gist");
  ok(r.patches.length === 1, "one write to the gist (" + r.patches.length + "), not one a minute");
  process.exit(fails ? 1 : 0);
})();
