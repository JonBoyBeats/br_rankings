# CI failure recorder (2026-12-12, the hub's swallow sort): source it at the top of a workflow step with CI_STEP set.
#   ci <command...>   runs the command; a non-zero exit is recorded (the step goes on, as `|| true` did)
#   ci_end <file.md>  at the step's end: no failures -> nothing; else a RED line per failure appended to <file.md>
#                     (a scorecard the step's commit carries), one ::error annotation each, and exit 1 (a red step;
#                     continue-on-error keeps the job going)
CI_FAILS="${RUNNER_TEMP:-/tmp}/ci_fails_${CI_STEP// /_}.txt"
: > "$CI_FAILS"
ci() { local rc=0; "$@" || rc=$?; [ $rc -eq 0 ] || echo "$* (exit $rc)" >> "$CI_FAILS"; return 0; }     # "|| rc=" keeps bash -e from stopping the step
ci_end() {
  [ -s "$CI_FAILS" ] || return 0
  { echo; echo "**RED: CI $(date -u +%FT%H:%MZ), step \"$CI_STEP\": $(wc -l < "$CI_FAILS") command(s) failed** (see the run's log):"
    sed 's/^/- /' "$CI_FAILS"; } >> "$1"
  while read -r l; do echo "::error title=$CI_STEP::$l"; done < "$CI_FAILS"
  exit 1
}
