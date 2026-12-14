#!/bin/sh
# Copy the app pages and the current firmware file into web/ for the program
set -e
cd "$(dirname "$0")"
rm -rf web && mkdir -p web/firmware
cp ../app/index.html ../app/protocol.mjs ../app/fake.mjs ../app/board.js ../app/devices.mjs ../app/flasher.mjs ../app/stock.mjs ../app/fwcheck.mjs web/
cp ../build/mad68he-limited/mad68he-limited-v2.04.bin web/firmware/Soul68HE-v2.04.bin
