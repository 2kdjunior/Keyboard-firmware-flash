/*
 * Soul HPM behind the SparkLink XS117 bootloader (driver "hpm5300", build
 * flag SOUL_SPARKLINK, keyboard soul-hpm-sparklink). docs/SPARKLINK.md.
 *
 * The SparkLink "XS117" keyboards (Everglide AE64 Pro, SU75 Pro V1, WLMOUSE
 * Ying75, Chilkey Slice75 HE) are an HPMicro HPM5300 with SparkLink's own
 * second-stage bootloader in the first 128 KB of the flash. Flash layout
 * (read back from an AE64 Pro, tuk3kCS/everglide-ae64-pro-webdriver
 * BOOTLOADER_READBACK.md / PHYSICAL_FLASH_READBACK.md, facts only):
 *
 *   0x80000000  bootloader (V1.0.4.0), never written by Soul
 *   0x8001F000  bootloader record: magic 0xBEAF5AA5, board ID, VID/PID
 *   0x80020000  the active app file: 4 KB header + program (256 KB bank)
 *   0x80021000  the program, where the bootloader jumps (Soul's _start)
 *   0x80060000  the bootloader's backup bank (256 KB), never written by Soul
 *   0x800A0000  the stock firmware's settings and profiles, never written
 *   0x800F4000  Soul's own pages (wiring, SOULWIRE, settings), as soul-hpm
 *
 * App file header (HPMicro's OTA header format, hpm_apps hpm_appheader.h):
 * magic 0xBEAF5AA5, board ID, header length 0x1000, payload length,
 * CRC-32 (zlib) of the payload. At every start the bootloader:
 *   1. stays in its USB updater if the bank starts with the update marker
 *      D6 C7 B8 A9 (it erases the header sector first);
 *   2. starts the program if magic, board ID and CRC are right;
 *   3. else copies the backup bank over the active bank (if the backup is
 *      valid) and starts that.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

// The INFO "which updater" number (include/soul_vendor.h SOUL_VENDOR_* has
// 0..4; 16 is kept clear of the AT32 makers)
#define SOUL_VENDOR_SPARKLINK 16

#define SPARK_FLASH 0x80000000u
#define SPARK_CONFIG 0x8001F000u
#define SPARK_BANK 0x80020000u
#define SPARK_BANK_SIZE 0x40000u
#define SPARK_APP (SPARK_BANK + 0x1000u)
#define SPARK_BACKUP 0x80060000u
#define SPARK_MAGIC 0xBEAF5AA5u
#define SPARK_HDR_LEN 0x1000u
// The marker word the stock firmware writes for "update me" (D6 C7 B8 A9)
#define SPARK_MARKER 0xA9B8C7D6u

// Soul's own record in the header sector, after the 20 header bytes (the
// bootloader reads only those): "SPRK", the program's CRC, then one word
// per good start (0 = a start that reached USB set-up for 1.5 s)
#define SPARK_TAG 0x4B525053u
#define SPARK_TAG_AT 0x100u
#define SPARK_SLOTS 8u
// Starts of a new program that are "armed" (see sparklink.c)
#define SPARK_PROBATION 3u
#define SPARK_COMMIT_MS 1500u

// Image info block at program offset 0x40 (build.py and app/sparklink.mjs
// check it)
#define SPARK_INFO_TAG0 0x4C554F53u // "SOUL"
#define SPARK_INFO_TAG1 0x4B525053u // "SPRK"

// What the last start did (for a debugger and the emulator check)
typedef struct {
  uint32_t state; // SPARK_STATE_*
  uint32_t good;  // good starts recorded before this one
  uint32_t board;
  uint32_t crc;
} spark_status_t;
#define SPARK_STATE_OFF 0       // not behind a SparkLink bootloader: nothing done
#define SPARK_STATE_TRUSTED 1   // enough good starts: nothing written
#define SPARK_STATE_ARMED 2     // header erased, waiting for USB
#define SPARK_STATE_COMMITTED 3 // header written back
#define SPARK_STATE_FAILED 4    // a flash step failed (nothing more tried)
extern volatile spark_status_t spark_status;

// board_init: arm the start (erase the header) when the program is new
void spark_start(void);
// board_task: write the header back once USB has been set up for 1.5 s
void spark_task(void);
// Update mode: the marker, then a reset into SparkLink's updater
__attribute__((noreturn)) void spark_enter_updater(void);
// From the trap handler: the same, once (a second fault just resets)
__attribute__((noreturn)) void spark_fault(void);
// The chip's ROM ISP (board.c), for LEAVE 2
void hpm_enter_rom_isp(void);
