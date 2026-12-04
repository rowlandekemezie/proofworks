#!/usr/bin/env bash
# Differential test: Lean oracle (flowcheck) vs the TypeScript reference (flow.ts).
#
# Phase 1 replays test/edge-cases.txt (odd whitespace, huge numbers, bad
# tokens, ...) through flow.ts's own parseMicro/apply/canonical and flowcheck.
# Phase 2: for every seed, generate COUNT traces of STEPS random micro-steps with
#   node scripts/gen-flow-traces.mts <dir> <count> <steps> <seed>
# (lines: `<micro>\t<expected>`), feed the first column of each trace to
# flowcheck, and require every output line to equal the second column byte for
# byte. Exits non-zero on the first mismatch and prints it.
#
# Usage: ./difftest.sh [count] [steps] [seed...]     (defaults: 200 400 1 2 3 4 5)
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/.." && pwd)"
count="${1:-200}"
steps="${2:-400}"
shift $(( $# > 2 ? 2 : $# ))
seeds=("$@")
[ ${#seeds[@]} -eq 0 ] && seeds=(1 2 3 4 5)

oracle="$here/.lake/build/bin/flowcheck"
(cd "$here" && lake build flowcheck >/dev/null)

work="$(mktemp -d "${TMPDIR:-/tmp}/proofworks-difftest.XXXXXX")"
trap 'rm -rf "$work"' EXIT

# Phase 1: hand-written parser/guard edge cases, flow.ts itself (via
# test/ts-oracle.mts: parseMicro + apply + canonical) vs flowcheck.
node "$here/test/ts-oracle.mts" < "$here/test/edge-cases.txt" > "$work/edge-expected.txt"
"$oracle" < "$here/test/edge-cases.txt" > "$work/edge-actual.txt"
if ! cmp -s "$work/edge-expected.txt" "$work/edge-actual.txt"; then
  echo "MISMATCH on test/edge-cases.txt (flow.ts vs flowcheck):" >&2
  diff "$work/edge-expected.txt" "$work/edge-actual.txt" | head -20 >&2
  exit 1
fi
echo "edge cases: $(wc -l < "$work/edge-expected.txt") lines OK"

# Phase 2: generated random traces.
traces=0
lines=0
for seed in "${seeds[@]}"; do
  dir="$work/seed-$seed"
  node "$root/scripts/gen-flow-traces.mts" "$dir" "$count" "$steps" "$seed" >/dev/null
  for trace in "$dir"/trace-*.txt; do
    cut -f1 "$trace" > "$work/in.txt"
    cut -f2- "$trace" > "$work/expected.txt"
    "$oracle" < "$work/in.txt" > "$work/actual.txt"
    if ! cmp -s "$work/expected.txt" "$work/actual.txt"; then
      echo "MISMATCH in seed $seed, $(basename "$trace")" >&2
      n=$(cmp "$work/expected.txt" "$work/actual.txt" 2>/dev/null | sed -n 's/.* line \([0-9]*\).*/\1/p' || true)
      if [ -z "$n" ]; then
        # one file is a prefix of the other
        e=$(wc -l < "$work/expected.txt"); a=$(wc -l < "$work/actual.txt")
        echo "expected $e lines, got $a" >&2
        n=$(( (e < a ? e : a) + 1 ))
      fi
      echo "line $n" >&2
      echo "  micro:    $(sed -n "${n}p" "$work/in.txt")" >&2
      echo "  expected: $(sed -n "${n}p" "$work/expected.txt")" >&2
      echo "  actual:   $(sed -n "${n}p" "$work/actual.txt")" >&2
      if [ "$n" -gt 1 ]; then
        echo "  previous: $(sed -n "$((n - 1))p" "$work/expected.txt")" >&2
      fi
      exit 1
    fi
    traces=$((traces + 1))
    lines=$((lines + $(wc -l < "$work/expected.txt")))
  done
  echo "seed $seed: $count traces x $steps steps OK"
done
echo "difftest passed: $traces traces, $lines lines compared byte-for-byte across seeds ${seeds[*]}"
