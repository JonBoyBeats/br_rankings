/* The CBB Results tab's tracked lines (2026-12-17, the CBB freeze): BRTracked.load(url, el) draws analysis/cbb/dk/tracked.json
   (scripts/dk_tracked.py, nightly). In process order, one row per line: number, name, value and a plain verdict; the
   details behind a tap: the method, the window, the baseline, a "Feeds / how" note and the line's table. The funnel
   5a -> 6a -> 7a sits together at the top of sections 5-7. Lines only; the decisions stay with the hub and Jon. */
(function () {
  "use strict";
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k]; else if (k === "class") e.className = attrs[k]; else e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function fmt(v) { return v == null || v === "" ? "–" : String(v); }
  function tone(v) {
    if (!v) return "";
    if (/^Changed/.test(v)) return " due";                    // sections 1-2 (2026-12-21): Clean / Watch / Changed
    if (/^Test it|^Below|^Upstream|^Watch/.test(v)) return " decide";
    if (/^Reading|^Read:/.test(v)) return " shadow";
    return " adopted";
  }
  function table(cols, rows) {
    if (!rows || !rows.length) return null;
    var t = h("table", {}, [h("thead", {}, [h("tr", {}, cols.map(function (c, i) { return h("th", { class: i > 1 ? "num" : "", text: c }); }))])]);
    var b = h("tbody");
    rows.forEach(function (r) {
      b.appendChild(h("tr", {}, r.map(function (v, i) { return h("td", { class: i > 1 ? "num" : "", text: fmt(v) }); })));
    });
    t.appendChild(b);
    return h("div", { class: "brr-scroll" }, [t]);
  }
  function kv(k, v) { return v == null || v === "" ? null : h("div", {}, [h("b", { text: k + ": " }), String(v)]); }

  function lineEl(l) {
    var verdict = l.verdict || (l.note && /^no data/.test(l.note) ? "No data tonight" : null);
    var head = h("summary", {}, [
      h("div", { class: "t" }, [h("span", { class: "tk-id", text: l.id }), " " + l.name]),
      h("div", { class: "brr-chips" }, [
        h("span", { class: "tk-val", text: fmt(l.value) }),
        verdict ? h("span", { class: "brr-chip" + (l.verdict ? tone(l.verdict) : " parked"), text: verdict }) : null])]);
    var x = h("div", { class: "x" }, [
      kv("How", l.method), kv("Window", l.window + (l.nights ? " (" + l.nights + (l.nights === 1 ? " night" : " nights") + ")" : "")),
      kv("Baseline", l.baseline), kv("Feeds / how", l.feeds), kv("Note", l.note), table(l.columns, l.rows)]);
    (l.extra || []).forEach(function (t) {     // 3a's layer ladder and leftover check
      x.appendChild(h("div", { class: "tk-sub", text: t.title }));
      var tb = table(t.columns, t.rows);
      if (tb) x.appendChild(tb);
    });
    return h("details", { class: "brr-arm tk-line", id: "line-" + l.id }, [head, x]);
  }

  function funnelEl(byId, ids) {
    var cells = [];
    ids.forEach(function (id, i) {
      var l = byId[id];
      if (i) cells.push(h("div", { class: "tk-arrow", text: "→" }));
      cells.push(h("a", { class: "brr-tile tk-step", href: "#line-" + id }, [
        h("div", { class: "l", text: id + " " + (id === "5a" ? "Bank" : id === "6a" ? "Cut (kept)" : "Entered") }),
        h("div", { class: "v", text: l && l.value != null ? l.value : "–" }),
        h("div", { class: "s", text: l && l.baseline ? "baseline " + l.baseline : "" })]));
    });
    return h("div", { class: "tk-funnel" }, cells);
  }

  function render(d, root) {
    root.innerHTML = "";
    var w = h("div", { class: "brr" });
    var m = d.meta || {};
    w.appendChild(h("div", { class: "brr-meta", text: "Through " + fmt(m.through) + " · built " + fmt(m.generated) + (m.freeze ? " · " + m.freeze : "") }));
    var byId = {};
    (d.sections || []).forEach(function (s) { s.lines.forEach(function (l) { byId[l.id] = l; }); });
    (d.sections || []).forEach(function (s) {
      var card = h("section", { class: "brr-card tk-sec", id: "sec-" + s.id }, [h("h2", { text: s.id + " · " + s.title })]);
      if (d.funnel && s.lines.some(function (l) { return l.id === d.funnel[0]; })) card.appendChild(funnelEl(byId, d.funnel));
      s.lines.forEach(function (l) { card.appendChild(lineEl(l)); });
      w.appendChild(card);
    });
    root.appendChild(w);
  }

  function load(url, root) {
    return fetch(url, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) { render(d, root); })
      .catch(function (e) { root.innerHTML = '<div class="brr"><div class="brr-empty">Couldn’t load the tracked lines (' + e.message + ").</div></div>"; });
  }
  window.BRTracked = { load: load, render: render };
})();
