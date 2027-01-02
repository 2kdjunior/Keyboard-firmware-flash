#!/bin/sh
# Build and run boards_test.c for one keyboard: its config.h, its scan time.
#   sh fw/tests/boards/run.sh KEYBOARD SCAN_US KEYS COLUMNS [-D...]
# NOISE (counts, sd) and TRAVEL (counts) of the made-up sensors: environment.
set -e
cd "$(dirname "$0")/../../.."
KB=$1 US=$2 KEYS=$3 COLS=$4
shift 4
T=fw/tests/boards
OUT=${OUT:-/tmp/boards_test}/$KB-$US
mkdir -p "$OUT"
python3 $T/flags.py . "$KB" > "$OUT/config.h" 2> "$OUT/flags.log"
DRIVER=$(python3 -c "import json;print(json.load(open('fw/keyboards/$KB/keyboard.json'))['hardware']['driver'])")
for f in fw/src/matrix.c fw/src/soul.c fw/src/soul_plus.c core/soul_core.c core/soul_rtp.c fw/src/eeconfig.c \
         fw/src/soul_live.c fw/src/soul_events.c fw/src/soul_floor.c fw/src/soul_rest.c $T/boards_test.c; do
  cc ${CFLAGS:-} -O1 -g -std=gnu17 -w -DKEYS=$KEYS \
    -DCOLUMNS=$COLS -DSCAN_US=$US -DNOISE=${NOISE:-3} -DTRAVEL=${TRAVEL:-700} \
    "$@" -include "$OUT/config.h" -I fw/hardware/$DRIVER -I fw/keyboards/$KB \
    -I fw/include -I core -c "$f" -o "$OUT/$(basename "$f" .c).o"
done
cc "$OUT"/*.o -lm -o "$OUT/boards_test"
"$OUT/boards_test" ${SECS:-40}
