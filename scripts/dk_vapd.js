// The flagship P+D re-gate's page fields (dk_eval.py vapd): reads {field, pool, own} as JSON on stdin and writes
// {old, new}: OLD the page's vaReweight redraw (PREVIOUS; its source read out of dk.html so it can't drift) and NEW
// DKSim.vaFieldPD at dk.html's VA_PD.flagship, both at the field's size, seed 11 as on the page. PREV: the same at the
// flagship's previous constants (VA_PD_PREV, the F6 shadow from 2026-12-04: r 0.10, q 0.06, K 5).
//
//   node scripts/dk_vapd.js < in.json > out.json
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
global.DKSim = require(path.join(ROOT, "dk_sim.js"));
const html = fs.readFileSync(path.join(ROOT, "dk.html"), "utf8");
const grab = re => { const m = html.match(re); if (!m) throw new Error("dk.html: " + re); return m[0]; };
const vaReweight = new Function(grab(/function vaReweight\(lines, target\) \{[\s\S]*?\n\}\n/) + "; return vaReweight;")();
const VA_PD = new Function(grab(/var VA_PD = \{[^\n]*\};/) + "; return VA_PD;")();
const VA_PD_PREV = { flagship: { r: 0.10, q: 0.06, K: 5 } };
const d = JSON.parse(fs.readFileSync(0, "utf8"));
process.stdout.write(JSON.stringify({ params: VA_PD.flagship, old: vaReweight(d.field, d.own),
  new: DKSim.vaFieldPD(d.pool, d.own, VA_PD.flagship, d.field.length, 11),
  prev_params: VA_PD_PREV.flagship, prev: DKSim.vaFieldPD(d.pool, d.own, VA_PD_PREV.flagship, d.field.length, 11) }));
