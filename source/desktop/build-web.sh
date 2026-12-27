#!/bin/sh
# Copy the app pages and the current firmware file into web/ for the program
set -e
cd "$(dirname "$0")"
rm -rf web && mkdir -p web/firmware
# Every page module (app/*.mjs: each brand's install card, the chip fingerprint,
# the send guard, ...) so a new module can't be left out of the program
cp ../app/index.html ../app/icon.svg ../app/icon.png ../app/board.js ../app/*.mjs web/
cp ../app/tried.json web/   # "Worked for 2 people" (app/feedback.mjs)
# and every module folder with its own folders (app/probe/: debug probe route,
# app/stockcfg/: stock settings, and any new one)
# (with the style sheets and pictures of app/ui/, app/addkb/, ...)
(cd ../app && find . -mindepth 2 \( -name "*.mjs" -o -name "*.css" -o -name "*.svg" -o -name "*.png" -o -name "*.webp" \) ! -path "./tests/*" ! -path "./firmware/*") | while read -r f; do
  mkdir -p "web/$(dirname "$f")" && cp "../app/$f" "web/$f"
done
# The page's look (3.0)
mkdir -p web/ui && cp ../app/ui/*.css web/ui/
# Geist fonts (SIL Open Font License) so the pages look the same offline
mkdir -p web/fonts && cp ../app/fonts/*.woff2 ../app/fonts/OFL-Geist.txt web/fonts/
mkdir -p web/firmware/soul-v1 && cp ../app/firmware/soul-v1/*.bin web/firmware/soul-v1/
cp ../app/firmware/Soul68HE-v2.16.bin web/firmware/Soul68HE-v2.16.bin
mkdir -p web/firmware/soul-at32 && cp ../app/firmware/soul-at32/*.bin web/firmware/soul-at32/
# Soul Instant 68, the self-built keyboard (tools/bundle_instant.py)
mkdir -p web/firmware/soul-instant && cp ../app/firmware/soul-instant/*.bin web/firmware/soul-instant/
# Soul for Keychron / Lemokey HE (STM32F401), once built
if ls ../app/firmware/keychron/*.bin >/dev/null 2>&1; then mkdir -p web/firmware/keychron && cp ../app/firmware/keychron/*.bin web/firmware/keychron/; fi
# NuPhy Air75 HE, no case opening (beta): its page module and the Soul build once it exists
if ls ../app/firmware/nuphy/*.bin >/dev/null 2>&1; then mkdir -p web/firmware/nuphy && cp ../app/firmware/nuphy/*.bin web/firmware/nuphy/; fi
# Wooting 80HE, no case opening (beta): the Soul build once it exists
if ls ../app/firmware/wooting/*.bin >/dev/null 2>&1; then mkdir -p web/firmware/wooting && cp ../app/firmware/wooting/*.bin web/firmware/wooting/; fi
# Sonix SN34F280 (AULA MINI 60 HE PRO V1.53, beta): the Soul features overlay
if ls ../app/firmware/sonix/*.json >/dev/null 2>&1; then mkdir -p web/firmware/sonix && cp ../app/firmware/sonix/*.json web/firmware/sonix/; fi
# Nations N32H48x (Luminkey Magger60 HE, beta): Soul N32H HE
if ls ../app/firmware/nations/*.bin >/dev/null 2>&1; then mkdir -p web/firmware/nations && cp ../app/firmware/nations/*.bin web/firmware/nations/; fi
# Round 5 (2.24.0): the open-the-case box's Soul builds (app/opencaseui.mjs)
for d in ch32v hpm m480; do
  if ls ../app/firmware/$d/*.bin >/dev/null 2>&1; then mkdir -p web/firmware/$d && cp ../app/firmware/$d/*.bin web/firmware/$d/; fi
done
for f in ../app/*.css; do if [ -f "$f" ]; then cp "$f" web/; fi; done
# 3.0: Soul for any keyboard (app/anyfw.mjs), one image per chip and its list
if [ -d ../app/firmware/any ]; then cp -r ../app/firmware/any web/firmware/any; fi
# Nothing the pages load may be missing (2.24.0 and 2.25.0 never started)
node tests/web_files_check.mjs web ../app
