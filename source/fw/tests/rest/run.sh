#!/bin/sh
# Host test of rest-trust on made-up rest records (include/soul_rest.h).
set -e
cd "$(dirname "$0")/../../.."
OUT=${OUT:-/tmp/rest_test}
mkdir -p "$OUT"
cc -std=c11 -O2 -Wall -Wextra -Werror -Wconversion \
  -Ifw/include fw/tests/rest/test_rest.c -o "$OUT/test_rest"
"$OUT/test_rest"
