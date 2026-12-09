/* The ownership-miss review queue (2026-12-09, the owner via the hub; CBB Results tab), beside the lock-miss review
   (lock_review.js, whose plumbing this copies; lock_review.js itself is unchanged). One bubble per player whose real
   ownership in the night's biggest-field contest (usually the And-One) was 15+ points from our projection at lock: ours vs
   real and the miss, the Pull Up Jumper's real ownership where one was played, the teammate offset (the same-team player who
   missed the other way by at least half as much, with his miss) and the team's net miss, our / Gajewski / RotoWire FP and
   minutes, actual minutes, Gajewski value and the current automatic cause tag. The queue is battle-royale-research
   scripts/dk_own_queue.py, published nightly to the mirror (dk_cbb_own_queue.json) from the 2026-12-10 slate; older slates
   are reviewed from the private ownership-miss sheet. The per-player Gajewski / RotoWire numbers are public in this queue
   only (the owner's override, 2026-12-09, the lock-miss queue's exception). Display only: nothing here touches a
   projection, the ownership model, the sim or the fill.

   The owner gives each a reason (a preset and / or up to 140 characters typed) and clears it; Clear stays off until one is
   given. Reasons persist in the sync repo the DK page writes to, exactly as lock_review.js's (the DK page's Sync settings
   and token from this browser's localStorage "dkcbb:sync", never shown, never written anywhere but the Authorization header).
   File: own_reviews.json, {kind, about, reviews: [{slate, dk_id, reason, note, cleared_at}]}: reason is the preset, or
   "Other" when only a note is typed; note is the typed text ("" when none). No ownership or source number goes in the file.
   Every write reads the file first and merges (a union by slate, player and time); a stale write (409 / 422) reads again,
   merges and retries; a clear made without a token (or offline) stays on this device and is sent on the next load. */
(function () {
  "use strict";
  var MIRROR = "https://raw.githubusercontent.com/JonBoyBeats/br-adp-mirror/main/";
  var FILE = "own_reviews.json", PEND = "dkcbb:ownrev:pending", NOTE_MAX = 140;
  var SRC = { US: "ours", GJ: "Gajewski", RW: "RotoWire" };
  var PRESETS = ["Teammate swap", "Late news / scratch", "Chalk team / game", "Value / salary spot", "Stale DK average", "Vegas / total", "Model miss"];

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
      var all = merge(cur.reviews, p), body = JSON.stringify({ kind: "dk-own-reviews", about: "Ownership-miss review reasons (CBB Results tab, own_review.js)", reviews: all }, null, 1);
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
  function items() {                     // newest night first, then the biggest miss
    var out = [];
    ((S.doc && S.doc.slates) || []).forEach(function (s) { (s.players || []).forEach(function (p) { out.push({ s: s, p: p }); }); });
    return out.sort(function (a, b) { return b.s.date.localeCompare(a.s.date) || b.s.slate.localeCompare(a.s.slate) || Math.abs(b.p.miss) - Math.abs(a.p.miss) ||
      String(a.p.player).localeCompare(String(b.p.player)); });
  }
  function r1(v) { return (Math.round(v * 10) / 10).toFixed(1); }
  function pct(v) { return typeof v === "number" ? r1(v) + "%" : "–"; }
  function signed(v) { return typeof v === "number" ? (v > 0 ? "+" : v < 0 ? "−" : "") + r1(Math.abs(v)) : "–"; }
  function plain(v) { return typeof v === "number" ? String(Math.round(v * 10) / 10) : "–"; }
  // a source's number, or why there is none: "not listed" (the slate has his file, he isn't in it), "no file"
  function srcVal(s, k, v) { return typeof v === "number" ? plain(v) : k === "US" ? "–" : (s.sources || []).indexOf(SRC[k]) >= 0 ? "not listed" : "no file"; }

  function clearOne(s, p, reason, note) {
    var r = { slate: s.slate, dk_id: String(p.dk_id), reason: reason, note: note, cleared_at: new Date().toISOString() };
    setPending(merge(pending(), [r]));
    paint();
    return flush();
  }

  function bubble(s, p) {
    var own = [h("b", { text: "Ownership: " }), "ours " + pct(p.our_own) + " · real " + pct(p.real_own) + (s.contest ? " (" + s.contest + ")" : "") + " · miss ",
      h("span", { class: "or-miss " + (p.miss > 0 ? "or-over" : "or-under"), text: signed(p.miss) })];
    if (typeof p.puj_real_own === "number") own.push(" · PUJ real " + pct(p.puj_real_own));
    var off = p.offset ? p.offset.player + " " + signed(p.offset.miss) : "none";
    var fp = ["US", "GJ", "RW"].map(function (k) { return SRC[k] + " " + srcVal(s, k, (p.fp || {})[k]); }).join(" · ");
    var mn = ["US", "GJ", "RW"].map(function (k) { return SRC[k] + " " + srcVal(s, k, (p.min || {})[k]); }).join(" · ");
    var sel = h("select", { class: "lr-preset", "aria-label": "Reason" }, [h("option", { value: "", text: "Pick a reason…" })].concat(
      PRESETS.map(function (t) { return h("option", { value: t, text: t }); })));
    var txt = h("input", { class: "lr-text", type: "text", maxlength: String(NOTE_MAX), placeholder: "or type a short reason", "aria-label": "Reason, typed" });
    var btn = h("button", { type: "button", class: "lr-clear", disabled: "", text: "Clear" });
    var k = s.slate + "|" + p.dk_id, d = S.draft[k];
    if (d) { sel.value = d.sel; txt.value = d.txt; }
    function note() { return txt.value.trim().slice(0, NOTE_MAX); }
    function given() { return !!(sel.value || note()); }
    function upd() { S.draft[k] = { sel: sel.value, txt: txt.value }; if (given()) btn.removeAttribute("disabled"); else btn.setAttribute("disabled", ""); }
    sel.addEventListener("change", upd); txt.addEventListener("input", upd);
    if (d) upd();
    btn.addEventListener("click", function () { if (given()) { delete S.draft[k]; clearOne(s, p, sel.value || "Other", note()); } });
    return h("div", { class: "lr-bubble", "data-key": k }, [
      h("div", { class: "lr-head" }, [h("span", { class: "lr-name", text: p.player || p.dk_id }), h("span", { class: "lr-team", text: (p.team || "") + " · " + s.date.slice(5) })]),
      h("div", { class: "lr-mins" }, own),
      h("div", { class: "lr-mins" }, [h("b", { text: "Teammate offset: " }), off + " · team net " + signed(p.team_net_miss)]),
      h("div", { class: "lr-mins" }, [h("b", { text: "FP: " }), fp]),
      h("div", { class: "lr-mins" }, [h("b", { text: "Minutes: " }), mn + " · played " + plain(p.act_min)]),
      h("div", { class: "lr-mins" }, [h("b", { text: "Gajewski value: " }), typeof p.gj_value === "number" ? plain(p.gj_value) + " FP per $1K" : srcVal(s, "GJ", null)]),
      h("div", { class: "lr-cats" }, [h("span", { class: "brr-chip lr-cat or-cause" + (p.cause ? "" : " lr-nl"), text: p.cause ? "Auto tag: " + p.cause : "No auto tag" })]),
      h("div", { class: "lr-form" }, [sel, txt, btn])]);
  }

  function paint() {
    var root = S.root; if (!root) return;
    root.innerHTML = "";
    var c = h("section", { class: "brr-card lr", id: "brr-ownrev" }), cl = cleared(), all = items();
    var open = all.filter(function (x) { return !cl[x.s.slate + "|" + x.p.dk_id]; });
    c.appendChild(h("h2", {}, ["Ownership-miss review ", h("span", { class: "brr-chip lr-count" + (open.length ? " decide" : ""), text: open.length + " open" })]));
    var tok = !!cfg().token, np = pending().length;
    var sync = !tok ? "Reasons save on this device only: add your sync token on the DK page (Sync settings) to keep them in your sync repo."
      : S.state === "saved" || (!np && !S.state) ? "Reasons save to your sync repo (" + cfg().repo + ")."
      : /error|offline/.test(S.state) ? "Last save failed (" + S.state + "); " + np + " reason" + (np === 1 ? "" : "s") + " kept on this device, sent on the next load."
      : "Saving…";
    var nSl = ((S.doc && S.doc.slates) || []).length, pend = ((S.doc && S.doc.pending) || []).length;
    c.appendChild(h("div", { class: "brr-arm lr-plain" }, [
      h("div", { class: "r brr-what" }, [h("b", { text: "What: " }), "Players whose real ownership in the night's biggest contest (usually the And-One) was 15 points or more away from ours, with the teammate who missed the other way, the three sources' points and minutes, and the automatic cause tag."]),
      h("div", { class: "brr-status" }, [h("b", { text: "Status: " }), S.doc ? (open.length + " open, " + (all.length - open.length) + " cleared, over " + nSl + " graded slate" + (nSl === 1 ? "" : "s") +
        (pend ? "; " + pend + " still to grade" : "") + ".") : S.err || "Loading…"]),
      h("div", { class: "brr-do" }, [h("b", { text: "Do: " }), open.length ? "Give each a reason and clear it. " + sync : "Nothing to review. " + sync])]));
    if (S.doc && !all.length) c.appendChild(h("div", { class: "brr-empty", text: "Nothing to review yet: the queue starts with the 12-10 slate, once its games are final and its standings are in." }));
    open.forEach(function (x) { c.appendChild(bubble(x.s, x.p)); });
    root.appendChild(c);
  }

  async function load(root, url) {
    S.root = root; root.classList.add("brr"); paint();
    var src = url || MIRROR + "dk_cbb_own_queue.json";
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

  window.BROwnReview = { load: load, merge: merge, _state: S };
})();
