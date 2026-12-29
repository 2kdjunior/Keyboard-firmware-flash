#!/bin/sh
# KNOWN TO FAIL: faults of Rapid Trigger + (4.1) that are not mended yet,
# each as its smallest case in the real key pipeline on the PC
# (sa_rtplus_faults_test.c). tools/test_all.py lists it as
# host/sa_rtplus_faults, which fails until they are mended.
# Arguments: [seed]; WIRING= as sa_live_run.sh (ml2 unless said)
set -e
export TEST=sa_rtplus_faults_test WIRING="${WIRING:-ml2}"
exec sh "$(dirname "$0")/sa_live_run.sh" "$@"
