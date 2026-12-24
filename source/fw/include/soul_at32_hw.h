/*
 * What src/soul_at32.c needs from the chip. The AT32F405 version is in
 * src/hardware/at32f405xx/soul_at32_hw.c; tests/at32 has a pretend board.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include "soul_at32.h"

enum {
  SA_MODE_FLOAT = 0,
  SA_MODE_PULL_UP = 1,
  SA_MODE_PULL_DOWN = 2,
  SA_MODE_ANALOG = 3,
  SA_MODE_LOW = 4,
  SA_MODE_HIGH = 5,
};

void sa_hw_pin_mode(uint8_t pin, uint8_t mode);
// Push-pull pins only: change the level without touching the mode
void sa_hw_pin_write(uint8_t pin, bool level);
bool sa_hw_pin_read(uint8_t pin);
// Push-pull at `level` for ~1 us with interrupts off, read back, floating
// again: true if the pin followed
bool sa_hw_drive_test(uint8_t pin, bool level);
// Several pins driven together, inputs sampled while they are (see .c)
uint8_t sa_hw_drive_sample(const uint8_t *pins, uint8_t npins, uint8_t levels,
                           uint32_t settle_us, const uint8_t *ch, uint8_t nch,
                           uint8_t samples, uint16_t *avg);
uint16_t sa_hw_adc(uint8_t channel);
void sa_hw_delay_us(uint32_t us);
// The cycle counter (r6: the playing scan times the select lines' settle
// across the main loop with it), how far it counts in a microsecond, and a
// count of every sa_hw_pin_mode / sa_hw_pin_write (any pin, any caller): the
// same count later = no pin has been touched since. Only the AT32F405 port
// has them; without them the scan keeps its plain wait (SA_HEAD_START 0).
#if defined(AT32F405RCT7) || defined(SA_HOST_TEST)
#define SA_HW_TIMED 1
uint32_t sa_hw_cycles(void);
uint32_t sa_hw_pin_epoch(void);
#else
#define SA_HW_TIMED 0
static inline uint32_t sa_hw_cycles(void) { return 0; }
static inline uint32_t sa_hw_pin_epoch(void) { return 0; }
#endif
#if defined(SA_HOST_TEST)
#define SA_HW_CYCLES_PER_US 1u
#else
#define SA_HW_CYCLES_PER_US ((uint32_t)(F_CPU / 1000000u))
#endif

#if defined(SA_CHAIN)
// The scan that runs by itself (r7, src/soul_at32.c "The chain"). One entry
// per select address, in the order they are read; the interrupt only copies
// these words into registers.
#define SA_CHAIN_COLS 8
#define SA_CHAIN_INPUTS 12 // most keys on one address
typedef struct {
  uint32_t select; // the select port's set/clear word (all pins at once)
  uint32_t osq3;   // ADC sequence, places 1..6
  uint32_t osq2;   // places 7..12
  uint16_t *to;    // where DMA puts the readings
  uint32_t n;
} sa_chain_col_t;
// Live read (round 8, "always reading"): keys that move or are held are read
// again between the addresses of the scan. Up to this many addresses, this
// many keys of each, every key converted SA_LIVE_READS times a visit (the
// matrix gets the average: a key read this often gives the noise as many more
// chances, research/round8-2026-12-24/R3)
#define SA_LIVE_SLOTS 3
#define SA_LIVE_KEYS 3
#define SA_LIVE_READS 4
#define SA_LIVE_RING 4
typedef struct {
  uint32_t cyc;  // when it was read
  uint32_t keys; // a key a byte, their number in the top one
  uint16_t v[SA_LIVE_KEYS * SA_LIVE_READS];
} sa_live_t;
typedef struct {
  sa_chain_col_t col[SA_CHAIN_COLS];
  sa_chain_col_t live[SA_LIVE_SLOTS]; // (.to unused: they read into ring[])
  uint32_t live_keys[SA_LIVE_SLOTS];  // as sa_live_t.keys
  sa_live_t ring[SA_LIVE_RING];
  volatile uint32_t live_head; // visits read; ring[live_head % ..] is next
  volatile uint8_t live_n;     // addresses in live[], 0 = the plain scan
  uint8_t live_every;          // one visit after this many scan addresses
  uint8_t live_next, live_since;
  bool live_now; // the address out now is a live one
  uint8_t next;  // the scan's next address
  volatile uint32_t seq[SA_CHAIN_COLS]; // times read since the start
  volatile uint32_t cyc[SA_CHAIN_COLS]; // sa_hw_cycles() when last read
  volatile uint32_t *port;
  uint32_t settle; // cycles from the select change to the first sample
  uint32_t at;     // when the select lines last changed
  uint8_t cols;
  uint8_t sample;       // SA_PLAY_SAMPLE code
  // the address out now: its readings may be changing (0xFF = a live one)
  volatile uint8_t cur;
} sa_chain_t;
// The port's set/clear register of a pin
volatile uint32_t *sa_hw_chain_port(uint8_t pin);
void sa_hw_chain_start(sa_chain_t *h);
void sa_hw_chain_stop(void);
// Between two of these the interrupt waits (a settle gets longer): the live
// addresses may be changed
void sa_hw_chain_hold(bool hold);
bool sa_hw_chain_on(void);
// Self-test: hold the chain, read single addresses with any settle, go on
void sa_hw_chain_pause(void);
bool sa_hw_chain_shot(uint32_t c, uint32_t settle_us, uint8_t sample);
void sa_hw_chain_resume(void);
#endif

// The block page in flash
const sa_block_t *sa_hw_page(void);
bool sa_hw_page_erase(void);
bool sa_hw_page_write(const void *data, uint32_t len);
// After a commit: calibration and default keymap from the new block
void sa_hw_after_commit(const sa_block_t *b);

// The SOULWIRE page (the universal finder's wiring, include/soul_wiring.h),
// the page after the wiring block page
const uint8_t *sa_hw_wire_page(void);
bool sa_hw_wire_erase(void);
bool sa_hw_wire_write(const void *data, uint32_t len);
// The 32 kHz crystal is running (then PC14 / PC15 are not free)
bool sa_hw_lext(void);
// Called often while the universal finder runs: keeps USB (finder status
// commands) and the watchdog going
void sa_hw_finder_poll(void);

uint8_t sa_hw_usb_port(void); // SA_USB_*
bool sa_hw_hext(void);        // a crystal started
// INFO [40..43]: out[0] the USB link (1 full speed, 2 high speed), out[1]
// the polling rate in effect in thousands a second (1, 2, 4, 8; usb_poll.h),
// out[2..3] key reads a second over the last second (little endian)
void sa_hw_usb_rate(uint8_t *out);
uint16_t sa_hw_flash_kb(void);
// SOUL_VENDOR_* of this build (0: installed through the chip's recovery mode)
uint8_t sa_hw_vendor(void);
// 0 maker's updater, 1 updater after erasing Soul's pages, 2 ROM recovery
// mode. On the keyboard this does not return.
void sa_hw_leave(uint8_t mode);
