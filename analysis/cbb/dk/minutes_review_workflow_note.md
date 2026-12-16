# For the hub: the minutes-miss review's nightly run (NOT applied)

The Minutes-miss review card on the CBB Results page reads `analysis/cbb/dk/minutes_review.json`, which
`scripts/dk_minutes_review.py build` writes from `misses.csv` and the mirror's history. To refresh it every
morning (the "Latest night" view is then the previous night's misses), add one line to
`.github/workflows/nba_daily.yml`, right after `dk_eval.py misses` (which it reads). This branch does not edit the
workflow; apply the diff below when you are ready.

`analysis/cbb/dk` is already in the workflow's `OWNED` list, so the three outputs (`minutes_review.json`, `.md` and
`.csv`) are committed with the rest. The job clones the mirror with 7 days of history; the script keeps the
earlier call for any slate the clone no longer covers, so the baseline does not decay.

```diff
--- a/.github/workflows/nba_daily.yml
+++ b/.github/workflows/nba_daily.yml
@@
           python3 scripts/dk_eval.py ownwatch --mirror ../br-adp-mirror || true
           python3 scripts/dk_eval.py misses || true
+          # the minutes-miss review: misses.csv's minutes misses, one cause each and knowable at lock (minutes_review.json/.md/.csv; the Results page's card)
+          python3 scripts/dk_minutes_review.py build --mirror ../br-adp-mirror > /dev/null || true
           # the scorecard: each arm LIVE vs PREVIOUS vs the frozen ruler, settling and the same-night-pair check (scorecard.md)
           python3 scripts/dk_eval.py scorecard > /dev/null || true
```
