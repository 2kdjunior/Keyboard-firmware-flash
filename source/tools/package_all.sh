#!/bin/sh
# The Windows program from the sources to the files a release needs.
#
#   source/tools/package_all.sh [--deps DIR] [--out DIR] [--electron BIN] [--no-checks]
#
# 1. generated tables, Instant images and firmware hashes still match
# 2. with --deps: the bundled firmware is what the sources build (build_all.py --check)
# 3. desktop/build-web.sh: the pages, and nothing they load is missing
# 4. electron-builder: dist/Soul-HE-<version>.exe (version: desktop/package.json)
# 5. the packed program: its files are the ones from step 3, and it starts,
#    records, hides in the tray and quits (Electron on Linux, under xvfb-run)
# 6. the .exe in parts under 100 MB with its sha256, as .github/workflows/release.yml
#    joins them, and the README's table
#
# --out DIR: a rehearsal. Step 6 writes into DIR instead of upload/ and leaves
# the README alone. The release notes upload/Soul-HE-<version>.md are yours to
# write: without them step 6 stops (a rehearsal only says so).
# Needs: node, `npm ci` done in desktop/. No wine.
set -eu
HERE=$(cd "$(dirname "$0")/.." && pwd)
REPO=$(cd "$HERE/.." && pwd)
D=$HERE/desktop
DEPS= OUT= ELECTRON=${ELECTRON:-$D/node_modules/electron/dist/electron} CHECKS=1
while [ $# -gt 0 ]; do
  case $1 in
    --deps) DEPS=$2; shift 2;;
    --out) OUT=$2; shift 2;;
    --electron) ELECTRON=$2; shift 2;;
    --no-checks) CHECKS=; shift;;
    *) sed -n '2,21s/^# \{0,1\}//p' "$0"; exit 2;;
  esac
done
step() { echo; echo "== $* ($(($(date +%s) - T0)) s)"; }
T0=$(date +%s)
cd "$D"
V=$(node -p 'require("./package.json").version')
EXE=Soul-HE-$V.exe
REHEARSAL=$OUT
OUT=${OUT:-$REPO/upload}
mkdir -p "$OUT"
OUT=$(cd "$OUT" && pwd)
echo "Soul HE $V -> $OUT${REHEARSAL:+ (rehearsal)}"

# What must be right before an hour of work, not after it
if [ ! -f "$REPO/upload/Soul-HE-$V.md" ]; then
  echo "upload/Soul-HE-$V.md (the release notes) is not there yet"
  [ -n "$REHEARSAL" ] || exit 1
fi
for f in "$REPO/guide/Soul-HE-guide.md" "$REPO/guide/Discord-posts.md"; do
  if [ -f "$f" ] && ! grep -q "Soul-HE-$V.exe" "$f"; then
    echo "$f does not name $EXE"
    [ -n "$REHEARSAL" ] || exit 1
  fi
done
if [ -z "$REHEARSAL" ] && git -C "$REPO" cat-file -e "HEAD:upload/$EXE.sha256" 2>/dev/null; then
  echo "$V is already in upload/: the workflow never replaces a release. Raise the version in desktop/package.json"
  exit 1
fi
if [ -n "$CHECKS" ] && [ ! -x "$ELECTRON" ]; then
  echo "No Electron to check the packed program with: node node_modules/electron/install.js, or --electron BIN"
  exit 1
fi

step "generated tables still match their sources"
python3 "$HERE/tools/gen_app_data.py" --check
python3 "$HERE/tools/gen_ui_boards.py" --check
python3 "$HERE/tools/gen_ry_models.py" --check
python3 "$HERE/tools/gen_at32_builds.py" --check
python3 "$HERE/tools/he_coverage.py" --check
python3 "$HERE/tools/tests/test_instant_reader.py"
python3 "$HERE/tools/tests/test_instant_bundle.py"
python3 "$HERE/tools/tests/test_firmware_hashes.py"

if [ -n "$DEPS" ]; then
  step "firmware: are the bundled files what the sources build?"
  python3 "$HERE/tools/build_all.py" --deps "$DEPS" --check
else
  echo "(the firmware files are not compared with the sources: no --deps)"
fi

step "pages"
./build-web.sh

step "electron-builder"
rm -rf dist
npx --no-install electron-builder --win portable --x64 --publish never
[ -f "dist/$EXE" ]

if [ -n "$CHECKS" ]; then
  step "the packed program"
  ASAR=dist/win-unpacked/resources/app.asar
  T=$(mktemp -d)
  npx --no-install asar extract "$ASAR" "$T/app"
  diff -r web "$T/app/web"
  node tests/web_files_check.mjs "$T/app/web" ../app
  for f in $(node -p 'require("./package.json").build.files.filter((f) => !f.includes("*") && f !== "package.json").join(" ")'); do cmp "$f" "$T/app/$f"; done
  diff -r drivers dist/win-unpacked/resources/drivers
  rm -rf "$T"
  APP=$ASAR ELECTRON=$ELECTRON xvfb-run -a node tests/program_electron_check.js
  APP=$ASAR ELECTRON=$ELECTRON xvfb-run -a node tests/tray_electron_check.js
fi

step "parts"
rm -f "$OUT/$EXE".part* "$OUT/$EXE.sha256"
node - "dist/$EXE" "$OUT/$EXE" <<'JS'
const fs = require("fs"), crypto = require("crypto");
const [, , from, to] = process.argv, PART = 60_000_000;   // GitHub takes files up to 100 MB
const b = fs.readFileSync(from);
let n = 0;
for (let o = 0; o < b.length; o += PART) fs.writeFileSync(`${to}.part${++n}`, b.subarray(o, o + PART));
const sha = crypto.createHash("sha256").update(b).digest("hex");
fs.writeFileSync(`${to}.sha256`, `${sha}  ${require("path").basename(to)}\n`);
JS
# As the workflow does it
WANT=$(cut -d' ' -f1 "$OUT/$EXE.sha256")
GOT=$(cat $(ls "$OUT/$EXE".part* | sort -V) | sha256sum | cut -d' ' -f1)
[ "$WANT" = "$GOT" ] || { echo "the joined parts are not the .exe"; exit 1; }
for f in "$OUT/$EXE".part*; do [ "$(wc -c < "$f")" -lt 100000000 ]; done
ls -l "$OUT/$EXE"*
if [ -z "$REHEARSAL" ]; then
  python3 - "$REPO/README.md" "$V" "$WANT" <<'PY'
import re
import sys
path, v, sha = sys.argv[1:]
s = open(path, encoding="utf-8").read()
row = f"| {v} | `{sha}` |\n"
s = re.sub(rf"^\| {re.escape(v)} \| `[0-9a-f]{{64}}` \|\n", "", s, flags=re.M)
head = "| Version | sha256 of the .exe |\n|---|---|\n"
assert s.count(head) == 1, "README.md: the table of releases is not where it was"
s = s.replace(head, head + row)
open(path, "w", encoding="utf-8").write(s)
PY
  echo "README.md: the row for $V"
fi
step "done: $WANT  $EXE"
echo "Commit upload/$EXE.part*, .sha256, .md and README.md; the push to main publishes it."
