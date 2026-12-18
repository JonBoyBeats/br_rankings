// scripts/dk_lane_edit.js (the shadow page's lane editor, Jon via the hub, 2026-12-18): checks, moves, the auto lanes
// rebuilt in the browser (= scripts/dk_team_stints.py's lanes() on every clean game on file: each starter owns his
// lane). No carry-over between games. No network.  node tests/dk_lane_edit.js
const L = require("../scripts/dk_lane_edit.js"), fs = require("fs"), path = require("path");
let ok = 0, bad = 0;
function check(name, c, info) { console.log((c ? "PASS " : "FAIL ") + name + (c || info == null ? "" : "  " + JSON.stringify(info).slice(0, 400))); c ? ok++ : bad++; }
const ROOT = path.join(__dirname, "..");
const files = [["fixture 12-14", path.join(__dirname, "shadow_fixture/team_stints.json")], ["12-18", path.join(ROOT, "analysis/cbb/dk/team_stints/2026-12-18_158507.json")]];
const pos = g => { const m = {}; g.lanes.flat().forEach(x => { const k = L.key(x); m[k] = (g.p[k] || [])[4] || ""; }); return m; };

// 1. the browser's auto lanes are the file's: every clean game, both files; every starter in exactly 1 lane
for (const [lab, f] of files) {
  if (!fs.existsSync(f)) { check(lab + ": file present", false, f); continue; }
  const D = JSON.parse(fs.readFileSync(f)); let n = 0, same = 0, valid = 0, st = 0, st1 = 0;
  for (const v of Object.values(D.teams)) for (const g of v.games) {
    if (!g.five_ok) continue; n++;
    if (L.check(g.lanes, L.len(g.nOT)).ok) valid++;
    const r = L.repair(g);
    if (r && L.same(r, g.lanes)) same++;
    for (const l of g.lanes) { const k = L.key(l[0]); st++; if (g.lanes.filter(m => m.some(x => L.key(x) === k)).length === 1) st1++; }
  }
  check(lab + ": every clean game's file lanes pass check() (" + valid + " of " + n + ")", valid === n && n > 0);
  check(lab + ": repair() rebuilds the file's lanes exactly (" + same + " of " + n + ")", same === n);
  check(lab + ": every starter's minutes are all in his starting lane (" + st1 + " of " + st + ")", st1 === st && st > 0);
}

// 1b. Jon's manual start: seed() puts each starter's minutes in his lane and the rest on the bench; placing each bench
// segment where the file has it is a complete build (ready()), so a valid build always exists
for (const [lab, f] of files) {
  if (!fs.existsSync(f)) continue;
  const D = JSON.parse(fs.readFileSync(f)); let n = 0, okSeed = 0, okBuild = 0, notReady = 0;
  for (const v of Object.values(D.teams)) for (const g of v.games) {
    if (!g.five_ok) continue; n++;
    const s0 = L.seed(g), T = L.len(g.nOT);
    if (s0.length === 6 && s0.slice(0, 5).every((l, li) => new Set(l.map(L.key)).size === 1 && L.key(l[0]) === L.key(g.lanes[li][0])) && s0[5].every(x => !s0.slice(0, 5).some(l => L.key(l[0]) === L.key(x))) && s0.flat().every(x => !x[4])) okSeed++;
    if (!L.ready(s0, T)) notReady++;
    let cur = s0;
    while (cur[5].length) { const x = cur[5][0]; cur = L.moveStint(cur, 5, 0, g.lanes.findIndex(l => l.some(y => L.key(y) === L.key(x) && y[2] === x[2] && y[3] === x[3]))); }
    if (L.ready(cur, T) && L.same(cur.slice(0, 5), g.lanes)) okBuild++;
  }
  check(lab + ": seed(): the 5 starters alone in lanes 1-5, everyone else on the bench, no ≈ (" + okSeed + " of " + n + "); not ready to lock (" + notReady + ")", okSeed === n && notReady === n);
  check(lab + ": placing every bench segment where the file has it is a complete build: ready() and the file's lanes (" + okBuild + " of " + n + ")", okBuild === n);
}
check("ready() is false with anyone left on the bench, even with 5 clean lanes", !L.ready(MZfile().lanes.concat([[["x", "", 0, 10, 0]]]), L.len(MZfile().nOT)) && L.ready(MZfile().lanes.concat([[]]), L.len(MZfile().nOT)));
function MZfile() { return JSON.parse(fs.readFileSync(files[1][1])).teams.MIZZ.games[0]; }

// 2. moves: MIZZ 12-12 @ NEB (lane 3 is Crowe + Rowe)
const D18 = JSON.parse(fs.readFileSync(files[1][1])), MZ = D18.teams.MIZZ.games[0], T = L.len(MZ.nOT);
const rowe = MZ.lanes[2].find(x => x[0] && x[2] > 0)[0];
const bad1 = L.movePlayer(MZ.lanes, rowe, 0), c1 = L.check(bad1, T);
check("moving Rowe's whole game into Davis's lane: lane 1 overlaps (over 45), lane 3 has gaps (short): both red",
  !c1.ok && !c1.lanes[0].ok && c1.lanes[0].ov.length > 0 && c1.lanes[0].sum > T && !c1.lanes[2].ok && c1.lanes[2].gaps.length > 0 && c1.lanes[2].sum < T && c1.lanes[1].ok, c1.lanes.map(l => [l.sum, l.ov.length, l.gaps.length]));
check("... and back: all 5 lanes clean again, the same lanes as before", L.check(L.movePlayer(bad1, rowe, 2), T).ok && L.same(L.movePlayer(bad1, rowe, 2), MZ.lanes));
// one stint: Rowe's first stint into lane 1, then Stansberry's matching stint (the same seconds) into lane 3: a clean swap
const idxR = MZ.lanes[2].findIndex(x => x[0] === rowe), sR = MZ.lanes[2][idxR];
const s1 = L.moveStint(MZ.lanes, 2, idxR, 0), c2 = L.check(s1, T);
check("one stint (Rowe " + sR[2] + "–" + sR[3] + " s) into lane 1: lane 1 red with the overlap at those seconds, lane 3 red with a gap there",
  !c2.lanes[0].ok && c2.lanes[0].ov.some(q => q[0] >= sR[2] && q[1] <= sR[3]) && c2.lanes[2].gaps.some(q => q[0] === sR[2] && q[1] === sR[3]), [c2.lanes[0], c2.lanes[2]]);
const idxO = s1[0].findIndex(x => x[0] !== rowe && x[2] === sR[2] && x[3] === sR[3]);
if (idxO >= 0) {
  const s2 = L.moveStint(s1, 0, idxO, 2);
  check("... then the player he overlaps, same seconds, into lane 3: clean again (a swap of one stint)", L.check(s2, T).ok && !L.same(s2, MZ.lanes));
} else check("a stint with Rowe's exact seconds in lane 1 to swap with", false, s1[0].map(x => [x[0], x[2], x[3]]));
check("moveStint to its own lane changes nothing", L.same(L.moveStint(MZ.lanes, 2, idxR, 2), MZ.lanes));

// 3. a returning starter takes his lane back: starters a..e, bench x. a out at 600 (x in, a's lane); b out at 900 and
// a back: x stays on, so x moves to b's lane, just vacated, and splits there (2L); b back at 1500 for x. Fed a clean but
// different partition, repair() rebuilds that from the stints alone.
const seg = (k, i, o) => [k, "", i, o, 0];
const lp = { a: ["G", 0], b: ["G", 1], c: ["F", 2], d: ["F", 3], e: ["C", 4], x: ["G", 5] };
const rest = [[seg("c", 0, 2400)], [seg("d", 0, 2400)], [seg("e", 0, 2400)]];
const fed = { nOT: 0, lp, lanes: [[seg("a", 0, 600), seg("x", 600, 1500), seg("b", 1500, 2400)], [seg("b", 0, 900), seg("a", 900, 2400)]].concat(rest) };
const want3 = [[seg("a", 0, 600), seg("x", 600, 900), seg("a", 900, 2400)], [seg("b", 0, 900), seg("x", 900, 1500), seg("b", 1500, 2400)]].concat(rest);
check("the fed partition is clean (and b's minutes split across 2 lanes in it)", L.check(fed.lanes, 2400).ok);
const r3 = L.repair(fed);
check("repair(): a back in his own lane at 900, x moves to b's lane there (x 2L, every starter 1 lane, no ≈)", r3 && L.same(r3, want3) && r3.flat().every(x => !x[4]), r3);

// 4. the lock file round trip: pack -> unpack keeps the lanes, the ≈ marks from the auto lanes, the non-DK names
const up = L.unpack(L.pack(MZ.lanes), MZ.lanes);
check("pack -> unpack: the same lanes and ≈ marks as the file", JSON.stringify(up) === JSON.stringify(MZ.lanes.map(l => l.map(x => [x[0], x[0] ? "" : x[1], x[2], x[3], x[4]]))));
check("a non-DK player keeps his name through the lock file", JSON.stringify(L.unpack([[["n:J. Doe", 0, 10]]], [])) === JSON.stringify([[["", "J. Doe", 0, 10, 0]]]));
check("repair() won't start from broken lanes", L.repair({ lanes: bad1, nOT: MZ.nOT, lp: MZ.lp }) === null);

console.log(ok + " passed, " + bad + " failed");
process.exit(bad ? 1 : 0);
