#!/bin/sh
# A key held steady stays held (sa_steady_test.c), on the X68 HE's scan and on
# the MAD Light 60 HE's. WIRING=ml2 / x68: only that one; LONG=1: all of it
set -e
T=$(dirname "$0")
for W in ${WIRING:-x68 ml2}; do
  echo "$W:"
  WIRING=$W TEST=sa_steady_test OUT=${OUT:-/tmp/sa_steady}/$W \
    sh "$T/sa_shift_run.sh"
done
