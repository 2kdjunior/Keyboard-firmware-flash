#!/bin/sh
# Build and run the universal key finder PC test (no hardware).
set -e
cd "$(dirname "$0")/../../.."
cc ${CFLAGS:-} -std=c11 -Wall -Wextra -O1 -g -I fw/include \
  fw/src/soul_wiring.c fw/src/soul_finder.c \
  fw/tests/finder/fake.c fw/tests/finder/finder_test.c -o /tmp/sw_finder_test
/tmp/sw_finder_test
