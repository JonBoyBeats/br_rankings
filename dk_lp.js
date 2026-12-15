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
  var W = [], idle = [], queue = [], jobs = {}, seq = 0, fellBack = false, started = null, loading = null, state = { ok: false, error: "" , workers: 0 };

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
    while (idle.length && queue.length) { var w = idle.shift(), j = queue.shift(); w._job = j; w.postMessage(j.msg); }
  }
  function onMsg(w) {
    return function (e) {
      var d = e.data;
      if (d.init || w._dead) return;
      if (d.status === "error") return fail(w, d.error || "solve error");      // an abort inside HiGHS: the worker is spent
      var j = jobs[d.id]; delete jobs[d.id]; w._job = null;
      idle.push(w); pump();
      if (j) j.done(d);
    };
  }
  /* A worker that dies after it started (2026-12-15, the hub: a wasm abort or out of memory on a phone would leave its
     request waiting and the build hung with no word): it is stopped, the request it held goes back on the queue for the
     others; with none left, everything waiting is solved here by lp_solver, every later solve too, and DKLP.onfail(why)
     puts a line on the page. The same answers either way (the exact optimum), so the build carries on unchanged. */
  function fail(w, why) {
    if (w._dead) return;
    w._dead = true; try { w.terminate(); } catch (x) {}
    W = W.filter(function (x) { return x !== w; }); idle = idle.filter(function (x) { return x !== w; });
    state.workers = W.length;
    var j = w._job; w._job = null;
    if (j) queue.unshift(j);
    if (W.length) return pump();
    fellBack = true; state.ok = false;
    state.error = "the solver workers stopped (" + why + "): lp_solver from here";
    var q = queue.splice(0);
    q.forEach(function (x) { delete jobs[x.msg.id]; x.local(); });
    if (typeof root.DKLP.onfail === "function") try { root.DKLP.onfail(state.error); } catch (x) {}
  }
  function lpSolve(m) { return root.solver.Solve(m); }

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
            if (d.ok) { ok++; w.onmessage = onMsg(w); w.onerror = function (ev) { fail(w, "worker: " + (ev && ev.message || "error")); }; W.push(w); idle.push(w); }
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
      if (fellBack) return Promise.resolve(lpSolve(m));
      var lp = lpText(m), snap = JSON.parse(JSON.stringify(m));      // the model as it is now: lp_solver's, should the workers stop
      if (lp.infeasible) return Promise.resolve({ feasible: false, result: 0 });
      return new Promise(function (res) {
        var id = ++seq, job = {
          msg: { id: id, text: lp.text, n: lp.names.length, opt: OPT },
          local: function () { res(lpSolve(snap)); },
          done: function (d) {
            if (d.status !== "Optimal") return res({ feasible: false, result: 0, status: d.status });
            var out = { feasible: true, result: d.obj };
            lp.names.forEach(function (v, i) { var x = d.x[i]; if (x) out[v] = Math.abs(x - Math.round(x)) < 1e-6 ? Math.round(x) : x; });
            res(out);
          } };
        jobs[id] = job; queue.push(job);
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

  root.DKLP = { load: load, ready: function () { return loading || Promise.resolve(false); }, solver: solver, state: state, lpText: lpText, onfail: null,
                _kill: function (i) { var w = W[i]; if (w) fail(w, "stopped by a test"); } };      // tests: a worker dying mid-request
})(typeof self !== "undefined" ? self : this);
