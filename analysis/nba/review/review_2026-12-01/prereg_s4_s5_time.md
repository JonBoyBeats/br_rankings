# Pre-registration: sections 4 (CLV) and 5 (when we draft), and the operator's time-of-day tests T1-T4 (2026-12-01, before any result)

Coordinator's request, approved by the operator. Analysis only; no board or rule change without his yes. Tags per process.md rule 5.

## Data and definitions (shared)

- **Teams:** every team in main-slate contests with 900+ entries (section 13's set). Ours: username `jonboybeats`.
- **Outcomes per team:** top 1% (place ≤ ceil(1% of entries)), finish percentile ((place − 1) / (entries − 1), lower is
  better), payout per entry.
- **Draft time (inferred; Underdog's exports have no pick times or pick slots).** Each team's six at-pick ADPs are matched
  to the mirror's hourly ADP snapshots (`nba_latest.json` history), the way `nba_contests.draft_times` does: the mean
  absolute error over its picks, 4+ picks matched. The tied set is every snapshot within 0.01 of the best match.
  - The draft time is the midpoint of the tied set.
  - A team enters the time-based tests only if its best error is ≤ 0.05 and the tied set spans ≤ 3 hours. Coverage is
    reported.
- **Time buckets (hours before lock, from that midpoint):** early 8h+, mid 3–8h, late under 3h.
- **CLV per pick:** at-pick ADP − closing ADP (+ = the market moved him earlier after the pick; section 13's sign).
- **Bands:** top 12 / 36 / 60 / full field, by the player's closing ADP rank on the slate (for T4, by his ETR rank).
- **Comparisons are slate-clustered:**
  - per slate, group A's rate minus group B's, with both groups taken from the same contests and, where stated, the
    same time bucket;
  - the mean of per-slate differences ± SE;
  - k of n slates (A higher, lower, tied).
- **Primary metric:** top-1% rate. Finish percentile and payout per entry are reported beside it.
- **Tags:**
  - **PROVEN:** primary difference beyond 2 SE and the same way on most non-tied slates;
  - **DIRECTIONAL:** same way on 60%+ of non-tied slates;
  - **NOISE:** otherwise.
  - A verdict comes from the primary metric. If the finish percentile disagrees, that's said.

## Section 4: CLV

1. **Mean CLV per pick:** ours, the field's and the Top 1%'s, by band and by time bucket (per-slate means ± SE).
2. **The field's CLV Q4 share (section 13's team-level quartile) by time bucket:** how much of CLV Q4 is just drafting
   early.
3. **Within each time bucket:** CLV Q4 teams vs the rest, on top-1% rate (does CLV still separate once time is fixed?).
4. **Our CLV Q4 gap, decomposed:**
   - Expected ours = the field's CLV Q4 rate in each bucket × our time mix.
   - Time mix explains (field − expected); our within-bucket choices explain (expected − ours).

## Section 5: when we draft

1. **Time mix (share of teams per bucket):** ours, the field's, the Top 1%'s.
2. **The field by bucket:** top-1% rate, finish and payout (bucket vs the other buckets, slate-clustered).
3. **Ours by bucket:** top-1% rate, finish and payout, against the field in the same bucket.

## T1: morning optionality

- **News-optional player X in a team, at the team's matched snapshot:**
  - a teammate C has ADP ≤ 36 and Underdog's tag Questionable or Doubtful in that snapshot;
  - X's at-pick ADP is past round 3 (> 3 × pod size).
- **Test:** early teams (8h+) holding at least one X vs early teams without, same contests.
  - Mid-bucket teams are reported beside.
  - It's split by whether C sat (no minutes in the daily record) or played.
- **Downside rate:**
  - X DNP (no minutes), or a dud (points under the 25th percentile of the night's players in his ADP round band);
  - against the same rate for every pick past round 3 in early teams.
- **Prediction (the operator's theory):** early teams with X beat early teams without.

## T2: don't chase risers late

- **Event:**
  - a core player C (ADP ≤ 36 in the base snapshot, the latest at least 8h before lock) is tagged Out or leaves the ADP
    table in a later snapshot that is at least 1h before lock;
  - he had no Out tag in the base snapshot;
  - he didn't play (no minutes in the daily record).
- **Riser R:** C's teammate with the largest ADP drop from the snapshot before the news to the close, if 3+ picks.
- **After-news teams:** the tied set starts at or after the news snapshot.
- **Tests:**
  - after-news teams with R vs after-news teams without R (same contests);
  - R-holders drafted before the news vs R-holders after it.
- **Chase cost:**
  - R's at-pick ADP in after-news teams, minus his pre-news ADP;
  - the same, minus his closing ADP.
  - The pick actually spent isn't in the export. At-pick ADP is the market's price at that moment.
- **Prediction:** after-news takers of R trail after-news skippers, and the cheap (before-news) R-holders beat the
  chasers.

## T3: fallers late

- **Faller F:**
  - ADP at close is 3+ picks later than in the base snapshot;
  - ETR's last-upload rank is at or above its first-upload rank (held or rose);
  - not tagged Out or Doubtful at the close;
  - only slates with both ETR uploads.
- **Test:** late teams (under 3h) holding at least one F vs late teams without, same contests.
- **Prediction:** late teams with F do better.

## T4: the ETR-rank vs ADP gap at pick time

- **ETR rank at pick time:**
  - a pick made before ETR's first upload (meta.json `etr_first.at`) has none;
  - from the first upload to the last, the first upload's rank;
  - after the last, the last upload's rank.
  - Rank is among the slate's players with an ETR number. Uploads between the first and last aren't on file and are
    ignored.
- **The gap:** at-pick ADP − ETR rank. A large gap is 10+ (ETR ranks him 10+ spots ahead of his price).
- **Test:** teams holding at least one large-gap pick vs teams without, same contests and same bucket. It's reported per
  bucket (is a late-day gap a trap?) and by the gap player's ETR band.
- **What can't be tested:** whether he was taken at or near his ETR rank. Pick slots aren't in the export, and the
  order within a pod is only estimated from at-pick ADP.
- **Prediction:** large-gap teams do better, and less so late.

## Not changed by results

Buckets, thresholds (Q/D tag, ADP ≤ 36, round 3, 3-pick moves, gap 10), the matching tolerances and the primary metric
are fixed here. Any other cut is labelled post-hoc.
