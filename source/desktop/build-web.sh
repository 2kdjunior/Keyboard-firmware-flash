#!/bin/sh
# Copy the app pages and the current firmware file into web/ for the program
set -e
cd "$(dirname "$0")"
rm -rf web && mkdir -p web/firmware
cp ../app/index.html ../app/icon.svg ../app/icon.png ../app/protocol.mjs ../app/fake.mjs ../app/board.js ../app/devices.mjs ../app/flasher.mjs ../app/stock.mjs ../app/fwcheck.mjs ../app/xz.mjs ../app/boardread.mjs ../app/boardpatch.mjs web/
mkdir -p web/firmware/soul-v1 && cp ../app/firmware/soul-v1/*.bin web/firmware/soul-v1/
cp ../build/mad68he-limited/mad68he-limited-v2.06.bin web/firmware/Soul68HE-v2.06.bin
