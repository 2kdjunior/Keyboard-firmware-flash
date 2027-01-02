#!/bin/sh
# Host test of the on-keyboard floor verdict (src/soul_floor.c).
set -e
cd "$(dirname "$0")/../../.."
OUT=${OUT:-/tmp/floor_test}
mkdir -p "$OUT"
cc -std=c11 -O2 -Wall -Wextra -Werror -Wconversion -DSOUL_FLOOR_HOST \
  -Ifw/include -c fw/src/soul_floor.c -o "$OUT/soul_floor.o"
cc -std=c11 -O2 -Wall -Wextra -Werror -Wconversion -DSOUL_FLOOR_HOST \
  -Ifw/include fw/tests/floor/test_floor.c "$OUT/soul_floor.o" -o "$OUT/test_floor"
"$OUT/test_floor"
