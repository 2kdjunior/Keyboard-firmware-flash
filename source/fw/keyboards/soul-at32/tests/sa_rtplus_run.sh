#!/bin/sh
# Rapid Trigger + (4.0, 4.1) on the PC: the real key pipeline, the same taps
# on the same key with and without its flag (sa_rtplus_test.c).
# Arguments: [taps a part] [seed]; WIRING= as sa_live_run.sh (ml2 unless
# said); SHOW=1 every tap; LED= the lights' step, counts; SD= the noise;
# STIFF=0 without 4.1's floors that give too little, STIFF=1 only those
set -e
export TEST=sa_rtplus_test WIRING="${WIRING:-ml2}"
exec sh "$(dirname "$0")/sa_live_run.sh" "$@"
