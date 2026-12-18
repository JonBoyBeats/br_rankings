// scripts/dk_lane_edit.js (the shadow page's lane editor, Jon via the hub, 2026-12-18): checks, moves, the auto lanes
// rebuilt in the browser (= scripts/dk_team_stints.py's V3.3 on every clean game on file), and the carry-over from
// locked games. No network.  node tests/dk_lane_edit.js
const L = require("../scripts/dk_lane_edit.js"), fs = require("fs"), path = require("path");
let ok = 0, bad = 0;
function check(name, c, info) { console.log((c ? "PASS " : "FAIL ") + name + (c || info == null ? "" : "  " + JSON.stringify(info).slice(0, 400))); c ? ok++ : bad++; }
const ROOT = path.join(__dirname, "..");
const files = [["fixture 12-14", path.join(__dirname, "shadow_fixture/team_stints.json")], ["12-18", path.join(ROOT, "analysis/cbb/dk/team_stints/2026-12-18_158507.json")]];
const pos = g => { const m = {}; g.lanes.flat().forEach(x => { const k = L.key(x); m[k] = (g.p[k] || [])[4] || ""; }); return m; };

// 1. the browser's auto lanes are the file's (no locks): every clean game, both files
for (const [lab, f] of files) {
  if (!fs.existsSync(f)) { check(lab + ": file present", false, f); continue; }
  const D = JSON.parse(fs.readFileSync(f)); let n = 0, same = 0, valid = 0;
  for (const v of Object.values(D.teams)) for (const g of v.games) {
    if (!g.five_ok) continue; n++;
    if (L.check(g.lanes, L.len(g.nOT)).ok) valid++;
    const r = L.repair(g, pos(g), { w: {}, n: 0 });
    if (r && L.same(r, g.lanes)) same++;
  }
  check(lab + ": every clean game's file lanes pass check() (" + valid + " of " + n + ")", valid === n && n > 0);
  check(lab + ": with no locks, repair() rebuilds the file's lanes exactly (" + same + " of " + n + ")", same === n);
}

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

// 3. carry-over: a synthetic team. Starters a, b (G), c, d (F), e (C); bench x, y (G). At 600 a and b go out, x and y in;
// at 1200 back. The lock puts x with b and y with a. In the next game x also replaces a 1-for-1 at 1800-2000, so the
// whole-game complement wants x in a's lane at 600; the lock's "x pairs with b" ranks first.
const seg = (k, i, o) => [k, "", i, o, 0];
function game(extra) {
  const lanes = [[seg("a", 0, 600), seg("x", 600, 1200), seg("a", 1200, 2400)], [seg("b", 0, 600), seg("y", 600, 1200), seg("b", 1200, 2400)],
                 [seg("c", 0, 2400)], [seg("d", 0, 2400)], [seg("e", 0, 2400)]];
  if (extra) lanes[0] = [seg("a", 0, 600), seg("x", 600, 1200), seg("a", 1200, 1800), seg("x", 1800, 2000), seg("a", 2000, 2400)];
  return { lanes, nOT: 0 };
}
const P0 = { a: "G", b: "G", c: "F", d: "F", e: "C", x: "G", y: "G" };
const g1 = game(false), lockLanes = L.movePlayer(L.movePlayer(g1.lanes, "x", 1), "y", 0);
check("the hand-made lock (x with b, y with a) is a clean partition", L.check(lockLanes, 2400).ok);
const locks = { "ev1": { lanes: L.pack(lockLanes) } }, learned = L.learn(locks, "ev2");
check("learn(): x -> b 600 s, y -> a 600 s, from 1 game", learned.n === 1 && learned.w.x.b === 600 && learned.w.y.a === 600 && !learned.w.x.a, learned);
check("learn() leaves out the game being shown", L.learn(locks, "ev1").n === 0);
const g2 = game(true), auto2 = L.repair(g2, P0, { w: {}, n: 0 }), pre2 = L.repair(g2, P0, learned);
check("next game, no locks: complement pairs x with a at 600 (x also covers a at 1800)", auto2[0].some(x => x[0] === "x" && x[2] === 600));
check("next game, pre-set from the lock: x with b at 600, y with a; still clean", pre2[1].some(x => x[0] === "x" && x[2] === 600) && pre2[0].some(x => x[0] === "y" && x[2] === 600) && L.check(pre2, 2400).ok, pre2);

// 4. the lock file round trip: pack -> unpack keeps the lanes, the ≈ marks from the auto lanes, the non-DK names
const up = L.unpack(L.pack(MZ.lanes), MZ.lanes);
check("pack -> unpack: the same lanes and ≈ marks as the file", JSON.stringify(up) === JSON.stringify(MZ.lanes.map(l => l.map(x => [x[0], x[0] ? "" : x[1], x[2], x[3], x[4]]))));
check("a non-DK player keeps his name through the lock file", JSON.stringify(L.unpack([[["n:J. Doe", 0, 10]]], [])) === JSON.stringify([[["", "J. Doe", 0, 10, 0]]]));
check("repair() won't start from broken lanes", L.repair({ lanes: bad1, nOT: MZ.nOT }, {}, { w: {}, n: 0 }) === null);

console.log(ok + " passed, " + bad + " failed");
process.exit(bad ? 1 : 0);
