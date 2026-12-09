/* The lock-miss review queue (2026-12-09, the owner via the hub; CBB Results tab). One bubble per player our minutes at lock
   (or Gajewski's, or RotoWire's) missed badly: a projected starter (27+) who played under 8, an Out / 0-minute player who
   played 10+, or a player projected under 8 who played 15+. The queue is battle-royale-research dk_blend.lock_queue, published
   nightly to the mirror (dk_cbb_lock_queue.json) from the 2026-12-10 slate; the per-player source minutes are public for this
   queue only (the owner's override, 2026-12-09). Display only: nothing here touches a projection, the sim or the fill.

   The owner gives each a reason and clears it. Reasons persist in the sync repo the DK page already writes to (dk.html "Sync":
   the same repo and the same token, read from this browser's localStorage "dkcbb:sync", set in the DK page's Sync settings;
   both pages are on one site, so the token entered there is the one used here, never shown and never written anywhere but the
   Authorization header). File: lock_reviews.json, {kind, reviews: [{slate, dk_id, category, reason, cleared_at}]}. Every write
   reads the file first and merges (a union by slate, player and time), so another device's entries are never overwritten; a
   stale write (409 / 422) reads again, merges and retries. A clear made without a token (or offline) is kept on this device and
   sent on the next load with a token. On load the file is read, so a bubble cleared on another device shows cleared here. */
(function () {
  "use strict";
  var MIRROR = "https://raw.githubusercontent.com/JonBoyBeats/br-adp-mirror/main/";
  var FILE = "lock_reviews.json", PEND = "dkcbb:lockrev:pending";
  var CATS = { start_short: "Starter, played under 8", out_played: "Out or 0, played 10+", low_played: "Under 8, played 15+" };
  var SRC = { US: "ours", GJ: "Gajewski", RW: "RotoWire" };
  var PRESETS = ["Injury / late scratch", "Foul trouble", "Blowout", "Rotation change", "Missed the news", "Source file wrong"];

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
  function ekey(r) { return rkey(r) + "|" + r.cleared_at; }
  function merge(a, b) {                 // the union of two review lists (by slate, player and time), oldest first
    var seen = {}, out = [];
    (a || []).concat(b || []).forEach(function (r) { if (r && r.slate && r.dk_id && !seen[ekey(r)]) { seen[ekey(r)] = 1; out.push(r); } });
    return out.sort(function (x, y) { return String(x.cleared_at).localeCompare(String(y.cleared_at)); });
  }
  function pending() { try { return JSON.parse(localStorage.getItem(PEND) || "[]") || []; } catch (e) { return []; } }
  function setPending(v) { try { localStorage.setItem(PEND, JSON.stringify(v)); } catch (e) {} }

  var S = { doc: null, reviews: [], root: null, state: "", chain: Promise.resolve(), draft: {} };   // draft: a reason being typed survives a repaint

  async function write() {               // send this device's pending clears: read, merge, put; a stale sha reads again
    var p = pending();
    if (!p.length) return true;
    if (!cfg().token) { S.state = "nosync"; paint(); return false; }
    for (var i = 0; i < 4; i++) {
      var cur = await readFile();
      if (!cur) { S.state = "error"; paint(); return false; }
      var all = merge(cur.reviews, p), body = JSON.stringify({ kind: "dk-lock-reviews", about: "Lock-miss review reasons (CBB Results tab, lock_review.js)", reviews: all }, null, 1);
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

  function cleared() { var o = {}; merge(S.reviews, pending()).forEach(function (r) { o[rkey(r)] = r; }); return o; }
  function items() {
    var out = [];
    ((S.doc && S.doc.slates) || []).forEach(function (s) { (s.players || []).forEach(function (p) { out.push({ s: s, p: p }); }); });
    return out.sort(function (a, b) { return b.s.date.localeCompare(a.s.date) || String(a.p.team).localeCompare(String(b.p.team)) || String(a.p.player).localeCompare(String(b.p.player)); });
  }
  function minText(v) { return typeof v === "number" ? (Math.round(v * 10) / 10) + " min" : String(v); }

  function clearOne(s, p, reason) {
    var r = { slate: s.slate, dk_id: String(p.dk_id), category: p.cats.map(function (c) { return c.cat; }).join("+"), reason: reason, cleared_at: new Date().toISOString() };
    setPending(merge(pending(), [r]));
    paint();
    return flush();
  }

  function bubble(s, p) {
    var cats = h("div", { class: "lr-cats" });
    p.cats.forEach(function (c) {
      cats.appendChild(h("span", { class: "brr-chip lr-cat", text: CATS[c.cat] || c.cat }));
      cats.appendChild(h("span", { class: "lr-src", text: c.sources.map(function (k) { return SRC[k] || k; }).join(", ") }));
    });
    if (p.rw_not_listed) cats.appendChild(h("span", { class: "brr-chip lr-nl", text: "RotoWire not listed" }));
    var proj = ["US", "GJ", "RW"].map(function (k) { return SRC[k] + " " + minText(p.proj[k]); }).join(" · ");
    var sel = h("select", { class: "lr-preset", "aria-label": "Reason" }, [h("option", { value: "", text: "Pick a reason…" })].concat(
      PRESETS.map(function (t) { return h("option", { value: t, text: t }); })));
    var txt = h("input", { class: "lr-text", type: "text", maxlength: "140", placeholder: "or type a short reason", "aria-label": "Reason, typed" });
    var btn = h("button", { type: "button", class: "lr-clear", disabled: "", text: "Clear" });
    var k = s.slate + "|" + p.dk_id, d = S.draft[k];
    if (d) { sel.value = d.sel; txt.value = d.txt; }
    function reason() { var a = sel.value, b = txt.value.trim(); return a && b ? a + ": " + b : a || b; }
    function upd() { S.draft[k] = { sel: sel.value, txt: txt.value }; if (reason()) btn.removeAttribute("disabled"); else btn.setAttribute("disabled", ""); }
    sel.addEventListener("change", upd); txt.addEventListener("input", upd);
    if (d) upd();
    btn.addEventListener("click", function () { var r = reason(); if (r) { delete S.draft[k]; clearOne(s, p, r); } });
    return h("div", { class: "lr-bubble", "data-key": s.slate + "|" + p.dk_id }, [
      h("div", { class: "lr-head" }, [h("span", { class: "lr-name", text: p.player || p.dk_id }), h("span", { class: "lr-team", text: (p.team || "") + " · " + s.date.slice(5) })]),
      h("div", { class: "lr-mins" }, [h("b", { text: "Projected: " }), proj]),
      h("div", { class: "lr-mins" }, [h("b", { text: "Played: " }), minText(p.actual)]),
      cats,
      h("div", { class: "lr-form" }, [sel, txt, btn])]);
  }

  function paint() {
    var root = S.root; if (!root) return;
    root.innerHTML = "";
    var c = h("section", { class: "brr-card lr", id: "brr-lockrev" }), cl = cleared(), all = items();
    var open = all.filter(function (x) { return !cl[x.s.slate + "|" + x.p.dk_id]; });
    c.appendChild(h("h2", {}, ["Lock-miss review ", h("span", { class: "brr-chip lr-count" + (open.length ? " decide" : ""), text: open.length + " open" })]));
    var tok = !!cfg().token, np = pending().length;
    var sync = !tok ? "Reasons save on this device only: add your sync token on the DK page (Sync settings) to keep them in your sync repo."
      : S.state === "saved" || (!np && !S.state) ? "Reasons save to your sync repo (" + cfg().repo + ")."
      : /error|offline/.test(S.state) ? "Last save failed (" + S.state + "); " + np + " reason" + (np === 1 ? "" : "s") + " kept on this device, sent on the next load."
      : "Saving…";
    var nSl = ((S.doc && S.doc.slates) || []).length, pend = ((S.doc && S.doc.pending) || []).length;
    c.appendChild(h("div", { class: "brr-arm lr-plain" }, [
      h("div", { class: "r brr-what" }, [h("b", { text: "What: " }), "Players whose minutes at lock were badly off for us, Gajewski or RotoWire: a projected starter who played under 8, an Out or 0-minute player who played 10+, or a player projected under 8 who played 15+."]),
      h("div", { class: "brr-status" }, [h("b", { text: "Status: " }), S.doc ? (open.length + " open, " + (all.length - open.length) + " cleared, over " + nSl + " graded slate" + (nSl === 1 ? "" : "s") +
        (pend ? "; " + pend + " still playing" : "") + ".") : S.err || "Loading…"]),
      h("div", { class: "brr-do" }, [h("b", { text: "Do: " }), open.length ? "Give each a short reason and clear it. " + sync : "Nothing to review. " + sync])]));
    if (S.doc && !all.length) c.appendChild(h("div", { class: "brr-empty", text: "Nothing to review yet: the queue starts with the 12-10 slate, once its games are final." }));
    open.forEach(function (x) { c.appendChild(bubble(x.s, x.p)); });
    root.appendChild(c);
  }

  async function load(root, url) {
    S.root = root; root.classList.add("brr"); paint();
    var src = url || MIRROR + "dk_cbb_lock_queue.json";
    var q = fetch(src + (src.indexOf("?") < 0 ? "?" : "&") + "t=" + Date.now(), { cache: "no-store" })
      .then(function (r) {                // 404: the nightly hasn't published the queue yet (before its first heavy run)
        if (r.status === 404) return { since: "2026-12-10", pending: [], slates: [] };
        if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .catch(function (e) { S.err = "Couldn’t load the queue (" + e.message + ")."; return null; });
    var rv = readFile();
    S.doc = await q;
    var f = await rv;
    if (f) S.reviews = merge(S.reviews, f.reviews);
    paint();
    if (pending().length) await flush();
    return S;
  }

  window.BRLockReview = { load: load, merge: merge, _state: S };
})();
