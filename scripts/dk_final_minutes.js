/* The minutes card's "Ours (final)" (Jon via the hub, 2026-12-18): a team's minutes after Jon's page Mark outs, refit the
 * way the DK page did it at lock (dk.html applyOuts), with the page's own DKSim. Review only.
 *
 * stdin: {"teams": [{"cards": [{id, min, min_pre, min_ctx, min_f1_from, p_play, roster, out}], "flipped": [ids]}]}
 *   cards: the team's rows from the lock-time dk_cbb_morning.json (out: Out tonight, the pipeline's or Jon's mark);
 *   flipped: Jon's marks that changed a playing card to Out (the page's flipped).
 * stdout: [{"min": {id: final minutes}, "path": "refit" | "handoff"}] per team, for the cards the page refit (others keep
 *   theirs). refit: any card carries min_pre (DKSim.refitTeam, min_ctx for the flipped); handoff: none does (pre
 *   2026-11-25 projections: the pipeline's Out rule, OUT_SHARE of each flipped regular's minutes by m x (40 - m), then
 *   DKSim.fitMinutes to 200).
 * In a page (cbb_minutes_shadow.html, after dk_sim.js) it is window.DKFinalMin.team, the same function. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("../dk_sim.js"));
  else root.DKFinalMin = factory(root.DKSim);
})(this, function (DKSim) {
var OUT_REG_MIN = 15, OUT_SHARE = 0.5, OUT_POS_OTHER = 0.5;     // dk.html's, for your Mark out

function team(t) {
  var flipped = t.flipped || [], tc = t.cards;
  if (tc.some(function (r) { return r.min_pre != null; })) {
    var cards = tc.filter(function (r) { return !r.out && r.min_pre != null; });
    return { min: DKSim.refitTeam(cards, flipped), path: "refit" };
  }
  var v = tc.filter(function (r) { return !r.out && r.min != null && r.min > 0; }), add = {};
  tc.forEach(function (o) {
    if (flipped.indexOf(o.id) < 0 || (o.min || 0) < OUT_REG_MIN) return;
    var og = DKSim.isG(o), of = DKSim.isF(o), w = {}, tot = 0;
    v.forEach(function (r) { var m = r.min + (add[r.id] || 0), same = (og && DKSim.isG(r)) || (of && DKSim.isF(r));
      w[r.id] = Math.max(0, m * (40 - m)) * (same ? 1 : OUT_POS_OTHER); tot += w[r.id]; });
    if (tot > 0) v.forEach(function (r) { var m = r.min + (add[r.id] || 0); add[r.id] = (add[r.id] || 0) + Math.min(40 - m, OUT_SHARE * o.min * w[r.id] / tot); });
  });
  var fit = DKSim.fitMinutes(v.map(function (r) { return r.min + (add[r.id] || 0); }), 200), out = {};
  v.forEach(function (r, i) { out[r.id] = fit[i]; });
  return { min: out, path: "handoff" };
}

return { team: team };
});

if (typeof module === "object" && module.exports && require.main === module) {
  var buf = "";
  process.stdin.on("data", function (d) { buf += d; });
  process.stdin.on("end", function () { process.stdout.write(JSON.stringify(JSON.parse(buf).teams.map(module.exports.team))); });
}
