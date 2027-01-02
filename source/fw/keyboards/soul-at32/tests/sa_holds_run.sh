#!/bin/sh
# Build and run the phantom-hold PC test (sa_holds_test.c): Soul AT32's scan
# on the pretend Attack Shark X68 HE (built like sa_universal_test), and the
# real key pipeline (matrix.c, soul.c, core/soul_core.c, eeconfig.c; live
# learning and the event log in the lit / updater build) built
# with the Soul AT32 settings layout (sa_holds_config.h). Extra arguments go
# to the test ("explore" prints every case).
set -e
cd "$(dirname "$0")/../../../.."
OUT=${OUT:-/tmp/sa_holds}
mkdir -p "$OUT/p0" "$OUT/p1"
T=fw/keyboards/soul-at32/tests
for f in fw/src/soul_at32.c fw/src/soul_rescue.c fw/src/soul_wiring.c \
         fw/src/soul_finder.c $T/sa_universal_board.c; do
  cc ${CFLAGS:-} -O1 -g -DSA_HOST_TEST -I fw/include -c "$f" \
    -o "$OUT/$(basename "$f" .c).o"
done
for lit in 0 1; do
  D=""
  [ $lit = 1 ] && D="-DHOLDS_LIT"
  for f in fw/src/matrix.c fw/src/soul.c fw/src/soul_plus.c core/soul_core.c core/soul_rtp.c fw/src/eeconfig.c \
           fw/src/soul_live.c fw/src/soul_events.c fw/src/soul_floor.c fw/src/soul_rest.c \
           $T/sa_holds_test.c; do
    cc ${CFLAGS:-} -O1 -g -std=gnu17 $D -include $T/sa_holds_config.h \
      -I fw/hardware/at32f405xx -I fw/keyboards/soul-at32 -I fw/include \
      -I core -I $T -c "$f" -o "$OUT/p$lit/$(basename "$f" .c).o"
  done
done
cc "$OUT"/*.o "$OUT"/p0/*.o -o "$OUT/sa_holds_test"
cc "$OUT"/*.o "$OUT"/p1/*.o -o "$OUT/sa_holds_test_lit"
"$OUT/sa_holds_test" "$@"
"$OUT/sa_holds_test_lit" "$@"
