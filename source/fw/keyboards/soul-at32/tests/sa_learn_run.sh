#!/bin/bash
# PC test of the learnt settle (src/soul_at32.c "Learnt settle"): sa_learn_test.c
#   bash fw/keyboards/soul-at32/tests/sa_learn_run.sh [boards a kind]
set -e
cd "$(dirname "$0")/../../../.."
OUT=${OUT:-/tmp/sa_learn}
rm -rf "$OUT"
mkdir -p "$OUT/inc/hardware"
# The little of the firmware's headers soul_at32.c needs (the types are in the test)
for f in common.h eeconfig.h matrix.h soul.h wear_leveling.h hardware/hardware.h; do
  echo '#include "sa_learn_test.h"' > "$OUT/inc/$f"
done
cc ${CFLAGS:-} -O2 -g -std=gnu17 -Wall -Wno-unused-function -I "$OUT/inc" -I fw/include \
  -I fw/keyboards/soul-at32/tests fw/keyboards/soul-at32/tests/sa_learn_test.c \
  fw/src/soul_wiring.c -lm -o "$OUT/sa_learn_test"
"$OUT/sa_learn_test" "$@"
