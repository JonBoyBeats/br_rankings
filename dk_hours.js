/* The DraftKings lobby and heavy-run hours, UTC (2026-12-11, alignment audit item 5): the one copy the DK page and
   battle-royale-research scripts/dk_own_shown.py read. The runs are scheduled by battle-royale-research
   .github/workflows/nba_adp_poll.yml, its Plan step: the heavy runs (case "$h" in 11|14|16|22|23) heavy=true; the whole
   DraftKings / college block, the lobby included) and the lobby-only read (case "$h" in 21) lobby=true; from 2026-12-11).
   dk_own_shown uses DK_HEAVY_UTC (which run is the last before lock); the page's lobby note (dk.html LOBBY_HOURS_UTC) uses
   DK_LOBBY_UTC, both kinds. tests/dk_heavy_hours.py fails when the workflow's lists and these differ: change them together.
   Keep the format: each list one array of integers on its own line. */
var DK_HEAVY_UTC = [11, 14, 16, 22, 23];
var DK_LOBBY_ONLY_UTC = [21];
var DK_LOBBY_UTC = DK_HEAVY_UTC.concat(DK_LOBBY_ONLY_UTC).sort(function (a, b) { return a - b; });
