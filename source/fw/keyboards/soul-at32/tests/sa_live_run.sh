#!/bin/sh
# Live read (r8) on the PC: the real key pipeline as the MAD Light 60 HE
# build has it, with and without live readings (sa_live_test.c).
# Arguments: [seconds per run] [seed]; SD=noise of a conversion, counts;
# SENSOR=k the switch's own curve, PICK=the one picked in the program (k x 8);
# TEST=sa_delay_test: where the delay is, sa_brush_test: touches that were not
# meant (their own arguments);
# LOCK=0 without the live reading in step with the PC (round 9);
# WIRING=fun60 / x68 the RongYuan boards' scans (fun60l, x68l: their settle
# learnt; OLD=1 the live readings of 1.18.0), m1v5 the one of its boards with
# multiplexers, w669, n32h, m480 those builds'; mad68, soul-v1 or a keyboard's
# folder (keychron-q1he-ansi): that build's own settings, scan and driver;
# MATRIX=another matrix.c; BUILD_ONLY=1; SRC=the source folder of another
# version: its firmware with the tests from here
set -e
cd "$(dirname "$0")/../../../.."
OUT=${OUT:-/tmp/${TEST:-sa_live}}
mkdir -p "$OUT/p"
rm -f "$OUT"/p/*.o # (another TEST='s)
T=$(pwd)/fw/keyboards/soul-at32/tests
cd "${SRC:-.}"
case "${WIRING:-ml2}" in ml2 | fun60* | x68* | slow | m1v5 | w669 | n32h | m480) ;; *)
  # Another board: its config.h and what scripts/make.py gives it
  KB=$WIRING
  [ "$KB" = mad68 ] && KB=mad68he-limited
  J=fw/keyboards/$KB/keyboard.json
  python3 fw/tests/boards/flags.py . "$KB" > "$OUT/config.h" 2> "$OUT/flags.log" ||
    { tail -n 3 "$OUT/flags.log" >&2; exit 1; }
  KEYS=$(python3 -c "import json;print(json.load(open('$J'))['keyboard']['num_keys'])")
  DRIVER=$(python3 -c "import json;print(json.load(open('$J'))['hardware']['driver'])")
  for f in ${MATRIX:-fw/src/matrix.c} fw/src/soul.c fw/src/soul_plus.c core/soul_core.c core/soul_rtp.c \
           fw/src/eeconfig.c fw/src/soul_live.c fw/src/soul_events.c fw/src/soul_floor.c fw/src/soul_rest.c \
           $T/${TEST:-sa_live_test}.c; do
    cc ${CFLAGS:-} -O2 -g -std=gnu17 -w -DLIVE_BOARD=1 -DLIVE_BOARD_KEYS=$KEYS \
      -include "$OUT/config.h" -I fw/hardware/$DRIVER -I fw/keyboards/$KB \
      -I fw/include -I core -I $T -c "$f" -o "$OUT/p/$(basename "$f" .c).o"
  done
  cc ${CFLAGS:-} "$OUT"/p/*.o -Wl,--wrap=analog_read,--wrap=analog_task -lm \
    -o "$OUT/${TEST:-sa_live_test}"
  [ -z "${BUILD_ONLY:-}" ] || exit 0
  exec "$OUT/${TEST:-sa_live_test}" "$@"
  ;;
esac
for f in fw/src/soul_at32.c fw/src/soul_rescue.c fw/src/soul_wiring.c \
         fw/src/soul_finder.c $T/sa_universal_board.c; do
  cc -O2 -g -DSA_HOST_TEST -I fw/include -c "$f" -o "$OUT/$(basename "$f" .c).o"
done
F2=223 SF=25
[ -n "${WIRING:-}" ] && [ "$WIRING" != ml2 ] && F2=1200 SF=8
# (what keyboards/soul-at32-ml2/config.h and its board_def.h define)
D="-DHOLDS_LIT -DSOUL_SPEED_MIN_DT_US=200u -DMATRIX_FILTER2=$F2 \
  -DMATRIX_CHANGE_HOOK=1 -DMATRIX_BOTTOM_OUT_SETTLE_FRAMES=$SF -DMATRIX_LIVE=1 \
  -DMATRIX_FRAME_EMA_EXPONENT=3 -DMATRIX_FRAME_EMA_FAST_DELTA=64 \
  -DANALOG_HAS_COLUMN_SEQ=1 -DANALOG_HAS_FRAME_COUNT=1 -DANALOG_HAS_LIVE=1"
case "${WIRING:-ml2}" in w669 | n32h | m480)
  D=$(echo "$D" | sed "s/FILTER2=1200/FILTER2=600/; s/-DSOUL_SPEED_MIN_DT_US=200u//") ;;
esac
# (soul-n32h, soul-m480: no lights that could pull at the sensors)
case "${WIRING:-ml2}" in n32h | m480)
  D=$(echo "$D" | sed "s/-DHOLDS_LIT/-DSOUL_AT32_VENDOR=2/") ;;
esac
case "${WIRING:-ml2}" in w669 | n32h | m480 | m1v5) D="$D -DANALOG_HAS_SCAN_US=1" ;; esac
# (keyboards/soul-at32-ry/config.h)
[ $F2 = 223 ] || D="$D -DMATRIX_RT_GUARD_SLOW=${GUARD:-6}"
# (A pretend PC that asks every 125 us)
case "${WIRING:-ml2}-${LOCK:-1}" in ml2-1 | m1v5-1 | w669-1)
  D="$D -DMATRIX_REPORT_FIRST=1 -DMATRIX_LIVE_POLL=1 -DSA_USB_LOCK=1" ;;
esac
for f in ${MATRIX:-fw/src/matrix.c} fw/src/soul.c fw/src/soul_plus.c core/soul_core.c core/soul_rtp.c fw/src/eeconfig.c \
         fw/src/soul_live.c fw/src/soul_events.c fw/src/soul_floor.c fw/src/soul_rest.c $T/${TEST:-sa_live_test}.c; do
  cc ${CFLAGS:-} -O2 -g -std=gnu17 $D -include $T/sa_holds_config.h \
    -I fw/hardware/at32f405xx -I fw/keyboards/soul-at32 -I fw/include \
    -I core -I $T -c "$f" -o "$OUT/p/$(basename "$f" .c).o"
done
cc ${CFLAGS:-} "$OUT"/*.o "$OUT"/p/*.o -Wl,--wrap=analog_read,--wrap=analog_task -lm \
  -o "$OUT/${TEST:-sa_live_test}"
[ -n "${BUILD_ONLY:-}" ] || "$OUT/${TEST:-sa_live_test}" "$@"
