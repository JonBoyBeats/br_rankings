/* Players DraftKings adds after the morning file (Jon, 2026-12-30: "how do I get simpson to show up?"; Derek Simpson, PROV, G $5,500). College only; the DK board
   and the minutes sheet both call DKLate.add(slate) before they read slate.players. DraftKings' own player list for the slate (public, no key) is read and anyone
   the file lacks is put in with his salary and DraftKings average, at 0 minutes and 0 projection: Jon types both. Left out: a $3,000 player with no average
   (walk-ons on the list all season). His game is copied from a teammate's row. The ones found are kept in this browser, so he stays when DraftKings can't be read or the
   slate is over; once the pipeline's file has him, the file's row is used. */
(function (root) {
  var URL0 = "https://api.draftkings.com/draftgroups/v1/draftgroups/", GAME = ["game", "game_start", "opp", "home", "event", "espn_team", "spread", "ou", "tv"], ST = { O: "Out", OUT: "Out", IR: "Out", D: "Doubtful", Q: "Questionable" };
  function find(list, players) {        // {dk id: row}
    var by = {}, out = {}, mate = {};
    Object.keys(players).forEach(function (id) { mate[players[id].team] = mate[players[id].team] || players[id]; });
    (list || []).forEach(function (x) { (by[x.playerDkId] = by[x.playerDkId] || []).push(x); });
    Object.keys(by).forEach(function (k) {
      var L = by[k].sort(function (a, b) { return a.rosterSlotId - b.rosterSlotId; }), x = L[0], m = mate[x.teamAbbreviation];        // the file's id is the first slot's
      if (!m || L.some(function (y) { return players[y.draftableId]; })) return;
      var a = (x.draftStatAttributes || []).filter(function (y) { return y.id === 279; })[0], avg = a && isFinite(parseFloat(a.value)) ? parseFloat(a.value) : 0;
      if (!(x.salary > 3000 || avg > 0)) return;
      var r = { name: x.displayName, team: x.teamAbbreviation, position: x.position, roster: x.position + "/UTIL", salary: x.salary, dk_avg: avg, min: 0, fp: 0, fp_dk: 0, late: 1 };
      GAME.forEach(function (g) { if (m[g] !== undefined) r[g] = m[g]; });
      if (ST[String(x.status || "").toUpperCase()]) r.status = ST[String(x.status).toUpperCase()];
      out[x.draftableId] = r;
    });
    return out;
  }
  async function add(slate) {
    if (!slate || !slate.players || !Object.keys(slate.players).length) return;
    var key = "dkcbb-late:" + slate.draft_group_id, got = null;
    if (new Date(slate.start).getTime() > Date.now() - 12 * 36e5) try {
      var c = new AbortController(), t = setTimeout(function () { c.abort(); }, 4000), r = await fetch(URL0 + slate.draft_group_id + "/draftables", { cache: "no-store", signal: c.signal });
      if (r.ok) got = find((await r.json()).draftables, slate.players);
      clearTimeout(t);
    } catch (e) {}
    try { if (got) { if (Object.keys(got).length) localStorage.setItem(key, JSON.stringify(got)); else localStorage.removeItem(key); } else got = JSON.parse(localStorage.getItem(key) || "{}"); } catch (e) {}
    Object.keys(got || {}).forEach(function (id) { if (!slate.players[id]) slate.players[id] = got[id]; });
  }
  root.DKLate = { find: find, add: add };
  if (typeof module !== "undefined") module.exports = root.DKLate;
})(typeof window !== "undefined" ? window : {});
