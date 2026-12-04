#!/usr/bin/env bash
# Model-check every TLA+ configuration in spec/tla and assert its expected
# outcome. Exits non-zero if any configuration does not behave as expected.
#
#   scripts/tlc.sh            # all configurations
#   scripts/tlc.sh pipeline   # only the named ones
#
# TLC metadata goes to a temp dir (-metadir) and no trace-explorer specs are
# generated (-noGenerateSpecTE), so nothing is written inside the repository.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SPEC="$ROOT/spec/tla"
JAR="${TLA2TOOLS_JAR:-/opt/tla/tla2tools.jar}"
WORKERS="${TLC_WORKERS:-auto}"

# name, module (.tla + .cfg), expected outcome, TLC workers (gridlock uses one
# worker so breadth-first search reports the shortest counterexample).
CONFIGS=(
  "pipeline         MCPipeline          pass      $WORKERS"
  "gridlock         MCGridlock          deadlock  1"
  "reconfig         MCReconfig          pass      $WORKERS"
  "leaderboard      MCLeaderboard       pass      $WORKERS"
  "leaderboard-live MCLeaderboardLive   pass      $WORKERS"
)

work="$(mktemp -d "${TMPDIR:-/tmp}/tlc.XXXXXX")"
trap 'rm -rf "$work"' EXIT

failed=0
for entry in "${CONFIGS[@]}"; do
  read -r name module expected workers <<<"$entry"
  if [ "$#" -gt 0 ] && [[ " $* " != *" $name "* ]]; then continue; fi
  log="$work/$name.log"
  start=$(date +%s)
  (cd "$SPEC" && java -XX:+UseParallelGC -cp "$JAR" tlc2.TLC \
      -workers "$workers" -noGenerateSpecTE -metadir "$work/$name.states" \
      -config "$module.cfg" "$module.tla") >"$log" 2>&1
  code=$?
  secs=$(( $(date +%s) - start ))
  states="$(grep -Eo '[0-9]+ distinct states found' "$log" | tail -1 | grep -Eo '^[0-9]+')"

  case "$expected" in
    pass)
      if [ "$code" -eq 0 ] && grep -q "Model checking completed. No error has been found." "$log"; then
        outcome="ok: passed"
      else
        outcome="FAIL: expected a pass (TLC exit $code)"
      fi ;;
    deadlock)
      # TLC exit code 11 = deadlock; it must be the deadlock, not some other error
      if [ "$code" -eq 11 ] && grep -q "^Error: Deadlock reached." "$log"; then
        len="$(grep -Eo '^State [0-9]+:' "$log" | tail -1 | grep -Eo '[0-9]+')"
        outcome="ok: deadlock found as expected (counterexample: $len states)"
      else
        outcome="FAIL: expected TLC to report a deadlock (TLC exit $code)"
      fi ;;
  esac
  printf '%-17s %-19s %8s states %5ss   %s\n' "$name" "$module.cfg" "${states:-?}" "$secs" "$outcome"
  if [[ "$outcome" == FAIL* ]]; then
    failed=1
    { grep -m5 '^Error' "$log"; echo '...'; grep -v '^Picked up' "$log" | tail -25; } | sed 's/^/    | /'
  fi
done

if [ "$failed" -ne 0 ]; then
  echo "tlc.sh: some configurations did not behave as expected" >&2
  exit 1
fi
echo "tlc.sh: all configurations behaved as expected"
