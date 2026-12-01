# Pre-registration: review section 6, the tiers and ordering rules (2026-12-01, before any result)

Coordinator's request, approved by the operator. Analysis only. Tags per process.md rule 5. Code: `scripts/nba_review_s6.py`.
It uses the morning report's definitions (`scripts/nba_report.py`).

## Shared

- **Windows:**
  - **AM:** your AM ranks (`am_rank`, at Lock AM) against ours at Lock AM (`ours_am`) and ADP at Lock AM (`adp_am`).
  - **PM:** your PM ranks (`pm_rank`) against ETR's last upload (`etr_last`), ours at Lock PM (`ours_pm`) and ADP at
    lock (`adp_close`).
- **Players:** the report's pool for the window (`nba_report.pool`): the top 48 by the window's ADP plus each source's
  top 48. Only players who played and didn't leave early, with teams carrying late news for that half left out.
- **Bands:** by the window's ADP rank within the pool: top 12 / 36 / 60 / full.
- **Decision pairs:** window ADP within 4 picks (`nba_report.DECISION`).
- **Slate clustering:** a per-slate rate (slates with 3+ pairs in the cell), mean ± SE over slates, and k of n slates
  above 50%. The pooled rate and the pair count are beside it.
- **Tags:**
  - **PROVEN:** beyond 50% by more than 2 SE, and above (or below) 50% on most slates;
  - **DIRECTIONAL:** on the same side on 60%+ of slates;
  - **NOISE:** otherwise.

## (a) The board against the straight orders

1. **Pairs:** on decision pairs where your board and a straight order disagree, how often yours was right. "Right" is
   graded two ways:
   - by actual points;
   - in the AM, by ETR's final (the stated target). In the PM, ETR's final is one of the orders, so only its comparison
     against ours and ADP is shown.
2. **Value:** the per-slate Spearman correlation of each order with the target inside each band. Your board minus each
   straight order, mean ± SE, k of n.
3. **Teams drafted off the board:** quoted, not re-tested.
   - The pod replay (`scripts/nba_pod_replay.py`, regenerated today): your locked list through every real seat, against
     ADP and ETR.
   - Our real teams against the field (section 5).

## (b) The tier-rule tests

The morning report's tier-rule section (`nba_report.tier_rule_lines`) over every slate, with its own bars (14 nights,
30 pairs, 90% range). And the order grades (`scripts/nba_order_grades.py`). Quoted as they come out; no new test.

## (c) Hand moves

- **Nights:** those with the button's build recorded (`am_built` / `pm_built`).
- **Move:** build rank − your rank (+ = you moved him up).
- **A take:**
  - a decision pair where your order and the build's disagree;
  - neither player carries an injury tag in that window (the report's rule: a Q read isn't a take);
  - it's credited to the player with the larger move. It's an "up" take if he's the one you put first.
- **Graded three ways:** the one you put first had
  - more actual points;
  - a higher ETR final;
  - a lower closing ADP (the market agreed by the close; in the PM this is close to the lock).
- **Splits:** by direction, band and tier (the moved player's tier).

## (d) Tier edges and late tiers vs early

- **Edges:** for each tier boundary in your order, the pair (last of tier t, first of tier t+1).
  - How often it was right (actual; ETR's final in the AM).
  - Against every other adjacent pair inside a tier, same windows and slates.
- **Late vs early tiers:** (a)'s pair test with both players in the same tier, T1 to T5.

## (e) AM tiers (before ETR) against PM tiers

- **Pairs:** decision pairs by closing ADP where your AM and PM orders disagree. How often the PM order was right
  (actual), by band.
- **Teams:** our AM-window teams against our PM-window teams (section 5's ours − field finish by window), quoted.

Nothing above changes after the results. Any other cut is labelled post-hoc.
