How Soul HE can get a stock firmware file

## Catch it while the updater runs

Many makers' Windows updater programs download the firmware, write it to the
keyboard, then delete it. The Soul HE program can keep a copy as it goes by.
This is in the program only (not the web page).

Where: Your keyboard > Other ways in > Get any keyboard's firmware file >
**Updater program on this PC** (next to **Updater in a web page**, the catcher
for makers' web updaters).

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

## Read a USB recording

An updater has to send the firmware to the keyboard over USB. A recording of
that, made on your own PC, carries the whole image, and Soul HE puts it back
together. This works in the web page and in the program.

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
