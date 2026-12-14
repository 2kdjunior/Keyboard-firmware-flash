#!/bin/sh
# Build the Soul V1 firmware for every key count the program can fill in
# (python3 build.py -k soul-v1 --keys N) and copy the files the program ships
# into app/firmware/soul-v1/. The program picks the file for the keyboard's
# key count and fills in its board block (app/boardpatch.mjs).
set -e
cd "$(dirname "$0")/.."
MIN=${MIN:-56}
MAX=${MAX:-75}
mkdir -p app/firmware/soul-v1
rm -f app/firmware/soul-v1/*.bin
n=$MIN
while [ "$n" -le "$MAX" ]; do
  python3 build.py -k soul-v1 --keys "$n" > "/tmp/soul-v1-k$n.log" 2>&1 || { tail -20 "/tmp/soul-v1-k$n.log"; exit 1; }
  ver=$(python3 -c "import json;print(json.load(open('fw/keyboards/soul-v1/keyboard.json'))['_soul']['container']['version'])")
  cp "build/soul-v1-k$n/soul-v1-k$n-v$ver.bin" "app/firmware/soul-v1/soul-v1-k$n.bin"
  echo "k$n: $(grep -o 'FLASH: *[0-9]* B' "/tmp/soul-v1-k$n.log")"
  n=$((n + 1))
done
