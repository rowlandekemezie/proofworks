#!/usr/bin/env bash
# Validate recorded flow traces against spec/tla/Flow.tla with TLC.
#
#   scripts/check-traces.sh <trace-file-or-dir>...
#
# Converts the traces to TLA+ (scripts/trace2tla.mjs) and runs TLC on
# spec/tla/FlowTrace.tla, all traces in one run (inputs above
# TRACE_BATCH_STEPS steps, default 30000, are split into several runs to bound
# TLC's memory). Exits 0 iff every trace is accepted; otherwise prints the
# trace file and step of each rejection, first one first, and exits 1.
# Everything is generated in a temp dir; nothing is written to the repository.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
JAR="${TLA2TOOLS_JAR:-/opt/tla/tla2tools.jar}"

if [ "$#" -eq 0 ]; then
  echo "usage: $0 <trace-file-or-dir>..." >&2
  exit 2
fi

work="$(mktemp -d "${TMPDIR:-/tmp}/flowtrace.XXXXXX")"
trap '[ -n "${KEEP_WORK:-}" ] || rm -rf "$work"' EXIT

node "$ROOT/scripts/trace2tla.mjs" convert --batch-steps "${TRACE_BATCH_STEPS:-30000}" "$work" "$@"

start=$(date +%s)
for batch in "$work"/batch-*; do
  cp "$ROOT/spec/tla/Flow.tla" "$ROOT/spec/tla/FlowTrace.tla" "$ROOT/spec/tla/FlowTrace.cfg" "$batch/"
  set +e
  (cd "$batch" && java -XX:+UseParallelGC -Xss16m ${TLC_JAVA_OPTS:-} -cp "$JAR" tlc2.TLC \
      -workers "${TLC_WORKERS:-1}" -noGenerateSpecTE -metadir "$batch/states" \
      -config FlowTrace.cfg FlowTrace.tla) > "$batch/tlc.log" 2>&1
  echo $? > "$batch/tlc.exit"
  set -e
done
echo "TLC finished in $(( $(date +%s) - start ))s"

node "$ROOT/scripts/trace2tla.mjs" report "$work"
