#!/bin/sh
# Every sensor moves at once and stays there (sa_shift_test.c), on the PC: the
# real key pipeline as the RongYuan build has it, on the X68 HE's scan.
# WIRING=ml2 for the MAD Light 60 HE's; MATRIX=another matrix.c; TEST=another
# test of the same (sa_steady_test); BUILD_ONLY=1. Arguments go to the test:
# "hands 1 24" is only hands, a book and lights that breathe, seeds 1 to 24
set -e
cd "$(dirname "$0")/../../../.."
OUT=${OUT:-/tmp/${TEST:-sa_shift}}
export WIRING=${WIRING:-x68}
mkdir -p "$OUT/p"
T=fw/keyboards/soul-at32/tests
for f in fw/src/soul_at32.c fw/src/soul_rescue.c fw/src/soul_wiring.c \
         fw/src/soul_finder.c $T/sa_universal_board.c; do
  cc -O2 -g -DSA_HOST_TEST -I fw/include -c "$f" -o "$OUT/$(basename "$f" .c).o"
done
F2=1200 SF=8
[ "$WIRING" = ml2 ] && F2=223 SF=25
# (as sa_live_run.sh)
D="-DHOLDS_LIT -DSOUL_SPEED_MIN_DT_US=200u -DMATRIX_FILTER2=$F2 \
  -DMATRIX_CHANGE_HOOK=1 -DMATRIX_BOTTOM_OUT_SETTLE_FRAMES=$SF -DMATRIX_LIVE=1 \
  -DMATRIX_FRAME_EMA_EXPONENT=3 -DMATRIX_FRAME_EMA_FAST_DELTA=64 \
  -DANALOG_HAS_COLUMN_SEQ=1 -DANALOG_HAS_FRAME_COUNT=1 -DANALOG_HAS_LIVE=1"
for f in ${MATRIX:-fw/src/matrix.c} fw/src/soul.c fw/src/soul_plus.c core/soul_core.c core/soul_rtp.c fw/src/eeconfig.c \
         fw/src/soul_live.c fw/src/soul_events.c fw/src/soul_floor.c fw/src/soul_rest.c $T/${TEST:-sa_shift_test}.c; do
  cc ${CFLAGS:-} -O2 -g -std=gnu17 $D -include $T/sa_holds_config.h \
    -I fw/hardware/at32f405xx -I fw/keyboards/soul-at32 -I fw/include \
    -I core -I $T -c "$f" -o "$OUT/p/$(basename "$f" .c).o"
done
cc "$OUT"/*.o "$OUT"/p/*.o -Wl,--wrap=analog_read,--wrap=analog_task -lm \
  -o "$OUT/${TEST:-sa_shift_test}"
[ -n "${BUILD_ONLY:-}" ] || "$OUT/${TEST:-sa_shift_test}" "$@"
