/*
 * Soul AT32 behind a keyboard maker's own updater (no case opening).
 *
 * The maker's bootloader stays on the chip and installs Soul like any of its
 * own firmware files. Because there is no BOOT pad to fall back on, Soul must
 * always be able to send itself back to that updater:
 *
 *  1. Image check: a CRC over the whole image (header below) at every start.
 *     A damaged or half-written image goes straight to the updater.
 *  2. Watchdog started before anything else; every fault handler, the error
 *     handler and main() returning go to the updater.
 *  3. Failed-start counter (battery-domain registers, which survive a reset):
 *     a start counts as failed until the PC has set the keyboard up over USB.
 *     After SOUL_RESCUE_MAX_FAILED failed starts in a row, or one watchdog
 *     reset, the next start goes to the updater. A power-on clears it. A
 *     reset Soul makes to try the other USB port (Soul-AT32-RY) is mostly
 *     free: see SOUL_REQUEST_USB.
 *  4. Esc held at plug-in and the program's "update mode" button.
 *
 * Makers:
 *  - MadLions V2 (MAD68 HE V2, MAD60 HE V2): bootloader + EasyFlash below
 *    0x08010000; updater flag 0x96969696 at the top word of the 96 KB RAM.
 *  - RongYuan RY5088 (Attack Shark, MonsGeek, Akko, ...): bootloader below
 *    0x08004800; mailbox word 0x55AA55AA at 0x08004800 (flash); the image
 *    starts with a 512-byte header ("AT32F405 8KMKB") at 0x08005000; key
 *    calibration at 0x08032000 is never touched.
 *  - NuPhy (Air75 HE, 19F5:6120; update mode 19F5:6F10): bootloader below
 *    0x08005000, app at 0x08005000. The bootloader starts the app only when
 *    the identity block (f5 19 20 61 10 01 f5 08) is at 0x08020000, the
 *    marker BC FA at 0x0803F802, and bit 0 of the flag byte at 0x08020800 is
 *    0; an erased flag sector (bit 0 = 1) keeps it in update mode once (it
 *    then writes 0xFE). It has no key of its own, so Soul runs an "armed
 *    boot" (dead-man switch, as open-air75he does): the flag sector is erased
 *    first thing at every start and the flag byte 0x50 is written back only
 *    after USB has been set up for 3 s. Any reset, fault or hang before that,
 *    or no USB set-up within 10 s, lands in NuPhy's updater. Soul never
 *    writes below 0x08037000 except that one flag sector, and never the
 *    identity block or the marker sector.
 *  - Witmod W669 (AULA WIN 60 / 68 HE standard, KP-TE153, Redragon K673 /
 *    K686 / K552-M; 2E3C:C365, update mode 2E3C:2F00): a 16 KB HID IAP
 *    bootloader below 0x08004000, app at 0x08004000. It starts the app only
 *    when 0x08010000 holds 0x5AA57733 and a pointer to an info block whose
 *    word at +0x50 is 0x5AA5FFFF, and stays in update mode while the keys of
 *    the info block's boot mask are held at plug-in (it reads the Hall
 *    sensors itself: S + G + C on the WIN 68 HE). Soul keeps that header and
 *    info block alone in the 2 KB sector at 0x08010000 (the info block is the
 *    stock one, copied in by the PC from the owner's stock file). The way
 *    to the updater is to erase that one sector: the bootloader then stays
 *    in update mode. Soul never writes 0x08021800-0x08021FFF (Witmod's
 *    identity record, which the bootloader keeps too) nor below 0x08004000.
 *    The chip's ROM recovery mode is not used from Soul here: the W669
 *    updater stands in for it. (It would talk on the W669's USB-C, the
 *    high-speed core on PB14 / PB15, if the crystal is 12 MHz: Artery's
 *    datasheet, section 2.5. Never tried on one.)
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

#define SOUL_VENDOR_NONE 0
#define SOUL_VENDOR_MADLIONS_V2 1
#define SOUL_VENDOR_RONGYUAN 2
#define SOUL_VENDOR_NUPHY 3
// Bytech "BY" boards (APM32F4, STM32F405 build): include/soul_bytech.h
#define SOUL_VENDOR_BYTECH 4
// The Soul Instant 68 (fw/keyboards/soul-instant): Soul's own board, no
// maker's updater. The chip's own USB loader takes its place, and a small
// check in the first 2 KB (instant_board.c) goes there when the image is bad
#define SOUL_VENDOR_INSTANT 5
// Witmod W669 (fw/keyboards/w669-at32). 0x69, not 5: other boards may take
// the small numbers; this one only has to differ from them
#define SOUL_VENDOR_W669 0x69
// The movable image (include/soul_any.h): the maker is not known here, the
// way back comes from the block the PC filled in
#define SOUL_VENDOR_ANY 0x41

// Right after the vector table. build.py fills in length and crc: STM32-style
// CRC-32 (poly 0x04C11DB7, init 0xFFFFFFFF, 32-bit words, no reflection, the
// AT32 CRC unit's default) over `length` bytes from the vector table, with
// the length and crc words counted as 0.
#define SOUL_IMAGE_MAGIC 0x4C554F53u // "SOUL"
typedef struct {
  uint32_t magic;
  uint32_t length; // bytes from the vector table, a multiple of 4
  uint32_t crc;
  uint32_t vendor; // SOUL_VENDOR_*
} soul_image_t;

// What Soul asks of a start (kept in the battery-domain registers)
#define SOUL_RESCUE_MAGIC 0x52534355u // "RSCU"
#define SOUL_REQUEST_NONE 0
#define SOUL_REQUEST_UPDATER 0x55504454u // "UPDT"
#define SOUL_REQUEST_ROM 0x524F4D21u     // "ROM!": the chip's own recovery mode
// A start Soul made itself to try the other USB port (builds that pick the
// port at run time, Soul-AT32-RY): "USB" + flags in the low byte
#define SOUL_REQUEST_USB 0x55534200u
#define SOUL_USB_PORT 0x01u   // the port this start tries (0 FS, 1 HS)
#define SOUL_USB_SECOND 0x02u // the second port of a round
#define SOUL_USB_HOST 0x04u   // a PC's pull-downs were seen in this round
#define SOUL_USB_FREE 0x08u   // not a failed start
#define SOUL_USB_ROUNDS_SHIFT 4 // silent rounds with a PC there (0..15)
// Both ports silent while a PC was there this many rounds (about 4.4 s a
// round): one failed start. So with a PC there and USB working on neither
// port the maker's updater comes after about 3.5 minutes; with no PC there
// at all (a charger, a PC that is off) the board just keeps trying.
#define SOUL_USB_ROUNDS 16u

typedef struct {
  uint32_t magic;
  uint32_t failed; // starts in a row that never got set up over USB
  uint32_t boots;
  uint32_t request;
} soul_rescue_t;

typedef enum {
  SOUL_RESCUE_RUN = 0,
  SOUL_RESCUE_UPDATER = 1,
  SOUL_RESCUE_ROM = 2,
} soul_rescue_action_t;

// The start-up decision (pure, tested on the PC in tests/sa_host_test.c).
// power_on: power-on reset (counters start from zero). wdt: watchdog reset.
soul_rescue_action_t soul_rescue_boot(soul_rescue_t *r, bool power_on, bool wdt,
                                      uint32_t max_failed);
// The same, and *usb gets the SOUL_REQUEST_USB word this start took (0 when
// it took none). A start with SOUL_USB_FREE does not count as failed.
soul_rescue_action_t soul_rescue_boot_usb(soul_rescue_t *r, bool power_on,
                                          bool wdt, uint32_t max_failed,
                                          uint32_t *usb);
// The PC has set the keyboard up over USB: this start worked
void soul_rescue_mounted(soul_rescue_t *r);
// No bus activity on `port` within the wait: the request for the next start
// (the other port). `taken` is what this start took, `host` whether a PC's
// pull-downs were seen on either pair at this start. The first port of a
// round hands over to the second for free; after a silent round only every
// SOUL_USB_ROUNDS-th one with a PC there counts as a failed start.
uint32_t soul_usb_next(uint32_t taken, uint32_t port, bool host);

// CRC of an image as soul_image_t describes (pure; word source supplied)
uint32_t soul_image_crc_sw(const uint32_t *words, uint32_t n_words,
                           uint32_t length_word, uint32_t crc_word);

// The start-up test build notes how far a start got; after a hang its time
// off USB says where (SOUL_DIAG_WDT in soul_vendor_hw.c)
#define SOUL_STAGE_CLOCKS 1u   // clocks and crystal
#define SOUL_STAGE_USBCLK 2u   // the USB port's clocks
#define SOUL_STAGE_SETTINGS 3u // settings (flash)
#define SOUL_STAGE_SENSORS 4u  // ADC, keys
#define SOUL_STAGE_USB 5u      // TinyUSB's start (USB core reset)
#define SOUL_STAGE_LOOP 6u     // the main loop
#if defined(SOUL_VENDOR_DIAG)
void soul_diag_stage(uint32_t stage);
#define SOUL_STAGE(stage) soul_diag_stage(stage)
#else
#define SOUL_STAGE(stage) ((void)0)
#endif

#if defined(SOUL_AT32_VENDOR)
// Leave for the maker's updater (keep_settings false: also erase Soul's
// wiring and settings pages, for going back to the stock firmware) or the
// chip's ROM recovery mode. Never returns.
__attribute__((noreturn)) void soul_vendor_leave(uint32_t request,
                                                 bool keep_settings);
// Soul cannot go on (board_error_handler): back to the maker's updater
void soul_vendor_error(void);
// The high-speed USB port's crystal never started, and the board has no other
// port: back to the maker's updater (USB start-up would wait for it forever)
void soul_vendor_no_crystal(void);
// board.c calls these (src/hardware/at32f405xx/soul_vendor_hw.c)
void soul_vendor_start(void); // first thing in board_init
void soul_vendor_task(void);  // every board_task
// board.c: the chip's ROM recovery mode, from a fresh start
__attribute__((noreturn)) void board_vendor_rom_jump(void);
// The SOUL_REQUEST_USB word this start took (0: none, pick the port afresh)
uint32_t soul_vendor_usb_taken(void);
// Start again with `request` (soul_usb_next): never returns
__attribute__((noreturn)) void soul_vendor_usb_retry(uint32_t request);

#if !defined(SOUL_AT32_UNIVERSAL)
// Raw HID commands of a fixed-board vendor build (the key finder builds
// answer them in src/soul_at32.c): LEAVE 0xD7 (in [1] 0 = the maker's
// updater, 1 = the same after erasing Soul's settings pages), and on NuPhy
// boards NuPhy's own "update mode" packet 55 06 00 02 01 00 00 00 01
bool soul_vendor_command(const uint8_t *in, uint8_t *out, bool *handled);
#endif

#if SOUL_AT32_VENDOR == SOUL_VENDOR_NUPHY
// NuPhy's bootloader (see above)
#define SOUL_NUPHY_ID_ADDR 0x08020000u
#define SOUL_NUPHY_FLAG_ADDR 0x08020800u
#define SOUL_NUPHY_FLAG_APP 0x50u
#define SOUL_NUPHY_MARKER_SECTOR 0x0803F800u
// USB set up this long: the start worked, the flag byte goes back
#define SOUL_NUPHY_DISARM_MS 3000u
// No USB set-up this long after a start: back to NuPhy's updater
#define SOUL_NUPHY_USB_TIMEOUT_MS 10000u
// 1 while the flag sector is erased (a reset now lands in NuPhy's updater)
bool soul_nuphy_armed(void);
// The LED drivers into shutdown (board.c, after the clocks are up)
void soul_nuphy_leds_off(void);
#endif

#if SOUL_AT32_VENDOR == SOUL_VENDOR_W669
// The W669 bootloader's header (fw/linker/at32f405-soul-w669.ld puts it
// alone in the 2 KB sector at 0x08010000, with the info block after it)
#define SOUL_W669_HEADER_ADDR 0x08010000u
#define SOUL_W669_HEADER_MAGIC 0x5AA57733u
#define SOUL_W669_INFO_MAGIC 0x5AA5FFFFu
#define SOUL_W669_INFO_OFFSET 0x40u
// Witmod's identity record: never erased by its bootloader, never by Soul
#define SOUL_W669_KEEP_START 0x08021800u
#define SOUL_W669_KEEP_END 0x08022000u
typedef struct {
  char id[0x50];          // "SOUL,<the stock id>" (the PC writes it)
  uint32_t magic;         // SOUL_W669_INFO_MAGIC
  uint32_t flags;         // bit 19: PB8 strap honoured; bit 0: 3-bit mux board
  uint32_t threshold;     // the bootloader's own "pressed" level (raw >> 3)
  uint32_t reserved;
  uint8_t unpopulated[16]; // [ADC input] bit = select phase with no sensor
  uint8_t boot_keys[16];   // [ADC input] bit = select phase of a boot key
} soul_w669_info_t;
typedef struct {
  uint32_t magic;                 // SOUL_W669_HEADER_MAGIC
  const soul_w669_info_t *info;   // SOUL_W669_HEADER_ADDR + INFO_OFFSET
  uint8_t pad[SOUL_W669_INFO_OFFSET - 8];
  soul_w669_info_t info_block;
} soul_w669_header_t;
#endif
#endif
