#!/bin/sh
# Build and run the key path PC test (keys_test.c): layout, hid, the commands,
# the settings in flash and Soul on a pretend board and USB host (no
# hardware). Needs TinyUSB's headers: DEPS (default ../deps, as build.py) or
# TINYUSB pointing at its src folder.
set -e
cd "$(dirname "$0")/../../.."
T=fw/tests/keys
TINYUSB=${TINYUSB:-${DEPS:-../deps}/tinyusb/src}
[ -f "$TINYUSB/class/hid/hid.h" ] || { echo "no TinyUSB in $TINYUSB (set DEPS or TINYUSB)"; exit 1; }
OUT=${OUT:-/tmp/keys_test}
mkdir -p "$OUT"
for f in soul soul_live soul_events eeconfig layout advanced_keys \
         deferred_actions keycodes hid commands wear_leveling crc32; do
  cc ${CFLAGS:-} -O1 -g -std=gnu17 -w -include $T/config.h -I $T -I fw/include \
    -I "$TINYUSB" -I core -c fw/src/$f.c -o "$OUT/$f.o"
done
for f in core/soul_core.c $T/keys_fake.c $T/keys_test.c; do
  cc ${CFLAGS:-} -O1 -g -std=gnu17 -include $T/config.h -I $T -I fw/include \
    -I "$TINYUSB" -I core -c "$f" -o "$OUT/$(basename "$f" .c).o"
done
cc ${CFLAGS:-} "$OUT"/*.o -o "$OUT/keys_test"
"$OUT/keys_test"
