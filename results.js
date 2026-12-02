/* The shared Results tab renderer (schema: results_schema.md; style: results.css). A sport fills one JSON file;
   BRResults.load(url, el) or BRResults.render(data, el) draws: decisions due (pinned), money, finishes, the tracker and a
   folded research section, behind a sticky section bar. Generic: every optional field may be absent. */
(function () {
  "use strict";
  var DAY = 864e5;

  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k];
      else if (k === "html") e.innerHTML = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function num(v) { return typeof v === "number" && isFinite(v); }
  function pct(v, d) { return num(v) ? (100 * v).toFixed(d == null ? 1 : d) + "%" : "–"; }
  function money(v) { return num(v) ? (v < 0 ? "−$" : "$") + Math.abs(Math.round(v)).toLocaleString() : "–"; }
  function signed(v) { return num(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + "$" + Math.abs(Math.round(v)).toLocaleString() : "–"; }
  function spct(v) { return num(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(100 * v).toFixed(1) + "%" : "–"; }
  function tone(v) { return num(v) ? (v > 0 ? "brr-pos" : v < 0 ? "brr-negv" : "") : ""; }
  function daysTo(d) { return d ? Math.round((Date.parse(d + "T12:00:00Z") - Date.now()) / DAY) : null; }
  function isDue(a) { var n = daysTo(a.review_date); return a.status === "AWAITING OPERATOR" || (n != null && n <= 2 && a.status !== "CLOSED"); }

  var CHIP = { "AWAITING OPERATOR": "await", "ADOPTED-monitoring": "adopted", "FORWARD TEST": "test", "SHADOW": "shadow", "PARKED": "parked", "CLOSED": "closed" };

  function card(id, title, note) {
    var c = h("section", { class: "brr-card", id: "brr-" + id }, [h("h2", { text: title })]);
    if (note) c.appendChild(h("p", { class: "brr-note", text: note }));
    return c;
  }
  function tile(label, value, sub, cls) {
    return h("div", { class: "brr-tile" }, [h("div", { class: "l", text: label }), h("div", { class: "v " + (cls || ""), text: value }),
      sub ? h("div", { class: "s", text: sub }) : null]);
  }
  function table(cols, rows, numeric) {
    var t = h("table", {}, [h("thead", {}, [h("tr", {}, cols.map(function (c, i) { return h("th", { class: numeric && numeric[i] ? "num" : "", text: c }); }))])]);
    var b = h("tbody");
    rows.forEach(function (r) {
      b.appendChild(h("tr", {}, r.map(function (v, i) {
        var td = h("td", { class: numeric && numeric[i] ? "num" : "" });
        if (v && v.nodeType) td.appendChild(v); else td.textContent = v == null ? "–" : String(v);
        return td;
      })));
    });
    t.appendChild(b);
    return h("div", { class: "brr-scroll" }, [t]);
  }
  function range(a) {
    if (!num(a.lo) || !num(a.hi)) return "";
    return a.range_kind === "SE" ? " (± " + ((a.hi - a.lo) / 2).toPrecision(2) + ")" : " (" + (a.range_kind || "range") + ": " + a.lo + " to " + a.hi + ")";
  }

  function arm(a) {
    var due = isDue(a), n = daysTo(a.review_date);
    var chips = h("div", { class: "brr-chips" }, [h("span", { class: "brr-chip " + (CHIP[a.status] || ""), text: a.chip || a.status })]);
    if (num(a.nights) && num(a.of)) chips.appendChild(h("span", { class: "brr-chip", text: "night " + a.nights + " of " + a.of }));
    if (a.tag) chips.appendChild(h("span", { class: "brr-chip", text: a.tag }));
    if (a.review_date && a.status !== "CLOSED") chips.appendChild(h("span", { class: "brr-chip" + (n != null && n <= 2 ? " due" : ""),
      text: (n != null && n < 0 ? "was due " : n === 0 ? "due today " : "review ") + a.review_date }));
    var x = h("div", { class: "x" });
    [["Rule", a.stop_rule || a.rule], ["Since", a.since], ["Source", a.source]].forEach(function (p) {
      if (p[1]) x.appendChild(h("div", {}, [h("b", { text: p[0] + ": " }), String(p[1])]));
    });
    return h("details", { class: "brr-arm" + (due ? " due" : "") }, [
      h("summary", {}, [h("div", { class: "t", text: a.title }), chips, a.read ? h("div", { class: "r", text: a.read + range(a) }) : null]), x]);
  }

  function lineChart(series) {
    var pts = series.filter(function (p) { return num(p.net_cum); });
    if (pts.length < 2) return null;
    var W = 640, H = 150, pad = 30, ys = pts.map(function (p) { return p.net_cum; });
    var lo = Math.min(0, Math.min.apply(null, ys)), hi = Math.max(0, Math.max.apply(null, ys)), span = hi - lo || 1;
    var x = function (i) { return pad + (W - pad - 6) * i / (pts.length - 1); }, y = function (v) { return 8 + (H - 26) * (1 - (v - lo) / span); };
    var d = pts.map(function (p, i) { return (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p.net_cum).toFixed(1); }).join(" ");
    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Running net">' +
      '<line x1="' + pad + '" x2="' + (W - 6) + '" y1="' + y(0) + '" y2="' + y(0) + '" stroke="#383d4a" stroke-dasharray="3 3"/>' +
      '<path d="' + d + '" fill="none" stroke="#3987e5" stroke-width="2"/>' +
      '<text x="0" y="' + (y(hi) + 4) + '">' + signed(hi) + '</text><text x="0" y="' + (y(lo) + 4) + '">' + signed(lo) + "</text>" +
      '<text x="' + pad + '" y="' + (H - 4) + '">' + pts[0].date.slice(5) + '</text><text x="' + (W - 40) + '" y="' + (H - 4) + '">' + pts[pts.length - 1].date.slice(5) + "</text></svg>";
    return h("div", { html: svg });
  }

  function moneyGroups(title, gs) {
    if (!gs || !gs.length) return [];
    var anyLuck = gs.some(function (g) { return num(g.roi_luck_removed); });
    var cols = ["", "Entries", "Fees", "Net", "ROI"].concat(anyLuck ? ["Luck removed"] : []);
    var rows = gs.map(function (g) {
      var r = [g.label, num(g.entries) ? g.entries.toLocaleString() : "–", money(g.fees), h("span", { class: tone(g.net), text: signed(g.net) }), spct(g.roi)];
      if (anyLuck) r.push(num(g.roi_luck_removed) ? spct(g.roi_luck_removed) + (num(g.lo) && num(g.hi) ? " (" + spct(g.lo) + " to " + spct(g.hi) + ")" : "") : "–");
      return r;
    });
    return [h("h3", { text: title }), table(cols, rows, [0, 1, 1, 1, 1, 1])];
  }
  function finishGroups(title, gs) {
    if (!gs || !gs.length) return [];
    var est = gs.some(function (g) { return g.estimated; });
    var rows = gs.map(function (g) { return [g.label, num(g.teams) ? g.teams.toLocaleString() : "–", pct(g.top1, 2), pct(g.top10), num(g.cash) ? pct(g.cash) : "–"]; });
    return [h("h3", { text: title + (est ? " (estimated)" : "") }), table(["", "Teams", "Top 1%", "Top 10%", "Cash"], rows, [0, 1, 1, 1, 1])];
  }

  function render(D, root) {
    root.innerHTML = "";
    root.classList.add("brr");
    var meta = D.meta || {}, tr = D.tracker || {}, arms = (tr.arms || []), due = (D.decisions || []).slice();
    arms.forEach(function (a) { if (isDue(a) && !due.some(function (d) { return d.id && d.id === a.id; })) due.push(a); });
    var bar = h("nav", { class: "brr-bar", "aria-label": "Sections" });
    root.appendChild(bar);
    root.appendChild(h("div", { class: "brr-meta", text: [meta.title, meta.through ? "through " + meta.through : null, num(meta.nights) ? meta.nights + " nights" : null,
      meta.generated ? "built " + String(meta.generated).replace("T", " ").slice(0, 16) : null].filter(Boolean).join(" · ") }));
    if (meta.note) root.appendChild(h("p", { class: "brr-note", text: meta.note }));
    var sections = [];
    // 0 decisions due
    var c0 = card("decisions", "Decisions due", due.length ? null : "Nothing waiting on you.");
    due.forEach(function (a) { c0.appendChild(arm(a)); });
    sections.push(["decisions", "Due" + (due.length ? " (" + due.length + ")" : ""), c0, due.length > 0]);
    // 1 money
    var M = D.money;
    if (M && M.totals) {
      var t = M.totals, c1 = card("money", "Money");
      c1.appendChild(h("div", { class: "brr-tiles" }, [
        tile("Net", signed(t.net), num(t.fees) ? "on " + money(t.fees) + " in fees" : null, tone(t.net)),
        tile("ROI", spct(t.roi), num(t.roi_luck_removed) ? "luck removed " + spct(t.roi_luck_removed) : null, tone(t.roi)),
        tile("Entries", num(t.entries) ? t.entries.toLocaleString() : "–", num(t.won) ? money(t.won) + " won" : null)]));
      var ch = M.series ? lineChart(M.series) : null;
      if (ch) { c1.appendChild(h("h3", { text: "Running net" })); c1.appendChild(ch); }
      [["By platform", M.by_platform], ["By contest", M.by_type], ["By entry fee", M.by_fee], ["By pod", M.by_pod], ["By draft window", M.by_window], ["By week", M.by_week]]
        .forEach(function (g) { moneyGroups(g[0], g[1]).forEach(function (e) { c1.appendChild(e); }); });
      sections.push(["money", "Money", c1]);
    }
    // 2 finishes
    var F = D.finishes;
    if (F && F.season) {
      var s = F.season, c2 = card("finishes", "Finishes", "Your rates against what an average entry gets (top 1%, top 10%, the cash line).");
      c2.appendChild(h("div", { class: "brr-tiles" }, [
        tile("Top 1%", pct(s.top1, 2), "field " + pct(s.exp_top1 != null ? s.exp_top1 : 0.01, 0), tone(s.top1 - (s.exp_top1 || 0.01))),
        tile("Top 10%", pct(s.top10), "field " + pct(s.exp_top10 != null ? s.exp_top10 : 0.1, 0), tone(s.top10 - (s.exp_top10 || 0.1))),
        tile("Cashed", num(s.cash) ? pct(s.cash) : "–", num(s.exp_cash) ? "field " + pct(s.exp_cash) : null, num(s.cash) && num(s.exp_cash) ? tone(s.cash - s.exp_cash) : "")]));
      [["By platform", F.by_platform], ["By pod", F.by_pod], ["By seat", F.by_seat], ["By draft window", F.by_window]]
        .forEach(function (g) { finishGroups(g[0], g[1]).forEach(function (e) { c2.appendChild(e); }); });
      if (F.nights && F.nights.length) {
        var nf = h("details", { class: "brr-fold" }, [h("summary", { text: "Night by night (" + F.nights.length + ")" })]);
        nf.appendChild(table(["Night", "Teams", "Top 1%", "Top 10%", "Cash", "Field cash"].concat(F.nights.some(function (n) { return n.pod; }) ? ["Pod"] : []),
          F.nights.slice().reverse().map(function (n) {
            var r = [n.date + (n.platform && n.platform !== "UD" ? " " + n.platform : ""), n.teams, pct(n.top1, 1), pct(n.top10, 0), pct(n.cash, 0), pct(n.exp_cash, 0)];
            if (n.pod) r.push(n.pod); return r;
          }), [0, 1, 1, 1, 1, 1, 1]));
        c2.appendChild(nf);
      }
      sections.push(["finishes", "Finishes", c2]);
    }
    // 3 tracker
    if (arms.length || (tr.shadows || []).length) {
      var c3 = card("tracker", "Tracker", "Everything adopted, under test or parked. Tap a row for its rule and source.");
      var order = ["AWAITING OPERATOR", "ADOPTED-monitoring", "FORWARD TEST", "SHADOW", "PARKED"];
      arms.filter(function (a) { return a.status !== "CLOSED"; }).sort(function (a, b) { return order.indexOf(a.status) - order.indexOf(b.status); })
        .forEach(function (a) { c3.appendChild(arm(a)); });
      if ((tr.shadows || []).length) {
        c3.appendChild(h("h3", { text: "Graded beside (shadows)" }));
        tr.shadows.forEach(function (a) { c3.appendChild(arm(Object.assign({ status: "SHADOW" }, a))); });
      }
      var closed = arms.filter(function (a) { return a.status === "CLOSED"; });
      if (closed.length) {
        var cf = h("details", { class: "brr-fold" }, [h("summary", { text: "Closed (" + closed.length + ")" })]);
        closed.forEach(function (a) { cf.appendChild(arm(a)); });
        c3.appendChild(cf);
      }
      sections.push(["tracker", "Tracker", c3]);
    }
    // 4 research
    if ((D.research || []).length) {
      var c4 = card("research", "Research detail");
      D.research.forEach(function (r) {
        var f = h("details", { class: "brr-fold" }, [h("summary", { text: r.title })]);
        if (r.note) f.appendChild(h("p", { class: "brr-note", text: r.note }));
        if (r.columns && r.rows) f.appendChild(table(r.columns, r.rows));
        if (r.link) f.appendChild(h("p", { class: "brr-note" }, [h("a", { href: r.link.href, text: r.link.text })]));
        c4.appendChild(f);
      });
      sections.push(["research", "Research", c4]);
    }
    sections.forEach(function (s) {
      bar.appendChild(h("a", { href: "#brr-" + s[0], class: s[3] ? "due" : "", text: s[1] }));
      root.appendChild(s[2]);
    });
  }

  function load(url, root) {
    root.classList.add("brr");
    root.innerHTML = '<div class="brr-empty">Loading…</div>';
    return fetch(url + (url.indexOf("?") < 0 ? "?" : "&") + "t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { render(d, root); return d; })
      .catch(function (e) { root.innerHTML = '<div class="brr-empty">Couldn’t load the results (' + e.message + ").</div>"; });
  }

  window.BRResults = { render: render, load: load, isDue: isDue };
})();
