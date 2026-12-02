# Results tab: the shared schema (results.js / results.css)

One renderer for every sport's Results tab. A sport writes one JSON file in this shape, and its page is just:

```html
<link rel="stylesheet" href="results.css">
<div id="results"></div>
<script src="results.js"></script>
<script>BRResults.load("analysis/<sport>/report/results.json", document.getElementById("results"));</script>
```

The same JSON also renders the sport's markdown copy, so there's one source. The site is public: totals and rates only,
never a paid source's per-player numbers.

## Shape

Every field marked *optional* may be left out, and a section with nothing in it isn't drawn.

```
{
  "meta": { "sport": "nba", "title": "NBA results", "generated": "ISO time", "through": "YYYY-MM-DD",
            "nights": 35, "note": "one line under the title (optional)",
            "platforms": ["UD", "DK"] },                         // optional: the platforms present (NBA)

  "decisions": [ ARM, ... ],                                     // section 0, pinned: what's due for the operator

  "money": {
    "totals":   { "entries": 2341, "fees": 11343, "won": 14361, "net": 3018, "roi": 0.266,
                  "roi_luck_removed": 0.198 },                   // roi_luck_removed optional
    "series":   [ { "date": "YYYY-MM-DD", "fees": 0, "won": 0, "net_cum": 0, "platform": "UD" } ],   // platform optional
    "by_type":  [ GROUP, ... ],
    "by_fee":   [ GROUP, ... ],
    "by_week":  [ GROUP, ... ],                                  // label = the week's Monday
    "by_platform": [ GROUP ], "by_window": [ GROUP ], "by_pod": [ GROUP ]   // optional (NBA)
  },

  "finishes": {
    "season":  { "teams": 2341, "top1": 0.0074, "top10": 0.12, "cash": 0.21,
                 "exp_top1": 0.01, "exp_top10": 0.10, "exp_cash": 0.20 },
    "nights":  [ { "date": "YYYY-MM-DD", "teams": 70, "top1": 0, "top10": 0.11, "cash": 0.2, "exp_cash": 0.2,
                   "pod": 6, "platform": "UD" } ],               // pod, platform optional
    "by_platform": [ FGROUP ], "by_pod": [ FGROUP ], "by_seat": [ FGROUP ], "by_window": [ FGROUP ]   // optional
  },

  "tracker": { "arms": [ ARM, ... ], "shadows": [ ARM, ... ] },

  "research": [ { "title": "...", "note": "...", "columns": ["..."], "rows": [["..."]], "link": {"href": "...", "text": "..."} } ]
}
```

- **GROUP** (money): `{label, entries, fees, won, net, roi, roi_luck_removed?, lo?, hi?, range_kind?, n_nights?, note?}`
- **FGROUP** (finishes): `{label, teams, top1, top10, cash?, exp_top1?, exp_top10?, estimated?, note?}`
  - `estimated: true` marks a split read off an estimate (NBA's seats).
- **ARM** (tracker row or decision):
  `{id, title, status, chip?, since?, nights?, of?, read, lo?, hi?, range_kind?, tag?, rule?, stop_rule?, review_date?, source?}`
  - **status:** `AWAITING OPERATOR` · `ADOPTED-monitoring` · `FORWARD TEST` · `SHADOW` · `PARKED` · `CLOSED`.
  - **chip:** optional, overrides the status chip text, e.g. "settling 3 of 14", "DUE", "PAUSED", "DIRECTIONAL",
    "PROVEN".
  - **range_kind:** `"80%"` (a resampled range) or `"SE"` (± SE). `lo`/`hi` are in the read's own units.
  - **review_date:** within 2 days or past draws a DUE chip. The renderer pins those, and every `AWAITING OPERATOR` arm,
    at the top with the `decisions` list.

Rates are fractions (0.012 = 1.2%), money in dollars, dates `YYYY-MM-DD`.
