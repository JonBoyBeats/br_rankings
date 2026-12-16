/* The minutes-miss review (2026-12-16, the owner via the hub; CBB Results tab), above the ownership- and lock-miss reviews
   (own_review.js / lock_review.js, whose plumbing this copies; both unchanged). One bubble per minutes miss in
   analysis/cbb/dk/misses.csv since 2026-11-20 (the 5 biggest per graded slate), biggest miss first: projected vs played,
   the misses.csv tags, ONE automatic primary cause with the rule that set it, and "knowable at lock" (yes / no / unsure)
   with its evidence. Above the bubbles, the summary: misses and the minutes-error share (sum of |miss| / the total) by
   cause and by knowable. Two views: the baseline (every night since 2026-11-20) and the latest night (the morning view of
   the previous night). Everything shown is computed by scripts/dk_minutes_review.py into analysis/cbb/dk/minutes_review.json
   (its rules in that script's docstring); this file only draws it. Display only: nothing here touches a projection, a
   pick, the sim or the fill.

   Jon adds a comment (up to 280 characters) and / or overrides the cause, and taps Save; the bubble counts as reviewed.
   Saves persist in the sync repo the DK page writes to, exactly as lock_review.js's (the DK page's Sync settings and token
   from this browser's localStorage "dkcbb:sync", never shown, never written anywhere but the Authorization header).
   File: minutes_reviews.json, {kind, about, reviews: [{slate, dk_id, cause, comment, saved_at}]}: cause is the override
   ("" when the automatic cause stands), comment the typed text ("" when none); a later save for the same miss replaces an
   earlier one on the page, and both stay in the file. No minutes number goes in the file. Every write reads the file first
   and merges (a union by slate, player and time); a stale write (409 / 422) reads again, merges and retries; a save made
   without a token (or offline) stays on this device and is sent on the next load. */
(function () {
  "use strict";
  var DATA = "analysis/cbb/dk/minutes_review.json";
  var FILE = "minutes_reviews.json", PEND = "dkcbb:minrev:pending", PREF = "dkcbb:minrev:view", NOTE_MAX = 280, PAGE = 20;
  var SORTS = { miss: "Biggest miss", newest: "Newest night", cause: "Cause" };

  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k]; else if (k === "on") Object.keys(attrs.on).forEach(function (ev) { e.addEventListener(ev, attrs.on[ev]); });
      else e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }

  // the DK page's sync settings (dk.html syncCfg), read only
  function cfg() { var c = null; try { c = JSON.parse(localStorage.getItem("dkcbb:sync") || "null"); } catch (e) {} return c || { repo: "JonBoyBeats/dk-sync", token: "" }; }
  function api(path, opt) {
    var c = cfg(), hd = { Accept: "application/vnd.github+json" };
    if (c.token) hd.Authorization = "Bearer " + c.token;
    return fetch("https://api.github.com/repos/" + c.repo + "/contents/" + path, Object.assign({ cache: "no-store", headers: hd }, opt || {}));
  }
  function b64d(s) { return decodeURIComponent(escape(atob(String(s).replace(/\n/g, "")))); }
  function b64e(s) { return btoa(unescape(encodeURIComponent(s))); }
  async function readFile() {            // {reviews, sha}; reviews [] when the file isn't there yet; null when unreadable
    try {
      var r = await api(FILE);
      if (r.status === 404) return { reviews: [], sha: null };
      if (!r.ok) return null;
      var j = await r.json(), text = j.content ? b64d(j.content) : null;
      if (text == null && j.download_url) { var rr = await fetch(j.download_url + "?t=" + Date.now(), { cache: "no-store" }); text = rr.ok ? await rr.text() : "{}"; }
      var d = JSON.parse(text || "{}");
      return { reviews: Array.isArray(d.reviews) ? d.reviews : [], sha: j.sha };
    } catch (e) { return null; }
  }

  function rkey(r) { return r.slate + "|" + r.dk_id; }
  function ekey(r) { return rkey(r) + "|" + r.saved_at; }
  function merge(a, b) {                 // the union of two review lists (by slate, player and time), oldest first
    var seen = {}, out = [];
    (a || []).concat(b || []).forEach(function (r) { if (r && r.slate && r.dk_id && !seen[ekey(r)]) { seen[ekey(r)] = 1; out.push(r); } });
    return out.sort(function (x, y) { return String(x.saved_at).localeCompare(String(y.saved_at)); });
  }
  function pending() { try { return JSON.parse(localStorage.getItem(PEND) || "[]") || []; } catch (e) { return []; } }
  function setPending(v) { try { localStorage.setItem(PEND, JSON.stringify(v)); } catch (e) {} }
  function pref() { try { return JSON.parse(localStorage.getItem(PREF) || "null") || {}; } catch (e) { return {}; } }
  function savePref() { try { localStorage.setItem(PREF, JSON.stringify({ view: S.view, sort: S.sort })); } catch (e) {} }

  var S = { doc: null, reviews: [], root: null, state: "", chain: Promise.resolve(), draft: {}, view: "all", sort: "miss", done: false, shown: PAGE };

  async function write() {               // send this device's pending saves: read, merge, put; a stale sha reads again
    var p = pending();
    if (!p.length) return true;
    if (!cfg().token) { S.state = "nosync"; paint(); return false; }
    for (var i = 0; i < 4; i++) {
      var cur = await readFile();
      if (!cur) { S.state = "error"; paint(); return false; }
      var all = merge(cur.reviews, p), body = JSON.stringify({ kind: "dk-minutes-reviews", about: "Minutes-miss review comments and cause overrides (CBB Results tab, minutes_review.js)", reviews: all }, null, 1);
      try {
        var r = await api(FILE, { method: "PUT", body: JSON.stringify({ message: "results page: " + FILE, content: b64e(body), sha: cur.sha || undefined }) });
        if (r.status === 409 || r.status === 422) continue;
        if (!r.ok) { S.state = "error " + r.status; paint(); return false; }
      } catch (e) { S.state = "offline"; paint(); return false; }
      S.reviews = merge(S.reviews, all);
      var sent = {}; p.forEach(function (x) { sent[ekey(x)] = 1; });
      setPending(pending().filter(function (x) { return !sent[ekey(x)]; }));
      S.state = "saved"; paint(); return true;
    }
    S.state = "error (busy)"; paint(); return false;
  }
  function flush() { S.chain = S.chain.then(write, write); return S.chain; }

  function saved() { var o = {}; merge(S.reviews, pending()).forEach(function (r) { o[rkey(r)] = r; }); return o; }   // the latest per miss
  function key(r) { return r.slate + "|" + r.dk_id; }
  function rows() {
    var d = S.doc || {}, all = d.rows || [], last = d.latest && d.latest.date;
    var out = S.view === "latest" ? all.filter(function (r) { return r.date === last; }) : all.slice();
    var ci = function (c) { var i = (d.causes || []).indexOf(c); return i < 0 ? 99 : i; };
    var big = function (a, b) { return Math.abs(b.miss) - Math.abs(a.miss) || String(a.subject).localeCompare(String(b.subject)); };
    return out.sort(S.sort === "newest" ? function (a, b) { return b.date.localeCompare(a.date) || big(a, b); }
      : S.sort === "cause" ? function (a, b) { return ci(a.cause) - ci(b.cause) || big(a, b); } : big);
  }
  function r1(v) { return (Math.round(v * 10) / 10).toFixed(1); }
  function signed(v) { return (v > 0 ? "+" : v < 0 ? "−" : "") + r1(Math.abs(v)); }
  function plain(v) { return typeof v === "number" ? String(Math.round(v * 10) / 10) : "–"; }
  function pct(v) { return (Math.round(v * 1000) / 10).toFixed(1) + "%"; }

  function saveOne(r, cause, comment) {
    var x = { slate: r.slate, dk_id: String(r.dk_id), cause: cause, comment: comment, saved_at: new Date().toISOString() };
    setPending(merge(pending(), [x]));
    paint();
    return flush();
  }

  function bubble(r, sv) {
    var k = key(r), d = S.draft[k];
    var sel = h("select", { class: "lr-preset mr-cause", "aria-label": "Cause" }, [h("option", { value: "", text: "Auto: " + r.cause })].concat(
      (S.doc.causes || []).map(function (c) { return h("option", { value: c, text: c }); })));
    var txt = h("input", { class: "lr-text", type: "text", maxlength: String(NOTE_MAX), placeholder: "your comment", "aria-label": "Comment" });
    var btn = h("button", { type: "button", class: "lr-clear", disabled: "", text: "Save" });
    if (d) { sel.value = d.sel; txt.value = d.txt; } else if (sv) { sel.value = sv.cause || ""; txt.value = sv.comment || ""; }
    function comment() { return txt.value.trim().slice(0, NOTE_MAX); }
    function changed() { return (sel.value || comment()) && (!sv || sel.value !== (sv.cause || "") || comment() !== (sv.comment || "")); }
    function upd() { S.draft[k] = { sel: sel.value, txt: txt.value }; if (changed()) btn.removeAttribute("disabled"); else btn.setAttribute("disabled", ""); }
    sel.addEventListener("change", upd); txt.addEventListener("input", upd);
    if (d) upd();
    btn.addEventListener("click", function () { if (changed()) { delete S.draft[k]; saveOne(r, sel.value, comment()); } });
    var kids = [
      h("div", { class: "lr-head" }, [h("span", { class: "lr-name", text: r.subject }), h("span", { class: "lr-team", text: (r.team || "") + " · " + r.date.slice(5) })]),
      h("div", { class: "lr-mins" }, [h("b", { text: "Minutes: " }), "projected " + plain(r.proj) + " · played " + plain(r.played) + " · miss ",
        h("span", { class: "or-miss " + (r.miss > 0 ? "or-over" : "or-under"), text: signed(r.miss) })]),
      h("div", { class: "lr-mins" }, [h("b", { text: "Tags: " }), (r.tags || []).join(", ") || "none"]),
      h("div", { class: "lr-mins" }, [h("b", { text: "Cause: " }), h("span", { class: "brr-chip mr-c", text: r.cause }), " " + r.cause_rule]),
      h("div", { class: "lr-mins" }, [h("b", { text: "Knowable at lock: " }), h("span", { class: "brr-chip mr-k mr-" + r.knowable, text: r.knowable }), " " + r.knowable_basis])];
    if (sv) kids.push(h("div", { class: "lr-mins mr-saved" }, [h("b", { text: "Yours: " }), (sv.cause ? "cause " + sv.cause + (sv.comment ? " · " : "") : "") + (sv.comment || "")]));
    kids.push(h("div", { class: "lr-form" }, [sel, txt, btn]));
    return h("div", { class: "lr-bubble" + (sv ? " mr-done" : ""), "data-key": k }, kids);
  }

  function sumTable(s, field, label) {
    var t = h("table", { class: "mr-sum" }, [h("thead", {}, [h("tr", {}, [h("th", { text: label }), h("th", { class: "num", text: "Misses" }),
      h("th", { class: "num", text: "% misses" }), h("th", { class: "num", text: "% min. error" })])])]);
    var tb = h("tbody");
    (s["by_" + field] || []).forEach(function (x) {
      tb.appendChild(h("tr", { "data-row": x[field] }, [h("td", { text: x[field] }), h("td", { class: "num", text: String(x.n) }),
        h("td", { class: "num", text: pct(x.n_share) }), h("td", { class: "num", text: pct(x.err_share) })]));
    });
    t.appendChild(tb);
    return t;
  }

  function paint() {
    var root = S.root; if (!root) return;
    root.innerHTML = "";
    var c = h("section", { class: "brr-card lr", id: "brr-minrev" }), d = S.doc, sv = saved(), all = d ? rows() : [];
    var open = all.filter(function (r) { return !sv[key(r)]; }), list = S.done ? all : open;
    c.appendChild(h("h2", {}, ["Minutes-miss review ", h("span", { class: "brr-chip lr-count" + (open.length ? " decide" : ""), text: open.length + " to review" })]));
    var tok = !!cfg().token, np = pending().length;
    var sync = !tok ? "Comments save on this device only: add your sync token on the DK page (Sync settings) to keep them in your sync repo."
      : S.state === "saved" || (!np && !S.state) ? "Comments save to your sync repo (" + cfg().repo + ")."
      : /error|offline/.test(S.state) ? "Last save failed (" + S.state + "); " + np + " comment" + (np === 1 ? "" : "s") + " kept on this device, sent on the next load."
      : "Saving…";
    var s = d ? (S.view === "latest" ? d.latest : d.baseline) : null;
    var nOver = Object.keys(sv).filter(function (k) { return sv[k].cause; }).length;
    c.appendChild(h("div", { class: "brr-arm lr-plain" }, [
      h("div", { class: "r brr-what" }, [h("b", { text: "What: " }), "Our biggest minutes misses each night (the 5 per slate in the misses log), each with one automatic cause and whether it was knowable at lock, biggest first."]),
      h("div", { class: "brr-status" }, [h("b", { text: "Status: " }), d ? (open.length + " to review, " + (all.length - open.length) + " reviewed, " +
        (S.view === "latest" ? "the night of " + d.latest.date.slice(5) : s.nights + " nights since " + d.since.slice(5)) + ".") : S.err || "Loading…"]),
      h("div", { class: "brr-do" }, [h("b", { text: "Do: " }), open.length ? "Add a comment or a different cause where the auto one is wrong, and Save. " + sync : "Nothing to review. " + sync])]));
    if (d) {
      var seg = h("div", { class: "mr-ctl" });
      [["all", "Baseline (since " + d.since.slice(5) + ")"], ["latest", "Latest night (" + d.latest.date.slice(5) + ")"]].forEach(function (v) {
        seg.appendChild(h("button", { type: "button", class: "mr-view" + (S.view === v[0] ? " on" : ""), "data-view": v[0], "aria-pressed": String(S.view === v[0]), text: v[1],
          on: { click: function () { S.view = v[0]; S.shown = PAGE; savePref(); paint(); } } }));
      });
      var so = h("select", { class: "mr-sort", "aria-label": "Sort" }, Object.keys(SORTS).map(function (k) { return h("option", { value: k, text: "Sort: " + SORTS[k] }); }));
      so.value = S.sort;
      so.addEventListener("change", function () { S.sort = so.value; S.shown = PAGE; savePref(); paint(); });
      var cb = h("input", { type: "checkbox", class: "mr-done-cb" });
      cb.checked = S.done;
      cb.addEventListener("change", function () { S.done = cb.checked; paint(); });
      seg.appendChild(so);
      seg.appendChild(h("label", { class: "mr-chk" }, [cb, " show reviewed"]));
      c.appendChild(seg);
      c.appendChild(h("div", { class: "mr-sumwrap" }, [
        h("div", { class: "brr-note", text: s.n + " misses, " + r1(s.abs_min) + " minutes missed in all. % min. error = the group's sum of |miss| / the total." +
          (nOver ? " The tables use the automatic cause; you overrode " + nOver + "." : "") }),
        sumTable(s, "cause", "Cause"), sumTable(s, "knowable", "Knowable")]));
    }
    if (d && !all.length) c.appendChild(h("div", { class: "brr-empty", text: "No minutes misses in this view yet." }));
    list.slice(0, S.shown).forEach(function (r) { c.appendChild(bubble(r, sv[key(r)])); });
    if (list.length > S.shown) c.appendChild(h("button", { type: "button", class: "mr-more", text: "Show " + Math.min(PAGE, list.length - S.shown) + " more (" + (list.length - S.shown) + " left)",
      on: { click: function () { S.shown += PAGE; paint(); } } }));
    root.appendChild(c);
  }

  async function load(root, url) {
    S.root = root; root.classList.add("brr");
    var p = pref(); if (p.view === "latest" || p.view === "all") S.view = p.view; if (SORTS[p.sort]) S.sort = p.sort;
    paint();
    var src = url || DATA;
    var q = fetch(src + (src.indexOf("?") < 0 ? "?" : "&") + "t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .catch(function (e) { S.err = "Couldn’t load the minutes review (" + e.message + ")."; return null; });
    var rv = readFile();
    S.doc = await q;
    var f = await rv;
    if (f) S.reviews = merge(S.reviews, f.reviews);
    paint();
    if (pending().length) await flush();
    return S;
  }

  window.BRMinutesReview = { load: load, merge: merge, _state: S };
})();
