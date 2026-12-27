#!/bin/sh
# PC tests of the Soul Instant 68 talker: sh run.sh [build/soul-instant/firmware.elf]
set -e
cd "$(dirname "$0")"
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
gcc -O2 -Wall -Wextra -Werror -fsanitize=undefined -I../../../include core_test.c -o "$t/core_test"
"$t/core_test"
elf=${1:-../../../../build/soul-instant/firmware.elf}
if [ -f "$elf" ]; then python3 instant_emu.py "$elf"; fi
