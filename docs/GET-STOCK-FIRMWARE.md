# Getting a keyboard's stock firmware

The stock firmware is the way back to how the keyboard came. Soul HE wants a
copy before it puts anything on a keyboard. Some makers post the file; many
don't. Here are the ways to get it, easiest first.

## 1. From the maker's updater file

Many makers only ship the firmware inside their updater: a Windows program
(.exe), a .zip, or an installer folder.

1. Get the updater from the maker's own site.
2. In Soul HE: Home, **Other ways in**, **Get any keyboard's firmware file**,
   then **Find the firmware in the maker's updater**.
3. Pick the keyboard it is for, then **Choose the updater file…** (or **Choose
   a folder…** for an installed updater).
4. Soul HE lists every firmware image it finds: what it is, which chip, its
   size and version, and which keyboard it was made for. **Save** keeps a
   copy. **Use as this keyboard's stock copy** (MadLions and RongYuan boards)
   keeps it as the way back, after the same checks as a copy from the maker's
   server.

The file is read as bytes only. Nothing in it is run, and nothing is sent to
the keyboard. It opens zip files, Windows programs (their resources and the
data on their end), Electron app.asar, gzip and zlib data, Intel HEX,
S-record, UF2 and DFU files, and RongYuan's x1 files, one inside another.

What it can't do:

- **Encrypted or scrambled firmware**: shown as "encrypted: Soul HE can't
  read it". Soul HE never tries to unlock it.
- **Installers packed with NSIS, Inno Setup, 7-Zip or RAR**: install the
  updater (or unpack it with 7-Zip), then choose its folder.
- **Updaters that download the firmware when they run**: there is no file to
  find. Use way 2 or 3.

The same reader for the command line (used by the checks):
`python3 -I tools/fw_extract.py --out DIR UPDATER.exe`

## 2. Catch it while the updater runs

Makers' web updaters fetch the firmware from their server. Soul HE (the
desktop program) opens that page in its own window and keeps a copy of every
firmware file it fetches: Home, **Other ways in**, **Get any keyboard's
firmware file**. Catching the file from a Windows updater program while it
runs is being added to the desktop program.

## 3. A USB recording

Record one update with the maker's tool (Wireshark with USBPcap), updating
the keyboard to the version it already has. The firmware is in the
recording. The steps are in [BYTECH.md](BYTECH.md#recording-one-update-with-the-makers-tool-windows).
Keep the recording private: it holds the keyboard's serial number.

## 4. Read it off the chip

A keyboard can't hand its firmware back over its normal USB connection, but
the chip often can:

- **Recovery mode** (the chip's own USB update mode in its ROM, BOOT pad):
  Soul HE saves the whole chip before it writes anything. See
  [AT32-KEY-FINDER.md](AT32-KEY-FINDER.md).
- **Debug probe** (case open, 3 or 4 wires): Home, **Any keyboard: debug
  probe**. It reads the whole chip twice and keeps it only if both reads
  match. Locked chips can't be read.

## 5. Ask the maker's support

Write to the maker: name the keyboard, its USB ID (Home, **Save keyboard
info**) and the version on it, and ask for the stock firmware file "to
restore the keyboard". Many makers send it.

## Checks

- `node app/tests/fwextract_check.mjs`: pretend updaters made by
  `app/tests/make_fx_samples.py` (no vendor firmware: a zip on a program, HEX
  text in a program, x1 in a zip, app.asar, program resources, UF2, DFU,
  gzip and zlib data, an encrypted file, zip bombs, a too-deep zip), the
  page's reader and `tools/fw_extract.py` giving the same answer on them and
  on 90 damaged copies, and the same images as the RongYuan reader.
- `PORT=8781 node app/tests/fwextract_ui.cjs` (with `PORT=8781 python3 run.py`
  running in app/): the card in the desktop program and in a browser.
