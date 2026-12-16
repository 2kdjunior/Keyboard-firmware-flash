#!/bin/sh
# Copy the app pages and the current firmware file into web/ for the program
set -e
cd "$(dirname "$0")"
rm -rf web && mkdir -p web/firmware
cp ../app/index.html ../app/icon.svg ../app/icon.png ../app/protocol.mjs ../app/fake.mjs ../app/ui208.mjs ../app/games.mjs ../app/travel.mjs ../app/calib.mjs ../app/presets.mjs ../app/guard.mjs ../app/share.mjs ../app/watcher.mjs ../app/board.js ../app/devices.mjs ../app/flasher.mjs ../app/stock.mjs ../app/fwcheck.mjs ../app/xz.mjs ../app/boardread.mjs ../app/boardpatch.mjs ../app/dfu.mjs ../app/at32block.mjs ../app/at32finder.mjs ../app/at32layouts.mjs ../app/at32ui.mjs ../app/casefree.mjs ../app/casefreeui.mjs ../app/ry_models.mjs ../app/keychronui.mjs ../app/keychron_models.mjs web/
# Chip fingerprint for firmware files, and the send guard (never sends a forbidden command)
cp ../app/chipid.mjs ../app/sendguard.mjs web/
# Geist fonts (SIL Open Font License) so the pages look the same offline
mkdir -p web/fonts && cp ../app/fonts/*.woff2 ../app/fonts/OFL-Geist.txt web/fonts/
mkdir -p web/firmware/soul-v1 && cp ../app/firmware/soul-v1/*.bin web/firmware/soul-v1/
cp ../app/firmware/Soul68HE-v2.09.bin web/firmware/Soul68HE-v2.09.bin
mkdir -p web/firmware/soul-at32 && cp ../app/firmware/soul-at32/*.bin web/firmware/soul-at32/
# Soul for Keychron / Lemokey HE (STM32F401), once built
if ls ../app/firmware/keychron/*.bin >/dev/null 2>&1; then mkdir -p web/firmware/keychron && cp ../app/firmware/keychron/*.bin web/firmware/keychron/; fi
# NuPhy Air75 HE, no case opening (beta): its page module and the Soul build once it exists
cp ../app/nuphy.mjs ../app/nuphyui.mjs web/
if ls ../app/firmware/nuphy/*.bin >/dev/null 2>&1; then mkdir -p web/firmware/nuphy && cp ../app/firmware/nuphy/*.bin web/firmware/nuphy/; fi
