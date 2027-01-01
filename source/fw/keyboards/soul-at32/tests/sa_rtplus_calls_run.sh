#!/bin/sh
# Rapid Trigger + (4.1): a forget, and the learning lock, while a pressure
# let-go is being checked, in the real key pipeline on the PC
# (sa_rtplus_calls_test.c).
# Arguments: [seed]; WIRING= as sa_live_run.sh (ml2 unless said)
set -e
export TEST=sa_rtplus_calls_test WIRING="${WIRING:-ml2}"
exec sh "$(dirname "$0")/sa_live_run.sh" "$@"
