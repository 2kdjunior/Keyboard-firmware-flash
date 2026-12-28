#!/bin/sh
# Every edge while every sensor moves at once (sa_edges_test.c), on the PC: the
# real key pipeline on the scans of the X68 HE and the MAD Light 60 HE.
# Arguments: [quick|full] [seed]; WIRING=ml2 or x68 for one of them; KIND,
# PART, SHOW, SD, LIVE as in the test; MATRIX=another matrix.c
set -e
T=$(dirname "$0")
OUT=${OUT:-/tmp/sa_edges}
bad=0
for w in ${WIRING:-x68 ml2}; do
  WIRING=$w OUT="$OUT/$w" TEST=sa_edges_test BUILD_ONLY=1 sh "$T/sa_live_run.sh"
  echo "== $w"
  WIRING=$w "$OUT/$w/sa_edges_test" "${1:-quick}" "${2:-1}" || bad=1
done
exit $bad
