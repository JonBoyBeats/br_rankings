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

  // plain English (2026-12-09): a card's or row's summary is its plain name, the night strip and What / Status / Do. Colours:
  // amber (decide) = a decision waiting on the owner, with a visible tag; red = getting worse; the status text stays plain.
  function plainHead(c) {
    return h("summary", {}, [h("div", { class: "t", text: c.label || c.title }),
      c.tone === "due" ? h("div", { class: "brr-chips" }, [h("span", { class: "brr-chip decide", text: "Decision due" })]) : null,
      strip(c.marks),
      c.what ? h("div", { class: "r brr-what" }, [h("b", { text: "What: " }), c.what]) : null,
      (c.plain_status || c.status) ? h("div", { class: "brr-status" + (c.tone === "worse" ? " worse" : "") }, [h("b", { text: "Status: " }), c.plain_status || c.status]) : null,
      c.do ? h("div", { class: "brr-do" + (c.tone === "due" ? " decide" : "") }, [h("b", { text: "Do: " }), c.do]) : null,
      h("div", { class: "brr-more", text: "Details ▸" })]);
  }
  function plainCls(c) { return c.tone === "due" ? " decide" : c.tone === "worse" ? " worse" : ""; }
  function isPlain(c) { return !!(c && (c.what || c.do)); }       // a tracker row's own "status" is its lifecycle, not a plain line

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
    if (isPlain(a)) {          // the row's chips, code name and read move behind the tap
      [kv("Name", a.label && a.label !== a.title ? a.title : null), kv("Read", a.read ? a.read + range(a) : null)].forEach(function (e) { if (e) x.insertBefore(e, x.firstChild); });
      x.insertBefore(chips, x.firstChild);
      return h("details", { class: "brr-arm" + plainCls(a) }, [plainHead(a), x]);
    }
    return h("details", { class: "brr-arm" + (due ? " due" : "") }, [
      h("summary", {}, [h("div", { class: "t", text: a.title }), chips, a.read ? h("div", { class: "r", text: a.read + range(a) }) : null]), x]);
  }

  // The card sections (CBB, 2026-12-03; results_schema.md "sections"): one card per tracked item, a stage for tests, a
  // trend sentence, one mark per night, details behind a tap. Scoreboards share the look without a stage.
  var STAGE = { "BACKTEST": "test", "FORWARD TEST": "test", "ADOPTED": "adopted" };
  function strip(marks) {
    if (!marks || !marks.length) return null;
    var s = h("div", { class: "brr-strip", "aria-label": "One mark per night" }), era = null;
    marks.forEach(function (m) {
      if (era && m.era !== era) s.appendChild(h("span", { class: "sep", title: m.era + " from " + m.date }));
      era = m.era;
      s.appendChild(h("span", { class: "m " + (m.m === "+" ? "up" : m.m === "-" ? "dn" : "eq"), title: m.date + (m.era ? " · " + m.era : "") + (m.draw ? " · " + m.draw : ""), text: m.mark || "·" }));
    });
    return s;
  }
  function kv(label, value) { return value ? h("div", {}, [h("b", { text: label + ": " }), String(value)]) : null; }
  function itemCard(c) {
    var chips = h("div", { class: "brr-chips" });
    if (c.stage) chips.appendChild(h("span", { class: "brr-chip " + (STAGE[c.stage] || ""), text: c.stage === "ADOPTED" ? "ADOPTED · monitoring" : c.stage }));
    if (c.tag) chips.appendChild(h("span", { class: "brr-chip", text: c.tag }));
    if (c.forward && c.forward.of) chips.appendChild(h("span", { class: "brr-chip" + (c.forward.k >= c.forward.of && !c.closed ? " due" : ""), text: "forward " + c.forward.k + " of " + c.forward.of }));
    var trendCls = "brr-trend" + (/^DECISION DUE/.test(c.trend || "") ? " due" : /worse/.test(c.trend || "") ? " worse" : "");
    var plain = isPlain(c), head, x = h("div", { class: "x" });
    if (plain) {
      // plain English (2026-12-09): the summary is the plain name, the night strip and three lines; the shorthand (chips,
      // trend, read, prior-period line, the code name) moves behind the tap with the rest of the details
      head = plainHead(c);
      if (chips.childNodes.length) x.appendChild(chips);
      [c.label && c.label !== c.title ? kv("Name", c.title) : null, kv("Trend", c.trend), kv("Read", c.read),
       c.era_line ? kv("Before", c.era_line) : null].forEach(function (e) { if (e) x.appendChild(e); });
    } else {
      head = h("summary", {}, [h("div", { class: "t", text: c.title }), chips.childNodes.length ? chips : null,
        h("div", { class: trendCls, text: c.trend }),
        strip(c.marks), c.read ? h("div", { class: "r", text: c.read }) : null,
        c.era_line ? h("div", { class: "r brr-prior", text: c.era_line }) : null]);
    }
    [["Also", c.sub],
     ["Backtest", c.kind === "test" ? (c.backtest ? "n " + c.backtest.n + ": " + c.backtest.result + " (" + c.backtest.ref + ")" : "none: forward test only") : null],
     ["Forward", c.forward ? c.forward.k + " of " + (c.forward.of || "–") + " nights, ahead " + c.forward.ahead : null],
     ["Decision", c.decision ? (c.decision.date ? c.decision.date + " · " : "") + (c.decision.at ? "at " + c.decision.at + " nights · " : "") + c.decision.action : null],
     ["Since", c.since], ["Marks", c.mark_rule]].forEach(function (p) { var e = kv(p[0], p[1]); if (e) x.appendChild(e); });
    if (c.table && c.table.columns) {
      x.appendChild(table(c.table.columns, c.table.rows, c.table.columns.map(function (_, i) { return i > 0; })));
      if (c.table.note) x.appendChild(h("div", { class: "brr-note", text: c.table.note }));
    }
    (c.details || []).forEach(function (d) { var e = kv(d[0], d[1]); if (e) x.appendChild(e); });
    return h("details", { class: "brr-arm brr-item" + (plain ? plainCls(c) : /^DECISION DUE/.test(c.trend || "") ? " due" : ""), id: "card-" + c.id }, [head, x]);
  }
  function sectionCard(s, eras) {
    var c = card(s.id, s.title);
    var open = (s.tests || []).length;
    c.appendChild(h("h3", { text: "Open tests (" + open + " of 3)" }));
    if (!open) c.appendChild(h("div", { class: "brr-empty", text: "No open test." }));
    (s.tests || []).forEach(function (t) { c.appendChild(itemCard(t)); });
    c.appendChild(h("h3", { text: "Scoreboards" }));
    (s.scoreboards || []).forEach(function (t) { if (!t.hidden) c.appendChild(itemCard(t)); });   // hidden: stored, not drawn (2026-12-08)
    if ((s.to_build || []).length) {
      c.appendChild(h("h3", { text: "To build (not a test)" }));
      s.to_build.forEach(function (t) { c.appendChild(h("div", { class: "brr-empty", text: t })); });
    }
    return c;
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
    sections.push(["decisions", "Due" + (due.length ? " (" + due.length + ")" : ""), c0, due.length > 0 && (due.every(isPlain) ? "decide" : "due")]);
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
    // 2b the card sections (optional): projections, ownership, field simulation
    var CS = D.cards;
    if (CS && (CS.sections || []).length) {
      if (CS.eras && CS.eras.length) {
        var eraNote = h("p", { class: "brr-note brr-eras", text: "Eras: " + CS.eras.map(function (e) {
          return e.name + " " + (e.from || "").slice(5) + (e.to ? "–" + e.to.slice(5) : " on") + " (" + e.what + ")"; }).join(" · ") +
          ". Cards grade within " + CS.current_era + "; ▲ ahead / better, ▼ behind / worse, · tie, one mark per night." });
        var anyPlain = CS.sections.some(function (s) { return (s.tests || []).concat(s.scoreboards || []).some(isPlain); });
        // with plain cards (2026-12-09) the period key goes behind a tap; the summary key is plain
        root.appendChild(anyPlain ? h("details", { class: "brr-fold brr-eras" }, [h("summary", { text: "How to read the cards: one mark per night, green a good night, red a bad one, grey no change. Tap a card for its details." }), eraNote]) : eraNote);
      }
      CS.sections.forEach(function (s) { sections.push([s.id, s.title, sectionCard(s, CS.eras)]); });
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
    if ((D.layout || []).length) sections = laidOut(D, sections);       // optional (CBB): the page's own section order
    sections.forEach(function (s) {
      bar.appendChild(h("a", { href: "#brr-" + s[0], class: s[3] ? (s[3] === "decide" ? "decide" : "due") : "", text: s[1] }));
      root.appendChild(s[2]);
    });
  }

  // The layout (optional; CBB, 2026-12-04): season P&L, then by contest class, then nightly, then the rest. Season merges
  // the money and finishes tiles; classes and nightly draw money.classes / money.nights.
  function rate(v, e) { return pct(v, 1) + (num(e) ? " (" + pct(e, 1) + ")" : ""); }
  function laidOut(D, built) {
    var M = D.money || {}, F = D.finishes || {}, t = M.totals || {}, s = F.season || {}, by = {}, out = [];
    built.forEach(function (b) { (by[b[0]] = by[b[0]] || []).push(b); });
    var c = card("season", "Season P&L", "Every contest we entered, all nights. Rates in brackets are what an average entry gets.");
    c.appendChild(h("div", { class: "brr-tiles" }, [
      tile("Net", signed(t.net), num(t.fees) ? "on " + money(t.fees) + " in fees, " + money(t.won) + " won" : null, tone(t.net)),
      tile("ROI", spct(t.roi), num(t.entries) ? t.entries.toLocaleString() + " entries" : null, tone(t.roi)),
      tile("Top 1%", pct(s.top1, 2), "average entry " + pct(s.exp_top1, 1), tone(s.top1 - s.exp_top1)),
      tile("Cashed", pct(s.cash), "average entry " + pct(s.exp_cash), tone(s.cash - s.exp_cash))]));
    var ch = M.series ? lineChart(M.series) : null;
    if (ch) { c.appendChild(h("h3", { text: "Running net" })); c.appendChild(ch); }
    var more = h("details", { class: "brr-fold" }, [h("summary", { text: "Other splits: entry fee, entries per contest, week" })]);
    [["By entry fee", M.by_fee], ["By our entries in a contest", M.by_entries], ["By week (starting Monday)", M.by_week]]
      .forEach(function (g) { moneyGroups(g[0], g[1]).forEach(function (e) { more.appendChild(e); }); });
    if (M.hand && M.hand.lineups) more.appendChild(h("p", { class: "brr-note", text: "Hand builds (inside the totals): " + M.hand.lineups +
      " lineups, " + money(M.hand.fees) + " fees, " + signed(M.hand.net) + " net." }));
    c.appendChild(more);
    var own = { season: ["season", "Season", c] };
    var cl = card("classes", "By contest class", "Mains, flagship and other: the same contests as the season, split. Rates in brackets: an average entry.");
    cl.appendChild(table(["Class", "Contests", "Entries", "Fees", "Won", "Net", "ROI", "Top 1%", "Top 10%", "Cashed"], (M.classes || []).map(function (g) {
      return [g.label, g.contests, num(g.entries) ? g.entries.toLocaleString() : "–", money(g.fees), money(g.won), h("span", { class: tone(g.net), text: signed(g.net) }),
        spct(g.roi), rate(g.top1, g.exp_top1), rate(g.top10, g.exp_top10), rate(g.cash, g.exp_cash)]; }), [0, 1, 1, 1, 1, 1, 1, 1, 1, 1]));
    (M.classes || []).forEach(function (g) { cl.appendChild(h("div", { class: "brr-note", text: g.label + ": " + (g.what || "") + (g.note && (g.what || "").indexOf("paused") < 0 ? "; " + g.note : "") + "." })); });
    own.classes = ["classes", "By class", cl];
    var nt = card("nightly", "Night by night", "One row per night, newest first; every slate that date together. Cashed in brackets: an average entry. Check: the night's contest mix against the selection rules (checked from 12-02).");
    nt.appendChild(table(["Night", "Contests", "Entries", "Fees", "Won", "Net", "Running net", "Top 1%", "Top 10%", "Cashed", "Check"],
      (M.nights || []).slice().reverse().map(function (n) {
        return [n.date, n.contests, n.entries, money(n.fees), money(n.won), h("span", { class: tone(n.net), text: signed(n.net) }), signed(n.net_cum),
          pct(n.top1, 1), pct(n.top10, 0), rate(n.cash, n.exp_cash), n.check || "–"]; }), [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0]));
    own.nightly = ["nightly", "Nightly", nt];
    var cardIds = ((D.cards || {}).sections || []).map(function (x) { return x.id; });
    D.layout.forEach(function (k) {
      if (k === "cards") cardIds.forEach(function (id) { (by[id] || []).forEach(function (b) { out.push(b); }); });
      else if (own[k]) out.push(own[k]);
      else (by[k] || []).forEach(function (b) { out.push(b); });
    });
    return out;
  }

  function load(url, root) {
    root.classList.add("brr");
    root.innerHTML = '<div class="brr-empty">Loading…</div>';
    return fetch(url + (url.indexOf("?") < 0 ? "?" : "&") + "t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { render(d, root); return d; })
      .catch(function (e) { root.innerHTML = '<div class="brr-empty">Couldn’t load the results (' + e.message + ").</div>"; });
  }

  // The contest P&L alone (2026-12-17, Jon via the hub: the CBB Results tab under the tracked lines): our actual contest
  // money from results.json "money" only (the ticket rule already applied there, as in 7b), no shadow or test arms.
  function cents(v) { return num(v) ? (v < 0 ? "−$" : "$") + Math.abs(v).toFixed(2) : "–"; }
  function scents(v) { return num(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + "$" + Math.abs(v).toFixed(2) : "–"; }
  function pnl(D, root, T) {
    root.innerHTML = "";
    root.classList.add("brr");
    var M = D.money || {}, t = M.totals, N = M.nights || [];
    var c = card("pnl", "Contest results (P&L)", "Our entered lineups only: cash won minus entry fees. Won qualifier tickets count $0 back; " +
      "ticket-paid entries count $0 fee. Same money as 7b above.");
    if (!t) { c.appendChild(h("div", { class: "brr-empty", text: "No contest results yet." })); root.appendChild(c); return; }
    // "Last 7 slates": 7b's own window (tracked.json 7b rows: one per slate, a night can hold two), so the tile is 7b's
    // number; without tracked.json, the last 7 nights
    var b7 = T && (T.sections || []).reduce(function (a, s) { return a.concat(s.lines || []); }, []).filter(function (l) { return l.id === "7b"; })[0];
    var w7 = b7 && (b7.rows || []).length ? b7.rows.map(function (r) { return r[0]; }) : null;
    var L = w7 ? N.filter(function (n) { return w7.indexOf(n.date) >= 0; }) : N.slice(-7), sum = function (k) { return L.reduce(function (a, n) { return a + (n[k] || 0); }, 0); };
    var lf = sum("fees"), ln = sum("net");
    c.appendChild(h("div", { class: "brr-tiles" }, [
      tile("Season net", scents(t.net), "on " + cents(t.fees) + " in fees · ROI " + spct(t.roi), tone(t.net)),
      tile(w7 ? "Last 7 slates" : "Last 7 nights", L.length ? scents(ln) : "–", L.length ? "on " + cents(lf) + " · " + L[0].date.slice(5) + " to " + L[L.length - 1].date.slice(5) : null, tone(ln)),
      tile("Entries", num(t.entries) ? t.entries.toLocaleString() : "–", cents(t.won) + " won")]));
    var ch = M.series ? lineChart(M.series) : null;
    if (ch) { c.appendChild(h("h3", { text: "Running net" })); c.appendChild(ch); }
    if ((M.by_type || []).length) {
      c.appendChild(h("h3", { text: "By contest type (season)" }));
      c.appendChild(table(["", "Net", "ROI", "Fees", "Won", "Entries"], M.by_type.map(function (g) {
        return [g.label, h("span", { class: tone(g.net), text: scents(g.net) }), spct(g.roi), cents(g.fees), cents(g.won), num(g.entries) ? g.entries.toLocaleString() : "–"];
      }), [0, 1, 1, 1, 1, 1]));
    }
    if (N.length) {
      var nf = h("details", { class: "brr-fold" }, [h("summary", { text: "By night (" + N.length + ")" })]);
      nf.appendChild(table(["Night", "Net", "Running", "Fees", "Won", "Entries", "Contests"], N.slice().reverse().map(function (n) {
        return [n.date.slice(5), h("span", { class: tone(n.net), text: scents(n.net) }), scents(n.net_cum), cents(n.fees), cents(n.won), n.entries, n.contests];
      }), [0, 1, 1, 1, 1, 1, 1]));
      c.appendChild(nf);
    }
    root.appendChild(c);
  }
  function loadPnl(url, root, trackedUrl) {
    var get = function (u) { return fetch(u + (u.indexOf("?") < 0 ? "?" : "&") + "t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }); };
    return Promise.all([get(url), trackedUrl ? get(trackedUrl).catch(function () { return null; }) : null])
      .then(function (x) { pnl(x[0], root, x[1]); return x[0]; })
      .catch(function (e) { root.innerHTML = '<div class="brr-empty">Couldn’t load the contest results (' + e.message + ").</div>"; });
  }

  window.BRResults = { render: render, load: load, isDue: isDue, pnl: pnl, loadPnl: loadPnl };
})();
