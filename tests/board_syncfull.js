// The NBA board's auto-sync with this browser's storage full (2026-12-14, the hub: index.html shares the site's
// localStorage with dk.html, whose source files filled it; every board move then asked "Auto-sync: <this computer> saved
// a board ... and this device has its own"). The sync's marks (synced / syncedSig) failed to save silently, so each sync
// took the first-sync path. Now they live in memory too and a red line says storage is full. The gist is stubbed in memory.
//   node tests/board_syncfull.js [page]
const { chromium } = require("playwright");
const path = require("path");
const PAGE = path.resolve(process.argv[2] || path.join(__dirname, "..", "index.html"));
const fails = [], passes = [];
function check(name, ok, detail) { (ok ? passes : fails).push(name + (ok || !detail ? "" : ": " + detail)); }

(async () => {
  const b = await chromium.launch(), pg = await b.newPage();
  const errors = []; pg.on("pageerror", e => errors.push(e.message));
  await pg.route(/^https?:\/\//, r => r.fulfill({ status: 404, body: "" }));      // no network: the board loads empty
  await pg.goto("file://" + PAGE);
  await pg.waitForTimeout(1500);
  const out = await pg.evaluate(async () => {
    let gist = null, asked = 0, pushes = 0;
    window.confirm = () => { asked++; return false; };
    readSaved = async () => ({ id: "g", doc: gist ? parseSavedState(gist) : emptySavedState(), files: {} });
    writeFiles = async (files) => { pushes++; if (files[GIST_FILE]) gist = files[GIST_FILE].content; return {}; };
    localStorage.setItem(K.token, JSON.stringify("x"));
    state.slate = Object.assign({}, state.slate || {}, { label: "t1", sport: state.slate ? state.slate.sport : "nba", slate_id: "s1" });
    state.order = ["a", "b", "c", "d"]; state.cut = null;
    localStorage.setItem(K.order("t1"), JSON.stringify(state.order));
    let i = 0;                                   // fill storage to the quota: big blocks, then smaller, down to one character
    for (let sz = 256 * 1024; sz >= 1; sz = Math.floor(sz / 4)) { const blk = "x".repeat(sz);
      for (;;) { try { localStorage.setItem("junk" + i, blk); i++; } catch (e) { break; } } }
    await autoSync();                            // first sync: pushes this board (its marks can't be stored)
    const first = { asked, pushes };
    for (const o of [["b", "a", "c", "d"], ["b", "c", "a", "d"], ["c", "b", "a", "d"]]) { state.order = o; await autoSync(); }   // three moves
    const full = $("storeFull"), shown = !!full && !full.hidden && getComputedStyle(full).display !== "none";
    storeMeter(); const m = $("storeLine"), meterFull = m ? [m.textContent, m.className] : null;
    for (let k = 0; k < i; k++) localStorage.removeItem("junk" + k);
    storeMeter(); const meterAfter = m ? [m.textContent, m.className] : null;
    return { first, asked, pushes, shown, text: full ? full.textContent : null, stored: localStorage.getItem(K.syncedSig("t1")), meterFull, meterAfter };
  });
  check("first sync pushes the board without asking", out.first.asked === 0 && out.first.pushes === 1, JSON.stringify(out));
  check("storage full: three board moves sync without asking (the marks kept in memory), each pushed", out.asked === 0 && out.pushes === 4, JSON.stringify(out));
  check("storage full: the red line shows", out.shown && /storage is full/.test(out.text), JSON.stringify(out));
  check("the storage line (2026-12-14): full shows ~100% of 5.0 MB in red; with room again, plain",
        !!out.meterFull && /^Storage: [\d.]+ of 5\.0 MB \((99|100)%\)/.test(out.meterFull[0]) && out.meterFull[1] === "notice bad" && /\((\d|1\d)%\)/.test(out.meterAfter[0]) && out.meterAfter[1] === "hint", JSON.stringify([out.meterFull, out.meterAfter]));
  check("no page errors", errors.length === 0, JSON.stringify(errors));
  await b.close();
  passes.forEach(p => console.log("PASS " + p)); fails.forEach(f => console.log("FAIL " + f));
  console.log(`${passes.length} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0);
})();
