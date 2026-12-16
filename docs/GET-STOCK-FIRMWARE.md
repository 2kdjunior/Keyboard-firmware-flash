# Getting a keyboard's stock firmware

The stock firmware is the way back to how the keyboard came. Soul HE wants a
copy before it puts anything on a keyboard. Some makers post the file; many
don't. Here are the ways to get it, easiest first.

## 1. Search this PC

Keyboard apps sometimes leave the firmware behind after an update: in Temp,
in their own folders, in their download cache, or in Downloads. This is in
the Soul HE program only (not the web page).

Where: Home, **Other ways in**, **Get any keyboard's firmware file**,
**Search this PC for my keyboard's firmware**.

1. Plug the keyboard in (so each find can be matched to it).
2. If the maker's app or a file it gave you sits somewhere unusual, press
   **Also search a folder…** and pick it.
3. Press **Search this PC**. **Stop** ends it at any time.

Each firmware image found is listed with what it is (the same plain words as
**Find the firmware in the maker's updater**), where it was (the folder and
the file, or the web address the app downloaded it from when it sat in the
app's download cache), and whether it is for the keyboard plugged in (its USB
ID, or the RongYuan model number once its card has read it). **Save** keeps a
copy in Documents\Soul HE\stock-backup. **Use as this keyboard's stock copy**
(MadLions and RongYuan boards) keeps it as the way back, the same way as a
copy from the maker's server.

Where it looks (desktop/pcscan.js):

- %TEMP% and %LOCALAPPDATA%\Temp.
- The folders of keyboard driver apps in %APPDATA%, %LOCALAPPDATA% and
  %LOCALAPPDATA%\Programs: Attack Shark Driver (iot_driver), MonsGeek, Akko
  Cloud, AULA, VGN / ATK hub, MadLions, NuPhy Console, Wootility
  (wootility-lekker), Keychron Launcher, DrunkDeer, Razer Synapse, SteelSeries
  GG, Corsair iCUE, Logitech G HUB (LGHUB), MelGeek Hive, and any folder whose
  name has one of their brand words in it.
- Downloads, and the folder you add.

What it reads: every file the firmware finder can open (zip, Windows
programs, app.asar, gzip, HEX, UF2, DFU, RongYuan x1 and the rest), and the
download caches of those apps (Chromium and Electron "Cache\Cache_Data", in
both of Chromium's layouts: index + data_0..3 + f_xxxxxx, and the
<hash>_0 files). A cached download is unpacked the way it was sent (gzip,
deflate, brotli) before the finder looks at it. Pictures, fonts, scripts and
web pages are skipped.

What it never reads: cookies, saved sign-ins and passwords (Login Data, Web
Data), Local State, Network Persistent State, History, Preferences, browser
storage (Local Storage, Session Storage, IndexedDB, leveldb and their .ldb /
.log files, Service Worker), and any file or folder named like credentials,
tokens, secrets, sessions or keys. Those names are checked before any file
call is made on them, in one list (DENY_NAMES in desktop/pcscan.js). It never
follows a link or junction out of the folder it is searching.

Limits: files over 64 MB are skipped; folders at most 10 deep; it stops by
itself after 4000 files, 2 GB read or 3 minutes, and says which. Nothing is
uploaded, run, unlocked or sent to the keyboard.

### When nothing is found

That is the usual case when the keyboard is already up to date: driver apps
only download the firmware during an update, and many delete it after. The
card then lists what to try next, in order:

1. **RongYuan-made boards** (Attack Shark, MonsGeek, Akko, VGN, Epomaker and
   more): on the keyboard's card, press **Check which model it is**. The
   keyboard is only asked its model number, and the program then asks
   RongYuan's server for that model. The server only has some models
   (app/ry_models.mjs), and the card says which: for example the Attack
   Shark X68 HE (models 2270, 2472 and 2902) has no copy there, so the card
   says so and goes on.
2. **Ask the maker's support** for the offline update file (way 6 below).
3. **A USB recording** while the maker's app updates the keyboard (way 4).
   This needs an update to run: a keyboard that is already up to date has
   nothing to record until the maker puts out a new version.
4. **Read the chip in recovery mode** (way 5).

## 2. From the maker's updater file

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
  find. Use way 3 or 4.

The same reader for the command line (used by the checks):
`python3 -I tools/fw_extract.py --out DIR UPDATER.exe`

## 3. Catch it while the updater runs

Many makers' updaters download the firmware, write it to the keyboard, then
delete it. Soul HE (the program) can keep a copy as it goes by, two ways.
Both are under **Get any keyboard's firmware file**.

**Updater in a web page.** Makers' web updaters fetch the firmware from their
server. Soul HE opens that page in its own window and keeps a copy of every
firmware file it fetches.

**Updater program on this PC.** For a maker's Windows updater program, right
under **Updater in a web page**:

1. Press **Start watching**. If the updater is installed somewhere unusual,
   press **Also watch the updater's folder…** first and pick its folder.
2. Run your maker's updater and update the keyboard.
3. Press **Stop**.

Each file caught is listed with the same check as **Check a firmware file…**
(what chip it is for, where its program starts, whether it is encrypted).

What it does, exactly (desktop/updwatch.js):

- It watches %TEMP%, %LOCALAPPDATA%, %APPDATA%, Downloads and the folder you
  add, for new or changed files, only while it is on. It stops by itself after
  15 minutes.
- A file is copied when its name ends in .bin .hex .fw .dfu .uf2 .mg .x1 .zip
  .img .upd .dat, or when its first bytes look like firmware (an ARM Cortex-M
  vector table, Intel HEX, a zip, UF2, DfuSe, a MadLions or RongYuan header),
  and it is between 4 KB and 8 MB. Logs, settings, pictures, programs and
  browser caches are never read.
- It copies the file when it appears and again each time it changes, and keeps
  the last copy, in Documents\Soul HE\caught-firmware\<date and time>\, with a
  caught.txt that lists each file, its SHA-256 and where it came from. The same
  file seen twice is kept once.
- A file the updater holds locked is tried again every 50 ms for a few seconds.
  If the updater keeps it locked until it deletes it, no copy can be made, and
  the card says so ("Missed").
- Nothing outside those folders is read. Nothing is uploaded anywhere. Nothing
  is run. Nothing is sent to the keyboard.

Limits: an updater that keeps the firmware inside its own .exe and never writes
it to disk gives nothing here (try pulling it out of the updater itself, or a
USB recording). An encrypted file is caught as it is; it can only go back on
through the maker's own updater.

## 4. Read a USB recording

An updater has to send the firmware to the keyboard over USB. A recording of
that, made on your own PC, carries the whole image, and Soul HE puts it back
together. This works in the web page and in the program. It needs an update
to run: updating the keyboard to the version it already has works when the
maker's tool allows it.

Where: Get any keyboard's firmware file > **Read a USB recording**.

Making the recording (Windows):

1. Install Wireshark. In its installer, tick **USBPcap**. Restart the PC.
2. Open Wireshark and pick a USBPcap entry (USBPcap1, USBPcap2, …). Not sure
   which? Pick one and press a key: if lines appear, that root hub has your
   keyboard.
3. Start the recording. Run your maker's updater and update the keyboard.
4. When the update is done, stop the recording.
5. File > Save As, as .pcapng.
6. Press **Open a USB recording…** and pick that file.

Soul HE lists the USB devices that were sent data, picks the one the updater
wrote to, and rebuilds the image (app/usbcap.mjs). It reads these protocols:

| Updater | USB ID | What is read |
|---|---|---|
| MadLions updater, V1 and V2 | 373B:xxxx | AA 01 (start, pages), AA 03 (address + up to 54 bytes), AA 96 (done) |
| RongYuan updater | 3151:502A | BA C0 (count, size), the 64-byte chunks, BA C2 (the updater's own sum, checked) |
| NuPhy update mode | 19F5:6F10 | 80 PROGRAM (offset + up to 32 bytes), checked against 82 VERIFY |
| Wooting bootloader | 31E3:xx0F | DF DB 02 (block count), 256-byte blocks, DF DB 03 (block number); the bootloader's CRC-24 is checked when the recording has it |
| Chip recovery mode (ROM DFU) | 2E3C:DF11, 0483:DF11, 28E9:0189, 314B:0106 | DFU_DNLOAD blocks placed by the DfuSe Set Address commands and the transfer size; option-byte writes are left out |
| Anything else, Bytech 314B:03EC too | any | The HID reports in order. If they look like address + data chunks, a best-effort rebuild marked **guess** |

The result goes through the same file check, and **Save as stock file** keeps
it (Documents\Soul HE\stock-backup in the program, a download in the web page).
Each result says what was checked and any problem (packets missing from the
recording, the updater's sum or CRC not matching, a cut-short recording).

Rules: the recording is only read; nothing is sent to any device. Data that is
encrypted is not decrypted: if what the updater sent looks random, the card
says "Encrypted: can't be read." A "guess" is only a guess at the packet
layout: check it before relying on it.

On the command line, tools/by_capture.py prints the same reports (it reads the
same files). The tests write their own recordings: app/tests/make_usbcap.mjs
makes valid pcapng files (USBPcap, link type 249) with the packets each
protocol sends for a known image, and app/tests/usbcap_check.mjs checks each
rebuild is byte for byte.

Keep the recording private: it holds the keyboard's serial number. More on
recording Bytech boards: [BYTECH.md](BYTECH.md#recording-one-update-with-the-makers-tool-windows).

## 5. Read it off the chip

A keyboard can't hand its firmware back over its normal USB connection, but
the chip often can:

- **Recovery mode** (the chip's own USB update mode in its ROM, BOOT pad):
  Soul HE saves the whole chip before it writes anything. See
  [AT32-KEY-FINDER.md](AT32-KEY-FINDER.md).
- **Debug probe** (case open, 3 or 4 wires): Home, **Any keyboard: debug
  probe**. It reads the whole chip twice and keeps it only if both reads
  match. Locked chips can't be read.

## 6. Ask the maker's support

Write to the maker: name the keyboard, its USB ID (Home, **Save keyboard
info**) and the version on it, and ask for the stock firmware file "to
restore the keyboard" (for RongYuan boards, the offline "ry_upgrade" file).
Many makers send it. Open it with **Find the firmware in the maker's
updater** (way 2).

## Checks

- `node app/tests/fwextract_check.mjs`: pretend updaters made by
  `app/tests/make_fx_samples.py` (no vendor firmware: a zip on a program, HEX
  text in a program, x1 in a zip, app.asar, program resources, UF2, DFU,
  gzip and zlib data, an encrypted file, zip bombs, a too-deep zip), the
  page's reader and `tools/fw_extract.py` giving the same answer on them and
  on 90 damaged copies, and the same images as the RongYuan reader.
- `PORT=8781 node app/tests/fwextract_ui.cjs` (with `PORT=8781 python3 run.py`
  running in app/): the card in the desktop program and in a browser.
- `node desktop/tests/pcscan_check.js`: Search this PC on a pretend Windows
  user folder made in a temp folder (made-up firmware only): a blockfile
  cache (brotli'd body in an f_ file, a long address over two blocks, a
  script that is skipped), a Simple Cache entry with a gzip'd body, a zip in
  Downloads, a .tmp in Temp, a 65 MB file, links out of Temp, and Cookies,
  Login Data, Local State, History, leveldb, IndexedDB, credentials and
  tokens files that each hold a firmware. fs is wrapped to prove none of
  those is ever opened, listed or read. Also the deny list, the app folder
  names, gzip / deflate / brotli, the limits, Stop, and the IPC.
- `PORT=8783 node app/tests/pcscan_ui.cjs` (with `PORT=8783 python3 run.py`
  running in app/): the card with a pretend program: progress, finds with
  their places, Save, the stock copy, Stop, the next steps when nothing is
  found (Attack Shark X68 HE: no copy promised from RongYuan's server), and
  the line a browser tab gets.
- `node desktop/tests/updwatch_check.js` and `PORT=8782 node
  app/tests/getstock_ui.cjs`: the updater watcher and the USB recording.
