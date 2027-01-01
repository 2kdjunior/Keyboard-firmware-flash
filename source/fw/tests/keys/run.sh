#!/bin/sh
# Build and run the key path PC test (keys_test.c): layout, hid, the commands,
# the settings in flash and Soul on a pretend board and USB host (no
# hardware). Needs TinyUSB's headers: DEPS (default ../deps, as build.py) or
# TINYUSB pointing at its src folder.
set -e
SELF=$(cd "$(dirname "$0")" && pwd)/run.sh
cd "$(dirname "$SELF")/../../.."
T=fw/tests/keys
TINYUSB=${TINYUSB:-${DEPS:-../deps}/tinyusb/src}
[ -f "$TINYUSB/class/hid/hid.h" ] || { echo "no TinyUSB in $TINYUSB (set DEPS or TINYUSB)"; exit 1; }
OUT=${OUT:-/tmp/keys_test}
mkdir -p "$OUT"
# Two builds: the main loop alone (every keyboard), and reports from the
# middle of a scan (r7, MATRIX_CHANGE_HOOK: the MAD Light 60 HE)
if [ -z "$HOOK" ]; then
  HOOK=0 sh "$SELF"
  HOOK=1 OUT="$OUT/hook" CFLAGS="$CFLAGS -DMATRIX_CHANGE_HOOK=1" sh "$SELF"
  # ... and with the second keyboard lane built in (soul_lanes.h): the same
  # tests with it off, then lanes_test.c
  HOOK=2 OUT="$OUT/lanes" CFLAGS="$CFLAGS -DMATRIX_CHANGE_HOOK=1 -DSOUL_TWO_LANES=1" exec sh "$SELF"
fi
for f in soul soul_live soul_events eeconfig layout advanced_keys \
         deferred_actions keycodes hid commands wear_leveling crc32 soul_lanes \
         soul_plus soul_floor; do
  cc ${CFLAGS:-} -O1 -g -std=gnu17 -w -include $T/config.h -I $T -I fw/include \
    -I "$TINYUSB" -I core -c fw/src/$f.c -o "$OUT/$f.o"
done
for f in core/soul_core.c core/soul_rtp.c $T/keys_fake.c $T/keys_test.c; do
  cc ${CFLAGS:-} -O1 -g -std=gnu17 -include $T/config.h -I $T -I fw/include \
    -I "$TINYUSB" -I core -c "$f" -o "$OUT/$(basename "$f" .c).o"
done
rm -f "$OUT/lanes_test.o" "$OUT/fuzz_test.o"
cc ${CFLAGS:-} "$OUT"/*.o -o "$OUT/keys_test"
"$OUT/keys_test"
if [ "$HOOK" != 2 ]; then
  # ... and random keys, SOCD pairs and polls (fuzz_test.c)
  cc ${CFLAGS:-} -O1 -g -std=gnu17 -include $T/config.h -I $T -I fw/include \
    -I "$TINYUSB" -I core -c $T/fuzz_test.c -o "$OUT/fuzz_test.o"
  mv "$OUT/keys_test.o" "$OUT/keys_test.old"
  cc ${CFLAGS:-} "$OUT"/*.o -o "$OUT/fuzz_test"
  rm "$OUT/fuzz_test.o"
  "$OUT/fuzz_test" ${ROUNDS:-300}
  exit
fi
cc ${CFLAGS:-} -O1 -g -std=gnu17 -include $T/config.h -I $T -I fw/include \
  -I "$TINYUSB" -I core -c $T/lanes_test.c -o "$OUT/lanes_test.o"
rm "$OUT/keys_test.o"
cc ${CFLAGS:-} "$OUT"/*.o -o "$OUT/lanes_test"
"$OUT/lanes_test"
