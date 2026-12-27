/*
 * Soul Instant 68, the talker's board: the check in the first 2 KB, power and
 * start-up order, loading the readers, the two talker places, sleep, and the
 * status command. See instant/PLAN.md and include/soul_instant.h.
 *
 * Start-up: S_EN high (sensors and readers get power), 5 ms, RRST let up,
 * frames from all three readers. A reader that is silent, or runs another
 * build than the one carried here, is written over its debug wires
 * (instant/loader). One that still says nothing is left out; its keys do
 * nothing, the others work, and the status command says why.
 *
 * A reader that falls silent later on gets a few restarts through RRST, which
 * is one wire for all three (readers_watch).
 *
 * Sleep (the PC suspends USB): the sensors take about 0.2 A, 80 times what a
 * sleeping USB device may have, so S_EN goes off. A key cannot be felt
 * without its sensor, so every INSTANT_PEEK_MS the readers get power for a
 * few ms: a key that is found down in one of these looks and was up before
 * wakes the PC. (A quick tap can fall between two looks: hold it a moment.)
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "hardware/hardware.h"

#if defined(SOUL_INSTANT)

#include "at32f402_405.h"
#include "instant_loader.h"
#include "instant_pins.h"
#include "matrix.h"
#include "soul_instant.h"
#include "tusb.h"

//--------------------------------------------------------------------+
// The check in the first 2 KB (0x08000000-0x080007FF)
//--------------------------------------------------------------------+

// The chip starts here after every reset. If the word at the top of the RAM
// asks for it, or the program behind it (vector table at 0x08000800) is not
// complete, it goes to the chip's own USB loader; else it starts the program.
// So an update that was cut short anywhere after the first 2 KB leaves a
// keyboard that comes up as the loader again: no button, no opened case.
//
// Written in assembler so that it is the same in every version (the test
// checks its hash): a loading tool may leave this sector alone when it
// already holds the same bytes, and then even the moment in which it would
// be erased is gone.
//
// CRC unit: 32-bit words, poly 0x04C11DB7 from 0xFFFFFFFF, its own defaults;
// about 60 ms for the whole program at the 8 MHz the chip starts with.
#define STUB_STR_(x) #x
#define STUB_STR(x) STUB_STR_(x)
__asm__(".section .vendor_header,\"ax\",%progbits\n"
        ".syntax unified\n.thumb\n.align 2\n"
        "instant_stub:\n"
        ".word _estack\n"
        ".word instant_stub_reset + 1\n"
        ".rept 14\n.word instant_stub_loader + 1\n.endr\n"
        ".thumb_func\n"
        "instant_stub_reset:\n"
        "ldr r0, =0x20017FFC\n" // the request word (_board_bootloader_flag)
        "ldr r1, [r0]\n"
        "ldr r2, =" STUB_STR(BOOTLOADER_MAGIC) "\n"
        "cmp r1, r2\n"
        "bne 1f\n"
        "movs r1, #0\n"
        "str r1, [r0]\n"
        "b instant_stub_loader\n"
        "1: ldr r4, =0x08000800\n" // the program
        "ldr r5, =soul_image\n"    // right after its vector table
        "ldr r1, [r5]\n"
        "ldr r2, =0x4C554F53\n"
        "cmp r1, r2\n"
        "bne instant_stub_loader\n"
        "ldr r6, [r5, #4]\n" // length
        "tst r6, #3\n"
        "bne instant_stub_loader\n"
        "cmp r6, #0x1000\n"
        "blo instant_stub_loader\n"
        "cmp r6, #0x32800\n"
        "bhi instant_stub_loader\n"
        "ldr r0, =0x40023830\n" // CRM ahben1: the CRC unit's clock
        "ldr r1, [r0]\n"
        "orr r1, r1, #0x1000\n"
        "str r1, [r0]\n"
        "ldr r1, [r0]\n"
        "ldr r3, =0x40023000\n" // the CRC unit: back to its start value
        "movs r1, #1\n"
        "str r1, [r3, #8]\n"
        "add r6, r4, r6\n"
        "adds r0, r5, #4\n" // the length and crc words count as 0
        "adds r2, r5, #8\n"
        "mov r1, r4\n"
        "2: ldr r7, [r1]\n"
        "cmp r1, r0\n"
        "it eq\n"
        "moveq r7, #0\n"
        "cmp r1, r2\n"
        "it eq\n"
        "moveq r7, #0\n"
        "str r7, [r3]\n"
        "adds r1, #4\n"
        "cmp r1, r6\n"
        "blo 2b\n"
        "ldr r7, [r3]\n"
        "ldr r1, [r5, #8]\n"
        "cmp r1, r7\n"
        "bne instant_stub_loader\n"
        "ldr r0, [r4]\n"
        "ldr r1, [r4, #4]\n"
        "mov sp, r0\n"
        "bx r1\n"
        ".thumb_func\n"
        "instant_stub_loader:\n"
        "ldr r0, =" STUB_STR(BOOTLOADER_ADDR) "\n" // the loader in the chip's ROM
        "ldr r1, =0xE000ED08\n"
        "str r0, [r1]\n"
        "ldr r1, [r0, #4]\n"
        "ldr r0, [r0]\n"
        "mov sp, r0\n"
        "bx r1\n"
        ".ltorg\n"
        ".text\n");

//--------------------------------------------------------------------+
// Legs
//--------------------------------------------------------------------+

// How long after the power the readers' reset is let up: two regulators start
// one after the other (the readers' own supply, then the one they measure
// with), 1.2 ms each at worst, and the readers calibrate right away
#define POWER_MS 5u

enum { LEG_IN = 0, LEG_OUT = 1 };
enum { PULL_NONE = 0, PULL_UP = 1, PULL_DOWN = 2 };

static void leg(gpio_type *port, uint32_t pin, uint32_t mode, uint32_t pull) {
  port->pull = (port->pull & ~(3u << (2 * pin))) | (pull << (2 * pin));
  port->cfgr = (port->cfgr & ~(3u << (2 * pin))) | (mode << (2 * pin));
}

static inline bool level(gpio_type *port, uint32_t pin) {
  return (port->idt >> pin & 1u) != 0;
}

static inline void drive(gpio_type *port, uint32_t pin, bool high) {
  port->scr = high ? 1u << pin : 1u << (pin + 16);
}

static bool board_b;      // the second talker's place (leg 8 high)
static bool board_other;  // the other talker has power from its own cable
static bool board_attached = true; // on the bus (tud_init puts it there)
static bool board_sleeping;
static uint8_t board_loaded; // readers the loader was asked for at start-up
static uint16_t board_build; // the build carried here

static void board_legs_init(void) {
  crm_periph_clock_enable(CRM_GPIOA_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_GPIOB_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_GPIOC_PERIPH_CLOCK, TRUE);
  // Everything from the other talker reads low when nothing is there
  leg(GPIOC, 0, LEG_IN, PULL_DOWN);  // 8: low = A, high = B
  leg(GPIOA, 1, LEG_IN, PULL_DOWN);  // 15: its SOF
  leg(GPIOA, 3, LEG_IN, PULL_DOWN);  // 17: its LINK
  leg(GPIOC, 5, LEG_IN, PULL_DOWN);  // 25: its CLAIM
  leg(GPIOB, 0, LEG_IN, PULL_DOWN);  // 26: its USB socket has power
  leg(GPIOB, 10, LEG_IN, PULL_DOWN); // 29: this one's has
  // To the other talker: only driven while it has power (a chip without it
  // would be fed through these wires)
  leg(GPIOA, 0, LEG_IN, PULL_DOWN); // 14: SOF
  leg(GPIOA, 2, LEG_IN, PULL_DOWN); // 16: LINK
  leg(GPIOC, 4, LEG_IN, PULL_DOWN); // 24: CLAIM
  // 61 KILL (resets the other talker when pulled low): let go for good
  leg(GPIOB, 8, LEG_IN, PULL_NONE);
  // 41 SYNC to the readers, which do not use it: a quiet low from A alone
  pins_delay_ns(20000);
  board_b = level(GPIOC, 0);
  drive(GPIOA, 8, false);
  leg(GPIOA, 8, board_b ? LEG_IN : LEG_OUT, board_b ? PULL_DOWN : PULL_NONE);
}

static void readers_on(void) {
  pins_power(true);
  pins_delay_ns(POWER_MS * 1000000u);
  pins_reset_release(true);
}

static void readers_off(void) {
  pins_reset_release(false);
  pins_power(false);
}

//--------------------------------------------------------------------+
// Which way each key goes, kept in the page just before the settings
//--------------------------------------------------------------------+

extern const uint8_t _sa_page[];
#define POLARITY_MAGIC 0x31594C50u // "PLY1"
typedef struct {
  uint32_t magic, flip[IC_READERS], known[IC_READERS], sum;
} polarity_t;
static uint32_t polarity_dirty_ms;
static bool polarity_dirty;

static uint32_t polarity_sum(const polarity_t *p) {
  uint32_t s = 0x9E3779B9u;
  for (uint32_t r = 0; r < IC_READERS; r++)
    s = (s ^ p->flip[r]) * 0x01000193u + p->known[r];
  return s;
}

static void polarity_load(void) {
  polarity_t p;
  memcpy(&p, _sa_page, sizeof(p));
  if (p.magic != POLARITY_MAGIC || p.sum != polarity_sum(&p))
    return;
  for (uint32_t r = 0; r < IC_READERS; r++) {
    for (uint32_t i = 0; i < IC_INPUTS; i++)
      if (ic_map[r][i] < NUM_KEYS)
        ic_set_flip(&instant_core, ic_map[r][i], p.flip[r] >> i & 1u);
    instant_core.flip_known[r] = p.known[r] & IC_ALL_INPUTS;
  }
}

void instant_polarity_save_later(void) {
  polarity_dirty = true;
  polarity_dirty_ms = timer_read();
}

static void polarity_save(void) {
  polarity_t p = {.magic = POLARITY_MAGIC};
  for (uint32_t r = 0; r < IC_READERS; r++) {
    p.flip[r] = instant_core.reader[r].flip;
    p.known[r] = instant_core.flip_known[r];
  }
  p.sum = polarity_sum(&p);
  const uint32_t at = (uint32_t)_sa_page - FLASH_BASE;
  if (memcmp(&p, _sa_page, sizeof(p)) != 0 &&
      flash_erase(at / FLASH_SECTOR_SIZE))
    flash_write(at, &p, sizeof(p) / 4);
}

// Keys held at plug-in: they read far from the others already, and that tells
// which way they go (Esc held for the loader works on the first start, too)
static void polarity_at_start(void) {
  uint16_t sorted[NUM_KEYS];
  uint32_t n = 0;
  for (uint32_t k = 0; k < NUM_KEYS; k++) {
    if (!instant_core.reader[instant_core.reader_of[k]].alive)
      continue;
    const uint16_t v = ic_last(&instant_core, k);
    uint32_t j = n++;
    for (; j && sorted[j - 1] > v; j--)
      sorted[j] = sorted[j - 1];
    sorted[j] = v;
  }
  if (n < 16)
    return;
  const uint32_t mid = sorted[n / 2];
  uint32_t under = 0, over = 0;
  for (uint32_t j = 0; j < n; j++) {
    under += sorted[j] + 2 * IC_FLIP_COUNTS < mid;
    over += sorted[j] > mid + 2 * IC_FLIP_COUNTS;
  }
  // (More than a few: the sensors simply rest far apart. Both ways: no idea.
  // Nearer to the reading without a magnet than the rest: these few are up and
  // all the others down, the keyboard lies on its keys)
  if (!under || over || under > 6 || ic_field(sorted[0]) <= ic_field(mid))
    return;
  for (uint32_t k = 0; k < NUM_KEYS; k++) {
    const uint32_t r = instant_core.reader_of[k];
    if (!instant_core.reader[r].alive ||
        ic_last(&instant_core, k) + 2 * IC_FLIP_COUNTS >= mid)
      continue;
    const bool falls =
        !(instant_core.reader[r].flip >> instant_core.input_of[k] & 1u);
    ic_set_flip(&instant_core, k, falls);
    if (ic_flip_learned(&instant_core, k))
      instant_link_turn_all(falls);
    instant_polarity_save_later();
  }
}

//--------------------------------------------------------------------+
// Start-up
//--------------------------------------------------------------------+

void instant_loader_idle_hook(void) { WDT->cmd = WDT_CMD_RELOAD; }

// The readers' program says which build it is ("SIR1", build, ... near its
// start: instant/reader/startup.c)
static uint16_t image_build(void) {
  const uint32_t *w = (const uint32_t *)(const void *)instant_reader_image;
  const uint32_t n = M_MIN(instant_reader_image_size / 4, 1024u);
  for (uint32_t i = 0; i + 1 < n; i++)
    if (w[i] == 0x31524953u)
      return (uint16_t)w[i + 1];
  return 0;
}

static uint8_t readers_wrong(void) {
  uint8_t mask = 0;
  for (uint32_t r = 0; r < IC_READERS; r++)
    if (!instant_core.reader[r].alive ||
        (board_build && instant_core.reader[r].build != board_build))
      mask |= (uint8_t)(1u << r);
  return mask;
}

void instant_board_start(void) {
  board_legs_init();
  polarity_load();
  board_build = image_build();
  readers_on();
  instant_link_start();
  // Every reader is heard within a few ms, its build within 12 frames
  instant_link_wait(24, 40);
  uint8_t wrong = readers_wrong();
  if (wrong && !board_b) {
    // (Talker B leaves the debug wires to A)
    board_loaded = wrong;
    instant_link_stop();
    instant_loader_run(wrong);
    // Let the debug wires go: the readers' power may be off later
    leg(GPIOC, 7, LEG_IN, PULL_NONE);
    leg(GPIOC, 8, LEG_IN, PULL_DOWN);
    leg(GPIOC, 9, LEG_IN, PULL_DOWN);
    leg(GPIOB, 5, LEG_IN, PULL_DOWN);
    instant_link_start();
    instant_link_wait(24, 60);
  }
  polarity_at_start();
}

//--------------------------------------------------------------------+
// USB: on the bus or not
//--------------------------------------------------------------------+

// Talker B stays off the bus while A is on it, and this long after a start
#define B_WAIT_MS 1500u

void instant_usb_task(void) {
  board_other = level(GPIOB, 0);
  // This socket's 5 V. When neither is seen there is power all the same: then
  // it is the sensing that is broken, and the keyboard must stay usable
  bool want = level(GPIOB, 10) || !board_other;
  if (board_b && (level(GPIOC, 5) || timer_read() < B_WAIT_MS))
    want = false;
  if (want != board_attached) {
    board_attached = want;
    if (want)
      tud_connect();
    else
      tud_disconnect();
  }
  // Tell the other one, when it has power, that this one is on the bus
  const uint32_t mode = board_other ? LEG_OUT : LEG_IN;
  drive(GPIOC, 4, board_attached && tud_mounted());
  leg(GPIOC, 4, mode, board_other ? PULL_NONE : PULL_DOWN);
}

//--------------------------------------------------------------------+
// Sleep
//--------------------------------------------------------------------+

// USB suspended for this long: the sensors go off
#define SLEEP_AFTER_MS 500u
#if !defined(INSTANT_PEEK_MS)
#define INSTANT_PEEK_MS 120u
#endif
// Counts past its rest that wake the PC (about a third of the way down)
#define PEEK_COUNTS 300u

static uint32_t sleep_since;
static bool sleep_seen;

bool instant_asleep(void) { return board_sleeping; }

static void readers_wake(void) {
  readers_on();
  instant_link_start();
}

static void readers_sleep(void) {
  instant_link_stop();
  // (At the end of the sleep a key must not stay as the last look found it: its
  // reader may not come back)
  instant_link_all_up();
  readers_off();
}

// Only a key that goes down in the sleep wakes the PC, not one that was held
// when the PC went to sleep, or something that lies on the keyboard
static uint32_t peek_up[M_DIV_CEIL(NUM_KEYS, 32)];

static bool peek_keys(void) {
  bool woke = false;
  for (uint32_t k = 0; k < NUM_KEYS; k++) {
    const uint32_t rest = key_matrix[k].adc_rest_value;
    if (!instant_core.reader[instant_core.reader_of[k]].alive || rest < 64)
      continue;
    const uint32_t v = ic_last(&instant_core, k), bit = 1u << (k & 31);
    if (v <= rest + PEEK_COUNTS / 2)
      peek_up[k / 32] |= bit;
    else if (v > rest + PEEK_COUNTS && peek_up[k / 32] & bit)
      woke = true;
  }
  return woke;
}

static bool peek_pressed(void) {
  instant_link_wait(12, 12);
  return peek_keys();
}

static void sleep_task(uint32_t now) {
  if (!tud_suspended()) {
    sleep_seen = false;
    if (board_sleeping) {
      readers_wake();
      board_sleeping = false;
    }
    return;
  }
  if (!sleep_seen) {
    sleep_seen = true;
    sleep_since = now;
  }
  if (!board_sleeping) {
    if (now - sleep_since < SLEEP_AFTER_MS)
      return;
    board_sleeping = true;
    memset(peek_up, 0, sizeof(peek_up));
    peek_keys(); // (from the last readings)
    readers_sleep();
    sleep_since = now;
  } else if (now - sleep_since >= INSTANT_PEEK_MS) {
    sleep_since = now;
    readers_wake();
    if (peek_pressed())
      tud_remote_wakeup();
    readers_sleep();
  }
}

//--------------------------------------------------------------------+
// A reader that falls silent
//--------------------------------------------------------------------+

// It restarts by itself and is back within a few ms. One that is not (stuck,
// or silent for good after nine restarts in a row) gets a restart from here:
// RRST let go for a moment, never driven low. That restarts the other two as
// well, about 7 ms in which every key stays as it is; so only a few times,
// further and further apart, and not in the middle of a press if it can wait.
#define PULSE_LOW_MS 5u
#define PULSE_TRIES 3u
#define PULSE_FIRST_MS 100u // then 10 and 100 times as long
#define PULSE_PRESSED_MS 3000u
#define PULSE_FORGET_MS 60000u

static uint8_t watch_seen;  // readers that have been heard since the start
static uint8_t watch_tries; // pulses for this silence
static bool watch_low, watch_check;
static uint32_t watch_since, watch_pulse;

bool instant_restarting(void) { return watch_low || watch_check; }

static void readers_watch(uint32_t now, bool pressed) {
  if (watch_low) {
    if (now - watch_pulse > PULSE_LOW_MS) {
      watch_low = false;
      watch_check = true;
      pins_reset_release(true);
      instant_link_start();
      watch_since = watch_pulse = now;
    }
    return;
  }
  if (watch_check && now - watch_pulse >= 10) {
    // Whoever has not come back lets its keys go now
    watch_check = false;
    instant_link_drop_silent();
  }
  uint8_t alive = 0;
  for (uint32_t r = 0; r < IC_READERS; r++)
    alive |= (uint8_t)(instant_core.reader[r].alive << r);
  watch_seen |= alive;
  if (!(watch_seen & ~alive)) {
    watch_since = now;
    if (watch_tries && now - watch_pulse > PULSE_FORGET_MS)
      watch_tries = 0;
    return;
  }
  static const uint16_t wait[PULSE_TRIES] = {
      PULSE_FIRST_MS, PULSE_FIRST_MS * 10u, PULSE_FIRST_MS * 100u};
  if (watch_tries >= PULSE_TRIES || now - watch_since < wait[watch_tries] ||
      (pressed && now - watch_since < wait[watch_tries] + PULSE_PRESSED_MS))
    return;
  watch_tries++;
  watch_low = true;
  watch_pulse = now;
  instant_link_stop();
  pins_reset_release(false);
}

//--------------------------------------------------------------------+
// Every pass of the main loop
//--------------------------------------------------------------------+

static uint32_t new_reader_ms;

void instant_task(void) {
  static uint32_t last;
  const uint32_t now = timer_read();
  if (now == last)
    return;
  last = now;
  instant_usb_task();
  if (!watch_low)
    sleep_task(now);
  if (board_sleeping) {
    watch_since = now;
    return;
  }
  bool pressed = false;
  for (uint32_t w = 0; w < M_DIV_CEIL(NUM_KEYS, 32); w++)
    pressed = pressed || matrix_pressed[w] != 0;
  if (!board_b)
    readers_watch(now, pressed);
  if (!instant_link_new_reader())
    new_reader_ms = now;
  else if (now - new_reader_ms >= 100 && !pressed) {
    // A reader that was not there at the start: its keys need their rest
    // values (half a second without keys, once)
    polarity_at_start();
    instant_link_calibrate();
  }
  if (polarity_dirty && !pressed && now - polarity_dirty_ms >= 2000) {
    polarity_dirty = false;
    polarity_save();
  }
}

//--------------------------------------------------------------------+
// Raw HID 0xBA: what the readers are doing (docs/PROTOCOL.md)
//--------------------------------------------------------------------+

static void put(uint8_t *out, uint32_t v, uint32_t bytes) {
  for (uint32_t i = 0; i < bytes; i++)
    out[i] = (uint8_t)(v >> (8 * i));
}

bool instant_command(const uint8_t *in, uint8_t *out) {
  if (in[1] == 0) {
    out[1] = 1; // version of this answer
    out[2] = IC_READERS;
    uint8_t alive = 0;
    for (uint32_t r = 0; r < IC_READERS; r++)
      alive |= (uint8_t)(instant_core.reader[r].alive << r);
    out[3] = alive;
    put(&out[4], board_build, 2);
    out[6] = board_loaded;
    out[7] = (uint8_t)((board_b ? 1 : 0) | (board_other ? 2 : 0) |
                       (level(GPIOB, 10) ? 4 : 0));
    put(&out[8], INSTANT_SCAN_US, 2);
    return true;
  }
  if (in[1] <= IC_READERS) {
    const uint8_t n = in[1];
    const ic_reader_t *const rd = &instant_core.reader[n - 1];
    out[1] = n;
    out[2] = (uint8_t)((rd->alive ? 1 : 0) | (rd->wrong_reader ? 2 : 0));
    put(&out[3], rd->build, 2);
    put(&out[5], rd->good, 4);
    put(&out[9], rd->bad, 4);
    put(&out[13], rd->missed, 4);
    put(&out[17], rd->resyncs, 4);
    put(&out[21], rd->silences, 2);
    out[23] = (uint8_t)instant_loader_status(n);
    out[24] = (uint8_t)instant_loader_error(n);
    out[25] = instant_loader_attempts(n);
    put(&out[26], instant_loader_detail(n), 4);
    put(&out[30], rd->flip, 3);
    put(&out[33], instant_core.flip_known[n - 1], 3);
    return true;
  }
  return false;
}

#endif
