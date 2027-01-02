#!/bin/sh
# Quiet keys (r7) against the same pipeline without them: the same random
# play in both builds, every press and let-go compared (sa_quiet_test.c).
# Arguments: [first case] [cases] [scans a case]
#
# EXACT=1: the two background statistics (a key's noise, its rest) are taken
# at the same scans as without quiet keys, so that every press and let-go has
# to come out the same (else it fails): this is the test of the quiet range
# itself. What it is held against is the same file in which no key is ever
# quiet, not a build without MATRIX_QUIET_KEYS: since 3.1.1 that one also has
# no common movement that goes into the rests. Without EXACT, the build as it
# is on the board: those statistics come from other scans and may end a count
# apart, and with them now and then a press by a scan.
set -e
cd "$(dirname "$0")/../../../.."
OUT=${OUT:-/tmp/sa_quiet}
mkdir -p "$OUT/q0" "$OUT/q1"
T=fw/keyboards/soul-at32/tests
for f in fw/src/soul_at32.c fw/src/soul_rescue.c fw/src/soul_wiring.c \
         fw/src/soul_finder.c $T/sa_universal_board.c; do
  cc -O2 -g -DSA_HOST_TEST -I fw/include -c "$f" -o "$OUT/$(basename "$f" .c).o"
done
MATRIX=${MATRIX:-fw/src/matrix.c}
if [ -n "${EXACT:-}" ]; then
  python3 - "$MATRIX" "$OUT/matrix.c" <<'EOF'
import sys
s = open(sys.argv[1]).read()
for a, b in (
    ("#define TRACK_KEYS_PER_FRAME 2", "#define TRACK_KEYS_PER_FRAME NUM_KEYS"),
    ("#define QUIET_NOISE_EVERY 8u", "#define QUIET_NOISE_EVERY 4u"),
    ("if (((i + noise) & (QUIET_NOISE_EVERY - 1)) == 0 &&", "if ("),
    ("(uint8_t)d, false, now_us, true);",
     "(uint8_t)d, false, now_us, ((i + noise) & (QUIET_NOISE_EVERY - 1)) == 0);"),
    ("  q->adc = QUIET_AWAKE;\n", "  q->adc = QUIET_AWAKE;\n#if defined(QUIET_NEVER)\n  return;\n#endif\n"),
):
    assert s.count(a) == 1, a
    s = s.replace(a, b)
open(sys.argv[2], "w").write(s)
EOF
  MATRIX=$OUT/matrix.c
fi
for q in 0 1; do
  D="-DHOLDS_LIT -DSOUL_SPEED_MIN_DT_US=200u"
  if [ $q = 0 ]; then
    [ -n "${EXACT:-}" ] && D="$D -DQUIET_NEVER" || D="$D -DMATRIX_NO_QUIET_KEYS"
  fi
  for f in "$MATRIX" fw/src/soul.c fw/src/soul_plus.c core/soul_core.c core/soul_rtp.c \
           fw/src/eeconfig.c fw/src/soul_live.c fw/src/soul_events.c fw/src/soul_floor.c fw/src/soul_rest.c \
           $T/sa_quiet_test.c; do
    cc ${CFLAGS:-} -O2 -g -std=gnu17 $D -include $T/sa_holds_config.h \
      -I fw/hardware/at32f405xx -I fw/keyboards/soul-at32 -I fw/include \
      -I core -I $T -c "$f" -o "$OUT/q$q/$(basename "$f" .c).o"
  done
  cc "$OUT"/*.o "$OUT"/q$q/*.o -Wl,--wrap=analog_read,--wrap=analog_task -lm \
    -o "$OUT/sa_quiet_$q"
  "$OUT/sa_quiet_$q" "$@" > "$OUT/$q.txt"
done
python3 $T/sa_quiet_compare.py ${EXACT:+--exact} "$OUT/0.txt" "$OUT/1.txt"
