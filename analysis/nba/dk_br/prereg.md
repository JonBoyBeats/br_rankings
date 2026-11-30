# DK Battle Royale board: pre-registration (2026-11-30)

Set before any DK Battle Royale results existed. The board is `nba_dk.html`; its logic is `dkbr.js`.
DK Battle Royale data is its own platform and is never pooled with Underdog.

## The ranking rule (starting rule)

- **Value** = 0.75 x projection + 0.25 x ceiling (the owner's 75/25). The weight is a page setting.
- **Source**: ETR's full-day DK Proj and DK Ceiling, joined on DK ID. For a team ETR's file doesn't cover, our model
  rescored to DK scoring (points + 1.25 reb + 1.5 ast + 2 per stock - 0.5 per turnover, from the mirror's per-minute
  rates; no threes or double-double bonus, so approximate), with the slate's median ETR ceiling/projection ratio as
  its ceiling. Flagged "ours" on the board.
- **VORP** = value - replacement level at the player's DK position (G or F/C). The replacement level is the value of the
  best player at that position left undrafted after a pod of 6 snake-drafts 7 rounds, averaged over 400 simulated pods
  (seed 20261130). Each simulated drafter is a DK-default drafter (DK's pre-draft order) or a value drafter (the
  board's value order) with equal chance, with N(0, 2.5) rank noise, and every team ends with at least 2 G and 2 F/C.
- **Order** = VORP, then value, then DK's order. Out players (ETR 0, missing from ETR's file for a covered team, or
  tagged O) go last in DK's order; those DK ranks in its top 60 are flagged.
- **Tiers** break at a drop of 2.0+ VORP or after 8 players.

## What gets graded after each slate

On the exported standings (with lineups), per slate, never pooled across platforms:

1. Rank correlation with actual DK fantasy points: the board's order vs DK ADP/default order vs plain projection order.
2. VORP order vs plain value order: which put more of the top-scoring players higher (paired pairs where they disagree).
3. The ceiling weight: 75/25 against projection only (0/100) and 50/50, scored the same way. The weight changes only on a
   settled result over enough slates, and the bar is set before looking.
4. Pod fill timing (when the export or lobby shows it): did late-filling pods draft differently on late news?
