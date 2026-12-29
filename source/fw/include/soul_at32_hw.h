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
// (3.0: the other chips have them in the builds with SA_CHAIN or
// SA_SETTLE_WORK)
#if defined(AT32F405RCT7) || defined(SA_HOST_TEST) || defined(SA_CHAIN) ||  \
    defined(SA_SETTLE_WORK)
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

// (hardware/hardware.h goes before this file where the scan is used)
#if defined(SA_CHAIN) && defined(ANALOG_MAX_COLUMNS)
// The scan that runs by itself (r7, src/soul_at32.c "The chain"; 3.0: any
// wiring the key finder can save). One "visit" per select address that has
// keys, in the order they are read. A visit is register words worked out
// once at the start: which select pins move, which inputs the ADC converts,
// where DMA puts them. The interrupt only copies them into registers.
#if (defined(SA_CHAIN_PACK) || defined(SA_VISITS_LEAN)) &&                     \
    NUM_KEYS < SA_MAX_KEYS
// (Less RAM; with more addresses than that the old walk reads them)
#define SA_VISITS NUM_KEYS
#else
#define SA_VISITS SA_MAX_KEYS // at worst every key has an address of its own
#endif
#define SA_CHAIN_COLS ANALOG_MAX_COLUMNS
#define SA_CHAIN_INPUTS 16 // most keys on one address (the ADC's sequence)
#define SA_CHAIN_OPS 192
// One write to a port: `set` as it is (clr 0: the port's set / clear word),
// or the bits of `clr` replaced by `set` (row power switches: the pull
// register, they are never driven)
typedef struct {
  volatile uint32_t *reg;
  uint32_t set, clr;
} sa_op_t;
typedef struct {
  uint32_t osq3;   // ADC sequence, places 1..6
  uint32_t osq2;   // places 7..12
  uint32_t osq1;   // places 13..16 and their number
  uint16_t *to;    // where DMA puts the readings
  uint8_t op, ops; // its writes: op[op] .. op[op + ops - 1]
  uint8_t step;    // where the counter / shift register must be (SA_NONE: none)
  uint8_t bank;    // state of every stage but the last (they settle longer)
  uint8_t n;       // conversions
  uint8_t col;     // the matrix's column its keys belong to
  bool last;       // the last visit of that column
#if defined(SA_CHAIN_PACK)
  // The same as the chip wants it, worked out beforehand (sa_hw_chain_pack)
  uint8_t two;
  uint32_t reg[5];
#endif
} sa_visit_t;
// A counter or shift register, as in soul_wiring.h
typedef struct {
  uint8_t clock, reset, data, latch; // SA_NONE = none
  bool falling, reset_low, data_low, shift;
  uint8_t skip, flush; // (counter without reset: flush = its period)
  int16_t pos;         // where it is, -1 = not known
} sa_stepper_t;
// Live read (round 8, "always reading"): keys that move or are held are read
// again between the addresses of the scan. Up to this many addresses, this
// many keys of each, every key converted SA_LIVE_READS times a visit (the
// matrix gets the average: a key read this often gives the noise as many more
// chances, research/round8-2026-12-24/R3)
//
// SA_LIVE_EVEN: spread evenly, one or two a scan (sa_order_even), and
// SA_LIVE_PROVED: checked against the scan's own readings all the time, for
// boards nobody has tried it on (sa_live_agree)
#define SA_LIVE_SLOTS 6
#if defined(SA_EARLY_LIVE) && !defined(SA_LIVE_CHECK)
// (Live readings are compared with the scan's own while you play)
#define SA_LIVE_CHECK 1
#endif
#if defined(SA_LIVE_CHECK) && !defined(SA_LIVE_PROVED)
#define SA_LIVE_PROVED 1
#endif
#define SA_LIVE_KEYS 3
#define SA_LIVE_READS 4
#define SA_LIVE_RING 4
typedef struct {
  uint32_t cyc;  // when it was read
  uint32_t keys; // a key a byte, their number in the top one
  uint16_t v[SA_LIVE_KEYS * SA_LIVE_READS];
#if defined(SA_EARLY_LIVE)
  // Read before it had settled: the address read before it (NULL: it waited
  // as long as any)
  const sa_visit_t *before;
#endif
} sa_live_t;
// The order everything is read in: a visit, a live slot (SA_SCHED_LIVE + k),
// the same after settle_live only (+ SA_SCHED_EARLY), or the next live slot in
// turn (SA_SCHED_TURN)
#define SA_SCHED_LIVE 0xF0
#define SA_SCHED_EARLY 8
#define SA_SCHED_TURN 0xFF
#define SA_SCHED_MAX 224
typedef struct {
  sa_visit_t visit[SA_VISITS];
  sa_visit_t live[SA_LIVE_SLOTS]; // (.to unused: they read into ring[])
  sa_op_t op[SA_CHAIN_OPS];
  uint32_t live_keys[SA_LIVE_SLOTS]; // as sa_live_t.keys
  sa_live_t ring[SA_LIVE_RING];
  volatile uint32_t live_head; // visits read; ring[live_head % ..] is next
  uint8_t sched[SA_SCHED_MAX];
  uint8_t sched_n, sched_at; // entries, the next one
  volatile uint8_t live_n;   // addresses in live[]
  uint8_t live_next;
#if defined(SA_USB_LOCK)
  uint8_t lock; // the one of them read in step with the PC, or SA_NONE
#endif
  bool live_now; // the address out now is a live one
  volatile uint32_t seq[SA_CHAIN_COLS]; // times read since the start
  volatile uint32_t cyc[SA_CHAIN_COLS]; // sa_hw_cycles() when last read
  // Cycles from the select change to the first sample: only the last stage
  // moved / another one did
  uint32_t settle, settle_bank;
#if defined(SA_EARLY_LIVE)
  uint32_t settle_live; // ... to that of an early live reading
#endif
  uint32_t waited; // ... of the address out now
  uint32_t at;     // when its select lines changed
  const sa_visit_t *out; // the address out now
  sa_stepper_t step;
  uint8_t bank;   // ... that is out (SA_NONE: not known)
  uint8_t op_out; // ... and its writes: the same address again is settled
  uint8_t step_out;
  uint8_t visits; // in visit[]
  uint8_t cols;
  uint8_t spt;    // sample time (the ADC's own code)
  uint8_t tshift; // the settle timer counts 1 << tshift cycles
  // the column being read now: its readings may be changing (0xFF = a live
  // address, or a test)
  volatile uint8_t cur;
} sa_chain_t;
#if defined(SA_USB_LOCK)
// In step with the PC (src/hardware/at32f405xx/soul_at32_hw.c), all in cycles
typedef struct {
  uint32_t poll;    // from one question of the PC to the next
  uint32_t frames;  // microframes in it, minus 1
  uint32_t sof;     // when a poll's first microframe began
  uint32_t off;     // from there to the PC having the report
  int32_t work;     // from a reading to its report in the endpoint, over the
                    // usual SA_LOCK_WORK
  uint32_t read;    // when the live reading worked on last was in
  uint32_t at;      // when the next reading should be in
  uint32_t post[2]; // what a visit takes after its settle (1: a live one)
  bool left;        // the reading in step is still to come in this poll
  bool known, on;
} sa_lock_t;
extern sa_lock_t sa_lock;
#define SA_LOCK_MICROFRAME (125u * SA_HW_CYCLES_PER_US)
#define SA_LOCK_STALE (20000u * SA_HW_CYCLES_PER_US)
#define SA_LOCK_SKIP 0x100u
#define SA_LOCK_LIVE 0x101u
#define SA_LOCK_MANY 0x102u
void sa_lock_loaded(void);
// From the USB interrupt: a microframe began / the PC took the report
void sa_lock_sof(uint32_t now, uint32_t frame);
void sa_lock_taken(uint32_t now);
// board.c: the next microframe's start, please
void sa_lock_ask(void);
#endif
// The port's set / clear register of a pin, and its pull register
volatile uint32_t *sa_hw_chain_port(uint8_t pin);
volatile uint32_t *sa_hw_chain_pull(uint8_t pin);
void sa_hw_chain_start(sa_chain_t *h);
#if defined(SA_CHAIN_PACK)
void sa_hw_chain_pack(sa_visit_t *v, const sa_visit_t *own);
#endif
void sa_hw_chain_stop(void);
// Between two of these the interrupt waits (a settle gets longer): the live
// addresses and the order may be changed
void sa_hw_chain_hold(bool hold);
bool sa_hw_chain_on(void);
// Between a pause and a resume: read a single visit into `to` with any settle
// (us from the select change)
void sa_hw_chain_pause(void);
bool sa_hw_chain_shot(const sa_visit_t *v, uint32_t settle_us, uint16_t *to);
void sa_hw_chain_resume(void);
// (soul_chain_dma.h) The core stood still this long: flash was erased
void sa_port_stood_still(uint32_t cycles);
// The ADC's codes for its sample times (ADC_SAMPLETIME_*)
enum {
  SA_SPT_7_5 = 1,
  SA_SPT_13_5,
  SA_SPT_28_5,
  SA_SPT_41_5,
  SA_SPT_55_5,
  SA_SPT_71_5,
  SA_SPT_239_5,
};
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
// Soul N32H: 0 = no key map of its own, 1 = MCHOSE Ace 68 Turbo 8K
uint8_t sa_hw_board(void);
// 0 maker's updater, 1 updater after erasing Soul's pages, 2 ROM recovery
// mode. On the keyboard this does not return.
void sa_hw_leave(uint8_t mode);
