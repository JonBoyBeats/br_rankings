# Pre-registration: the draft-window change, forward test (2026-12-01, before any forward result)

**What changed:** the operator's decision after review section 4/5 ("Ok cool I will do that then", relayed 2026-12-01). It
starts with the 2026-12-01 slate and is analysis and logging only.

## The change

| Window (PT) | About, before a 4pm PT lock | How | Target share (UD, 60-80 drafts a day) |
|---|---|---|---|
| 5am | 11h | by hand, off the morning board | 45% |
| 9am, when ETR drops | 7h | auto-drafts off his saved UD rankings | 15% |
| 2:45-3:45pm | 0.5-1.5h | by hand | 40% |

- **PREVIOUS:** the season mix from section 5, 19.9% early / 8.5% mid / 71.6% late (34 slates, through 2026-11-30).
- **DK Battle Royale:** 10-20 drafts a day, all late (2:45-3:45pm). There are no swaps on DK, so drafting after the news is
  the point.

## Measurement (fixed here)

- **Windows:** section 5's buckets, by hours before lock from the inferred draft time (`scripts/nba_review_s4_s5.py`):
  early 8h+, mid 3-8h, late under 3h. On a 4pm lock, 5am / 9am / 2:45-3:45pm fall in early / mid / late. On an earlier
  weekend lock a 5am draft can land in mid; the window is still read by hours to lock, so PREVIOUS stays comparable.
- **Teams:** main-slate contests with 900+ entries (the ones pulled). Ours: `jonboybeats`. Field: every other team.
- **Per slate and window, ours and the field's:**
  - finish percentile;
  - top-1% rate;
  - payout per entry;
  - CLV Q4 share (section 13's team quartile);
  - mean CLV per pick by band (top 12 / 36 / 60 / full by closing ADP).
- **Our mix each night:** share per window. **Off target** when any window is more than 15 points from 45 / 15 / 40.
  Our team count outside 60-80 is noted. It only counts the contests pulled, so it can read low.
- **9am auto-draft refresh tag (mid-window teams of ours):** the board orders saved to the gist (`<date>_orders.json.gz`)
  are compared:
  - **pre:** the last saved before ETR's first upload (meta.json `etr_first.at`);
  - **post:** the last saved between that upload and the team's draft time.
  - The team's six picks' positions are summed in each order. A player not in an order counts as its length + 1.
  - **refreshed:** the post sum is lower by 6+ positions.
  - **stale:** the pre sum is lower by 6+.
  - **can't tell:** otherwise, or either order is missing.
  - His UD rankings aren't visible to us, only the board's saved orders. So "refreshed" means "the picks fit the board's
    post-ETR order", and "can't tell" covers a refresh made outside the board.

## Review after 10 forward slates, against PREVIOUS

- **Primary:** ours − field finish percentile per slate (lower = better), forward slates against PREVIOUS slates.
  - The mean difference ± SE (two-sample over slates).
  - k of n forward slates where ours beat the field.
  - The top-1% rate isn't primary: at about 70 of our teams a slate it's zero-inflated, and ten slates hold only a few
    hits.
- **Beside it:**
  - ours − field top-1% rate and payout per entry;
  - our CLV Q4 share (the mechanism check: does the mix lift it toward the field's 24%?);
  - each of those per window.
- **Tags:**
  - **PROVEN:** forward beats PREVIOUS by more than 2 SE and ours beats the field on most forward slates;
  - **DIRECTIONAL:** forward better and ours beats the field on 60%+ of forward slates;
  - **NOISE:** otherwise.
- **DK:** the DK exports carry no draft times and no at-pick ADP, so a by-window split can't be inferred from them. With
  DK all late by plan there's one window. A split needs his draft times from another source.
