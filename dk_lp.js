/* The NBA page's lineup solver (2026-12-15, the hub: an 8-game NBA build took 15+ minutes, about 92% of it
   javascript-lp-solver). HiGHS (npm "highs" 1.16.0, MIT; vendor/highs_bundle.js holds its loader and wasm as strings, so
   it loads from a file:// page as from GitHub Pages) runs in Web Workers, navigator.hardwareConcurrency - 1 of them.
   DKLP.solver has lp_solver's Solve shape (the model {optimize, opType, constraints, variables, ints}; the result
   {feasible, result, <variable>: value}) but returns a promise; solver.async / solver.batch tell dk_sim.js to await it and
   to farm out its independent draws (poolDraw, variants). Each model is written out as LP text when Solve is called, so a
   caller may change its objects right after. Results come back by request, never by worker, so the output doesn't depend
   on the number of workers.
   NBA mode only: the CBB page never calls DKLP.start and keeps lp_solver. Should HiGHS or the workers fail to start,
   DKLP.ready() resolves false and the page keeps lp_solver (DKLP.error says why). */
(function (root) {
  var W = [], idle = [], queue = [], wait = {}, seq = 0, started = null, loading = null, state = { ok: false, error: "" , workers: 0 };

  function num(v) { var s = String(+v); return s === "-0" ? "0" : s; }
  function term(c, name, first) { return (c < 0 ? " - " : first ? " " : " + ") + num(Math.abs(c)) + " " + name; }
  // lp_solver's model as CPLEX LP text: variables x0.., rows c0.. (a constraint with min and max is two rows)
  function lpText(m) {
    var names = Object.keys(m.variables), idx = {}, rows = {}, cn = Object.keys(m.constraints), L = [];
    names.forEach(function (v, i) { idx[v] = i; });
    var obj = [];
    names.forEach(function (v, i) {
      var cf = m.variables[v];
      for (var k in cf) {
        if (k === m.optimize) { if (cf[k]) obj.push(term(cf[k], "x" + i, !obj.length)); continue; }
        if (m.constraints[k] && cf[k]) (rows[k] = rows[k] || []).push(term(cf[k], "x" + i, !(rows[k] && rows[k].length)));
      }
    });
    L.push(m.opType === "min" ? "Minimize" : "Maximize", " obj:" + (obj.length ? obj.join("") : " 0 x0"), "Subject To");
    var bad = false;
    cn.forEach(function (c, j) {
      var b = m.constraints[c], lhs = rows[c];
      if (!lhs) {                     // no variable in it: 0 must sit within its bounds
        if ((b.equal != null && +b.equal !== 0) || (b.min != null && +b.min > 0) || (b.max != null && +b.max < 0)) bad = true;
        return;
      }
      var t = lhs.join("");
      if (b.equal != null) L.push(" c" + j + "e:" + t + " = " + num(b.equal));
      else {
        if (b.min != null) L.push(" c" + j + "l:" + t + " >= " + num(b.min));
        if (b.max != null) L.push(" c" + j + "u:" + t + " <= " + num(b.max));
      }
    });
    var ints = names.map(function (v, i) { return m.ints && m.ints[v] ? "x" + i : null; }).filter(Boolean);
    if (ints.length) { L.push("General"); for (var i = 0; i < ints.length; i += 20) L.push(" " + ints.slice(i, i + 20).join(" ")); }
    L.push("End");
    return { text: L.join("\n"), names: names, infeasible: bad };
  }

  var WORKER = [
    "var HM = null;",
    "onmessage = function (e) { var d = e.data;",
    "  if (d.init) { var src = d.src; try { (0, eval)(src + '\\n;self.__HM = Module;'); } catch (x) { postMessage({ init: 1, ok: false, error: 'loader: ' + x }); return; }",
    "    self.__HM({ print: function () {}, printErr: function () {}, instantiateWasm: function (info, done) {",
    "      WebAssembly.instantiate(d.wasm, info).then(function (r) { done(r.instance); }, function (x) { postMessage({ init: 1, ok: false, error: 'wasm: ' + x }); }); return {}; } })",
    "      .then(function (h) { HM = h; postMessage({ init: 1, ok: true }); },",
    "      function (x) { postMessage({ init: 1, ok: false, error: 'wasm: ' + x }); }); return; }",
    "  var out = { id: d.id };",
    "  try { var r = HM.solve(d.text, d.opt); out.status = r.Status; out.obj = r.ObjectiveValue; var c = r.Columns || {}, x = new Array(d.n);",
    "    for (var i = 0; i < d.n; i++) { var col = c['x' + i]; x[i] = col ? col.Primal : 0; } out.x = x; }",
    "  catch (x) { out.status = 'error'; out.error = String(x && x.message || x); }",
    "  postMessage(out); };"
  ].join("\n");
  var OPT = { mip_rel_gap: 0, mip_abs_gap: 1e-9, output_flag: false };

  function pump() {
    while (idle.length && queue.length) { var w = idle.shift(), q = queue.shift(); w.postMessage(q); }
  }
  function onMsg(w) {
    return function (e) {
      var d = e.data;
      if (d.init) return;
      var p = wait[d.id]; delete wait[d.id];
      idle.push(w); pump();
      if (p) p(d);
    };
  }

  function start(src, wasmB64, n) {
    if (started) return started;
    started = new Promise(function (res) {
      try {
        if (typeof Worker === "undefined" || typeof Blob === "undefined") throw new Error("no Web Workers here");
        var bin = atob(wasmB64), u8 = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        var url = URL.createObjectURL(new Blob([WORKER], { type: "text/javascript" })), k = Math.max(1, n || 1), ok = 0, done = 0;
        for (var j = 0; j < k; j++) (function () {
          var w = new Worker(url);
          w.onmessage = function (e) {
            var d = e.data;
            if (!d.init) return;
            done++;
            if (d.ok) { ok++; w.onmessage = onMsg(w); W.push(w); idle.push(w); }
            else { state.error = d.error || "worker failed"; w.terminate(); }
            if (done === k) { state.ok = ok > 0; state.workers = ok; res(state.ok); }
          };
          w.onerror = function (e) { if (done < k) { done++; state.error = "worker: " + (e.message || "error"); if (done === k) { state.ok = ok > 0; state.workers = ok; res(state.ok); } } };
          w.postMessage({ init: 1, src: src, wasm: u8.slice().buffer });
        })();
      } catch (x) { state.error = String(x && x.message || x); res(false); }
    });
    return started;
  }

  var solver = {
    async: true, batch: true,
    Solve: function (m) {
      var lp = lpText(m);
      if (lp.infeasible) return Promise.resolve({ feasible: false, result: 0 });
      return new Promise(function (res) {
        var id = ++seq;
        wait[id] = function (d) {
          if (d.status !== "Optimal") return res({ feasible: false, result: 0, status: d.status, error: d.error });
          var out = { feasible: true, result: d.obj };
          lp.names.forEach(function (v, i) { var x = d.x[i]; if (x) out[v] = Math.abs(x - Math.round(x)) < 1e-6 ? Math.round(x) : x; });
          res(out);
        };
        queue.push({ id: id, text: lp.text, n: lp.names.length, opt: OPT });
        pump();
      });
    }
  };

  // DKLP.load(): the bundle (vendor/highs_bundle.js, about 5.5 MB) added to the page, then the workers; resolves true when ready
  function load() {
    if (loading) return loading;
    return loading = new Promise(function (res) {
      if (root.HIGHS_JS && root.HIGHS_WASM) return res();
      var s = document.createElement("script"); s.src = "vendor/highs_bundle.js";
      s.onload = function () { res(); }; s.onerror = function () { state.error = "vendor/highs_bundle.js didn't load"; res(); };
      document.head.appendChild(s);
    }).then(function () {
      if (!root.HIGHS_JS || !root.HIGHS_WASM) { started = Promise.resolve(false); return false; }
      var n = Math.max(1, (navigator.hardwareConcurrency || 2) - 1);
      return start(root.HIGHS_JS, root.HIGHS_WASM, n);
    });
  }

  root.DKLP = { load: load, ready: function () { return loading || Promise.resolve(false); }, solver: solver, state: state, lpText: lpText };
})(typeof self !== "undefined" ? self : this);
