/*
 * Soul AT32: one Soul build for any Artery AT32F405 Hall effect keyboard.
 *
 * Nothing about the keyboard is compiled in. How its keys are wired (which
 * pins step the sensor multiplexers or column counter, which ADC inputs the
 * sensors land on, which key sits where) lives in a "wiring block" in its own
 * 2 KB flash page. The key finder in the Soul HE program fills the block in by
 * watching the board while the user presses each key, then commits it with
 * one command. With no block (or a damaged one) the build still comes up on
 * USB, scans nothing and only answers the key finder.
 *
 * Safety rules the firmware itself enforces (the program cannot override
 * them):
 *  - USB, SWD and crystal pins are never touched.
 *  - A pin is only ever driven push-pull after it has just proved that nothing
 *    else drives it: it followed both the weak pull-up and the weak pull-down.
 *    The key finder drives with the weak pulls only (40 kOhm, cannot hurt).
 *  - At every power-up the committed control pins are proved again before the
 *    scan drives them; a pin that fails the proof stops the scan.
 *
 * The layout is FIXED (packed); app/at32block.mjs writes the same layout.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

// ROOM_COLD (src/soul_at32.c and src/soul_light.c are tested on a PC without
// common.h)
#include "soul_room.h"

#define SA_MAGIC "SOULAT32"
#define SA_VERSION 1
#define SA_MAX_KEYS 110
#define SA_MAX_ADDR 16   // binary address pins (<= 6) or one-hot select pins (<= 16)
#define SA_MAX_BINARY_ADDR 6
#define SA_MAX_HOLD 4
#define SA_MAX_INPUTS 16
#define SA_MAX_STEPS 20
#define SA_LAYERS 2
#define SA_NONE 0xFF
#define SA_SITE_NONE 0xFFFF
#define SA_PAGE_SIZE 2048

// Pin id = port * 16 + pin, port 0 = GPIOA, 1 = GPIOB, 2 = GPIOC, 3 = GPIOD,
// 5 = GPIOF. SA_NONE = not used.
#define SA_PIN(port, pin) ((uint8_t)((port) * 16 + (pin)))

// flags
#define SA_FLAG_INVERT 0x01        // a pressed key reads LOWER than at rest
#define SA_FLAG_ONE_HOT 0x02       // addr[] are one-hot select lines, not binary
#define SA_FLAG_ONE_HOT_LOW 0x04   // ... and the selected one is driven low
#define SA_FLAG_CLOCK_FALLING 0x08 // counter steps on a falling clock edge
#define SA_FLAG_RESET_LOW 0x10     // counter reset is active low
#define SA_FLAG_WEAK 0x20          // drive with the weak pulls only (key finder)
#define SA_FLAG_DATA_LOW 0x40      // shift register data is active low
// The scan is not in this block: it is the SOULWIRE block (include/
// soul_wiring.h) in the page after this one, learnt by the universal finder.
// Then scan.flags is exactly this, the rest of scan is 0xFF, and key_site[]
// are SOULWIRE sites (the same as that block's key_site[]).
#define SA_FLAG_WIRE 0x80

// usb_port
#define SA_USB_UNKNOWN 0
#define SA_USB_FS 1 // OTGFS1 on PA11 / PA12
#define SA_USB_HS 2 // OTGHS on PB14 / PB15 (needs a 12 MHz crystal)

// A key's site: where the scan finds it. counter step, address, ADC input.
#define SA_SITE(step, addr, input)                                             \
  ((uint16_t)((((step) * 64u) + (addr)) * 16u + (input)))
#define SA_SITE_STEP(s) ((uint8_t)((s) / 1024u))
#define SA_SITE_ADDR(s) ((uint8_t)(((s) / 16u) % 64u))
#define SA_SITE_INPUT(s) ((uint8_t)((s) % 16u))

// How the scan walks the board. Kept apart so the key finder can try a plan
// in RAM before anything is written to flash.
typedef struct __attribute__((packed)) {
  uint8_t num_addr;   // address / select pins in use
  uint8_t num_hold;   // pins held at a fixed level the whole time
  uint8_t num_inputs; // ADC channels in use
  uint8_t num_steps;  // counter steps (1 = no counter)
  uint8_t flags;      // SA_FLAG_*
  uint8_t settle_us;  // wait after the address changes (1..200)
  uint8_t step_us;    // wait after the counter steps (1..200)
  uint8_t hold_level; // bit i = level of hold[i]
  uint8_t addr[SA_MAX_ADDR];
  uint8_t hold[SA_MAX_HOLD];
  uint8_t clock;      // counter clock (SA_NONE = no counter)
  uint8_t reset;      // counter reset (SA_NONE = none)
  uint8_t data;       // shift register data (SA_NONE = none)
  uint8_t latch;      // shift register latch (SA_NONE = none)
  uint8_t input_ch[SA_MAX_INPUTS]; // ADC channel (0..15) of each input
} sa_scan_t;

_Static_assert(sizeof(sa_scan_t) == 8 + 16 + 4 + 4 + 16, "sa_scan_t layout");

typedef struct __attribute__((packed)) {
  char magic[8];      // "SOULAT32"
  uint16_t size;      // sizeof(sa_block_t)
  uint8_t version;    // SA_VERSION
  uint8_t num_keys;   // keys in use (<= SA_MAX_KEYS)
  uint8_t usb_port;   // SA_USB_* the board answered on while it was set up
  uint8_t esc_key, caps_key, key_a, key_d, key_w, key_s; // SA_NONE = none
  uint8_t reserved0;
  uint16_t travel;    // smallest full-press change seen while finding (ADC units)
  uint16_t stock_vid, stock_pid; // the board's IDs under its stock firmware
  sa_scan_t scan;
  uint16_t key_site[SA_MAX_KEYS];             // SA_SITE(); SA_SITE_NONE = unused
  uint8_t keymap[SA_LAYERS][SA_MAX_KEYS];     // libhmk codes (layers 2+ = transparent)
  uint8_t key_pos[SA_MAX_KEYS][3];            // picture: x, width (1/4 keys), row
  char name[32];
  uint32_t check;     // FNV-1a of everything above
} sa_block_t;

_Static_assert(sizeof(sa_block_t) ==
                   8 + 2 + 1 + 1 + 1 + 6 + 1 + 2 + 4 + 48 + 220 + 220 + 330 + 32 + 4,
               "sa_block_t layout changed: update app/at32block.mjs");
_Static_assert(sizeof(sa_block_t) <= SA_PAGE_SIZE, "block fits one page");

// The committed block, or NULL when there is none, it is damaged, or its
// control pins failed the power-up proof
const sa_block_t *sa_block(void);
// 0 = no block, 1 = good, 2 = damaged, 3 = a control pin failed the proof,
// 4 = a counter without reset could not lock on (SOULWIRE)
uint8_t sa_block_state(void);
uint32_t sa_fnv1a(const void *data, uint32_t len);
// Checks a block's fields (not its check word). Returns 0 or a reason code.
uint8_t sa_block_validate(const sa_block_t *b);
uint8_t sa_scan_validate(const sa_scan_t *s, uint32_t *num_sites);

// The block in flash if it is complete and undamaged (also right after a
// commit, before the reboot that starts scanning with it)
const sa_block_t *sa_block_written(void);
// SA_RAM_SHARED: room for one profile, not kept (src/eeconfig.c)
void *sa_scratch(void);
// Movement and Esc keys of the block in flash (SA_NONE without one)
uint8_t sa_key(uint8_t which); // 0 esc 1 caps 2 a 3 d 4 w 5 s

// For the lighting (src/soul_light.c): a pin the firmware may use at all
// (not SWD, the USB pair in use, a running crystal, nor one the program
// marked off limits); a control or input pin of the saved key wiring; the
// universal key finder is running
bool sa_pin_free(uint8_t pin);
bool sa_wiring_has_pin(uint8_t pin);
bool sa_finder_busy(void);

// Raw HID key finder commands (0xD8..0xDF); see docs/AT32-KEY-FINDER.md
bool sa_command(const uint8_t *in, uint8_t *out, bool *handled);

// The USB core to start on (0 = OTGFS1, 1 = OTGHS), chosen by board_init()
uint8_t board_usb_rhport(void);
